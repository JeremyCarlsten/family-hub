// @ts-check

import { execFileSync } from "node:child_process"

/**
 * Runs `gh` and returns its stdout. `{owner}/{repo}` in `gh api` paths
 * resolve from GH_REPO (set in Actions) or the clone's remote.
 *
 * @param {string[]} args
 * @param {{ input?: string }} [options]
 * @returns {string}
 */
export function gh(args, { input } = {}) {
  return execFileSync("gh", args, {
    encoding: "utf8",
    input,
    stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
  })
}
