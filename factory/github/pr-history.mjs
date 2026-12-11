// @ts-check

/**
 * What the factory's own comments on a PR say about where it stands: the
 * review the fix station has to answer, and how many fix, CI-fix, Ship and QA
 * rounds the PR has had. Both readers (Actions and local) use this, so a round means
 * the same thing on both sides. Thin by design: the rules it applies live in
 * `../review-report.mjs`, `../ci-report.mjs`, `../trust.mjs` and
 * `../dispatcher.mjs`.
 *
 * Comments leave here already filtered by author, because a station's footer
 * is text anyone who can comment could quote, and the latest "review" on a
 * PR becomes the work order an unattended fix agent carries out.
 */

import { ciVerdict } from "../ci-report.mjs"
import { stationMarker } from "../dispatcher.mjs"
import { countRounds, lastUnblockedAt } from "../review-report.mjs"
import { isTrusted } from "../trust.mjs"
import { gh } from "./gh.mjs"

/**
 * @typedef {import("../dispatcher.mjs").DispatcherConfig} DispatcherConfig
 * @typedef {{ body: string, createdAt: string }} Comment
 */

/**
 * The conversation comments on a PR or issue that the factory may act on,
 * oldest first: the ones left by an account with access to the repo or by one
 * of the factory's own identities. Anyone else's comment never reaches a
 * station, whatever it says about itself. PRs share issues' number space and
 * comments, so the issues endpoint covers both.
 *
 * @param {number} number
 * @param {DispatcherConfig} config
 * @returns {Comment[]}
 */
export function factoryComments(number, config) {
  /** @type {{ body: string, created_at: string, user: { login: string }, author_association: string }[]} */
  const fetched = JSON.parse(gh(["api", "--paginate", `repos/{owner}/{repo}/issues/${number}/comments`]))
  return fetched
    .filter((comment) => isTrusted({ login: comment.user?.login ?? "", association: comment.author_association }, config))
    .map((comment) => ({ body: comment.body, createdAt: comment.created_at }))
}

/**
 * The most recent comment a station left, by its footer marker.
 *
 * @param {string} station
 * @param {readonly Comment[]} conversation
 * @returns {string | null}
 */
export function latestStationComment(station, conversation) {
  const marker = stationMarker(station)
  return conversation.filter((comment) => comment.body.includes(marker)).at(-1)?.body ?? null
}

/**
 * The fix rounds a PR has had since the maintainer last unblocked it.
 *
 * @param {number} pr
 * @param {DispatcherConfig} config
 * @param {readonly Comment[]} [conversation] already-fetched factory comments, if the caller has them
 * @returns {number}
 */
export function fixRounds(pr, config, conversation = factoryComments(pr, config)) {
  const fixStation = config.reviewLoop?.fixStation
  if (!fixStation) return 0

  return countRounds(conversation, {
    marker: stationMarker(fixStation),
    unblockedAt: lastUnblockedAt(unlabelEvents(pr), config.labels.blocked),
  })
}

/**
 * The CI-fix rounds a PR has had since the maintainer last unblocked it, and
 * how many of those asked for a re-run instead of changing code.
 *
 * @param {number} pr
 * @param {DispatcherConfig} config
 * @param {readonly Comment[]} [conversation] already-fetched factory comments, if the caller has them
 * @returns {{ rounds: number, reruns: number }}
 */
export function ciFixRounds(pr, config, conversation = factoryComments(pr, config)) {
  const station = config.ciFix?.station
  if (!station) return { rounds: 0, reruns: 0 }

  const cycle = {
    marker: stationMarker(station),
    unblockedAt: lastUnblockedAt(unlabelEvents(pr), config.labels.blocked),
  }
  return {
    rounds: countRounds(conversation, cycle),
    reruns: countRounds(conversation, { ...cycle, where: (body) => ciVerdict(body) === "infra" }),
  }
}

/**
 * The rounds of answering review comments a PR has had since the maintainer
 * last unblocked it (#486).
 *
 * @param {number} pr
 * @param {DispatcherConfig} config
 * @param {readonly Comment[]} [conversation] already-fetched factory comments, if the caller has them
 * @returns {number}
 */
export function shipRounds(pr, config, conversation = factoryComments(pr, config)) {
  const station = config.ship?.station
  if (!station) return 0

  return countRounds(conversation, {
    marker: stationMarker(station),
    unblockedAt: lastUnblockedAt(unlabelEvents(pr), config.labels.blocked),
  })
}

/**
 * The QA runs a PR has had since the maintainer last unblocked it (#490).
 *
 * @param {number} pr
 * @param {DispatcherConfig} config
 * @param {readonly Comment[]} [conversation] already-fetched factory comments, if the caller has them
 * @returns {number}
 */
export function qaRounds(pr, config, conversation = factoryComments(pr, config)) {
  const station = config.qa?.station
  if (!station) return 0

  return countRounds(conversation, {
    marker: stationMarker(station),
    unblockedAt: lastUnblockedAt(unlabelEvents(pr), config.labels.blocked),
  })
}

/**
 * The labels taken off a PR or issue, oldest first.
 *
 * @param {number} number
 * @returns {{ label: string, createdAt: string }[]}
 */
function unlabelEvents(number) {
  /** @type {{ event: string, created_at: string, label?: { name: string } }[]} */
  const timeline = JSON.parse(gh(["api", "--paginate", `repos/{owner}/{repo}/issues/${number}/timeline`]))
  return timeline
    .filter((item) => item.event === "unlabeled" && item.label)
    .map((item) => ({ label: /** @type {{ name: string }} */ (item.label).name, createdAt: item.created_at }))
}
