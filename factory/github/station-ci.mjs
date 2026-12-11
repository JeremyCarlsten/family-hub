#!/usr/bin/env node
// @ts-check

/**
 * Actions entry point that wraps every factory station run (see
 * .github/workflows/agent-*.yml): reads a snapshot, asks the dispatcher what
 * to do, and applies it. The decision lives in dispatcher.mjs.
 *
 * Usage:
 *   station-ci.mjs label-added | label-removed
 *     Before the agent runs, for a label the maintainer added (a station's
 *     trigger) or removed (`agent:blocked`, which resumes the work). Writes
 *     `station=<name>` to GITHUB_OUTPUT when the dispatcher decided to run a
 *     station; the workflow skips the agent otherwise (kill switch off, bot
 *     actor, not a label the factory acts on).
 *   station-ci.mjs station-finished <station> <pr|issue> <number> <succeeded|failed> <report-file>
 *     After the agent ran (or failed to). Posts the report and clears labels.
 *
 * Needs GH_TOKEN and GH_REPO for `gh`, plus the Actions-provided GITHUB_* vars.
 */

import { appendFileSync, existsSync, readFileSync } from "node:fs"

import { factoryConfig } from "../config.mjs"
import { dispatch } from "../dispatcher.mjs"
import { labelEventSnapshot, stationFinishedSnapshot } from "./reader.mjs"
import { applyActions } from "./writer.mjs"

const [command, ...args] = process.argv.slice(2)

if (command === "label-added" || command === "label-removed") {
  const snapshot = labelEventSnapshot(process.env, command)
  const stations = applyActions(dispatch(snapshot, factoryConfig))
  if (stations.length === 0) {
    console.log(snapshot.factoryEnabled ? "Nothing to run for this label change." : "FACTORY_ENABLED is off; nothing runs.")
  }
  for (const { station } of stations) setOutput("station", station)
} else if (command === "station-finished") {
  const [station, kind, number, outcome, reportFile] = args
  if (!reportFile || (kind !== "pr" && kind !== "issue") || (outcome !== "succeeded" && outcome !== "failed")) {
    usage()
  }
  const report = existsSync(reportFile)
    ? readFileSync(reportFile, "utf8").trim()
    : "(the station wrote no report; check the workflow logs)"
  const snapshot = stationFinishedSnapshot(
    process.env,
    { station, subject: { kind, number: Number(number) }, outcome, report },
    factoryConfig,
  )
  applyActions(dispatch(snapshot, factoryConfig))
} else {
  usage()
}

/**
 * @param {string} name
 * @param {string} value
 */
function setOutput(name, value) {
  const outputFile = process.env.GITHUB_OUTPUT
  if (outputFile) appendFileSync(outputFile, `${name}=${value}\n`)
  console.log(`${name}=${value}`)
}

/** @returns {never} */
function usage() {
  console.error(
    "Usage: station-ci.mjs label-added | label-removed\n" +
      "       station-ci.mjs station-finished <station> <pr|issue> <number> <succeeded|failed> <report-file>",
  )
  process.exit(1)
}
