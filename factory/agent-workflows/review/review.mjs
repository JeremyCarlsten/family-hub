#!/usr/bin/env node
// @ts-check

/**
 * The factory's review station (#478 station 4), run by
 * .github/workflows/agent-review.yml: a fresh-context `/code-review` of a PR
 * against its linked issue. Writes the review to $OUTPUT_DIR/report.md for the
 * workflow's finish step, which posts it wherever the dispatcher says (the
 * tracking issue while the station is in dry run).
 *
 * Env: PR_NUMBER, REVIEW_DIR (the PR head checkout), CLAUDE_CODE_OAUTH_TOKEN,
 * GH_TOKEN + GH_REPO (context only; dropped before the agent starts), OUTPUT_DIR.
 */

import { readFileSync } from "node:fs"
import { join } from "node:path"

import { noSandbox } from "@ai-hero/sandcastle/sandboxes/no-sandbox"

import { factoryConfig } from "../../config.mjs"
import { gh } from "../../github/gh.mjs"
import { claudeAgent, dropGitHubCredentials, fail, required, writeText } from "../shared/common.mjs"
import { runWithExtraction } from "../shared/run-with-extraction.mjs"
import { linkedIssueNumber, linkedIssueSpec } from "./linked-issue.mjs"

const PR_NUMBER = required("PR_NUMBER")
const REVIEW_DIR = required("REVIEW_DIR")

try {
  const pr = /** @type {{ title: string, body: string, headRefName: string, baseRefName: string }} */ (
    JSON.parse(gh(["pr", "view", PR_NUMBER, "--json", "title,body,headRefName,baseRefName"]))
  )
  const issueNumber = linkedIssueNumber(pr)
  const linkedIssue = issueNumber
    ? linkedIssueSpec(JSON.parse(gh(["issue", "view", String(issueNumber), "--json", "title,body,comments"])))
    : "(no linked issue found)"

  dropGitHubCredentials()

  const review = await runWithExtraction({
    name: `review-pr-${PR_NUMBER}`,
    // Read-only tools, from the allowlist the workflow installs as user settings.
    agent: claudeAgent(factoryConfig.models.review, "dontAsk"),
    sandbox: noSandbox(),
    cwd: REVIEW_DIR,
    logging: { type: "stdout" },
    promptFile: join(import.meta.dirname, "prompt.md"),
    promptArgs: {
      PR_NUMBER,
      BRANCH: pr.headRefName,
      BASE_BRANCH: pr.baseRefName,
      PR_TITLE: pr.title,
      ISSUE_REF: issueNumber ? `#${issueNumber}` : "(none)",
      LINKED_ISSUE: linkedIssue,
      PR_BODY: pr.body || "(empty)",
    },
    tag: "review",
    extractionPrompt: readFileSync(join(import.meta.dirname, "extraction.md"), "utf8"),
  })

  writeText("report.md", review)
  console.log("Review complete.")
} catch (error) {
  fail(error instanceof Error ? error.message : String(error))
}
