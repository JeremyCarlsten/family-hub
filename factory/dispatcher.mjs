// @ts-check

/**
 * The factory's dispatcher (#478): the one place that decides what the
 * factory does. A pure function of a snapshot of GitHub state and the factory
 * config, returning the actions to take. Adapters build the snapshot
 * (github/reader.mjs) and apply the actions (github/writer.mjs); every guard
 * rule lives here and nowhere else.
 *
 * Rules, in the order they apply:
 * - Kill switch: with FACTORY_ENABLED off, nothing starts. A run that was
 *   already going still reports how it ended, since that starts no agent.
 * - Bot-actor loop guard: a label change made by one of the factory's bots
 *   never starts a station.
 * - Trusted authors only: a station never runs on a PR or issue opened by
 *   someone without access to the repo (e.g. Dependabot), because stations
 *   run its code next to the factory's credentials. The factory's own bots
 *   count as trusted.
 * - Dry run: for a station in dry run, every comment goes to the tracking
 *   issue (naming the PR/issue it was about), no labels change and no
 *   desktop notification fires. A polled station in dry run starts nothing:
 *   without its in-progress label, every poll would start it again.
 * - agent:blocked: work the maintainer has been asked about stays put. A
 *   station never starts on a subject still carrying the label; removing it
 *   is what resumes the work.
 * - Polled stations (Build, Fix, CI-fix, Ship, QA) start only from the local
 *   orchestrator's poll, never from a label event. A poll applies Gate A
 *   (only issues carrying the station's label, added by a person), refuses
 *   sub-issues labelled for a direct build, resumes runs left marked in
 *   progress with nothing running, and keeps the running agents, counting
 *   Actions stations, at or under the factory-wide cap. One subject gets one
 *   run at a time, within a poll as well as across polls.
 * - The review→fix loop: a review that reports findings is fixed and
 *   reviewed again, up to the round cap for the PR's branch. At the cap the
 *   factory escalates instead of starting another round.
 * - The CI-fix loop: a red CI run on a branch the factory built is diagnosed
 *   and fixed, up to a round cap. A failure the station judges not to be the
 *   branch's fault is re-run instead, at most once, and never "fixed" in
 *   code. Red branches the factory didn't build are left alone.
 * - The Ship station: a factory PR pointed at the wrong base is blocked
 *   before anything else happens to it; one that has fallen behind its base
 *   gets the base merged in, or is blocked with the conflicting files when
 *   that can't work; one whose review comments are still unanswered gets a
 *   round of answers, up to a round cap. PRs the factory didn't build are
 *   left alone.
 * - The QA station: a spec whose tickets are all closed, on a green draft
 *   PR, is driven against what the spec promised. A pass makes the PR ready
 *   for review, which is Gate B; a failure becomes a ticket under the spec,
 *   which Build picks up. A spec that promised nothing in writing, or that
 *   has used up its rounds, is asked about instead.
 * - Escalations (a failed run, or a run that stopped to ask the maintainer
 *   questions) add agent:blocked, explain on the subject and fire a desktop
 *   notification.
 *
 * There is deliberately no merge action: only the maintainer merges.
 */

import { feedbackReplies } from "./feedback-report.mjs"
import { qaCleanup, qaFailures, qaVerdict } from "./qa-report.mjs"
import { isTrusted } from "./trust.mjs"

