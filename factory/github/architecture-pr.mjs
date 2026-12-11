#!/usr/bin/env node
// @ts-check

/**
 * The architecture pass's PR job (.github/workflows/architecture-pass.yml).
 * Runs in a fresh master checkout with the token that can push, and never runs
 * agent code: it only reads the patch and result the agent job left, checks
 * them, and turns them into a PR.
 *
 * - The patch may not touch a forbidden path (`architecture-pass.mjs`), and
 *   may not contain the Claude OAuth token. Either fails the job.
 * - The commit is authored by the maintainer (the author of master's tip:
 *   Vercel only deploys commits the maintainer authored) and committed with
 *   the factory identity, like every factory commit.
 * - A PR opened with Actions' GITHUB_TOKEN starts no `pull_request` run, so CI
 *   is started on the branch with `workflow_dispatch`, which that token may
 *   trigger. Its checks land on the PR's head commit.
 *
 * Env: RESULT_FILE, PATCH_FILE, GH_TOKEN, GH_REPO, RUN_URL, CLAUDE_TOKEN (the
 * value to scan for, never printed).
 */

import { execFileSync } from "node:child_process"
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { ARCHITECTURE_LABEL, architectureBranch, branchPlan, forbiddenPaths } from "../architecture-pass.mjs"
import { factoryConfig } from "../config.mjs"
import { FACTORY_GIT_IDENTITY } from "../identity.mjs"
import { gh } from "./gh.mjs"

/** @param {string[]} args @param {Record<string, string>} [env] */
const git = (args, env = {}) =>
  execFileSync("git", args, { encoding: "utf8", env: { ...process.env, ...env } }).trim()

/** @param {string} message @returns {never} */
function fail(message) {
  console.error(`\nFAILED: ${message}`)
  summary(`### Architecture pass: no PR\n\n${message}`)
  process.exit(1)
}

/** @param {string} text */
function summary(text) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`)
}

/** @param {string} name */
function required(name) {
  const value = process.env[name]
  if (!value) fail(`Missing required env var: ${name}`)
  return value
}

const resultFile = required("RESULT_FILE")
const patchFile = required("PATCH_FILE")
const runUrl = required("RUN_URL")

if (!existsSync(resultFile) || !existsSync(patchFile)) fail("The agent job left no result or patch.")

const result = JSON.parse(readFileSync(resultFile, "utf8"))
if (result.kind !== "pr") fail(`The agent job's result isn't a PR (${result.kind}).`)
const title = String(result.title)
const patch = readFileSync(patchFile, "utf8")
if (!patch.trim()) fail("The agent reported a change but the patch is empty.")

const claudeToken = process.env.CLAUDE_TOKEN
if (claudeToken && (patch.includes(claudeToken) || JSON.stringify(result).includes(claudeToken))) {
  fail("The patch or PR body contains the Claude OAuth token. Nothing was pushed; rotate the token.")
}

git(["apply", "--index", "--binary", patchFile])
const paths = git(["diff", "--cached", "--name-only"]).split("\n").filter(Boolean)
const refused = forbiddenPaths(paths)
if (refused.length > 0) fail(`The patch touches paths an architecture pass may not change:\n${refused.map((p) => `- \`${p}\``).join("\n")}`)

const branch = architectureBranch(new Date(), process.env.GITHUB_RUN_ID ?? Date.now())
const authorName = git(["log", "-1", "--format=%an"])
const authorEmail = git(["log", "-1", "--format=%ae"])

git(["switch", "-c", branch])
git(["commit", "-m", `${title}\n\nDaily architecture pass: ${runUrl}\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`], {
  GIT_AUTHOR_NAME: authorName,
  GIT_AUTHOR_EMAIL: authorEmail,
  GIT_COMMITTER_NAME: FACTORY_GIT_IDENTITY.name,
  GIT_COMMITTER_EMAIL: FACTORY_GIT_IDENTITY.email,
})
// A re-run of this job keeps the run id, so an earlier attempt may have pushed
// this branch already (and opened its PR).
const remoteHead = git(["ls-remote", "origin", `refs/heads/${branch}`]).split(/\s+/)[0] || null
let remoteTree = null
if (remoteHead) {
  git(["fetch", "--depth=1", "origin", `refs/heads/${branch}`])
  remoteTree = git(["rev-parse", "FETCH_HEAD^{tree}"])
}
const plan = branchPlan({ remoteTree, localTree: git(["rev-parse", "HEAD^{tree}"]) })
if (plan === "conflict") fail(`\`${branch}\` is already on the remote with a different change. Delete it to retry this run.`)
if (plan === "push") git(["push", "origin", `HEAD:refs/heads/${branch}`])
else console.log(`\`${branch}\` was already pushed with this change by an earlier attempt; reusing it.`)

gh(["label", "create", ARCHITECTURE_LABEL, "--color", "5319E7", "--description", "Opened by the daily architecture pass", "--force"])

const body = [
  String(result.body).trim(),
  "",
  `<sub>🏭 Factory architecture pass · [run log](${runUrl})</sub>`,
  "",
  "🤖 Generated with [Claude Code](https://claude.com/claude-code)",
].join("\n")
const bodyFile = join(tmpdir(), "architecture-pr-body.md")
writeFileSync(bodyFile, body)

const existingPr = gh(["pr", "list", "--head", branch, "--state", "open", "--json", "url", "--jq", ".[0].url // \"\""]).trim()
const prUrl = existingPr || gh([
  "pr",
  "create",
  "--base",
  factoryConfig.baseBranch,
  "--head",
  branch,
  "--title",
  title,
  "--body-file",
  bodyFile,
  "--label",
  ARCHITECTURE_LABEL,
]).trim()

gh(["workflow", "run", "ci.yml", "--ref", branch])

console.log(`Opened ${prUrl}`)
summary(`### Architecture pass: [${title}](${prUrl})\n\n${paths.length} files changed. CI started on \`${branch}\`.`)
