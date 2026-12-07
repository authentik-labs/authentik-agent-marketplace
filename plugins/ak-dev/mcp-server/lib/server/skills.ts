/**
 * @file Expose bundled `ak-dev` skills through MCP.
 */

import { SKILLS_DIR, listSkills, readSkill } from "#agent/skills";
import { READ_ONLY, reply } from "#server/shared";

import type { McpServer } from "@modelcontextprotocol/server";
import { loadSkills } from "@modelcontextprotocol/server/ext/skills/node";
import * as z from "zod";

export async function registerSkills(server: McpServer): Promise<void> {
    server.registerTool(
        "akdev_skill",
        {
            description:
                "Read one of authentik's contributor skills: how to set up the dev environment, " +
                "run the backend or frontend, run tests, fix lint, write docs, open a PR, " +
                "install authentik, or cut a release. Use before answering how-to questions.",
            inputSchema: z.object({
                name: z
                    .string()
                    .optional()
                    .describe(
                        "Skill to read, such as 'testing'. Omit to list all skills.",
                    ),
            }),
            annotations: READ_ONLY,
        },
        async ({ name }) => {
            if (!name) {
                return reply({ skills: await listSkills() });
            }

            const content = readSkill(name);

            return reply(
                content === null
                    ? {
                          error: `no skill named ${JSON.stringify(name)}`,
                          skills: await listSkills(),
                      }
                    : { name, content },
            );
        },
    );

    try {
        (await loadSkills(SKILLS_DIR)).attach(server);
    } catch (error) {
        process.stderr.write(
            `skills extension not attached: ${(error as Error).message}\n`,
        );
    }
}
