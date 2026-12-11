import { describe, expect, it } from "vitest"

import { dispatch, specNumber } from "./dispatcher.mjs"

// Stories for the QA station (#490): the last thing that happens before the
// work is the maintainer's. When every ticket in a spec is closed and the
// integration branch is green, an agent drives the real app against what the
// spec promised and says whether it holds.
//
// Two outcomes, and each is an action rather than a note:
//
//   pass -> the draft PR becomes ready for review, which is Gate B: a ready
//           PR means "your turn".
//   fail -> the failures become a ticket under the spec, which the Build
//           station picks up on the next poll. The PR stays a draft.
//
// QA never merges. Nothing in the factory does.

const TRACKING_ISSUE = 900
const MAINTAINER = { login: "JeremyCarlsten", association: "OWNER" }
const OUTSIDER = { login: "dependabot[bot]", association: "NONE" }

const PR = { kind: "pr", number: 560 } as const
const SPEC = 478
const SPEC_BRANCH = "factory/spec-478"

const CRITERIA = [
  "The export zip has one folder per assigned printer",
  "A single printer still writes a flat zip",
]

const CONFIG = {
  trackingIssue: TRACKING_ISSUE,
  botActors: ["github-actions[bot]"],
  labels: { inProgress: "agent:in-progress", blocked: "agent:blocked" },
  maxRunningAgents: 3,
  branchPrefix: "factory/",
  baseBranch: "master",
  reviewLoop: { reviewStation: "review", fixStation: "fix", maxRounds: { ticket: 2, integration: 1 } },
  ciFix: { station: "ci-fix", maxRounds: 2, maxReruns: 1 },
  ship: { station: "ship", maxRounds: 2, reviewers: ["cursor[bot]"] },
  // Two QA runs per spec: a fail routes work back to Build, and after the
  // second the maintainer is better placed to judge than another round.
  qa: { station: "qa", maxRounds: 2 },
  stations: {
    review: { triggerLabel: "agent:review", dryRun: false },
    build: { triggerLabel: "agent:build", dryRun: false, polled: true, minAgents: 2, maxAgents: 2 },
    fix: { triggerLabel: "agent:fix", dryRun: false, polled: true, minAgents: 1, maxAgents: 1 },
    "ci-fix": { triggerLabel: "agent:ci-fix", dryRun: false, polled: true, minAgents: 1, maxAgents: 1 },
    ship: { triggerLabel: "agent:ship", dryRun: false, polled: true, minAgents: 1, maxAgents: 1 },
    qa: { triggerLabel: "agent:qa", dryRun: false, polled: true, minAgents: 1, maxAgents: 1 },
  },
}

const IN_DRY_RUN = { ...CONFIG, stations: { ...CONFIG.stations, qa: { ...CONFIG.stations.qa, dryRun: true } } }

type QaCandidate = {
  pr: number
  branch: string
  spec: number
  author: { login: string; association: string }
  labels: string[]
  draft: boolean
  openTickets: number
  checksGreen: boolean
  criteria: string[]
  rounds: number
}

function qaCandidate(overrides: Partial<QaCandidate> = {}): QaCandidate {
  return {
    pr: PR.number,
    branch: SPEC_BRANCH,
    spec: SPEC,
    author: MAINTAINER,
    labels: [],
    draft: true,
    openTickets: 0,
    checksGreen: true,
    criteria: CRITERIA,
    rounds: 0,
    ...overrides,
  }
}

type Running = { station: string; subject?: { kind: "pr" | "issue"; number: number }; agents: number }

function poll({ qaCandidates = [] as QaCandidate[], running = [] as Running[] } = {}) {
  return { factoryEnabled: true, trigger: { type: "poll", qaCandidates, running } } as const
}

const FAIL_REPORT = `**QA verdict:** fail

--- failed ---
The export zip has one folder per assigned printer
Observed: one flat folder. Screenshot 2.
--- end failed ---

**Cleanup:** deleted the saved project "QA 478".`

function qaFinished({
  outcome = "succeeded" as "succeeded" | "failed" | "escalated",
  report = '**QA verdict:** pass\n\nBoth criteria held.\n\n**Cleanup:** deleted the saved project "QA 478".',
  questions = [] as { question: string; recommendation: string }[],
} = {}) {
  return {
    factoryEnabled: true,
    trigger: {
      type: "station-finished",
      station: "qa",
      subject: PR,
      outcome,
      report,
      questions,
      qa: { spec: SPEC, criteria: CRITERIA },
      runUrl: "local log `factory/.state/logs/qa-pr-560.log`",
    },
  } as const
}

