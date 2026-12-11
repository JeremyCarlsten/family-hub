import { describe, expect, it } from "vitest"

import { hasRepoAccess, isReviewer, isTrusted } from "./trust.mjs"

// Who the factory acts on the word of. The fix station turns a review comment
// into a work order for an unattended agent, so this is a security boundary,
// not a nicety: trust is the account, never what the text says it is.

const CONFIG = { botActors: ["github-actions[bot]", "gridfinity-factory[bot]"] }

describe("🔐 Deciding whether the factory can act on what an account wrote", () => {
  it.each(["OWNER", "MEMBER", "COLLABORATOR"])("Trusts %s, who can write to the repo anyway", (association) => {
    expect(isTrusted({ login: "someone", association }, CONFIG)).toBe(true)
  })

  it.each(["NONE", "CONTRIBUTOR", "FIRST_TIME_CONTRIBUTOR", "MANNEQUIN"])(
    "Doesn't trust %s, who has no access to the repo",
    (association) => {
      expect(isTrusted({ login: "drive-by", association }, CONFIG)).toBe(false)
    },
  )

  it("Trusts the identities the factory posts as, whatever association GitHub gives them", () => {
    expect(isTrusted({ login: "github-actions[bot]", association: "NONE" }, CONFIG)).toBe(true)
  })

  it("Doesn't trust a bot the factory isn't", () => {
    expect(isTrusted({ login: "dependabot[bot]", association: "NONE" }, CONFIG)).toBe(false)
  })

  it("Doesn't trust an account whose name merely looks like the factory's", () => {
    expect(isTrusted({ login: "github-actions", association: "NONE" }, CONFIG)).toBe(false)
    expect(isTrusted({ login: "gridfinity-factory[bot] ", association: "NONE" }, CONFIG)).toBe(false)
  })
})

describe("🔐 Deciding whether a review comment on a factory PR gets answered", () => {
  const WITH_REVIEWERS = { ...CONFIG, ship: { reviewers: ["cursor[bot]"] } }

  it("Answers the review bot the maintainer installed, which has no repo access of its own", () => {
    expect(isReviewer({ login: "cursor[bot]", association: "NONE" }, WITH_REVIEWERS)).toBe(true)
  })

  it("Answers the maintainer's own review comments", () => {
    expect(isReviewer({ login: "JeremyCarlsten", association: "OWNER" }, WITH_REVIEWERS)).toBe(true)
  })

  it("Ignores a drive-by comment on a factory PR, which would otherwise be an agent's work order", () => {
    expect(isReviewer({ login: "passer-by", association: "NONE" }, WITH_REVIEWERS)).toBe(false)
  })

  it("Ignores every bot reviewer until one is configured, so the list is a decision not a default", () => {
    expect(isReviewer({ login: "cursor[bot]", association: "NONE" }, CONFIG)).toBe(false)
  })
})

describe("🔐 Repo access on its own", () => {
  it("Is what the review station uses to keep outsiders' comments out of a prompt", () => {
    expect(hasRepoAccess("OWNER")).toBe(true)
    expect(hasRepoAccess("NONE")).toBe(false)
  })
})
