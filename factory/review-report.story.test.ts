import { describe, expect, it } from "vitest"

import { countRounds, findingsCount, lastUnblockedAt } from "./review-report.mjs"

// The facts the review→fix loop (#484) reads back out of the factory's own
// comments: how many findings a review reported, and how many fix rounds a PR
// has had since the maintainer last unblocked it.

const FIX_MARKER = "🏭 Factory fix station"

const fixComment = (createdAt: string) => ({ body: `Fixed 2, declined 1.\n\n<sub>${FIX_MARKER} · log</sub>`, createdAt })

describe("🔢 Reading a review's findings count", () => {
  it("Reads the count the review states, so the loop knows whether to fix anything", () => {
    const report = "**Findings:** 3 (Standards 2, Spec 1)\n\n## Standards\n…"

    expect(findingsCount(report)).toBe(3)
  })

  it("Reads a clean review as nothing to fix", () => {
    expect(findingsCount("**Findings:** 0\n\n## Standards\n\nNo findings.")).toBe(0)
  })

  it("Says it doesn't know when the review never stated a count, rather than assuming one", () => {
    expect(findingsCount("## Standards\n\nTwo things look wrong.")).toBeNull()
  })

  it("Ignores the words 'findings' elsewhere in the report", () => {
    const report = "**Findings:** 1\n\n## Spec\n\nNo findings. **Findings:** 99 is just prose here."

    expect(findingsCount(report)).toBe(1)
  })
})

describe("🔁 Counting the review→fix rounds a PR has had", () => {
  it("Counts one round per fix the station reported", () => {
    const comments = [fixComment("2026-10-13T10:00:00Z"), fixComment("2026-10-13T11:00:00Z")]

    expect(countRounds(comments, { marker: FIX_MARKER })).toBe(2)
  })

  it("Ignores comments that aren't the fix station's, so a human reply isn't a round", () => {
    const comments = [
      { body: "I'd rather keep that helper inline.", createdAt: "2026-10-13T10:00:00Z" },
      { body: "## Standards\n\n<sub>🏭 Factory review station · log</sub>", createdAt: "2026-10-13T10:30:00Z" },
      fixComment("2026-10-13T11:00:00Z"),
    ]

    expect(countRounds(comments, { marker: FIX_MARKER })).toBe(1)
  })

  it("Starts counting again after the maintainer unblocked the PR, so an answer buys a fresh budget", () => {
    const comments = [fixComment("2026-10-13T10:00:00Z"), fixComment("2026-10-13T12:00:00Z")]

    expect(countRounds(comments, { marker: FIX_MARKER, unblockedAt: "2026-10-13T11:00:00Z" })).toBe(1)
  })

  it("Counts no rounds on a PR the factory has never fixed", () => {
    expect(countRounds([], { marker: FIX_MARKER })).toBe(0)
  })
})

describe("🚧 Finding where the maintainer last unblocked the work", () => {
  const events = [
    { label: "agent:blocked", createdAt: "2026-10-13T09:00:00Z" },
    { label: "agent:in-progress", createdAt: "2026-10-13T10:00:00Z" },
    { label: "agent:blocked", createdAt: "2026-10-13T11:00:00Z" },
  ]

  it("Takes the most recent removal of agent:blocked, ignoring other labels coming off", () => {
    expect(lastUnblockedAt(events, "agent:blocked")).toBe("2026-10-13T11:00:00Z")
  })

  it("Reports no line to count from when the PR has never been blocked", () => {
    expect(lastUnblockedAt([{ label: "enhancement", createdAt: "2026-10-13T09:00:00Z" }], "agent:blocked")).toBeNull()
  })
})
