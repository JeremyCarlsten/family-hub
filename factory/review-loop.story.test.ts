import { describe, expect, it } from "vitest"

import { dispatch } from "./dispatcher.mjs"

// Stories for the review→fix loop (#484): a review that finds something is
// fixed automatically, round after round, until the review comes back clean
// or the round cap is reached — at which point the factory stops and asks the
// maintainer instead of looping.
//
// The config here carries `reviewLoop`, where build.story.test.ts's
// deliberately doesn't: that suite documents a factory with no loop at all.
//
// A "round" is one fix run that has landed. The snapshot says how many have
// happened in the current cycle (readers count the fix station's own comments
// since the maintainer last removed `agent:blocked`); the caps, and what to do
// when they're reached, are decided here.

const TRACKING_ISSUE = 900
const MAINTAINER = { login: "JeremyCarlsten", association: "OWNER" }

const TICKET_PR = { kind: "pr", number: 530 } as const
const TICKET_BRANCH = "factory/spec-478-ticket-484"
const INTEGRATION_BRANCH = "factory/spec-478"

const CONFIG = {
  trackingIssue: TRACKING_ISSUE,
  botActors: ["github-actions[bot]"],
  labels: { inProgress: "agent:in-progress", blocked: "agent:blocked" },
  maxRunningAgents: 3,
  branchPrefix: "factory/",
  reviewLoop: {
    reviewStation: "review",
    fixStation: "fix",
    // A ticket PR gets two fix rounds; the integration branch, already built
    // from reviewed tickets, gets one.
    maxRounds: { ticket: 2, integration: 1 },
  },
  stations: {
    review: { triggerLabel: "agent:review", dryRun: false },
    build: { triggerLabel: "agent:build", dryRun: false, polled: true, minAgents: 2, maxAgents: 2 },
    fix: { triggerLabel: "agent:fix", dryRun: false, polled: true, minAgents: 1, maxAgents: 1 },
  },
}

const REVIEW_IN_DRY_RUN = {
  ...CONFIG,
  stations: { ...CONFIG.stations, review: { ...CONFIG.stations.review, dryRun: true } },
}

type ReviewResult = { findings: number | null; rounds: number; branch: string }

function reviewFinished({
  findings = 2,
  rounds = 0,
  branch = TICKET_BRANCH,
  outcome = "succeeded",
  report = "## Standards\n1 finding\n\n## Spec\n1 finding",
}: Partial<ReviewResult> & { outcome?: "succeeded" | "failed"; report?: string } = {}) {
  return {
    factoryEnabled: true,
    trigger: {
      type: "station-finished",
      station: "review",
      subject: TICKET_PR,
      outcome,
      report,
      review: { findings, rounds, branch },
      runUrl: "https://github.com/o/r/actions/runs/1",
    },
  } as const
}

function fixFinished({
  outcome = "succeeded",
  report = "Fixed 2 findings; declined 1.",
  questions = [] as { question: string; recommendation: string }[],
}: {
  outcome?: "succeeded" | "failed" | "escalated"
  report?: string
  questions?: { question: string; recommendation: string }[]
} = {}) {
  return {
    factoryEnabled: true,
    trigger: {
      type: "station-finished",
      station: "fix",
      subject: TICKET_PR,
      outcome,
      report,
      questions,
      runUrl: "local log `factory/.state/logs/fix-pr-530.log`",
    },
  } as const
}

type FixRequest = {
  pr: number
  branch: string
  author: { login: string; association: string }
  labels: string[]
  rounds: number
}

function fixRequest(overrides: Partial<FixRequest> = {}): FixRequest {
  return {
    pr: TICKET_PR.number,
    branch: TICKET_BRANCH,
    author: MAINTAINER,
    labels: ["agent:fix"],
    rounds: 0,
    ...overrides,
  }
}

type Running = { station: string; subject?: { kind: "pr" | "issue"; number: number }; agents: number }

