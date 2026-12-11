#!/usr/bin/env node
// @ts-check

/**
 * One-off, re-runnable setup of the factory's GitHub state: creates (or
 * updates) the `agent:*` labels and finds or creates the tracking issue that
 * dry-run stations post to. Prints the tracking issue number, which goes in
 * config.mjs as `trackingIssue`.
 *
 * Usage (from a clone, with `gh` authenticated): node factory/github/setup.mjs
 */

import { factoryConfig } from "../config.mjs"
import { gh } from "./gh.mjs"

for (const { name, color, description } of factoryConfig.labelDefinitions) {
  gh(["label", "create", name, "--color", color, "--description", description, "--force"])
  console.log(`Label ready: ${name}`)
}

const title = factoryConfig.trackingIssueTitle
const existing = /** @type {{ number: number, title: string }[]} */ (
  JSON.parse(gh(["issue", "list", "--state", "open", "--search", `"${title}" in:title`, "--json", "number,title"]))
).find((issue) => issue.title === title)

const trackingIssue = existing
  ? existing.number
  : Number(
      gh(["issue", "create", "--title", title, "--body-file", "-"], {
        input: [
          "Factory stations in dry run (`dryRun: true` in `factory/config.mjs`) post their output here instead of on the PR or issue they ran on, and change no labels.",
          "",
          "Review ~5 runs per station here before switching it live. See #478 for the factory spec.",
        ].join("\n"),
      })
        .trim()
        .split("/")
        .pop(),
    )

console.log(`Tracking issue: #${trackingIssue}${existing ? " (already existed)" : " (created)"}`)
if (factoryConfig.trackingIssue !== trackingIssue) {
  console.log(`Set trackingIssue: ${trackingIssue} in factory/config.mjs.`)
}
