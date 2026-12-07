#!/usr/bin/env node
/**
 * @file authentik-dev: local MCP server, CLI checks, and hooks for authentik contributors.
 *   Usage:
 *   main.ts serve                       Run the MCP server over stdio.
 *   main.ts status [--json]             Show environment discovery and the database guard.
 *   main.ts check-gen [--json] [--regenerate schema] [--base <ref>]
 *   main.ts lint-changed [--json] [--fix] [--base <ref>] [paths...]
 *   main.ts stack <up|down|status|logs> [--json] [--watch] [--skip-web] [--containers]
 *   main.ts hook <session-start|post-edit|stop>
 *   Exit codes:
 *   0  Passed
 *   1  A check failed, or couldn't tell
 *   2  Not an authentik checkout, DB guard refused, or bad usage
 */

import { parseArgs } from "node:util";

import { DEFAULT_BASE } from "#git";
import { PLUGIN_INSTALL_HINT, delegateImportError } from "#optional";
import { NOT_AUTHENTIK_REPO_MESSAGE, findAuthentikRepo } from "#repo";
import type { Result } from "#results/result";
import { save } from "#results/store";

const HOOK_NAMES = ["session-start", "post-edit", "stop"] as const;
const STACK_ACTIONS = ["up", "down", "status", "logs"] as const;

type HookName = (typeof HOOK_NAMES)[number];

type StackActionName = (typeof STACK_ACTIONS)[number];

function print(result: Result, json: boolean): number {
    console.log(json ? JSON.stringify(result, null, 2) : result.toText());

    return result.ok && !result.unknown.length ? 0 : 1;
}

function requireRepo(): string | null {
    const root = findAuthentikRepo();

    if (!root) {
        console.error(NOT_AUTHENTIK_REPO_MESSAGE);

        return null;
    }

    return root;
}

async function status(json: boolean): Promise<number> {
    const root = requireRepo();

    if (!root) {
        return 2;
    }

    const { LANGUAGE_SERVER_COMMANDS, publicEnvironment } = await import("#environment/discover");

    const { checkoutMissingDeps } = await import("#environment/install");
    const { chooseNode, describeNode } = await import("#environment/node");
    const { inspect, suggestedAllowlist } = await import("#guard/verdict");

    const missingDependencies = checkoutMissingDeps(root);
    const node = chooseNode(root);
    const { env, verdict } = await inspect(root);

    if (json) {
        const environment = env && publicEnvironment(env);

        console.log(
            JSON.stringify(
                {
                    repo: root,
                    missingDependencies,
                    node,
                    environment,
                    guard: verdict,
                },
                null,
                2,
            ),
        );

        return verdict.ok ? 0 : 1;
    }

    console.log(`Repo: ${root}`);
    console.log(describeNode(node));

    if (missingDependencies.length) {
        console.log(`Missing checkout dependencies: ${missingDependencies.join(", ")}`);
    }

    if (env) {
        const { postgres, runtime, config } = env;

        console.log(`Postgres: ${postgres.kind} (${postgres.detail})`);
        console.log(`Containers: ${runtime.kind}, compose: ${runtime.compose ?? "none"}`);
        console.log(`Config files: ${config.files.join(", ") || "none"}`);
    }

    for (const check of verdict.checks) {
        console.log(`  ${check.ok ? "ok  " : "FAIL"} ${check.name}: ${check.detail}`);

        if (!check.ok && check.fix) {
            console.log(`       ${check.fix}`);
        }
    }

    if (verdict.allowlistChanged) {
        console.log("Note: the database allowlist changed since the last run.");
    }

    const absent = Object.entries(env?.languageServers ?? {}).filter(([, v]) => v === null);

    if (absent.length) {
        console.log("\nOptional, for editors and Claude Code's LSP plugins:");

        for (const [name] of absent) {
            console.log(`  ${name} isn't installed: ${LANGUAGE_SERVER_COMMANDS[name]}`);
        }
    }

    const snippet = env && suggestedAllowlist(env, verdict);

    if (snippet) {
        console.log(`\nIf this is your dev database, add this to local.env.yml:\n\n${snippet}`);
    }

    return verdict.ok ? 0 : 1;
}

