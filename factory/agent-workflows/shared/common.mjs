// @ts-check

import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import * as sandcastle from "@ai-hero/sandcastle"

import { factorySessionEnv } from "../../identity.mjs"

/**
 * Helpers shared by the factory's agent workflows (one directory per Actions
 * station, after mattpocock/sandcastle's `.sandcastle/agent-workflows/`).
 */

/** Where a station writes files for later workflow steps (the runner's temp dir in Actions). */
export const outputDir = () => process.env.OUTPUT_DIR ?? "/tmp"

/**
 * @param {string} name
 * @returns {string}
 */
export function required(name) {
  const value = process.env[name]
  if (!value) {
    console.error(`Missing required env var: ${name}`)
    process.exit(1)
  }
  return value
}

/**
 * Records why the station failed (the dispatcher posts it) and exits non-zero.
 *
 * @param {string} message
 * @returns {never}
 */
export function fail(message) {
  console.error(`\nFAILED: ${message}`)
  writeText("report.md", message)
  process.exit(1)
}

/**
 * @param {string} filename
 * @param {string} value
 */
export function writeText(filename, value) {
  mkdirSync(outputDir(), { recursive: true })
  writeFileSync(join(outputDir(), filename), value)
}

/**
 * GitHub credentials the station's own scripts use to gather context. They're
 * removed before the agent starts, so the agent can't write to GitHub: the
 * station's report goes through the dispatcher instead.
 */
export function dropGitHubCredentials() {
  delete process.env.GH_TOKEN
  delete process.env.GITHUB_TOKEN
}

/**
 * Claude Code on the maintainer's subscription, as a factory session (the
 * merge guardrail hook applies; commits carry the factory identity). Nobody
 * answers prompts in Actions, so pick a mode that never asks: `dontAsk` denies
 * every tool the station's settings don't allow.
 *
 * The OAuth token is in the agent's environment, so whatever the agent can
 * run can read it. Stations use `dontAsk` with an allowlist of reads and the
 * repo's own check commands, and only run on trusted authors' PRs/issues.
 *
 * @param {string} model
 * @param {"dontAsk" | "bypassPermissions"} permissionMode
 */
export function claudeAgent(model, permissionMode) {
  return sandcastle.claudeCode(model, {
    permissionMode,
    env: {
      ...factorySessionEnv(),
      CLAUDE_CODE_OAUTH_TOKEN: required("CLAUDE_CODE_OAUTH_TOKEN"),
    },
  })
}
