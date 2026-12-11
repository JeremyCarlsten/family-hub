#!/usr/bin/env node
// @ts-check

/**
 * Runs one CI-fix round to completion (#485): prepares a worktree on the
 * PR's branch, hands the failing run's log to an agent, and lets the
 * dispatcher decide what happens next — nothing more if the branch was fixed
 * (that push runs CI again by itself), one re-run if the failure wasn't the
 * branch's fault, or an escalation once the branch is out of attempts.
 *
 * Fixing CI runs locally rather than in Actions for the same reason fixing a
 * review does: it pushes, and a push made with Actions' GITHUB_TOKEN starts
 * no workflow run, so the fix would never be checked.
 *
 * The agent runs unattended in the PR's own worktree, so it obeys that
 * branch's agent configuration and runs that branch's hook code — the merge
 * guardrail among it. A branch carrying any of that of its own is never run
 * in: it escalates instead. Red CI makes that more likely than a review does,
 * since a branch is sometimes red *because* of what it did to those files.
 *
 * Usage: run-ci-fix.mjs '<run-station action as JSON>'
 */

import { readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { ciVerdict } from "../ci-report.mjs"
import { factoryConfig } from "../config.mjs"
import { fillTemplate, reportStationFinished, runStationAgent } from "./agent-run.mjs"
import { failedRunLog } from "./reader.mjs"
import { logPath } from "./runs.mjs"
import { prepareWorktree, unvettedAgentSetup, unvettedSetupEscalation } from "./worktree.mjs"

/**
 * @typedef {import("../dispatcher.mjs").Action} Action
 * @typedef {import("./agent-run.mjs").Finished} Finished
 * @typedef {Extract<Action, { type: "run-station" }> & { ci: import("../dispatcher.mjs").CiFixPlan }} CiFixAction
 */

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const { baseBranch, local, models } = factoryConfig
const stateDir = resolve(repoRoot, local.stateDir)

/** @type {CiFixAction} */
const action = JSON.parse(process.argv[2] ?? "null")
if (!action?.ci) {
  console.error("Usage: run-ci-fix.mjs '<run-station action as JSON>'")
  process.exit(1)
}
const { subject, ci } = action
const log = logPath(local.stateDir, action)

console.log(
  `\n=== ${new Date().toISOString()} · CI-fix round ${ci.round}/${ci.roundsAllowed} of PR #${subject.number} on ${ci.branch} (runs ${ci.runIds.join(", ")})`,
)

/** @type {Finished} */
let finished
try {
  const worktree = prepareWorktree({
    repoRoot,
    worktreeRoot: local.worktreeRoot,
    branch: ci.branch,
    fastForward: true,
  })

  const unvetted = unvettedAgentSetup({ repoRoot, branch: ci.branch, baseBranch })
  finished =
    unvetted.length > 0
      ? refuseUnvettedSetup(unvetted)
      : await runStationAgent({
          action,
          stateDir,
          cwd: worktree,
          model: models.ciFix,
          permissionMode: local.buildPermissionMode,
          prompt: fillTemplate(readFileSync(join(repoRoot, "factory/local/ci-fix-instructions.md"), "utf8"), {
            pr: subject.number,
            branch: ci.branch,
            baseBranch,
            workflows: ci.workflows.join(", "),
            round: ci.round,
            roundsAllowed: ci.roundsAllowed,
            rerunVerdict: ci.rerunsLeft > 0 ? allowedRerun() : refusedRerun(),
            failureLog: failingRuns(ci.runIds, ci.workflows),
          }),
        })
} catch (error) {
  finished = { outcome: "failed", report: `The CI-fix runner failed: ${/** @type {Error} */ (error).message}` }
}

const verdict = finished.outcome === "succeeded" ? ciVerdict(finished.report) : null
console.log(`=== ${new Date().toISOString()} · ${finished.outcome}${verdict ? ` (${verdict})` : ""}`)
reportStationFinished({
  action,
  stateDir,
  log,
  // The re-run budget this round started with: the dispatcher spends it on
  // an `infra` verdict and stops when there is none left.
  finished: { ...finished, ci: { verdict, runIds: ci.runIds, rerunsLeft: ci.rerunsLeft } },
})

/**
 * Every failed run's log, each under the workflow it came from, so one round
 * sees all of a PR's failures instead of fixing one and leaving it red.
 *
 * @param {readonly number[]} runIds
 * @param {readonly string[]} workflows
 * @returns {string}
 */
function failingRuns(runIds, workflows) {
  return runIds
    .map((runId, index) => `### ${workflows[index] ?? "CI"} (run ${runId})\n\n${failedRunLog(runId)}`)
    .join("\n\n")
}

/** @returns {string} */
function allowedRerun() {
  return (
    "If the failure has nothing to do with this branch — a flaky test, a timeout, a registry or network error, a " +
    "runner that died — say so with `**CI verdict:** infra` and change nothing. The factory will re-run the failed " +
    "jobs once. Don't use this to get past a failure you can't work out: say what you found and escalate instead."
  )
}

/** @returns {string} */
function refusedRerun() {
  return (
    "This branch has already had its one re-run, so `**CI verdict:** infra` buys nothing now: the factory will stop " +
    "and ask the maintainer. If the failure really isn't the branch's fault, say so in your report with that verdict " +
    "and let it stop — fixing the check itself is a decision for the maintainer, not a drive-by change here."
  )
}

/**
 * An agent in this worktree would obey the branch's own hooks, permissions
 * and skills, and run the branch's copy of the code those hooks execute,
 * rather than the maintainer's. Nobody is watching, so the station doesn't
 * run at all; it hands the decision back.
 *
 * @param {string[]} paths
 * @returns {Finished}
 */
function refuseUnvettedSetup(paths) {
  console.log(`Refusing to run: ${ci.branch} carries its own agent setup (${paths.length} path(s)).`)
  return unvettedSetupEscalation({
    paths,
    didNotDo: "CI-fix station didn't run. Nothing was committed or pushed, and CI is still red.",
    question: `How should PR #${subject.number}'s red ${ci.workflows.join(", ")} run be fixed?`,
    recommendation:
      "By hand — the factory only runs its agents under master's configuration and code, and a branch that changes " +
      "the guardrail is exactly the branch whose red CI it shouldn't be let loose on.",
  })
}
