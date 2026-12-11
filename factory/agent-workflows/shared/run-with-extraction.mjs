// @ts-check

import { Output, run } from "@ai-hero/sandcastle"

/**
 * Runs an agent to do the work, then resumes its session to extract the
 * result from an XML tag, so the agent never has to format its answer while
 * working. After sandcastle's `.sandcastle/agent-workflows/shared/run-with-extraction.ts`.
 *
 * @param {Omit<import("@ai-hero/sandcastle").RunOptions, "output"> & {
 *   tag: string,
 *   extractionPrompt: string,
 *   maxRetries?: number,
 * }} options
 * @returns {Promise<string>} the contents of the extracted tag
 */
export async function runWithExtraction({ tag, extractionPrompt, maxRetries = 2, ...produceOptions }) {
  const produce = await run(produceOptions)
  const sessionId = produce.iterations.at(-1)?.sessionId
  if (!sessionId) throw new Error("Cannot extract the station's result: the agent run had no session id.")

  const extraction = await run({
    ...produceOptions,
    promptFile: undefined,
    promptArgs: undefined,
    name: produceOptions.name ? `${produceOptions.name} (extract)` : undefined,
    prompt: extractionPrompt,
    resumeSession: sessionId,
    output: Output.string({ tag, maxRetries }),
  })
  return /** @type {string} */ (extraction.output)
}
