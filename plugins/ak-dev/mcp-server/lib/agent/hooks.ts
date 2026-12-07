/**
 * @file Claude Code hooks for `ak-dev`. Node built-ins only so hooks work immediately.
 *   Silently no-ops outside a `goauthentik/authentik` checkout so global installs stay quiet.
 */

import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, join, relative } from "node:path";

import { skillNames } from "#agent/skills";
import { checkoutMissingDeps } from "#environment/install";
import { chooseNode, describeNode } from "#environment/node";
import { UV_RUN } from "#environment/python";
import { changedFiles } from "#git";
import { run, tail } from "#process";
import { findAuthentikRepo } from "#repo";
import { loadCurrent, storeDir } from "#results/store";

export const GENERATED_TRIGGERS = [
    "models.py",
    "serializers.py",
    "api.py",
    "urls.py",
    "views.py",
];

export interface HookInput {
    session_id?: string;
    stop_hook_active?: boolean;
    tool_input?: { file_path?: string };
}

function emit(event: string, context: string): void {
    process.stdout.write(
        `${JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: context } })}\n`,
    );
}

/**
 * Whether `rel` (a repo-relative path) can affect Django migrations, `schema.yml`, or API clients.
 */
export function triggersGeneratedCheck(rel: string): boolean {
    if (!rel.startsWith("authentik/") || !rel.endsWith(".py")) {
        return false;
    }

    return (
        GENERATED_TRIGGERS.includes(basename(rel)) ||
        rel.includes("/migrations/")
    );
}

function sessionStart(root: string): void {
    let context =
        `authentik checkout (${root}). Skills available via ak-dev: ${skillNames().join(", ")}. ` +
        "Load the matching skill before answering how-to questions. Before reporting a change " +
        "done, run the authentik-dev MCP tools (akdev_generated after model, serializer, view " +
        "or API changes; akdev_lint for the whole change). Results list what they skipped or " +
        "couldn't tell; repeat that in your summary.";

    const missing = checkoutMissingDeps(root);

    if (missing.length) {
        context +=
            ` This checkout is missing installed dependencies (${missing.join(", ")}). ` +
            "Ask the person whether to install them, then call akdev_install (runs `make install`).";
    }

    const node = chooseNode(root);

    if (!node.ok) {
        context += ` ${describeNode(node)}`;
    }

    emit("SessionStart", context);
}

/**
 * Resolve an installed tool binary in the target checkout without triggering workspace installation.
 */
function bin(root: string, dir: string, tool: string): string | null {
    const path = join(root, dir, "node_modules", ".bin", tool);

    return existsSync(path) ? path : null;
}

/**
 * `uv run --no-sync` reports a tool missing from an uninstalled environment this way.
 */
const notSpawned = (output: string) => output.includes("Failed to spawn");

async function lintFile(root: string, rel: string): Promise<string | null> {
    const commands: { cmd: string[]; cwd: string }[] = [];

    if (rel.endsWith(".py")) {
        commands.push(
            { cmd: [...UV_RUN, "ruff", "check", rel], cwd: root },
            { cmd: [...UV_RUN, "black", "--check", "-q", rel], cwd: root },
        );
    } else if (rel.startsWith("web/") && /\.(ts|js|css)$/.test(rel)) {
        const oxlint = bin(root, "web", "oxlint");
        const web = join(root, "web");

        if (oxlint) {
            commands.push({
                cmd: [oxlint, "--max-warnings=0", rel.slice(4)],
                cwd: web,
            });
        }
    } else if (/^(dev|scripts\/node)\/.*\.ts$/.test(rel)) {
        const oxlint = bin(root, ".", "oxlint");

        if (oxlint) {
            commands.push({
                cmd: [oxlint, "--max-warnings=0", rel],
                cwd: root,
            });
        }
    }

    const problems: string[] = [];

    for (const { cmd, cwd } of commands) {
        const [command, ...args] = cmd;
        const out = await run(command!, args, { cwd, timeoutMs: 60_000 });

        if (out.code === 0 || notSpawned(tail(out))) {
            continue;
        }

        problems.push(
            `$ ${cmd.join(" ").replace(`${root}/`, "")}\n${tail(out, 1500)}`,
        );
    }

    return problems.length ? problems.join("\n") : null;
}

async function postEdit(root: string, input: HookInput): Promise<void> {
    const raw = input.tool_input?.file_path;

    if (!raw || !existsSync(raw)) {
        return;
    }

    const rel = relative(root, realpathSync(raw));

    if (rel.startsWith("..")) {
        return;
    }

    const notes: string[] = [];
    const findings = await lintFile(root, rel);

    if (findings) {
        notes.push(`Lint findings in ${rel}:\n${findings}`);
    }

    if (triggersGeneratedCheck(rel)) {
        notes.push(
            "This file can change migrations, schema.yml or the API clients. Run " +
                "akdev_generated before reporting the change done.",
        );
    }

    if (notes.length) {
        emit("PostToolUse", notes.join("\n\n"));
    }
}

/**
 * Block once per session when model/serializer/API files changed without a matching
 * `akdev_generated` run against the current tree.
 */
function stop(root: string, input: HookInput): void {
    if (input.stop_hook_active) {
        return;
    }

    const session = String(input.session_id ?? "");
    const marker = join(storeDir(root), "stop-blocked");
    const blocked = new Set(
        existsSync(marker) ? readFileSync(marker, "utf8").split("\n") : [],
    );

    if (blocked.has(session)) {
        return;
    }

    const triggered = changedFiles(root).filter(triggersGeneratedCheck);

    if (!triggered.length) {
        return;
    }

    if (loadCurrent(root, "generated")) {
        return;
    }

    blocked.add(session);
    writeFileSync(marker, [...blocked].filter(Boolean).slice(-200).join("\n"));

    process.stdout.write(
        `${JSON.stringify({
            decision: "block",
            reason:
                `Model/API files changed (${triggered.slice(0, 5).join(", ")}) and generated ` +
                "files haven't been checked against the current tree. Run akdev_generated and " +
                "include its result, including anything it skipped, in your summary.",
        })}\n`,
    );
}

export const HOOKS = {
    "session-start": sessionStart,
    "post-edit": postEdit,
    stop,
};

export type HookName = keyof typeof HOOKS;

export async function runHook(name: HookName): Promise<number> {
    try {
        const root = findAuthentikRepo();

        if (!root) {
            return 0;
        }

        const raw = readFileSync(0, "utf8");
        await HOOKS[name](
            root,
            raw.trim() ? (JSON.parse(raw) as HookInput) : {},
        );
    } catch {
        // A broken hook must never block a session or an edit.
    }

    return 0;
}
