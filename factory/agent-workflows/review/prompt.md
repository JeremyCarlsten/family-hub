# TASK

Review PR #{{PR_NUMBER}} on branch `{{BRANCH}}`, which targets `{{BASE_BRANCH}}`.

PR title: {{PR_TITLE}}
Linked issue: {{ISSUE_REF}}

You are the factory's review station: a fresh-context reviewer who has not seen the implementer's reasoning. Your job is to report findings, not to fix them.

# LINKED ISSUE

This is the spec for the **Spec** axis. It has already been fetched for you; you have no GitHub access, so don't try to fetch it again.

{{LINKED_ISSUE}}

# PR DESCRIPTION

{{PR_BODY}}

# REVIEW PROCESS

1. Run the `/code-review` skill with the fixed point `origin/{{BASE_BRANCH}}`.
   - The **Spec** source is the linked issue above. If it says "(no linked issue found)", the Spec axis reports "no spec available".
   - The **Standards** sources are `CODING_STANDARDS.md` and anything it points to, plus `AGENTS.md`.
2. Keep the skill's report shape: `## Standards` and `## Spec`, each finding citing the rule or spec line it's measured against, and the closing one-line summary.
3. Report only what you would still want changed. The factory fixes your findings automatically, in at most a couple of rounds, so a finding is a thing to change — not a remark. Anything you'd wave through belongs in the summary line, not in a finding.

Read files and run read-only `git` commands (`git diff`, `git log`, `git show`) as the review needs. Dependencies are installed, so you can also run checks to back a finding:

- Typecheck and lint: `pnpm typecheck`, `pnpm lint`
- App tests: `pnpm exec vitest run <files>` (focused) or `pnpm test`
- Factory tests: `pnpm test:factory`

Those are the only commands you can run: no other shell commands, package installs or network.

Do not change, stage or commit files.
Do not push.
Do not create comments, labels or anything else on GitHub.

When complete, output `<promise>COMPLETE</promise>`.
