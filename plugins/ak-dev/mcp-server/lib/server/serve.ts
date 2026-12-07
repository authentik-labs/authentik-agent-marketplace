/**
 * @file MCP server entry point.
 */

import { registerGenerated, registerJob, registerLint } from "#server/checks";
import { INSTRUCTIONS } from "#server/constants";
import { registerInstall } from "#server/install";
import { registerServices } from "#server/services";
import { registerSkills } from "#server/skills";
import { registerStack } from "#server/stack";
import { registerStatus } from "#server/status";

import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";

export async function build(): Promise<McpServer> {
    const server = new McpServer(
        { name: "authentik-dev", version: "2.0.0" },
        { instructions: INSTRUCTIONS },
    );

    registerStatus(server);

    await registerSkills(server);

    registerJob(server);
    registerLint(server);
    registerGenerated(server);
    registerServices(server);
    registerStack(server);
    registerInstall(server);

    return server;
}

export async function serve(): Promise<void> {
    const server = await build();
    await server.connect(new StdioServerTransport());
}
