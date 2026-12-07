#!/usr/bin/env node
/**
 * @file Protocol smoke test: start the server over stdio, list the tools, and exercise them
 *   against a live authentik checkout (pass AUTHENTIK_REPO=/path/to/authentik or run from one).
 */

import { join, resolve } from "node:path";

import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const SERVER = resolve(import.meta.dirname, "..", "main.ts");
const client = new Client({ name: "ak-dev-smoke", version: "0.0.0" });

await client.connect(
    new StdioClientTransport({
        command: process.execPath,
        args: [SERVER, "serve"],
        cwd: process.env.AUTHENTIK_REPO ?? process.cwd(),
        env: process.env as Record<string, string>,
    }),
);

type Payload = Record<string, unknown>;

async function call(
    name: string,
    args: Record<string, unknown> = {},
): Promise<Payload> {
    const result = await client.callTool({ name, arguments: args });

    return (result.structuredContent ?? {}) as Payload;
}

const instructions = client.getInstructions() ?? "";

console.log(
    `server: ${client.getServerVersion()?.name}; instructions: ${instructions.length} chars`,
);

const { tools } = await client.listTools();

for (const tool of tools) {
    console.log(
        `  tool ${tool.name} readOnly=${tool.annotations?.readOnlyHint}`,
    );
}

const status = await call("akdev_status");
console.log(
    `inAuthentikRepo: ${status.inAuthentikRepo}; repo: ${status.repo ?? "none"}`,
);

const skill = await call("akdev_skill", { name: "testing" });
console.log(`skill 'testing': ${String(skill.content ?? "").length} chars`);
console.log(
    `traversal refused: ${"error" in (await call("akdev_skill", { name: "../../AGENTS" }))}`,
);

if (status.inAuthentikRepo) {
    let updates = 0;

    const lint = await client.callTool(
        { name: "akdev_lint", arguments: { paths: [join("README.md")] } },
        {
            timeout: 180_000,
            resetTimeoutOnProgress: true,
            onprogress: () => {
                updates++;
            },
        },
    );

    const lintJob = (lint.structuredContent ?? {}) as Payload;
    console.log(
        `akdev_lint: ${lintJob.state} with ${updates} progress update(s)`,
    );
}

await client.close();
