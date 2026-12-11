#!/usr/bin/env node
// @ts-check

/**
 * Claude Code PreToolUse hook (registered in .claude/settings.json) that keeps
 * merge authority with the maintainer. In a factory session it blocks merging
 * PRs, pushing to master/main and force-pushing; in any other session it
 * allows everything. The decision lives in command-guard.mjs; this file only
 * reads the hook payload and reports the verdict.
 *
 * Exit 0 = allow. Exit 2 = block; Claude Code shows stderr to the agent.
 */

import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"

import { isFactorySession } from "../identity.mjs"
import { decideShellCommand } from "./command-guard.mjs"

/** Claude Code tools whose `tool_input.command` is a shell command line. */
const SHELL_TOOLS = ["Bash", "PowerShell"]

// Fast path: skip reading the payload and spawning git outside the factory.
if (!isFactorySession(process.env)) process.exit(0)

/** @type {{ tool_name?: string, tool_input?: { command?: unknown }, cwd?: string }} */
let payload
try {
  payload = JSON.parse(readFileSync(0, "utf8"))
} catch {
  block("Factory guardrail could not read the hook payload, so the command was blocked to be safe.")
}

if (!SHELL_TOOLS.includes(payload.tool_name ?? "") || typeof payload.tool_input?.command !== "string") process.exit(0)

const verdict = decideShellCommand({
  command: payload.tool_input.command,
  env: process.env,
  currentBranch: currentBranch(payload.cwd ?? process.cwd()),
})
if (verdict.decision === "block") block(verdict.reason)
process.exit(0)

/**
 * @param {string} cwd
 * @returns {string | undefined}
 */
function currentBranch(cwd) {
  try {
    const branch = execFileSync("git", ["symbolic-ref", "--short", "-q", "HEAD"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim()
    return branch || undefined
  } catch {
    return undefined
  }
}

/**
 * @param {string} reason
 * @returns {never}
 */
function block(reason) {
  process.stderr.write(`BLOCKED by the factory merge guardrail: ${reason}\n`)
  process.exit(2)
}
