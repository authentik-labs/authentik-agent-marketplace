# authentik Agent Marketplace

Agent skills, hooks, and a local MCP server for contributors working on [authentik](https://github.com/goauthentik/authentik).

## Quick start

### Claude Code

```text
/plugin marketplace add authentik-community/authentik-agent-marketplace
/plugin install ak-dev@authentik-marketplace
```

Open any `goauthentik/authentik` checkout and start working:

- Skills auto-load when you ask how to set up, run, test, lint, build docs, open a PR, or cut a release.
- The `SessionStart` hook installs the MCP server's runtime dependencies automatically (cached in `${CLAUDE_PLUGIN_DATA}`) and stays completely silent outside an authentik checkout.
- The `authentik-dev` MCP server starts automatically—no config file or manual build step needed.

### OpenAI Codex

Clone this repository once, install dependencies (`pnpm install`), and point Codex at the MCP server in `~/.codex/config.toml` (or in your authentik checkout's `.codex/config.toml`):

```toml
[mcp_servers.authentik-dev]
command = "node"
args = ["/path/to/authentik-agent-marketplace/plugins/ak-dev/mcp-server/main.ts", "serve"]
```

You can also copy or symlink `plugins/ak-dev/skills/*` into `~/.codex/skills/`, or let Codex read skills through the `akdev_skill` MCP tool.

### Cursor / Pi / `npx skills`

- **Cursor:** Add `authentik-community/authentik-agent-marketplace` from `.cursor-plugin/marketplace.json`.
- **Pi:** Add `authentik-community/authentik-agent-marketplace` via **Settings > Rules > Add Rule > Remote Rule (GitHub)**.
- **`npx skills`:** `npx skills add https://github.com/authentik-community/authentik-agent-marketplace`
- **Manual copy:** Copy `plugins/ak-dev/skills/*` into `~/.claude/skills/`, `~/.cursor/skills/`, `~/.codex/skills/`, `~/.config/opencode/skills/`, or `~/.pi/agent/skills/`.

## What's inside `ak-dev`

`ak-dev` is a single, self-contained plugin for contributing to `goauthentik/authentik`. It holds **no credentials**, refuses to touch any database that looks like production, and silently no-ops when run outside an authentik checkout.

### MCP server (`authentik-dev`)

Written in TypeScript and run directly under Node 24+ (`node …/mcp-server/main.ts serve`, no build step). See [`plugins/ak-dev/mcp-server/README.md`](plugins/ak-dev/mcp-server/README.md) for the database guard and CLI usage.

| Tool              | Does                                                                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `akdev_status`    | Checks repo detection, branch, missing checkout deps, Node version fit, Postgres/container setup, and DB guard verdict                     |
| `akdev_generated` | Checks missing Django migrations, `schema.yml`, `blueprints/schema.json`, locales, and API client staleness (same checks as CI `test-gen`) |
| `akdev_lint`      | Runs the CI lint jobs covering files changed since `origin/main`, using CI's exact commands                                                |
| `akdev_services`  | Starts or stops `scripts/compose.yml` (`postgresql`, `s3`) without dropping volumes                                                        |
| `akdev_stack`     | Starts, stops, checks, or tails logs for the full runtime stack (containers + `web-watch` + `ak allinone`, waiting for `/-/health/ready/`) |
| `akdev_install`   | Runs `make install` in a fresh checkout with progress updates and nvm Node auto-selection                                                  |
| `akdev_skill`     | Reads any bundled skill (for clients without native skill loading)                                                                         |
| `akdev_job`       | Polls a long-running check when the client doesn't send a progress token                                                                   |

### Skills

| Skill             | Use it to                                                                        |
| ----------------- | -------------------------------------------------------------------------------- |
| `dev-environment` | Go from a fresh clone to a running stack you can log into, or reset a broken one |
| `backend`         | Run the server and worker, and take a model change to a committed migration      |
| `frontend`        | Run the web UI with live reload, build `web/dist`, and debug stale UI edits      |
| `docs`            | Preview docs or integration guides and run the checks CI runs                    |
| `testing`         | Run only the tests near your change, watch an e2e test, or chase a flaky one     |
| `linting`         | Fix lint before pushing and reproduce any failing CI lint job locally            |
| `contributing`    | Take a branch to a well-formed PR: title, description, backports, licensing      |
| `community`       | Route a bug, security report, idea, or question to the right venue               |
| `release`         | Run a release as release manager: branch-off, changelog, RCs, publish, follow-up |
| `install`         | Route self-hosting / deployment questions away from contributor `make` targets   |

### Hooks (Claude Code)

Defined in [`plugins/ak-dev/hooks/hooks.json`](plugins/ak-dev/hooks/hooks.json). All hooks exit cleanly with no output outside an authentik checkout:

- **`SessionStart`:** Installs MCP server dependencies into `${CLAUDE_PLUGIN_DATA}` when `package.json` changes, then injects a concise summary of available skills, missing checkout deps, and Node mismatches.
- **`PostToolUse` (`Write|Edit`):** Runs fast single-file `ruff`/`black` or `oxlint` checks on edited files and reminds the agent when a schema/model file changed.
- **`Stop`:** Blocks once per session if model/serializer/view/API files changed without a matching `akdev_generated` run against the current tree.

## Why only `ak-dev`?

Operator tooling (talking to a live authentik instance with `AUTHENTIK_URL` and `AUTHENTIK_TOKEN`) and contributor tooling (working inside a local git checkout where `AUTHENTIK_TOKEN` is explicitly forbidden by the database guard) have opposite security models. Keeping `ak-dev` self-contained avoids cross-plugin dependency issues; any future `ak-admin` plugin will ship as a completely independent sibling.

## Long-term plan

See [`docs/upstreaming-plan.md`](docs/upstreaming-plan.md) for the gated, piece-by-piece plan to move proven pieces (human CLI checks, CI drift tests, and contributor skills) into `goauthentik/authentik` once the team validates them here.

## Development

```bash
pnpm install        # install root lint/typecheck tools and the mcp-server workspace
pnpm run check      # oxlint + oxfmt + tsc + node --test
pnpm run fix        # oxlint --fix + oxfmt --write
```
