# authentik-dev MCP server

A local MCP server, CLI check runner, and Claude Code hook implementation for contributors working inside a `goauthentik/authentik` checkout. It holds no credentials and only touches a verified local dev database.

## Usage

### Over MCP (stdio)

The `ak-dev` plugin configures this automatically via [`plugins/ak-dev/.mcp.json`](../.mcp.json):

```bash
node plugins/ak-dev/mcp-server/main.ts serve
```

Target checkout resolution:

1. `AUTHENTIK_REPO` environment variable (if set)
2. Git toplevel of `process.cwd()` (if it contains `authentik/lib/default.yml` and `Makefile`)

When started outside an authentik checkout, `akdev_skill` still works, hooks exit `0` silently, and repo tools return a clear hint instead of crashing.

### From the CLI

Run from inside an authentik checkout (or with `AUTHENTIK_REPO=/path/to/authentik`):

```bash
node /path/to/plugins/ak-dev/mcp-server/main.ts status [--json]
node /path/to/plugins/ak-dev/mcp-server/main.ts check-gen [--json] [--regenerate schema] [--base origin/main]
node /path/to/plugins/ak-dev/mcp-server/main.ts lint-changed [--json] [--fix] [--base origin/main] [paths...]
node /path/to/plugins/ak-dev/mcp-server/main.ts stack <up|down|status|logs> [--json] [--watch] [--skip-web] [--containers]
```

## Database guard

`akdev_generated` and `akdev_stack` (`up`) verify the database guard on every call before touching the database (no server restart needed after starting Postgres with `akdev_services`):

1. `debug` is `true` (resolved via `python -m authentik.lib.config`).
2. Connection is local (loopback, Unix socket, or local container), or the host is listed in `dev_mcp.allowed_databases`.
3. Database name is `authentik` or `test_authentik`, or is listed.
4. `AUTHENTIK_TOKEN` is **not** set in the environment.
5. Read-only database inspection (`default_transaction_read_only=on`) shows no non-`dev_test` enterprise license (verified against `authentik/enterprise/public.pem`), fewer than 50 human users (excluding users tagged with `goauthentik.io/testing/e2e`), and no logins from public IPs in the last 7 days.

To allowlist a legitimate non-standard dev database, add an entry to `local.env.yml` (printed by `akdev_status`):

```yaml
dev_mcp:
    allowed_databases:
        - name: authentik
          ignore_signals: [users]
```

Allowlist changes between runs are hashed in `.git/akdev/` and surfaced back in `akdev_status`.

## Tests

```bash
pnpm test                                                                # unit tests (node:test)
AUTHENTIK_REPO=../authentik node plugins/ak-dev/mcp-server/test/smoke.ts # live stdio MCP smoke test
```
