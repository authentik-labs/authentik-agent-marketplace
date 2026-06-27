import assert from "node:assert/strict";
import { test } from "node:test";

import {
    DOCS_CURRENT_ORIGIN,
    DOCS_NEXT_ORIGIN,
    INTEGRATIONS_ORIGIN,
    isPrerelease,
    resolveDocsURL,
    resolveDocsURLFromEnv,
    resolveIntegrationsURL,
} from "./resolve.ts";

test("isPrerelease detects a hyphenated tag", () => {
    assert.equal(isPrerelease("2026.8.0-rc1"), true);
    assert.equal(isPrerelease("2026.8.0"), false);
});

test("resolveDocsURLFromEnv precedence: AK_AGENT_DOCS_URL > AK_DOCS_URL > default", () => {
    assert.equal(
        resolveDocsURLFromEnv({
            AK_AGENT_DOCS_URL: "https://a",
            AK_DOCS_URL: "https://b",
        }),
        "https://a",
    );
    assert.equal(
        resolveDocsURLFromEnv({ AK_DOCS_URL: "https://b" }),
        "https://b",
    );
    assert.equal(resolveDocsURLFromEnv({}), DOCS_NEXT_ORIGIN);
});

test("resolveDocsURLFromEnv normalizes trailing slashes and ignores blank values", () => {
    assert.equal(
        resolveDocsURLFromEnv({ AK_AGENT_DOCS_URL: "https://a/sub///" }),
        "https://a/sub",
    );
    assert.equal(
        resolveDocsURLFromEnv({ AK_AGENT_DOCS_URL: "   " }),
        DOCS_NEXT_ORIGIN,
    );
});

test("resolveDocsURL: env override beats version derivation", () => {
    assert.equal(
        resolveDocsURL({ AK_DOCS_URL: "https://team" }, "2026.8.0"),
        "https://team",
    );
});

test("resolveDocsURL: derives from version when no override", () => {
    assert.equal(resolveDocsURL({}, "2026.8.0"), DOCS_CURRENT_ORIGIN); // stable
    assert.equal(resolveDocsURL({}, "2026.8.0-rc1"), DOCS_NEXT_ORIGIN); // prerelease
    assert.equal(resolveDocsURL({}), DOCS_NEXT_ORIGIN); // unknown version
});

test("resolveDocsURL: per-channel origin overrides apply to the derived branch", () => {
    assert.equal(
        resolveDocsURL(
            { CURRENT_RELEASE_ORIGIN: "https://stable.example" },
            "2026.8.0",
        ),
        "https://stable.example",
    );
    assert.equal(
        resolveDocsURL(
            { PRE_RELEASE_ORIGIN: "https://next.example" },
            "2026.8.0-rc1",
        ),
        "https://next.example",
    );
});

test("resolveIntegrationsURL precedence and default", () => {
    assert.equal(
        resolveIntegrationsURL({
            AK_AGENT_INTEGRATIONS_URL: "https://i",
            AK_INTEGRATIONS_URL: "https://j",
        }),
        "https://i",
    );
    assert.equal(
        resolveIntegrationsURL({ AK_INTEGRATIONS_URL: "https://j" }),
        "https://j",
    );
    assert.equal(resolveIntegrationsURL({}), INTEGRATIONS_ORIGIN);
});
