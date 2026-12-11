import { describe, expect, it } from "vitest"

import { dispatch } from "./dispatcher.mjs"

const TRACKING_ISSUE = 900
const PR = { kind: "pr", number: 497 } as const

function factoryConfig({ reviewDryRun }: { reviewDryRun: boolean }) {
  return {
    trackingIssue: TRACKING_ISSUE,
    botActors: ["github-actions[bot]", "gridfinity-factory[bot]"],
    labels: { inProgress: "agent:in-progress", blocked: "agent:blocked" },
    stations: {
      review: { triggerLabel: "agent:review", dryRun: reviewDryRun },
    },
  }
}

const LIVE = factoryConfig({ reviewDryRun: false })
const DRY_RUN = factoryConfig({ reviewDryRun: true })

const MAINTAINER = { login: "JeremyCarlsten", association: "OWNER" }

function reviewLabelAdded({ by = "JeremyCarlsten", factoryEnabled = true, openedBy = MAINTAINER } = {}) {
  return {
    factoryEnabled,
    trigger: { type: "label-added", label: "agent:review", actor: by, subject: PR, subjectAuthor: openedBy },
  } as const
}

function reviewFinished({
  outcome,
  report,
  factoryEnabled = true,
}: {
  outcome: "succeeded" | "failed"
  report: string
  factoryEnabled?: boolean
}) {
  return {
    factoryEnabled,
    trigger: {
      type: "station-finished",
      station: "review",
      subject: PR,
      outcome,
      report,
      runUrl: "https://github.com/o/r/actions/runs/1",
    },
  } as const
}

const commentsIn = (actions: { type: string }[]) => actions.filter((action) => action.type === "comment")
const labelChangesIn = (actions: { type: string }[]) =>
  actions.filter((action) => action.type === "add-label" || action.type === "remove-label")

describe("🏭 When the maintainer labels a PR agent:review", () => {
  describe("🟢 With the factory on and the review station live", () => {
    const actions = dispatch(reviewLabelAdded(), LIVE)

    it("Runs the review station on that PR", () => {
      expect(actions).toContainEqual({ type: "run-station", station: "review", subject: PR })
    })

    it("Swaps agent:review for agent:in-progress, so the PR shows the factory is working on it", () => {
      expect(actions).toContainEqual({ type: "remove-label", subject: PR, label: "agent:review" })
      expect(actions).toContainEqual({ type: "add-label", subject: PR, label: "agent:in-progress" })
    })
  })

  describe("🛑 With the kill switch (FACTORY_ENABLED) off", () => {
    it("Does nothing at all: no agent run, no labels, no comments", () => {
      expect(dispatch(reviewLabelAdded({ factoryEnabled: false }), LIVE)).toEqual([])
    })
  })

  describe("🧪 With the review station in dry run", () => {
    const actions = dispatch(reviewLabelAdded(), DRY_RUN)

    it("Still runs the review, so the maintainer can judge its output", () => {
      expect(actions).toContainEqual({ type: "run-station", station: "review", subject: PR })
    })

    it("Changes no labels on the PR", () => {
      expect(labelChangesIn(actions)).toEqual([])
    })
  })

  describe("🔁 When the label was added by the factory's own bot", () => {
    it.each(["github-actions[bot]", "gridfinity-factory[bot]"])(
      "Ignores a label change by %s, so the factory can't trigger itself in a loop",
      (bot) => {
        expect(dispatch(reviewLabelAdded({ by: bot }), LIVE)).toEqual([])
      },
    )
  })

  describe("🤖 When the PR wasn't opened by someone with access to the repo", () => {
    it("Doesn't run on a Dependabot PR, so upstream package code never runs next to the factory's credentials", () => {
      const dependabot = { login: "dependabot[bot]", association: "NONE" }

      expect(dispatch(reviewLabelAdded({ openedBy: dependabot }), LIVE)).toEqual([])
    })

    it("Still runs on a PR a collaborator opened", () => {
      const collaborator = { login: "helper", association: "COLLABORATOR" }

      expect(dispatch(reviewLabelAdded({ openedBy: collaborator }), LIVE)).toContainEqual({
        type: "run-station",
        station: "review",
        subject: PR,
      })
    })

    it("Still runs on a PR the factory's own bot opened", () => {
      const factoryBot = { login: "gridfinity-factory[bot]", association: "NONE" }

      expect(dispatch(reviewLabelAdded({ openedBy: factoryBot }), LIVE)).toContainEqual({
        type: "run-station",
        station: "review",
        subject: PR,
      })
    })
  })

  describe("🏷️ Labels that aren't a station trigger", () => {
    it("Ignores a non-trigger label, so ordinary labelling never starts an agent", () => {
      const snapshot = {
        factoryEnabled: true,
        trigger: { type: "label-added", label: "enhancement", actor: "JeremyCarlsten", subject: PR, subjectAuthor: MAINTAINER },
      } as const

      expect(dispatch(snapshot, LIVE)).toEqual([])
    })
  })
})

