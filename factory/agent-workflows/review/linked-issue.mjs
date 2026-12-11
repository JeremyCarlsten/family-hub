// @ts-check

/**
 * The review station's Spec source: the issue a PR implements, rendered for
 * the agent's prompt.
 */

import { hasRepoAccess } from "../../trust.mjs"

/**
 * The issue the PR implements: a closing keyword in its body, else the
 * number in a `feature/<n>-…` branch name (this repo's convention).
 *
 * @param {{ body: string, headRefName: string }} pr
 * @returns {number | null}
 */
export function linkedIssueNumber({ body, headRefName }) {
  const closing = (body ?? "").match(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#(\d+)/i)
  if (closing) return Number(closing[1])
  const branch = headRefName.match(/^[a-z]+\/(\d+)-/)
  return branch ? Number(branch[1]) : null
}

/**
 * @typedef {{ author: { login: string }, authorAssociation: string, body: string }} IssueComment
 * @typedef {{ title: string, body: string, comments: IssueComment[] }} Issue
 */

/**
 * The issue's title, body and comments from people with access to the repo,
 * as `gh issue view --json title,body,comments` returns them.
 *
 * @param {Issue} issue
 * @returns {string}
 */
export function linkedIssueSpec({ title, body, comments }) {
  // Anyone else's comment never reaches the agent.
  const trusted = comments.filter((comment) => hasRepoAccess(comment.authorAssociation))
  return [
    `Title: ${title}`,
    "",
    body || "(empty)",
    ...trusted.map((comment) => `\n--- Comment by @${comment.author.login}\n\n${comment.body}`),
  ].join("\n")
}
