// @ts-check

import { PROTECTED_BRANCHES, isFactorySession } from "../identity.mjs"

/**
 * @typedef {{ decision: "allow" } | { decision: "block", reason: string }} Verdict
 */

/** @type {Verdict} */
const ALLOW = Object.freeze({ decision: "allow" })

/**
 * Decides whether a shell command (Claude Code's Bash or PowerShell tool) may
 * go ahead. Only factory sessions are guarded; the maintainer's own sessions
 * are always allowed.
 *
 * Blocked in a factory session: merging a PR (`gh pr merge`, the REST merge
 * endpoint, the GraphQL mutation), pushing to master/main (explicitly, via a
 * wildcard refspec, via HEAD or a bare push while master is checked out, or
 * via --all/--mirror), and force-pushing. Commands nested in `bash -c`,
 * `sh -c`, `eval`, `env` or `command` are checked too.
 *
 * This is a guardrail against an agent's mistakes, not a sandbox against a
 * determined one: git aliases, `$(…)` substitution, scripts written to disk,
 * a `cd` before a bare `git push`, or a per-command git identity are not
 * caught. The CI master-push check is the server-side backstop.
 *
 * @param {object} input
 * @param {string} input.command the command line
 * @param {Record<string, string | undefined>} input.env the session's environment
 * @param {string} [input.currentBranch] the checked-out branch in the
 *   command's working directory; undefined when it couldn't be determined
 * @returns {Verdict}
 */
export function decideShellCommand({ command, env, currentBranch }) {
  if (!isFactorySession(env)) return ALLOW

  const reason = commandLineBlockReason(command, currentBranch)
  return reason ? { decision: "block", reason } : ALLOW
}

/**
 * @param {string} commandLine
 * @param {string | undefined} currentBranch
 * @returns {string | null}
 */
function commandLineBlockReason(commandLine, currentBranch) {
  for (const words of splitIntoSimpleCommands(commandLine)) {
    const reason = blockReason(words, currentBranch)
    if (reason) return reason
  }
  return null
}

/** Programs that run the rest of the line as a command (`env git push …`). */
const PASS_THROUGH_PROGRAMS = ["env", "command", "exec", "nohup", "time", "sudo"]
/** Shells whose `-c` argument is itself a command line. */
const SHELLS = ["bash", "sh", "zsh", "dash"]

/**
 * @param {string[]} words
 * @param {string | undefined} currentBranch
 * @returns {string | null}
 */
function blockReason(words, currentBranch) {
  const [program, ...args] = withoutCommandPrefixes(words)
  if (program === undefined) return null

  // A nested command line runs as a command of its own.
  if (SHELLS.some((shell) => isProgram(program, shell)) && args.includes("-c")) {
    const script = args[args.indexOf("-c") + 1]
    return script === undefined ? null : commandLineBlockReason(script, currentBranch)
  }
  if (program === "eval") return commandLineBlockReason(args.join(" "), currentBranch)

  if (isProgram(program, "gh") && mergesPullRequest(args)) {
    return "Factory sessions may not merge pull requests. Only the maintainer merges; leave the PR open for review."
  }
  if (isProgram(program, "git")) {
    const pushArgs = gitSubcommandArgs(args, "push")
    if (pushArgs) return pushBlockReason(pushArgs, currentBranch)
  }
  return null
}

/**
 * Drops `VAR=value` assignments and pass-through programs (with their own
 * options and assignments) from the front of a command.
 *
 * @param {string[]} words
 * @returns {string[]}
 */
function withoutCommandPrefixes(words) {
  let i = 0
  let afterPassThrough = false
  while (i < words.length) {
    const word = words[i]
    if (PASS_THROUGH_PROGRAMS.some((program) => isProgram(word, program))) {
      afterPassThrough = true
    } else if (!/^[A-Za-z_][A-Za-z0-9_]*=/.test(word) && !(afterPassThrough && word.startsWith("-"))) {
      break
    }
    i += 1
  }
  return words.slice(i)
}

/**
 * `gh pr merge`, the REST merge endpoint, or the GraphQL merge mutation.
 *
 * @param {string[]} ghArgs
 * @returns {boolean}
 */
function mergesPullRequest(ghArgs) {
  if (ghArgs[0] === "pr" && ghArgs[1] === "merge") return true
  return ghArgs[0] === "api" && ghArgs.some((arg) => /\/pulls\/\d+\/merge\b|mergePullRequest/.test(arg))
}

/**
 * True when `word` invokes `name`, by bare name or path, with or without
 * `.exe` (Windows).
 *
 * @param {string} word
 * @param {string} name
 * @returns {boolean}
 */
function isProgram(word, name) {
  return new RegExp(`(^|[\\\\/])${name}(\\.exe)?$`, "i").test(word)
}

/**
 * @param {string[]} args the arguments after `git push`
 * @param {string | undefined} currentBranch
 * @returns {string | null}
 */
