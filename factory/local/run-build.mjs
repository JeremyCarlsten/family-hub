#!/usr/bin/env node
// @ts-check

/**
 * Runs one build to completion: prepares the build's worktree on its
 * integration branch, runs the lead agent (headless Claude Code with
 * `/implement-spec` or `/implement`), then hands the outcome to the
 * dispatcher and applies what it decides. The orchestrator starts one of
 * these per build as a detached process, so a build outlives the
 * orchestrator; if both die, the next poll resumes the build from GitHub.
 *
 * Usage: run-build.mjs '<run-station action as JSON>'
 */

import { readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { factoryConfig } from "../config.mjs"
import { fillTemplate, reportStationFinished, runStationAgent } from "./agent-run.mjs"
import { logPath } from "./runs.mjs"
import { prepareWorktree } from "./worktree.mjs"

/**
 * @typedef {import("../dispatcher.mjs").Action} Action
 * @typedef {import("./agent-run.mjs").Finished} Finished
 * @typedef {Extract<Action, { type: "run-station" }> & { build: import("../dispatcher.mjs").BuildPlan }} BuildAction
 */

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const { baseBranch, local, models } = factoryConfig
const stateDir = resolve(repoRoot, local.stateDir)

/** @type {BuildAction} */
const action = JSON.parse(process.argv[2] ?? "null")
if (!action?.build) {
  console.error("Usage: run-build.mjs '<run-station action as JSON>'")
  process.exit(1)
}
const { subject, build } = action
const log = logPath(local.stateDir, action)

console.log(`\n=== ${new Date().toISOString()} · ${build.skill} #${subject.number} on ${build.branch} (${build.agents} agents)`)

/** @type {Finished} */
let finished
try {
  const worktree = prepareWorktree({
    repoRoot,
    worktreeRoot: local.worktreeRoot,
    branch: build.branch,
    createFrom: baseBranch,
  })
  finished = await runStationAgent({
    action,
    stateDir,
    cwd: worktree,
    model: models.buildLead,
    permissionMode: local.buildPermissionMode,
    instructions: buildInstructions(),
    prompt: `/${build.skill} #${subject.number}`,
  })
} catch (error) {
  finished = { outcome: "failed", report: `The build runner failed: ${/** @type {Error} */ (error).message}` }
}

console.log(`=== ${new Date().toISOString()} · ${finished.outcome}`)
reportStationFinished({ action, stateDir, log, finished })

function buildInstructions() {
  return fillTemplate(readFileSync(join(repoRoot, "factory/local/build-instructions.md"), "utf8"), {
    issue: subject.number,
    skill: build.skill,
    branch: build.branch,
    ticketBranchPrefix: build.ticketBranchPrefix,
    baseBranch,
    agents: build.agents,
    subagents: build.agents - 1,
    implementerModel: models.implementer,
  })
}