async function checkGen(json: boolean, regenerate: "none" | "schema", base: string) {
    const root = requireRepo();

    if (!root) {
        return 2;
    }

    const { failedChecks, inspect } = await import("#guard/verdict");
    const { verdict } = await inspect(root);

    if (!verdict.ok) {
        const failed = failedChecks(verdict)
            .map((c) => `${c.name}: ${c.detail}`)
            .join("; ");

        console.error(`Refusing to touch this database. ${failed}`);
        console.error("Run `authentik-dev status` for details.");

        return 2;
    }

    const { checkGenerated } = await import("#checks/generated");
    const result = await checkGenerated(root, regenerate, base);
    save(root, "generated", result);

    return print(result, json);
}

async function lintChanged(paths: string[], base: string, fix: boolean, json: boolean) {
    const root = requireRepo();

    if (!root) {
        return 2;
    }

    const { lint } = await import("#checks/lint");
    const result = await lint(root, paths, base, fix);
    save(root, "lint", result);

    return print(result, json);
}

async function stackCommand(
    action: StackActionName,
    json: boolean,
    options: { watch: boolean; skipWeb: boolean; containers: boolean },
): Promise<number> {
    const root = requireRepo();

    if (!root) {
        return 2;
    }

    const { stackDown, stackLogs, stackStatus, stackUp } = await import("#environment/stack");

    const result =
        action === "up"
            ? await stackUp(root, { watchBackend: options.watch, skipWeb: options.skipWeb })
            : action === "down"
              ? await stackDown(root, { includeContainers: options.containers })
              : action === "logs"
                ? stackLogs(root)
                : await stackStatus(root);

    return print(result, json);
}

async function serve(): Promise<number> {
    const server = await import("#server/serve").catch(delegateImportError);

    if (!server) {
        console.error(
            `authentik-dev can't start: plugin dependencies aren't installed. ${PLUGIN_INSTALL_HINT}`,
        );

        return 1;
    }

    await server.serve();

    return -1;
}

async function main(argv: string[]): Promise<number> {
    const { values, positionals } = parseArgs({
        args: argv,
        allowPositionals: true,
        options: {
            "json": { type: "boolean", default: false },
            "fix": { type: "boolean", default: false },
            "watch": { type: "boolean", default: false },
            "skip-web": { type: "boolean", default: false },
            "containers": { type: "boolean", default: false },
            "regenerate": { type: "string", default: "none" },
            "base": { type: "string", default: DEFAULT_BASE },
        },
    });

    const [command, ...rest] = positionals;

    switch (command) {
        case "serve":
            return serve();
        case "status":
            return status(values.json);
        case "check-gen":
            return checkGen(
                values.json,
                values.regenerate === "schema" ? "schema" : "none",
                values.base,
            );
        case "lint-changed":
            return lintChanged(rest, values.base, values.fix, values.json);

        case "stack": {
            const action = rest[0] as StackActionName;

            if (!STACK_ACTIONS.includes(action)) {
                console.error(`Unknown stack action. Expected one of: ${STACK_ACTIONS.join(", ")}`);

                return 2;
            }

            return stackCommand(action, values.json, {
                watch: values.watch,
                skipWeb: values["skip-web"],
                containers: values.containers,
            });
        }

        case "hook": {
            const name = rest[0] as HookName;

            if (!HOOK_NAMES.includes(name)) {
                console.error(`Unknown hook. Expected one of: ${HOOK_NAMES.join(", ")}`);

                return 2;
            }

            const { runHook } = await import("#agent/hooks");

            return runHook(name);
        }
        default:
            console.error(
                "Usage: main.ts <serve|status|check-gen|lint-changed|stack|hook> [options]",
            );

            return 2;
    }
}

const code = await main(process.argv.slice(2));

if (code >= 0) {
    process.exit(code);
}
