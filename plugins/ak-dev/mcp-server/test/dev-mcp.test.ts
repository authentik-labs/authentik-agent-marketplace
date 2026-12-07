/**
 * @file Unit tests for the dev MCP server's guard, lint mapping, result envelope, and skills.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { triggersGeneratedCheck } from "#agent/hooks";
import { readSkill, skillNames } from "#agent/skills";
import { genDiffPaths } from "#checks/ci";
import { SCHEMA_FILES } from "#checks/generated";
import { jobs, unmappedJobs } from "#checks/lint";
import type {
    AllowEntry,
    Environment,
    PostgresKind,
} from "#environment/discover";
import { isPublicAddress } from "#guard/signals";
import { type Verdict, staticChecks, suggestedAllowlist } from "#guard/verdict";
import { findAuthentikRepo } from "#repo";
import { Result } from "#results/result";
import { INSTRUCTIONS } from "#server/constants";

interface EnvOptions {
    host?: string;
    name?: string;
    debug?: unknown;
    kind?: PostgresKind;
    local?: boolean;
    allowed?: AllowEntry[];
}

function makeEnv(options: EnvOptions = {}): Environment {
    const {
        host = "localhost",
        name = "authentik",
        debug = true,
        kind = "container",
        local = true,
        allowed = [],
    } = options;

    return {
        root: "/tmp/fake-authentik",
        config: {
            debug: { value: debug, source: "local.env.yml" },
            pgHost: { value: host, source: "default" },
            pgPort: { value: 5432, source: "default" },
            pgName: { value: name, source: "default" },
            pgUser: { value: "postgres", source: "local.env.yml" },
            files: ["authentik/lib/default.yml", "local.env.yml"],
            allowedDatabases: allowed,
            password: "",
            error: null,
        },
        runtime: {
            kind: "docker",
            running: true,
            compose: "docker compose",
            dockerComposeWorks: true,
            detail: "",
        },
        postgres: { kind, local, container: null, detail: "" },
        hostTools: {},
        toolchains: {},
        languageServers: {},
    };
}

const failed = (env: Environment, environ: NodeJS.ProcessEnv = {}) =>
    staticChecks(env, environ)
        .filter((c) => !c.ok)
        .map((c) => c.name);

describe("guard", () => {
    it("counts only internet addresses as external logins", () => {
        const local = [
            "127.0.0.1",
            "::1",
            "172.18.0.1",
            "::ffff:172.18.0.1",
            "100.100.1.1",
        ];
        const unknown = ["255.255.255.255", "::"];
        const external = ["8.8.8.8", "::ffff:8.8.8.8", "2001:4860::1"];

        for (const address of [...local, ...unknown]) {
            assert.equal(isPublicAddress(address), false, address);
        }

        for (const address of external) {
            assert.equal(isPublicAddress(address), true, address);
        }
    });

    it("admits a local dev database however Postgres runs", () => {
        assert.deepEqual(failed(makeEnv()), []);
        assert.deepEqual(failed(makeEnv({ kind: "local" })), []);
        assert.deepEqual(failed(makeEnv({ host: "/tmp", kind: "socket" })), []);
    });

    it("says to start the compose stack when nothing listens", () => {
        const env = makeEnv({ kind: "down" });
        assert.deepEqual(failed(env), ["running"]);

        const check = staticChecks(env, {}).find((c) => c.name === "running");
        assert.ok(
            check?.fix?.includes(
                "`docker compose -f scripts/compose.yml up -d postgresql s3`",
            ),
        );
    });

    it("skips the running check without a container runtime", () => {
        const env = makeEnv({ kind: "down" });
        env.runtime = {
            ...env.runtime,
            kind: "none",
            running: false,
            compose: null,
        };

        assert.ok(!staticChecks(env, {}).some((c) => c.name === "running"));
    });

    it("refuses debug off", () => {
        assert.deepEqual(failed(makeEnv({ debug: false })), ["debug"]);
    });

    it("needs a remote database listed by host, not just by name", () => {
        const remote = {
            host: "devvm.lan",
            kind: "remote",
            local: false,
        } as const;
        assert.deepEqual(failed(makeEnv(remote)), ["connection"]);

        assert.deepEqual(
            failed(makeEnv({ ...remote, allowed: [{ name: "authentik" }] })),
            ["connection"],
        );

        assert.deepEqual(
            failed(
                makeEnv({
                    ...remote,
                    allowed: [{ name: "authentik", host: "devvm.lan" }],
                }),
            ),
            [],
        );
    });

    it("needs an unfamiliar database name listed", () => {
        assert.deepEqual(failed(makeEnv({ name: "prod" })), ["database_name"]);
        assert.deepEqual(
            failed(makeEnv({ name: "prod", allowed: [{ name: "prod" }] })),
            [],
        );
    });

    it("fails no_token when AUTHENTIK_TOKEN is set", () => {
        assert.deepEqual(failed(makeEnv(), { AUTHENTIK_TOKEN: "x" }), [
            "no_token",
        ]);
    });

    it("suggests ignoring only the signals that fired", () => {
        const verdict: Verdict = {
            ok: false,
            allowlistChanged: false,
            checks: [
                { name: "signal_license", ok: false, detail: "" },
                { name: "signal_users", ok: true, detail: "" },
                { name: "signal_external_logins", ok: false, detail: "" },
            ],
        };

        const snippet = suggestedAllowlist(makeEnv(), verdict) ?? "";
        assert.ok(
            snippet.includes("ignore_signals: [license, external_logins]"),
        );
        assert.ok(!snippet.includes("host:"));

        assert.equal(
            suggestedAllowlist(makeEnv(), {
                ok: true,
                checks: [],
                allowlistChanged: false,
            }),
            null,
        );
    });
});

describe("lint mapping", () => {
    const jobsFor = (path: string) =>
        jobs()
            .filter((j) => j.covers(path))
            .map((j) => j.name);

    it("maps Python, migrations included only for migration files", () => {
        const py = jobsFor("authentik/core/models.py");

        for (const name of [
            "ruff",
            "black",
            "mypy",
            "bandit",
            "pending-migrations",
        ]) {
            assert.ok(py.includes(name), `expected ${name}`);
        }

        assert.ok(!py.includes("migrations"));
        assert.ok(
            jobsFor("authentik/core/migrations/0099_x.py").includes(
                "migrations",
            ),
        );
    });

    it("filters make jobs to targets available in the target checkout", () => {
        const available = new Set(["ruff", "black"]);
        const names = jobs(available)
            .filter((j) => j.ci === "ci-main.yml")
            .map((j) => j.name);

        assert.deepEqual(names.sort(), ["black", "ruff"]);
    });

    it("keeps xliff out of the web jobs", () => {
        assert.ok(
            jobsFor("web/src/admin/AdminInterface.ts").includes("web-tsc"),
        );
        assert.ok(jobsFor("web/xliff/de.xlf").includes("locales"));
        assert.ok(!jobsFor("web/xliff/de.xlf").includes("web-tsc"));
    });

    it("maps Rust and docs", () => {
        const rust = jobsFor("src/server/static.rs");
        assert.ok(rust.includes("clippy"));
        assert.ok(rust.includes("rustfmt"));
        assert.ok(jobsFor("website/docs/index.mdx").includes("website-check"));
    });
});

describe("hooks", () => {
    it("only triggers generated-file checks for schema/model/migration files", () => {
        assert.equal(triggersGeneratedCheck("authentik/core/models.py"), true);
        assert.equal(
            triggersGeneratedCheck("authentik/core/api/users.py"),
            false,
        );
        assert.equal(triggersGeneratedCheck("authentik/core/api.py"), true);
        assert.equal(
            triggersGeneratedCheck("authentik/core/serializers.py"),
            true,
        );
        assert.equal(
            triggersGeneratedCheck("authentik/core/migrations/0001_initial.py"),
            true,
        );
        assert.equal(
            triggersGeneratedCheck("authentik/core/tests/test_users.py"),
            false,
        );
        assert.equal(
            triggersGeneratedCheck("web/src/admin/AdminInterface.ts"),
            false,
        );
    });
});

describe("result", () => {
    it("names skipped and unknown items in the summary", () => {
        const result = new Result("t");
        result.skip("clients", "no docker");
        result.unsure("locales", "msgfmt missing");
        result.finish("Checked schema");
        assert.ok(result.summary.includes("Skipped: clients (no docker)"));
        assert.ok(result.summary.includes("Unknown: locales (msgfmt missing)"));
    });
});

describe("skills and instructions", () => {
    it("refuses skill names that leave the skills directory", () => {
        assert.equal(readSkill("../../AGENTS"), null);
        assert.ok(readSkill("testing")?.includes("name: testing"));
        assert.ok(skillNames().length >= 9);
    });

    it("keeps the core rules in the first 512 characters, for Codex", () => {
        const head = INSTRUCTIONS.slice(0, 512);

        for (const rule of [
            "akdev_generated",
            "akdev_lint",
            "akdev_skill",
            "skipped",
        ]) {
            assert.ok(
                head.includes(rule),
                `expected ${rule} in first 512 chars`,
            );
        }

        assert.ok(INSTRUCTIONS.length <= 4096);
    });
});

const liveRepo = findAuthentikRepo();

describe(
    "drift with live authentik checkout (when AUTHENTIK_REPO is set)",
    { skip: !liveRepo },
    () => {
        it("maps every ci-lint job in the Makefile and the CI matrix", async () => {
            assert.deepEqual([...(await unmappedJobs(liveRepo!))], []);
        });

        it("checks the same generated paths as test-gen", async () => {
            const paths = await genDiffPaths(liveRepo!);

            for (const path of SCHEMA_FILES) {
                assert.ok(paths.includes(path), `expected ${path}`);
            }

            assert.deepEqual(
                paths
                    .filter(
                        (p) => !(SCHEMA_FILES as readonly string[]).includes(p),
                    )
                    .sort(),
                [
                    "packages/client-go",
                    "packages/client-rust",
                    "packages/client-ts",
                ],
            );
        });
    },
);
