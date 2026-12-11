// @ts-check

/**
 * Taking the test account's credentials out of anything the factory is about
 * to post (#490, spec #478 story 35).
 *
 * The QA station signs into the real app as the test maker, so its agent has
 * the password in hand, and its report goes on a PR. Instructions tell it not
 * to quote them; this is what makes that true whatever it writes. Belt and
 * braces on purpose: a leaked credential can't be unposted.
 *
 * Pure, so the runner can apply it to a report and an escalation alike.
 */

/** What a redacted secret reads as. Fixed width, so its length says nothing. */
const MASK = "*****"

/**
 * `text` with every occurrence of every secret replaced. Empty and missing
 * secrets are ignored — an empty string matches everywhere, which would
 * redact the whole report.
 *
 * URL-encoded occurrences go too, which is how a password shows up in a form
 * post or a network log the station might quote.
 *
 * @param {string} text
 * @param {readonly (string | undefined | null)[]} secrets
 * @returns {string}
 */
export function redactSecrets(text, secrets) {
  let redacted = text
  for (const secret of secrets) {
    if (!secret) continue
    for (const form of new Set([secret, encodeURIComponent(secret)])) {
      redacted = redacted.replaceAll(form, MASK)
    }
  }
  return redacted
}
