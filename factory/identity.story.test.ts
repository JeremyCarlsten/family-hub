import { describe, expect, it } from "vitest"

import { factorySessionEnv, isFactoryCommit, isFactorySession } from "./identity.mjs"

describe("🏷️ When the factory launcher starts an agent", () => {
  const env = factorySessionEnv()

  it("Marks the session as a factory session, so the merge guardrail hook applies to it", () => {
    expect(isFactorySession(env)).toBe(true)
  })

  it("Leaves the commit author to the maintainer's own git config, so Vercel deploys the agent's branches", () => {
    expect(env).not.toHaveProperty("GIT_AUTHOR_NAME")
    expect(env).not.toHaveProperty("GIT_AUTHOR_EMAIL")
  })

  it("Makes the agent's commits recognisable as factory commits by their committer, so CI can tell them from the maintainer's", () => {
    const madeByAgent = { authorEmail: "jcc.993@gmail.com", committerEmail: env.GIT_COMMITTER_EMAIL }

    expect(isFactoryCommit(madeByAgent)).toBe(true)
  })
})

describe("🧑‍💻 When the maintainer works in their own session", () => {
  it("Is not a factory session, because nothing sets the factory marker", () => {
    expect(isFactorySession({ PATH: "/usr/bin" })).toBe(false)
  })

  it("Doesn't count the maintainer's commits as factory commits", () => {
    expect(isFactoryCommit({ authorEmail: "jcc.993@gmail.com", committerEmail: "noreply@github.com" })).toBe(false)
  })
})
