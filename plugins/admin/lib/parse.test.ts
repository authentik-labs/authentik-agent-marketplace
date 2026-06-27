import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { parseEnvironment, tryLoadEnvFile } from "./parse.ts";

test("tryLoadEnvFile parses an existing .env file", () => {
    const dir = mkdtempSync(join(tmpdir(), "ak-parse-"));

    try {
        const f = join(dir, ".env");
        writeFileSync(f, "A=1\nB=two\n# comment\n\nC=three\n");
        // parseEnv returns a null-prototype object; spread to compare by own keys.
        assert.deepEqual(
            { ...tryLoadEnvFile(f) },
            { A: "1", B: "two", C: "three" },
        );
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test("tryLoadEnvFile returns {} for a missing file", () => {
    assert.deepEqual(
        tryLoadEnvFile(join(tmpdir(), "ak-does-not-exist-xyz", ".env")),
        {},
    );
});

test("parseEnvironment: extra .env overrides process.env; unset keys pass through", () => {
    const dir = mkdtempSync(join(tmpdir(), "ak-parse-env-"));
    const cwd = process.cwd();
    const hadFoo = "FOO" in process.env;
    const prevFoo = process.env.FOO;

    try {
        // Neutral cwd with no .env, so agentEnvPaths() contributes nothing.
        const empty = mkdtempSync(join(tmpdir(), "ak-empty-"));
        process.chdir(empty);

        const extra = join(dir, ".env");
        writeFileSync(extra, "FOO=fromfile\n");
        process.env.FOO = "fromenv";
        process.env.AK_ONLY_ENV = "passthrough";

        const env = parseEnvironment(extra);
        assert.equal(
            env.FOO,
            "fromfile",
            "file value should win over process.env",
        );
        assert.equal(
            env.AK_ONLY_ENV,
            "passthrough",
            "process.env-only keys should pass through",
        );

        rmSync(empty, { recursive: true, force: true });
    } finally {
        process.chdir(cwd);
        if (hadFoo) process.env.FOO = prevFoo;
        else delete process.env.FOO;
        delete process.env.AK_ONLY_ENV;
        rmSync(dir, { recursive: true, force: true });
    }
});
