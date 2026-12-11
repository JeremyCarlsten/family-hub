// @ts-check

/**
 * What the factory reads back out of its own comments (#484): how many
 * findings a review reported, and how many review→fix rounds a PR has had.
 * Pure, so both readers (Actions and local) count a round the same way.
 */

/**
 * The findings count the review station states at the top of its report
 * (`**Findings:** 3 (Standards 2, Spec 1)`). `null` means the report didn't
 * say — the loop then reports and stops rather than guessing.
 *
 * @param {string} report
 * @returns {number | null}
 */
export function findingsCount(report) {
  const stated = report.match(/^\s*\*\*Findings:\*\*\s*(\d+)/m)
  return stated ? Number(stated[1]) : null
}

/**
 * How many review→fix rounds a PR has had in the current cycle: the fix
 * station's own comments, counting only those the maintainer hasn't drawn a
 * line under. Removing `agent:blocked` is that line: it answers whatever the
 * factory asked, so the rounds start again from there. Any block counts, not
 * just this loop's — a reset always costs the maintainer a gesture, which is
 * what keeps the loop from running on by itself.
 *
 * @param {readonly { body: string, createdAt: string }[]} comments
 * @param {{ marker: string, unblockedAt?: string | null, where?: (body: string) => boolean }} cycle
 *   `marker` is the footer the station's comments carry; `unblockedAt` when
 *   `agent:blocked` was last removed, if ever; `where` narrows the count to
 *   rounds that did a particular thing (the CI-fix station counts the ones
 *   that asked for a re-run).
 * @returns {number}
 */
export function countRounds(comments, { marker, unblockedAt = null, where = () => true }) {
  return comments.filter(
    (comment) =>
      comment.body.includes(marker) && (!unblockedAt || comment.createdAt > unblockedAt) && where(comment.body),
  ).length
}

/**
 * When `agent:blocked` was last removed, from the PR's or issue's unlabel
 * events, oldest to newest.
 *
 * @param {readonly { label: string, createdAt: string }[]} unlabelEvents
 * @param {string} blockedLabel
 * @returns {string | null}
 */
export function lastUnblockedAt(unlabelEvents, blockedLabel) {
  return unlabelEvents.filter((event) => event.label === blockedLabel).at(-1)?.createdAt ?? null
}
