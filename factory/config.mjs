// @ts-check

/**
 * The factory's config (#478): every repo-specific detail the factory needs,
 * in one place, so porting the factory to another repo is a copy of this file
 * rather than a rewrite. The dispatcher reads it as plain data; adapters and
 * station workflows read the parts they need.
 */

/**
 * @typedef {import("./dispatcher.mjs").DispatcherConfig & {
 *   labelDefinitions: readonly { name: string, color: string, description: string }[],
 *   trackingIssueTitle: string,
 *   models: {
 *     review: string,
 *     buildLead: string,
 *     implementer: string,
 *     fix: string,
 *     ciFix: string,
 *     ship: string,
 *     qa: string,
 *     architecture: string,
 *   },
 *   local: {
 *     pollIntervalMinutes: number,
 *     worktreeRoot: string,
 *     stateDir: string,
 *     actionsStationWorkflows: readonly string[],
 *     buildPermissionMode: string,
 *   },
 * }} FactoryConfig
 */

/** @type {FactoryConfig} */
export const factoryConfig = Object.freeze({
  /** Where dry-run stations post everything they would have posted elsewhere. */
  trackingIssue: 0, // set by `node factory/github/setup.mjs`
  trackingIssueTitle: "Factory tracking: dry-run station output",

  /**
   * Accounts whose label changes never start a station: the identities the
   * factory itself acts as. Events made with Actions' GITHUB_TOKEN don't
   * trigger workflows anyway; this also covers a future app or PAT.
   */
  botActors: Object.freeze(["github-actions[bot]"]),

  labels: Object.freeze({ inProgress: "agent:in-progress", blocked: "agent:blocked" }),

  /** The `agent:*` label family, created by github/setup.mjs. */
  labelDefinitions: Object.freeze([
    { name: "agent:build", color: "0E8A16", description: "Gate A: maintainer approves this spec for the factory to build" },
    { name: "agent:in-progress", color: "FBCA04", description: "A factory agent is working on this" },
    { name: "agent:review", color: "1D76DB", description: "Run the factory review station on this PR" },
    { name: "agent:fix", color: "C5DEF5", description: "The factory is fixing this PR's review findings" },
    { name: "agent:ci-fix", color: "D4C5F9", description: "The factory is fixing this PR's red CI" },
    { name: "agent:ship", color: "006B75", description: "The factory is answering this PR's review comments" },
    { name: "agent:qa", color: "5319E7", description: "The factory is QAing this integration branch" },
    { name: "agent:blocked", color: "B60205", description: "The factory needs the maintainer; remove after replying to resume" },
  ]),

  /**
   * The most agents the factory runs at once, local builds and Actions
   * stations together, so the subscription leaves room for the maintainer's
   * own sessions.
   */
  maxRunningAgents: 3,

  /** Integration branches are `factory/spec-<n>` (or `factory/issue-<n>`); ticket branches add `-ticket-<m>`. */
  branchPrefix: "factory/",

  /**
   * The one branch that ships. Nothing the factory does merges into it — the
   * maintainer does that — but it is where a build starts, what a branch is
   * kept up to date with, and the base every integration PR is checked
   * against (#486).
   */
  baseBranch: "main",

  /**
   * The review→fix loop: findings are fixed and reviewed again, up to two
   * rounds on a ticket PR and one on an integration branch, whose tickets
   * were each reviewed and fixed already. At the cap the factory asks the
   * maintainer instead of starting another round.
   */
  reviewLoop: Object.freeze({
    reviewStation: "review",
    fixStation: "fix",
    maxRounds: Object.freeze({ ticket: 2, integration: 1 }),
  }),

  /**
   * The CI-fix loop: a red CI run on a branch the factory built gets two
   * attempts, of which at most one may be "nothing on the branch is wrong,
   * run it again". After that the maintainer is asked.
   */
  ciFix: Object.freeze({ station: "ci-fix", maxRounds: 2, maxReruns: 1 }),

  /**
   * The Ship station (#486): what keeps the factory's own open PRs
   * shippable without the maintainer relaying anything — the base check,
   * merging `baseBranch` back in when it moves, and answering the review
   * comments left on a PR. Two rounds of answers per PR, after which a bot
   * and an agent disagreeing is the maintainer's to settle.
   */
  ship: Object.freeze({
    station: "ship",
    maxRounds: 2,
    /**
     * The review bots whose comments the factory answers, on top of anyone
     * with access to the repo. A bot reviewer has no repo access, so without
     * this list its comments would be read by nobody — and with a wider rule,
     * any drive-by review comment on a factory PR would become a work order
     * for an unattended agent (`trust.mjs`).
     */
    reviewers: Object.freeze(["cursor[bot]"]),
  }),

  /**
   * The QA station (#490): the end of the line. Two runs per spec, each of
   * which either opens Gate B or files the work that has to happen first.
   * After the second, the maintainer is better placed to judge a criterion
   * that keeps failing than a third round is.
   */
  qa: Object.freeze({ station: "qa", maxRounds: 2 }),

  stations: Object.freeze({
    review: Object.freeze({ triggerLabel: "agent:review", dryRun: true }),
    /**
     * Polled by the local orchestrator (factory/local/). A build needs a lead
     * plus at least one implementer, and takes no more than that, so one of
     * the 3 agents stays free for an Actions station started by a label.
     */
    build: Object.freeze({ triggerLabel: "agent:build", dryRun: false, polled: true, minAgents: 2, maxAgents: 2 }),
    /**
     * Also polled by the local orchestrator: fixing means committing and
     * pushing to a PR branch, and re-triggering the review, which an Actions
     * run can't do (events made with GITHUB_TOKEN start no workflow). The
     * factory adds `agent:fix` itself, so it is `selfTriggered` rather than a
     * maintainer's gate. One agent, which is all a single PR's fixes need.
     *
     * Not dry-run-able: a dry-run polled station starts nothing at all. The
     * loop stays dark until the review station goes live, since a dry-run
     * review changes no labels.
     */
    fix: Object.freeze({
      triggerLabel: "agent:fix",
      dryRun: false,
      polled: true,
      minAgents: 1,
      maxAgents: 1,
    }),
    /**
     * Polled like the fix station, and local for the same reason: a fix for
     * red CI has to be pushed, and only a push made outside Actions runs CI
     * again. Nobody adds `agent:ci-fix` — the red run is the trigger, and the
     * label is how that shows on the PR while it happens.
     *
     * Not dry-run-able either, for the same reason as the fix station: a
     * dry-run polled station starts nothing, so there would be no behaviour
     * to review. What bounds it instead is the branch (only the factory's
     * own) and the caps.
     */
    "ci-fix": Object.freeze({
      triggerLabel: "agent:ci-fix",
      dryRun: false,
      polled: true,
      minAgents: 1,
      maxAgents: 1,
    }),
    /**
     * Polled, and local for the third time for the same reason: answering a
     * review comment usually means committing a fix and pushing it, and a
     * push made with Actions' GITHUB_TOKEN runs no CI. Merging the base in
     * has the same problem.
     *
     * Nobody adds `agent:ship` — an unanswered comment, a moved base or a
     * wrong one is the trigger, and the label is how that shows on the PR
     * while it happens. Not dry-run-able for the same reason as the other
     * two: a dry-run polled station starts nothing, so there would be no
     * behaviour to review. What bounds it instead is the branch (only the
     * factory's own) and the round cap.
     */
    ship: Object.freeze({
      triggerLabel: "agent:ship",
      dryRun: false,
      polled: true,
      minAgents: 1,
      maxAgents: 1,
    }),
    /**
     * Polled, and local because it drives a browser against a dev server on
     * this machine — there is nothing to QA in Actions.
     *
     * Nobody adds `agent:qa` either: a spec whose tickets are all closed, on
     * a green draft PR, is the trigger, and the label is how that shows while
     * a run happens. In dry run it starts nothing, like every polled station,
     * which is also the way to keep QA off while the test account doesn't
     * exist. In family-hub, Guardians sign in only with Google, which an
     * unattended agent can't do, so QA stays dark until that has an answer.
     */
    qa: Object.freeze({
      triggerLabel: "agent:qa",
      dryRun: true,
      polled: true,
      minAgents: 1,
      maxAgents: 1,
    }),
  }),

  models: Object.freeze({
    review: "claude-opus-5-5",
    buildLead: "claude-opus-5-5",
    /** The alias the build lead passes to its Agent tool for implementer subagents (Sonnet 5.5). */
    implementer: "sonnet",
    /** Fixing review findings is bounded, well-specified work: Sonnet 5.5. */
    fix: "claude-sonnet-5-5",
    /** So is reading a failing job's log and fixing what it names. */
    ciFix: "claude-sonnet-5-5",
    /** And answering a reviewer's comment on one place in the diff. */
    ship: "claude-sonnet-5-5",
    /**
     * QA is judgement, not bounded work: deciding whether what the app does
     * in a browser is what a criterion promised, and whether a difference
     * matters. Opus 5.5, like review.
     */
    qa: "claude-opus-5-5",
    /**
     * The daily architecture pass picks which refactor is worth a PR and
     * makes it unattended: judgement about design, so Opus 5.5.
     */
    architecture: "claude-opus-5-5",
  }),

  /** The local orchestrator (factory/local/orchestrator.mjs). Paths are relative to the repo root. */
  local: Object.freeze({
    pollIntervalMinutes: 15,
    /** Build worktrees live beside the clone, outside it. */
    worktreeRoot: "../family-hub-factory-worktrees",
    /** Running-build records and logs (gitignored). */
    stateDir: "factory/.state",
    /** Actions workflows whose in-progress runs count toward maxRunningAgents. */
    actionsStationWorkflows: Object.freeze(["agent-review.yml"]),
    /**
     * Builds run unattended, so the lead can't stop for permission prompts.
     * The merge guardrail hook (.claude/settings.json) still applies.
     */
    buildPermissionMode: "bypassPermissions",
  }),
})
