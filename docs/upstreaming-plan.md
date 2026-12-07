# Upstreaming Plan: Moving `ak-dev` Back into `goauthentik/authentik` Piece by Piece

This document lays out a gated, incremental path to graduate proven pieces of `ak-dev` from `authentik-community/authentik-agent-marketplace` into `goauthentik/authentik`.

The core principle: **every upstream PR must belong to a single `CODEOWNERS` team, stand on its own without agent lock-in, and only happen after the previous phase proves its value in real day-to-day use.**

```text
Phase 0: Dogfood in marketplace (2-4 weeks)
   │
   ▼  Gate: >=3 engineers keep ak-dev enabled & cite concrete CI catches
Phase 1: Zero-risk repo hygiene PRs (docs, Makefile help, optional e2e tag)
   │
   ▼  Gate: Merged cleanly, zero maintenance burden
Phase 2: Human-first CLI checks (make lint-changed / check-gen + CI drift test)
   │
   ▼  Gate: Humans run them routinely; CI drift test proves value
Phase 3: In-repo contributor skills (.agents/skills + AGENTS.md)
   │
   ▼  Gate: Skills stay fresher co-located with Makefile & code
Phase 4: Explicit decision — stay plugin-first for MCP/hooks, or add opt-in .mcp.json
```

---

## Phase 0 — Prove It in `authentik-agent-marketplace` (Now)

**What lives here:** The full self-contained `ak-dev` plugin (`skills/`, `hooks/`, `mcp-server/`).

**Goal:** Gather real evidence over 2–4 weeks of normal PR work by 3–5 engineers.

**What to track:**

- Which MCP tools actually prevent CI failures (`akdev_generated`, `akdev_lint`, `akdev_status`, `akdev_services`, `akdev_install`) vs. which are unused.
- Which skills improve answers vs. add noise.
- Whether `PostToolUse` linting and `Stop` checks help or slow down edits.
- Whether the database guard trips false positives on real contributor setups.

**Exit gate:** At least 3 teammates choose to keep `ak-dev` enabled and can point to concrete CI failures caught locally or onboarding issues avoided.

---

## Phase 1 — Zero-Risk Upstream Hygiene (No Agent Infrastructure)

Split small, uncontroversial improvements into single-owner PRs in `goauthentik/authentik`:

| PR              | Owner (`CODEOWNERS`)    | Scope                                                                                                                                                 |
| --------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1A              | `@goauthentik/docs`     | Trimmed, up-to-date `website/docs/developer-docs/setup/full-dev-environment.mdx` and `contributing.mdx`                                               |
| 1B              | `@goauthentik/backend`  | Minor `Makefile` help polish (`ci-lint-pending-migrations`) and `scripts/compose.yml` (`restart: "no"`)                                               |
| 1C _(optional)_ | `@goauthentik/frontend` | Tag Playwright e2e users/groups with `goauthentik.io/testing/e2e` — **only** if Phase 0 shows e2e test accumulation actually tripping local workflows |

**Why first:** Zero agent commitment, immediate benefit for every human contributor.

---

## Phase 2 — Human-First Verification CLI + CI Drift Guard (No MCP, No Hooks)

**What moves into `goauthentik/authentik`:**

- Pure check scripts under `scripts/node/` (or `dev/`) wired to `make dev-status`, `make lint-changed`, and `make check-gen`.
- Their unit tests wired into `.github/workflows/ci-main.yml`, including the **CI drift test** verifying every `ci-lint-*` target in `Makefile` / `ci-main.yml` and every `test-gen` path is mapped.

**What stays out of `authentik`:**

- `@modelcontextprotocol/server`, `zod`, `.mcp.json`, `.codex/config.toml`, `.claude/settings.json`.

**How `ak-dev` simplifies:**

- The marketplace MCP server becomes a thin adapter calling `make check-gen json=1` / `make lint-changed json=1` when the checkout supports them (falling back to its bundled engine on older release branches).

**Exit gate:** Human developers (not just agents) regularly run `make lint-changed` / `make check-gen`, and the CI drift test catches real CI/Makefile mismatches without causing maintenance churn.

---

## Phase 3 — Co-Locate Contributor Skills with the Code

**What moves into `goauthentik/authentik`:**

- The contributor skills that tightly couple to `Makefile` targets and repo layout (`backend`, `frontend`, `dev-environment`, `testing`, `linting`, `docs`, `contributing`, `community`) under `.agents/skills/` (symlinked from `.claude/skills`), indexed from `AGENTS.md`.
- Pure Markdown: zero runtime dependencies, zero hooks, zero CI cost.

**What stays in the marketplace (or internal):**

- `install` (belongs to a future standalone `ak-admin` operator plugin).
- `release` (only move in-repo if maintainers want release-manager runbooks alongside public code).

**Why after Phase 2:** Once the CLI checks live in-repo, skills can reference `make check-gen` and `make lint-changed` natively, and PRs that change a `Makefile` target can update the matching skill in the same commit.

---

## Phase 4 — Decide the Permanent Home for MCP & Hooks

Once `goauthentik/authentik` owns the check CLI (Phase 2) and the contributor skills (Phase 3), `ak-dev` in this marketplace is only ~200–300 lines of MCP/hook glue. At that point, choose intentionally between:

- **Option A (Recommended steady state — Plugin-first):** Keep MCP server registration and Claude/Codex hooks in `authentik-agent-marketplace`. Contributors opt in per editor without forcing `.claude/settings.json` or MCP dependencies onto the `authentik` root repo.
- **Option B (In-repo MCP):** Add thin `.mcp.json` / `.codex/config.toml` pointing at the in-repo check runner once cross-editor MCP conventions stabilize and the team wants zero-install discovery for every contributor.
