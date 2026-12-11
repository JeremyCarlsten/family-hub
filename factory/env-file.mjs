// @ts-check

/**
 * Reading a local env file (#490). The QA station signs into the real app as
 * the test maker, and spec #478 story 35 says where those credentials live:
 * the `.env.local` the `run-app` skill already uses, never a prompt, a
 * comment or the repo.
 *
 * Only as much of the dotenv format as this repo's file actually uses, and
 * pure, so the one thing the credentials depend on is pinned by tests rather
 * than discovered at 3am by an unattended agent.
 */

/** `KEY=value`, with an optional `export` and optional quotes. */
const LINE = /^[ \t]*(?:export[ \t]+)?([A-Za-z_][A-Za-z0-9_]*)[ \t]*=[ \t]*(.*)$/

/**
 * The file's keys and values, last occurrence winning, as a shell would.
 *
 * @param {string} text the contents of an env file
 * @returns {Record<string, string>}
 */
export function parseEnvFile(text) {
  /** @type {Record<string, string>} */
  const values = {}

  for (const line of text.split(/\r?\n/)) {
    if (/^[ \t]*(#|$)/.test(line)) continue
    const match = line.match(LINE)
    if (!match) continue
    values[match[1]] = unquote(match[2])
  }
  return values
}

/**
 * A value with its quotes taken off. An unquoted value loses a trailing
 * comment and its surrounding space; a quoted one keeps everything inside the
 * quotes, which is how a password containing `#` or a space survives.
 *
 * @param {string} raw
 * @returns {string}
 */
function unquote(raw) {
  const quoted = raw.match(/^(['"])([\s\S]*?)\1[ \t]*(?:#.*)?$/)
  if (quoted) return quoted[2]
  return raw.replace(/[ \t]+#.*$/, "").trim()
}