type ActionLike = {
  type: string
  subject?: { kind: string; number: number }
  body?: string
  label?: string
  title?: string
  parent?: number
  station?: string
  qa?: { spec: number; criteria: readonly string[]; round: number; roundsAllowed: number }
}

const runsIn = (a: ActionLike[]) => a.filter((x) => x.type === "run-station")
const commentsIn = (a: ActionLike[]) => a.filter((x) => x.type === "comment")
const ticketsIn = (a: ActionLike[]) => a.filter((x) => x.type === "create-ticket")
const readyIn = (a: ActionLike[]) => a.filter((x) => x.type === "ready-for-review")
const addedLabels = (a: ActionLike[]) => a.filter((x) => x.type === "add-label").map((x) => x.label)
const addedTo = (a: ActionLike[], subject: { kind: string; number: number }) =>
  a
    .filter((x) => x.type === "add-label" && x.subject?.kind === subject.kind && x.subject?.number === subject.number)
    .map((x) => x.label)
const removedLabels = (a: ActionLike[]) => a.filter((x) => x.type === "remove-label").map((x) => x.label)

describe("🔢 Working out which spec a branch is building", () => {
  it("Reads the spec out of an integration branch, which is whose promises QA tests", () => {
    expect(specNumber(SPEC_BRANCH, CONFIG)).toBe(478)
  })

  it("Has no spec for a ticket branch: its tickets are QA'd together on the integration branch", () => {
    expect(specNumber("factory/spec-478-ticket-486", CONFIG)).toBeNull()
  })

  it("Has no spec for a standalone issue's branch, which has no tickets to wait for", () => {
    expect(specNumber("factory/issue-467", CONFIG)).toBeNull()
  })

  it("Has no spec for a branch the factory didn't build", () => {
    expect(specNumber("feature/490-qa-station", CONFIG)).toBeNull()
  })
})

describe("✅ When a spec's tickets are all closed and the branch is green", () => {
  const actions = dispatch(poll({ qaCandidates: [qaCandidate()] }), CONFIG)

  it("Runs QA, handed the spec's own criteria as the checklist", () => {
    expect(runsIn(actions)).toEqual([
      {
        type: "run-station",
        station: "qa",
        subject: PR,
        qa: { spec: SPEC, branch: SPEC_BRANCH, criteria: CRITERIA, round: 1, roundsAllowed: 2, agents: 1 },
      },
    ])
  })

  it("Shows on the PR what the factory is doing to it", () => {
    expect(addedLabels(actions)).toEqual(expect.arrayContaining(["agent:in-progress", "agent:qa"]))
  })

  it("Says nothing on the PR yet: the QA report is the comment worth reading", () => {
    expect(commentsIn(actions)).toEqual([])
  })

  it("Tells a second run which one it is, so it knows how much rope is left", () => {
    const [run] = runsIn(dispatch(poll({ qaCandidates: [qaCandidate({ rounds: 1 })] }), CONFIG))
    expect(run.qa).toMatchObject({ round: 2, roundsAllowed: 2 })
  })
})

describe("⏸ When the branch isn't finished yet", () => {
  it("Waits while any ticket in the spec is still open, so QA tests the whole feature", () => {
    expect(dispatch(poll({ qaCandidates: [qaCandidate({ openTickets: 2 })] }), CONFIG)).toEqual([])
  })

  it("Waits while CI isn't green, so a red branch isn't driven in a browser", () => {
    expect(dispatch(poll({ qaCandidates: [qaCandidate({ checksGreen: false })] }), CONFIG)).toEqual([])
  })

  it("Leaves a PR that is already ready for review alone: it has passed, and it's the maintainer's", () => {
    expect(dispatch(poll({ qaCandidates: [qaCandidate({ draft: false })] }), CONFIG)).toEqual([])
  })
})