/**
 * @typedef {{ kind: "pr" | "issue", number: number }} Subject
 *
 * @typedef {{
 *   triggerLabel: string,
 *   dryRun: boolean,
 *   polled?: boolean,
 *   minAgents?: number,
 *   maxAgents?: number,
 * }} StationConfig
 *   `polled` stations start from the orchestrator's poll and keep their
 *   trigger label while they work; the others start from the label event and
 *   consume the label. A run needs at least `minAgents` free agents and takes
 *   up to `maxAgents`.
 *
 * @typedef {{
 *   reviewStation: string,
 *   fixStation: string,
 *   maxRounds: { ticket: number, integration: number },
 * }} ReviewLoopConfig
 *   The review→fix loop (#484). A ticket PR gets `maxRounds.ticket` fix
 *   rounds; an integration branch, built from already-reviewed tickets, gets
 *   `maxRounds.integration`. Without this, a review is only ever reported.
 *
 * @typedef {{ station: string, maxRounds: number, maxReruns: number }} CiFixConfig
 *   The CI-fix loop (#485). A red CI run on a factory branch gets
 *   `maxRounds` attempts; at most `maxReruns` of them may be "this failure
 *   isn't the branch's fault, run it again". Without this, red CI is left to
 *   the maintainer.
 *
 * @typedef {{ station: string, maxRounds: number }} QaConfig
 *   The QA station (#490): `maxRounds` runs per spec, each of which either
 *   opens the gate or files the work that has to happen first. Without this,
 *   a finished branch waits for the maintainer to QA it by hand.
 *
 * @typedef {{ station: string, maxRounds: number, reviewers?: readonly string[] }} ShipConfig
 *   The Ship station (#486): what the factory does to keep its own open PRs
 *   shippable — the base check, merging the base back in, and answering
 *   review comments, for `maxRounds` rounds per PR. `reviewers` are the bot
 *   accounts whose comments count as worth answering, read by `trust.mjs`.
 *   Without this, a factory PR waits for the maintainer to relay all three.
 *
 * @typedef {{
 *   trackingIssue: number,
 *   botActors: readonly string[],
 *   labels: { inProgress: string, blocked: string },
 *   maxRunningAgents?: number,
 *   branchPrefix?: string,
 *   baseBranch?: string,
 *   reviewLoop?: ReviewLoopConfig,
 *   ciFix?: CiFixConfig,
 *   ship?: ShipConfig,
 *   qa?: QaConfig,
 *   stations: Readonly<Record<string, StationConfig>>,
 * }} DispatcherConfig
 *
 * @typedef {{ login: string, association: string }} Author
 *   `association` is GitHub's author_association (OWNER, MEMBER, COLLABORATOR, NONE, …).
 *
 * @typedef {{
 *   type: "label-added",
 *   label: string,
 *   actor: string,
 *   subject: Subject,
 *   subjectAuthor: Author,
 *   subjectLabels?: readonly string[],
 * }} LabelAdded
 *
 * @typedef {{
 *   type: "label-removed",
 *   label: string,
 *   actor: string,
 *   subject: Subject,
 *   subjectAuthor: Author,
 *   subjectLabels?: readonly string[],
 * }} LabelRemoved
 *
 * @typedef {{ question: string, recommendation: string }} EscalationQuestion
 *
 * @typedef {{ findings: number | null, rounds: number, branch: string }} ReviewResult
 *   What a review run found: the number of findings (`null` when the report
 *   didn't say, which stops the loop rather than guessing), how many fix
 *   rounds have already landed in this cycle, and the PR's head branch, which
 *   decides which round cap applies.
 *
 * @typedef {{ verdict: "fixed" | "infra" | null, runIds: readonly number[], rerunsLeft: number }} CiFixResult
 *   What a CI-fix run made of the red run: `fixed` (it pushed a fix, and that
 *   push runs CI again by itself), `infra` (nothing wrong with the branch, so
 *   the jobs are worth re-running) or `null` when its report didn't say,
 *   which ends the round with the report alone rather than guessing.
 *   `rerunsLeft` is the re-run budget the round started with, so a verdict of
 *   `infra` on an empty one stops instead of looping.
 *
 * @typedef {{ spec: number, criteria: readonly string[] }} QaResult
 *   What a QA run was testing: the spec whose promises it checked, and the
 *   criteria it was handed. The verdict and the failures are read out of its
 *   report (`qa-report.mjs`); this is what a filed ticket is hung under.
 *
 * @typedef {{ threadIds: readonly string[] }} FeedbackResult
 *   The review threads a Ship round was handed. The answers it wrote are
 *   read out of its report (`feedback-report.mjs`); this is the list they are
 *   checked against, so a thread id the station invented is posted nowhere.
 *
 * @typedef {{
 *   type: "station-finished",
 *   station: string,
 *   subject: Subject,
 *   outcome: "succeeded" | "failed" | "escalated",
 *   report: string,
 *   questions?: readonly EscalationQuestion[],
 *   review?: ReviewResult,
 *   ci?: CiFixResult,
 *   feedback?: FeedbackResult,
 *   qa?: QaResult,
 *   runUrl: string,
 * }} StationFinished
 *
 * @typedef {{
 *   issue: number,
 *   author: Author,
 *   labelledBy: string,
 *   labels: readonly string[],
 *   parent: number | null,
 *   subIssueCount: number,
 * }} BuildRequest
 *   An open issue carrying the build station's label. `labelledBy` is whoever
 *   added that label most recently; `parent` is its parent issue, if any.
 *
 * @typedef {{
 *   pr: number,
 *   branch: string,
 *   author: Author,
 *   labels: readonly string[],
 *   rounds: number,
 * }} FixRequest
 *   An open PR carrying the fix station's label, with its head branch and the
 *   number of fix rounds already landed in this cycle.
 *
 * @typedef {{
 *   pr: number,
 *   branch: string,
 *   author: Author,
 *   labels: readonly string[],
 *   runIds: readonly number[],
 *   workflows: readonly string[],
 *   rounds: number,
 *   reruns: number,
 * }} CiFailure
 *   An open PR whose head commit has failed Actions runs: every failed run,
 *   so one round sees all of them rather than fixing one and leaving the PR
 *   red, the workflows they belong to, and how many CI-fix rounds and re-runs
 *   this cycle has already had.
 *
 * @typedef {{
 *   id: string,
 *   author: string,
 *   path: string | null,
 *   line: number | null,
 *   comment: string,
 *   pushback: string | null,
 * }} ReviewThread
 *   An unresolved review thread on a factory PR whose last word isn't the
 *   factory's: a bot reviewer's comment, or the maintainer's, still waiting
 *   for an answer. `id` is GitHub's thread node id, which a reply is posted
 *   against. `comment` is what opened the thread — what it asked for.
 *
 *   `pushback` is the thread's latest comment when that isn't the opening
 *   one: a reviewer who answered back after the factory's reply. It is the
 *   only reason a thread comes round a second time, so without it a second
 *   round would re-read the original comment and repeat the answer that was
 *   just argued with.
 *
 * @typedef {{
 *   pr: number,
 *   branch: string,
 *   base: string,
 *   author: Author,
 *   labels: readonly string[],
 *   behind: boolean,
 *   conflicts: readonly string[],
 *   threads: readonly ReviewThread[],
 *   rounds: number,
 * }} FactoryPr
 *   One of the factory's own open PRs, as the Ship station finds it: where it
 *   is pointed, whether its base has moved on under it (`behind`) and which
 *   files stop that base being merged in (`conflicts`), the review comments
 *   still waiting for an answer, and how many rounds of answers this cycle
 *   has already had.
 *
 * @typedef {{
 *   pr: number,
 *   branch: string,
 *   spec: number,
 *   author: Author,
 *   labels: readonly string[],
 *   draft: boolean,
 *   openTickets: number,
 *   checksGreen: boolean,
 *   criteria: readonly string[],
 *   rounds: number,
 * }} QaCandidate
 *   A spec's integration PR, as the QA station finds it: the spec it builds,
 *   whether the PR is still a draft (a ready one has passed already and is
 *   the maintainer's), how many of the spec's tickets are still open, whether
 *   the head commit's checks are green, what the spec and its tickets
 *   promised, and how many QA runs this cycle has had.
 *
 * @typedef {{ station: string, subject?: Subject, agents: number }} RunningStation
 *   A station run in progress, locally or in Actions, and how many agents it holds.
 *
 * @typedef {{
 *   type: "poll",
 *   buildRequests?: readonly BuildRequest[],
 *   fixRequests?: readonly FixRequest[],
 *   ciFailures?: readonly CiFailure[],
 *   factoryPrs?: readonly FactoryPr[],
 *   qaCandidates?: readonly QaCandidate[],
 *   running: readonly RunningStation[],
 * }} Poll
 *
 * @typedef {{
 *   factoryEnabled: boolean,
 *   trigger: LabelAdded | LabelRemoved | StationFinished | Poll,
 * }} Snapshot
 *
 * @typedef {{
 *   skill: "implement-spec" | "implement",
 *   branch: string,
 *   ticketBranchPrefix: string,
 *   agents: number,
 * }} BuildPlan
 *   How to build: the skill to run, the deterministic integration branch, the
 *   prefix for per-ticket branches, and how many agents (the lead included)
 *   the build may run at once.
 *
 * @typedef {{ branch: string, round: number, roundsAllowed: number, agents: number }} FixPlan
 *   How to fix: the PR branch to commit on, which round of how many this is,
 *   so the fix agent knows how much rope is left, and how many agents it may
 *   run at once.
 *
 * @typedef {{
 *   branch: string,
 *   runIds: readonly number[],
 *   workflows: readonly string[],
 *   round: number,
 *   roundsAllowed: number,
 *   rerunsLeft: number,
 *   agents: number,
 * }} CiFixPlan
 *   How to fix red CI: the branch to commit on, the failed runs whose logs say
 *   why, which round of how many this is, and whether calling it an infra
 *   failure still buys a re-run.
 *
 * @typedef {{
 *   branch: string,
 *   threads: readonly ReviewThread[],
 *   round: number,
 *   roundsAllowed: number,
 *   agents: number,
 * }} FeedbackPlan
 *   How to answer a PR's review comments: the branch to commit on, the
 *   threads waiting for an answer, and which round of how many this is.
 *
 * @typedef {{
 *   spec: number,
 *   branch: string,
 *   criteria: readonly string[],
 *   round: number,
 *   roundsAllowed: number,
 *   agents: number,
 * }} QaPlan
 *   How to QA: the spec whose promises are being checked, the branch to run
 *   the app from, the criteria to test one by one, and which round of how
 *   many this is.
 *
 * @typedef {{
 *     type: "run-station",
 *     station: string,
 *     subject: Subject,
 *     build?: BuildPlan,
 *     fix?: FixPlan,
 *     ci?: CiFixPlan,
 *     feedback?: FeedbackPlan,
 *     qa?: QaPlan,
 *   }
 *   | { type: "add-label", subject: Subject, label: string }
 *   | { type: "remove-label", subject: Subject, label: string }
 *   | { type: "comment", subject: Subject, body: string }
 *   | { type: "reply-to-thread", subject: Subject, threadId: string, body: string }
 *   | { type: "update-branch", subject: Subject, base: string }
 *   | { type: "ready-for-review", subject: Subject }
 *   | {
 *       type: "create-ticket",
 *       subject: Subject,
 *       parent: number,
 *       title: string,
 *       body: string,
 *       labels: readonly string[],
 *     }
 *   | { type: "rerun-ci", subject: Subject, runIds: readonly number[] }
 *   | { type: "notify", subject: Subject, title: string, body: string }} Action
 *
 * @typedef {{ station: string, subject: Subject, actions: Action[] }} Decision
 */

/**
 * @param {Snapshot} snapshot
 * @param {DispatcherConfig} config
 * @returns {Action[]}
 */
