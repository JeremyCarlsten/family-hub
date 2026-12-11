Emit your final review report inside a single `<review>` block as the last thing in your response.

Do not change files.
Do not run commands.
Do not include text outside the `<review>` block.

The first line of the block must be the findings count, which the factory reads to decide whether to run a fix round: `**Findings:** <total>` (and, in brackets, the split per axis). Count one finding per distinct problem, not per file it touches. A clean review is `**Findings:** 0`.

<review>
**Findings:** 3 (Standards 2, Spec 1)

## Standards

…findings, or "No findings."

## Spec

…findings, or "No findings." / "No spec available."

**Summary:** one line: findings per axis, and the worst issue within each axis.
</review>

The block is posted verbatim as GitHub Markdown.
