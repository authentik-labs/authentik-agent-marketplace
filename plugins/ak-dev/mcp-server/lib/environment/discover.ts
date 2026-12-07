/**
 * @file Read-only discovery of local development dependencies and runtime details.
 */

import { type Config, loadConfig } from "#environment/config";
import { type Postgres, classifyPostgres } from "#environment/postgres";
import { type Runtime, containerRuntime } from "#environment/runtime";
import { version } from "#process";

export type { AllowEntry, Config, ConfigValue } from "#environment/config";
export type { Postgres, PostgresKind } from "#environment/postgres";
export type { Runtime, RuntimeKind } from "#environment/runtime";
export { containerRuntime } from "#environment/runtime";

export interface Environment {
    root: string;
    config: Config;
    runtime: Runtime;
    postgres: Postgres;
    hostTools: Record<string, string | null>;
    toolchains: Record<string, string | null>;
    /** Optional: language servers for editors and Claude Code's LSP plugins. */
    languageServers: Record<string, string | null>;
}

/**
 * How to install each language server `discover()` looks for.
 */
export const LANGUAGE_SERVER_COMMANDS: Record<string, string> = {
    "typescript-language-server":
        "npm install -g typescript-language-server typescript",
    "rust-analyzer": "rustup component add rust-analyzer",
};

export async function discover(root: string): Promise<Environment> {
    const config = await loadConfig(root);

    const [
        runtime,
        postgres,
        psql,
        createdb,
        dropdb,
        uv,
        node,
        pnpm,
        cargo,
        go,
        make,
        tsls,
        ra,
    ] = await Promise.all([
        containerRuntime(),
        classifyPostgres(config),
        version("psql", ["--version"], root),
        version("createdb", ["--version"], root),
        version("dropdb", ["--version"], root),
        version("uv", ["--version"], root),
        version("node", ["--version"], root),
        version("pnpm", ["--version"], root),
        version("cargo", ["--version"], root),
        version("go", ["version"], root),
        version("make", ["--version"], root),
        version("typescript-language-server", ["--version"], root),
        version("rust-analyzer", ["--version"], root),
    ]);

    return {
        root,
        config,
        runtime,
        postgres,
        hostTools: {
            psql,
            createdb,
            dropdb,
        },
        toolchains: {
            uv,
            node,
            pnpm,
            cargo,
            go,
            make,
        },
        languageServers: {
            "typescript-language-server": tsls,
            "rust-analyzer": ra,
        },
    };
}

/**
 * Returns a public view of the environment, omitting sensitive information like the database
 * password.
 */
export function publicEnvironment(env: Environment): Record<string, unknown> {
    const { password: _password, ...config } = env.config;

    return { ...env, config };
}
