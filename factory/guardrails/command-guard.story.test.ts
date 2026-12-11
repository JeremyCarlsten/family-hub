import { describe, expect, it } from "vitest"

import { decideShellCommand } from "./command-guard.mjs"

const FACTORY_ENV = { FACTORY_SESSION: "1" }
const MAINTAINER_ENV = {}

describe("🏭 When a factory agent session runs a shell command", () => {
  describe("🛑 Merging a pull request, which only the maintainer may do", () => {
    it("Blocks gh pr merge with a message that names the maintainer as the merger", () => {
      const verdict = decideShellCommand({ command: "gh pr merge 412 --squash", env: FACTORY_ENV })

      expect(verdict).toEqual({ decision: "block", reason: expect.stringMatching(/maintainer/i) })
    })
  })

  describe("🛑 Pushing to master or main, which ship to production", () => {
    it.each([
      "git push origin master",
      "git push origin main",
      "git push origin HEAD:master",
      "git push origin feature/480:refs/heads/master",
      "git push -u origin master",
    ])("Blocks `%s`", (command) => {
      const verdict = decideShellCommand({ command, env: FACTORY_ENV })

      expect(verdict).toEqual({ decision: "block", reason: expect.stringMatching(/master/) })
    })
  })

  describe("🛑 Force-pushing, which rewrites history other work may build on", () => {
    it.each([
      "git push --force origin feature/480",
      "git push -f origin feature/480",
      "git push -uf origin feature/480",
      "git push --force-with-lease origin feature/480",
      "git push --force-with-lease=feature/480:abc123 origin feature/480",
      "git push --force-if-includes --force-with-lease origin feature/480",
      "git push origin +feature/480",
      "git push origin +HEAD:feature/480",
    ])("Blocks `%s`", (command) => {
      const verdict = decideShellCommand({ command, env: FACTORY_ENV })

      expect(verdict).toEqual({ decision: "block", reason: expect.stringMatching(/force/i) })
    })
  })

  describe("🧩 Commands that reach master or merge without saying so plainly", () => {
    it.each([
      ["a chained command", "pnpm test && git push origin master"],
      ["a git global option before push", "git -C ../worktree -c push.default=current push origin master"],
      ["an env-var prefix", "GIT_TRACE=1 git push origin master"],
      ["a quoted refspec", "git push origin 'HEAD:master'"],
      ["a push option with a value", "git push -o ci.skip origin master"],
      ["deleting master", "git push origin --delete master"],
      ["deleting master with an empty source", "git push origin :master"],
      ["pushing every branch", "git push --all origin"],
      ["mirroring the repo", "git push --mirror origin"],
      ["the REST merge endpoint", "gh api -X PUT repos/JeremyCarlsten/GridfinityStudio/pulls/412/merge"],
      ["the GraphQL merge mutation", "gh api graphql -f query='mutation { mergePullRequest(input: {}) { clientMutationId } }'"],
      ["a wildcard refspec that covers master", "git push origin 'refs/heads/*:refs/heads/*'"],
      ["a push inside bash -c", "bash -c 'git push origin master'"],
      ["a push inside sh -c", "sh -c \"cd .. && git push --force origin feature/480\""],
      ["a merge inside eval", "eval 'gh pr merge 412'"],
      ["a push behind env", "env GIT_TRACE=1 git push origin master"],
      ["a push behind command", "command git push origin master"],
    ])("Blocks %s: `%s`", (_label, command) => {
      expect(decideShellCommand({ command, env: FACTORY_ENV }).decision).toBe("block")
    })
  })

  describe("🪟 Commands run through Claude Code's PowerShell tool on Windows", () => {
    it.each([
      "git push origin master; if ($?) { Write-Output pushed }",
      "& 'C:\\Program Files\\Git\\cmd\\git.exe' push --force origin feature/480",
      "gh.exe pr merge 412 --squash",
    ])("Blocks `%s`", (command) => {
      expect(decideShellCommand({ command, env: FACTORY_ENV }).decision).toBe("block")
    })

    it("Allows a work-branch push followed by a status check", () => {
      expect(
        decideShellCommand({ command: "git push -u origin feature/480; git status", env: FACTORY_ENV }),
      ).toEqual({ decision: "allow" })
    })
  })

  describe("🌿 A push that names no destination, which goes to the current branch", () => {
    it.each(["git push", "git push origin", "git push -u origin HEAD"])(
      "Blocks `%s` while master is checked out",
      (command) => {
        expect(decideShellCommand({ command, env: FACTORY_ENV, currentBranch: "master" }).decision).toBe("block")
      },
    )

    it.each(["git push", "git push origin", "git push -u origin HEAD"])(
      "Allows `%s` from a work branch",
      (command) => {
        expect(decideShellCommand({ command, env: FACTORY_ENV, currentBranch: "feature/480" })).toEqual({
          decision: "allow",
        })
      },
    )

    it("Blocks it when the current branch can't be determined, so an unknown checkout never reaches master", () => {
      expect(decideShellCommand({ command: "git push", env: FACTORY_ENV }).decision).toBe("block")
    })
  })

  describe("✅ Ordinary work that keeps the factory moving", () => {
    it.each([
      "git push origin feature/480-merge-guardrails",
      "git push -u origin feature/480-merge-guardrails",
      "git push --set-upstream origin HEAD:feature/480",
      "git push origin feature/master-plan",
      "git status && git log --oneline -5",
      "gh pr create --base master --title 'Merge guardrails' --body-file body.md",
      "gh pr view 480 --json mergeable",
      "git push origin 'refs/heads/feature/*:refs/heads/feature/*'",
      "bash -c 'git push origin feature/480'",
      "git.exe push origin feature/480",
      "echo 'remember: never git push --force'",
    ])("Allows `%s`", (command) => {
      expect(decideShellCommand({ command, env: FACTORY_ENV })).toEqual({ decision: "allow" })
    })
  })
})

describe("🧑‍💻 When the maintainer's own interactive session runs a shell command", () => {
  it.each(["gh pr merge 412 --squash", "git push origin master", "git push --force-with-lease origin feature/480"])(
    "Allows `%s`, because the guardrails exist to keep merge authority with the maintainer",
    (command) => {
      expect(decideShellCommand({ command, env: MAINTAINER_ENV, currentBranch: "master" })).toEqual({
        decision: "allow",
      })
    },
  )

  it.each(["0", "", "true"])("Treats FACTORY_SESSION=%j as not a factory session; only \"1\" marks one", (value) => {
    expect(decideShellCommand({ command: "git push origin master", env: { FACTORY_SESSION: value } })).toEqual({
      decision: "allow",
    })
  })
})
