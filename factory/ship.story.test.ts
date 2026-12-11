import { describe, expect, it } from "vitest"

import { dispatch, expectedBase } from "./dispatcher.mjs"

// Stories for the Ship station (#486): what the factory does to keep its own
// open PRs shippable without the maintainer relaying anything.
//
// Three things, all decided from one look at a factory PR:
//
//   1. the base branch is the one that PR should be targeting — the #468
//      wrong-base merge is the reason this check exists at all;
//   2. the branch is up to date with what it will merge into, so drift and
//      conflicts surface while they are still small;
//   3. review comments left on it — a bot's or the maintainer's — have been
//      answered, either by a fix commit or by a reply saying why not.
//
// The station never resolves a thread: whoever asked decides when they have
// their answer.

const TRACKING_ISSUE = 900
const MAINTAINER = { login: "JeremyCarlsten", association: "OWNER" }
const OUTSIDER = { login: "dependabot[bot]", association: "NONE" }

const PR = { kind: "pr", number: 540 } as const
const TICKET_BRANCH = "factory/spec-478-ticket-486"
const SPEC_BRANCH = "factory/spec-478"

const CONFIG = {
  trackingIssue: TRACKING_ISSUE,
  botActors: ["github-actions[bot]"],
  labels: { inProgress: "agent:in-progress", blocked: "agent:blocked" },
  maxRunningAgents: 3,
  branchPrefix: "factory/",
  baseBranch: "master",
  reviewLoop: { reviewStation: "review", fixStation: "fix", maxRounds: { ticket: 2, integration: 1 } },
  ciFix: { station: "ci-fix", maxRounds: 2, maxReruns: 1 },
  // Two rounds of answering comments on one PR; after that a bot and the
  // factory arguing is the maintainer's to settle.
  ship: { station: "ship", maxRounds: 2 },
  stations: {
    review: { triggerLabel: "agent:review", dryRun: false },
    build: { triggerLabel: "agent:build", dryRun: false, polled: true, minAgents: 2, maxAgents: 2 },
    fix: { triggerLabel: "agent:fix", dryRun: false, polled: true, minAgents: 1, maxAgents: 1 },
    "ci-fix": { triggerLabel: "agent:ci-fix", dryRun: false, polled: true, minAgents: 1, maxAgents: 1 },
    ship: { triggerLabel: "agent:ship", dryRun: false, polled: true, minAgents: 1, maxAgents: 1 },
  },
}

const IN_DRY_RUN = {
  ...CONFIG,
  stations: { ...CONFIG.stations, ship: { ...CONFIG.stations.ship, dryRun: true } },
}

type ReviewThread = {
  id: string
  author: string
  path: string | null
  line: number | null
  comment: string
  pushback: string | null
}

const THREAD: ReviewThread = {
  id: "PRRT_kwDOabc123",
  author: "copilot-pull-request-reviewer[bot]",
  path: "src/lib/estimate/filament.ts",
  line: 42,
  comment: "This divides by `spoolCount` without checking it is non-zero.",
  pushback: null,
}

type FactoryPr = {
  pr: number
  branch: string
  base: string
  author: { login: string; association: string }
  labels: string[]
  behind: boolean
  conflicts: string[]
  threads: ReviewThread[]
  rounds: number
}

function factoryPr(overrides: Partial<FactoryPr> = {}): FactoryPr {
  return {
    pr: PR.number,
    branch: SPEC_BRANCH,
    base: "master",
    author: MAINTAINER,
    labels: [],
    behind: false,
    conflicts: [],
    threads: [],
    rounds: 0,
    ...overrides,
  }
}

type Running = { station: string; subject?: { kind: "pr" | "issue"; number: number }; agents: number }

function poll({ factoryPrs = [] as FactoryPr[], running = [] as Running[] } = {}) {
  return { factoryEnabled: true, trigger: { type: "poll", factoryPrs, running } } as const
}

function shipFinished({
  outcome = "succeeded" as "succeeded" | "failed" | "escalated",
  report = "**Feedback:** 1 answered (1 fixed)\n\n--- reply PRRT_kwDOabc123 ---\nFixed in 1a2b3c4.\n--- end reply ---",
  threadIds = [THREAD.id],
  questions = [] as { question: string; recommendation: string }[],
} = {}) {
  return {
    factoryEnabled: true,
    trigger: {
      type: "station-finished",
      station: "ship",
      subject: PR,
      outcome,
      report,
      questions,
      feedback: { threadIds },
      runUrl: "local log `factory/.state/logs/ship-pr-540.log`",
    },
  } as const
}

type ActionLike = {
  type: string
  body?: string
  label?: string
  threadId?: string
  station?: string
  feedback?: { threads: readonly ReviewThread[]; round: number; roundsAllowed: number }
}

