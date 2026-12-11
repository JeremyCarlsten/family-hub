import { describe, expect, it } from "vitest"

import { dispatch } from "./dispatcher.mjs"

// Stories for the Build station (#488): the local orchestrator polls GitHub,
// and the dispatcher decides which specs approved at Gate A (`agent:build`)
// get built, within the factory-wide cap on running agents.

const TRACKING_ISSUE = 900
const MAINTAINER = { login: "JeremyCarlsten", association: "OWNER" }

const CONFIG = {
  trackingIssue: TRACKING_ISSUE,
  botActors: ["github-actions[bot]"],
  labels: { inProgress: "agent:in-progress", blocked: "agent:blocked" },
  maxRunningAgents: 3,
  branchPrefix: "factory/",
  stations: {
    review: { triggerLabel: "agent:review", dryRun: false },
    build: { triggerLabel: "agent:build", dryRun: false, polled: true, minAgents: 2, maxAgents: 2 },
  },
}

const BUILD_IN_DRY_RUN = {
  ...CONFIG,
  stations: { ...CONFIG.stations, build: { ...CONFIG.stations.build, dryRun: true } },
}

const issue = (number: number) => ({ kind: "issue", number }) as const

type BuildRequest = {
  issue: number
  author: { login: string; association: string }
  labelledBy: string
  labels: string[]
  parent: number | null
  subIssueCount: number
}

type Running = { station: string; subject?: { kind: "pr" | "issue"; number: number }; agents: number }

function spec(number: number, overrides: Partial<BuildRequest> = {}): BuildRequest {
  return {
    issue: number,
    author: MAINTAINER,
    labelledBy: "JeremyCarlsten",
    labels: ["agent:build"],
    parent: null,
    subIssueCount: 4,
    ...overrides,
  }
}

function poll({
  buildRequests = [],
  running = [],
  factoryEnabled = true,
}: { buildRequests?: BuildRequest[]; running?: Running[]; factoryEnabled?: boolean } = {}) {
  return { factoryEnabled, trigger: { type: "poll", buildRequests, running } } as const
}

const runsIn = (actions: { type: string }[]) => actions.filter((action) => action.type === "run-station")
const commentsIn = (actions: { type: string }[]) => actions.filter((action) => action.type === "comment")

describe("🚪 Gate A: when the orchestrator polls and a spec is labelled agent:build", () => {
  describe("🟢 With the factory on and nothing else running", () => {
    const actions = dispatch(poll({ buildRequests: [spec(478)] }), CONFIG)

    it("Builds the spec with /implement-spec on its own integration branch, with a lead and one implementer", () => {
      expect(actions).toContainEqual({
        type: "run-station",
        station: "build",
        subject: issue(478),
        build: {
          skill: "implement-spec",
          branch: "factory/spec-478",
          ticketBranchPrefix: "factory/spec-478-ticket-",
          agents: 2,
        },
      })
    })

    it("Marks the spec agent:in-progress, so the maintainer can see what the factory is building", () => {
      expect(actions).toContainEqual({ type: "add-label", subject: issue(478), label: "agent:in-progress" })
    })

    it("Keeps agent:build on the spec, so the approval survives a crash or an escalation", () => {
      expect(actions).not.toContainEqual(expect.objectContaining({ type: "remove-label", label: "agent:build" }))
    })
  })

  describe("📄 For a standalone issue that isn't part of a spec", () => {
    it("Builds it with /implement on a branch of its own", () => {
      const actions = dispatch(poll({ buildRequests: [spec(512, { subIssueCount: 0 })] }), CONFIG)

      expect(runsIn(actions)).toEqual([
        expect.objectContaining({
          build: expect.objectContaining({ skill: "implement", branch: "factory/issue-512" }),
        }),
      ])
    })
  })

  describe("🚫 When there's nothing it may build", () => {
    it("Builds nothing when no spec carries agent:build", () => {
      expect(dispatch(poll(), CONFIG)).toEqual([])
    })

    it("Builds nothing with the kill switch (FACTORY_ENABLED) off", () => {
      expect(dispatch(poll({ buildRequests: [spec(478)], factoryEnabled: false }), CONFIG)).toEqual([])
    })

    it("Ignores agent:build added by the factory's own bot, so the factory can't approve its own work", () => {
      expect(dispatch(poll({ buildRequests: [spec(478, { labelledBy: "github-actions[bot]" })] }), CONFIG)).toEqual([])
    })

    it("Ignores a spec opened by someone without access to the repo", () => {
      const outsider = { login: "drive-by", association: "NONE" }

      expect(dispatch(poll({ buildRequests: [spec(478, { author: outsider })] }), CONFIG)).toEqual([])
    })

    it("Leaves a spec marked agent:blocked alone until the maintainer removes the label", () => {
      const blocked = spec(478, { labels: ["agent:build", "agent:blocked"] })

      expect(dispatch(poll({ buildRequests: [blocked] }), CONFIG)).toEqual([])
    })

    it("Never starts a build from the label event itself; builds only start from a poll", () => {
      const labelAdded = {
        factoryEnabled: true,
        trigger: {
          type: "label-added",
          label: "agent:build",
          actor: "JeremyCarlsten",
          subject: issue(478),
          subjectAuthor: MAINTAINER,
        },
      } as const

      expect(dispatch(labelAdded, CONFIG)).toEqual([])
    })
  })
})

