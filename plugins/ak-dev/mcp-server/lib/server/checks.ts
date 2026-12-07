/**
 * @file Register long-running lint and generated-file checks.
 */

import { checkGenerated } from "#checks/generated";
import { lint } from "#checks/lint";
import { DEFAULT_BASE } from "#git";
import { failedChecks, inspect, suggestedAllowlist } from "#guard/verdict";
import * as jobs from "#results/jobs";
import {
    JOB_NOTE,
    READ_ONLY,
    WRITES_TREE,
    refusedResult,
    reply,
    requireRepoReply,
    runJob,
} from "#server/shared";

import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod";

export function registerJob(server: McpServer): void {
    server.registerTool(
        "akdev_job",
        {
            description:
                "The state and, once finished, the result of a long-running authentik check.",
            inputSchema: z.object({
                jobId: z
                    .string()
                    .describe("The jobId a long-running tool returned."),
            }),
            annotations: READ_ONLY,
        },
        async ({ jobId }) =>
            reply(
                jobs.get(jobId) ?? {
                    error: `no job ${JSON.stringify(jobId)}; jobs are dropped when the server restarts`,
                },
            ),
    );
}

export function registerLint(server: McpServer): void {
    server.registerTool(
        "akdev_lint",
        {
            description:
                "Run the CI lint jobs that cover an authentik change (ruff, black, mypy, bandit, " +
                "cspell, clippy, rustfmt, oxlint, tsc, docs checks) with the commands CI uses. " +
                "Use before saying a change is done, or when a CI lint job failed. Writes files " +
                "only with fix=true; a missing CI placeholder file may be created. " +
                JOB_NOTE,
            inputSchema: z.object({
                paths: z
                    .array(z.string())
                    .optional()
                    .describe(
                        "Files to lint. Omit to lint everything changed since base.",
                    ),
                base: z
                    .string()
                    .default(DEFAULT_BASE)
                    .describe("Branch to compare against."),
                fix: z
                    .boolean()
                    .default(false)
                    .describe(
                        "Apply auto-fixes (black, ruff, rustfmt, oxlint, oxfmt).",
                    ),
            }),
            annotations: WRITES_TREE,
        },
        async ({ paths, base, fix }, ctx) => {
            const repo = requireRepoReply();

            if ("error" in repo) {
                return repo.error;
            }

            return runJob(
                ctx,
                "akdev_lint",
                { root: repo.root, name: "lint" },
                (progress) => lint(repo.root, paths ?? [], base, fix, progress),
            );
        },
    );
}

/**
 * Always registered; evaluates the database guard at call time so starting Postgres via
 * `akdev_services` immediately unlocks `akdev_generated` without restarting the MCP server.
 */
export function registerGenerated(server: McpServer): void {
    server.registerTool(
        "akdev_generated",
        {
            description:
                "Check whether authentik's generated files are stale after a code change: " +
                "missing Django migrations, schema.yml, blueprints/schema.json, the API " +
                "clients, and locales. Evaluates the database guard before running Django. " +
                "Use after changing a model, serializer, viewset or API view. " +
                JOB_NOTE,
            inputSchema: z.object({
                regenerate: z
                    .enum(["none", "schema"])
                    .default("none")
                    .describe(
                        "'schema' rewrites schema.yml and blueprints/schema.json.",
                    ),
                base: z
                    .string()
                    .default(DEFAULT_BASE)
                    .describe("Branch to compare against."),
            }),
            annotations: WRITES_TREE,
        },
        async ({ regenerate, base }, ctx) => {
            const repo = requireRepoReply();

            if ("error" in repo) {
                return repo.error;
            }

            const { env, verdict } = await inspect(repo.root);

            if (!verdict.ok) {
                const failed = failedChecks(verdict);
                const summary = failed
                    .map((c) => `${c.name}: ${c.detail}`)
                    .join("; ");

                return refusedResult(
                    "akdev_generated",
                    `Database guard refused: ${summary}`,
                    {
                        guard: verdict,
                        allowlistSuggestion: env
                            ? suggestedAllowlist(env, verdict)
                            : null,
                    },
                );
            }

            return runJob(
                ctx,
                "akdev_generated",
                { root: repo.root, name: "generated" },
                (progress) =>
                    checkGenerated(repo.root, regenerate, base, progress),
            );
        },
    );
}