const runsIn = (actions: ActionLike[]) => actions.filter((action) => action.type === "run-station")
const commentsIn = (actions: ActionLike[]) => actions.filter((action) => action.type === "comment")
const repliesIn = (actions: ActionLike[]) => actions.filter((action) => action.type === "reply-to-thread")
const updatesIn = (actions: ActionLike[]) => actions.filter((action) => action.type === "update-branch")
const addedLabels = (actions: ActionLike[]) =>
  actions.filter((action) => action.type === "add-label").map((action) => action.label)
const removedLabels = (actions: ActionLike[]) =>
  actions.filter((action) => action.type === "remove-label").map((action) => action.label)

describe("🎯 Where a factory PR should be pointed", () => {
  it("Points a spec's integration branch at master, which is the only thing the maintainer merges", () => {
    expect(expectedBase(SPEC_BRANCH, CONFIG)).toBe("master")
  })

  it("Points a ticket branch at its spec's integration branch, so tickets land there first", () => {
    expect(expectedBase(TICKET_BRANCH, CONFIG)).toBe(SPEC_BRANCH)
  })

  it("Points a standalone issue's branch at master: it has no integration branch of its own", () => {
    expect(expectedBase("factory/issue-467", CONFIG)).toBe("master")
  })

  it("Points a standalone issue's ticket branch at that issue's branch, the same as a spec's", () => {
    expect(expectedBase("factory/issue-467-ticket-3", CONFIG)).toBe("factory/issue-467")
  })

  it("Has no opinion about a branch the factory didn't build", () => {
    expect(expectedBase("feature/486-ship-pr-feedback", CONFIG)).toBeNull()
  })
})

describe("🧭 When a factory PR is pointed at the wrong base", () => {
  const actions = dispatch(poll({ factoryPrs: [factoryPr({ branch: TICKET_BRANCH, base: "master" })] }), CONFIG)

  it("Blocks the PR, so a #468-style merge into the wrong base can't happen", () => {
    expect(addedLabels(actions)).toContain("agent:blocked")
  })

  it("Says which base it is on and which it should be on", () => {
    expect(commentsIn(actions)[0].body).toContain("`master`")
    expect(commentsIn(actions)[0].body).toContain(`\`${SPEC_BRANCH}\``)
  })

  it("Notifies the maintainer, because retargeting a PR is theirs to do", () => {
    expect(actions.filter((action) => action.type === "notify")).toHaveLength(1)
  })

  it("Does nothing else to the PR: nothing is worth pushing until it points somewhere real", () => {
    const wrongBase = factoryPr({ branch: TICKET_BRANCH, base: "master", behind: true, threads: [THREAD] })
    const everything = dispatch(poll({ factoryPrs: [wrongBase] }), CONFIG)
    expect(updatesIn(everything)).toEqual([])
    expect(runsIn(everything)).toEqual([])
  })
})

describe("⬆️ When master has moved on under a factory PR", () => {
  const actions = dispatch(poll({ factoryPrs: [factoryPr({ behind: true })] }), CONFIG)

  it("Merges the base back in, so drift surfaces now rather than at Gate B", () => {
    expect(updatesIn(actions)).toEqual([{ type: "update-branch", subject: PR, base: "master" }])
  })

  it("Starts no agent and blocks nothing: this is a merge, not a decision", () => {
    expect(runsIn(actions)).toEqual([])
    expect(addedLabels(actions)).toEqual([])
  })

  it("Leaves the comments until the next poll, so the fix is written on the updated branch", () => {
    const behindWithComments = factoryPr({ behind: true, threads: [THREAD] })
    expect(runsIn(dispatch(poll({ factoryPrs: [behindWithComments] }), CONFIG))).toEqual([])
  })
})

describe("💥 When the base can't be merged in", () => {
  const conflicts = ["src/lib/estimate/filament.ts", "src/components/planner/planner-shell.tsx"]
  const actions = dispatch(poll({ factoryPrs: [factoryPr({ behind: true, conflicts })] }), CONFIG)

  it("Attempts no merge it knows will fail", () => {
    expect(updatesIn(actions)).toEqual([])
  })

  it("Blocks the PR and lists the conflicting files, so the maintainer resolves only what needs them", () => {
    expect(addedLabels(actions)).toContain("agent:blocked")
    expect(commentsIn(actions)[0].body).toContain("src/lib/estimate/filament.ts")
    expect(commentsIn(actions)[0].body).toContain("src/components/planner/planner-shell.tsx")
  })

  it("Asks a numbered question with a recommended answer, saying how to resume", () => {
    expect(commentsIn(actions)[0].body).toContain("1. **")
    expect(commentsIn(actions)[0].body).toContain("Recommended:")
    expect(commentsIn(actions)[0].body).toContain("remove `agent:blocked`")
  })
})

