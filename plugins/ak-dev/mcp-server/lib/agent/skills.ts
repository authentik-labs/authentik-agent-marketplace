/**
 * @file Read bundled plugin skills for clients that do not load them directly.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { delegateImportError } from "#optional";
import { SKILLS_DIR } from "#repo";

export { SKILLS_DIR };

export interface SkillSummary {
    name: string;
    description: string;
}

/**
 * Skill names from the bundled plugin skills directory. Works without third-party dependencies.
 */
export function skillNames(dir = SKILLS_DIR): string[] {
    return readdirSync(dir)
        .filter((name) => {
            try {
                return statSync(join(dir, name, "SKILL.md")).isFile();
            } catch {
                return false;
            }
        })
        .sort();
}

export async function listSkills(dir = SKILLS_DIR): Promise<SkillSummary[]> {
    const yaml = await import("yaml").catch(delegateImportError);

    return skillNames(dir).map((name) => {
        const text = readFileSync(join(dir, name, "SKILL.md"), "utf8");
        const front = /^---\n([\s\S]*?)\n---/.exec(text)?.[1];
        const meta: unknown = front && yaml ? yaml.parse(front) : {};

        const description =
            meta && typeof meta === "object"
                ? (meta as { description?: unknown }).description
                : "";

        return {
            name,
            description: String(description ?? "")
                .replace(/\s+/g, " ")
                .trim(),
        };
    });
}

/**
 * A skill's SKILL.md by name. Only known skill directory names resolve, so paths can't escape.
 */
export function readSkill(name: string, dir = SKILLS_DIR): string | null {
    if (!/^[a-z0-9-]+$/.test(name) || !skillNames(dir).includes(name)) {
        return null;
    }

    return readFileSync(join(dir, name, "SKILL.md"), "utf8");
}
