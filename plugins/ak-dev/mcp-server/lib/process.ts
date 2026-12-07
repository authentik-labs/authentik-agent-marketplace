/**
 * @file Run a command and capture its output, including failures. Never throws, never uses a
 *   shell, and never writes to stdout, so the MCP server can use it safely.
 */

import { spawn } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { delimiter, join } from "node:path";

import { GIT_ENV } from "#repo";

export interface RunResult {
    /** Exit code: 127 when the command couldn't start, 124 on timeout. */
    code: number;
    stdout: string;
    stderr: string;
}

export interface RunOptions {
    timeoutMs?: number;
    env?: NodeJS.ProcessEnv;
    cwd?: string;
    input?: string;
}

export function run(
    command: string,
    args: string[],
    options: RunOptions = {},
): Promise<RunResult> {
    const { timeoutMs = 30_000, env, cwd = process.cwd(), input } = options;

    return new Promise((resolve) => {
        let stdout = "";
        let stderr = "";
        let settled = false;

        const child = spawn(command, args, {
            cwd,
            env: { ...process.env, ...GIT_ENV, ...env },
            stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
        });

        let timer: ReturnType<typeof setTimeout> | null = null;

        function finish(result: RunResult) {
            if (settled) {
                return;
            }

            settled = true;

            if (timer) {
                clearTimeout(timer);
            }

            resolve(result);
        }

        timer = setTimeout(() => {
            child.kill("SIGTERM");
            finish({
                code: 124,
                stdout,
                stderr: `${stderr}\ntimed out after ${timeoutMs}ms`,
            });
        }, timeoutMs);

        child.stdout?.on("data", (chunk: Buffer) => {
            stdout += chunk.toString();
        });
        child.stderr?.on("data", (chunk: Buffer) => {
            stderr += chunk.toString();
        });
        child.on("error", (error) =>
            finish({ code: 127, stdout, stderr: error.message }),
        );
        child.on("close", (code) =>
            finish({ code: code ?? 1, stdout, stderr }),
        );

        if (child.stdin) {
            child.stdin.on("error", () => {});
            child.stdin.end(input);
        }
    });
}

/**
 * Both streams combined, trimmed to the last `limit` characters.
 */
export function tail(result: RunResult, limit = 3000): string {
    return `${result.stdout}${result.stderr}`.trim().slice(-limit);
}

/**
 * Whether `command` is executable on PATH.
 */
export function which(command: string): boolean {
    for (const dir of (process.env.PATH ?? "").split(delimiter)) {
        try {
            accessSync(join(dir, command), constants.X_OK);

            return true;
        } catch {
            // Not in this directory.
        }
    }

    return false;
}

/**
 * The first `x.y` or `x.y.z` version in a command's output, or null if not installed.
 */
export async function version(
    command: string,
    args = ["--version"],
    cwd?: string,
): Promise<string | null> {
    if (!which(command)) {
        return null;
    }

    const result = await run(command, args, { timeoutMs: 5_000, cwd });

    if (result.code !== 0) {
        return null;
    }

    const match = /\d+\.\d+(\.\d+)?/.exec(`${result.stdout}${result.stderr}`);

    return match ? match[0] : result.stdout.trim().split("\n")[0] || null;
}
