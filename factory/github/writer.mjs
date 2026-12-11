// @ts-check

import { gh } from "./gh.mjs"

/**
 * The GitHub writer: applies the dispatcher's label, comment, review-reply,
 * base-merge, CI-re-run, ready-for-review and ticket-filing actions via
 * `gh`. `run-station` actions aren't GitHub writes; they're
 * returned for the caller (the station workflow or the local orchestrator) to
 * act on.
 * `notify` actions go to the `notify` callback when there is one (the local
 * orchestrator's desktop notifier); Actions has no desktop, so they're logged.
 * Thin by design and not unit tested.
 *
 * @typedef {import("../dispatcher.mjs").Action} Action
 * @typedef {Extract<Action, { type: "notify" }>} Notification
 */

/** GitHub rejects comment bodies over 65,536 characters. */
const MAX_COMMENT_LENGTH = 65_000

/**
 * @param {Action[]} actions
 * @param {{ notify?: (notification: Notification) => void }} [options]
 * @returns {Extract<Action, { type: "run-station" }>[]} the stations to run
 */
export function applyActions(actions, { notify } = {}) {
  /** @type {Extract<Action, { type: "run-station" }>[]} */
  const stationsToRun = []
  for (const action of actions) {
    // PRs share issues' number space, labels and conversation comments, so
    // the issues endpoints cover both kinds of subject.
    const issuePath = `repos/{owner}/{repo}/issues/${action.subject.number}`
    switch (action.type) {
      case "run-station":
        stationsToRun.push(action)
        break
      case "add-label":
        gh(["api", "--method", "POST", `${issuePath}/labels`, "-f", `labels[]=${action.label}`])
        break
      case "remove-label":
        removeLabel(issuePath, action.label)
        break
      case "comment":
        gh(["api", "--method", "POST", `${issuePath}/comments`, "-F", "body=@-"], {
          input: truncate(action.body),
        })
        break
      case "reply-to-thread":
        replyToThread(action.threadId, action.body)
        break
      case "update-branch":
        updateBranch(action.subject.number)
        break
      case "ready-for-review":
        // Gate B. The only thing in the factory that says "your turn", and
        // the furthest it goes: it never merges.
        gh(["pr", "ready", String(action.subject.number)])
        break
      case "create-ticket":
        createTicket(action)
        break
      case "rerun-ci":
        // --failed: only the jobs that failed, so a green half of the matrix
        // isn't paid for twice.
        for (const runId of action.runIds) gh(["run", "rerun", String(runId), "--failed"])
        break
      case "notify":
        if (notify) notify(action)
        else console.log(`No desktop to notify here: ${action.title}`)
        break
    }
    console.log(`Applied: ${describe(action)}`)
  }
  return stationsToRun
}

/**
 * Files a ticket under its spec, so the Build station picks it up on the next
 * poll as part of that spec's task graph. Two calls, because `gh issue
 * create` can't set a parent: the issue, then the link.
 *
 * A ticket that is created but can't be linked is left in place and said so
 * in the log rather than deleted — an orphan ticket the maintainer can
 * re-parent is better than losing what QA found.
 *
 * @param {Extract<Action, { type: "create-ticket" }>} action
 */
function createTicket({ parent, title, body, labels }) {
  const created = gh(
    ["issue", "create", "--title", title, "--body-file", "-", ...labels.flatMap((label) => ["--label", label])],
    { input: body },
  ).trim()
  const number = created.split("/").pop()

  try {
    gh(["issue", "edit", String(number), "--parent", String(parent)])
  } catch (error) {
    console.log(`Filed ${created} but couldn't make it a sub-issue of #${parent}; re-parent it by hand.\n${String(error)}`)
  }
  console.log(`Filed ${created} under #${parent}`)
}

/**
 * Merges a PR's base branch into it. `gh pr update-branch` does the merge
 * server-side; run locally it is the maintainer's token that makes the merge
 * commit, so the push runs CI on what will actually be merged — which is the
 * whole point of doing it now rather than at Gate B. The default is a merge,
 * not a rebase: a rebase would need a force-push, which the factory's
 * guardrail blocks.
 *
 * A refusal is logged rather than thrown. GitHub recomputes mergeability
 * lazily, so a merge the dispatcher saw as clean can be refused by the time
 * it is asked for — and this one PR's merge isn't worth abandoning the rest
 * of the poll's actions for. The next poll sees the branch still behind and
 * asks again; a merge that is genuinely impossible comes back as a conflict,
 * which escalates.
 *
 * @param {number} pr
 */
function updateBranch(pr) {
  try {
    gh(["pr", "update-branch", String(pr)])
  } catch (error) {
    console.log(`Couldn't merge the base into PR #${pr}; the next poll tries again.\n${String(error)}`)
  }
}

/**
 * One reply on a review thread, added to the conversation and nothing more:
 * the factory never resolves a thread, because whoever asked decides when
 * they have their answer. The footer is how the next poll tells a thread it
 * has already answered from one still waiting.
 *
 * @param {string} threadId
 * @param {string} body
 */
function replyToThread(threadId, body) {
  gh(
    [
      "api",
      "graphql",
      "-f",
      `query=${ADD_THREAD_REPLY}`,
      "-F",
      `threadId=${threadId}`,
      "-F",
      "body=@-",
    ],
    { input: truncate(body) },
  )
}

const ADD_THREAD_REPLY = `
mutation($threadId: ID!, $body: String!) {
  addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $threadId, body: $body }) {
    comment { id }
  }
}`

/**
 * Removing a label that isn't there is not an error.
 *
 * @param {string} issuePath
 * @param {string} label
 */
function removeLabel(issuePath, label) {
  try {
    gh(["api", "--method", "DELETE", `${issuePath}/labels/${encodeURIComponent(label)}`])
  } catch (error) {
    if (!/HTTP 404/.test(String(/** @type {{ stderr?: unknown }} */ (error).stderr ?? error))) throw error
  }
}

/** @param {string} body */
function truncate(body) {
  return body.length <= MAX_COMMENT_LENGTH
    ? body
    : `${body.slice(0, MAX_COMMENT_LENGTH)}\n\n…(truncated; see the workflow run for the full output)`
}

/** @param {Action} action */
function describe(action) {
  const target = `${action.subject.kind} #${action.subject.number}`
  switch (action.type) {
    case "run-station":
      return `run ${action.station} station on ${target}`
    case "add-label":
      return `add ${action.label} to ${target}`
    case "remove-label":
      return `remove ${action.label} from ${target}`
    case "comment":
      return `comment on ${target}`
    case "reply-to-thread":
      return `reply to review thread ${action.threadId} on ${target}`
    case "update-branch":
      return `merge ${action.base} into ${target}`
    case "ready-for-review":
      return `mark ${target} ready for review`
    case "create-ticket":
      return `file a ticket under #${action.parent} from ${target}`
    case "rerun-ci":
      return `re-run the failed jobs of ${action.runIds.join(", ")} for ${target}`
    case "notify":
      return `notify about ${target}`
  }
}
