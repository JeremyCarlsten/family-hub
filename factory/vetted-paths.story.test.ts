import { existsSync, readFileSync } from "node:fs"
import { dirname, relative, resolve } from "node:path"

import { describe, expect, it } from "vitest"

import { VETTED_PATHS } from "./local/worktree.mjs"

// The fix station won't run an agent in a branch that differs from master in
// VETTED_PATHS, because an agent working in a worktree obeys that branch's
// hooks and runs that branch's copy of the code behind them (#484).
//
// The set names `factory/guardrails` and `factory/identity.mjs` rather than
// all of `factory/`, so that a PR building the factory can still be fixed
// automatically. These stories are what makes that safe: they follow the hook
// command's own imports, so guarded code moving out of the set fails here
// instead of quietly leaving the guard behind.

const repoRoot = resolve(import.meta.dirname, "..")

const posix = (path: string) => path.replaceAll("\\", "/")

const isVetted = (repoRelativePath: string) =>
  VETTED_PATHS.some((vetted) => repoRelativePath === vetted || repoRelativePath.startsWith(`${vetted}/`))

/** The scripts the project's hooks run, from the settings Claude Code loads in the worktree. */
function hookEntryPoints(): string[] {
  const settings = JSON.parse(readFileSync(resolve(repoRoot, ".claude/settings.json"), "utf8"))
  const commands: string[] = Object.values(settings.hooks ?? {}).flatMap((matchers) =>
    (matchers as { hooks?: { command?: string }[] }[]).flatMap((matcher) =>
      (matcher.hooks ?? []).map((hook) => hook.command ?? ""),
    ),
  )
  return commands.flatMap((command) => [...command.matchAll(/\$CLAUDE_PROJECT_DIR\/([^\s"']+)/g)].map((match) => match[1]))
}

/** Every file reachable from `entry` through relative imports, repo-relative. */
function importedFiles(entry: string): string[] {
  const seen = new Set<string>()
  const queue = [resolve(repoRoot, entry)]

  while (queue.length > 0) {
    const file = queue.shift() as string
    const repoRelative = posix(relative(repoRoot, file))
    if (seen.has(repoRelative) || !existsSync(file)) continue
    seen.add(repoRelative)

    const source = readFileSync(file, "utf8")
    for (const match of source.matchAll(/^import\s[\s\S]*?from\s+"(\.[^"]+)"/gm)) {
      queue.push(resolve(dirname(file), match[1]))
    }
  }
  return [...seen]
}

describe("🔐 The paths the fix station won't let a branch bring its own copy of", () => {
  const entryPoints = hookEntryPoints()

  it("Finds the hook scripts the project's settings run, so this suite can't pass by testing nothing", () => {
    expect(entryPoints).not.toEqual([])
    expect(entryPoints.every((entry) => existsSync(resolve(repoRoot, entry)))).toBe(true)
  })

  it.each(entryPoints)("Covers %s, which a hook runs out of the worktree with no model decision", (entry) => {
    expect(isVetted(posix(entry))).toBe(true)
  })

  it("Covers everything those scripts import, so the guarded set can't drift away from the code", () => {
    const reachable = entryPoints.flatMap((entry) => importedFiles(entry))
    const unguarded = reachable.filter((file) => !isVetted(file))

    expect(unguarded).toEqual([])
    // The walk really walked: the hook imports the guardrail and the identity it checks.
    expect(reachable).toContain("factory/identity.mjs")
    expect(reachable.length).toBeGreaterThan(1)
  })

  it("Leaves the station runners out, since they run from the orchestrator's clone and not the worktree", () => {
    expect(isVetted("factory/local/run-fix.mjs")).toBe(false)
    expect(isVetted("factory/dispatcher.mjs")).toBe(false)
  })

  it("Still covers the agent configuration a branch could otherwise bring", () => {
    expect(isVetted(".claude/settings.json")).toBe(true)
    expect(isVetted(".claude/skills/run-app/SKILL.md")).toBe(true)
    expect(isVetted(".mcp.json")).toBe(true)
  })
})