describe("💬 When a review comment on a factory PR is waiting for an answer", () => {
  const actions = dispatch(poll({ factoryPrs: [factoryPr({ threads: [THREAD] })] }), CONFIG)

  it("Runs the Ship station on the PR's branch, handed the threads to answer", () => {
    expect(runsIn(actions)).toEqual([
      {
        type: "run-station",
        station: "ship",
        subject: PR,
        feedback: { branch: SPEC_BRANCH, threads: [THREAD], round: 1, roundsAllowed: 2, agents: 1 },
      },
    ])
  })

  it("Shows on the PR what the factory is doing to it", () => {
    expect(addedLabels(actions)).toEqual(expect.arrayContaining(["agent:in-progress", "agent:ship"]))
  })

  it("Says nothing on the PR yet: the station's own replies are the answer worth reading", () => {
    expect(commentsIn(actions)).toEqual([])
  })

  it("Tells a second round which one it is, so it knows how much rope is left", () => {
    const [run] = runsIn(dispatch(poll({ factoryPrs: [factoryPr({ threads: [THREAD], rounds: 1 })] }), CONFIG))
    expect(run.feedback).toMatchObject({ round: 2, roundsAllowed: 2 })
  })

  it("Hands over the reviewer's pushback, which is the only reason a thread comes round twice", () => {
    const arguedWith = { ...THREAD, pushback: "The guard is in the wrong branch of the condition." }
    const [run] = runsIn(dispatch(poll({ factoryPrs: [factoryPr({ threads: [arguedWith], rounds: 1 })] }), CONFIG))
    expect(run.feedback?.threads).toEqual([arguedWith])
  })
})

describe("📮 When the Ship station has answered the comments", () => {
  const actions = dispatch(shipFinished(), CONFIG)

  it("Posts each answer on the thread that asked, where the asker will see it", () => {
    expect(repliesIn(actions)).toEqual([
      {
        type: "reply-to-thread",
        subject: PR,
        threadId: THREAD.id,
        body: expect.stringContaining("Fixed in 1a2b3c4."),
      },
    ])
  })

  it("Signs each reply as the station's, which is how the next poll knows the thread was answered", () => {
    expect(repliesIn(actions)[0].body).toContain("🏭 Factory ship station")
  })

  it("Resolves nothing: whoever asked decides when they have their answer", () => {
    expect(actions.some((action) => /resolve/i.test(action.type))).toBe(false)
  })

  it("Reports what it did on the PR as well, for the maintainer reading it later", () => {
    expect(commentsIn(actions)).toHaveLength(1)
    expect(commentsIn(actions)[0].body).toContain("**Feedback:** 1 answered")
  })

  it("Hands back both of its labels, so the next unanswered comment is a fresh round", () => {
    expect(removedLabels(actions)).toEqual(expect.arrayContaining(["agent:in-progress", "agent:ship"]))
  })

  it("Blocks nothing: an answered comment needs nobody", () => {
    expect(addedLabels(actions)).toEqual([])
  })

  it("Posts nothing on a thread it was never handed, so a made-up thread id goes nowhere", () => {
    const invented = shipFinished({
      report: "--- reply PRRT_madeUp ---\nFixed.\n--- end reply ---",
      threadIds: [THREAD.id],
    })
    expect(repliesIn(dispatch(invented, CONFIG))).toEqual([])
  })

  it("Posts the report alone when it answered nothing, rather than guessing on its behalf", () => {
    const silent = shipFinished({ report: "I pushed a fix for the first comment." })
    expect(repliesIn(dispatch(silent, CONFIG))).toEqual([])
    expect(commentsIn(dispatch(silent, CONFIG))).toHaveLength(1)
  })
})

describe("🛑 When comments are still waiting after every round the PR gets", () => {
  const actions = dispatch(poll({ factoryPrs: [factoryPr({ threads: [THREAD], rounds: 2 })] }), CONFIG)

  it("Starts no third round", () => {
    expect(runsIn(actions)).toEqual([])
  })

  it("Blocks the PR, so a bot and the factory can't argue forever", () => {
    expect(addedLabels(actions)).toContain("agent:blocked")
  })

  it("Asks what to do about the comments, with a recommendation", () => {
    expect(commentsIn(actions)).toHaveLength(1)
    expect(commentsIn(actions)[0].body).toContain("Recommended:")
  })

  it("Notifies the maintainer", () => {
    expect(actions.filter((action) => action.type === "notify")).toHaveLength(1)
  })
})