/** A spec approved at Gate A, as build.story.test.ts builds them. */
const approvedSpec = {
  issue: 478,
  author: MAINTAINER,
  labelledBy: MAINTAINER.login,
  labels: ["agent:build"],
  parent: null,
  subIssueCount: 4,
}

function poll({
  fixRequests = [] as FixRequest[],
  buildRequests = [] as (typeof approvedSpec)[],
  running = [] as Running[],
} = {}) {
  return { factoryEnabled: true, trigger: { type: "poll", buildRequests, fixRequests, running } } as const
}

function reviewRequested({ labels = [] as string[] } = {}) {
  return {
    factoryEnabled: true,
    trigger: {
      type: "label-added",
      label: "agent:review",
      actor: "JeremyCarlsten",
      subject: TICKET_PR,
      subjectAuthor: MAINTAINER,
      subjectLabels: labels,
    },
  } as const
}

function blockedRemoved({ label = "agent:blocked", by = "JeremyCarlsten" } = {}) {
  return {
    factoryEnabled: true,
    trigger: {
      type: "label-removed",
      label,
      actor: by,
      subject: TICKET_PR,
      subjectAuthor: MAINTAINER,
      subjectLabels: [],
    },
  } as const
}

type ActionLike = { type: string; body?: string; label?: string }

const runsIn = (actions: ActionLike[]) => actions.filter((action) => action.type === "run-station")
const commentsIn = (actions: ActionLike[]) => actions.filter((action) => action.type === "comment")
const addedLabels = (actions: ActionLike[]) =>
  actions.filter((action) => action.type === "add-label").map((action) => action.label)

describe("🔎 When a review finds something on a ticket PR", () => {
  const actions = dispatch(reviewFinished({ findings: 2, rounds: 0 }), CONFIG)

  it("Asks the fix station to fix it, so findings don't wait on the maintainer", () => {
    expect(addedLabels(actions)).toContain("agent:fix")
  })

  it("Still posts the review itself, so the findings are on the PR before anything changes", () => {
    expect(commentsIn(actions)).toEqual([
      { type: "comment", subject: TICKET_PR, body: expect.stringContaining("## Standards") },
    ])
  })

  it("Doesn't block the PR: nothing needs the maintainer yet", () => {
    expect(addedLabels(actions)).not.toContain("agent:blocked")
    expect(actions).not.toContainEqual(expect.objectContaining({ type: "notify" }))
  })

  it("Asks for a second fix round after the first one", () => {
    expect(addedLabels(dispatch(reviewFinished({ findings: 1, rounds: 1 }), CONFIG))).toContain("agent:fix")
  })
})

describe("🛑 When the review→fix rounds run out", () => {
  describe("🎫 On a ticket PR, after its two rounds", () => {
    const actions = dispatch(reviewFinished({ findings: 1, rounds: 2 }), CONFIG)

    it("Starts no third fix round", () => {
      expect(addedLabels(actions)).not.toContain("agent:fix")
    })

    it("Marks the PR agent:blocked, so the loop stops until the maintainer answers", () => {
      expect(addedLabels(actions)).toContain("agent:blocked")
    })

    it("Asks a numbered question with a recommended answer, saying how to resume", () => {
      const [, escalation] = commentsIn(actions)

      expect(escalation.body).toMatch(/1\. \*\*.*finding/i)
      expect(escalation.body).toMatch(/Recommended:/)
      expect(escalation.body).toMatch(/remove `agent:blocked`/)
    })

    it("Fires a desktop push notification, so the maintainer notices without watching the PR", () => {
      expect(actions).toContainEqual(
        expect.objectContaining({ type: "notify", subject: TICKET_PR, title: expect.stringContaining("#530") }),
      )
    })
  })

  describe("🌿 On an integration branch, which gets one round", () => {
    it("Fixes the first round of findings", () => {
      const actions = dispatch(reviewFinished({ findings: 3, rounds: 0, branch: INTEGRATION_BRANCH }), CONFIG)

      expect(addedLabels(actions)).toContain("agent:fix")
    })

    it("Blocks on the second, where a ticket PR would still get another round", () => {
      const actions = dispatch(reviewFinished({ findings: 1, rounds: 1, branch: INTEGRATION_BRANCH }), CONFIG)

      expect(addedLabels(actions)).toEqual(["agent:blocked"])
    })
  })

  describe("📄 On a standalone issue's PR", () => {
    it("Gives it the ticket rounds: nothing of it has been reviewed and fixed yet", () => {
      const actions = dispatch(reviewFinished({ findings: 1, rounds: 1, branch: "factory/issue-512" }), CONFIG)

      expect(addedLabels(actions)).toContain("agent:fix")
    })
  })

  describe("🙋 On a PR that isn't the factory's own", () => {
    it("Gives a hand-written branch the ticket PR's rounds, since it has had none", () => {
      const actions = dispatch(reviewFinished({ findings: 1, rounds: 1, branch: "feature/484-review-fix-loop" }), CONFIG)

      expect(addedLabels(actions)).toContain("agent:fix")
    })
  })
})

