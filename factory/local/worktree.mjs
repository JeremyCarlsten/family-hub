// @ts-check

/**
 * The worktrees local stations work in, beside the clone rather than inside
 * it. Branch names are deterministic, so a run restarted after a crash finds
 * the worktree (or the branch, locally or on origin) the last one left.
 */

import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { resolve } from "node:path"

/**
 * What an agent working in a branch's worktree obeys from that branch, and so
 * has to be the maintainer's own rather than the branch's:
 *
 * - `.claude/` — settings, hooks, skills, agents, all loaded from the
 *   directory the agent runs in;
 * - `.mcp.json` — project MCP servers, likewise;
 * - `factory/guardrails/` and `factory/identity.mjs` — the code those hooks
 *   execute. The merge guardrail (#480) is registered as
 *   `node "$CLAUDE_PROJECT_DIR/factory/guardrails/pretooluse-hook.mjs"`, and
 *   `$CLAUDE_PROJECT_DIR` is the worktree, so the guard would otherwise be
 *   the branch's copy of itself.
 *
 * The rest of `factory/` is deliberately not here: the station runners are
 * started from the orchestrator's own clone, not the worktree, so a branch's
 * copy of them never runs — and guarding the whole tree would refuse every
 * PR that builds the factory, which is most of them.
 *
 * `vetted-paths.story.test.ts` follows the hook command's imports and fails
 * if any of that code moves outside this set, so the list can't drift.
 */
export const VETTED_PATHS = Object.freeze([".claude", ".mcp.json", "factory/guardrails", "factory/identity.mjs"])

/**
 * @param {string} repoRoot
 */
function gitIn(repoRoot) {
  return (/** @type {string[]} */ args, /** @type {string} */ cwd = repoRoot) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] })
}

/**
 * @param {{
 *   repoRoot: string,
 *   worktreeRoot: string,
 *   branch: string,
 *   createFrom?: string,
 *   fastForward?: boolean,
 * }} options
 *   `createFrom` is the branch to start from when `branch` doesn't exist yet
 *   (a build's integration branch); without it, the branch must already
 *   exist, as a PR's does. `fastForward` brings an existing worktree up to
 *   origin, which a fix needs so it works on what the review reviewed.
 * @returns {string} the worktree's path
 */
export function prepareWorktree({ repoRoot, worktreeRoot, branch, createFrom, fastForward = false }) {
  const git = gitIn(repoRoot)
  const refExists = (/** @type {string} */ ref) => {
    try {
      git(["rev-parse", "--verify", "--quiet", ref])
      return true
    } catch {
      return false
    }
  }

  const dir = resolve(repoRoot, worktreeRoot, branch.replaceAll("/", "-"))
  git(["fetch", "origin", "--prune"])

  if (existsSync(dir)) {
    // `--ff-only` rather than a reset: local commits that aren't on origin
    // mean something unfinished, which is the maintainer's call, not ours.
    if (fastForward && refExists(`refs/remotes/origin/${branch}`)) git(["merge", "--ff-only", `origin/${branch}`], dir)
    return dir
  }

  if (refExists(`refs/heads/${branch}`)) {
    git(["worktree", "add", dir, branch])
  } else if (refExists(`refs/remotes/origin/${branch}`)) {
    git(["worktree", "add", "--track", "-b", branch, dir, `origin/${branch}`])
  } else if (createFrom) {
    git(["worktree", "add", "--no-track", "-b", branch, dir, `origin/${createFrom}`])
  } else {
    throw new Error(`Branch ${branch} doesn't exist locally or on origin.`)
  }
  return dir
}

/**
 * What a branch carries of its own in the paths that configure or run the
 * factory's agents, against the base branch — the maintainer's copy,
 * reviewed on master.
 *
 * An agent working *in* a branch's worktree obeys that branch's agent
 * configuration and runs that branch's copy of the code behind the factory's
 * hooks, the merge guardrail included. So a branch differing in any of it is
 * a branch the factory won't run an unattended agent in — whether it edits
 * those files or merely forked before they landed. The Actions review station
 * can overwrite them with master's, because its checkout is read-only; a
 * station that commits can't, since that would stage a change its agent might
 * commit. It escalates instead, and the maintainer fixes that PR by hand.
 *
 * @param {{ repoRoot: string, branch: string, baseBranch: string }} options
 * @returns {string[]} the differing paths; empty when the branch carries none of its own
 */
export function unvettedAgentSetup({ repoRoot, branch, baseBranch }) {
  const git = gitIn(repoRoot)
  const changed = git(["diff", "--name-only", `origin/${baseBranch}`, branch, "--", ...VETTED_PATHS])
  return changed.split(/\r?\n/).filter((line) => line.trim() !== "")
}

/**
 * How a local station hands that decision back: the paths the branch carries
 * of its own, what the station therefore didn't do, and the question the
 * maintainer answers. Every station words this the same way, because it is
 * the same refusal (#502).
 *
 * @param {{
 *   paths: readonly string[],
 *   didNotDo: string,
 *   question: string,
 *   recommendation: string,
 * }} refusal
 *   `didNotDo` completes "So the …", e.g. "CI-fix station didn't run.
 *   Nothing was committed or pushed."
 * @returns {{ outcome: "escalated", report: string, questions: { question: string, recommendation: string }[] }}
 */
export function unvettedSetupEscalation({ paths, didNotDo, question, recommendation }) {
  const listed = paths
    .slice(0, 20)
    .map((path) => `- \`${path}\``)
    .join("\n")
  const rest = paths.length > 20 ? `\n- …and ${paths.length - 20} more` : ""
  return {
    outcome: "escalated",
    report:
      "An agent working in this branch would obey its agent configuration and run its copy of the code behind the " +
      "factory's own hooks — the merge guardrail among them. This branch carries its own:\n\n" +
      `${listed}${rest}\n\nSo the ${didNotDo}`,
    questions: [{ question, recommendation }],
  }
}
