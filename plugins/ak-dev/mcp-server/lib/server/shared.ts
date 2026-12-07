/**
 * @file Shared pieces of the MCP tool definitions.
 */

import { NOT_AUTHENTIK_REPO_MESSAGE, findAuthentikRepo } from "#repo";
import * as jobs from "#results/jobs";
import type { Progress } from "#results/progress";
import { Result } from "#results/result";

import type {
    ServerContext,
    ToolAnnotations,
} from "@modelcontextprotocol/server";

export const READ_ONLY: ToolAnnotations = {
    readOnlyHint: true,
    destructiveHint: false,
    openWorldHint: false,
};

export const WRITES_TREE: ToolAnnotations = {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
};

/**
 * A tool result with the same data as text and as structured content.
 */
export function reply(data: object, isError = false) {
    const structured = JSON.parse(JSON.stringify(data)) as Record<
        string,
        unknown
    >;

    return {
        content: [
            {
                type: "text" as const,
                text: JSON.stringify(structured, null, 2),
            },
        ],
        structuredContent: structured,
        ...(isError ? { isError: true } : {}),
    };
}

/**
 * Resolve the target authentik checkout, or return a clear tool error response.
 */
export function requireRepoReply():
    | { root: string }
    | { error: ReturnType<typeof reply> } {
    const root = findAuthentikRepo();

    if (!root) {
        return {
            error: reply(
                {
                    inAuthentikRepo: false,
                    cwd: process.cwd(),
                    error: NOT_AUTHENTIK_REPO_MESSAGE,
                },
                true,
            ),
        };
    }

    return { root };
}

/**
 * Build a clean failed Result when a tool is refused before running (e.g., DB guard failure).
 */
export function refusedResult(
    tool: string,
    headline: string,
    data: Record<string, unknown>,
) {
    const result = new Result(tool);
    result.fail();
    result.data = data;
    result.finish(headline);

    return reply(result.toJSON(), true);
}

/**
 * Tool description text for a tool that runs through {@linkcode runJob}.
 */
export const JOB_NOTE =
    "When the client sends a progress token, the call reports each step as progress and " +
    "returns the finished result; otherwise it returns a jobId to poll with akdev_job. Either " +
    "way the run is a job, and the first progress message names it, so a call that times out " +
    "can be picked up with akdev_job.";

/**
 * Run `fn` as a job, reporting progress when the client supports it.
 */
export async function runJob(
    ctx: ServerContext,
    tool: string,
    storeAs: { root: string; name: string } | null,
    fn: (progress: Progress) => Promise<Result>,
) {
    const token = ctx.mcpReq._meta?.progressToken;

    const progress: Progress = (done, total, message) => {
        if (token === undefined) {
            return;
        }

        const params = {
            progressToken: token,
            progress: done,
            total: total || undefined,
            message,
        };

        ctx.mcpReq
            .notify({ method: "notifications/progress", params })
            .catch(() => {});
    };

    const job = jobs.start(tool, storeAs, () => fn(progress));

    if (token === undefined) {
        return reply(job);
    }

    progress(0, 0, `job ${job.jobId} started`);

    return reply((await jobs.wait(job.jobId)) ?? job);
}
