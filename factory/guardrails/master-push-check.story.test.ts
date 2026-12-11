import { describe, expect, it } from "vitest"

import { FACTORY_GIT_IDENTITY } from "../identity.mjs"
import { checkMasterPush } from "./master-push-check.mjs"

const MAINTAINER = "jcc.993@gmail.com"
const FACTORY = FACTORY_GIT_IDENTITY.email
const GITHUB = "noreply@github.com"

/**
 * One commit on master's first-parent line, as the CI wrapper reads it.
 */
function commit(overrides: Partial<Parameters<typeof checkMasterPush>[0][number]> = {}) {
  return {
    sha: "a1b2c3d",
    subject: "Add merge guardrails (#480)",
    authorEmail: MAINTAINER,
    committerEmail: GITHUB,
    mergedPullRequest: 480,
    ...overrides,
  }
}

describe("🚦 When commits land on master", () => {
  describe("✅ Work the maintainer merged through a pull request", () => {
    it("Passes a squash merge of the maintainer's own PR", () => {
      expect(checkMasterPush([commit()])).toEqual([])
    })

    it("Passes a squash merge of a factory PR, where GitHub keeps the bot as author and becomes the committer", () => {
      const squashedFactoryPr = commit({ authorEmail: FACTORY, committerEmail: GITHUB, mergedPullRequest: 512 })

      expect(checkMasterPush([squashedFactoryPr])).toEqual([])
    })

    it("Passes a rebase merge of a factory PR, where GitHub re-commits each bot commit onto master", () => {
      const rebased = [
        commit({ sha: "1111111", authorEmail: FACTORY, committerEmail: GITHUB, mergedPullRequest: 512 }),
        commit({ sha: "2222222", authorEmail: FACTORY, committerEmail: GITHUB, mergedPullRequest: 512 }),
      ]

      expect(checkMasterPush(rebased)).toEqual([])
    })

    it("Passes a merge commit of a factory PR, because the bot's commits sit behind the merge, off master's first-parent line", () => {
      const mergeCommit = commit({ authorEmail: MAINTAINER, committerEmail: GITHUB, mergedPullRequest: 512 })

      expect(checkMasterPush([mergeCommit])).toEqual([])
    })

    it("Passes the maintainer's own direct pushes, which the guardrails never restrict", () => {
      const direct = commit({ authorEmail: MAINTAINER, committerEmail: MAINTAINER, mergedPullRequest: null })

      expect(checkMasterPush([direct])).toEqual([])
    })
  })

  describe("🛑 Factory work that reached master without a PR merge", () => {
    it("Fails a commit the factory pushed straight to master, naming the commit", () => {
      const pushed = commit({
        sha: "deadbee",
        subject: "Fix CI",
        authorEmail: FACTORY,
        committerEmail: FACTORY,
        mergedPullRequest: null,
      })

      expect(checkMasterPush([commit(), pushed])).toEqual([
        { sha: "deadbee", subject: "Fix CI", reason: expect.stringMatching(/directly/) },
      ])
    })

    it("Fails a factory-committed merge commit, because the merge itself has to be the maintainer's", () => {
      const factoryMerge = commit({ authorEmail: MAINTAINER, committerEmail: FACTORY, mergedPullRequest: 512 })

      expect(checkMasterPush([factoryMerge])).not.toEqual([])
    })

    it("Fails a factory commit GitHub wrote without a merged PR behind it, such as an API write to master", () => {
      const apiWrite = commit({ authorEmail: FACTORY, committerEmail: GITHUB, mergedPullRequest: null })

      expect(checkMasterPush([apiWrite])).not.toEqual([])
    })

    it("Recognises the factory identity regardless of email case", () => {
      const shouting = commit({ authorEmail: FACTORY.toUpperCase(), committerEmail: FACTORY, mergedPullRequest: null })

      expect(checkMasterPush([shouting])).not.toEqual([])
    })
  })

  describe("🫙 Edge cases", () => {
    it("Passes a push that introduces no commits, such as a branch reset to an existing commit", () => {
      expect(checkMasterPush([])).toEqual([])
    })
  })
})