export function dispatch(snapshot, config) {
  const { trigger } = snapshot
  if (!snapshot.factoryEnabled && trigger.type !== "station-finished") return []

  /** @type {(Decision | null)[]} */
  let decisions
  switch (trigger.type) {
    case "poll":
      decisions = onPoll(trigger, config)
      break
    case "label-added":
      decisions = [onLabelAdded(trigger, config)]
      break
    case "label-removed":
      decisions = [onBlockedRemoved(trigger, config)]
      break
    case "station-finished":
      decisions = [onStationFinished(trigger, config)]
      break
  }

  return decisions.flatMap((decision) => {
    if (!decision) return []
    const { station, subject, actions } = decision
    if (!config.stations[station].dryRun) return actions
    // A polled station in dry run decides nothing from a poll — not even an
    // escalation, whose whole job is to stop the next poll from asking again.
    // What it has already run still reports, which is the half of dry run
    // worth having.
    if (trigger.type === "poll" && config.stations[station].polled) return []
    return redirectForDryRun(actions, station, subject, config)
  })
}

/**
 * @param {LabelAdded} trigger
 * @param {DispatcherConfig} config
 * @returns {Decision | null}
 */
function onLabelAdded({ label, actor, subject, subjectAuthor, subjectLabels = [] }, config) {
  if (config.botActors.includes(actor)) return null
  if (!isTrusted(subjectAuthor, config)) return null

  const station = Object.keys(config.stations).find(
    (name) => config.stations[name].triggerLabel === label && !config.stations[name].polled,
  )
  if (!station) return null

  // The maintainer was asked something; nothing runs until they take the
  // label off, so an answer can't be reviewed or built straight past.
  if (subjectLabels.includes(config.labels.blocked)) {
    return {
      station,
      subject,
      actions: [
        // The trigger label goes, so adding it again after unblocking is a
        // fresh event the factory can act on.
        { type: "remove-label", subject, label },
        {
          type: "comment",
          subject,
          body: `🏭 The factory is waiting on you here: remove \`${config.labels.blocked}\` once you've replied, then add \`${label}\` again.`,
        },
      ],
    }
  }

  return {
    station,
    subject,
    actions: [
      { type: "remove-label", subject, label },
      { type: "add-label", subject, label: config.labels.inProgress },
      { type: "run-station", station, subject },
    ],
  }
}

/**
 * Unblocking is the whole resume gesture: taking `agent:blocked` off a PR
 * starts the review→fix loop again, now that the maintainer has answered,
 * with a fresh round budget. An issue needs nothing here — a build picks
 * itself back up on the next poll, from the label it still carries.
 *
 * @param {LabelRemoved} trigger
 * @param {DispatcherConfig} config
 * @returns {Decision | null}
 */
function onBlockedRemoved({ label, actor, subject, subjectAuthor }, config) {
  const station = config.reviewLoop?.reviewStation
  if (label !== config.labels.blocked || subject.kind !== "pr" || !station) return null
  if (config.botActors.includes(actor)) return null
  if (!isTrusted(subjectAuthor, config)) return null

  return {
    station,
    subject,
    actions: [
      { type: "add-label", subject, label: config.labels.inProgress },
      { type: "run-station", station, subject },
    ],
  }
}

/**
 * @param {StationFinished} trigger
 * @param {DispatcherConfig} config
 * @returns {Decision | null}
 */
function onStationFinished(
  { station, subject, outcome, report, questions = [], review, ci, feedback, qa, runUrl },
  config,
) {
  if (!Object.hasOwn(config.stations, station)) return null
  const { triggerLabel, polled } = config.stations[station]

  /** @type {Action[]} */
  const actions = [{ type: "remove-label", subject, label: config.labels.inProgress }]
  const resume = resumeLine(station, config)

  if (outcome === "succeeded") {
    // A polled station keeps its trigger label while it works; finishing
    // consumes it, so the next poll doesn't start the work again.
    if (polled) actions.push({ type: "remove-label", subject, label: triggerLabel })
    actions.push({ type: "comment", subject, body: `${report}\n\n<sub>${stationMarker(station)} · ${runLink(runUrl)}</sub>` })
    actions.push(...continueReviewLoop({ station, subject, review, config }))
    actions.push(...continueCiLoop({ station, subject, ci, config }))
    actions.push(...answerThreads({ station, subject, feedback, report, config }))
    actions.push(...openGateOrFileWork({ station, subject, qa, report, config }))
  } else if (outcome === "escalated") {
    const numbered = numberedQuestions(questions)
    const context = report ? `\n\n${report}` : ""
    actions.push(
      ...escalate(
        { subject, station, config },
        `🏭 The factory ${station} station needs your call before it can carry on.\n\n${numbered}${context}\n\n${resume}\n\n<sub>${runLink(runUrl)}</sub>`,
      ),
    )
  } else {
    actions.push(
      ...escalate(
        { subject, station, config },
        `🏭 The factory ${station} station failed.\n\n**Reason:** ${report}\n\n**Run:** ${runLink(runUrl)}\n\n${resume}`,
      ),
    )
  }
  return { station, subject, actions }
}

/**
 * @param {{ subject: Subject, station: string, config: DispatcherConfig }} about
 * @param {string} body
 * @returns {Action[]}
 */
function escalate({ subject, station, config }, body) {
  const target = `${subject.kind === "pr" ? "PR" : "issue"} #${subject.number}`
  return [
    { type: "add-label", subject, label: config.labels.blocked },
    { type: "comment", subject, body },
    { type: "notify", subject, title: `Factory needs you on ${target}`, body: `The ${station} station is blocked.` },
  ]
}

/**
 * How the maintainer resumes a station the factory has blocked. One fact in
 * one place: a polled station picks itself back up off the label it still
 * carries, where one started by a label event needs that label adding again.
 *
 * @param {string} station
 * @param {DispatcherConfig} config
 * @returns {string}
 */
function resumeLine(station, config) {
  const { triggerLabel, polled } = config.stations[station]
  return polled
    ? `Reply here, then remove \`${config.labels.blocked}\` to resume on the next poll.`
    : `Reply here, then remove \`${config.labels.blocked}\` and add \`${triggerLabel}\` again to carry on.`
}

/**
 * Every escalation the factory writes has the same three parts: what
 * happened, the numbered questions with a recommended answer each, and how to
 * resume. Saying them in one place is what keeps them worded the same across
 * eight call sites (#478 story 43).
 *
 * @param {{ subject: Subject, station: string, config: DispatcherConfig }} about
 * @param {{ context: string, questions: readonly EscalationQuestion[], resume?: string }} ask
 *   `resume` overrides the station's own resume gesture, for the few places
 *   that have something more specific to say about it.
 * @returns {Action[]}
 */
function askMaintainer({ subject, station, config }, { context, questions, resume }) {
  const how = resume ?? resumeLine(station, config)
  return escalate({ subject, station, config }, `${context}\n\n${numberedQuestions(questions)}\n\n${how}`)
}

/**
 * @param {number} count
 * @param {string} noun
 * @param {string} [plural] the plural form, when it isn't the noun plus "s"
 */
function plural(count, noun, plural) {
  if (count === 1) return `${count} ${noun}`
  return `${count} ${plural ?? `${noun}s`}`
}

/**
 * Numbered questions, each with its recommended answer, so the maintainer can
 * unblock with a short reply.
 *
 * @param {readonly EscalationQuestion[]} questions
 */
function numberedQuestions(questions) {
  return questions
    .map(({ question, recommendation }, index) => `${index + 1}. **${question}**\n   Recommended: ${recommendation}`)
    .join("\n")
}

