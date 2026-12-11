#!/usr/bin/env node
// @ts-check

/**
 * The factory's local orchestrator (#488): polls GitHub, asks the dispatcher
 * what to run, applies its label/comment actions and starts each run (a spec
 * build, a round of fixes on a reviewed PR, a round of fixes on a PR whose CI
 * is red, a round of answers to a PR's review comments, or a QA run on a
 * finished spec) as a detached
 * process. All state lives on GitHub (labels, branches, PRs, comments), so
 * stopping and restarting this loop at any point is safe: running work
 * carries on, and work that died resumes on the next poll.
 *
 * Usage:
 *   node factory/local/orchestrator.mjs          poll now, then every pollIntervalMinutes
 *   node factory/local/orchestrator.mjs --once   poll once and exit (for cron / Task Scheduler)
 *
 * Needs an authenticated `gh` and `claude` on PATH. Runs from any directory.
 */

import { spawn } from "node:child_process"
import { mkdirSync, openSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { setTimeout as sleep } from "node:timers/promises"

import { factoryConfig } from "../config.mjs"
import { buildStation, dispatch } from "../dispatcher.mjs"
import { applyActions } from "../github/writer.mjs"
import { notifyDesktop } from "./notify.mjs"
import {
  actionsStationRuns,
  buildRequests,
  ciFailures,
  factoryEnabled,
  factoryPrs,
  fixRequests,
  qaCandidates,
} from "./reader.mjs"
import { liveRuns, logPath, writeRunRecord } from "./runs.mjs"

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
process.chdir(repoRoot)
const { local } = factoryConfig
const stateDir = resolve(repoRoot, local.stateDir)
const once = process.argv.includes("--once")

for (;;) {
  try {
    poll()
  } catch (error) {
    console.error(`Poll failed; trying again next time.\n${/** @type {Error} */ (error).stack}`)
  }
  if (once) break
  console.log(`Next poll in ${local.pollIntervalMinutes} minutes. Ctrl+C stops polling; running builds carry on.`)
  await sleep(local.pollIntervalMinutes * 60_000)
}

function poll() {
  console.log(`\n[${new Date().toLocaleString()}] Polling GitHub`)
  const enabled = factoryEnabled()
  if (!enabled) {
    console.log("FACTORY_ENABLED is off; nothing runs.")
    return
  }

  const { stations, reviewLoop } = factoryConfig
  const builder = buildStation(factoryConfig)
  const running = [...liveRuns(stateDir), ...actionsStationRuns(local.actionsStationWorkflows)]
  const builds = builder ? buildRequests(stations[builder].triggerLabel) : []
  const fixes = reviewLoop ? fixRequests(stations[reviewLoop.fixStation].triggerLabel, factoryConfig) : []
  const red = factoryConfig.ciFix ? ciFailures(factoryConfig) : []
  const ours = factoryConfig.ship ? factoryPrs(repoRoot, factoryConfig) : []
  const finished = factoryConfig.qa ? qaCandidates(factoryConfig) : []
  console.log(
    `${builds.length} issue(s) to build, ${fixes.length} PR(s) to fix, ${red.length} PR(s) with red CI, ` +
      `${ours.length} factory PR(s) to ship, ${finished.length} spec PR(s) that may be ready to QA; ` +
      `${running.reduce((sum, run) => sum + run.agents, 0)}/${factoryConfig.maxRunningAgents} agents busy.`,
  )

  const actions = dispatch(
    {
      factoryEnabled: enabled,
      trigger: {
        type: "poll",
        buildRequests: builds,
        fixRequests: fixes,
        ciFailures: red,
        factoryPrs: ours,
        qaCandidates: finished,
        running,
      },
    },
    factoryConfig,
  )
  for (const action of applyActions(actions, { notify: notifyDesktop })) startRun(action)
}

/**
 * Starts one run as a detached process, so it outlives this poll loop, and
 * records it so the next poll knows it is going.
 *
 * @param {Extract<import("../dispatcher.mjs").Action, { type: "run-station" }>} action
 */
function startRun(action) {
  const { station, subject } = action
  const planned = plan(action)
  if (!planned) return
  const { runner, plan: { agents }, what } = planned
  const log = logPath(local.stateDir, action)
  mkdirSync(dirname(resolve(repoRoot, log)), { recursive: true })
  const output = openSync(resolve(repoRoot, log), "a")

  const child = spawn(process.execPath, [join(repoRoot, runner), JSON.stringify(action)], {
    cwd: repoRoot,
    detached: true,
    stdio: ["ignore", output, output],
    windowsHide: true,
  })
  if (child.pid === undefined) throw new Error(`Couldn't start the ${station} of ${subject.kind} #${subject.number}`)
  child.unref()

  writeRunRecord(stateDir, {
    station,
    subject,
    agents,
    pid: child.pid,
    log,
    startedAt: new Date().toISOString(),
  })
  console.log(`Started ${what} for ${subject.kind} #${subject.number} (${agents} agents). Log: ${log}`)
}

/**
 * Which runner a station's run needs, and how to say what it is doing. One
 * place knows the mapping, so a new polled station is one entry rather than a
 * third arm on three cascades.
 *
 * @param {Extract<import("../dispatcher.mjs").Action, { type: "run-station" }>} action
 * @returns {{ runner: string, plan: { agents: number }, what: string } | null}
 */
function plan({ build, fix, ci, feedback, qa }) {
  if (build) {
    return { runner: "factory/local/run-build.mjs", plan: build, what: `${build.skill} on ${build.branch}` }
  }
  if (fix) {
    return {
      runner: "factory/local/run-fix.mjs",
      plan: fix,
      what: `fix round ${fix.round}/${fix.roundsAllowed} on ${fix.branch}`,
    }
  }
  if (ci) {
    return {
      runner: "factory/local/run-ci-fix.mjs",
      plan: ci,
      what: `CI-fix round ${ci.round}/${ci.roundsAllowed} of run(s) ${ci.runIds.join(", ")} on ${ci.branch}`,
    }
  }
  if (feedback) {
    return {
      runner: "factory/local/run-ship.mjs",
      plan: feedback,
      what: `ship round ${feedback.round}/${feedback.roundsAllowed} answering ${feedback.threads.length} comment(s) on ${feedback.branch}`,
    }
  }
  if (qa) {
    return {
      runner: "factory/local/run-qa.mjs",
      plan: qa,
      what: `QA round ${qa.round}/${qa.roundsAllowed} of spec #${qa.spec} (${qa.criteria.length} criteria) on ${qa.branch}`,
    }
  }
  return null
}
