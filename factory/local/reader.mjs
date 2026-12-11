// @ts-check

import { acceptanceCriteria } from "../acceptance-criteria.mjs"
import { expectedBase, specNumber, stationMarker } from "../dispatcher.mjs"
import { gh } from "../github/gh.mjs"
import { ciFixRounds, fixRounds, qaRounds, shipRounds } from "../github/pr-history.mjs"
import { isReviewer } from "../trust.mjs"
import { fetchOrigin, isBehind, mergeConflicts } from "./branches.mjs"

/**
 * The local orchestrator's GitHub reader: builds the dispatcher's poll
 * snapshot from live GitHub state (open issues labelled for a build, open PRs
 * labelled for a fix, open PRs whose CI is red, the state of the factory's
 * own open PRs, the specs whose integration branch is finished, the kill
 * switch, Actions station runs in progress) plus the runs going on this
 * machine. Thin by design and not unit tested; the
 * dispatcher owns every decision.
 *
 * @typedef {import("../dispatcher.mjs").Snapshot} Snapshot
 * @typedef {import("../dispatcher.mjs").BuildRequest} BuildRequest
 * @typedef {import("../dispatcher.mjs").FixRequest} FixRequest
 * @typedef {import("../dispatcher.mjs").DispatcherConfig} DispatcherConfig
 * @typedef {import("../dispatcher.mjs").RunningStation} RunningStation
 */

/**
 * The kill switch, read from the `FACTORY_ENABLED` repo variable. Anything
 * other than "true", or failing to read it, means off.
 *
 * @returns {boolean}
 */
export function factoryEnabled() {
  try {
    return gh(["variable", "get", "FACTORY_ENABLED"]).trim() === "true"
  } catch {
    return false
  }
}

const BUILD_REQUESTS_QUERY = `
query($owner: String!, $name: String!, $label: String!) {
  repository(owner: $owner, name: $name) {
    issues(states: OPEN, labels: [$label], first: 50) {
      nodes {
        number
        author { login }
        authorAssociation
        labels(first: 50) { nodes { name } }
        parent { number }
        subIssues { totalCount }
        timelineItems(itemTypes: [LABELED_EVENT], last: 50) {
          nodes { ... on LabeledEvent { label { name } actor { __typename login } } }
        }
      }
    }
  }
}`

/**
 * Open issues carrying `label`, with who last added it.
 *
 * @param {string} label
 * @returns {BuildRequest[]}
 */
export function buildRequests(label) {
  const { owner, name } = repo()
  const response = JSON.parse(
    gh(["api", "graphql", "-f", `query=${BUILD_REQUESTS_QUERY}`, "-F", `owner=${owner}`, "-F", `name=${name}`, "-F", `label=${label}`]),
  )
  /** @type {any[]} */
  const issues = response.data.repository.issues.nodes
  return issues.map((issue) => {
    const labelled = issue.timelineItems.nodes.filter((/** @type {any} */ event) => event.label?.name === label).at(-1)
    return {
      issue: issue.number,
      author: { login: issue.author?.login ?? "ghost", association: issue.authorAssociation },
      labelledBy: labelled ? actorLogin(labelled.actor) : "unknown",
      labels: issue.labels.nodes.map((/** @type {{ name: string }} */ node) => node.name),
      parent: issue.parent?.number ?? null,
      subIssueCount: issue.subIssues.totalCount,
    }
  })
}

const FIX_REQUESTS_QUERY = `
query($owner: String!, $name: String!, $label: String!) {
  repository(owner: $owner, name: $name) {
    pullRequests(states: OPEN, labels: [$label], first: 20) {
      nodes {
        number
        headRefName
        author { login }
        authorAssociation
        labels(first: 50) { nodes { name } }
      }
    }
  }
}`

/**
 * Open PRs carrying `label`: the ones the review station has handed to the
 * fix station, with the rounds each has already had.
 *
 * @param {string} label
 * @param {DispatcherConfig} config
 * @returns {FixRequest[]}
 */
export function fixRequests(label, config) {
  const { owner, name } = repo()
  const response = JSON.parse(
    gh(["api", "graphql", "-f", `query=${FIX_REQUESTS_QUERY}`, "-F", `owner=${owner}`, "-F", `name=${name}`, "-F", `label=${label}`]),
  )
  /** @type {any[]} */
  const prs = response.data.repository.pullRequests.nodes
  return prs.map((pr) => ({
    pr: pr.number,
    branch: pr.headRefName,
    author: { login: pr.author?.login ?? "ghost", association: pr.authorAssociation },
    labels: pr.labels.nodes.map((/** @type {{ name: string }} */ node) => node.name),
    rounds: fixRounds(pr.number, config),
  }))
}