function pushBlockReason(args, currentBranch) {
  const { options, positionals } = splitPushArgs(args)
  const refspecs = positionals.slice(1)
  if (options.some(isForceOption) || refspecs.some((refspec) => refspec.startsWith("+"))) {
    return "Factory sessions may not force-push. Add a new commit instead of rewriting history, or escalate to the maintainer."
  }
  if (options.includes("--all") || options.includes("--mirror")) {
    return "Factory sessions may not push every branch (--all/--mirror), because that includes master. Push the work branch by name."
  }
  // No refspec pushes the current branch; HEAD names it explicitly.
  const destinations = (refspecs.length > 0 ? refspecs : ["HEAD"]).map((refspec) => {
    const destination = destinationBranch(refspec)
    return destination === "HEAD" ? currentBranch : destination
  })
  if (destinations.some((destination) => destination === undefined)) {
    return "Factory sessions may not push without naming the branch when the current branch is unknown. Push with an explicit branch name, e.g. `git push origin feature/123-thing`."
  }
  if (destinations.some((destination) => destination !== undefined && writesProtectedBranch(destination))) {
    return "Factory sessions may not push to master or main. Push the work branch and open a PR; only the maintainer merges to master."
  }
  return null
}

/**
 * True when a destination branch is master/main, or is a wildcard pattern
 * (`*`) that matches either.
 *
 * @param {string} destination
 * @returns {boolean}
 */
function writesProtectedBranch(destination) {
  const pattern = new RegExp(
    `^${destination.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`,
  )
  return PROTECTED_BRANCHES.some((branch) => pattern.test(branch))
}

/** `git push` options that take a separate value word. */
const PUSH_OPTIONS_WITH_VALUE = ["-o", "--push-option", "--repo", "--receive-pack", "--exec"]

/**
 * @param {string[]} args
 * @returns {{ options: string[], positionals: string[] }}
 */
function splitPushArgs(args) {
  /** @type {string[]} */
  const options = []
  /** @type {string[]} */
  const positionals = []
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]
    if (arg === "--") {
      positionals.push(...args.slice(i + 1))
      break
    }
    if (arg.startsWith("-")) {
      options.push(arg)
      if (PUSH_OPTIONS_WITH_VALUE.includes(arg)) i += 1
    } else {
      positionals.push(arg)
    }
  }
  return { options, positionals }
}

/**
 * `--force`, `--force-with-lease[=…]`, `--force-if-includes`, or a short
 * option cluster containing `f` (`-f`, `-uf`).
 *
 * @param {string} option
 * @returns {boolean}
 */
function isForceOption(option) {
  if (option.startsWith("--")) return option === "--force" || option.startsWith("--force-")
  return option.slice(1).includes("f")
}

/**
 * The branch a refspec writes to: `src:dst` writes dst, a bare `src` writes
 * the branch of the same name.
 *
 * @param {string} refspec
 * @returns {string}
 */
function destinationBranch(refspec) {
  const spec = refspec.startsWith("+") ? refspec.slice(1) : refspec
  const colon = spec.lastIndexOf(":")
  const destination = colon === -1 ? spec : spec.slice(colon + 1)
  return destination.replace(/^refs\/heads\//, "")
}

/** Git's global options that take a separate value word. */
const GIT_OPTIONS_WITH_VALUE = ["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path"]

/**
 * If the arguments to `git` run `<subcommand>` (after any git global
 * options), returns the subcommand's arguments; otherwise null.
 *
 * @param {string[]} gitArgs
 * @param {string} subcommand
 * @returns {string[] | null}
 */
function gitSubcommandArgs(gitArgs, subcommand) {
  let i = 0
  while (i < gitArgs.length && gitArgs[i].startsWith("-")) {
    i += GIT_OPTIONS_WITH_VALUE.includes(gitArgs[i]) ? 2 : 1
  }
  return gitArgs[i] === subcommand ? gitArgs.slice(i + 1) : null
}

const OPERATORS = ["&&", "||", ";", "|", "&", "\n"]

/**
 * Splits a shell command line into its simple commands (separated by
 * `&&`, `||`, `;`, `|`, `&` or newlines), each as a list of unquoted words.
 * A best-effort POSIX-ish tokenizer: enough to see what a command runs, not
 * a full shell parser.
 *
 * @param {string} command
 * @returns {string[][]}
 */
function splitIntoSimpleCommands(command) {
  /** @type {string[][]} */
  const commands = []
  /** @type {string[]} */
  let words = []
  let word = ""
  let inWord = false
  let i = 0

  const endWord = () => {
    if (inWord) words.push(word)
    word = ""
    inWord = false
  }
  const endCommand = () => {
    endWord()
    if (words.length > 0) commands.push(words)
    words = []
  }

  while (i < command.length) {
    const ch = command[i]
    const operator = OPERATORS.find((op) => command.startsWith(op, i))
    if (operator) {
      endCommand()
      i += operator.length
    } else if (ch === " " || ch === "\t" || ch === "\r") {
      endWord()
      i += 1
    } else if (ch === "'") {
      const close = command.indexOf("'", i + 1)
      const end = close === -1 ? command.length : close
      word += command.slice(i + 1, end)
      inWord = true
      i = end + 1
    } else if (ch === '"') {
      i += 1
      while (i < command.length && command[i] !== '"') {
        if (command[i] === "\\" && i + 1 < command.length) i += 1
        word += command[i]
        i += 1
      }
      inWord = true
      i += 1
    } else if (ch === "\\" && i + 1 < command.length) {
      if (command[i + 1] !== "\n") word += command[i + 1]
      inWord = true
      i += 2
    } else {
      word += ch
      inWord = true
      i += 1
    }
  }
  endCommand()
  return commands
}
