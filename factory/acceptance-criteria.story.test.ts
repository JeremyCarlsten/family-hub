import { describe, expect, it } from "vitest"

import { acceptanceCriteria } from "./acceptance-criteria.mjs"

// The QA station's checklist (#490) comes from what the spec and its tickets
// promised, not from what was built — so it is read out of the issue bodies
// the factory was given, under their "Acceptance criteria" heading.

const TICKET = `## Parent

#478

## What to build

Bot/AI review comments on factory PRs are addressed automatically.

## Acceptance criteria

- [ ] Unresolved review comments get a fix commit or a reply
- [x] A master push triggers update-branch on open factory branches
- [ ] A factory PR targeting an unexpected base gets \`agent:blocked\`

## Blocked by

- #483
`

describe("📋 Reading what a ticket promised", () => {
  it("Reads every criterion under the heading, so QA tests what was promised", () => {
    expect(acceptanceCriteria(TICKET)).toEqual([
      "Unresolved review comments get a fix commit or a reply",
      "A master push triggers update-branch on open factory branches",
      "A factory PR targeting an unexpected base gets `agent:blocked`",
    ])
  })

  it("Reads a ticked criterion the same as an unticked one: both were promised", () => {
    expect(acceptanceCriteria("## Acceptance criteria\n\n- [x] Done already")).toEqual(["Done already"])
  })

  it("Stops at the next heading, so a blocker list doesn't become a test", () => {
    const body = "## Acceptance criteria\n\n- [ ] The real one\n\n## Blocked by\n\n- [ ] #483"

    expect(acceptanceCriteria(body)).toEqual(["The real one"])
  })

  it("Ignores checkboxes outside the heading, so a task list isn't mistaken for a promise", () => {
    const body = "## Tasks\n\n- [ ] Write the code\n\n## Acceptance criteria\n\n- [ ] It works"

    expect(acceptanceCriteria(body)).toEqual(["It works"])
  })

  it("Finds the heading whatever its level or case", () => {
    expect(acceptanceCriteria("### ACCEPTANCE CRITERIA\n- [ ] Shouty")).toEqual(["Shouty"])
  })

  it("Finds nothing in a body that promised nothing, rather than guessing a checklist", () => {
    expect(acceptanceCriteria("## What to build\n\nSomething nice.")).toEqual([])
  })

  it("Keeps a criterion's own inline markup, which often names the thing to look for", () => {
    expect(acceptanceCriteria("## Acceptance criteria\n- [ ] The zip has one folder per `printerProfileId`")).toEqual([
      "The zip has one folder per `printerProfileId`",
    ])
  })

  it("Skips an empty checkbox line rather than adding a blank criterion", () => {
    expect(acceptanceCriteria("## Acceptance criteria\n- [ ] \n- [ ] Real")).toEqual(["Real"])
  })
})
