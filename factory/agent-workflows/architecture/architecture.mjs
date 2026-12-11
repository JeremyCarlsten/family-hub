#!/usr/bin/env node
// @ts-check

/**
 * The factory's daily architecture pass, run by
 * .github/workflows/architecture-pass.yml: a fresh-context agent finds the top
 * deepening opportunity (after the improve-codebase-architecture skill, made
 * headless), makes it in TARGET_DIR's working tree, and says what it did.
 * Writes $OUTPUT_DIR/result.json for the workflow's PR job, which turns the
 * working-tree diff into a PR. The agent never commits, pushes or holds a
 * token that can write.
 *
 * Env: TARGET_DIR (a master checkout), CLAUDE_CODE_OAUTH_TOKEN,
 * GH_TOKEN + GH_REPO (context only; dropped before the agent starts), OUTPUT_DIR.
 */

import { readFileSync } from "node:fs"
import { join } from "node:path"

import { noSandbox } from "@ai-hero/sandcastle/sandboxes/no-sandbox"

import { ARCHITECTURE_LABEL, parseArchitectureResult, pastPassesDigest } from "../../architecture-pass.mjs"
import { factoryConfig } from "../../config.mjs"
import { gh } from "../../github/gh.mjs"
import { claudeAgent, dropGitHubCredentials, fail, required, writeText } from "../shared/common.mjs"
import { runWithExtraction } from "../shared/run-with-extraction.mjs"

const TARGET_DIR = required("TARGET_DIR")

try {
  const pastPasses = /** @type {import("../../architecture-pass.mjs").PastPass[]} */ (
    JSON.parse(
      gh([
        "pr",
        "list",
        "--label",
        ARCHITECTURE_LABEL,
        "--state",
        "all",
        "--limit",
        "30",
        "--json",
        "number,title,state,mergedAt,closedAt,comments",
      ]),
    )
  )

  dropGitHubCredentials()

  const output = await runWithExtraction({
    name: "architecture-pass",
    // Edits inside the checkout plus the repo's own checks, from the allowlist
    // the workflow installs as user settings.
    agent: claudeAgent(factoryConfig.models.architecture, "dontAsk"),
    sandbox: noSandbox(),
    cwd: TARGET_DIR,
    logging: { type: "stdout" },
    promptFile: join(import.meta.dirname, "prompt.md"),
    promptArgs: { PAST_PASSES: pastPassesDigest(pastPasses) },
    tag: "result",
    extractionPrompt: readFileSync(join(import.meta.dirname, "extraction.md"), "utf8"),
  })

  const result = parseArchitectureResult(output)
  writeText("result.json", JSON.stringify(result, null, 2))
  console.log(
    result.kind === "pr"
      ? `Architecture pass: ${result.title}`
      : `Architecture pass ${result.kind === "skip" ? "skipped" : "blocked"}: ${result.reason}`,
  )
} catch (error) {
  fail(error instanceof Error ? error.message : String(error))
}