describe("🎉 When QA passes", () => {
  const actions = dispatch(qaFinished(), CONFIG)

  it("Marks the draft PR ready for review, which is what Gate B means", () => {
    expect(readyIn(actions)).toEqual([{ type: "ready-for-review", subject: PR }])
  })

  it("Files no ticket, because nothing failed", () => {
    expect(ticketsIn(actions)).toEqual([])
  })

  it("Posts the evidence on the PR, so the maintainer needn't rerun it", () => {
    expect(commentsIn(actions)).toHaveLength(1)
    expect(commentsIn(actions)[0].body).toContain("**QA verdict:** pass")
  })

  it("Hands back both of its labels", () => {
    expect(removedLabels(actions)).toEqual(expect.arrayContaining(["agent:in-progress", "agent:qa"]))
  })

  it("Blocks nothing and merges nothing: merging is the maintainer's, always", () => {
    expect(addedLabels(actions)).toEqual([])
    expect(actions.some((action) => /merge/i.test(action.type))).toBe(false)
  })
})

describe("🚨 When QA fails a criterion", () => {
  const actions = dispatch(qaFinished({ report: FAIL_REPORT }), CONFIG)

  it("Files a ticket under the spec, which is how the fix goes back through Build", () => {
    expect(ticketsIn(actions)).toHaveLength(1)
    expect(ticketsIn(actions)[0]).toMatchObject({ type: "create-ticket", parent: SPEC })
  })

  it("Puts the failed criterion and what was seen in the ticket, so it can be worked from", () => {
    const [ticket] = ticketsIn(actions)
    expect(ticket.body).toContain("The export zip has one folder per assigned printer")
    expect(ticket.body).toContain("one flat folder")
  })

  it("Leaves the PR a draft, so a failed feature can't look like it's the maintainer's turn", () => {
    expect(readyIn(actions)).toEqual([])
  })

  it("Puts the spec back in the Build queue, which is the only thing that picks a ticket up", () => {
    // Build polls `agent:build` on the spec, and that label was consumed
    // when the build finished. Filing a sub-issue alone routes nothing: the
    // Build station refuses a ticket labelled for a direct build and points
    // at its parent. So the spec is what gets re-labelled.
    expect(addedTo(actions, { kind: "issue", number: SPEC })).toEqual(["agent:build"])
  })

  it("Blocks nobody: a failure has somewhere to go, so it needs no maintainer", () => {
    expect(addedTo(actions, PR)).toEqual([])
  })

  it("Posts the report too, so the failure is readable where the work is", () => {
    expect(commentsIn(actions)[0].body).toContain("**QA verdict:** fail")
  })
})

describe("🧹 When a passing run didn't say what it cleaned up", () => {
  const actions = dispatch(qaFinished({ report: "**QA verdict:** pass\n\nBoth criteria held." }), CONFIG)

  it("Doesn't open the gate, because QA makes real rows in the production database", () => {
    expect(readyIn(actions)).toEqual([])
  })

  it("Asks what happened to the data instead", () => {
    expect(addedTo(actions, PR)).toContain("agent:blocked")
    expect(commentsIn(actions)[1].body).toContain("Recommended:")
  })

  it("Takes a run that says it made nothing as an answer, and opens the gate", () => {
    const madeNothing = qaFinished({ report: "**QA verdict:** pass\n\n**Cleanup:** nothing created" })
    expect(readyIn(dispatch(madeNothing, CONFIG))).toHaveLength(1)
  })
})

describe("❓ When QA didn't say how it went", () => {
  const actions = dispatch(qaFinished({ report: "I had a look around the planner." }), CONFIG)

  it("Posts the report and stops, rather than guessing a verdict on the station's behalf", () => {
    expect(commentsIn(actions)).toHaveLength(1)
    expect(readyIn(actions)).toEqual([])
    expect(ticketsIn(actions)).toEqual([])
    expect(addedLabels(actions)).toEqual([])
  })
})

describe("📝 When nobody wrote down what the spec promised", () => {
  const actions = dispatch(poll({ qaCandidates: [qaCandidate({ criteria: [] })] }), CONFIG)

  it("Starts no run, because there is no checklist to test", () => {
    expect(runsIn(actions)).toEqual([])
  })

  it("Asks the maintainer for the criteria rather than inventing a checklist", () => {
    expect(addedLabels(actions)).toContain("agent:blocked")
    expect(commentsIn(actions)[0].body).toContain("Recommended:")
  })
})

