/**
 * @file Unit tests for stack process commands, env preparation, log tailing, and state helpers.
 */

import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";

import {
    backendCommand,
    isProcessAlive,
    readLogTail,
    readyUrl,
    stackEnv,
    webCommand,
} from "#environment/stack";

const dirs: string[] = [];

function makeTempDir(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    dirs.push(dir);

    return dir;
}

afterEach(() => {
    for (const dir of dirs.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

describe("stack commands and environment", () => {
    it("runs uv ak allinone by default and wraps with watchexec when watchBackend is set", () => {
        assert.deepEqual(backendCommand(false, true), [
            "uv",
            "run",
            "--frozen",
            "--no-sync",
            "ak",
            "allinone",
        ]);

        assert.deepEqual(backendCommand(true, false), [
            "uv",
            "run",
            "--frozen",
            "--no-sync",
            "ak",
            "allinone",
        ]);

        const watched = backendCommand(true, true);
        assert.equal(watched[0], "watchexec");
        assert.ok(watched.includes("--"));
        assert.deepEqual(watched.slice(-2), ["ak", "allinone"]);
    });

    it("uses pnpm --dir web run watch for the frontend", () => {
        assert.deepEqual(webCommand(), ["pnpm", "--dir", "web", "run", "watch"]);
    });

    it("sets OBJC_DISABLE_INITIALIZE_FORK_SAFETY=YES on macOS unless already configured", () => {
        const dir = makeTempDir("akdev-stack-env-");

        const mac = stackEnv(dir, { PATH: "/usr/bin" }, "darwin");
        assert.equal(mac.OBJC_DISABLE_INITIALIZE_FORK_SAFETY, "YES");

        const explicit = stackEnv(
            dir,
            { PATH: "/usr/bin", OBJC_DISABLE_INITIALIZE_FORK_SAFETY: "NO" },
            "darwin",
        );

        assert.equal(explicit.OBJC_DISABLE_INITIALIZE_FORK_SAFETY, "NO");

        const linux = stackEnv(dir, { PATH: "/usr/bin" }, "linux");
        assert.equal(linux.OBJC_DISABLE_INITIALIZE_FORK_SAFETY, undefined);
    });

    it("builds the readiness URL cleanly with or without trailing slashes", () => {
        assert.equal(readyUrl("http://localhost:9000"), "http://localhost:9000/-/health/ready/");
        assert.equal(readyUrl("http://localhost:9000/"), "http://localhost:9000/-/health/ready/");
    });

    it("tails only the last N lines of a log file", () => {
        const dir = makeTempDir("akdev-stack-log-");
        const log = join(dir, "backend.log");

        assert.equal(readLogTail(log, 5), "");

        writeFileSync(log, "l1\nl2\nl3\nl4\nl5\n");
        assert.equal(readLogTail(log, 2), "l4\nl5");
    });

    it("detects live vs invalid PIDs safely", () => {
        assert.equal(isProcessAlive(process.pid), true);
        assert.equal(isProcessAlive(-1), false);
        assert.equal(isProcessAlive(0), false);
    });
});
