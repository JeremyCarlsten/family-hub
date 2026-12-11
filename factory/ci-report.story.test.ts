import { describe, expect, it } from "vitest"

import { ciVerdict } from "./ci-report.mjs"
import { countRounds } from "./review-report.mjs"

// Stories for reading a CI-fix station's report back (#485). The verdict line
// is the one bit of the report the factory acts on: whether to re-run the
// jobs, and whether this round spent the branch's one re-run. A report that
// doesn't state it is read as "didn't say", which stops the round rather than
// re-running on a guess.

const MARKER = "🏭 Factory ci-fix station"

describe("🏷️ Reading a CI-fix station's verdict", () => {
  it("Reads a fixed branch from the line the station states first", () => {
    expect(ciVerdict("**CI verdict:** fixed\n\nAdded the missing prop.")).toBe("fixed")
  })

  it("Reads a failure the station blamed on infrastructure", () => {
    expect(ciVerdict("**CI verdict:** infra\n\nThe runner couldn't reach the registry.")).toBe("infra")
  })

  it("Doesn't mind the case the station wrote it in", () => {
    expect(ciVerdict("**CI Verdict:** Infra")).toBe("infra")
  })

  it("Says nothing when the report never stated a verdict", () => {
    expect(ciVerdict("I read the logs and had a think about it.")).toBe(null)
  })

  it("Says nothing for a verdict it doesn't know, rather than treating it as one it does", () => {
    expect(ciVerdict("**CI verdict:** maybe?")).toBe(null)
  })

  it("Ignores the word in prose, so only the stated line counts", () => {
    expect(ciVerdict("The CI verdict: fixed, I'd say, but see below.")).toBe(null)
  })
})

describe("🔢 Counting what the earlier rounds did", () => {
  const comments = [
    { body: `**CI verdict:** infra\n\nFlaky.\n\n<sub>${MARKER}</sub>`, createdAt: "2026-10-16T09:00:00Z" },
    { body: `**CI verdict:** fixed\n\nTypecheck.\n\n<sub>${MARKER}</sub>`, createdAt: "2026-10-16T10:00:00Z" },
    { body: "Looks good to me", createdAt: "2026-10-16T11:00:00Z" },
  ]
  const reruns = (from: typeof comments, unblockedAt: string | null = null) =>
    countRounds(from, { marker: MARKER, unblockedAt, where: (body) => ciVerdict(body) === "infra" })

  it("Counts every round the station has reported", () => {
    expect(countRounds(comments, { marker: MARKER })).toBe(2)
  })

  it("Counts only the rounds that asked for a re-run", () => {
    expect(reruns(comments)).toBe(1)
  })

  it("Starts again from the maintainer's last unblock, like every other round count", () => {
    expect(reruns(comments, "2026-10-16T09:30:00Z")).toBe(0)
  })
})
