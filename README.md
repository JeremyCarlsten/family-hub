# Family Hub (working title)

A self-hostable household command center inspired by family calendar appliances. Reuse the screens and voice assistants a household already owns instead of requiring proprietary hardware.

Guardians sign in, set up their Household's Members and Google Calendars, and point each Device (starting with a jailbroken Kindle running the TRMNL KOReader plugin) at a Dashboard of today's Events. See [GLOSSARY.md](GLOSSARY.md) for the vocabulary. [The product idea](docs/idea.md) is background, not a specification; specs live in GitHub issues.

## Development

Requires Node.js 20.9+, pnpm, Docker and the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started).

```sh
pnpm install
supabase start              # local Postgres, Auth and Mailpit; applies migrations
cp .env.example .env.local  # fill in from `supabase status`; generate the two secrets
pnpm dev
```

Sign-up is invite-only. Add your email to `allowed_emails` in the local database before signing in; sign-in links arrive in Mailpit (http://127.0.0.1:54324). Google Calendar needs an OAuth client (see `.env.example`); `http://localhost` redirect URIs work without a public URL.

Never commit `.env.local` or any household data: everything household-specific is configured per Deployment.

```sh
pnpm test        # unit tests through the Device request seam
pnpm test:db     # Household isolation against local Supabase (needs `supabase start`)
pnpm lint
pnpm typecheck
pnpm build
```

See [LICENSE](LICENSE) for licensing.

## Workflow

Use [Matt Pocock's skills](https://github.com/mattpocock/skills):

`grill-with-docs` -> `to-spec` -> `to-tickets` -> `implement` -> `code-review`

Run `setup-matt-pocock-skills` when the repository and issue tracker are ready. The first discovery session should use `docs/idea.md` as input. Do not treat that file as a spec or implement its feature list wholesale.
