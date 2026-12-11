// @ts-check

import { readFileSync } from "node:fs"

import { findingsCount } from "../review-report.mjs"
import { gh } from "./gh.mjs"
import { fixRounds } from "./pr-history.mjs"

/**
 * The GitHub reader: builds the dispatcher's snapshot for an Actions station
 * run, from the triggering event payload, the repo variables, and — for a
 * finished review — what the PR's own history says (`pr-history.mjs`). Thin
 * by design and not unit tested; the dispatcher owns every decision.
 *
 * @typedef {import("../dispatcher.mjs").Snapshot} Snapshot
 * @typedef {import("../dispatcher.mjs").Subject} Subject
 * @typedef {import("../dispatcher.mjs").DispatcherConfig} DispatcherConfig
 * @typedef {import("../dispatcher.mjs").ReviewResult} ReviewResult
 */

/**
 * The kill switch: the `FACTORY_ENABLED` repo variable, passed to each
 * station's dispatch step. Anything other than "true" means off.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {boolean}
 */
export function factoryEnabled(env) {
  return env.FACTORY_ENABLED === "true"
}

/**
 * A snapshot for a `labeled` or `unlabeled` event on an issue or PR, read
 * from the event payload Actions writes to GITHUB_EVENT_PATH.
 *
 * @param {Record<string, string | undefined>} env
 * @param {"label-added" | "label-removed"} type
 * @returns {Snapshot}
 */
export function labelEventSnapshot(env, type) {
  const event = JSON.parse(readFileSync(requiredEnv(env, "GITHUB_EVENT_PATH"), "utf8"))
  const item = event.pull_request ?? event.issue
  /** @type {Subject} */
  const subject = { kind: event.pull_request || event.issue.pull_request ? "pr" : "issue", number: item.number }

  return {
    factoryEnabled: factoryEnabled(env),
    trigger: {
      type,
      label: event.label.name,
      actor: event.sender.login,
      subject,
      subjectAuthor: { login: item.user.login, association: item.author_association },
      subjectLabels: (item.labels ?? []).map((/** @type {{ name: string }} */ label) => label.name),
    },
  }
}

/**
 * A snapshot for a station run that has just ended. A finished review also
 * carries what the loop needs to decide what happens next: the findings the
 * report states, the rounds this PR has already had, and its branch.
 *
 * @param {Record<string, string | undefined>} env
 * @param {{ station: string, subject: Subject, outcome: "succeeded" | "failed", report: string }} finished
 * @param {DispatcherConfig} config
 * @returns {Snapshot}
 */
export function stationFinishedSnapshot(env, { station, subject, outcome, report }, config) {
  const runUrl = `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`
  const isReview = station === config.reviewLoop?.reviewStation && subject.kind === "pr" && outcome === "succeeded"
  return {
    factoryEnabled: factoryEnabled(env),
    trigger: {
      type: "station-finished",
      station,
      subject,
      outcome,
      report,
      ...(isReview ? { review: reviewResult(subject.number, report, config) } : {}),
      runUrl,
    },
  }
}

/**
 * What the review found, and where that leaves the loop.
 *
 * @param {number} pr
 * @param {string} report
 * @param {DispatcherConfig} config
 * @returns {ReviewResult}
 */
function reviewResult(pr, report, config) {
  const { headRefName } = JSON.parse(gh(["pr", "view", String(pr), "--json", "headRefName"]))
  return { findings: findingsCount(report), rounds: fixRounds(pr, config), branch: headRefName }
}


/**
 * @param {Record<string, string | undefined>} env
 * @param {string} name
 * @returns {string}
 */
function requiredEnv(env, name) {
  const value = env[name]
  if (!value) throw new Error(`Missing required env var: ${name}`)
  return value
}
