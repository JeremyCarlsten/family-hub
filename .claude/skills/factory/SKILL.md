---
name: factory
description: Drive this repo's label-driven software factory (factory/). Use when the user types /factory, or asks to have the factory build a spec or its tickets, check what the factory is doing, set it up, or turn it on or off.
disable-model-invocation: true
---

# /factory

The factory lives in `factory/` and is described in `factory/README.md`. Read that before anything else. GitHub labels are its single source of truth: it builds what carries `agent:build`, and the maintainer merges. This skill is the maintainer's handle on it. It never builds code itself.

Parse the arguments as one of the commands below. "build these tickets" and similar mean **build**, applied to the spec the conversation is about.

## build <spec or ticket numbers>

1. Resolve what to build. The factory builds **specs** (an issue with sub-issues, run with `/implement-spec`) or standalone issues (run with `/implement`). Given ticket numbers, find their parent spec (`gh api repos/{owner}/{repo}/issues/<n>/parent --jq .number`) and build that. Never label a sub-issue: the factory removes it again and points at the parent.
2. Check it is ready: open, `ready-for-agent`, and its tickets have acceptance criteria. If not, say what is missing and stop.
3. Check the factory can run. Stop at the first failing check and say how to fix it:
   - `factory/config.mjs` has a real `trackingIssue` (not `0`): otherwise run **setup** first.
   - `gh variable get FACTORY_ENABLED` is `true`: otherwise ask before turning it on (**on**).
   - `claude` and an authenticated `gh` are on PATH.
4. Confirm with the user, naming the spec, its open tickets and the branch it will build on (`factory/spec-<n>`). Then add the label: `gh issue edit <n> --add-label agent:build`. This is Gate A, and it must come from the maintainer's own `gh`.
5. Make sure the orchestrator is running from the main checkout (not a worktree), on `main` with `factory/` present:
   - Already running (`factory/.state/runs/` has a live record, or a terminal tab is running it): say so and stop.
   - Otherwise start it in its own terminal tab: `node factory/local/orchestrator.mjs`. It polls every 15 minutes. `--once` runs a single poll.
6. Report: the spec now labelled, where the build will appear (`factory/spec-<n>` and a draft PR after the first ticket lands), and that blocked questions arrive as `agent:blocked` comments.

## status

Show, without changing anything:
- issues and PRs carrying any `agent:*` label: `gh issue list --label agent:build`, `agent:in-progress`, `agent:blocked`, and the same for `gh pr list`;
- running builds in `factory/.state/runs/` and the tail of their logs in `factory/.state/logs/`;
- any `agent:blocked` item's latest factory question, quoted.

## setup

One-time, per repo. Ask before each step that changes GitHub:
1. `node factory/github/setup.mjs` creates the `agent:*` labels and the tracking issue, and prints its number. Put that number in `factory/config.mjs` as `trackingIssue` and commit it on a branch.
2. The Actions review station needs a `CLAUDE_CODE_OAUTH_TOKEN` repository secret. Only the maintainer can create it (`claude setup-token`, then `gh secret set CLAUDE_CODE_OAUTH_TOKEN`). Never handle the token yourself.
3. **on** when they want it running.

## on / off

`gh variable set FACTORY_ENABLED --body true` turns the factory on; `--body false` turns it off. Every station checks it first; builds already running finish and report. Ask before turning it on.

## Rules

- Only the maintainer merges. Never merge a factory PR, push to `main` or force-push.
- Never add `agent:build` without the user's go-ahead in this conversation.
- QA is dark in this repo (`qa.dryRun: true`): Guardians sign in with Google, which an unattended agent can't do. A finished build's PR stays a draft; tell the maintainer to review it and mark it ready themselves.
