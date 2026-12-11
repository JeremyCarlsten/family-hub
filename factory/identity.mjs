// @ts-check

/**
 * How the factory (#478) is recognised, locally and in CI. This is the one
 * place these conventions are defined: the guardrail hook, the master-push CI
 * check and the factory launcher all read from here.
 *
 * Plain .mjs with JSDoc types so the Claude Code hook and the CI check run on
 * bare `node` with no install or build step.
 */

/**
 * A factory session is a Claude Code session started by the factory's
 * launcher, which sets this variable to "1" in the agent's environment. The
 * maintainer's interactive sessions never set it, so the guardrails stay out
 * of their way.
 */
export const FACTORY_SESSION_ENV_VAR = "FACTORY_SESSION"

/**
 * The branches only the maintainer merges into (they deploy to production).
 * Factory sessions never push to them; CI fails factory commits landing on
 * them outside a PR merge.
 */
export const PROTECTED_BRANCHES = Object.freeze(["master", "main"])

/**
 * The committer identity every factory commit is made with. The author stays
 * the maintainer (from their own git config), because Vercel only deploys
 * commits authored by the maintainer. GitHub rewrites the committer when it
 * merges a PR, which is fine: the master-push check only needs to spot factory
 * commits that reach master without such a merge.
 */
export const FACTORY_GIT_IDENTITY = Object.freeze({
  name: "Family Hub Factory",
  email: "factory@family-hub.invalid",
})

/**
 * @param {Record<string, string | undefined>} env
 * @returns {boolean}
 */
export function isFactorySession(env) {
  return env[FACTORY_SESSION_ENV_VAR] === "1"
}

/**
 * The environment the factory launcher adds to every agent it starts: the
 * session marker plus the factory committer identity.
 *
 * @returns {Record<string, string>}
 */
export function factorySessionEnv() {
  return {
    [FACTORY_SESSION_ENV_VAR]: "1",
    GIT_COMMITTER_NAME: FACTORY_GIT_IDENTITY.name,
    GIT_COMMITTER_EMAIL: FACTORY_GIT_IDENTITY.email,
  }
}

/**
 * A factory commit carries the factory email as its committer (or, for
 * commits made before factory sessions kept the maintainer as author, as its
 * author). Matching on email (not commit-message trailers) keeps the maintainer's own
 * squash commits, whose messages quote the PR's commit messages, from being
 * mistaken for factory commits.
 *
 * @param {{ authorEmail: string, committerEmail: string }} commit
 * @returns {boolean}
 */
export function isFactoryCommit({ authorEmail, committerEmail }) {
  return [authorEmail, committerEmail].some(
    (email) => email.trim().toLowerCase() === FACTORY_GIT_IDENTITY.email,
  )
}
