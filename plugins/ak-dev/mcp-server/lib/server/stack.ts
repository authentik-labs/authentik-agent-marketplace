/**
 * @file Register `akdev_stack` for starting, stopping, checking, and tailing logs of the full
 *   local dev stack (Postgres + S3 containers, web-watch, and `ak allinone`).
 */

import { stackDown, stackLogs, stackStatus, stackUp } from "#environment/stack";
import { JOB_NOTE, reply, requireRepoReply, runJob } from "#server/shared";

import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";

export function registerStack(server: McpServer): void {
    server.registerTool(
        "akdev_stack",
        {
            description:
                "Start, stop, inspect, or read logs for the full local authentik dev stack: " +
                "Postgres + S3 containers, `pnpm --dir web run watch`, and `uv run ak allinone`. " +
                "Assumes dependencies, local.env.yml, and migrations are already set up; verifies " +
                "the database guard before booting the backend and waits for `/-/health/ready/`. " +
                "Processes run detached with logs in `.git/akdev/logs/`. Ask the person before " +
                "`up` or `down`. For `up` and `down`: " +
                JOB_NOTE,
            inputSchema: z.object({
                action: z.enum(["up", "down", "status", "logs"]).describe("What to do."),
                watchBackend: z
                    .boolean()
                    .default(false)
                    .describe("On `up`: wrap `ak allinone` in `watchexec` for .py/.rs reloads."),
                skipWeb: z
                    .boolean()
                    .default(false)
                    .describe("On `up`: skip starting `pnpm --dir web run watch`."),
                includeContainers: z
                    .boolean()
                    .default(false)
                    .describe("On `down`: also stop the compose containers (never passes `-v`)."),
                service: z
                    .enum(["backend", "web", "all"])
                    .default("all")
                    .describe("On `logs`: which log to tail."),
                lines: z
                    .number()
                    .int()
                    .min(1)
                    .max(500)
                    .default(80)
                    .describe("On `logs`: how many trailing lines to return."),
            }),
            annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
            _meta: { "anthropic/requiresUserInteraction": true },
        },
        async ({ action, watchBackend, skipWeb, includeContainers, service, lines }, ctx) => {
            const repo = requireRepoReply();

            if ("error" in repo) {
                return repo.error;
            }

            if (action === "status") {
                return reply(await stackStatus(repo.root));
            }

            if (action === "logs") {
                return reply(stackLogs(repo.root, { service, lines }));
            }

            if (action === "down") {
                return runJob(ctx, "akdev_stack", { root: repo.root, name: "stack" }, (progress) =>
                    stackDown(repo.root, { includeContainers }, progress),
                );
            }

            return runJob(ctx, "akdev_stack", { root: repo.root, name: "stack" }, (progress) =>
                stackUp(repo.root, { watchBackend, skipWeb }, progress),
            );
        },
    );
}