describe("✅ When a review comes back clean", () => {
  const actions = dispatch(reviewFinished({ findings: 0, report: "## Standards\nNo findings." }), CONFIG)

  it("Starts no fix round and blocks nothing: the PR is done with the loop", () => {
    expect(addedLabels(actions)).toEqual([])
  })

  it("Posts the review and clears agent:in-progress, so the PR is idle again", () => {
    expect(commentsIn(actions)).toHaveLength(1)
    expect(actions).toContainEqual({ type: "remove-label", subject: TICKET_PR, label: "agent:in-progress" })
  })
})

describe("❓ When the review didn't say how many findings it had", () => {
  it("Posts the review and stops there, rather than guessing whether to fix", () => {
    const actions = dispatch(reviewFinished({ findings: null }), CONFIG)

    expect(addedLabels(actions)).toEqual([])
    expect(commentsIn(actions)).toHaveLength(1)
  })
})

describe("🔧 When the fix station finishes", () => {
  describe("🟢 After committing its fixes", () => {
    const actions = dispatch(fixFinished(), CONFIG)

    it("Asks for a fresh review of what it pushed, so the round closes without the maintainer", () => {
      expect(addedLabels(actions)).toContain("agent:review")
    })

    it("Reports what it fixed and what it declined, on the PR", () => {
      expect(commentsIn(actions)).toEqual([
        { type: "comment", subject: TICKET_PR, body: expect.stringContaining("declined") },
      ])
    })

    it("Gives up agent:fix, so the next poll doesn't fix the same round again", () => {
      expect(actions).toContainEqual({ type: "remove-label", subject: TICKET_PR, label: "agent:fix" })
    })
  })

  describe("🟥 After failing", () => {
    const actions = dispatch(fixFinished({ outcome: "failed", report: "claude exited 1" }), CONFIG)

    it("Blocks the PR instead of asking for another review, so a broken fix doesn't loop", () => {
      expect(addedLabels(actions)).toEqual(["agent:blocked"])
      expect(addedLabels(actions)).not.toContain("agent:review")
    })
  })

  describe("🙋 After stopping to ask the maintainer", () => {
    const actions = dispatch(
      fixFinished({
        outcome: "escalated",
        report: "",
        questions: [{ question: "Is the duplicated helper worth extracting?", recommendation: "Yes, both call sites." }],
      }),
      CONFIG,
    )

    it("Asks its question on the PR and blocks it, rather than guessing", () => {
      expect(addedLabels(actions)).toEqual(["agent:blocked"])
      expect(commentsIn(actions)).toEqual([
        {
          type: "comment",
          subject: TICKET_PR,
          body: expect.stringMatching(/1\. \*\*Is the duplicated helper worth extracting\?\*\*[\s\S]*both call sites/),
        },
      ])
    })
  })
})