const CI_FAILURES_QUERY = `
query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    pullRequests(states: OPEN, first: 30, orderBy: { field: UPDATED_AT, direction: DESC }) {
      nodes {
        number
        headRefName
        author { login }
        authorAssociation
        labels(first: 50) { nodes { name } }
        commits(last: 1) {
          nodes {
            commit {
              checkSuites(first: 20) {
                nodes {
                  status
                  conclusion
                  workflowRun { databaseId workflow { name } }
                }
              }
            }
          }
        }
      }
    }
  }
}`

/**
 * Open PRs whose head commit has failed Actions runs, with the rounds and
 * re-runs the factory has already spent on each. Only the head commit's
 * suites count: a failure on an older commit was either fixed or superseded.
 * Only completed ones do, too, so the stale conclusion a suite still reports
 * while it is being re-run doesn't start a round against a failure the
 * factory has just declared infra.
 *
 * @param {DispatcherConfig} config
 * @returns {import("../dispatcher.mjs").CiFailure[]}
 */
export function ciFailures(config) {
  const { owner, name } = repo()
  const response = JSON.parse(
    gh(["api", "graphql", "-f", `query=${CI_FAILURES_QUERY}`, "-F", `owner=${owner}`, "-F", `name=${name}`]),
  )
  /** @type {any[]} */
  const prs = response.data.repository.pullRequests.nodes
  return prs.flatMap((pr) => {
    /** @type {any[]} */
    const suites = pr.commits.nodes[0]?.commit.checkSuites.nodes ?? []
    const failed = suites.filter(
      (/** @type {any} */ suite) =>
        suite.status === "COMPLETED" &&
        ["FAILURE", "TIMED_OUT", "STARTUP_FAILURE"].includes(suite.conclusion) &&
        suite.workflowRun,
    )
    if (failed.length === 0) return []

    // Counting rounds costs two API calls per PR, so it is skipped for
    // branches the factory didn't build — they report zero rounds and the
    // dispatcher, which owns the rule, ignores them for the branch they're
    // on, not for the count.
    const ours = pr.headRefName.startsWith(config.branchPrefix ?? "")
    const { rounds, reruns } = ours ? ciFixRounds(pr.number, config) : { rounds: 0, reruns: 0 }
    return [
      {
        pr: pr.number,
        branch: pr.headRefName,
        author: { login: pr.author?.login ?? "ghost", association: pr.authorAssociation },
        labels: pr.labels.nodes.map((/** @type {{ name: string }} */ node) => node.name),
        runIds: failed.map((/** @type {any} */ suite) => suite.workflowRun.databaseId),
        workflows: failed.map((/** @type {any} */ suite) => suite.workflowRun.workflow?.name ?? "CI"),
        rounds,
        reruns,
      },
    ]
  })
}

const FACTORY_PRS_QUERY = `
query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    pullRequests(states: OPEN, first: 30, orderBy: { field: UPDATED_AT, direction: DESC }) {
      nodes {
        number
        headRefName
        baseRefName
        author { login }
        authorAssociation
        labels(first: 50) { nodes { name } }
        reviewThreads(first: 50) {
          nodes {
            id
            isResolved
            isOutdated
            path
            line
            opening: comments(first: 1) {
              nodes {
                body
                author { __typename login }
                authorAssociation
              }
            }
            latest: comments(last: 1) {
              nodes { body }
            }
          }
        }
      }
    }
  }
}`

/**
 * The factory's own open PRs, as the Ship station needs them (#486): where
 * each is pointed, where its branch stands against the base, and which
 * review comments are still waiting for an answer.
 *
 * Only branches the factory built: where anyone else's PR points, and whether
 * they keep it up to date, is theirs.
 *
 * @param {string} repoRoot
 * @param {DispatcherConfig} config
 * @returns {import("../dispatcher.mjs").FactoryPr[]}
 */
