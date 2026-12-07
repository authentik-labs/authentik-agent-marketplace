/**
 * @file Git plumbing for the target authentik checkout, without user or system configuration.
 *   Node built-ins only, and never writes to stdout.
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { statSync } from "node:fs";
import { join } from "node:path";

import { GIT_ENV } from "#repo";

export const DEFAULT_BASE = "origin/main";

/**
 * Run a git command in `root`, optionally checking for errors.
 */
export function git(root: string, args: string[], check = true): string {
    try {
        return execFileSync("git", args, {
            cwd: root,
            encoding: "utf8",
            env: { ...process.env, ...GIT_ENV },
            stdio: ["ignore", "pipe", "pipe"],
            timeout: 30_000,
        }).trim();
    } catch (error) {
        if (check) {
            throw error;
        }

        return "";
    }
}

/**
 * The per-worktree git directory, so each worktree keeps its own results.
 */
export function gitDir(root: string): string {
    return git(root, ["rev-parse", "--absolute-git-dir"]);
}

export const branch = (root: string): string | null =>
    git(root, ["rev-parse", "--abbrev-ref", "HEAD"], false) || null;

export const mergeBase = (root: string, base = DEFAULT_BASE): string | null =>
    git(root, ["merge-base", "HEAD", base], false) || null;

/**
 * Files changed since the merge base with `base`: committed, staged, unstaged, and untracked.
 */
export function changedFiles(root: string, base = DEFAULT_BASE): string[] {
    const files = new Set<string>();
    const mb = mergeBase(root, base);

    for (const f of git(root, ["diff", "--name-only", mb ?? "HEAD"]).split(
        "\n",
    )) {
        files.add(f);
    }

    for (const f of git(root, [
        "ls-files",
        "--others",
        "--exclude-standard",
    ]).split("\n")) {
        files.add(f);
    }

    files.delete("");

    return [...files].sort();
}

export function changedSinceBase(
    root: string,
    path: string,
    base = DEFAULT_BASE,
): boolean {
    const prefix = `${path.replace(/\/$/, "")}/`;

    return changedFiles(root, base).some(
        (f) => f === path || f.startsWith(prefix),
    );
}

/**
 * HEAD and metadata for dirty files, used to detect changes without hashing the full tree.
 */
export function fingerprint(root: string, ...paths: string[]): string {
    const status = git(root, [
        "status",
        "--porcelain",
        "--untracked-files=all",
        "--",
        ...paths,
    ]);

    const hash = createHash("sha256")
        .update(git(root, ["rev-parse", "HEAD"]))
        .update(status);

    for (const line of status.split("\n")) {
        if (!line) {
            continue;
        }

        const name = line.slice(3).split(" -> ").at(-1)!.replace(/^"|"$/g, "");

        try {
            const st = statSync(join(root, name));
            hash.update(`${name}:${st.mtimeMs}:${st.size}`);
        } catch {
            // Deleted files are covered by the status text.
        }
    }

    return hash.digest("hex").slice(0, 16);
}
