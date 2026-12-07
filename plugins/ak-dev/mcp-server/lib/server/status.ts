/**
 * @file `akdev_status`: what the server sees, checkout readiness, and the DB guard's verdict.
 */

import {
    LANGUAGE_SERVER_COMMANDS,
    publicEnvironment,
} from "#environment/discover";
import { checkoutMissingDeps } from "#environment/install";
import { chooseNode, describeNode } from "#environment/node";
import { DEFAULT_BASE, branch, mergeBase } from "#git";
import { inspect, suggestedAllowlist } from "#guard/verdict";
import { NOT_AUTHENTIK_REPO_MESSAGE, findAuthentikRepo } from "#repo";
import { READ_ONLY, reply } from "#server/shared";

import type { McpServer } from "@modelcontextprotocol/server";

export function registerStatus(server: McpServer): void {
    server.registerTool(
        "akdev_status",
        {
            description:
                "What the authentik dev server sees: whether this directory is an authentik " +
                "checkout, the branch and base, missing checkout dependencies, Node version " +
                "fit, how this machine runs Postgres and containers, resolved config sources, " +
                "and the database guard verdict. Call this first, or when a dev command fails.",
            annotations: READ_ONLY,
        },
        async () => {
            const root = findAuthentikRepo();

            if (!root) {
                return reply({
                    inAuthentikRepo: false,
                    cwd: process.cwd(),
                    hint: NOT_AUTHENTIK_REPO_MESSAGE,
                });
            }

            const missingDependencies = checkoutMissingDeps(root);
            const node = chooseNode(root);
            const { env, verdict } = await inspect(root);
            const notes: string[] = [];

            if (missingDependencies.length) {
                notes.push(
                    `Missing checkout dependencies: ${missingDependencies.join(", ")}. ` +
                        "Ask the person and call akdev_install (runs `make install`).",
                );
            }

            if (!node.ok) {
                notes.push(describeNode(node));
            }

            if (verdict.allowlistChanged) {
                notes.push(
                    "The database allowlist changed since the last run. Check that change.",
                );
            }

            for (const [name, found] of Object.entries(
                env?.languageServers ?? {},
            )) {
                if (found !== null) {
                    continue;
                }

                notes.push(
                    `Optional: ${name} isn't on PATH, so editors and Claude Code's LSP plugins ` +
                        `can't use it. Install: ${LANGUAGE_SERVER_COMMANDS[name]}`,
                );
            }

            return reply({
                inAuthentikRepo: true,
                repo: root,
                branch: branch(root),
                base: DEFAULT_BASE,
                mergeBase: mergeBase(root),
                missingDependencies,
                node,
                environment: env ? publicEnvironment(env) : null,
                guard: verdict,
                allowlistSuggestion: env
                    ? suggestedAllowlist(env, verdict)
                    : null,
                notes,
            });
        },
    );
}
