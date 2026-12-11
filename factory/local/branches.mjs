// @ts-check

/**
 * Where a factory branch stands against the branch it will merge into (#486),
 * read from the local clone's `origin/*` refs rather than from GitHub.
 *
 * GitHub's own answer to both questions is the `mergeable` /
 * `mergeStateStatus` pair, which is computed lazily and reports `UNKNOWN`
 * until it isn't — so a poll would sometimes see "no idea" and sometimes see
 * a stale yes. `git` knows both for certain from the refs it already fetched,
 * and the orchestrator has a clone anyway.
 *
 * Thin by design and not unit tested; the dispatcher owns what to do about
 * either answer.
 */

import { execFileSync } from "node:child_process"

/**
 * @param {string[]} args
 * @param {string} repoRoot
 * @returns {{ status: number, stdout: string }}
 *   `status` rather than a throw: both questions below are asked with a
 *   command whose non-zero exit *is* the answer.
 */
function git(args, repoRoot) {
  try {
    return { status: 0, stdout: execFileSync("git", args, { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) }
  } catch (error) {
    const failure = /** @type {{ status?: number, stdout?: string }} */ (error)
    return { status: failure.status ?? 1, stdout: failure.stdout ?? "" }
  }
}

/**
 * Brings `origin/*` up to date, which both answers below are read from. One
 * fetch per poll, rather than one per PR.
 *
 * @param {string} repoRoot
 */
export function fetchOrigin(repoRoot) {
  const { status } = git(["fetch", "origin", "--prune"], repoRoot)
  // A fetch that failed leaves stale refs, which would make a branch look
  // behind (or not) on last poll's information. Saying so beats a silent
  // wrong answer; the next poll fetches again.
  if (status !== 0) console.log("Couldn't fetch origin; branch state below is as of the last successful fetch.")
}

/**
 * Whether `base` has commits that `branch` doesn't — the "master has moved on
 * under this PR" the Ship station merges away.
 *
 * @param {{ repoRoot: string, branch: string, base: string }} refs
 * @returns {boolean}
 */
export function isBehind({ repoRoot, branch, base }) {
  const { status } = git(["merge-base", "--is-ancestor", `origin/${base}`, `origin/${branch}`], repoRoot)
  return status !== 0
}

/**
 * The files that stop `base` being merged into `branch`, or none when the
 * merge would go through. `git merge-tree` does the merge in memory, so
 * asking costs no checkout and leaves no half-merged worktree behind; it
 * exits non-zero with the conflicted paths listed after the tree it wrote.
 *
 * A branch whose refs can't be read at all (a deleted base, a shallow clone)
 * reports no conflicts: the dispatcher then tries the merge, and GitHub
 * refusing it is a clearer failure than a guess here.
 *
 * @param {{ repoRoot: string, branch: string, base: string }} refs
 * @returns {string[]}
 */
export function mergeConflicts({ repoRoot, branch, base }) {
  const { status, stdout } = git(
    ["merge-tree", "--write-tree", "--name-only", `origin/${branch}`, `origin/${base}`],
    repoRoot,
  )
  if (status === 0) return []

  // Line 1 is the tree `merge-tree` wrote; the conflicted paths follow, and
  // an informational block after a blank line follows them.
  const [, ...rest] = stdout.split(/\r?\n/)
  /** @type {string[]} */
  const paths = []
  for (const line of rest) {
    if (line.trim() === "") break
    paths.push(line.trim())
  }
  return paths
}
