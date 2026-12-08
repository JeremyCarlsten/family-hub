# Family Hub (working title)

A self-hostable household command center inspired by family calendar appliances. Reuse the screens and voice assistants a household already owns instead of requiring proprietary hardware.

This repository is at the discovery stage. The Next.js shell is intentionally empty of domain features.

Start with [the product idea](docs/idea.md). It is not an approved specification.

## Development

Requires Node.js 20.9+ and pnpm (use a currently supported Node LTS release).

```sh
pnpm install
pnpm dev
```

Open http://localhost:3000. For a local-network preview on a trusted network only, use `pnpm dev --hostname 0.0.0.0`. The starter has no authentication and must not be used to store real household data or be exposed to the internet.

```sh
pnpm lint
pnpm typecheck
pnpm build
pnpm start
```

The scaffold was prepared manually offline; dependencies, lockfile, lint and build still need verification. Commit the generated `pnpm-lock.yaml` after installation. See [LICENSE](LICENSE) for licensing.

## Workflow

Use [Matt Pocock's skills](https://github.com/mattpocock/skills):

`grill-with-docs` -> `to-spec` -> `to-tickets` -> `implement` -> `code-review`

Run `setup-matt-pocock-skills` when the repository and issue tracker are ready. The first discovery session should use `docs/idea.md` as input. Do not treat that file as a spec or implement its feature list wholesale.