describe("🔁 When the orchestrator polls and a PR is labelled agent:fix", () => {
  it("Runs the fix station on the PR's branch, telling it which round this is", () => {
    const actions = dispatch(poll({ fixRequests: [fixRequest({ rounds: 1 })] }), CONFIG)

    expect(actions).toContainEqual({
      type: "run-station",
      station: "fix",
      subject: TICKET_PR,
      fix: { branch: TICKET_BRANCH, round: 2, roundsAllowed: 2, agents: 1 },
    })
  })

  it("Marks the PR agent:in-progress while it's being fixed", () => {
    const actions = dispatch(poll({ fixRequests: [fixRequest()] }), CONFIG)

    expect(addedLabels(actions)).toEqual(["agent:in-progress"])
  })

  it("Runs even though the factory's own bot added the label: the fix label is not an approval gate", () => {
    const actions = dispatch(poll({ fixRequests: [fixRequest()] }), CONFIG)

    expect(runsIn(actions)).toHaveLength(1)
  })

  it("Leaves a PR marked agent:blocked alone until the maintainer removes the label", () => {
    const blocked = fixRequest({ labels: ["agent:fix", "agent:blocked"] })

    expect(dispatch(poll({ fixRequests: [blocked] }), CONFIG)).toEqual([])
  })

  it("Won't fix a PR opened by someone without access to the repo", () => {
    const outsider = { login: "drive-by", association: "NONE" }

    expect(dispatch(poll({ fixRequests: [fixRequest({ author: outsider })] }), CONFIG)).toEqual([])
  })

  it("Doesn't start a fix past the round cap, and drops the stale label with a reason", () => {
    const actions = dispatch(poll({ fixRequests: [fixRequest({ rounds: 2 })] }), CONFIG)

    expect(runsIn(actions)).toEqual([])
    expect(actions).toContainEqual({ type: "remove-label", subject: TICKET_PR, label: "agent:fix" })
    expect(commentsIn(actions)).toEqual([{ type: "comment", subject: TICKET_PR, body: expect.stringMatching(/round/i) }])
  })

  it("Leaves a fix alone while it's still running, so one PR is never fixed twice at once", () => {
    const running = [{ station: "fix", subject: TICKET_PR, agents: 1 }]

    expect(dispatch(poll({ fixRequests: [fixRequest()], running }), CONFIG)).toEqual([])
  })

  it("Fits a fix in the one agent a running build leaves free", () => {
    const running = [{ station: "build", subject: { kind: "issue", number: 478 } as const, agents: 2 }]

    expect(runsIn(dispatch(poll({ fixRequests: [fixRequest()], running }), CONFIG))).toHaveLength(1)
  })

  it("Queues the fix when the factory is already at its agent cap", () => {
    const running = [
      { station: "build", subject: { kind: "issue", number: 478 } as const, agents: 2 },
      { station: "review", agents: 1 },
    ]

    expect(dispatch(poll({ fixRequests: [fixRequest()], running }), CONFIG)).toEqual([])
  })

  it("Starts a waiting build before a fix, then fits the fix in what the build leaves", () => {
    const actions = dispatch(poll({ buildRequests: [approvedSpec], fixRequests: [fixRequest()] }), CONFIG)

    expect(runsIn(actions)).toEqual([
      expect.objectContaining({ station: "build", subject: { kind: "issue", number: 478 } }),
      expect.objectContaining({ station: "fix", subject: TICKET_PR }),
    ])
  })

  it("Still fixes a PR while a build waits for agents, since a fix needs only one", () => {
    const running = [
      { station: "review", agents: 1 },
      { station: "review", agents: 1 },
    ]
    const actions = dispatch(poll({ buildRequests: [approvedSpec], fixRequests: [fixRequest()], running }), CONFIG)

    expect(runsIn(actions)).toEqual([expect.objectContaining({ station: "fix", subject: TICKET_PR })])
  })

  it("Fixes the oldest PR first when two wait on the last free agent", () => {
    const running = [{ station: "build", subject: { kind: "issue", number: 478 } as const, agents: 2 }]
    const requests = [fixRequest({ pr: 540, branch: "factory/spec-478-ticket-490" }), fixRequest({ pr: 530 })]

    expect(runsIn(dispatch(poll({ fixRequests: requests, running }), CONFIG))).toEqual([
      expect.objectContaining({ subject: TICKET_PR }),
    ])
  })
})