describe("🚦 The concurrency cap: never more than 3 agents across the factory", () => {
  it("Queues a new spec while another build holds 2 agents, leaving the last one for an Actions station", () => {
    const running = [{ station: "build", subject: issue(470), agents: 2 }]

    expect(dispatch(poll({ buildRequests: [spec(478)], running }), CONFIG)).toEqual([])
  })

  it("Takes at most 2 agents even when all 3 are free, so a review started by a label can't push the factory past 3", () => {
    const [run] = runsIn(dispatch(poll({ buildRequests: [spec(478)] }), CONFIG))

    expect(run).toEqual(expect.objectContaining({ build: expect.objectContaining({ agents: 2 }) }))
  })

  it("Counts Actions stations too: with a review running, a build still fits in the 2 agents left", () => {
    const running = [{ station: "review", agents: 1 }]
    const [run] = runsIn(dispatch(poll({ buildRequests: [spec(478)], running }), CONFIG))

    expect(run).toEqual(expect.objectContaining({ build: expect.objectContaining({ agents: 2 }) }))
  })

  it("Queues a build when only 1 agent is free, since a build needs a lead and at least one implementer", () => {
    const running = [
      { station: "review", agents: 1 },
      { station: "review", agents: 1 },
    ]

    expect(dispatch(poll({ buildRequests: [spec(478)], running }), CONFIG)).toEqual([])
  })

  it("Starts only the oldest of two approved specs when they'd share the cap", () => {
    const actions = dispatch(poll({ buildRequests: [spec(490), spec(478)] }), CONFIG)

    expect(runsIn(actions)).toEqual([expect.objectContaining({ subject: issue(478) })])
    expect(actions).not.toContainEqual(expect.objectContaining({ subject: issue(490) }))
  })
})