/**
 * The station a poll builds with: the polled station that isn't one of the
 * loops the factory runs on a PR of its own (fix, CI-fix). The local
 * orchestrator reads the same answer, so the two never disagree about what it
 * polls for.
 *
 * @param {DispatcherConfig} config
 * @returns {string | undefined}
 */
export function buildStation(config) {
  const loopStations = [config.reviewLoop?.fixStation, config.ciFix?.station]
  return Object.keys(config.stations).find(
    (name) => config.stations[name].polled && !loopStations.includes(name),
  )
}

/**
 * The footer a station's own comments carry. Readers count a station's
 * comments to know how many review→fix rounds a PR has had, so the marker is
 * defined here, with the comments that use it.
 *
 * @param {string} station
 */
export function stationMarker(station) {
  return `🏭 Factory ${station} station`
}

/** Actions runs link to their run page; local runs name their log file. */
function runLink(/** @type {string} */ runUrl) {
  return /^https?:\/\//.test(runUrl) ? `[run](${runUrl})` : runUrl
}

/**
 * The review→fix loop (#484), after a station run succeeded: a review with
 * findings is handed to the fix station, and a fix that landed is reviewed
 * again, until the review is clean or the PR's rounds run out. A review that
 * didn't say how many findings it had (`findings: null`) ends the loop too:
 * better to report and stop than to guess.
 *
 * @param {{ station: string, subject: Subject, review: ReviewResult | undefined, config: DispatcherConfig }} finished
 * @returns {Action[]}
 */
function continueReviewLoop({ station, subject, review, config }) {
  const loop = config.reviewLoop
  if (!loop) return []

  if (station === loop.fixStation) {
    return [{ type: "add-label", subject, label: config.stations[loop.reviewStation].triggerLabel }]
  }
  if (station !== loop.reviewStation || !review?.findings) return []

  const allowed = roundsAllowed(review.branch, config)
  if (review.rounds < allowed) {
    return [{ type: "add-label", subject, label: config.stations[loop.fixStation].triggerLabel }]
  }

  return askMaintainer(
    { subject, station, config },
    {
      context: `🏭 The review above still reports ${plural(review.findings, "finding")} after the ${plural(allowed, "fix round")} this branch gets, so the factory stopped rather than looping.`,
      questions: [
        {
          question: "Which of the findings above should the factory still fix?",
          recommendation:
            "Reply with the call on each one; anything you don't mention, the factory treats as declined. Fixing them yourself is fine too.",
        },
      ],
      resume: `Reply here, then remove \`${config.labels.blocked}\` and add \`${config.stations[loop.reviewStation].triggerLabel}\` again to carry on with a fresh round budget.`,
    },
  )
}

/**
 * The CI-fix loop (#485), after a CI-fix run succeeded. A branch it fixed
 * needs nothing more from the factory: the push it made runs CI again by
 * itself, and if that goes red too, the next poll sees it as a fresh round. A
 * failure it judged not to be the branch's fault gets the jobs re-run — once,
 * after which a still-red check is the maintainer's to look at, since the
 * station has already said twice that there is nothing to fix.
 *
 * @param {{ station: string, subject: Subject, ci: CiFixResult | undefined, config: DispatcherConfig }} finished
 * @returns {Action[]}
 */
function continueCiLoop({ station, subject, ci, config }) {
  const ciFix = config.ciFix
  if (!ciFix || station !== ciFix.station || ci?.verdict !== "infra") return []

  if (ci.rerunsLeft > 0) return [{ type: "rerun-ci", subject, runIds: ci.runIds }]

  return askMaintainer(
    { subject, station, config },
    {
      context: `🏭 The CI-fix station says this failure isn't the branch's fault, and the ${plural(ciFix.maxReruns, "re-run")} it gets didn't clear it.`,
      questions: [
        {
          question: "What should happen to the red check on this PR?",
          recommendation:
            "Read the report above: if the check is genuinely broken rather than flaky, fixing the check itself is the next move. " +
            "Re-run it yourself if you'd rather give it one more go.",
        },
      ],
    },
  )
}

/**
 * The Ship station's answers (#486), after a round succeeded: each reply it
 * wrote goes on the thread that asked for it, so whoever commented sees the
 * answer where they left the question rather than in a report further down
 * the page.
 *
 * Only threads the station was actually handed are replied to: the ids come
 * out of an agent's prose, and one it invented would otherwise be posted
 * somewhere nobody asked. A round that answered nothing leaves the report
 * alone to speak for it — the same stop as a review with no findings count.
 *
 * Nothing here resolves a thread. Whoever asked decides when they have their
 * answer; the factory only ever adds to the conversation. Each reply carries
 * the station's footer, which is how the next poll tells a thread the factory
 * has answered from one still waiting for it.
 *
 * @param {{
 *   station: string,
 *   subject: Subject,
 *   feedback: FeedbackResult | undefined,
 *   report: string,
 *   config: DispatcherConfig,
 * }} finished
 * @returns {Action[]}
 */
function answerThreads({ station, subject, feedback, report, config }) {
  if (!config.ship || station !== config.ship.station || !feedback) return []

  return feedbackReplies(report)
    .filter((reply) => feedback.threadIds.includes(reply.threadId))
    .map((reply) => ({
      type: "reply-to-thread",
      subject,
      threadId: reply.threadId,
      body: `${reply.body}\n\n<sub>${stationMarker(station)}</sub>`,
    }))
}

/**
 * What a finished QA run does (#490). The verdict is the only part of the
 * report the factory reads, and it decides between the two things QA exists
 * to do:
 *
 * - **pass** — the draft PR becomes ready for review. That is Gate B: a
 *   ready PR means the work is the maintainer's turn, and nothing but a
 *   passed QA says so.
 * - **fail** — the failed criteria become one ticket under the spec, and the
 *   spec goes back in the Build queue so that ticket is actually picked up.
 *   The PR stays a draft, because a feature that didn't do what it promised
 *   isn't anyone's turn yet.
 *
 * Filing the ticket is not on its own enough to route the work: Build polls
 * the build label on a *spec*, that label was consumed when the build
 * finished, and a ticket labelled for a direct build is refused with a
 * pointer to its parent. So the spec is what gets re-labelled — which also
 * means the build resumes on the same integration branch, reads the open
 * ticket, and lands the fix where the rest of the feature already is.
 *
 * This is not a second Gate A: the maintainer approved this spec, and spec
 * #478 story 32 asks for a QA failure to go back through the same pipeline.
 *
 * A report that stated no verdict leaves the PR exactly as it was, with the
 * report on it: better to stop than to open the gate on a guess.
 *
 * A pass is also checked for one thing the station can't be taken on trust
 * about: what it cleaned up. QA signs into the real app and makes real rows
 * in the production database, so a pass that never says what happened to
 * them is asked about rather than waved through (spec #478 story 34).
 *
 * One ticket per run, not one per criterion: Build works a spec's tickets
 * together on its integration branch, and the failures of a single run are
 * one piece of work. Filing one ticket per symptom would start one build per
 * symptom, all on the same branch.
 *
 * @param {{
 *   station: string,
 *   subject: Subject,
 *   qa: QaResult | undefined,
 *   report: string,
 *   config: DispatcherConfig,
 * }} finished
 * @returns {Action[]}
 */
