// @ts-check

import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"

/**
 * The record of builds running on this machine: one JSON file per build in
 * the state dir, naming the process that runs it. A record whose process is
 * gone is a build that crashed or was killed; dropping the record lets the
 * next poll resume it from GitHub state (it is still `agent:in-progress`).
 *
 * @typedef {import("../dispatcher.mjs").RunningStation} RunningStation
 * @typedef {RunningStation & {
 *   subject: import("../dispatcher.mjs").Subject,
 *   pid: number,
 *   leadPid?: number,
 *   log: string,
 *   startedAt: string,
 * }} RunRecord
 *   `pid` is the run-build process; `leadPid` the `claude` lead it started,
 *   which can outlive it (Windows doesn't kill a killed process's children).
 */

/** @param {string} stateDir */
const runsDir = (stateDir) => join(stateDir, "runs")

/**
 * The name a run's record, log and escalation file share.
 *
 * @param {{ station: string, subject: { kind: string, number: number } }} run
 */
export function runName({ station, subject }) {
  return `${station}-${subject.kind}-${subject.number}`
}

/**
 * @param {string} stateDir
 * @param {{ station: string, subject: { kind: string, number: number } }} run
 */
function recordPath(stateDir, run) {
  return join(runsDir(stateDir), `${runName(run)}.json`)
}

/**
 * @param {string} stateDir
 * @param {{ station: string, subject: { kind: string, number: number } }} run
 * @returns {string} the run's log, relative to the repo root like stateDir
 */
export function logPath(stateDir, run) {
  return join(stateDir, "logs", `${runName(run)}.log`)
}

/**
 * Records the lead agent's process once it has started.
 *
 * @param {string} stateDir
 * @param {{ station: string, subject: { kind: string, number: number } }} run
 * @param {number} leadPid
 */
export function recordLeadPid(stateDir, run, leadPid) {
  const path = recordPath(stateDir, run)
  try {
    writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")), leadPid }, null, 2))
  } catch {
    // No record (the orchestrator hasn't written it yet): the lead runs unrecorded.
  }
}

/**
 * @param {string} stateDir
 * @param {RunRecord} record
 */
export function writeRunRecord(stateDir, record) {
  mkdirSync(runsDir(stateDir), { recursive: true })
  writeFileSync(recordPath(stateDir, record), JSON.stringify(record, null, 2))
}

/**
 * @param {string} stateDir
 * @param {{ station: string, subject: { kind: string, number: number } }} run
 */
export function removeRunRecord(stateDir, run) {
  rmSync(recordPath(stateDir, run), { force: true })
}

/**
 * The builds still running, after dropping the records of builds whose
 * runner and lead have both gone. A build whose runner died but whose lead
 * is still working counts as running, so it is never started twice.
 *
 * @param {string} stateDir
 * @returns {RunRecord[]}
 */
export function liveRuns(stateDir) {
  /** @type {string[]} */
  let files
  try {
    files = readdirSync(runsDir(stateDir)).filter((file) => file.endsWith(".json"))
  } catch {
    return []
  }
  return files.flatMap((file) => {
    const path = join(runsDir(stateDir), file)
    /** @type {RunRecord} */
    const record = JSON.parse(readFileSync(path, "utf8"))
    if (isAlive(record.pid) || (record.leadPid !== undefined && isAlive(record.leadPid))) return [record]
    console.log(`Build of ${record.subject.kind} #${record.subject.number} is no longer running; it resumes from GitHub.`)
    rmSync(path, { force: true })
    return []
  })
}

/** @param {number} pid */
function isAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM: the process exists but belongs to someone else.
    return /** @type {NodeJS.ErrnoException} */ (error).code === "EPERM"
  }
}