export function factoryPrs(repoRoot, config) {
  const { owner, name } = repo()
  const response = JSON.parse(
    gh(["api", "graphql", "-f", `query=${FACTORY_PRS_QUERY}`, "-F", `owner=${owner}`, "-F", `name=${name}`]),
  )
  /** @type {any[]} */
  const prs = response.data.repository.pullRequests.nodes
  const ours = prs.filter((pr) => expectedBase(pr.headRefName, config) !== null)
  if (ours.length === 0) return []

  fetchOrigin(repoRoot)
  return ours.map((pr) => {
    const branch = pr.headRefName
    const base = /** @type {string} */ (expectedBase(branch, config))
    // Against the base the PR *should* have: a mis-pointed PR is blocked
    // before either answer is used, and asking git about the wrong base
    // would only add a second wrong thing to the comment.
    const refs = { repoRoot, branch, base }
    const behind = isBehind(refs)
    return {
      pr: pr.number,
      branch,
      base: pr.baseRefName,
      author: { login: pr.author?.login ?? "ghost", association: pr.authorAssociation },
      labels: pr.labels.nodes.map((/** @type {{ name: string }} */ node) => node.name),
      behind,
      conflicts: behind ? mergeConflicts(refs) : [],
      threads: waitingThreads(pr.reviewThreads.nodes, config),
      rounds: shipRounds(pr.number, config),
    }
  })
}

/**
 * The review threads on a PR still waiting for the factory: unresolved, not
 * made moot by a later push (`isOutdated`), opened by someone whose comment
 * the factory answers (`trust.mjs`), and without one of the station's own
 * replies as the last word in the thread.
 *
 * That last test is what stops the loop: the station never resolves a thread,
 * so a thread it has answered would otherwise come back every poll. A reply
 * after the factory's is a reviewer pushing back, and does come back.
 *
 * The comment handed over is the one that opened the thread, which is what
 * asked for something; the rest of the thread is the argument about it.
 *
 * @param {any[]} threads
 * @param {DispatcherConfig} config
 * @returns {import("../dispatcher.mjs").ReviewThread[]}
 */
function waitingThreads(threads, config) {
  const marker = config.ship ? stationMarker(config.ship.station) : null
  if (!marker) return []

  return threads.flatMap((thread) => {
    // Both ends of the thread, each as its own one-node page: the first
    // comment is the one that asked for something, the last is what decides
    // whether it is still waiting. Paging the whole thread to find either
    // would put a cap on how long a thread may get before the station
    // misreads it.
    const opening = thread.opening.nodes[0]
    const latest = thread.latest.nodes[0]
    if (thread.isResolved || thread.isOutdated || !opening || !latest) return []
    if (latest.body.includes(marker)) return []

    const author = { login: actorLogin(opening.author), association: opening.authorAssociation }
    if (!isReviewer(author, config)) return []

    return [
      {
        id: thread.id,
        author: author.login,
        path: thread.path ?? null,
        line: thread.line ?? null,
        comment: opening.body,
        // The reviewer's last word, when they have added one: a thread only
        // comes back after the factory has answered it if somebody replied,
        // and that reply is what the next round has to address.
        pushback: latest.body === opening.body ? null : latest.body,
      },
    ]
  })
}

const QA_CANDIDATES_QUERY = `
query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    pullRequests(states: OPEN, first: 30, orderBy: { field: UPDATED_AT, direction: DESC }) {
      nodes {
        number
        headRefName
        isDraft
        author { login }
        authorAssociation
        labels(first: 50) { nodes { name } }
        commits(last: 1) {
          nodes {
            commit {
              statusCheckRollup { state }
            }
          }
        }
      }
    }
  }
}`

const SPEC_PROMISE_QUERY = `
query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    issue(number: $number) {
      body
      subIssues(first: 100) { nodes { number state body } }
    }
  }
}`

/**
 * The specs whose integration branch looks finished, as the QA station needs
 * them (#490): the open draft PR on a `factory/spec-<n>` branch, how many of
 * that spec's tickets are still open, whether the head commit's checks are
 * green, and what the spec and its tickets promised.
 *
 * Only the spec's own integration branches: a ticket branch is QA'd with the
 * rest of its spec, and anyone else's PR isn't the factory's to drive.
 *
 * @param {DispatcherConfig} config
 * @returns {import("../dispatcher.mjs").QaCandidate[]}
 */
export function qaCandidates(config) {
  const { owner, name } = repo()
  const response = JSON.parse(
    gh(["api", "graphql", "-f", `query=${QA_CANDIDATES_QUERY}`, "-F", `owner=${owner}`, "-F", `name=${name}`]),
  )
  /** @type {any[]} */
  const prs = response.data.repository.pullRequests.nodes

  return prs.flatMap((pr) => {
    const spec = specNumber(pr.headRefName, config)
    if (spec === null) return []

    // A PR that is already ready for review has passed QA, and one whose
    // checks aren't green isn't worth a browser. The dispatcher owns both
    // rules, and drops such a PR before it looks at anything below — so the
    // three answers that cost API calls aren't fetched for one.
    const rollup = pr.commits.nodes[0]?.commit.statusCheckRollup?.state ?? null
    const checksGreen = rollup === "SUCCESS"
    const worthAsking = pr.isDraft && checksGreen

    return [
      {
        pr: pr.number,
        branch: pr.headRefName,
        spec,
        author: { login: pr.author?.login ?? "ghost", association: pr.authorAssociation },
        labels: pr.labels.nodes.map((/** @type {{ name: string }} */ node) => node.name),
        draft: pr.isDraft,
        checksGreen,
        ...(worthAsking
          ? { ...specPromise(spec), rounds: qaRounds(pr.number, config) }
          : // Not asked, because `draft` and `checksGreen` above already stop
            // this one. Zeroes rather than a sentinel: a count that means
            // "don't run" would be a trap for the next reader of QaCandidate.
            { openTickets: 0, criteria: [], rounds: 0 }),
      },
    ]
  })
}