function openGateOrFileWork({ station, subject, qa, report, config }) {
  if (!config.qa || station !== config.qa.station || !qa) return []

  const verdict = qaVerdict(report)
  if (verdict === "pass") {
    return qaCleanup(report) === null
      ? askMaintainer(
          { subject, station, config },
          {
            context:
              "🏭 QA passed every criterion but didn't say what it cleaned up, and it signs into the real app " +
              "against the production database. So the factory left this PR a draft rather than opening the gate " +
              "on a run that may have left rows behind.",
            questions: [
              {
                question: `Is there anything left over from QA's run on #${qa.spec}?`,
                recommendation:
                  "Check the test maker's account for anything named `QA " +
                  `${qa.spec} …\` and delete what you find, then mark the PR ready yourself — the criteria did all ` +
                  "pass, so this is housekeeping rather than a failure.",
              },
            ],
          },
        )
      : [{ type: "ready-for-review", subject }]
  }
  if (verdict !== "fail") return []

  const failures = qaFailures(report)
  if (failures.length === 0) return []

  const buildStationName = buildStation(config)
  /** @type {Subject} */
  const spec = { kind: "issue", number: qa.spec }

  return [
    {
      type: "create-ticket",
      subject,
      parent: qa.spec,
      title: `QA: ${plural(failures.length, "criterion", "criteria")} failed on #${qa.spec}`,
      body: qaTicketBody({ spec: qa.spec, pr: subject.number, failures }),
      labels: ["ready-for-agent"],
    },
    ...(buildStationName
      ? [
          /** @type {Action} */ ({
            type: "add-label",
            subject: spec,
            label: config.stations[buildStationName].triggerLabel,
          }),
        ]
      : []),
  ]
}

/**
 * The ticket a failed QA run files: what was promised, what the station saw
 * instead, and where the evidence is. Written for whoever picks it up next,
 * which is an implementer agent rather than a person.
 *
 * @param {{
 *   spec: number,
 *   pr: number,
 *   failures: readonly { criterion: string, observed: string }[],
 * }} failed
 * @returns {string}
 */
function qaTicketBody({ spec, pr, failures }) {
  const indent = (/** @type {string} */ text) => text.split(/\r?\n/).join("\n      ")
  const listed = failures
    .map(({ criterion, observed }) => `- [ ] ${criterion}${observed ? `\n      ${indent(observed)}` : ""}`)
    .join("\n")
  const didntHold = failures.length === 1 ? "one criterion didn't hold" : "some criteria didn't hold"

  return [
    "## Parent",
    "",
    `#${spec}`,
    "",
    "## What to build",
    "",
    `QA drove the app against #${spec} on PR #${pr} and ${didntHold}. Make them hold.`,
    "",
    `The QA report on PR #${pr} says what it saw, and where it saved its screenshots.`,
    "",
    "## Acceptance criteria",
    "",
    listed,
  ].join("\n")
}

/**
 * Where one of the factory's own branches should be pointed (#486). A spec's
 * tickets land on its integration branch, and only the integration branch —
 * or a standalone issue's — goes at the base branch, which is the only thing
 * the maintainer merges. `null` means the factory has no opinion: the branch
 * isn't one it built, so where its PR points is whoever made it's business.
 *
 * This is the check that #468 lacked, when a stacked PR was merged into the
 * wrong base.
 *
 * @param {string} branch
 * @param {DispatcherConfig} config
 * @returns {string | null}
 */
export function expectedBase(branch, { branchPrefix = "", baseBranch = "master" }) {
  if (!branch.startsWith(branchPrefix)) return null
  const name = branch.slice(branchPrefix.length)
  // Either kind of build names its ticket branches after its own branch
  // (`buildPlan`'s `ticketBranchPrefix`), so a standalone issue's tickets are
  // `issue-<n>-ticket-<m>` and need the same check — a ticket PR outside it
  // is the exact stacked-PR shape #468 was.
  const ticket = name.match(/^((?:spec|issue)-\d+)-ticket-\d+$/)
  if (ticket) return `${branchPrefix}${ticket[1]}`
  return /^(spec|issue)-\d+$/.test(name) ? baseBranch : null
}

/**
 * The spec a branch is building, when it is a spec's integration branch
 * (#490). `null` for everything else: a ticket branch's work is QA'd with the
 * rest of its spec on the integration branch, a standalone issue has no
 * tickets to wait for, and a branch the factory didn't build isn't its to
 * drive.
 *
 * @param {string} branch
 * @param {DispatcherConfig} config
 * @returns {number | null}
 */
export function specNumber(branch, { branchPrefix = "" }) {
  if (!branch.startsWith(branchPrefix)) return null
  const spec = branch.slice(branchPrefix.length).match(/^spec-(\d+)$/)
  return spec ? Number(spec[1]) : null
}

/**
 * How many fix rounds a PR gets. A spec's integration branch
 * (`factory/spec-<n>`) is built from tickets that were each reviewed and
 * fixed already, so it gets fewer. Everything else — a ticket branch, a
 * standalone issue's branch, a branch the factory didn't make — has had no
 * review of its own yet, so it gets the full allowance.
 *
 * @param {string} branch
 * @param {DispatcherConfig} config
 * @returns {number}
 */
function roundsAllowed(branch, { branchPrefix = "", reviewLoop }) {
  const { ticket, integration } = /** @type {ReviewLoopConfig} */ (reviewLoop).maxRounds
  const name = branch.startsWith(branchPrefix) ? branch.slice(branchPrefix.length) : null
  return name !== null && /^spec-\d+$/.test(name) ? integration : ticket
}

/**
 * A poll of the factory's polled stations. Builds are decided before fixes: a
 * build is a whole spec's progress, where a fix is one PR's last mile, and a
 * build that has to wait for agents doesn't stop a one-agent fix from
 * starting in what's left. Whichever station gets there first claims the
 * subject, so a poll never starts two agents on one PR.
 *
 * @param {Poll} poll
 * @param {DispatcherConfig} config
 * @returns {Decision[]}
 */
function onPoll(
  { buildRequests = [], fixRequests = [], ciFailures = [], factoryPrs = [], qaCandidates = [], running },
  config,
) {
  const capacity = agentCapacity(running, config)
  return [
    ...buildDecisions(buildRequests, capacity, config),
    ...fixDecisions(fixRequests, capacity, config),
    // After those two: a review finding is a promise to the maintainer, where
    // red CI is the branch's own business, and a fix that pushes runs CI
    // again anyway.
    ...ciFixDecisions(ciFailures, capacity, config),
    // Last of the writing stations: a comment waiting on a PR is less urgent
    // than a finding or a red check, and the base check and the base merge
    // want the branch settled first.
    ...shipDecisions(factoryPrs, capacity, config),
    // QA is the end of the line, and the slowest thing the factory does, so
    // it goes after everything that might still change the branch.
    ...qaDecisions(qaCandidates, capacity, config),
  ]
}

/**
 * @typedef {{
 *   take: (minAgents: number, maxAgents: number) => number | null,
 *   isRunning: (subject: Subject) => boolean,
 *   claim: (subject: Subject) => void,
 * }} AgentCapacity
 *   What a poll has left to spend: `take` hands out agents until the
 *   factory-wide cap is reached and then returns null, `isRunning` says
 *   whether an issue or PR is already being worked on, and `claim` marks one
 *   this poll has just given to a station, so a later station in the same
 *   poll leaves it alone.
 *
 * @param {readonly RunningStation[]} running
 * @param {DispatcherConfig} config
 * @returns {AgentCapacity}
 */
function agentCapacity(running, config) {
  let free = (config.maxRunningAgents ?? Infinity) - running.reduce((sum, run) => sum + run.agents, 0)
  /** @type {Subject[]} */
  const claimed = []
  return {
    claim: (subject) => void claimed.push(subject),
    take(minAgents, maxAgents) {
      if (free < minAgents) return null
      // A run takes as many free agents as it may; its maxAgents stays under
      // the cap, leaving room for Actions stations, which label events start
      // without asking.
      const agents = Math.max(minAgents, Math.min(free, maxAgents))
      free -= agents
      return agents
    },
    isRunning: (subject) =>
      [...running.map((run) => run.subject), ...claimed].some(
        (busy) => busy?.kind === subject.kind && busy.number === subject.number,
      ),
  }
}

