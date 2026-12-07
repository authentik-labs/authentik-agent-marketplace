/**
 * @file Locate the plugin directory and the target authentik checkout.
 *   Node built-ins only, so hooks work even before plugin dependencies are installed.
 */

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

/**
 * Git plumbing commands need no user config, and an unreadable global config is fatal to git.
 */
export const GIT_ENV = {
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
};

/**
 * `plugins/ak-dev/mcp-server/lib/` → `plugins/ak-dev/`.
 */
export const PLUGIN_ROOT = resolve(import.meta.dirname, "..", "..");

/**
 * Skills bundled inside the `ak-dev` plugin.
 */
export const SKILLS_DIR = join(PLUGIN_ROOT, "skills");

/**
 * Whether `dir` looks like a `goauthentik/authentik` source checkout.
 */
export function isAuthentikRepo(dir: string): boolean {
    return (
        existsSync(join(dir, "authentik", "lib", "default.yml")) &&
        existsSync(join(dir, "Makefile"))
    );
}

/**
 * Locate the target authentik checkout from `AUTHENTIK_REPO` or the enclosing git repo of `cwd`.
 * Returns `null` when invoked outside an authentik checkout so global plugin installs stay quiet.
 */
export function findAuthentikRepo(
    cwd = process.cwd(),
    env: NodeJS.ProcessEnv = process.env,
): string | null {
    const explicit = env.AUTHENTIK_REPO?.trim();

    if (explicit) {
        const candidate = resolve(cwd, explicit);

        return isAuthentikRepo(candidate) ? candidate : null;
    }

    try {
        const top = execFileSync("git", ["rev-parse", "--show-toplevel"], {
            cwd,
            encoding: "utf8",
            env: { ...env, ...GIT_ENV },
            stdio: ["ignore", "pipe", "pipe"],
            timeout: 10_000,
        }).trim();

        if (top && isAuthentikRepo(top)) {
            return top;
        }
    } catch {
        // Not inside a git working tree; check cwd directly below.
    }

    const here = resolve(cwd);

    return isAuthentikRepo(here) ? here : null;
}

export const NOT_AUTHENTIK_REPO_MESSAGE =
    "Not inside a goauthentik/authentik checkout. Run from an authentik repo or set AUTHENTIK_REPO.";
