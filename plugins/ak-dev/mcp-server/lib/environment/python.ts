/**
 * @file Python in the target authentik checkout's uv environment, without ever syncing it.
 */

import { type RunOptions, type RunResult, run } from "#process";

/**
 * Run `uv` without syncing the environment, so callers can report when `make install` is required.
 */
export const UV_RUN = ["uv", "run", "--frozen", "--no-sync"] as const;

/**
 * Run Python in the target checkout's environment, from `root`.
 */
export function python(
    root: string,
    args: string[],
    options: RunOptions = {},
): Promise<RunResult> {
    const [uv, ...uvArgs] = UV_RUN;

    return run(uv, [...uvArgs, "python", ...args], {
        ...options,
        cwd: options.cwd ?? root,
    });
}