/**
 * The Build station's share of a poll. Refusals come first, since they run no
 * agent; then interrupted builds resume before new ones start, oldest first,
 * while enough agents are free under the cap.
 *
 * @param {readonly BuildRequest[]} buildRequests
 * @param {AgentCapacity} capacity
 * @param {DispatcherConfig} config
 * @returns {Decision[]}
 */
function buildDecisions(buildRequests, { take, isRunning, claim }, config) {
  const station = buildStation(config)
  if (!station) return []
  const { triggerLabel, minAgents = 1, maxAgents = Infinity } = config.stations[station]
  const { inProgress, blocked } = config.labels

  const eligible = buildRequests.filter(
    (request) =>
      !config.botActors.includes(request.labelledBy) &&
      isTrusted(request.author, config) &&
      !request.labels.includes(blocked),
  )

  /** @type {Decision[]} */
  const decisions = []
  for (const { issue, parent } of eligible) {
    if (parent === null) continue
    /** @type {Subject} */
    const subject = { kind: "issue", number: issue }
    decisions.push({
      station,
      subject,
      actions: [
        { type: "remove-label", subject, label: triggerLabel },
        {
          type: "comment",
          subject,
          body: `🏭 The factory doesn't build a ticket on its own: #${issue} is part of #${parent}, and a spec's tickets are built together on its integration branch, in task-graph order.\n\nTo build it, add \`${triggerLabel}\` to #${parent} instead.`,
        },
      ],
    })
  }

  const interrupted = (/** @type {BuildRequest} */ request) => Number(request.labels.includes(inProgress))
  const queue = eligible
    .filter((request) => request.parent === null && !isRunning({ kind: "issue", number: request.issue }))
    .sort((a, b) => interrupted(b) - interrupted(a) || a.issue - b.issue)

  for (const request of queue) {
    // A build takes a lead plus implementers, mergers and reviewers.
    const agents = take(minAgents, maxAgents)
    if (agents === null) break

    /** @type {Subject} */
    const subject = { kind: "issue", number: request.issue }
    claim(subject)
    /** @type {Action[]} */
    const actions = []
    if (!interrupted(request)) actions.push({ type: "add-label", subject, label: inProgress })
    actions.push({ type: "run-station", station, subject, build: buildPlan(request, agents, config) })
    decisions.push({ station, subject, actions })
  }
  return decisions
}

/**
 * The Fix station's share of a poll: the PRs the review station handed over.
 * The label is the factory's own, not an approval, so who added it doesn't
 * matter — but the cap does, and a label left behind past it is dropped with
 * a reason rather than obeyed.
 *
 * @param {readonly FixRequest[]} fixRequests
 * @param {AgentCapacity} capacity
 * @param {DispatcherConfig} config
 * @returns {Decision[]}
 */
function fixDecisions(fixRequests, { take, isRunning, claim }, config) {
  const station = config.reviewLoop?.fixStation
  if (!station) return []
  const { triggerLabel, minAgents = 1, maxAgents = 1 } = config.stations[station]
  const { inProgress, blocked } = config.labels

  const eligible = fixRequests.filter(
    (request) => isTrusted(request.author, config) && !request.labels.includes(blocked),
  )
  const roundsLeft = (/** @type {FixRequest} */ request) => roundsAllowed(request.branch, config) - request.rounds

  /** @type {Decision[]} */
  const decisions = []
  for (const request of eligible) {
    if (roundsLeft(request) > 0) continue
    /** @type {Subject} */
    const subject = { kind: "pr", number: request.pr }
    const allowed = roundsAllowed(request.branch, config)
    decisions.push({
      station,
      subject,
      actions: [
        { type: "remove-label", subject, label: triggerLabel },
        {
          type: "comment",
          subject,
          body: `🏭 This PR has had the ${plural(allowed, "fix round")} its branch gets, so the factory left this one alone.`,
        },
      ],
    })
  }

  const queue = eligible
    .filter((request) => roundsLeft(request) > 0 && !isRunning({ kind: "pr", number: request.pr }))
    .sort((a, b) => a.pr - b.pr)

  for (const request of queue) {
    const agents = take(minAgents, maxAgents)
    if (agents === null) break

    /** @type {Subject} */
    const subject = { kind: "pr", number: request.pr }
    claim(subject)
    /** @type {Action[]} */
    const actions = []
    if (!request.labels.includes(inProgress)) actions.push({ type: "add-label", subject, label: inProgress })
    actions.push({
      type: "run-station",
      station,
      subject,
      fix: {
        branch: request.branch,
        round: request.rounds + 1,
        roundsAllowed: roundsAllowed(request.branch, config),
        agents,
      },
    })
    decisions.push({ station, subject, actions })
  }
  return decisions
}

/**
 * The CI-fix station's share of a poll: the open PRs whose CI is red. No
 * label gates this one — the red run is the trigger — so the guards are the
 * branch and the cap. Only branches the factory built are its to commit on;
 * a red check on anyone else's branch is theirs. At the round cap the factory
 * stops and asks, rather than attempting the same failure forever.
 *
 * @param {readonly CiFailure[]} ciFailures
 * @param {AgentCapacity} capacity
 * @param {DispatcherConfig} config
 * @returns {Decision[]}
 */
function ciFixDecisions(ciFailures, { take, isRunning, claim }, config) {
  const ciFix = config.ciFix
  if (!ciFix) return []
  const station = ciFix.station
  const { triggerLabel, minAgents = 1, maxAgents = 1 } = config.stations[station]
  const { inProgress, blocked } = config.labels

  const eligible = ciFailures.filter(
    (failure) =>
      failure.branch.startsWith(config.branchPrefix ?? "") &&
      isTrusted(failure.author, config) &&
      !failure.labels.includes(blocked),
  )

  /** @type {Decision[]} */
  const decisions = []
  for (const failure of eligible) {
    if (failure.rounds < ciFix.maxRounds) continue
    /** @type {Subject} */
    const subject = { kind: "pr", number: failure.pr }
    decisions.push({
      station,
      subject,
      actions: askMaintainer(
        { subject, station, config },
        {
          context: `🏭 CI is still red on this PR after the ${plural(ciFix.maxRounds, "attempt")} the factory gets at it, so it stopped rather than trying again.`,
          questions: [
            {
              question: "What should happen to the red check on this PR?",
              recommendation:
                "Read the CI-fix reports above: they say what each round tried. Fixing it by hand is often quicker from here. " +
                `Removing \`${blocked}\` gives the factory a fresh set of attempts.`,
            },
          ],
        },
      ),
    })
  }

  const queue = eligible
    .filter((failure) => failure.rounds < ciFix.maxRounds && !isRunning({ kind: "pr", number: failure.pr }))
    .sort((a, b) => a.pr - b.pr)

  for (const failure of queue) {
    const agents = take(minAgents, maxAgents)
    if (agents === null) break

    /** @type {Subject} */
    const subject = { kind: "pr", number: failure.pr }
    claim(subject)
    /** @type {Action[]} */
    const actions = []
    if (!failure.labels.includes(inProgress)) actions.push({ type: "add-label", subject, label: inProgress })
    if (!failure.labels.includes(triggerLabel)) actions.push({ type: "add-label", subject, label: triggerLabel })
    actions.push({
      type: "run-station",
      station,
      subject,
      ci: {
        branch: failure.branch,
        runIds: failure.runIds,
        workflows: failure.workflows,
        round: failure.rounds + 1,
        roundsAllowed: ciFix.maxRounds,
        rerunsLeft: Math.max(0, ciFix.maxReruns - failure.reruns),
        agents,
      },
    })
    decisions.push({ station, subject, actions })
  }
  return decisions
}

