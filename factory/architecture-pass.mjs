// @ts-check

/**
 * The daily architecture pass (.github/workflows/architecture-pass.yml): an
 * agent picks the top deepening opportunity in the codebase, makes it, and the
 * workflow opens it as a PR for the maintainer. This module holds the pass's
 * rules, kept out of the workflow so they're tested
 * (`architecture-pass.story.test.ts`).
 */

/** The label every architecture-pass PR carries: how the pass finds its own history and its open PR. */
export const ARCHITECTURE_LABEL = "architecture"

/**
 * Paths an architecture pass never changes. The agent's settings deny edits
 * to them too, and the PR job checks the patch against this list before it
 * touches the token that can push: that job is the one that has to be right.
 *
 * - `.github/`: a patch that edits a workflow would run with that workflow's
 *   secrets once it's on a branch.
 * - `.claude/`, `.mcp.json`: agent configuration every later factory station
 *   obeys in a worktree of this branch.
 * - `factory/`: the automation that runs this pass. Restructuring it is the
 *   maintainer's call, not something the factory does to itself overnight.
 * - lockfiles: the agent can't install anything, so a lockfile change is
 *   something it shouldn't have been able to make.
 * - `.env*`: secrets.
 */
const FORBIDDEN = Object.freeze([
  { prefix: ".github/" },
  { prefix: ".claude/" },
  { prefix: "factory/" },
  { exact: ".mcp.json" },
  { exact: "package-lock.json" },
  { exact: "pnpm-lock.yaml" },
  { exact: "factory/package-lock.json" },
  { basenamePrefix: ".env" },
])

/**
 * The paths in a patch the pass isn't allowed to change.
 *
 * @param {readonly string[]} paths repo-relative, forward slashes
 * @returns {string[]}
 */
export function forbiddenPaths(paths) {
  return paths.filter((path) => {
    const normalised = path.replace(/^\.\//, "")
    const basename = normalised.split("/").at(-1) ?? normalised
    return FORBIDDEN.some(
      (rule) =>
        ("prefix" in rule && rule.prefix && normalised.startsWith(rule.prefix)) ||
        ("exact" in rule && rule.exact === normalised) ||
        ("basenamePrefix" in rule && rule.basenamePrefix && basename.startsWith(rule.basenamePrefix)),
    )
  })
}

/**
 * @typedef {{ kind: "pr", title: string, body: string }} PrResult
 * @typedef {{ kind: "skip", reason: string }} SkipResult
 * @typedef {{ kind: "blocked", reason: string }} BlockedResult
 */

/**
 * Reads the agent's verdict. The first line says what happened:
 *
 * - `TITLE: <pr title>` followed by the PR body: a change to open as a PR.
 * - `SKIP: <reason>`: nothing qualified today. A fine result; the run stays
 *   green.
 * - `BLOCKED: <reason>`: a candidate qualified but something outside the
 *   agent stopped it (the checks couldn't run, a tool was missing). The run
 *   fails, so the pass going quietly dark shows up as red.
 *
 * Anything unreadable counts as blocked: a confused run never opens a PR, and
 * never passes for a quiet day either.
 *
 * @param {string} text
 * @returns {PrResult | SkipResult | BlockedResult}
 */
export function parseArchitectureResult(text) {
  const trimmed = text.trim()
  const [firstLine = "", ...rest] = trimmed.split(/\r?\n/)
  const verdict = firstLine.match(/^(SKIP|BLOCKED):\s*(.*)$/i)
  if (verdict) {
    const kind = verdict[1].toUpperCase() === "SKIP" ? "skip" : "blocked"
    return { kind, reason: verdict[2].trim() || "(no reason given)" }
  }

  const title = firstLine.match(/^TITLE:\s*(.+)$/i)?.[1].trim()
  const body = rest.join("\n").trim()
  if (!title) {
    return { kind: "blocked", reason: `The agent's result didn't start with TITLE:, SKIP: or BLOCKED: (got "${firstLine.slice(0, 80)}").` }
  }
  if (!body) return { kind: "blocked", reason: "The agent gave a PR title but no body." }
  return { kind: "pr", title: title.slice(0, 120), body }
}

/**
 * The branch a pass's PR is opened from. Under the factory's `factory/`
 * prefix, so the local CI-fix and Ship stations treat it as the factory's own
 * PR; dated and run-numbered, so a manual re-run the same day doesn't collide.
 *
 * @param {Date} date
 * @param {string | number} runId
 * @param {string} [branchPrefix]
 */
export function architectureBranch(date, runId, branchPrefix = "factory/") {
  return `${branchPrefix}architecture-${date.toISOString().slice(0, 10)}-${runId}`
}

/**
 * @typedef {{
 *   number: number,
 *   title: string,
 *   state: string,
 *   mergedAt?: string | null,
 *   closedAt?: string | null,
 *   comments?: readonly { author?: { login?: string } | null, body: string }[],
 * }} PastPass
 */

/**
 * What earlier passes did, for the agent to read before it picks: merged ones
 * it shouldn't redo, open ones it shouldn't duplicate, and closed-unmerged
 * ones it shouldn't re-suggest, with the last thing said on them, which is
 * usually why.
 *
 * @param {readonly PastPass[]} prs
 * @returns {string}
 */
export function pastPassesDigest(prs) {
  if (prs.length === 0) return "(no earlier architecture passes)"
  return prs
    .map((pr) => {
      const outcome = pr.mergedAt ? "merged" : pr.state === "OPEN" ? "open" : "closed without merging (rejected)"
      const lines = [`- #${pr.number} ${pr.title} [${outcome}]`]
      if (!pr.mergedAt && pr.state !== "OPEN") {
        const last = pr.comments?.at(-1)
        if (last?.body.trim()) {
          const said = last.body.trim().replace(/\s+/g, " ").slice(0, 400)
          lines.push(`  Last comment (${last.author?.login ?? "unknown"}): ${said}`)
        }
      }
      return lines.join("\n")
    })
    .join("\n")
}

/**
 * What the PR job does about the branch, given what's already on the remote.
 * Re-running a failed job keeps the run id, so the branch name repeats, and an
 * earlier attempt may have pushed it already. The same change (same tree)
 * pushed again is reused rather than pushed over; a different change on that
 * name is a conflict, since the PR job never force-pushes.
 *
 * @param {{ remoteTree: string | null, localTree: string }} trees
 * @returns {"push" | "reuse" | "conflict"}
 */
export function branchPlan({ remoteTree, localTree }) {
  if (remoteTree === null) return "push"
  return remoteTree === localTree ? "reuse" : "conflict"
}
