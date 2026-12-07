# AGENTS.md

Guide for working in `authentik-agent-marketplace`.

## What this repo is

This repository packages the **`ak-dev`** plugin for contributors to [`goauthentik/authentik`](https://github.com/goauthentik/authentik): Markdown skills, Claude Code hooks, and the `authentik-dev` local MCP server/CLI. The authentik product itself lives in a separate repo.

The same plugin is published across multiple runtimes from one tree:

| Runtime            | Entry point                                                                     |
| ------------------ | ------------------------------------------------------------------------------- |
| Claude Code plugin | `.claude-plugin/marketplace.json` → `plugins/ak-dev/.claude-plugin/plugin.json` |
| Cursor plugin      | `.cursor-plugin/marketplace.json` + `.cursor-plugin/plugin.json`                |
| Pi package         | `pi` field in `package.json`                                                    |
| `npx skills`       | `plugins/ak-dev/skills/` directly                                               |

When adding or renaming skills or bumping versions, keep those manifests and the skill table in `README.md` in sync.

## Plugin boundary rule

`ak-dev` must stay **100% self-contained** inside `plugins/ak-dev/` (no `dependencies` on other plugins, no cross-plugin imports). If an operator/admin plugin (`ak-admin`) is added later, it must be an independent sibling plugin because operator tooling (live instance + `AUTHENTIK_TOKEN`) and contributor tooling (local checkout + `no_token` guard) have opposite security models.

## Layout

```text
plugins/ak-dev/
├── .claude-plugin/plugin.json   # standalone plugin manifest
├── .mcp.json                    # launches ${CLAUDE_PLUGIN_ROOT}/mcp-server/main.ts serve
├── hooks/
│   ├── hooks.json               # SessionStart, PostToolUse, Stop
│   └── install-deps.sh          # installs mcp-server runtime deps into ${CLAUDE_PLUGIN_DATA}
├── skills/<name>/SKILL.md       # 10 contributor skills
└── mcp-server/
    ├── main.ts                  # CLI + MCP entrypoint (runs directly under Node 24+)
    ├── lib/                     # repo, git, process, versions, agent/, checks/, environment/, guard/, results/, server/
    └── test/                    # node:test unit tests + smoke.ts
```

## MCP server conventions

- TypeScript runs directly under Node's native type stripping (`node plugins/ak-dev/mcp-server/main.ts`). No build step (`tsconfig.json` is `noEmit`).
- Internal imports use the `#*` subpath alias defined in `plugins/ak-dev/mcp-server/package.json` (`#repo`, `#guard/verdict`, etc.).
- Every command resolves the target authentik checkout dynamically via `findAuthentikRepo()` (`AUTHENTIK_REPO` env var → git toplevel of `process.cwd()`). Outside an authentik checkout, hooks exit `0` silently and MCP tools return a clean non-crashing message.
- Keep `lib/repo.ts`, `lib/git.ts`, `lib/process.ts`, `lib/versions.ts`, and `lib/agent/hooks.ts` to Node built-ins only so hooks work immediately before any install.
- Tests use Node's built-in test runner (`node:test`). Unit tests must pass in CI without an authentik checkout on disk.

## Commands

Run from the repo root:

```bash
pnpm install        # install root tools + plugins/ak-dev/mcp-server workspace
pnpm run check      # oxlint + oxfmt + tsc + node --test
pnpm run fix        # oxlint --fix + oxfmt --write
pnpm run typecheck  # tsc --noEmit
pnpm test           # node --test
```

Run the live MCP smoke test against a local authentik checkout:

```bash
AUTHENTIK_REPO=/path/to/authentik node plugins/ak-dev/mcp-server/test/smoke.ts
```