/**
 * The Ship station's share of a poll (#486): the three things that keep the
 * factory's own open PRs shippable, decided per PR in the order they matter.
 *
 * 1. **The base.** A PR pointed somewhere it shouldn't be is blocked, and
 *    nothing else is done to it — the #468 wrong-base merge is why this check
 *    exists, and merging or committing onto a mis-pointed PR only buries it.
 * 2. **The base merge.** A branch whose base has moved gets it merged in, so
 *    drift and conflicts surface while they are still small. That is a merge,
 *    not a decision, so it takes no agent — but not while another station is
 *    committing on the branch, whose push it would turn into a
 *    non-fast-forward. When the merge can't work, the conflicting files go to
 *    the maintainer, who is the one who can resolve them.
 * 3. **The comments.** Review comments still waiting for an answer get a
 *    round, up to the cap; at the cap the factory asks rather than letting a
 *    bot and an agent talk past each other forever.
 *
 * A PR behind its base waits for the next poll for its comments, so the
 * answers are written on the updated branch rather than against what the
 * base has already changed.
 *
 * @param {readonly FactoryPr[]} factoryPrs
 * @param {AgentCapacity} capacity
 * @param {DispatcherConfig} config
 * @returns {Decision[]}
 */
function shipDecisions(factoryPrs, { take, isRunning, claim }, config) {
  const ship = config.ship
  if (!ship) return []
  const station = ship.station
  const { triggerLabel, minAgents = 1, maxAgents = 1 } = config.stations[station]
  const { inProgress, blocked } = config.labels

  const eligible = factoryPrs.filter(
    (pr) =>
      expectedBase(pr.branch, config) !== null &&
      isTrusted(pr.author, config) &&
      !pr.labels.includes(blocked),
  )

  /** @type {Decision[]} */
  const decisions = []
  /** @type {FactoryPr[]} */
  const settled = []

  for (const pr of eligible) {
    /** @type {Subject} */
    const subject = { kind: "pr", number: pr.pr }
    const expected = /** @type {string} */ (expectedBase(pr.branch, config))

    if (pr.base !== expected) {
      decisions.push({ station, subject, actions: wrongBase({ subject, station, pr, expected, config }) })
      continue
    }
    if (pr.conflicts.length > 0 || pr.behind) {
      // Neither answer is acted on while another station is committing on
      // this branch. A merge pushed under a working agent makes that agent's
      // own push a non-fast-forward and loses the round; and a conflict is
      // read from origin, which the agent is about to add to, so blocking the
      // PR for it now would gate every station's next poll over a state that
      // is still moving. Both wait a poll, by which time the branch is still.
      if (isRunning(subject)) continue
      decisions.push({
        station,
        subject,
        actions:
          pr.conflicts.length > 0
            ? conflicted({ subject, station, pr, expected, config })
            : [{ type: "update-branch", subject, base: expected }],
      })
      continue
    }
    settled.push(pr)
  }

  for (const pr of settled) {
    if (pr.threads.length === 0) continue
    /** @type {Subject} */
    const subject = { kind: "pr", number: pr.pr }

    if (pr.rounds >= ship.maxRounds) {
      decisions.push({ station, subject, actions: outOfRounds({ subject, station, pr, config }) })
      continue
    }
    if (isRunning(subject)) continue

    const agents = take(minAgents, maxAgents)
    if (agents === null) break

    claim(subject)
    /** @type {Action[]} */
    const actions = []
    if (!pr.labels.includes(inProgress)) actions.push({ type: "add-label", subject, label: inProgress })
    if (!pr.labels.includes(triggerLabel)) actions.push({ type: "add-label", subject, label: triggerLabel })
    actions.push({
      type: "run-station",
      station,
      subject,
      feedback: {
        branch: pr.branch,
        threads: pr.threads,
        round: pr.rounds + 1,
        roundsAllowed: ship.maxRounds,
        agents,
      },
    })
    decisions.push({ station, subject, actions })
  }
  return decisions
}

/**
 * A factory PR pointed at a base it shouldn't be. Retargeting a PR changes
 * what merging it would do, so the factory never does it quietly: it stops
 * and says what it expected.
 *
 * @param {{ subject: Subject, station: string, pr: FactoryPr, expected: string, config: DispatcherConfig }} wrong
 * @returns {Action[]}
 */
function wrongBase({ subject, station, pr, expected, config }) {
  return askMaintainer(
    { subject, station, config },
    {
      context: `🏭 This PR is pointed at \`${pr.base}\`, but \`${pr.branch}\` should merge into \`${expected}\`, so the factory stopped before doing anything else to it.`,
      questions: [
        {
          question: `Should PR #${pr.pr} target \`${expected}\`?`,
          recommendation:
            `Retarget it with \`gh pr edit ${pr.pr} --base ${expected}\` if it was opened against the wrong base. ` +
            "If the base is right and the factory's expectation is wrong, say so — this is the check that #468 lacked, " +
            "and it is deliberately a question rather than an automatic retarget.",
        },
      ],
    },
  )
}

/**
 * A factory PR whose base can't be merged in. Resolving a conflict is a
 * judgement about two changes that both meant something, so it goes to the
 * maintainer with the files named — not to an agent in an unattended round.
 *
 * @param {{ subject: Subject, station: string, pr: FactoryPr, expected: string, config: DispatcherConfig }} clash
 * @returns {Action[]}
 */
function conflicted({ subject, station, pr, expected, config }) {
  const listed = pr.conflicts
    .slice(0, 20)
    .map((path) => `- \`${path}\``)
    .join("\n")
  const rest = pr.conflicts.length > 20 ? `\n- …and ${pr.conflicts.length - 20} more` : ""

  return askMaintainer(
    { subject, station, config },
    {
      context:
        `🏭 \`${expected}\` has moved on under \`${pr.branch}\`, and merging it in conflicts in ${plural(pr.conflicts.length, "file")}:\n\n` +
        `${listed}${rest}\n\nThe factory merged nothing and committed nothing.`,
      questions: [
        {
          question: `How should ${expected} be merged into ${pr.branch}?`,
          recommendation:
            `By hand, with the \`resolving-merge-conflicts\` skill: \`git merge origin/${expected}\` in a worktree on ` +
            "the branch. Which side wins in each file is a call about two changes that both meant something, which is " +
            "why the factory asks rather than guessing.",
        },
      ],
    },
  )
}

/**
 * A factory PR whose comments are still unanswered after every round it gets.
 * Two rounds means the station has already said its piece twice; a third is
 * an argument, not a fix.
 *
 * @param {{ subject: Subject, station: string, pr: FactoryPr, config: DispatcherConfig }} stuck
 * @returns {Action[]}
 */
function outOfRounds({ subject, station, pr, config }) {
  const ship = /** @type {ShipConfig} */ (config.ship)
  return askMaintainer(
    { subject, station, config },
    {
      context: `🏭 ${plural(pr.threads.length, "review comment")} on this PR are still waiting after the ${plural(ship.maxRounds, "round")} the factory gets at them, so it stopped rather than answering again.`,
      questions: [
        {
          question: "Which of the waiting comments should the factory still act on?",
          recommendation:
            "Read the replies above: they say what each round decided. A comment the factory has already declined twice " +
            `usually needs you to settle it. Removing \`${config.labels.blocked}\` gives it a fresh set of rounds.`,
        },
      ],
    },
  )
}

