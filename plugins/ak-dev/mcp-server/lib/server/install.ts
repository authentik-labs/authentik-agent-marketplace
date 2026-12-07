/**
 * @file Register `akdev_install` for setting up a fresh authentik checkout via `make install`.
 */

import { installCheckout } from "#environment/install";
import { JOB_NOTE, requireRepoReply, runJob } from "#server/shared";

import type { McpServer } from "@modelcontextprotocol/server";

export function registerInstall(server: McpServer): void {
    server.registerTool(
        "akdev_install",
        {
            description:
                "Install the target authentik checkout's development dependencies with " +
                "`make install` (Node, web, and Python packages; takes several minutes and " +
                "downloads from the network). Automatically selects an nvm-installed Node when " +
                "the active version doesn't fit package.json. Ask the person before calling it. " +
                JOB_NOTE,
            annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                openWorldHint: true,
            },
            _meta: { "anthropic/requiresUserInteraction": true },
        },
        async (ctx) => {
            const repo = requireRepoReply();

            if ("error" in repo) {
                return repo.error;
            }

            return runJob(ctx, "akdev_install", null, (progress) =>
                installCheckout(repo.root, progress),
            );
        },
    );
}
