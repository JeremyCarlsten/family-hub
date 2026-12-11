#!/usr/bin/env node
// @ts-check

/**
 * CI entry point for the factory master-push check (job "Factory merge
 * guardrail" in .github/workflows/ci.yml). Reads the commits a push added to
 * master's first-parent line, asks GitHub which merged PR each belongs to, and
 * fails if a factory commit reached master without a PR merge. The decision
 * lives in master-push-check.mjs.
 *
 * Usage: node factory/guardrails/master-push-ci.mjs <before-sha> <after-sha>
 * Needs GITHUB_REPOSITORY and GH_TOKEN (for `gh api`) and a full-history checkout.
 */

import { execFileSync } from "node:child_process"

import { PROTECTED_BRANCHES } from "../identity.mjs"
import { checkMasterPush } from "./master-push-check.mjs"

const [before, after] = process.argv.slice(2)
const repository = process.env.GITHUB_REPOSITORY
if (!after || !repository) {
  console.error("Usage: master-push-ci.mjs <before-sha> <after-sha> (with GITHUB_REPOSITORY set)")
  process.exit(1)
}

const commits = pushedFirstParentCommits(before, after).map((commit) => ({
  ...commit,
  mergedPullRequest: mergedPullRequestIntoProtectedBranch(commit.sha),
}))
const violations = checkMasterPush(commits)

console.log(`Checked ${commits.length} commit(s) on master's first-parent line.`)
for (const violation of violations) {
  console.log(`::error title=Factory commit on master::${violation.sha.slice(0, 7)} ${violation.subject}: ${violation.reason}`)
}
process.exit(violations.length === 0 ? 0 : 1)

/**
 * The commits the push added to master's first-parent line. When the push
 * has no usable base (a new branch, or a force-push whose old head is gone),
 * only the new head is checked.
 *
 * @param {string | undefined} base
 * @param {string} head
 */
function pushedFirstParentCommits(base, head) {
  const range = base && !/^0+$/.test(base) && commitExists(base) ? [head, `^${base}`] : ["-1", head]
  const output = git(["log", "--first-parent", "--format=%H%x1f%s%x1f%ae%x1f%ce%x1e", ...range])
  return output
    .split("\x1e")
    .map((record) => record.trim())
    .filter(Boolean)
    .map((record) => {
      const [sha, subject, authorEmail, committerEmail] = record.split("\x1f")
      return { sha, subject, authorEmail, committerEmail }
    })
}

/**
 * The PR merged into master/main that GitHub associates with the commit. A
 * failed lookup counts as "no PR", which fails a factory commit rather than
 * letting it through.
 *
 * @param {string} sha
 * @returns {number | null}
 */
function mergedPullRequestIntoProtectedBranch(sha) {
  try {
    const pulls = /** @type {{ number: number, merged_at: string | null, base: { ref: string } }[]} */ (
      JSON.parse(
        execFileSync("gh", ["api", `repos/${repository}/commits/${sha}/pulls`], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "pipe"],
        }),
      )
    )
    const merged = pulls.find((pull) => pull.merged_at !== null && PROTECTED_BRANCHES.includes(pull.base.ref))
    return merged ? merged.number : null
  } catch (error) {
    console.log(`::warning::Could not look up the pull request for ${sha}: ${String(error).split("\n")[0]}`)
    return null
  }
}

/** @param {string} sha */
function commitExists(sha) {
  try {
    git(["cat-file", "-e", `${sha}^{commit}`])
    return true
  } catch {
    return false
  }
}

/** @param {string[]} args */
function git(args) {
  return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
}
