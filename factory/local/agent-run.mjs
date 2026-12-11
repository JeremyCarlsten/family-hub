// @ts-check

/**
 * Running a local station's agent and reporting how it ended: shared by every
 * local station's runner (run-build.mjs, run-fix.mjs, run-ci-fix.mjs,
 * run-ship.mjs, run-qa.mjs).
 *
 * The agent runs headless as a factory session, with its standing orders as
 * an appended system prompt and an escalation file it can write instead of
 * guessing. How the run ended goes to the dispatcher, which decides what the
 * PR or issue says next; the run's record is dropped either way, so the next
 * poll sees the work as no longer running.
 */

import { spawn } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

import { factoryConfig } from "../config.mjs"
import { dispatch } from "../dispatcher.mjs"
import { applyActions } from "../github/writer.mjs"
import { factorySessionEnv } from "../identity.mjs"
import { notifyDesktop } from "./notify.mjs"
import { factoryEnabled } from "./reader.mjs"
import { recordLeadPid, removeRunRecord, runName } from "./runs.mjs"

/**
 * @typedef {import("../dispatcher.mjs").Action} Action
 * @typedef {import("../dispatcher.mjs").StationFinished} StationFinished
 * @typedef {Extract<Action, { type: "run-station" }>} RunStation
 * @typedef {Omit<StationFinished, "type" | "station" | "subject" | "runUrl">} Finished
 */

/**
 * Runs the station's agent in `cwd` and reads how it ended: an escalation
 * file means it stopped to ask the maintainer; otherwise its exit status and
 * result say whether it finished.
 *
 * @param {{
 *   action: RunStation,
 *   stateDir: string,
 *   cwd: string,
 *   model: string,
 *   permissionMode: string,
 *   instructions?: string,
 *   mcpConfig?: string,
 *   prompt: string,
 * }} options
 *   `instructions` are standing orders appended to the agent's system prompt;
 *   a station whose whole task fits in one prompt needs none. `mcpConfig` is
 *   a path to the MCP servers the station needs — only QA does, for the
 *   browser — and it is passed with `--strict-mcp-config`, so a station gets
 *   exactly the servers it asked for and never whatever the maintainer
 *   happens to have configured.
 * @returns {Promise<Finished>}
 */
export async function runStationAgent({
  action,
  stateDir,
  cwd,
  model,
  permissionMode,
  instructions,
  mcpConfig,
  prompt,
}) {
  const name = runName(action)
  const escalationFile = join(stateDir, "escalations", `${name}.json`)
  mkdirSync(dirname(escalationFile), { recursive: true })
  rmSync(escalationFile, { force: true })

  const args = ["-p", "--model", model, "--permission-mode", permissionMode, "--output-format", "json"]
  if (instructions !== undefined) {
    const instructionsFile = join(stateDir, "instructions", `${name}.md`)
    mkdirSync(dirname(instructionsFile), { recursive: true })
    writeFileSync(instructionsFile, instructions)
    args.push("--append-system-prompt-file", instructionsFile)
  }
  // --strict-mcp-config: the station's servers only. A worktree's own
  // .mcp.json is already refused (worktree.mjs), and the maintainer's
  // user-level servers are theirs, not an unattended agent's.
  if (mcpConfig !== undefined) args.push("--mcp-config", mcpConfig, "--strict-mcp-config")
  const { code, stdout } = await spawnAgent("claude", args, {
    cwd,
    env: { ...process.env, ...factorySessionEnv(), FACTORY_ESCALATION_FILE: escalationFile },
    input: prompt,
    onSpawn: (pid) => recordLeadPid(stateDir, action, pid),
  })

  const escalation = readEscalation(escalationFile)
  if (escalation) return escalation

  /** @type {{ result?: string, is_error?: boolean }} */
  let result = {}
  try {
    result = JSON.parse(stdout)
  } catch {
    // Not JSON: the CLI died before reporting.
  }
  if (code === 0 && !result.is_error && result.result) return { outcome: "succeeded", report: result.result }
  return {
    outcome: "failed",
    report: result.result ? `The agent ended with an error: ${result.result}` : `\`claude\` exited with code ${code}.`,
  }
}

/**
 * The questions an agent stopped to ask, if it wrote any.
 *
 * @param {string} escalationFile
 * @returns {Finished | null}
 */
function readEscalation(escalationFile) {
  if (!existsSync(escalationFile)) return null
  try {
    const { context = "", questions } = JSON.parse(readFileSync(escalationFile, "utf8"))
    if (Array.isArray(questions) && questions.length > 0) return { outcome: "escalated", report: context, questions }
  } catch {
    // A malformed escalation falls through to a failure, which still escalates.
  }
  return null
}

/**
 * Hands the outcome to the dispatcher, applies what it decides, and drops the
 * run's record whatever happens, so a failure to report can't leave the work
 * looking like it is still running.
 *
 * @param {{ action: RunStation, stateDir: string, log: string, finished: Finished }} run
 */
export function reportStationFinished({ action, stateDir, log, finished }) {
  const { station, subject } = action
  try {
    applyActions(
      dispatch(
        {
          factoryEnabled: factoryEnabled(),
          trigger: { type: "station-finished", station, subject, runUrl: `local log \`${log}\``, ...finished },
        },
        factoryConfig,
      ),
      { notify: notifyDesktop },
    )
  } finally {
    removeRunRecord(stateDir, action)
  }
}

/**
 * Spawns a command, feeding `input` on stdin and passing stderr through to
 * this process's log. On Windows, `claude` is an npm `.cmd` shim, which only
 * runs through a shell; the arguments are plain tokens and quoted paths.
 *
 * @param {string} command
 * @param {string[]} args
 * @param {{ cwd: string, env: NodeJS.ProcessEnv, input: string, onSpawn: (pid: number) => void }} options
 * @returns {Promise<{ code: number | null, stdout: string }>}
 */
function spawnAgent(command, args, { cwd, env, input, onSpawn }) {
  const shell = process.platform === "win32"
  const quote = (/** @type {string} */ arg) => (/[\s"]/.test(arg) ? `"${arg.replaceAll('"', '\\"')}"` : arg)
  // With a shell, pass one pre-quoted command line rather than unescaped args.
  const [file, argv] = shell ? [[command, ...args].map(quote).join(" "), []] : [command, args]
  return new Promise((resolvePromise, reject) => {
    const child = spawn(file, argv, { cwd, env, shell, stdio: ["pipe", "pipe", "inherit"], windowsHide: true })
    if (child.pid !== undefined) onSpawn(child.pid)
    let stdout = ""
    child.stdout.setEncoding("utf8").on("data", (chunk) => (stdout += chunk))
    child.on("error", reject)
    child.on("close", (code) => resolvePromise({ code, stdout }))
    child.stdin.end(input)
  })
}

/**
 * Fills `{{placeholders}}` in a station's standing orders.
 *
 * @param {string} template
 * @param {Record<string, string | number>} values
 * @returns {string}
 */
export function fillTemplate(template, values) {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key) => String(values[key] ?? match))
}