describe("🛑 When QA has failed every round the spec gets", () => {
  const actions = dispatch(poll({ qaCandidates: [qaCandidate({ rounds: 2 })] }), CONFIG)

  it("Starts no third run", () => {
    expect(runsIn(actions)).toEqual([])
  })

  it("Blocks the PR and asks, rather than filing a third round of tickets", () => {
    expect(addedLabels(actions)).toContain("agent:blocked")
    expect(commentsIn(actions)[0].body).toContain("Recommended:")
  })

  it("Notifies the maintainer", () => {
    expect(actions.filter((action) => action.type === "notify")).toHaveLength(1)
  })
})

describe("🙅 When the PR isn't the factory's to QA", () => {
  it("Ignores a branch the factory didn't build", () => {
    const theirs = qaCandidate({ branch: "feature/490-qa-station" })
    expect(dispatch(poll({ qaCandidates: [theirs] }), CONFIG)).toEqual([])
  })

  it("Won't run on a PR opened by someone without access to the repo", () => {
    expect(dispatch(poll({ qaCandidates: [qaCandidate({ author: OUTSIDER })] }), CONFIG)).toEqual([])
  })

  it("Leaves a PR marked agent:blocked alone until the maintainer removes the label", () => {
    expect(dispatch(poll({ qaCandidates: [qaCandidate({ labels: ["agent:blocked"] })] }), CONFIG)).toEqual([])
  })

  it("Leaves a PR alone while another station is working on it", () => {
    const running = [{ station: "ship", subject: { kind: "pr", number: PR.number } as const, agents: 1 }]
    expect(runsIn(dispatch(poll({ qaCandidates: [qaCandidate()], running }), CONFIG))).toEqual([])
  })

  it("Queues the run when the factory is already at its agent cap", () => {
    const running = [{ station: "build", subject: { kind: "issue", number: SPEC } as const, agents: 3 }]
    expect(runsIn(dispatch(poll({ qaCandidates: [qaCandidate()], running }), CONFIG))).toEqual([])
  })
})

describe("🧪 With the QA station in dry run", () => {
  it("Starts nothing, like every polled station in dry run", () => {
    expect(dispatch(poll({ qaCandidates: [qaCandidate()] }), IN_DRY_RUN)).toEqual([])
  })

  it("Escalates nothing either, so a poll can't re-post the same question every 15 minutes", () => {
    // An escalation is a comment plus the `agent:blocked` label that stops
    // the next poll. Dry run drops the label, so posting the comment alone
    // would ask the same question forever.
    expect(dispatch(poll({ qaCandidates: [qaCandidate({ criteria: [] })] }), IN_DRY_RUN)).toEqual([])
    expect(dispatch(poll({ qaCandidates: [qaCandidate({ rounds: 2 })] }), IN_DRY_RUN)).toEqual([])
  })

  it("Marks nothing ready and files no ticket, so a dry run changes no PR", () => {
    const actions = dispatch(qaFinished({ report: FAIL_REPORT }), IN_DRY_RUN)
    expect(readyIn(actions)).toEqual([])
    expect(ticketsIn(actions)).toEqual([])
  })

  it("Posts its report to the tracking issue instead of the PR", () => {
    const actions = dispatch(qaFinished(), IN_DRY_RUN)
    expect(actions).toEqual([
      {
        type: "comment",
        subject: { kind: "issue", number: TRACKING_ISSUE },
        body: expect.stringContaining("**QA verdict:** pass"),
      },
    ])
  })
})

describe("🔒 Whatever QA decides", () => {
  it("Blocks the PR when the station itself failed, rather than leaving the branch silent", () => {
    const actions = dispatch(qaFinished({ outcome: "failed", report: "`claude` exited with code 1." }), CONFIG)
    expect(addedLabels(actions)).toContain("agent:blocked")
    expect(readyIn(actions)).toEqual([])
    expect(ticketsIn(actions)).toEqual([])
  })

  it("Asks the maintainer's question when the station stopped to ask one", () => {
    const actions = dispatch(
      qaFinished({
        outcome: "escalated",
        report: "The test maker credentials aren't in .env.local.",
        questions: [{ question: "Where are the credentials?", recommendation: "Provision the account, then unblock." }],
      }),
      CONFIG,
    )
    expect(commentsIn(actions)[0].body).toContain("Where are the credentials?")
    expect(addedLabels(actions)).toContain("agent:blocked")
  })

  it("Starts nothing at all with the kill switch off", () => {
    const off = { ...poll({ qaCandidates: [qaCandidate()] }), factoryEnabled: false }
    expect(dispatch(off, CONFIG)).toEqual([])
  })
})
