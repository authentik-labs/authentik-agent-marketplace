/**
 * @file Unit tests for target authentik checkout detection and checkout install helpers.
 */

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";

import { checkoutMissingDeps, installTargets } from "#environment/install";
import { findAuthentikRepo, isAuthentikRepo } from "#repo";

const dirs: string[] = [];

function makeTempDir(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    dirs.push(dir);

    return dir;
}

function makeFakeAuthentik(dir: string): void {
    mkdirSync(join(dir, "authentik", "lib"), { recursive: true });
    writeFileSync(
        join(dir, "authentik", "lib", "default.yml"),
        "debug: false\n",
    );
    writeFileSync(
        join(dir, "Makefile"),
        "install: node-install web-install core-install  ## Install deps\n",
    );
}

afterEach(() => {
    for (const dir of dirs.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

describe("repo detection", () => {
    it("returns null outside an authentik checkout", () => {
        const other = makeTempDir("akdev-non-ak-");
        assert.equal(isAuthentikRepo(other), false);
        assert.equal(findAuthentikRepo(other, {}), null);
    });

    it("detects an authentik checkout via cwd or AUTHENTIK_REPO", () => {
        const fake = makeTempDir("akdev-ak-");
        makeFakeAuthentik(fake);

        assert.equal(isAuthentikRepo(fake), true);
        assert.equal(findAuthentikRepo(fake, {}), fake);

        const unrelated = makeTempDir("akdev-other-");
        assert.equal(
            findAuthentikRepo(unrelated, { AUTHENTIK_REPO: fake }),
            fake,
        );
        assert.equal(
            findAuthentikRepo(unrelated, { AUTHENTIK_REPO: unrelated }),
            null,
        );
    });
});

describe("checkout install helpers", () => {
    it("reports missing .venv, node_modules, and web/node_modules", () => {
        const fake = makeTempDir("akdev-deps-");
        assert.equal(checkoutMissingDeps(fake).length, 3);

        mkdirSync(join(fake, ".venv"));
        mkdirSync(join(fake, "node_modules"));
        mkdirSync(join(fake, "web", "node_modules"), { recursive: true });
        assert.deepEqual(checkoutMissingDeps(fake), []);
    });

    it("extracts install prerequisite targets from Makefile", () => {
        const fake = makeTempDir("akdev-make-");
        makeFakeAuthentik(fake);

        assert.deepEqual(installTargets(fake), [
            "node-install",
            "web-install",
            "core-install",
        ]);
        assert.deepEqual(installTargets(fake, "install:\n\techo hi\n"), [
            "install",
        ]);
    });
});
