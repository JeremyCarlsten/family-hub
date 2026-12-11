// @ts-check

/**
 * What a spec or ticket promised (#490): the criteria under its "Acceptance
 * criteria" heading, which is what the QA station tests.
 *
 * Deliberately read from the issue rather than from the diff: QA exists to
 * check the promise, and a checklist derived from what was built would agree
 * with it by construction.
 *
 * Pure, so the runner that builds a checklist and any reader that counts it
 * see the same criteria.
 */

/** A GitHub task-list line: `- [ ] …` or `- [x] …`, at any indent. */
const CRITERION = /^[ \t]*[-*][ \t]+\[[ xX]\][ \t]*(.*)$/
/** A Markdown ATX heading, which ends the section. */
const HEADING = /^[ \t]*#{1,6}[ \t]+(.*?)[ \t]*$/

/**
 * The criteria a body promises, in the order it lists them. A body with no
 * acceptance-criteria heading promises none: better an empty checklist, which
 * the station escalates on, than a checklist invented out of a task list.
 *
 * A ticked criterion counts the same as an unticked one — the box says
 * whether the implementer thought it done, which is exactly the claim QA is
 * there to check.
 *
 * @param {string} body an issue body
 * @returns {string[]}
 */
export function acceptanceCriteria(body) {
  /** @type {string[]} */
  const criteria = []
  let inSection = false

  for (const line of body.split(/\r?\n/)) {
    const heading = line.match(HEADING)
    if (heading) {
      inSection = /^acceptance criteria\b/i.test(heading[1])
      continue
    }
    if (!inSection) continue

    const criterion = line.match(CRITERION)
    if (criterion && criterion[1].trim() !== "") criteria.push(criterion[1].trim())
  }
  return criteria
}