describe("🙅 When a sub-issue is labelled agent:build directly", () => {
  const ticket = spec(489, { parent: 478, subIssueCount: 0 })

  it("Refuses on the ticket, pointing the maintainer at its parent spec", () => {
    const actions = dispatch(poll({ buildRequests: [ticket] }), CONFIG)

    expect(runsIn(actions)).toEqual([])
    expect(commentsIn(actions)).toEqual([
      { type: "comment", subject: issue(489), body: expect.stringMatching(/#478[\s\S]*agent:build/) },
    ])
  })

  it("Removes agent:build from the ticket, so the refusal is posted once", () => {
    expect(dispatch(poll({ buildRequests: [ticket] }), CONFIG)).toContainEqual({
      type: "remove-label",
      subject: issue(489),
      label: "agent:build",
    })
  })

  it("Refuses even while the factory is at capacity, because a refusal runs no agent", () => {
    const running = [
      { station: "build", subject: issue(470), agents: 2 },
      { station: "review", agents: 1 },
    ]

    expect(commentsIn(dispatch(poll({ buildRequests: [ticket], running }), CONFIG))).toHaveLength(1)
  })
})

describe("♻️ Resuming after the orchestrator crashed or was killed", () => {
  const interrupted = spec(478, { labels: ["agent:build", "agent:in-progress"] })

  it("Restarts a spec still marked agent:in-progress with no build running, on the same branch", () => {
    expect(runsIn(dispatch(poll({ buildRequests: [interrupted] }), CONFIG))).toEqual([
      expect.objectContaining({
        subject: issue(478),
        build: expect.objectContaining({ branch: "factory/spec-478", ticketBranchPrefix: "factory/spec-478-ticket-" }),
      }),
    ])
  })

  it("Leaves a build alone while it's still running, so there's only ever one build per spec", () => {
    const running = [{ station: "build", subject: issue(478), agents: 2 }]

    expect(dispatch(poll({ buildRequests: [interrupted], running }), CONFIG)).toEqual([])
  })

  it("Resumes an interrupted build before starting a newer spec", () => {
    const actions = dispatch(poll({ buildRequests: [spec(470), spec(478, { labels: interrupted.labels })] }), CONFIG)

    expect(runsIn(actions)).toEqual([expect.objectContaining({ subject: issue(478) })])
  })
})

function buildFinished(
  outcome: "succeeded" | "failed" | "escalated",
  { report = "", questions = [] as { question: string; recommendation: string }[] } = {},
) {
  return {
    factoryEnabled: true,
    trigger: {
      type: "station-finished",
      station: "build",
      subject: issue(478),
      outcome,
      report,
      questions,
      runUrl: "local build log: C:/factory/runs/spec-478.log",
    },
  } as const
}

describe("🏁 When a build finishes", () => {
  describe("🟢 After every ticket landed on the integration branch", () => {
    const actions = dispatch(buildFinished("succeeded", { report: "Draft PR #530 is ready for QA." }), CONFIG)

    it("Reports on the spec", () => {
      expect(commentsIn(actions)).toEqual([
        { type: "comment", subject: issue(478), body: expect.stringContaining("Draft PR #530 is ready for QA.") },
      ])
    })

    it("Clears agent:in-progress and agent:build, so the spec isn't built again", () => {
      expect(actions).toContainEqual({ type: "remove-label", subject: issue(478), label: "agent:in-progress" })
      expect(actions).toContainEqual({ type: "remove-label", subject: issue(478), label: "agent:build" })
    })
  })

  describe("🙋 When the build escalated a question to the maintainer", () => {
    const actions = dispatch(
      buildFinished("escalated", {
        questions: [
          { question: "Should imperial input round to 0.5mm?", recommendation: "Yes, matching the planner grid." },
          { question: "Keep the old export endpoint?", recommendation: "No, nothing calls it." },
        ],
      }),
      CONFIG,
    )

    it("Marks the spec agent:blocked and clears agent:in-progress", () => {
      expect(actions).toContainEqual({ type: "add-label", subject: issue(478), label: "agent:blocked" })
      expect(actions).toContainEqual({ type: "remove-label", subject: issue(478), label: "agent:in-progress" })
    })

    it("Asks numbered questions, each with a recommended answer", () => {
      const [comment] = actions.filter((action) => action.type === "comment")

      expect(comment.body).toMatch(/1\. \*\*Should imperial input round to 0\.5mm\?\*\*[\s\S]*Yes, matching the planner grid\./)
      expect(comment.body).toMatch(/2\. \*\*Keep the old export endpoint\?\*\*[\s\S]*No, nothing calls it\./)
      expect(comment.body).toMatch(/remove `agent:blocked`/)
    })

    it("Fires a desktop push notification, so the maintainer notices without watching a terminal", () => {
      expect(actions).toContainEqual(
        expect.objectContaining({ type: "notify", subject: issue(478), title: expect.stringContaining("#478") }),
      )
    })

    it("Keeps agent:build, so removing agent:blocked resumes the build on the next poll", () => {
      expect(actions).not.toContainEqual(expect.objectContaining({ type: "remove-label", label: "agent:build" }))
    })
  })

  describe("🟥 When the build crashed or exited with an error", () => {
    const actions = dispatch(buildFinished("failed", { report: "claude exited 1" }), CONFIG)

    it("Escalates: agent:blocked, the reason, how to resume, and a push notification", () => {
      expect(actions).toContainEqual({ type: "add-label", subject: issue(478), label: "agent:blocked" })
      expect(commentsIn(actions)).toEqual([
        {
          type: "comment",
          subject: issue(478),
          body: expect.stringMatching(/claude exited 1[\s\S]*remove `agent:blocked`/),
        },
      ])
      expect(actions).toContainEqual(expect.objectContaining({ type: "notify", subject: issue(478) }))
    })
  })
})

describe("🧪 With the build station in dry run", () => {
  it("Starts no build, since a build left unlabelled would restart on every poll", () => {
    expect(runsIn(dispatch(poll({ buildRequests: [spec(478)] }), BUILD_IN_DRY_RUN))).toEqual([])
  })

  it("Sends no desktop notification for an escalation it never labelled", () => {
    const actions = dispatch(buildFinished("failed", { report: "boom" }), BUILD_IN_DRY_RUN)

    expect(actions.filter((action) => action.type === "notify")).toEqual([])
    expect(commentsIn(actions)).toEqual([
      expect.objectContaining({ subject: issue(TRACKING_ISSUE), body: expect.stringContaining("boom") }),
    ])
  })
})

describe("🛑 When the kill switch was turned off while a build ran", () => {
  it("Still reports the escalation, so the maintainer's questions aren't lost", () => {
    const finished = buildFinished("escalated", { questions: [{ question: "q?", recommendation: "r" }] })

    expect(dispatch({ ...finished, factoryEnabled: false }, CONFIG)).toContainEqual(
      expect.objectContaining({ type: "notify", subject: issue(478) }),
    )
  })
})

describe("🔒 Whatever the build snapshot", () => {
  it("Never decides to merge anything, because only the maintainer merges", () => {
    const snapshots = [
      poll({ buildRequests: [spec(478), spec(489, { parent: 478 })] }),
      poll({ buildRequests: [spec(478, { labels: ["agent:build", "agent:in-progress"] })] }),
      buildFinished("succeeded"),
      buildFinished("escalated", { questions: [{ question: "q", recommendation: "r" }] }),
      buildFinished("failed"),
    ]
    const actionTypes = snapshots.flatMap((snapshot) => dispatch(snapshot, CONFIG).map((action) => action.type))

    expect(actionTypes.length).toBeGreaterThan(0)
    expect(actionTypes.every((type) => ["run-station", "add-label", "remove-label", "comment", "notify"].includes(type))).toBe(
      true,
    )
  })
})
