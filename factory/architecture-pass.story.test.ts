import { describe, expect, it } from "vitest"

import { architectureBranch, branchPlan, forbiddenPaths, parseArchitectureResult, pastPassesDigest } from "./architecture-pass.mjs"

// The daily architecture pass: what it may change, how its verdict is read,
// and what it's told about earlier passes before it picks.

describe("🚧 What an architecture pass may change", () => {
  it("Lets a refactor of app code through", () => {
    expect(forbiddenPaths(["src/lib/estimate/index.ts", "backend/app/bin_split.py", "GLOSSARY.md"])).toEqual([])
  })

  it("Refuses workflows, agent configuration and the factory itself", () => {
    const paths = [".github/workflows/ci.yml", ".claude/settings.json", ".mcp.json", "factory/dispatcher.mjs"]

    expect(forbiddenPaths(paths)).toEqual(paths)
  })

  it("Refuses lockfiles and env files anywhere, since the agent can't install or hold secrets", () => {
    expect(forbiddenPaths(["package-lock.json", "pnpm-lock.yaml", "backend/.env", ".env.local"])).toEqual([
      "package-lock.json",
      "pnpm-lock.yaml",
      "backend/.env",
      ".env.local",
    ])
  })

  it("Isn't fooled by a leading ./", () => {
    expect(forbiddenPaths(["./.github/workflows/x.yml"])).toEqual(["./.github/workflows/x.yml"])
  })
})

describe("📜 Reading the agent's verdict", () => {
  it("Reads a title and body as a PR to open", () => {
    const result = parseArchitectureResult("TITLE: Deepen the bin footprint module\n\n## Summary\nOne interface now.")

    expect(result).toEqual({ kind: "pr", title: "Deepen the bin footprint module", body: "## Summary\nOne interface now." })
  })

  it("Reads a skip with its reason", () => {
    expect(parseArchitectureResult("SKIP: every candidate repeats a rejected pass")).toEqual({
      kind: "skip",
      reason: "every candidate repeats a rejected pass",
    })
  })

  it("Reads a block with its reason, so a run that couldn't do its job fails instead of looking like a quiet day", () => {
    expect(parseArchitectureResult("BLOCKED: all 243 vitest files fail before running")).toEqual({
      kind: "blocked",
      reason: "all 243 vitest files fail before running",
    })
  })

  it("Treats anything it can't read as blocked: a confused run never opens a PR, and never passes for a quiet day", () => {
    expect(parseArchitectureResult("Here's what I did...").kind).toBe("blocked")
    expect(parseArchitectureResult("TITLE: Something").kind).toBe("blocked")
    expect(parseArchitectureResult("").kind).toBe("blocked")
  })
})

describe("🌿 Naming the pass's branch", () => {
  it("Puts it under the factory prefix, dated and numbered by run", () => {
    expect(architectureBranch(new Date("2026-12-02T08:17:00Z"), 123)).toBe("factory/architecture-2026-12-02-123")
  })
})

describe("🔁 Re-running the PR job", () => {
  it("Pushes a branch that isn't on the remote yet", () => {
    expect(branchPlan({ remoteTree: null, localTree: "abc" })).toBe("push")
  })

  it("Reuses the branch an earlier attempt of the same run pushed with the same change", () => {
    expect(branchPlan({ remoteTree: "abc", localTree: "abc" })).toBe("reuse")
  })

  it("Calls a different change on the same branch name a conflict, rather than pushing over it", () => {
    expect(branchPlan({ remoteTree: "abc", localTree: "def" })).toBe("conflict")
  })
})

describe("🗂️ Telling the agent about earlier passes", () => {
  it("Says so when there are none", () => {
    expect(pastPassesDigest([])).toBe("(no earlier architecture passes)")
  })

  it("Marks each pass merged, open or rejected, and quotes why a rejected one was closed", () => {
    const digest = pastPassesDigest([
      { number: 1, title: "A", state: "MERGED", mergedAt: "2026-12-01T00:00:00Z" },
      { number: 2, title: "B", state: "OPEN" },
      {
        number: 3,
        title: "C",
        state: "CLOSED",
        mergedAt: null,
        comments: [{ author: { login: "maintainer" }, body: "Not this — the seam belongs\nin the planner." }],
      },
    ])

    expect(digest).toContain("#1 A [merged]")
    expect(digest).toContain("#2 B [open]")
    expect(digest).toContain("#3 C [closed without merging (rejected)]")
    expect(digest).toContain("Last comment (maintainer): Not this — the seam belongs in the planner.")
  })
})
