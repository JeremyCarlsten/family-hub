import { describe, expect, it } from "vitest"

import { dispatch } from "./dispatcher.mjs"

// Stories for the CI-fix station (#485): when CI goes red on a branch the
// factory built, an agent reads the failing job's logs and either fixes the
// branch or says the failure wasn't the branch's fault — in which case the
// factory re-runs the jobs once rather than inventing a change. Repeated
// failure stops and asks the maintainer.
//
// Nothing here is triggered by a label the maintainer adds: the poll sees a
// red run on a factory branch, which is the trigger. The `agent:ci-fix`
// label is how that shows on the PR while it happens.
//
// A "round" is one ci-fix run that has reported; a "rerun" is one of those
// rounds that asked GitHub to run the jobs again. Readers count both from the
// station's own comments since the maintainer last removed `agent:blocked`;
// the caps, and what to do at them, are decided here.

const TRACKING_ISSUE = 900
const MAINTAINER = { login: "JeremyCarlsten", association: "OWNER" }
const OUTSIDER = { login: "dependabot[bot]", association: "NONE" }

const PR = { kind: "pr", number: 530 } as const
const FACTORY_BRANCH = "factory/spec-478-ticket-485"
const FAILED_RUNS = [4242, 4243]

const CONFIG = {
  trackingIssue: TRACKING_ISSUE,
  botActors: ["github-actions[bot]"],
  labels: { inProgress: "agent:in-progress", blocked: "agent:blocked" },
  maxRunningAgents: 3,
  branchPrefix: "factory/",
  reviewLoop: {
    reviewStation: "review",
    fixStation: "fix",
    maxRounds: { ticket: 2, integration: 1 },
  },
  // Two attempts at a red branch, of which at most one may be "this isn't
  // us, run it again".
  ciFix: { station: "ci-fix", maxRounds: 2, maxReruns: 1 },
  stations: {
    review: { triggerLabel: "agent:review", dryRun: false },
    build: { triggerLabel: "agent:build", dryRun: false, polled: true, minAgents: 2, maxAgents: 2 },
    fix: { triggerLabel: "agent:fix", dryRun: false, polled: true, minAgents: 1, maxAgents: 1 },
    "ci-fix": { triggerLabel: "agent:ci-fix", dryRun: false, polled: true, minAgents: 1, maxAgents: 1 },
  },
}

const IN_DRY_RUN = {
  ...CONFIG,
  stations: { ...CONFIG.stations, "ci-fix": { ...CONFIG.stations["ci-fix"], dryRun: true } },
}

type CiFailure = {
  pr: number
  branch: string
  author: { login: string; association: string }
  labels: string[]
  runIds: number[]
  workflows: string[]
  rounds: number
  reruns: number
}

function ciFailure(overrides: Partial<CiFailure> = {}): CiFailure {
  return {
    pr: PR.number,
    branch: FACTORY_BRANCH,
    author: MAINTAINER,
    labels: [],
    runIds: FAILED_RUNS,
    workflows: ["CI", "Backend tests"],
    rounds: 0,
    reruns: 0,
    ...overrides,
  }
}

type FixRequest = {
  pr: number
  branch: string
  author: { login: string; association: string }
  labels: string[]
  rounds: number
}

type Running = { station: string; subject?: { kind: "pr" | "issue"; number: number }; agents: number }

function poll({
  ciFailures = [] as CiFailure[],
  fixRequests = [] as FixRequest[],
  running = [] as Running[],
} = {}) {
  return { factoryEnabled: true, trigger: { type: "poll", ciFailures, fixRequests, running } } as const
}

type CiFixFinished = {
  verdict?: "fixed" | "infra" | null
  rerunsLeft?: number
  outcome?: "succeeded" | "failed" | "escalated"
  report?: string
  questions?: { question: string; recommendation: string }[]
}

function ciFixFinished({
  verdict = "fixed",
  rerunsLeft = 1,
  outcome = "succeeded",
  report = verdict === "infra"
    ? "**CI verdict:** infra\n\nThe deploy job couldn't reach the registry; nothing on the branch is wrong."
    : "**CI verdict:** fixed\n\nThe typecheck failed on a missing prop; added it.",
  questions = [],
}: CiFixFinished) {
  return {
    factoryEnabled: true,
    trigger: {
      type: "station-finished",
      station: "ci-fix",
      subject: PR,
      outcome,
      report,
      questions,
      ci: { verdict, runIds: FAILED_RUNS, rerunsLeft },
      runUrl: "local log `factory/.state/logs/ci-fix-pr-530.log`",
    },
  } as const
}

type ActionLike = {
  type: string
  body?: string
  label?: string
  runIds?: readonly number[]
  station?: string
  ci?: { round: number; roundsAllowed: number; rerunsLeft: number }
}

