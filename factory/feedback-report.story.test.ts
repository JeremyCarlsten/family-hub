import { describe, expect, it } from "vitest"

import { feedbackReplies } from "./feedback-report.mjs"

// What the factory reads back out of a feedback station's report (#486): the
// answer it wrote for each review thread it was handed. The station never
// touches GitHub itself, so these blocks are the only way its answers reach
// the threads that asked.

const REPORT = `**Feedback:** 2 answered (1 fixed, 1 declined)

--- reply PRRT_kwDOabc123 ---
Fixed in 1a2b3c4: the null check now happens before the map.
--- end reply ---

--- reply PRRT_kwDOdef456 ---
Declined: the duplication is deliberate, because the two call sites diverge in #487.
--- end reply ---

**Pushed:** fix(planner): guard the empty selection`

const block = (threadId: string, body: string) => `--- reply ${threadId} ---\n${body}\n--- end reply ---`

describe("💬 Reading the answers a feedback round wrote", () => {
  it("Reads one reply per thread, so each comment is answered where it was made", () => {
    expect(feedbackReplies(REPORT)).toEqual([
      { threadId: "PRRT_kwDOabc123", body: "Fixed in 1a2b3c4: the null check now happens before the map." },
      {
        threadId: "PRRT_kwDOdef456",
        body: "Declined: the duplication is deliberate, because the two call sites diverge in #487.",
      },
    ])
  })

  it("Keeps a reply's own paragraphs, so a reasoned decline survives the trip", () => {
    const body = "Declined, for two reasons.\n\nThe first is the cache.\n\nThe second is the order."

    expect(feedbackReplies(block("T1", body))[0].body).toBe(body)
  })

  it("Stops a reply at its terminator, so the rest of the report isn't posted on a thread", () => {
    const report = `${block("T1", "Fixed in 1a2b3c4.")}\n\n**Pushed:** fix: guard the empty selection`

    expect(feedbackReplies(report)).toEqual([{ threadId: "T1", body: "Fixed in 1a2b3c4." }])
  })

  it("Still reads a block whose terminator the station forgot, up to the next one", () => {
    const report = `--- reply T1 ---\nFixed in 1a2b3c4.\n${block("T2", "Declined: deliberate.")}`

    expect(feedbackReplies(report)).toEqual([
      { threadId: "T1", body: "Fixed in 1a2b3c4." },
      { threadId: "T2", body: "Declined: deliberate." },
    ])
  })

  it("Finds nothing in a report that answered nothing, rather than inventing a reply", () => {
    expect(feedbackReplies("I read the comments but couldn't work out what they wanted.")).toEqual([])
  })

  it("Drops a block with nothing in it: an empty reply is worse than none", () => {
    const report = `${block("T1", "")}\n${block("T2", "Fixed in 1a2b3c4.")}`

    expect(feedbackReplies(report)).toEqual([{ threadId: "T2", body: "Fixed in 1a2b3c4." }])
  })

  it("Answers a thread once, so a report that repeats itself doesn't comment twice", () => {
    const report = `${block("T1", "Fixed in 1a2b3c4.")}\n${block("T1", "Fixed in 1a2b3c4, again.")}`

    expect(feedbackReplies(report)).toEqual([{ threadId: "T1", body: "Fixed in 1a2b3c4." }])
  })

  it("Ignores prose that merely looks like a delimiter, so quoted markup can't become a reply", () => {
    expect(feedbackReplies("The bot asked me to --- reply T1 --- and I declined.")).toEqual([])
  })
})
