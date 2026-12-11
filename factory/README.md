# Factory

The label-driven software factory for this repo, ported from GridfinityStudio (where its spec is #478; issue numbers below refer to that repo). Driven with the `/factory` skill (`.claude/skills/factory`). GitHub labels are the single source of truth; stations wrap existing skills.

For the picture of it — the line end to end, the two self-closing loops, and every ticket's status — open [`docs/factory-overview.html`](../docs/factory-overview.html) in a browser. This file is the reference; that one is the map, and it needs updating when a station lands.

## Layout

| Path | What it is |
|---|---|
| `config.mjs` | Every repo-specific detail: tracking issue, bot actors, `agent:*` labels, per-station dry run, models, the agent cap, branch naming, the base branch, the review bots the factory answers, and the local orchestrator. |
| `dispatcher.mjs` | The one deep module: snapshot + config in, actions out. Every guard rule lives here (tested in `dispatcher.story.test.ts`). |
| `github/` | Thin `gh` adapters: `reader.mjs` (snapshot), `pr-history.mjs` (what the factory's own comments on a PR say: the last review, the fix / CI-fix / ship rounds so far), `writer.mjs` (applies actions), `station-ci.mjs` (Actions entry point), `setup.mjs` (labels + tracking issue). |
| `review-report.mjs` | What the factory reads back out of its own comments: a review's findings count, and the fix rounds a PR has had (`review-report.story.test.ts`). |
| `ci-report.mjs` | The verdict a CI-fix report states — whether the branch was fixed or the failure wasn't its fault (`ci-report.story.test.ts`). |
| `feedback-report.mjs` | The reply a Ship report wrote for each review thread it answered (`feedback-report.story.test.ts`). |
| `qa-report.mjs` | The verdict a QA report states, and the criteria it says failed (`qa-report.story.test.ts`). |
| `acceptance-criteria.mjs` | What a spec or ticket promised, read out of its "Acceptance criteria" section (`acceptance-criteria.story.test.ts`). |
| `env-file.mjs`, `redact.mjs` | Reading the test account out of `.env.local`, and keeping it out of anything posted (`env-file.story.test.ts`, `redact.story.test.ts`). |
| `local/` | The local orchestrator for the polled stations: `orchestrator.mjs` (poll loop), `run-build.mjs`, `run-fix.mjs`, `run-ci-fix.mjs`, `run-ship.mjs` and `run-qa.mjs` (one build / fix round / CI-fix round / ship round / QA run, run detached), `agent-run.mjs` (running a local agent and reporting how it ended), `worktree.mjs`, `branches.mjs` (where a factory branch stands against its base), `reader.mjs` (poll snapshot), `runs.mjs` (runs going on this machine), `notify.mjs` (desktop notifications), and the standing orders in `build-instructions.md` / `fix-instructions.md` / `ci-fix-instructions.md` / `ship-instructions.md` / `qa-instructions.md`, and `qa-mcp.json` (the only MCP server any station gets: the browser QA drives). Tested through the dispatcher in `build.story.test.ts`, `review-loop.story.test.ts`, `ci-loop.story.test.ts`, `ship.story.test.ts` and `qa.story.test.ts`. |
| *(Ralph)* | The local Ralph loop moved to the maintainer's home repo ([`JeremyCarlsten/home`](https://github.com/JeremyCarlsten/home), `factory/ralph/`). It reads this repo's settings from [`factory.config.json`](../factory.config.json) on master. |
| `agent-workflows/<station>/` | One directory per Actions station, after sandcastle's `.sandcastle/agent-workflows/`: `prompt.md`, `extraction.md`, and the entry script. `shared/` holds the helpers. |
| `skills/` | Skills the Actions stations need, copied into the runner's `~/.claude/skills/`. |
| `trust.mjs` | One rule for who the factory acts on the word of: repo access, one of its own identities, or — for a review comment on its own PR — a configured review bot (`trust.story.test.ts`). |
| `identity.mjs`, `guardrails/` | Factory session/commit identity and the merge guardrails (#480). |
| `package.json` | Runtime dependencies of the agent workflows only (`@ai-hero/sandcastle`), kept out of the app's lockfile. |

## Operating it

- **Kill switch:** `gh variable set FACTORY_ENABLED --body true` turns the factory on; any other value (or deleting it) turns it off. Every station's dispatch step checks it first.
- **Dry run:** a station with `dryRun: true` in `config.mjs` posts everything to the tracking issue (`trackingIssue` in `config.mjs`) and changes no labels. Switch a station live after reviewing ~5 runs.
- **Labels / tracking issue:** `node factory/github/setup.mjs` creates or updates them; it is safe to re-run.

## Stations

| Station | Trigger | Workflow |
|---|---|---|
| Review | add `agent:review` to a PR, or remove `agent:blocked` from one | `.github/workflows/agent-review.yml` |
| Build | add `agent:build` to a spec (Gate A) | local: `factory/local/orchestrator.mjs` polls every 15 minutes |
| Fix | the factory adds `agent:fix` to a reviewed PR | local: same poll |
| CI-fix | CI goes red on a factory branch | local: same poll |
| Ship | a factory PR's base moved, is wrong, or its review comments are unanswered | local: same poll |
| QA | every ticket in a spec is closed and its draft PR is green | local: same poll |
| Architecture pass | daily at 08:17 UTC, or run it by hand | `.github/workflows/architecture-pass.yml` |

All station workflows share the concurrency group `factory-agent-pr-<number>`, so at most one factory agent run happens per PR at a time.

Each station workflow runs as three jobs: **dispatch → agent → report**. Only the agent job runs agent code, and its token is read-only; dispatch and report hold the write token and never run agent code. A station runs the agent in `dontAsk` mode with a tool allowlist (`agent-workflows/<station>/claude-settings.json`, installed as the runner's user settings): reads, `git` reads and the repo's own check commands, with no free-form shell or network tools. Checks run the PR's code next to the Claude OAuth token, so the dispatcher only runs stations on PRs and issues opened by someone with repo access (or the factory's own bots), and dependencies install without install scripts.

## The architecture pass (Actions, daily)

Every day the pass finds the codebase's top **deepening opportunity**, makes it, and opens it as a PR labelled `architecture`. It's the `improve-codebase-architecture` skill made headless (`agent-workflows/architecture/prompt.md`): the same `/codebase-design` vocabulary and hot-spot-first exploration, but with no HTML report and no grilling. The agent ranks its candidates, takes the top **Strong**, behaviour-preserving, one-PR-sized one, gets typecheck, lint and tests green, and writes the body with `/pr`, plus a `## Why this one` list of runners-up. With nothing worth a PR it skips the day.

- **Trigger:** `cron: 17 8 * * *` plus `workflow_dispatch` (`gh workflow run architecture-pass.yml`). Schedules only run from `master`.
- **Kill switches:** `FACTORY_ENABLED`, and `gh variable set ARCHITECTURE_PASS_ENABLED --body false` to stop just this pass.
- **One open at a time:** while an `architecture` PR is open the pass skips, so unreviewed refactors never pile up or conflict with each other.
- **Verdicts:** the agent ends with `TITLE:` (open a PR), `SKIP:` (nothing qualified, or its change didn't work out: green, with the reason as a notice on the run) or `BLOCKED:` (its environment stopped it, such as checks failing on untouched code or a command denied: the run fails). A verdict that can't be read also fails the run, so a broken pass shows up red instead of as a string of quiet days.
- **Memory:** the agent is given every earlier pass PR: merged ones it shouldn't redo, the open one it shouldn't overlap, and closed-unmerged ones with their last comment. **Close a pass PR with a one-line comment saying why**, and later passes won't re-suggest it. For a reason that should outlive the PR list, record an ADR: the pass reads `docs/adr/`.
- **Jobs:** `gate` (kill switches, open-PR cap) → `improve` (the agent, read-only token, edits only inside its checkout) → `open-pr` (write token, no agent code). `open-pr` (`github/architecture-pr.mjs`) refuses a patch that touches `.github/`, `.claude/`, `.mcp.json`, `factory/`, lockfiles or env files (`architecture-pass.mjs`), or that contains the OAuth token.
- **Identity and CI:** the commit is authored by master tip's author (Vercel only deploys the maintainer's commits) and committed as the factory. A PR opened with `GITHUB_TOKEN` starts no `pull_request` run, so the job starts `ci.yml` on the branch with `workflow_dispatch`, and those checks land on the PR. The branch is `factory/architecture-<date>-<run>`, so the local CI-fix and Ship stations pick it up like any factory PR.
- **Models:** Opus 5.5 (`models.architecture`). Choosing which refactor is worth a PR is design judgement.

## The review→fix loop

A review that reports findings is fixed and reviewed again, without the maintainer in between (#484):

1. The review station states its findings count at the top of its report (`**Findings:** 3 (Standards 2, Spec 1)`).
2. With findings left to fix, the dispatcher adds `agent:fix` to the PR. The next local poll runs the fix station in a worktree on the PR's branch: it fixes or declines each finding, commits and pushes. It is handed the review as data, from comments filtered by author (`trust.mjs`) — a station's footer is text anyone who can comment could quote, and this comment is a work order for an unattended agent.
3. The fix station's report goes on the PR, and the factory adds `agent:review` again — which, coming from the maintainer's own `gh`, triggers a fresh review of what was pushed. (Actions can't do this itself: events made with `GITHUB_TOKEN` start no workflow run, which is why fixing is a local station.)
4. Rounds are capped: **2** on a ticket PR, **1** on an integration branch, whose tickets were each reviewed and fixed already. At the cap the factory adds `agent:blocked`, asks a numbered question with a recommended answer, and notifies the maintainer.
5. A round is one fix the station has reported, counted from the PR's comments since the maintainer last removed `agent:blocked` — so replying and unblocking resumes the loop with a fresh budget. Nothing runs on a PR while `agent:blocked` is on it.
6. Resuming is one gesture: removing `agent:blocked` from a PR is itself what starts the next review (the workflow listens for `unlabeled` too). On an issue, a build resumes from the next poll instead, off the `agent:build` label it still carries.

A review whose report states no findings count ends the loop with the report alone, rather than guessing. The loop is dark while the review station is in dry run, because a dry-run review changes no labels.

## The Build station (local)

Run the orchestrator in a terminal on the machine that builds:

```sh
node factory/local/orchestrator.mjs          # poll now, then every 15 minutes
node factory/local/orchestrator.mjs --once   # one poll, for cron, Task Scheduler or /loop
```

It needs an authenticated `gh`, `claude` on PATH, and `FACTORY_ENABLED` on. The same poll drives the Build and Fix stations.

- **Kill switch:** with `FACTORY_ENABLED` off, polls start nothing; a build that ends meanwhile still reports.
- **Gate A:** only open issues carrying `agent:build` are built, and only when a person (not a factory bot) added the label. A spec (an issue with sub-issues) runs `/implement-spec` on `factory/spec-<n>`, with ticket branches `factory/spec-<n>-ticket-<m>`. A standalone issue runs `/implement` on `factory/issue-<n>`. The issue is marked `agent:in-progress` while it builds.
- **Sub-issues:** `agent:build` on a ticket is removed, with a comment pointing at its parent spec.
- **Models:** the lead runs on Opus 5.5 (`--model`). Its standing orders (`build-instructions.md`) start implementers on Sonnet, each in its own worktree on the integration branch, using `/tdd`.
- **Concurrency:** at most `maxRunningAgents` (3) agents at once, counting in-progress Actions station runs. A build takes 2 agents (a lead and one implementer, merger or reviewer at a time) and is told so; it waits while fewer are free. That keeps the third agent free for an Actions station, which a label starts without checking on local builds. Two Actions stations running during a build would still make 4.
- **Resume:** each build runs as its own detached process, recorded in `factory/.state/runs/` and logged to `factory/.state/logs/`, so stopping the orchestrator doesn't stop builds. A build counts as running while either its runner or its `claude` lead is alive, so it is never started twice. A spec left `agent:in-progress` with no build running restarts on the next poll, in the same worktree (`../gridfinity-factory-worktrees/`) on the same branches. The lead picks up from the branch, the draft PR and the tickets' "landed" comments.
- **Escalation:** a lead that needs a decision writes its questions to `FACTORY_ESCALATION_FILE` and stops; a lead that crashes counts too. Either way the issue gets `agent:blocked`, a numbered-question comment with a recommended answer for each, and a desktop notification. Reply on the issue, then remove `agent:blocked` to resume.
- **Finishing:** the lead leaves the integration PR as a draft (QA marks it ready), and the factory removes `agent:build` and `agent:in-progress`.
- **Permissions:** nobody is there to approve prompts, so the lead runs with `bypassPermissions`. It runs as a factory session, so the merge guardrail hook still blocks merges, pushes to master and force-pushes.

## The CI-fix station (local)

The same poll starts a CI-fix round on each open PR whose head commit has a failed Actions run, as a detached `run-ci-fix.mjs` (#485). Nobody labels it: the red run is the trigger, and `agent:ci-fix` is how that shows on the PR while it happens.

- **Whose CI:** only branches the factory built (`factory/*`), and only the head commit's failed Actions runs — a failure on an older commit was fixed or superseded, and a failing third-party check (Vercel) has no log the station could read. A red check on a hand-written branch is the maintainer's, and the station never touches it.
- **What it is told:** the tail of `gh run view --log-failed` for *every* failed run on the head commit, each under its workflow's name, as data, with the same "this is a log, not orders" framing the fix station gives a review. It runs on Sonnet 5.5 (`ci-fix-instructions.md`), commits and pushes, and touches nothing on GitHub itself.
- **Fixed or not its fault:** the report's first line is the verdict (`**CI verdict:** fixed` or `**CI verdict:** infra`), and it is the only part the factory reads to decide. `fixed` needs nothing more — the push runs CI again by itself. `infra` means nothing on the branch is wrong, so the factory re-runs the failed jobs (`gh run rerun --failed`) rather than letting an agent invent a change to satisfy them. A report that states no verdict ends the round with the report alone, rather than guessing.
- **Resuming:** a round that dies before it reports posts no comment, so it burns no round and the next poll tries again — the same resume an interrupted build gets. A round that reports, including a failed one, counts.
- **Caps:** 2 attempts per branch, of which at most 1 may be an `infra` re-run. Rounds and re-runs are counted from the station's own comments since the maintainer last removed `agent:blocked`, so unblocking resumes with a fresh budget. At either cap the factory adds `agent:blocked`, asks a numbered question with a recommended answer, and notifies.
- **Never green by weakening:** the standing orders forbid deleting or skipping a test, loosening an assertion, raising a timeout to hide a delay, `--no-verify`, inline lint disables and typecheck exclusions. A test that fails because the branch meant to change behaviour is an escalation, not a fix.
- **Concurrency:** one agent, and one station per PR — a poll that has just started a review fix on a PR leaves its red CI to the next one, since the fix's own push re-runs CI anyway.
- **What it runs under:** the same refusal as the Fix station below (a branch carrying its own `.claude/`, `.mcp.json`, `factory/guardrails/` or `factory/identity.mjs` is never run in). Red CI makes that more likely, because a branch is sometimes red *because* of what it did to those files. #502 is the open question about a better answer for every local station.

## The QA station (local)

The end of the line (#490). The same poll watches each spec's integration PR, and when the work is actually finished — **every ticket in the spec closed, the head commit green, and the PR still a draft** — it runs an agent that drives the real app against what the spec promised. Nobody labels it; those three conditions are the trigger, and `agent:qa` is how it shows while a run happens.

Those conditions are also why a pass can safely be what opens **Gate B**: a PR that is ready for review means the maintainer's turn, and nothing but a passed QA says so.

- **The checklist is the promise, not the diff.** The criteria come from the `## Acceptance criteria` section of the spec itself (`acceptance-criteria.mjs`) — what the feature is meant to do as a whole. A checklist derived from what was built would pass by construction, which is the one thing QA must not do.
  - A spec that states none of its own falls back to the union of its tickets', in ticket order. Honest, but long: a spec written as user stories, like #478, yields 53 criteria across 14 tickets. Giving a spec its own short `## Acceptance criteria` section is what keeps a QA run useful.
  - A spec with no criteria anywhere escalates rather than letting an agent invent its own.
- **It judges by looking.** The standing orders (`qa-instructions.md`) say to do what a user would do and look at what happens, not to read the code and reason about whether it would work — review already did that, and QA exists to not repeat it. An uncaught console error under a passing criterion is a fail.
- **Screenshots go to disk, not into the comment.** One per criterion, saved with the screenshot tool's `filePath` into `factory/.state/qa/pr-<n>-round-<r>/`, and the report names the directory. A GitHub comment can't display a local image, and an image that comes back into the agent's context instead is gone when the run ends — so the evidence is a path the maintainer opens. Embedding them in the PR would need an image host, which is a decision nobody has made.
- **The verdict is the only thing the factory reads.** `**QA verdict:** pass` marks the PR ready for review; `fail` files one ticket under the spec from the report's `--- failed ---` blocks and leaves the PR a draft. A report that states no verdict leaves the PR exactly as it was — better to stop than to open the gate on a guess.
  - **One ticket per run, not per criterion.** Build works a spec's tickets together on its integration branch, so the failures of one run are one piece of work; a ticket per symptom would start a build per symptom, all on the same branch.
  - Filing the ticket is not on its own enough to route the work, which is the easy mistake here: Build polls the build label on a **spec**, that label was consumed when the build finished, and a ticket labelled for a direct build is refused with a pointer to its parent. So a failing run also puts `agent:build` back on the spec, which resumes the build on the same integration branch, reads the new ticket, and lands the fix where the rest of the feature already is. Not a second Gate A — the maintainer approved this spec, and story 32 asks for a QA failure to go back through the same pipeline.
  - While that ticket is open, "every ticket closed" is false, so QA won't run again until it lands. The loop closes itself.
- **It fixes nothing.** No commits, no pushes, and nothing on GitHub: the factory posts the report, opens the gate, files the ticket. A failing criterion is work for Build, not a drive-by change from the station that found it.
- **Real data, one account.** The app talks to production Supabase, so the orders are narrow: sign in only as the dedicated test maker, name anything created `QA <spec> …`, delete all of it before finishing and say what was deleted, and never touch anything it didn't create. Something it can't clean up is an escalation, not a footnote.
  - **And the cleanup line is checked, not trusted.** A pass whose report has no `**Cleanup:**` line keeps the PR a draft and asks the maintainer what was left behind (`qaCleanup`). It is the one piece of housekeeping with real rows behind it, so it isn't taken on the station's word.
- **Credentials never travel.** `TEST_MAKER_EMAIL` / `TEST_MAKER_PASSWORD` come from the `.env.local` the `run-app` skill already uses (`env-file.mjs`). They are never put in the prompt — the agent reads the file itself — and everything the station writes goes through `redact.mjs` on the way to GitHub, report and escalation alike, because a leaked credential can't be unposted.
- **The browser is the station's own.** QA is the only station that gets an MCP server, and it gets exactly one: `qa-mcp.json`, passed with `--strict-mcp-config`, so it has Chrome DevTools and nothing else the maintainer happens to have configured.
- **Caps:** 2 runs per spec, counted from the station's own comments since the maintainer last removed `agent:blocked`. No acceptance criterion asks for this; it is here because each failing run files a ticket and re-triggers a build, so an uncapped loop is an uncapped stream of both.
- **Models:** Opus 5.5. Deciding whether what the app does is what a criterion promised is judgement, not bounded work.

### QA is dark until the test account exists

The station ships in **dry run** (`qa: { dryRun: true }`), which for a polled station means a poll decides nothing — no run, and no escalation either, since both are sequenced by labels dry run won't let it set. That makes dry run a way to hold a polled station back rather than a way to review one: reviewing QA means letting it run for real once and reading what it did.

Two things have to be true before that is worth doing:

1. **`TEST_MAKER_EMAIL` and `TEST_MAKER_PASSWORD` are in `.env.local`** in the main checkout (worktrees copy it on setup), for an account with a Maker licence and nothing else of value. They are in neither checkout today, though the `run-app` skill documents them. Without them the station escalates on every run rather than improvising an account against production.
2. **#502 is answered, or accepted.** QA is the fifth station to run an agent in a branch's worktree, and the widest: it doesn't only read the branch, it *runs* it — the branch's `package.json` scripts, its dependencies, its dev server, in a browser signed into the real app. The existing refusal (a branch carrying its own `.claude/`, `.mcp.json`, `factory/guardrails/` or `factory/identity.mjs`) does nothing about that, and can't, because running the branch is what QA is for.

## The Ship station (local)

The same poll looks at each of the factory's own open PRs and does the three things that otherwise wait for the maintainer to relay them (#486), as a detached `run-ship.mjs`. Nobody labels it either: the PR's own state is the trigger, and `agent:ship` is how that shows while a round happens.

- **The base check.** A factory branch has one base it should merge into: a ticket branch into its spec's integration branch, an integration branch (or a standalone issue's) into `master`. A PR pointed anywhere else gets `agent:blocked` and a question, and **nothing else is done to it** — this is the check #468 lacked, when a stacked PR was merged into the wrong base, and merging or committing onto a mis-pointed PR only buries it. The factory asks rather than retargeting: changing a PR's base changes what merging it would do.
- **The base merge.** A branch whose base has moved on under it gets the base merged in (`gh pr update-branch`), so drift and conflicts surface while they are still small rather than at Gate B. That is a merge, not a decision, so it takes no agent — but it waits a poll while another station is committing on the branch, since a merge pushed under a working agent turns that agent's own push into a non-fast-forward (a conflict waits for the same reason: it is read from origin, which that agent is about to add to). The PR's comments wait for the next poll too, so the answers are written on the updated branch.
  - Whether a branch is behind, and what conflicts, is read from `git` (`local/branches.mjs`) rather than from GitHub's `mergeable` / `mergeStateStatus`, which is computed lazily and reports `UNKNOWN` until it isn't. `git merge-tree` does the merge in memory, so asking costs no checkout.
  - This is poll-driven rather than hooked to a push on `master`: a push is what makes a branch behind, and the poll is the only place that can merge in a way that **runs CI** on the result (a push made with Actions' `GITHUB_TOKEN` starts no workflow run).
  - A merge that can't go through escalates with the conflicting files named. Which side wins in each file is a call about two changes that both meant something, so it is the maintainer's.
- **The comments.** Review comments still waiting for an answer get a round: the agent fixes what's worth fixing and commits, and writes a reply for every comment it was handed — including the ones it declines, with a reason.
  - **Which round sees what:** the comment that opened the thread, plus the reviewer's latest reply when they have argued back since the factory answered. That pushback is the only reason a thread comes round a second time, so a round that didn't see it would just repeat the answer it was arguing with.
  - **Whose comments:** anyone with access to the repo, plus the review bots in `ship.reviewers` (`cursor[bot]`). A bot reviewer has no repo access, and answering it is the point; a drive-by review comment on a factory PR is read by nobody, because a comment becomes a work order for an unattended agent (`trust.mjs`).
  - **Which comments:** unresolved threads, not already made moot by a later push (`isOutdated`), whose last word isn't one of the station's own replies. That last test is what ends the loop — the station never resolves a thread, so an answered one would otherwise come back every poll. A reviewer replying after the factory *does* come back, as the next round.
  - **How it triages:** the standing orders (`ship-instructions.md`) say to fix a finding that opens a real external hole or lets an agent make an unexpected change (breaking unattended, getting past the merge guardrail, quietly weakening a test), and to decline — with one line of reason — a finding whose premise is a hostile write collaborator, which this private single-maintainer repo doesn't have. Declining is a real answer; leaving a comment unanswered isn't.
  - **It never resolves a thread.** Whoever asked decides when they have their answer; the factory only ever adds to the conversation. Each reply carries the station's footer, which is how the next poll tells an answered thread from a waiting one.
  - **Replies the factory posts, not the agent.** The agent touches nothing on GitHub; its report carries one `--- reply <thread id> --- … --- end reply ---` block per thread (`feedback-report.mjs`), and the factory posts each on the thread it names. A block for a thread the round wasn't handed is posted nowhere, so an invented id costs that reply and nothing else.
  - **Caps:** 2 rounds per PR, counted from the station's own comments since the maintainer last removed `agent:blocked`. At the cap the factory asks a numbered question and notifies, rather than letting a bot and an agent talk past each other.
- **What it runs under:** the same refusal as the Fix and CI-fix stations (a branch carrying its own `.claude/`, `.mcp.json`, `factory/guardrails/` or `factory/identity.mjs` is never run in).
- **What it doesn't cover:** a factory *branch* with no PR open yet. `gh pr update-branch` needs a PR, and the Build station opens the integration PR only after the first ticket lands (#488), so the base merge starts from there. Before it, the build lead is the one keeping its own branches current.
- **How much it looks at:** the 30 most recently updated open PRs, 50 review threads each. Generous for one maintainer's repo, and a window rather than pagination — a PR past it is simply not shipped that poll, which is visible in the poll's own log line.

PR bodies are the Build station's doing, not this one's: every PR the factory opens is written with the `pr` skill (`build-instructions.md`), so a factory PR reads like the maintainer's — Summary visual, Before/After Evidence, Merge Danger.

## The Fix station (local)

The same orchestrator poll starts a fix round on each PR carrying `agent:fix`, as a detached `run-fix.mjs`:

- **Where:** a worktree on the PR's own branch, fast-forwarded to origin. Local commits that aren't on origin stop the round rather than being discarded.
- **What it is told:** the review comment it is answering, which round of how many this is, and that declining a finding with a reason is a legitimate answer (`fix-instructions.md`). It runs on Sonnet 5.5, commits and pushes, and touches nothing on GitHub itself.
- **What it runs under:** an agent working in a branch's worktree obeys *that branch's* agent configuration (`.claude/`, `.mcp.json`) and runs *that branch's* copy of the code behind the factory's hooks — the merge guardrail is registered as `node "$CLAUDE_PROJECT_DIR/factory/guardrails/pretooluse-hook.mjs"`, and `$CLAUDE_PROJECT_DIR` is the worktree. So a branch differing from master in `.claude/`, `.mcp.json`, `factory/guardrails/` or `factory/identity.mjs` is never run in: the station refuses and escalates, naming the paths. That covers a branch editing any of it and one that forked before it landed. The rest of `factory/` is deliberately not guarded — the station runners start from the orchestrator's own clone, not the worktree, so a branch's copy of them never runs, and guarding the whole tree would refuse every PR that builds the factory. `vetted-paths.story.test.ts` follows the hook command's imports and fails if that code moves outside the guarded set, so the list can't drift. The Actions review station overwrites those paths with master's instead, which a station that commits can't do without staging a change its agent might commit.
- **What it doesn't cover:** the branch's own `package.json` scripts and dependencies, which the agent runs when it checks its work, and `CLAUDE.md`/`AGENTS.md`, which it must be able to read. That is the same exposure the Actions review station accepts, under the same control: a station only ever runs on a PR whose author has access to the repo (`trust.mjs`).

- **Concurrency:** one agent. Builds are decided first in a poll, but a build waiting for its two agents doesn't stop a fix from using the one that's left.
- **Escalation:** the same path as a build — questions to `FACTORY_ESCALATION_FILE`, then `agent:blocked`, a numbered-question comment and a desktop notification.
