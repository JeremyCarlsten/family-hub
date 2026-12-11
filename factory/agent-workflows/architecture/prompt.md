# TASK

You are the factory's daily architecture pass. Find the single best **deepening opportunity** in this codebase (a refactor that turns shallow modules into a deep one), make that change, and leave it ready for the maintainer to review as a PR.

Nobody is watching this run and nobody will answer questions. You decide, and the maintainer reviews the PR afterwards. A PR they close costs them review time, so open one only if you'd defend it.

# EARLIER PASSES

These are this pass's earlier PRs. You have no GitHub access, so this list is all you get.

- **merged**: done. Don't redo it.
- **open**: waiting for review. Don't duplicate it or touch the same modules.
- **rejected** (closed without merging): don't re-suggest it or something close to it. The last comment is usually the reason, and it may rule out a whole direction.

{{PAST_PASSES}}

# PROCESS

1. **Load the vocabulary.** Run the `/codebase-design` skill. Use its terms exactly (**module**, **interface**, **depth**, **seam**, **adapter**, **leverage**, **locality**) and its tests (the deletion test, "the interface is the test surface", "one adapter = hypothetical seam, two = real").

2. **Read the domain.** Read `GLOSSARY.md`, every ADR in `docs/adr/`, `CODING_STANDARDS.md` and `AGENTS.md`. Name modules with glossary terms. ADRs record settled decisions: don't propose anything one rules out.

3. **Find the hot spots (YAGNI).** A deepening pays off by making future changes easier, so look first where change keeps happening. Run `git log --since="60 days ago" --name-only --format=` (or `git log --oneline -200 --stat`) and find the files and directories that keep coming up. Look there first. Widen the search only if nothing there qualifies.

4. **Explore.** Use sub-agents (the Agent tool) to walk the hot spots with fresh context. Note friction:
   - Understanding one concept means bouncing between many small modules.
   - A **shallow** module: its interface is nearly as complex as its implementation.
   - Pure functions pulled out only for testability, while the real bugs hide in how they're called (no **locality**).
   - Coupled modules leaking across their seams.
   - Code that is untested, or hard to test through its current interface.
   Apply the deletion test to anything you suspect is shallow.

5. **Rank candidates, then pick one.** Write down 3–5 candidates for yourself, each rated `Strong`, `Worth exploring` or `Speculative`. Pick the top one that is all of:
   - **Strong.** Never ship a Speculative one.
   - **Behaviour-preserving.** The app, its API responses and the generated geometry do exactly what they did before. This is restructuring, not a feature or a bug fix. If you spot a bug, mention it in the PR body and leave it alone.
   - **One reviewable PR.** As a rough guide, under ~400 changed lines outside tests and one module's worth of concept. If the best idea is bigger, take the first self-contained step toward it and say what comes next.
   - **Not ruled out** by an ADR or an earlier pass above.
   - **Outside** `factory/`, `.github/`, `.claude/`, `.mcp.json`, lockfiles and env files. You can't edit those, and the PR job rejects any patch that touches them.
   If nothing qualifies, stop here and skip (see OUTPUT). A skipped day is a fine result.

6. **Make the change.**
   - Follow `CODING_STANDARDS.md` and the patterns already in the area you're changing.
   - Tests go at the new **interface**: move or rewrite tests that only covered the shallow pieces so they exercise the deepened module, and delete tests that only existed to reach inside it. Don't drop coverage of behaviour.
   - If the deepened module is named after a concept not yet in `GLOSSARY.md`, add the term in the existing format.
   - Keep the diff to the refactor. No drive-by renames, reformatting or unrelated cleanups.

7. **Prove it's green.** Dependencies are installed. Run what covers your change, and fix what you broke:
   - `pnpm typecheck`
   - `pnpm lint`
   - `pnpm exec vitest run <files>` while you work, then `pnpm test` before you finish
   When something isn't green, work out whose fault it is before you give up:
   - **Your change broke it** and you can't fix it within the rules above: skip, and say what went wrong. The candidate didn't work out.
   - **The environment is broken**: say so by reporting blocked, not skipped. That covers a check failing the same way on code you didn't touch (try it on a file outside your change), a command you need being denied or missing, or dependencies that won't load. A blocked run turns the workflow red so the maintainer fixes the pass. A skip would hide the problem behind a green run.
   Either way the workflow ignores your working tree, so there's nothing to revert.

8. **Write the PR body.** Run the `/pr` skill and follow its template (Summary / Evidence / Merge Danger). For this PR:
   - **Summary**: a before/after view of the module structure (a tree, call tree or Mermaid graph), then 2–4 short lines naming the shallow modules, the deepened module and its interface, and the leverage/locality gained.
   - **Evidence**: the test, typecheck and lint commands you ran and their pass counts. There's no UI change to screenshot; say so in one line.
   - **Merge Danger**: be honest about the blast radius (how many callers moved).
   - Then add `## Why this one`: one line per runner-up candidate and why it lost, so tomorrow's pass and the maintainer can see what was considered.
   - Use glossary terms for the domain and `/codebase-design` terms for the architecture.

You can't run any commands except those above and read-only `git` (`git diff`, `git log`, `git show`, `git status`, `git ls-files`): no other shell commands, package installs or network.

Do not stage, commit or push. The workflow commits your working-tree changes itself.
Do not create comments, labels or anything else on GitHub.

When complete, output `<promise>COMPLETE</promise>`.
