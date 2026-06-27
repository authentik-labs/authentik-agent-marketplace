import assert from "node:assert/strict";
import {
    mkdirSync,
    mkdtempSync,
    realpathSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

import { agentEnvPathBuilder, agentEnvPaths } from "./paths.ts";

test("agentEnvPathBuilder resolves relative to cwd", () => {
    assert.equal(
        agentEnvPathBuilder("a", "b"),
        resolve(process.cwd(), "a", "b"),
    );
});

test("agentEnvPaths walks cwd upward, stops at the .git boundary, cwd wins (last)", () => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), "ak-paths-")));
    const cwd = process.cwd();

    try {
        const repo = join(base, "repo");
        const sub = join(repo, "sub");
        mkdirSync(sub, { recursive: true });
        mkdirSync(join(repo, ".git")); // repo-root boundary
        writeFileSync(join(repo, ".env"), "FROM=repo\n");
        writeFileSync(join(sub, ".env"), "FROM=sub\n");
        writeFileSync(join(base, ".env"), "FROM=base\n"); // above the boundary — must be excluded

        process.chdir(sub);
        // deepest-first then reversed → ancestor first, cwd last (so cwd overrides).
        assert.deepEqual(agentEnvPaths(), [
            join(repo, ".env"),
            join(sub, ".env"),
        ]);
    } finally {
        process.chdir(cwd);
        rmSync(base, { recursive: true, force: true });
    }
});

test("agentEnvPaths returns [] when no .env is found before the boundary", () => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), "ak-paths-empty-")));
    const cwd = process.cwd();

    try {
        mkdirSync(join(base, ".git")); // boundary, no .env anywhere
        process.chdir(base);
        assert.deepEqual(agentEnvPaths(), []);
    } finally {
        process.chdir(cwd);
        rmSync(base, { recursive: true, force: true });
    }
});
