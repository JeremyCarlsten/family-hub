import { describe, expect, it } from "vitest"

import { redactSecrets } from "./redact.mjs"

// The QA station signs into the real app as the test maker (#490), and its
// report is posted on a PR. So whatever the station's prose does, the
// credentials don't leave this machine: they're taken out on the way past.
// Spec #478 story 35 is the point — they should "stop appearing in chat
// transcripts".

const PASSWORD = "sup3r-s3cret"
const EMAIL = "qa-maker@example.com"

describe("🕵 Keeping the test account's credentials out of what gets posted", () => {
  it("Takes out a password the report quoted, which is the whole reason this exists", () => {
    const report = `Signed in with ${PASSWORD} and the plan card showed Maker.`

    expect(redactSecrets(report, [PASSWORD])).toBe("Signed in with ***** and the plan card showed Maker.")
  })

  it("Takes out every occurrence, not just the first", () => {
    expect(redactSecrets(`${PASSWORD} then ${PASSWORD}`, [PASSWORD])).toBe("***** then *****")
  })

  it("Takes out each secret it was given", () => {
    const report = `Signed in as ${EMAIL} with ${PASSWORD}.`

    expect(redactSecrets(report, [EMAIL, PASSWORD])).toBe("Signed in as ***** with *****.")
  })

  it("Leaves a clean report exactly as the station wrote it", () => {
    const report = "**QA verdict:** pass\n\nSigned in as the test maker."

    expect(redactSecrets(report, [EMAIL, PASSWORD])).toBe(report)
  })

  it("Ignores an empty or missing secret, which would otherwise redact the whole report", () => {
    expect(redactSecrets("anything at all", ["", undefined, null])).toBe("anything at all")
  })

  it("Takes out a secret holding regex characters, which a generated password often does", () => {
    const awkward = "a.b*c$d(e)"

    expect(redactSecrets(`password is ${awkward}!`, [awkward])).toBe("password is *****!")
  })

  it("Takes out a URL-encoded password, as a form post or a log line would show it", () => {
    expect(redactSecrets("password=sup3r-s3cret&next=%2Fapp", [PASSWORD])).toBe("password=*****&next=%2Fapp")
  })
})
