// @ts-check

/**
 * What the factory reads back out of a QA station's report (#490). Only two
 * things, because only two decide an action:
 *
 * - the **verdict**, which says whether the draft PR becomes ready for review
 *   (Gate B: a ready PR means "your turn");
 * - the **failures**, which become the ticket that routes the work back to
 *   Build.
 *
 * Everything else in a QA report — the table, the screenshots, what it
 * cleaned up — is for the maintainer to read, and the factory leaves it
 * alone. Pure, so the runner that posts a report and the dispatcher that acts
 * on it agree on what it said.
 */

/**
 * One failed criterion, delimited so a criterion is never guessed out of
 * prose:
 *
 *     --- failed ---
 *     The export zip has one folder per assigned printer
 *     Observed: one flat folder with every STL in it. Screenshot 2.
 *     --- end failed ---
 *
 * The first line is the criterion, as it was promised; the rest is what the
 * station saw instead. A delimiter counts only on a line of its own, so a
 * screenshot caption can't file a ticket.
 */
const FAILED_OPEN = /^[ \t]*---[ \t]*failed[ \t]*(?:---)?[ \t]*$/gim
const FAILED_CLOSE = /^[ \t]*---[ \t]*end[ \t]+failed[ \t]*(?:---)?[ \t]*$/im

/**
 * The verdict the QA station states at the top of its report
 * (`**QA verdict:** pass`):
 *
 * - `pass` — every criterion held, so the draft PR is ready for the
 *   maintainer.
 * - `fail` — at least one didn't, so the failures become a ticket and the PR
 *   stays a draft.
 * - `null` — the report didn't say, which leaves the PR alone with the report
 *   on it rather than guessing on the station's behalf.
 *
 * @param {string} report
 * @returns {"pass" | "fail" | null}
 */
export function qaVerdict(report) {
  const stated = report.match(/^\s*\*\*QA verdict:\*\*\s*(pass|fail)\b/im)
  return stated ? /** @type {"pass" | "fail"} */ (stated[1].toLowerCase()) : null
}

/**
 * The criteria a run reported failing, in the order it reported them. A block
 * with nothing in it is dropped: a nameless failure is nothing anyone can
 * fix. A block whose terminator the station forgot runs to the next one.
 *
 * @param {string} report
 * @returns {{ criterion: string, observed: string }[]}
 */
export function qaFailures(report) {
  const blocks = [...report.matchAll(FAILED_OPEN)]

  return blocks.flatMap((open, index) => {
    const from = /** @type {number} */ (open.index) + open[0].length
    const to = index + 1 < blocks.length ? blocks[index + 1].index : report.length
    const body = endBody(report.slice(from, to))
    if (body === "") return []

    const [criterion, ...rest] = body.split(/\r?\n/)
    return [{ criterion: criterion.trim(), observed: rest.join("\n").trim() }]
  })
}

/**
 * A block's body, up to its terminator.
 *
 * @param {string} block
 * @returns {string}
 */
function endBody(block) {
  const close = block.match(FAILED_CLOSE)
  return (close ? block.slice(0, close.index) : block).trim()
}

/**
 * What the run says it cleaned up (`**Cleanup:** deleted …`), or `null` when
 * it didn't say.
 *
 * QA signs into the real app against production Supabase and creates real
 * rows, so this is the one line of housekeeping the factory won't take on
 * trust: spec #478 story 34 asks for it, and a pass that never mentions it
 * gets asked about rather than opening the gate.
 *
 * @param {string} report
 * @returns {string | null}
 */
export function qaCleanup(report) {
  const stated = report.match(/^\s*\*\*Cleanup:\*\*[ \t]*(.*)$/im)
  const said = stated?.[1].trim()
  return said ? said : null
}
