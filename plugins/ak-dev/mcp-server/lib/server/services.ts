/**
 * @file Register tool for managing authentik's local dev containers.
 */

import { containerRuntime } from "#environment/runtime";
import { COMPOSE_FILE, SERVICES, services } from "#environment/services";
import { JOB_NOTE, reply, requireRepoReply, runJob } from "#server/shared";

import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";

export function registerServices(server: McpServer): void {
    server.registerTool(
        "akdev_services",
        {
            description:
                `Bring authentik's dev containers (${COMPOSE_FILE}: ${SERVICES.join(", ")}) up ` +
                "or down with Docker or Podman Compose. 'up' pulls images on first use and " +
                "waits for Postgres; 'down' removes the containers but keeps their volumes, so " +
                "the data comes back with 'up'. 'status' lists them. Ask the person before 'up' " +
                "or 'down'. For 'up' and 'down': " +
                JOB_NOTE,
            inputSchema: z.object({
                action: z
                    .enum(["up", "down", "status"])
                    .describe("What to do."),
            }),
            annotations: {
                readOnlyHint: false,
                destructiveHint: false,
                openWorldHint: true,
            },
            _meta: { "anthropic/requiresUserInteraction": true },
        },
        async ({ action }, ctx) => {
            const repo = requireRepoReply();

            if ("error" in repo) {
                return repo.error;
            }

            const runtime = await containerRuntime(true);

            if (action === "status") {
                return reply(await services(repo.root, runtime, "status"));
            }

            return runJob(
                ctx,
                "akdev_services",
                { root: repo.root, name: "services" },
                (progress) => services(repo.root, runtime, action, progress),
            );
        },
    );
}
