#!/usr/bin/env node
// @ts-check

/**
 * Runs one Ship round to completion (#486): prepares a worktree on the PR's
 * branch, hands an agent the review comments still waiting for an answer, and
 * lets the dispatcher post each answer on the thread that asked for it.
 *
 * Answering runs locally rather than in Actions for the same reason fixing a
 * review or red CI does: answering usually means committing and pushing, and
 * a push made with Actions' GITHUB_TOKEN starts no workflow run, so the fix
 * would never be checked.
 *
 * The agent runs unattended in the PR's own worktree, so it obeys that
 * branch's agent configuration and runs that branch's hook code — the merge
 * guardrail among it. A branch carrying any of that of its own is never run
 * in: it escalates instead.
 *
 * Usage: run-ship.mjs '<run-station action as JSON>'
 */

import { readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { factoryConfig } from "../config.mjs"
import { fillTemplate, reportStationFinished, runStationAgent } from "./agent-run.mjs"
import { logPath } from "./runs.mjs"
import { prepareWorktree, unvettedAgentSetup, unvettedSetupEscalation } from "./worktree.mjs"

/**
 * @typedef {import("../dispatcher.mjs").Action} Action
 * @typedef {import("../dispatcher.mjs").ReviewThread} ReviewThread
 * @typedef {import("./agent-run.mjs").Finished} Finished
 * @typedef {Extract<Action, { type: "run-station" }> & { feedback: import("../dispatcher.mjs").FeedbackPlan }} ShipAction
 */

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const { baseBranch, local, models } = factoryConfig
const stateDir = resolve(repoRoot, local.stateDir)

/** @type {ShipAction} */
const action = JSON.parse(process.argv[2] ?? "null")
if (!action?.feedback) {
  console.error("Usage: run-ship.mjs '<run-station action as JSON>'")
  process.exit(1)
}
const { subject, feedback } = action
const log = logPath(local.stateDir, action)

console.log(
  `\n=== ${new Date().toISOString()} · ship round ${feedback.round}/${feedback.roundsAllowed} of PR #${subject.number} ` +
    `on ${feedback.branch} (${feedback.threads.length} comment(s))`,
)

/** @type {Finished} */
let finished
try {
  const worktree = prepareWorktree({
    repoRoot,
    worktreeRoot: local.worktreeRoot,
    branch: feedback.branch,
    fastForward: true,
  })

  const unvetted = unvettedAgentSetup({ repoRoot, branch: feedback.branch, baseBranch })
  finished =
    unvetted.length > 0
      ? refuseUnvettedSetup(unvetted)
      : await runStationAgent({
          action,
          stateDir,
          cwd: worktree,
          model: models.ship,
          permissionMode: local.buildPermissionMode,
          prompt: fillTemplate(readFileSync(join(repoRoot, "factory/local/ship-instructions.md"), "utf8"), {
            pr: subject.number,
            branch: feedback.branch,
            baseBranch,
            round: feedback.round,
            roundsAllowed: feedback.roundsAllowed,
            threadCount: feedback.threads.length,
            threads: describeThreads(feedback.threads),
          }),
        })
} catch (error) {
  finished = { outcome: "failed", report: `The ship runner failed: ${/** @type {Error} */ (error).message}` }
}

console.log(`=== ${new Date().toISOString()} · ${finished.outcome}`)
reportStationFinished({
  action,
  stateDir,
  log,
  // The threads this round was handed: the dispatcher posts a reply only for
  // one of these, so an id the agent invented goes nowhere.
  finished: { ...finished, feedback: { threadIds: feedback.threads.map((thread) => thread.id) } },
})

/**
 * The threads as the agent is handed them: each under the place in the diff
 * it was left, with the thread id it must copy into its reply.
 *
 * @param {readonly ReviewThread[]} threads
 * @returns {string}
 */
function describeThreads(threads) {
  return threads
    .map((thread) => {
      const where = thread.path ? `\`${thread.path}\`${thread.line === null ? "" : `:${thread.line}`}` : "the PR overall"
      // A thread only comes back after being answered if the reviewer replied,
      // so where there is a pushback it — not the opening comment — is what
      // this round has to address.
      const pushback = thread.pushback
        ? `\n\nThey have replied since the factory last answered this thread. **Answer this, not just the comment above:**\n\n` +
          `--- BEGIN REPLY ---\n${thread.pushback}\n--- END REPLY ---`
        : ""
      return (
        `## Thread \`${thread.id}\`\n\n` +
        `**From:** ${thread.author} · **On:** ${where}\n\n` +
        `--- BEGIN COMMENT ---\n${thread.comment}\n--- END COMMENT ---${pushback}`
      )
    })
    .join("\n\n")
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
  console.log(`Refusing to run: ${feedback.branch} carries its own agent setup (${paths.length} path(s)).`)
  return unvettedSetupEscalation({
    paths,
    didNotDo: "Ship station didn't run. Nothing was committed or pushed, and the comments are still unanswered.",
    question: `How should the ${feedback.threads.length} review comment(s) on PR #${subject.number} be answered?`,
    recommendation:
      "By hand — the factory only runs its agents under master's configuration and code, and a review comment about " +
      "the guardrail itself is exactly the one an agent shouldn't be answering from behind the branch's own copy of it.",
  })
}