const runsIn = (actions: ActionLike[]) => actions.filter((action) => action.type === "run-station")
const commentsIn = (actions: ActionLike[]) => actions.filter((action) => action.type === "comment")
const rerunsIn = (actions: ActionLike[]) => actions.filter((action) => action.type === "rerun-ci")
const addedLabels = (actions: ActionLike[]) =>
  actions.filter((action) => action.type === "add-label").map((action) => action.label)
const removedLabels = (actions: ActionLike[]) =>
  actions.filter((action) => action.type === "remove-label").map((action) => action.label)

describe("🟥 When CI goes red on a branch the factory built", () => {
  const actions = dispatch(poll({ ciFailures: [ciFailure()] }), CONFIG)

  it("Runs the CI-fix station on the PR's branch, naming the run that failed", () => {
    expect(runsIn(actions)).toEqual([
      {
        type: "run-station",
        station: "ci-fix",
        subject: PR,
        ci: {
          branch: FACTORY_BRANCH,
          runIds: FAILED_RUNS,
          workflows: ["CI", "Backend tests"],
          round: 1,
          roundsAllowed: 2,
          rerunsLeft: 1,
          agents: 1,
        },
      },
    ])
  })

  it("Shows on the PR what the factory is doing to it", () => {
    expect(addedLabels(actions)).toEqual(expect.arrayContaining(["agent:in-progress", "agent:ci-fix"]))
  })

  it("Says nothing on the PR yet: the station's report is the comment worth reading", () => {
    expect(commentsIn(actions)).toEqual([])
  })

  it("Tells a second attempt which round it is, so it knows how much rope is left", () => {
    const [run] = runsIn(dispatch(poll({ ciFailures: [ciFailure({ rounds: 1, reruns: 1 })] }), CONFIG))
    expect(run.ci).toMatchObject({ round: 2, roundsAllowed: 2, rerunsLeft: 0 })
  })
})

describe("🙅 When the red branch isn't the factory's to fix", () => {
  it("Ignores a branch the factory didn't build, so hand-written branches stay the maintainer's", () => {
    const actions = dispatch(poll({ ciFailures: [ciFailure({ branch: "feature/485-ci-fix-station" })] }), CONFIG)
    expect(actions).toEqual([])
  })

  it("Won't run on a PR opened by someone without access to the repo", () => {
    const actions = dispatch(poll({ ciFailures: [ciFailure({ author: OUTSIDER })] }), CONFIG)
    expect(actions).toEqual([])
  })

  it("Leaves a PR marked agent:blocked alone until the maintainer removes the label", () => {
    const actions = dispatch(poll({ ciFailures: [ciFailure({ labels: ["agent:blocked"] })] }), CONFIG)
    expect(actions).toEqual([])
  })

  it("Leaves a PR alone while a station is already running on it", () => {
    const running = [{ station: "fix", subject: { kind: "pr", number: PR.number } as const, agents: 1 }]
    const actions = dispatch(poll({ ciFailures: [ciFailure()], running }), CONFIG)
    expect(runsIn(actions)).toEqual([])
  })

  it("Doesn't CI-fix a PR the same poll just started a review fix on, so one PR has one agent", () => {
    const fixRequests = [
      { pr: PR.number, branch: FACTORY_BRANCH, author: MAINTAINER, labels: ["agent:fix"], rounds: 0 },
    ]
    const actions = dispatch(poll({ ciFailures: [ciFailure()], fixRequests }), CONFIG)
    expect(runsIn(actions).map((action) => action.station)).toEqual(["fix"])
  })

  it("Queues the CI fix when the factory is already at its agent cap", () => {
    const running = [{ station: "build", subject: { kind: "issue", number: 478 } as const, agents: 3 }]
    const actions = dispatch(poll({ ciFailures: [ciFailure()], running }), CONFIG)
    expect(runsIn(actions)).toEqual([])
  })
})

describe("🧰 When the CI-fix station has fixed the branch", () => {
  const actions = dispatch(ciFixFinished({ verdict: "fixed" }), CONFIG)

  it("Asks GitHub for no re-run: pushing the fix runs CI again by itself", () => {
    expect(rerunsIn(actions)).toEqual([])
  })

  it("Reports what it fixed, on the PR", () => {
    expect(commentsIn(actions)).toHaveLength(1)
    expect(commentsIn(actions)[0].body).toContain("The typecheck failed on a missing prop")
  })

  it("Hands back both of its labels, so the next red run is a fresh round", () => {
    expect(removedLabels(actions)).toEqual(expect.arrayContaining(["agent:in-progress", "agent:ci-fix"]))
  })

  it("Blocks nothing: a fixed branch needs nobody", () => {
    expect(addedLabels(actions)).toEqual([])
  })
})