describe("🙅 When the PR isn't the factory's to ship", () => {
  it("Ignores a branch the factory didn't build, base and all", () => {
    const theirs = factoryPr({ branch: "feature/486-ship", base: "develop", behind: true, threads: [THREAD] })
    expect(dispatch(poll({ factoryPrs: [theirs] }), CONFIG)).toEqual([])
  })

  it("Won't run on a PR opened by someone without access to the repo", () => {
    const actions = dispatch(poll({ factoryPrs: [factoryPr({ author: OUTSIDER, threads: [THREAD] })] }), CONFIG)
    expect(actions).toEqual([])
  })

  it("Leaves a PR marked agent:blocked alone until the maintainer removes the label", () => {
    const blocked = factoryPr({ labels: ["agent:blocked"], behind: true, threads: [THREAD] })
    expect(dispatch(poll({ factoryPrs: [blocked] }), CONFIG)).toEqual([])
  })

  it("Leaves a PR alone while a station is already running on it", () => {
    const running = [{ station: "ci-fix", subject: { kind: "pr", number: PR.number } as const, agents: 1 }]
    const actions = dispatch(poll({ factoryPrs: [factoryPr({ threads: [THREAD] })], running }), CONFIG)
    expect(runsIn(actions)).toEqual([])
  })

  it("Waits a poll before merging the base into a PR another station is committing on", () => {
    const running = [{ station: "ci-fix", subject: { kind: "pr", number: PR.number } as const, agents: 1 }]
    const actions = dispatch(poll({ factoryPrs: [factoryPr({ behind: true })], running }), CONFIG)
    expect(updatesIn(actions)).toEqual([])
  })

  it("Waits a poll before blocking for a conflict too, so a branch still being pushed to isn't gated", () => {
    const running = [{ station: "fix", subject: { kind: "pr", number: PR.number } as const, agents: 1 }]
    const conflicted = factoryPr({ behind: true, conflicts: ["src/lib/estimate/filament.ts"] })
    const actions = dispatch(poll({ factoryPrs: [conflicted], running }), CONFIG)
    expect(actions).toEqual([])
  })

  it("Queues the round when the factory is already at its agent cap", () => {
    const running = [{ station: "build", subject: { kind: "issue", number: 478 } as const, agents: 3 }]
    const actions = dispatch(poll({ factoryPrs: [factoryPr({ threads: [THREAD] })], running }), CONFIG)
    expect(runsIn(actions)).toEqual([])
  })
})

describe("🧪 With the Ship station in dry run", () => {
  it("Starts nothing, like every polled station in dry run", () => {
    const actions = dispatch(poll({ factoryPrs: [factoryPr({ threads: [THREAD] })] }), IN_DRY_RUN)
    expect(actions).toEqual([])
  })

  it("Merges nothing and retargets nothing, so a dry run changes no branch", () => {
    const actions = dispatch(poll({ factoryPrs: [factoryPr({ behind: true })] }), IN_DRY_RUN)
    expect(actions).toEqual([])
  })

  it("Posts its report and its replies to the tracking issue instead of the PR's threads", () => {
    const actions = dispatch(shipFinished(), IN_DRY_RUN)
    expect(repliesIn(actions)).toEqual([])
    expect(actions).toEqual([
      {
        type: "comment",
        subject: { kind: "issue", number: TRACKING_ISSUE },
        body: expect.stringContaining("**Feedback:** 1 answered"),
      },
    ])
  })
})

describe("🔒 Whatever the Ship station decides", () => {
  it("Never decides to merge a PR, because only the maintainer merges", () => {
    const everything = [
      dispatch(poll({ factoryPrs: [factoryPr({ threads: [THREAD] })] }), CONFIG),
      dispatch(poll({ factoryPrs: [factoryPr({ behind: true })] }), CONFIG),
      dispatch(poll({ factoryPrs: [factoryPr({ branch: TICKET_BRANCH, base: "master" })] }), CONFIG),
      dispatch(shipFinished(), CONFIG),
      dispatch(shipFinished({ outcome: "failed", report: "`claude` exited with code 1." }), CONFIG),
    ].flat()
    expect(everything.some((action) => /merge-pr/.test(action.type))).toBe(false)
  })

  it("Blocks the PR when the station itself failed, rather than leaving the comments silent", () => {
    const actions = dispatch(shipFinished({ outcome: "failed", report: "`claude` exited with code 1." }), CONFIG)
    expect(addedLabels(actions)).toContain("agent:blocked")
    expect(repliesIn(actions)).toEqual([])
  })

  it("Asks the maintainer's question when the station stopped to ask one", () => {
    const actions = dispatch(
      shipFinished({
        outcome: "escalated",
        report: "The bot wants the estimator rewritten.",
        questions: [{ question: "Is that in scope here?", recommendation: "No: file it as its own ticket." }],
      }),
      CONFIG,
    )
    expect(commentsIn(actions)[0].body).toContain("Is that in scope here?")
    expect(addedLabels(actions)).toContain("agent:blocked")
  })

  it("Starts nothing at all with the kill switch off", () => {
    const off = { ...poll({ factoryPrs: [factoryPr({ threads: [THREAD] })] }), factoryEnabled: false }
    expect(dispatch(off, CONFIG)).toEqual([])
  })
})
