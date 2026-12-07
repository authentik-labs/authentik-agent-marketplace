/**
 * @file Check generated files and migrations using the CI management commands.
 */

import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { genDiffPaths } from "#checks/ci";
import { containerRuntime } from "#environment/discover";
import { python } from "#environment/python";
import { DEFAULT_BASE, changedSinceBase, fingerprint } from "#git";
import { tail } from "#process";
import { type Progress, counter, noProgress } from "#results/progress";
import { Result } from "#results/result";

export type Regenerate = "none" | "schema";
export const SCHEMA_FILES = ["schema.yml", "blueprints/schema.json"] as const;

const DJANGO_TIMEOUT = 10 * 60_000;
const GEN_ENV = {
    AUTHENTIK_DEBUG: "true",
    AUTHENTIK_OUTPOSTS__DISABLE_EMBEDDED_OUTPOST: "true",
};

async function migrations(
    root: string,
    result: Result,
    stale: string[],
): Promise<void> {
    const out = await python(
        root,
        ["-m", "manage", "makemigrations", "--check", "--dry-run"],
        {
            timeoutMs: DJANGO_TIMEOUT,
        },
    );

    if (out.code === 0) {
        result.checked.push("migrations");
    } else if (out.code === 1 && /Migrations for/.test(out.stdout)) {
        result.checked.push("migrations");
        stale.push("migrations");
        result.fail();
        result.command("make make-migrations");
        result.data.migrations = tail(out, 4000);
    } else {
        result.unsure(
            "migrations",
            `makemigrations failed (exit ${out.code}): ${tail(out, 300)}`,
        );
    }
}

function diffLines(before: string, after: string): number {
    const a = before.split("\n");
    const b = after.split("\n");
    let changed = Math.abs(a.length - b.length);

    for (let i = 0; i < Math.min(a.length, b.length); i++) {
        if (a[i] !== b[i]) {
            changed++;
        }
    }

    return changed;
}

async function schemas(
    root: string,
    result: Result,
    stale: string[],
    write: boolean,
): Promise<boolean> {
    const dir = mkdtempSync(join(tmpdir(), "akdev-schema-"));

    const built = {
        "schema.yml": join(dir, "schema.yml"),
        "blueprints/schema.json": join(dir, "schema.json"),
    };

    try {
        const out = await python(
            root,
            [
                "-m",
                "manage",
                "build_schema",
                "--api-file",
                built["schema.yml"],
                "--blueprint-file",
                built["blueprints/schema.json"],
            ],
            { timeoutMs: DJANGO_TIMEOUT, env: GEN_ENV },
        );

        if (out.code !== 0) {
            for (const path of SCHEMA_FILES) {
                result.unsure(
                    path,
                    `build_schema failed (exit ${out.code}): ${tail(out, 300)}`,
                );
            }

            return false;
        }

        let anyStale = false;
        const files = [];
        const written = [];

        for (const path of SCHEMA_FILES) {
            const next = readFileSync(built[path], "utf8");
            let current = "";

            try {
                current = readFileSync(join(root, path), "utf8");
            } catch {
                // A missing file counts as stale.
            }

            result.checked.push(path);
            const isStale = next !== current;

            files.push({
                path,
                stale: isStale,
                changedLines: isStale ? diffLines(current, next) : 0,
            });

            if (!isStale) {
                continue;
            }

            anyStale = true;

            if (write) {
                copyFileSync(built[path], join(root, path));
                written.push(path);
            } else {
                stale.push(path);
                result.fail();
                result.command("make gen-build");
            }
        }

        result.data.schema = { files, written };

        return anyStale;
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

async function clients(
    root: string,
    result: Result,
    schemaChanged: boolean,
    base: string,
): Promise<void> {
    const rt = await containerRuntime();
    const clientPaths = (await genDiffPaths(root)).filter((p) =>
        p.startsWith("packages/client-"),
    );

    for (const client of clientPaths) {
        if (schemaChanged && !changedSinceBase(root, client, base)) {
            let reason =
                "schema.yml changed but this client didn't, so it's probably stale";

            if (!rt.dockerComposeWorks) {
                reason += `; regenerating needs a working \`docker compose\` (found: ${rt.kind})`;
            }

            result.unsure(client, reason);
            result.command("make gen-clients");
        } else {
            result.checked.push(`${client} (heuristic)`);
        }
    }
}

async function locales(
    root: string,
    result: Result,
    stale: string[],
): Promise<void> {
    const out = await python(root, ["scripts/locales.py", "check"], {
        timeoutMs: 5 * 60_000,
    });
    result.checked.push("locales");

    if (out.code !== 0) {
        stale.push("locales");
        result.fail();
        result.command("make gen-locales");
        result.data.locales = tail(out, 2000);
    }
}

export async function checkGenerated(
    root: string,
    regenerate: Regenerate = "none",
    base = DEFAULT_BASE,
    progress: Progress = noProgress,
): Promise<Result> {
    const result = new Result("akdev_generated");
    const stale: string[] = [];
    const step = counter(progress, 4);

    progress(0, 4, "migrations, schemas and locales (in parallel)");

    const [, schemaStale] = await Promise.all([
        step("migrations", migrations(root, result, stale)),
        step("schemas", schemas(root, result, stale, regenerate === "schema")),
        step("locales", locales(root, result, stale)),
    ]);

    await step(
        "API clients",
        clients(
            root,
            result,
            schemaStale || changedSinceBase(root, "schema.yml", base),
            base,
        ),
    );

    const written =
        (result.data.schema as { written?: string[] } | undefined)?.written ??
        [];
    result.data.stale = stale;

    let headline = stale.length
        ? `Stale: ${stale.join(", ")}`
        : "Migrations, schemas and locales are up to date";

    if (written.length) {
        headline += `. Regenerated: ${written.join(", ")}`;
    }

    result.fingerprint = fingerprint(root);

    return result.finish(headline);
}
