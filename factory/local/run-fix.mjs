#!/usr/bin/env node
// @ts-check

/**
 * Runs one fix round to completion (#484): prepares a worktree on the PR's
 * branch, hands the review station's findings to a fix agent, and lets the
 * dispatcher decide what happens next — normally a fresh review of what the
 * agent pushed, or an escalation if it got stuck.
 *
 * Fixing runs locally rather than in Actions because it has to push to the
 * PR branch and then re-trigger the review, and label or push events made
 * with Actions' GITHUB_TOKEN start no workflow run.
 *
 * The agent runs unattended in the PR's own worktree, so it obeys that
 * branch's agent configuration and runs that branch's hook code — the merge
 * guardrail among it. A branch carrying any of that of its own is therefore
 * never run in: it escalates to the maintainer instead.
 *
 * Usage: run-fix.mjs '<run-station action as JSON>'
 */

import { readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { factoryConfig } from "../config.mjs"
import { factoryComments, latestStationComment } from "../github/pr-history.mjs"
import { fillTemplate, reportStationFinished, runStationAgent } from "./agent-run.mjs"
import { logPath } from "./runs.mjs"
import { prepareWorktree, unvettedAgentSetup, unvettedSetupEscalation } from "./worktree.mjs"

/**
 * @typedef {import("../dispatcher.mjs").Action} Action
 * @typedef {import("./agent-run.mjs").Finished} Finished
 * @typedef {Extract<Action, { type: "run-station" }> & { fix: import("../dispatcher.mjs").FixPlan }} FixAction
 */

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const { baseBranch, local, models, reviewLoop } = factoryConfig
const stateDir = resolve(repoRoot, local.stateDir)

/** @type {FixAction} */
const action = JSON.parse(process.argv[2] ?? "null")
if (!action?.fix) {
  console.error("Usage: run-fix.mjs '<run-station action as JSON>'")
  process.exit(1)
}
const { subject, fix } = action
const log = logPath(local.stateDir, action)

console.log(
  `\n=== ${new Date().toISOString()} · fix round ${fix.round}/${fix.roundsAllowed} of PR #${subject.number} on ${fix.branch}`,
)

/** @type {Finished} */
let finished
try {
  // The review the fix answers, from the comments the factory may act on
  // (`pr-history.mjs` filters by author). Without it there is nothing to fix,
  // and a fix agent left to find its own work would rewrite what it fancied.
  const review = latestStationComment(reviewLoop.reviewStation, factoryComments(subject.number, factoryConfig))
  if (!review) throw new Error(`No ${reviewLoop.reviewStation} station comment on PR #${subject.number} to fix.`)

  const worktree = prepareWorktree({
    repoRoot,
    worktreeRoot: local.worktreeRoot,
    branch: fix.branch,
    fastForward: true,
  })

  const unvetted = unvettedAgentSetup({ repoRoot, branch: fix.branch, baseBranch })
  finished =
    unvetted.length > 0
      ? refuseUnvettedSetup(unvetted)
      : await runStationAgent({
          action,
          stateDir,
          cwd: worktree,
          model: models.fix,
          permissionMode: local.buildPermissionMode,
          prompt: fillTemplate(readFileSync(join(repoRoot, "factory/local/fix-instructions.md"), "utf8"), {
            pr: subject.number,
            branch: fix.branch,
            baseBranch,
            round: fix.round,
            roundsAllowed: fix.roundsAllowed,
            review,
          }),
        })
} catch (error) {
  finished = { outcome: "failed", report: `The fix runner failed: ${/** @type {Error} */ (error).message}` }
}

console.log(`=== ${new Date().toISOString()} · ${finished.outcome}`)
reportStationFinished({ action, stateDir, log, finished })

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
  console.log(`Refusing to run: ${fix.branch} carries its own agent setup (${paths.length} path(s)).`)
  return unvettedSetupEscalation({
    paths,
    didNotDo: "fix station didn't run. Nothing was committed or pushed.",
    question: `How should PR #${subject.number}'s review findings be fixed?`,
    recommendation:
      "By hand, or by landing that change first — the factory only runs its agents under master's configuration and code. " +
      `Take \`${factoryConfig.stations[reviewLoop.fixStation].triggerLabel}\` off too if you'd rather it left this PR alone.`,
  })
}
