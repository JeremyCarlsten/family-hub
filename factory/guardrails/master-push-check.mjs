// @ts-check

import { isFactoryCommit } from "../identity.mjs"

/** The committer GitHub records on merges it performs (merge, squash, rebase). */
const GITHUB_COMMITTER_EMAIL = "noreply@github.com"

/**
 * @typedef {object} MasterCommit
 * @property {string} sha
 * @property {string} subject
 * @property {string} authorEmail
 * @property {string} committerEmail
 * @property {number | null} mergedPullRequest the merged PR GitHub associates
 *   with this commit, or null when there is none
 */

/**
 * @typedef {{ sha: string, subject: string, reason: string }} Violation
 */

/**
 * Decides whether a push to master kept merge authority with the maintainer.
 *
 * `commits` are the commits the push added to master's first-parent line.
 * Commits a merge brought in through its second parent are not listed: the
 * merge commit stands for them. A factory commit on that line passes only
 * when GitHub committed it as the merge of a pull request (the squash or
 * rebase of a factory PR). Anything else means the factory put it on master
 * itself. (So the maintainer merges factory PRs on GitHub; a local
 * fast-forward of factory commits onto master would also fail.)
 *
 * @param {MasterCommit[]} commits
 * @returns {Violation[]} empty when the push is fine
 */
export function checkMasterPush(commits) {
  return commits
    .filter((commit) => isFactoryCommit(commit) && !landedThroughPullRequestMerge(commit))
    .map((commit) => ({
      sha: commit.sha,
      subject: commit.subject,
      reason:
        "A factory commit landed directly on master, not through a pull request the maintainer merged.",
    }))
}

/**
 * @param {MasterCommit} commit
 * @returns {boolean}
 */
function landedThroughPullRequestMerge(commit) {
  return commit.committerEmail.trim().toLowerCase() === GITHUB_COMMITTER_EMAIL && commit.mergedPullRequest !== null
}
