// @ts-check

/**
 * Who the factory trusts (#478). One rule, used wherever the factory decides
 * whether something it read came from its own side of the fence:
 *
 * - the dispatcher, before running a station on an issue or PR;
 * - the review station, before putting an issue's comments in a prompt;
 * - the fix station, before taking a comment as the review to act on.
 *
 * Trust is the account, never the content: a comment body can quote any
 * marker, so a station's footer proves nothing on its own.
 */

/** GitHub's author_association values that mean "can write to this repo". */
const REPO_ACCESS = new Set(["OWNER", "MEMBER", "COLLABORATOR"])

/**
 * @typedef {{ login: string, association: string }} Author
 */

/**
 * @param {string} association GitHub's author_association (OWNER, MEMBER, COLLABORATOR, NONE, …)
 * @returns {boolean}
 */
export function hasRepoAccess(association) {
  return REPO_ACCESS.has(association)
}

/**
 * Whether what this account wrote can be acted on: someone with access to
 * the repo, or one of the identities the factory itself posts as.
 *
 * @param {Author} author
 * @param {{ botActors: readonly string[] }} config
 * @returns {boolean}
 */
export function isTrusted({ login, association }, config) {
  return hasRepoAccess(association) || config.botActors.includes(login)
}

/**
 * Whether a review comment on one of the factory's PRs is one it answers
 * (#486). Anyone who can write to the repo, plus the review bots the
 * maintainer has installed — a bot reviewer has no repo access, and
 * answering it is the whole point of the Ship station.
 *
 * Still the account and not the content: a review comment becomes a work
 * order for an unattended agent, so a drive-by commenter on a factory PR is
 * read by nobody.
 *
 * @param {Author} author
 * @param {{ botActors: readonly string[], ship?: { reviewers?: readonly string[] } }} config
 * @returns {boolean}
 */
export function isReviewer(author, config) {
  return isTrusted(author, config) || (config.ship?.reviewers ?? []).includes(author.login)
}