describe("🚧 While the maintainer is blocking the loop", () => {
  it("Won't review a PR that still carries agent:blocked, so a reply isn't reviewed past", () => {
    const actions = dispatch(reviewRequested({ labels: ["agent:blocked", "agent:review"] }), CONFIG)

    expect(runsIn(actions)).toEqual([])
    expect(commentsIn(actions)).toEqual([
      { type: "comment", subject: TICKET_PR, body: expect.stringContaining("agent:blocked") },
    ])
  })

  it("Reviews again once agent:blocked is gone, resuming the loop with a fresh round budget", () => {
    const actions = dispatch(reviewRequested({ labels: ["agent:review"] }), CONFIG)

    expect(runsIn(actions)).toEqual([{ type: "run-station", station: "review", subject: TICKET_PR }])
  })

  it("Resumes on the removal alone, so unblocking takes no second gesture", () => {
    const actions = dispatch(blockedRemoved(), CONFIG)

    expect(runsIn(actions)).toEqual([{ type: "run-station", station: "review", subject: TICKET_PR }])
    expect(addedLabels(actions)).toEqual(["agent:in-progress"])
  })

  it("Doesn't resume when the factory's own bot took the label off", () => {
    expect(dispatch(blockedRemoved({ by: "github-actions[bot]" }), CONFIG)).toEqual([])
  })

  it("Ignores other labels coming off a PR, so ordinary unlabelling starts nothing", () => {
    expect(dispatch(blockedRemoved({ label: "enhancement" }), CONFIG)).toEqual([])
  })

  it("Starts nothing on an unblocked issue: a build resumes from the next poll instead", () => {
    const onIssue = blockedRemoved()
    const subject = { kind: "issue", number: 478 } as const

    expect(dispatch({ ...onIssue, trigger: { ...onIssue.trigger, subject } }, CONFIG)).toEqual([])
  })
})

describe("🧪 With the review station in dry run", () => {
  it("Never asks for a fix, since a dry-run review changes no labels", () => {
    const actions = dispatch(reviewFinished({ findings: 2 }), REVIEW_IN_DRY_RUN)

    expect(actions.filter((action) => action.type === "add-label")).toEqual([])
    expect(commentsIn(actions)).toEqual([
      expect.objectContaining({ subject: { kind: "issue", number: TRACKING_ISSUE } }),
    ])
  })
})

describe("🔒 Whatever the loop decides", () => {
  it("Never decides to merge anything, because only the maintainer merges", () => {
    const snapshots = [
      reviewFinished({ findings: 2 }),
      reviewFinished({ findings: 1, rounds: 2 }),
      reviewFinished({ findings: 0 }),
      fixFinished(),
      fixFinished({ outcome: "failed" }),
      poll({ fixRequests: [fixRequest(), fixRequest({ pr: 540, rounds: 2 })] }),
      reviewRequested({ labels: ["agent:blocked"] }),
      blockedRemoved(),
    ]
    const actionTypes = snapshots.flatMap((snapshot) =>
      [CONFIG, REVIEW_IN_DRY_RUN].flatMap((config) => dispatch(snapshot, config).map((action) => action.type)),
    )

    expect(actionTypes.length).toBeGreaterThan(0)
    expect(actionTypes.every((type) => ["run-station", "add-label", "remove-label", "comment", "notify"].includes(type))).toBe(
      true,
    )
  })
})