/**
 * The QA station's share of a poll (#490): the end of the line, where a
 * finished feature is driven in a real browser against what it promised.
 *
 * The conditions are all "is this actually finished": every ticket in the
 * spec closed, the head commit's checks green, and the PR still a draft — a
 * PR that is already ready for review has passed QA, and is the maintainer's.
 * Those three are why QA needs no label to trigger it, and why a pass can
 * safely be the thing that opens Gate B.
 *
 * Two ways a candidate stops instead of running:
 *
 * - **nothing was promised in writing.** A spec with no acceptance criteria
 *   gives QA no checklist, and a checklist an agent invented for itself would
 *   pass by construction. That is a question for the maintainer.
 * - **it has used up its rounds.** Each failing run files a ticket, so an
 *   unbounded QA loop is an unbounded stream of tickets.
 *
 * @param {readonly QaCandidate[]} qaCandidates
 * @param {AgentCapacity} capacity
 * @param {DispatcherConfig} config
 * @returns {Decision[]}
 */
function qaDecisions(qaCandidates, { take, isRunning, claim }, config) {
  const qa = config.qa
  if (!qa) return []
  const station = qa.station
  const { triggerLabel, minAgents = 1, maxAgents = 1 } = config.stations[station]
  const { inProgress, blocked } = config.labels

  const finished = qaCandidates.filter(
    (candidate) =>
      specNumber(candidate.branch, config) !== null &&
      isTrusted(candidate.author, config) &&
      !candidate.labels.includes(blocked) &&
      candidate.draft &&
      candidate.openTickets === 0 &&
      candidate.checksGreen,
  )

  /** @type {Decision[]} */
  const decisions = []
  for (const candidate of finished) {
    /** @type {Subject} */
    const subject = { kind: "pr", number: candidate.pr }

    if (candidate.criteria.length === 0) {
      decisions.push({ station, subject, actions: nothingPromised({ subject, station, candidate, config }) })
      continue
    }
    if (candidate.rounds >= qa.maxRounds) {
      decisions.push({ station, subject, actions: qaOutOfRounds({ subject, station, candidate, config }) })
      continue
    }
    if (isRunning(subject)) continue

    const agents = take(minAgents, maxAgents)
    if (agents === null) break

    claim(subject)
    /** @type {Action[]} */
    const actions = []
    if (!candidate.labels.includes(inProgress)) actions.push({ type: "add-label", subject, label: inProgress })
    if (!candidate.labels.includes(triggerLabel)) actions.push({ type: "add-label", subject, label: triggerLabel })
    actions.push({
      type: "run-station",
      station,
      subject,
      qa: {
        spec: candidate.spec,
        branch: candidate.branch,
        criteria: candidate.criteria,
        round: candidate.rounds + 1,
        roundsAllowed: qa.maxRounds,
        agents,
      },
    })
    decisions.push({ station, subject, actions })
  }
  return decisions
}

/**
 * A finished spec that never wrote down what it promised. QA's whole value is
 * testing the promise rather than the implementation, so there is nothing
 * here to do without one.
 *
 * @param {{ subject: Subject, station: string, candidate: QaCandidate, config: DispatcherConfig }} unpromised
 * @returns {Action[]}
 */
function nothingPromised({ subject, station, candidate, config }) {
  return askMaintainer(
    { subject, station, config },
    {
      context:
        `🏭 Every ticket in #${candidate.spec} is closed and this branch is green, but neither the spec nor its ` +
        "tickets have an **Acceptance criteria** section, so QA has no checklist to test.",
      questions: [
        {
          question: `What should QA check on #${candidate.spec}?`,
          recommendation:
            `Add an "## Acceptance criteria" section with a \`- [ ]\` line per promise to #${candidate.spec} or its ` +
            "tickets, then unblock. QA deliberately won't write its own checklist: one derived from what was built " +
            "would pass by construction.",
        },
      ],
    },
  )
}

/**
 * A spec that has had every QA run it gets. Each failing run has already
 * filed a ticket, so the maintainer has the evidence; what they don't have is
 * a third round of it.
 *
 * @param {{ subject: Subject, station: string, candidate: QaCandidate, config: DispatcherConfig }} stuck
 * @returns {Action[]}
 */
function qaOutOfRounds({ subject, station, candidate, config }) {
  const qa = /** @type {QaConfig} */ (config.qa)
  return askMaintainer(
    { subject, station, config },
    {
      context:
        `🏭 QA has had the ${plural(qa.maxRounds, "run")} this spec gets and the branch still isn't passing, so the ` +
        "factory stopped rather than filing another round of tickets.",
      questions: [
        {
          question: `Is #${candidate.spec} worth another QA round?`,
          recommendation:
            "Read the QA reports above: they say which criterion failed each time. A criterion that has failed twice " +
            "is usually either harder than the ticket allowed for or wrong about what the app should do, and both are " +
            `yours to call. Removing \`${config.labels.blocked}\` gives QA a fresh set of runs.`,
        },
      ],
    },
  )
}

/**
 * Branch names derive from the issue number alone, so a build restarted
 * after a crash or an escalation picks up the same branches and their work.
 *
 * @param {BuildRequest} request
 * @param {number} agents
 * @param {DispatcherConfig} config
 * @returns {BuildPlan}
 */
function buildPlan({ issue, subIssueCount }, agents, config) {
  const isSpec = subIssueCount > 0
  const branch = `${config.branchPrefix ?? ""}${isSpec ? "spec" : "issue"}-${issue}`
  return { skill: isSpec ? "implement-spec" : "implement", branch, ticketBranchPrefix: `${branch}-ticket-`, agents }
}

/**
 * A dry-run station acts only on the tracking issue: its comments move there
 * (headed with the PR/issue they were about) and its label changes, CI
 * re-runs and notifications are dropped. The station still runs, so its
 * output can be judged.
 *
 * A **polled** station in dry run decides nothing from a poll: not a run, and
 * not an escalation either. Everything a poll decides is sequenced by labels
 * dry run won't let it set — without `agent:in-progress` every poll would
 * start the work again, and without `agent:blocked` every poll would re-post
 * the same question. A run that did happen still reports here, which is the
 * half of dry run that works for a polled station. So dry run holds a polled
 * station back rather than letting it be reviewed; reviewing one means
 * letting it run for real once and reading what it did.
 *
 * @param {Action[]} actions
 * @param {string} station
 * @param {Subject} subject
 * @param {DispatcherConfig} config
 * @returns {Action[]}
 */
function redirectForDryRun(actions, station, subject, config) {
  /** @type {Subject} */
  const trackingIssue = { kind: "issue", number: config.trackingIssue }
  return actions.flatMap(/** @returns {Action[]} */ (action) => {
    if (action.type === "add-label" || action.type === "remove-label" || action.type === "notify") return []
    // Every write other than a comment is dropped: re-running CI, merging a
    // base in, replying on a thread, opening Gate B, filing a ticket. In dry
    // run the station's report (on the tracking issue) says it would have,
    // and nothing happens on the PR.
    const writes = ["rerun-ci", "update-branch", "reply-to-thread", "ready-for-review", "create-ticket"]
    if (writes.includes(action.type)) return []
    if (action.type === "comment") {
      const header = `**Dry run** · ${station} station · ${subject.kind === "pr" ? "PR" : "issue"} #${subject.number}`
      return [{ type: "comment", subject: trackingIssue, body: `${header}\n\n${action.body}` }]
    }
    return [action]
  })
}