describe("🧊 When the failure wasn't the branch's fault", () => {
  const actions = dispatch(ciFixFinished({ verdict: "infra", rerunsLeft: 1 }), CONFIG)

  it("Re-runs every failed run's jobs, rather than inventing a change to satisfy them", () => {
    expect(rerunsIn(actions)).toEqual([{ type: "rerun-ci", subject: PR, runIds: FAILED_RUNS }])
  })

  it("Says on the PR why nothing was committed", () => {
    expect(commentsIn(actions)).toHaveLength(1)
    expect(commentsIn(actions)[0].body).toContain("**CI verdict:** infra")
  })

  it("Blocks nothing yet: one re-run is the factory's own call to make", () => {
    expect(addedLabels(actions)).toEqual([])
  })

  describe("🔁 And it has already been re-run once", () => {
    const again = dispatch(ciFixFinished({ verdict: "infra", rerunsLeft: 0 }), CONFIG)

    it("Re-runs nothing a second time, so a genuinely broken check can't loop", () => {
      expect(rerunsIn(again)).toEqual([])
    })

    it("Marks the PR agent:blocked, since the factory is out of answers", () => {
      expect(addedLabels(again)).toContain("agent:blocked")
    })

    it("Asks a numbered question with a recommended answer, saying how to resume", () => {
      const [, escalation] = commentsIn(again)
      expect(escalation.body).toContain("1. **")
      expect(escalation.body).toContain("Recommended:")
      expect(escalation.body).toContain("remove `agent:blocked`")
    })

    it("Fires a desktop notification, so the maintainer notices without watching the PR", () => {
      expect(again.filter((action) => action.type === "notify")).toHaveLength(1)
    })
  })
})

describe("❓ When the station didn't say what it made of the failure", () => {
  const actions = dispatch(ciFixFinished({ verdict: null, report: "I had a look at the logs." }), CONFIG)

  it("Posts the report and stops there, rather than guessing whether to re-run", () => {
    expect(commentsIn(actions)).toHaveLength(1)
    expect(rerunsIn(actions)).toEqual([])
    expect(addedLabels(actions)).toEqual([])
  })
})

describe("🛑 When CI is still red after every round the branch gets", () => {
  const actions = dispatch(poll({ ciFailures: [ciFailure({ rounds: 2, reruns: 1 })] }), CONFIG)

  it("Starts no third round", () => {
    expect(runsIn(actions)).toEqual([])
  })

  it("Marks the PR agent:blocked, so it stops until the maintainer answers", () => {
    expect(addedLabels(actions)).toContain("agent:blocked")
  })

  it("Asks what to do about the red check, with a recommendation", () => {
    expect(commentsIn(actions)).toHaveLength(1)
    expect(commentsIn(actions)[0].body).toContain("Recommended:")
  })

  it("Notifies the maintainer", () => {
    expect(actions.filter((action) => action.type === "notify")).toHaveLength(1)
  })
})

describe("🔧 When the CI-fix station itself goes wrong", () => {
  it("Blocks the PR when the agent failed, rather than leaving it red and silent", () => {
    const actions = dispatch(ciFixFinished({ outcome: "failed", report: "`claude` exited with code 1." }), CONFIG)
    expect(addedLabels(actions)).toContain("agent:blocked")
    expect(rerunsIn(actions)).toEqual([])
  })

  it("Asks the maintainer's question when the agent stopped to ask one", () => {
    const actions = dispatch(
      ciFixFinished({
        outcome: "escalated",
        report: "The test asserts the old copy.",
        questions: [{ question: "Did the promise change?", recommendation: "Say which text is right." }],
      }),
      CONFIG,
    )
    expect(commentsIn(actions)[0].body).toContain("Did the promise change?")
    expect(addedLabels(actions)).toContain("agent:blocked")
  })
})

describe("🧪 With the CI-fix station in dry run", () => {
  it("Starts nothing, like every polled station in dry run", () => {
    const actions = dispatch(poll({ ciFailures: [ciFailure()] }), IN_DRY_RUN)
    expect(actions).toEqual([])
  })

  it("Posts its report to the tracking issue, changing no labels and re-running nothing", () => {
    const actions = dispatch(ciFixFinished({ verdict: "infra" }), IN_DRY_RUN)
    expect(actions).toEqual([
      {
        type: "comment",
        subject: { kind: "issue", number: TRACKING_ISSUE },
        body: expect.stringContaining("**CI verdict:** infra"),
      },
    ])
  })
})

describe("🔒 Whatever the CI-fix station decides", () => {
  it("Never decides to merge anything, because only the maintainer merges", () => {
    const everything = [
      dispatch(poll({ ciFailures: [ciFailure()] }), CONFIG),
      dispatch(poll({ ciFailures: [ciFailure({ rounds: 2 })] }), CONFIG),
      dispatch(ciFixFinished({ verdict: "fixed" }), CONFIG),
      dispatch(ciFixFinished({ verdict: "infra", rerunsLeft: 0 }), CONFIG),
      dispatch(ciFixFinished({ outcome: "failed" }), CONFIG),
    ].flat()
    expect(everything.some((action) => /merge/i.test(action.type))).toBe(false)
  })

  it("Starts nothing at all with the kill switch off", () => {
    const actions = dispatch({ ...poll({ ciFailures: [ciFailure()] }), factoryEnabled: false }, CONFIG)
    expect(actions).toEqual([])
  })
})
