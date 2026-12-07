/**
 * @file Persist check results under the target repo's Git directory for hooks and CLI wrappers.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { fingerprint, gitDir } from "#git";
import type { Result, ResultData } from "#results/result";

export function storeDir(root: string, ...sub: string[]): string {
    const dir = join(gitDir(root), "akdev", ...sub);
    mkdirSync(dir, { recursive: true });

    return dir;
}

export function save(root: string, name: string, result: Result): void {
    result.fingerprint ??= fingerprint(root);
    writeFileSync(
        join(storeDir(root, "results"), `${name}.json`),
        JSON.stringify(result, null, 2),
    );
}

export function load(root: string, name: string): ResultData | null {
    try {
        return JSON.parse(
            readFileSync(
                join(storeDir(root, "results"), `${name}.json`),
                "utf8",
            ),
        );
    } catch {
        return null;
    }
}

export function loadCurrent(root: string, name: string): ResultData | null {
    const data = load(root, name);

    return data && data.fingerprint === fingerprint(root) ? data : null;
}