/**
 * What a spec promised, and how much of it is still open.
 *
 * The spec's own acceptance criteria when it has any — spec #478 story 30
 * asks for "the spec's acceptance criteria", and a spec that states its own
 * has said what the feature is meant to do as a whole. Only when it states
 * none does this fall back to the union of its tickets', in ticket order,
 * which is what a spec written as user stories (#478 itself) leaves behind.
 * The fallback is honest but long: #478's 14 tickets come to 53 criteria.
 *
 * @param {number} spec
 * @returns {{ openTickets: number, criteria: string[] }}
 */
function specPromise(spec) {
  const { owner, name } = repo()
  const response = JSON.parse(
    gh([
      "api",
      "graphql",
      "-f",
      `query=${SPEC_PROMISE_QUERY}`,
      "-F",
      `owner=${owner}`,
      "-F",
      `name=${name}`,
      "-F",
      `number=${spec}`,
    ]),
  )
  const issue = response.data.repository.issue
  if (!issue) return { openTickets: 0, criteria: [] }

  /** @type {{ number: number, state: string, body: string }[]} */
  const tickets = issue.subIssues.nodes
  const own = acceptanceCriteria(issue.body ?? "")
  const fromTickets = tickets
    .slice()
    .sort((a, b) => a.number - b.number)
    .flatMap((ticket) => acceptanceCriteria(ticket.body ?? ""))

  return {
    openTickets: tickets.filter((ticket) => ticket.state === "OPEN").length,
    criteria: [...new Set(own.length > 0 ? own : fromTickets)],
  }
}

/** How much of a failing run's log a station is handed: the end, where the failure is. */
const LOG_TAIL_LINES = 400

/**
 * The tail of a failed run's jobs, as the CI-fix station is handed it: data
 * for the agent rather than a command for it to run. A whole CI log is far
 * longer than a prompt wants, and the failure is at the end of it. A log that
 * won't download (expired, or a run that never started) still leaves the
 * round worth attempting from the branch and the checks, so it reads as the
 * reason rather than throwing.
 *
 * @param {number} runId
 * @returns {string}
 */
export function failedRunLog(runId) {
  try {
    const lines = gh(["run", "view", String(runId), "--log-failed"]).split(/\r?\n/)
    const tail = lines.slice(-LOG_TAIL_LINES)
    const dropped = lines.length - tail.length
    return (dropped > 0 ? `…(${dropped} earlier lines dropped)\n` : "") + tail.join("\n")
  } catch (error) {
    return `The failed jobs' log couldn't be downloaded: ${/** @type {Error} */ (error).message}`
  }
}

/**
 * GraphQL gives a bot's login without the `[bot]` suffix REST and Actions
 * use; config.botActors uses the REST form.
 *
 * @param {{ __typename: string, login: string } | null} actor
 */
function actorLogin(actor) {
  if (!actor) return "ghost"
  return actor.__typename === "Bot" ? `${actor.login}[bot]` : actor.login
}

/**
 * Actions station runs in progress. Each holds one agent.
 *
 * @param {readonly string[]} workflows workflow file names, e.g. agent-review.yml
 * @returns {RunningStation[]}
 */
export function actionsStationRuns(workflows) {
  return workflows.flatMap((workflow) => {
    /** @type {{ databaseId: number }[]} */
    const runs = JSON.parse(
      gh(["run", "list", "--workflow", workflow, "--status", "in_progress", "--json", "databaseId", "--limit", "20"]),
    )
    return runs.map(() => ({ station: workflow.replace(/\.ya?ml$/, ""), agents: 1 }))
  })
}

/** @returns {{ owner: string, name: string }} */
function repo() {
  const { owner, name } = JSON.parse(gh(["repo", "view", "--json", "owner,name"]))
  return { owner: owner.login, name }
}
