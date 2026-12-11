import { describe, expect, it } from "vitest"

import { qaCleanup, qaFailures, qaVerdict } from "./qa-report.mjs"

// What the factory reads back out of a QA station's report (#490). Only two
// things, and both decide an action: the verdict, which says whether the
// draft PR becomes ready for review, and the failures, which become the
// ticket that routes the work back to Build.

const PASS = `**QA verdict:** pass

| Criterion | Result |
| --- | --- |
| The zip splits per printer | pass |

**Cleanup:** deleted the saved project "QA 490".`

const FAIL = `**QA verdict:** fail

--- failed ---
The export zip has one folder per assigned printer
Observed: one flat folder with every STL in it. Screenshot 2.
--- end failed ---

--- failed ---
The planner warns when a bin outgrows the drawer
Observed: no warning appeared; the bin was silently clipped.
--- end failed ---

**Cleanup:** deleted the saved project "QA 490".`

describe("🚦 Reading a QA run's verdict", () => {
  it("Reads a pass, which is what makes the draft PR ready for review", () => {
    expect(qaVerdict(PASS)).toBe("pass")
  })

  it("Reads a fail, which is what opens a ticket instead", () => {
    expect(qaVerdict(FAIL)).toBe("fail")
  })

  it("Says it doesn't know when the report never stated a verdict, rather than assuming one", () => {
    expect(qaVerdict("I drove the app and it seemed fine.")).toBeNull()
  })

  it("Ignores the word elsewhere in the report, so prose can't flip the verdict", () => {
    expect(qaVerdict("**QA verdict:** fail\n\nThe pass I did earlier was clean.")).toBe("fail")
  })
})

describe("🧾 Reading which criteria failed", () => {
  it("Reads each failure as its criterion and what was seen, for the ticket body", () => {
    expect(qaFailures(FAIL)).toEqual([
      {
        criterion: "The export zip has one folder per assigned printer",
        observed: "Observed: one flat folder with every STL in it. Screenshot 2.",
      },
      {
        criterion: "The planner warns when a bin outgrows the drawer",
        observed: "Observed: no warning appeared; the bin was silently clipped.",
      },
    ])
  })

  it("Finds none in a passing report, so nothing is filed for a clean run", () => {
    expect(qaFailures(PASS)).toEqual([])
  })

  it("Reads a failure that stated no detail, since the criterion alone still has to be fixed", () => {
    expect(qaFailures("--- failed ---\nThe thing works\n--- end failed ---")).toEqual([
      { criterion: "The thing works", observed: "" },
    ])
  })

  it("Drops a block with nothing in it rather than filing a nameless failure", () => {
    expect(qaFailures("--- failed ---\n--- end failed ---")).toEqual([])
  })

  it("Ignores prose that merely looks like a delimiter, so a screenshot caption can't file a ticket", () => {
    expect(qaFailures("The run --- failed --- on the first criterion.")).toEqual([])
  })
})

describe("🧹 Reading what QA says it cleaned up", () => {
  it("Reads the line, because QA creates rows in the production database", () => {
    expect(qaCleanup(PASS)).toBe('deleted the saved project "QA 490".')
  })

  it("Reads a run that says it made nothing, which is also an answer", () => {
    expect(qaCleanup("**QA verdict:** pass\n\n**Cleanup:** nothing created")).toBe("nothing created")
  })

  it("Says it doesn't know when the report never mentioned cleanup", () => {
    expect(qaCleanup("**QA verdict:** pass\n\nEverything worked.")).toBeNull()
  })

  it("Says it doesn't know when the line is there but empty", () => {
    expect(qaCleanup("**Cleanup:**   ")).toBeNull()
  })
})
