#!/usr/bin/env node
// @ts-check

/**
 * Runs one QA round to completion (#490): prepares a worktree on the spec's
 * integration branch, hands an agent the criteria the spec promised and a
 * browser to check them in, and lets the dispatcher decide what happens next
 * — Gate B opens on a pass, or a ticket is filed on a fail.
 *
 * QA is local for a more basic reason than the other stations: it drives a
 * dev server and a real browser on this machine. There is nothing to QA in
 * Actions.
 *
 * The agent runs unattended in the branch's own worktree, so it obeys that
 * branch's agent configuration and runs that branch's code — which for QA is
 * the point, since the app under test *is* the branch. A branch carrying its
 * own hook or identity code is still refused (#502 is the open question about
 * a better answer for every local station).
 *
 * Usage: run-qa.mjs '<run-station action as JSON>'
 */

import { mkdirSync, readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { factoryConfig } from "../config.mjs"
import { parseEnvFile } from "../env-file.mjs"
import { redactSecrets } from "../redact.mjs"
import { fillTemplate, reportStationFinished, runStationAgent } from "./agent-run.mjs"
import { logPath } from "./runs.mjs"
import { prepareWorktree, unvettedAgentSetup, unvettedSetupEscalation } from "./worktree.mjs"

/**
 * @typedef {import("../dispatcher.mjs").Action} Action
 * @typedef {import("./agent-run.mjs").Finished} Finished
 * @typedef {Extract<Action, { type: "run-station" }> & { qa: import("../dispatcher.mjs").QaPlan }} QaAction
 */

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const { baseBranch, local, models } = factoryConfig
const stateDir = resolve(repoRoot, local.stateDir)

/** The env file the `run-app` skill uses, which is where the test account lives. */
const ENV_FILE = ".env.local"
const CREDENTIAL_KEYS = ["TEST_MAKER_EMAIL", "TEST_MAKER_PASSWORD"]

/** @type {QaAction} */
const action = JSON.parse(process.argv[2] ?? "null")
if (!action?.qa) {
  console.error("Usage: run-qa.mjs '<run-station action as JSON>'")
  process.exit(1)
}
const { subject, qa } = action
const log = logPath(local.stateDir, action)

console.log(
  `\n=== ${new Date().toISOString()} · QA round ${qa.round}/${qa.roundsAllowed} of PR #${subject.number} ` +
    `on ${qa.branch} (spec #${qa.spec}, ${qa.criteria.length} criteria)`,
)

/** @type {Finished} */
let finished
/** @type {string[]} */
let secrets = []
try {
  const worktree = prepareWorktree({
    repoRoot,
    worktreeRoot: local.worktreeRoot,
    branch: qa.branch,
    fastForward: true,
  })

  const { credentials, missing } = testAccount(worktree)
  secrets = credentials
  const unvetted = unvettedAgentSetup({ repoRoot, branch: qa.branch, baseBranch })

  if (unvetted.length > 0) finished = refuseUnvettedSetup(unvetted)
  else if (missing.length > 0) finished = noTestAccount(missing)
  else
    finished = await runStationAgent({
      action,
      stateDir,
      cwd: worktree,
      model: models.qa,
      permissionMode: local.buildPermissionMode,
      mcpConfig: join(repoRoot, "factory/local/qa-mcp.json"),
      prompt: fillTemplate(readFileSync(join(repoRoot, "factory/local/qa-instructions.md"), "utf8"), {
        pr: subject.number,
        spec: qa.spec,
        branch: qa.branch,
        round: qa.round,
        roundsAllowed: qa.roundsAllowed,
        criteria: qa.criteria.map((criterion) => `- ${criterion}`).join("\n"),
        screenshotDir: screenshots(),
      }),
    })
} catch (error) {
  finished = { outcome: "failed", report: `The QA runner failed: ${/** @type {Error} */ (error).message}` }
}

console.log(`=== ${new Date().toISOString()} · ${finished.outcome}`)
reportStationFinished({
  action,
  stateDir,
  log,
  // Everything the station wrote goes past the redactor on the way to
  // GitHub, report and escalation alike. The instructions tell it never to
  // quote a credential; this is what makes that true whatever it wrote.
  finished: {
    ...finished,
    report: redactSecrets(finished.report, secrets),
    questions: finished.questions?.map(({ question, recommendation }) => ({
      question: redactSecrets(question, secrets),
      recommendation: redactSecrets(recommendation, secrets),
    })),
    qa: { spec: qa.spec, criteria: qa.criteria },
  },
})

/**
 * Where this run's screenshots go: under the state dir, beside its log, one
 * directory per run so a second round doesn't overwrite the evidence of the
 * first.
 *
 * On disk rather than in the report, because a QA report is a GitHub comment
 * and a comment can't display a local image. The report names the directory;
 * the maintainer opens it. Gitignored with the rest of the state dir.
 *
 * @returns {string} an absolute path, which is what the screenshot tool wants
 */
function screenshots() {
  const dir = join(stateDir, "qa", `pr-${subject.number}-round-${qa.round}`)
  mkdirSync(dir, { recursive: true })
  return dir
}

/**
 * The test account's credentials, from the env file the `run-app` skill uses
 * — never from a prompt, a comment or the repo (spec #478 story 35). The
 * agent reads them itself; the runner reads them only to know they are there
 * and to redact them on the way back out.
 *
 * @param {string} worktree
 * @returns {{ credentials: string[], missing: string[] }}
 *   `credentials` are the values, for the redactor; `missing` the keys that
 *   weren't there. Said once here rather than derived again by each caller.
 */
function testAccount(worktree) {
  /** @type {Record<string, string>} */
  let values = {}
  try {
    values = parseEnvFile(readFileSync(join(worktree, ENV_FILE), "utf8"))
  } catch {
    // No env file in this worktree: the same answer as no credentials in it.
  }
  return {
    credentials: CREDENTIAL_KEYS.map((key) => values[key]).filter((value) => Boolean(value)),
    missing: CREDENTIAL_KEYS.filter((key) => !values[key]),
  }
}

/**
 * No test account, so there is nothing to sign in as. QA without a Maker
 * licence would fail criteria for the wrong reason, and an agent left to
 * improvise an account would be creating real rows in the real database.
 *
 * @param {readonly string[]} missing the credential keys that weren't there
 * @returns {Finished}
 */
function noTestAccount(missing) {
  console.log(`Refusing to run: ${missing.join(" and ")} missing from ${ENV_FILE}.`)
  return {
    outcome: "escalated",
    report:
      `QA signs into the real app as the dedicated test maker, and ${missing.map((key) => `\`${key}\``).join(" and ")} ` +
      `${missing.length === 1 ? "is" : "are"} not in this worktree's \`${ENV_FILE}\`. So the QA station didn't run: ` +
      "nothing was tested, and the PR is untouched.",
    questions: [
      {
        question: "Where are the test maker's credentials?",
        recommendation:
          `Add ${CREDENTIAL_KEYS.map((key) => `\`${key}\``).join(" and ")} to \`${ENV_FILE}\` in the main checkout ` +
          "(worktrees copy it on setup), for an account with a Maker licence and nothing else of value, then unblock. " +
          "QA won't sign up an account of its own: it runs against production Supabase, so the account it uses is a " +
          "decision rather than a detail.",
      },
    ],
  }
}

/**
 * An agent in this worktree would obey the branch's own hooks and run the
 * branch's copy of the code behind them, rather than the maintainer's.
 * Nobody is watching, so the station doesn't run at all.
 *
 * @param {string[]} paths
 * @returns {Finished}
 */
function refuseUnvettedSetup(paths) {
  console.log(`Refusing to run: ${qa.branch} carries its own agent setup (${paths.length} path(s)).`)
  return unvettedSetupEscalation({
    paths,
    didNotDo: "QA station didn't run. Nothing was tested, and the PR is still a draft.",
    question: `How should spec #${qa.spec} be QA'd?`,
    recommendation:
      "By hand, with the `run-app` skill — the factory only runs its agents under master's configuration and code. " +
      "Mark the PR ready yourself once you're happy with it.",
  })
}