describe("📝 When the review station finishes", () => {
  describe("🟢 Live, after a successful review", () => {
    const actions = dispatch(reviewFinished({ outcome: "succeeded", report: "## Standards\nAll good." }), LIVE)

    it("Posts the review on the PR it reviewed", () => {
      expect(commentsIn(actions)).toEqual([
        { type: "comment", subject: PR, body: expect.stringContaining("## Standards\nAll good.") },
      ])
    })

    it("Clears agent:in-progress", () => {
      expect(actions).toContainEqual({ type: "remove-label", subject: PR, label: "agent:in-progress" })
    })
  })

  describe("🟥 Live, after the review run failed", () => {
    const actions = dispatch(reviewFinished({ outcome: "failed", report: "Claude Code exited 1" }), LIVE)

    it("Marks the PR agent:blocked and explains why on the PR, so the failure reaches the maintainer", () => {
      expect(actions).toContainEqual({ type: "add-label", subject: PR, label: "agent:blocked" })
      expect(commentsIn(actions)).toEqual([
        { type: "comment", subject: PR, body: expect.stringContaining("Claude Code exited 1") },
      ])
    })
  })

  describe("🧪 In dry run", () => {
    it.each(["succeeded", "failed"] as const)(
      "Posts the %s review to the tracking issue instead of the PR, naming the PR it was for",
      (outcome) => {
        const actions = dispatch(reviewFinished({ outcome, report: "the report" }), DRY_RUN)

        expect(commentsIn(actions)).toEqual([
          {
            type: "comment",
            subject: { kind: "issue", number: TRACKING_ISSUE },
            body: expect.stringMatching(/dry run[\s\S]*#497[\s\S]*the report/i),
          },
        ])
      },
    )

    it.each(["succeeded", "failed"] as const)("Changes no labels after a %s review", (outcome) => {
      expect(labelChangesIn(dispatch(reviewFinished({ outcome, report: "r" }), DRY_RUN))).toEqual([])
    })
  })

  describe("❓ For a station the config doesn't know", () => {
    it("Does nothing rather than failing, so a misnamed station can't act on its own", () => {
      const snapshot = reviewFinished({ outcome: "succeeded", report: "r" })

      expect(dispatch({ ...snapshot, trigger: { ...snapshot.trigger, station: "deploy" } }, LIVE)).toEqual([])
    })
  })

  describe("🛑 When the kill switch was turned off while the review ran", () => {
    it("Still posts the result and clears its labels, since reporting starts no agent", () => {
      const actions = dispatch(reviewFinished({ outcome: "succeeded", report: "r", factoryEnabled: false }), LIVE)

      expect(commentsIn(actions)).toHaveLength(1)
      expect(actions).toContainEqual({ type: "remove-label", subject: PR, label: "agent:in-progress" })
    })
  })
})

describe("🔒 Whatever the snapshot", () => {
  it("Never decides to merge anything, because only the maintainer merges", () => {
    const snapshots = [
      reviewLabelAdded(),
      reviewFinished({ outcome: "succeeded", report: "r" }),
      reviewFinished({ outcome: "failed", report: "r" }),
    ]
    const actionTypes = snapshots.flatMap((snapshot) =>
      [LIVE, DRY_RUN].flatMap((config) => dispatch(snapshot, config).map((action) => action.type)),
    )

    expect(actionTypes.length).toBeGreaterThan(0)
    expect(actionTypes.every((type) => ["run-station", "add-label", "remove-label", "comment", "notify"].includes(type))).toBe(true)
  })
})
