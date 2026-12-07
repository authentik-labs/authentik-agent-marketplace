/**
 * @file Unit tests for compose command generation and fix hints.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Runtime } from "#environment/runtime";
import { SERVICES, composeCommand, composeUpFix } from "#environment/services";

const runtime = (overrides: Partial<Runtime>): Runtime => ({
    kind: "docker",
    running: true,
    compose: "docker compose",
    dockerComposeWorks: true,
    detail: "",
    ...overrides,
});

const none = runtime({
    kind: "none",
    running: false,
    compose: null,
    dockerComposeWorks: false,
});
const podman = runtime({
    kind: "podman",
    compose: "podman compose",
    dockerComposeWorks: false,
});

describe("compose commands", () => {
    it("names the services for up, and keeps volumes on down", () => {
        assert.deepEqual(composeCommand(podman, "up"), [
            "podman",
            "compose",
            "-f",
            "scripts/compose.yml",
            "up",
            "-d",
            ...SERVICES,
        ]);

        assert.ok(!composeCommand(runtime({}), "down")?.includes("-v"));
    });

    it("has nothing to run without a runtime or compose", () => {
        assert.equal(composeCommand(none, "up"), null);
        assert.equal(
            composeCommand(runtime({ compose: null }), "status"),
            null,
        );
        assert.equal(composeUpFix(none), null);
    });

    it("says what to start first", () => {
        assert.match(
            composeUpFix(runtime({ kind: "podman", running: false })) ?? "",
            /^Start Podman/,
        );
        assert.ok(
            composeUpFix(runtime({ compose: null }))?.includes(
                "`docker compose -f",
            ),
        );
    });
});
