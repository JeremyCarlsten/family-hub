Emit the outcome of the architecture pass inside a single `<result>` block as the last thing in your response.

Do not change files.
Do not run commands.
Do not include text outside the `<result>` block.

The first line of the block decides what the workflow does:

- `TITLE: <PR title>` if you made a change and it's green. Write the title as a plain sentence about what changed for the codebase, under 72 characters, with no prefix like `refactor:`. The PR body you wrote with the `/pr` skill goes on the following lines, verbatim.
- `SKIP: <one-line reason>` if nothing qualified, or your change didn't work out and you couldn't fix it. The run stays green. Nothing else follows.
- `BLOCKED: <one-line reason>` if the environment stopped you: checks failing on code you didn't touch, a command denied or missing, dependencies that won't load. The run turns red so the maintainer fixes the pass. Name what failed and the error. Nothing else follows.

<result>
TITLE: Deepen the bin footprint module behind one resolve() interface

## Summary
…
</result>

or

<result>
SKIP: Every Strong candidate repeats a rejected pass (#123, #131).
</result>

or

<result>
BLOCKED: npm run test:run fails every suite before running, on untouched files too: Cannot find module ./src/test/setup.ts.
</result>

The body is posted verbatim as GitHub Markdown.
