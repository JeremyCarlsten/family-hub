// @ts-check

/**
 * What the factory reads back out of a Ship station report (#486): the answer
 * the station wrote for each review thread it was handed.
 *
 * The station commits and pushes, and touches nothing on GitHub — so these
 * blocks are how its answers reach the threads that asked. Pure, so the
 * runner that posts a report and the dispatcher that turns it into replies
 * agree on what it said.
 *
 * Named for the data, not the station: the Ship station also checks a PR's
 * base and merges the base in, and neither of those produces a report with
 * anything to read back. This file is only ever about review feedback, which
 * is why `FeedbackPlan` and `FeedbackResult` are too.
 */

/**
 * One reply, delimited so a thread id is never guessed out of prose:
 *
 *     --- reply PRRT_kwDOabc123 ---
 *     Fixed in 1a2b3c4: the null check now happens before the map.
 *     --- end reply ---
 *
 * A delimiter counts only on a line of its own, so markup quoted from a bot's
 * comment can't become a reply, and the terminator keeps the rest of the
 * report — which the maintainer reads, not the thread — out of the reply.
 */
const REPLY_OPEN = /^[ \t]*---[ \t]*reply[ \t]+(\S+?)[ \t]*(?:---)?[ \t]*$/gim
const REPLY_CLOSE = /^[ \t]*---[ \t]*end[ \t]+reply[ \t]*(?:---)?[ \t]*$/im

/**
 * The replies a report wrote, in the order it wrote them. A thread is
 * answered once: a report that repeats a block has its first one taken, so a
 * station that restates itself doesn't comment twice. A block with an empty
 * body is dropped — no reply is better than a blank one. A block whose
 * terminator the station forgot runs to the next block instead, so one slip
 * costs the last reply's tail rather than every reply.
 *
 * @param {string} report
 * @returns {{ threadId: string, body: string }[]}
 */
export function feedbackReplies(report) {
  /** @type {{ threadId: string, body: string }[]} */
  const replies = []
  const blocks = [...report.matchAll(REPLY_OPEN)]

  for (const [index, open] of blocks.entries()) {
    const threadId = open[1]
    const from = /** @type {number} */ (open.index) + open[0].length
    const to = index + 1 < blocks.length ? blocks[index + 1].index : report.length
    const body = endBody(report.slice(from, to))
    if (body === "" || replies.some((reply) => reply.threadId === threadId)) continue
    replies.push({ threadId, body })
  }
  return replies
}

/**
 * A block's body, up to its terminator.
 *
 * @param {string} block
 * @returns {string}
 */
function endBody(block) {
  const close = block.match(REPLY_CLOSE)
  return (close ? block.slice(0, close.index) : block).trim()
}
