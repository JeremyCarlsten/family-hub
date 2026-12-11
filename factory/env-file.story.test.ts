import { describe, expect, it } from "vitest"

import { parseEnvFile } from "./env-file.mjs"

// The QA station reads the test maker's credentials out of the same
// .env.local the run-app skill uses (#490, spec #478 story 35), so they never
// come from a prompt, a comment or the repo.

describe("🔑 Reading the local env file", () => {
  it("Reads a plain key and value, which is what the credentials are", () => {
    expect(parseEnvFile("TEST_MAKER_EMAIL=qa@example.com")).toMatchObject({
      TEST_MAKER_EMAIL: "qa@example.com",
    })
  })

  it("Strips quotes, since a password with punctuation is usually quoted", () => {
    expect(parseEnvFile(`TEST_MAKER_PASSWORD="a b#c"`).TEST_MAKER_PASSWORD).toBe("a b#c")
    expect(parseEnvFile("TEST_MAKER_PASSWORD='a b#c'").TEST_MAKER_PASSWORD).toBe("a b#c")
  })

  it("Keeps an unquoted value's own = signs, which a token often has", () => {
    expect(parseEnvFile("KEY=abc=def==").KEY).toBe("abc=def==")
  })

  it("Ignores comments and blank lines", () => {
    expect(parseEnvFile("# a note\n\nKEY=value\n")).toEqual({ KEY: "value" })
  })

  it("Ignores a trailing comment on an unquoted value", () => {
    expect(parseEnvFile("KEY=value # why").KEY).toBe("value")
  })

  it("Reads a line written with export, as a shell-style file has it", () => {
    expect(parseEnvFile("export KEY=value").KEY).toBe("value")
  })

  it("Takes the last of a repeated key, which is what a shell would do", () => {
    expect(parseEnvFile("KEY=first\nKEY=second").KEY).toBe("second")
  })

  it("Reads an empty value as empty rather than missing, so a blank credential is still a blank", () => {
    expect(parseEnvFile("TEST_MAKER_PASSWORD=")).toEqual({ TEST_MAKER_PASSWORD: "" })
  })

  it("Finds nothing in a file with nothing in it", () => {
    expect(parseEnvFile("")).toEqual({})
  })
})
