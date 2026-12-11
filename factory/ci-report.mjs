// @ts-check

/**
 * What the factory reads back out of a CI-fix station's report (#485): what
 * the station made of the red run. Pure, so the runner that posts a report
 * and the reader that counts earlier ones agree on what each one said.
 */

/**
 * The verdict the CI-fix station states at the top of its report
 * (`**CI verdict:** fixed`):
 *
 * - `fixed` — it found something wrong with the branch and pushed a fix. That
 *   push runs CI again by itself.
 * - `infra` — nothing on the branch is wrong, so the jobs are worth
 *   re-running rather than "fixing".
 * - `null` — the report didn't say, which ends the round with the report
 *   alone rather than guessing on the station's behalf.
 *
 * @param {string} report
 * @returns {"fixed" | "infra" | null}
 */
export function ciVerdict(report) {
  const stated = report.match(/^\s*\*\*CI verdict:\*\*\s*(fixed|infra)\b/im)
  return stated ? /** @type {"fixed" | "infra"} */ (stated[1].toLowerCase()) : null
}
