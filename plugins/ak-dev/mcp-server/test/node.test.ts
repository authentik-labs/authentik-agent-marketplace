/**
 * @file Unit tests for nvm Node.js version selection.
 */

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, describe, it } from "node:test";

import {
    chooseNode,
    describeNode,
    nodeBinary,
    withNode,
} from "#environment/node";

const RANGE = "^24.22.3 || >=26.13.1";
const dirs: string[] = [];

function fakeNvm(versions: string[], { script = true } = {}): string {
    const dir = mkdtempSync(join(tmpdir(), "akdev-nvm-"));
    dirs.push(dir);

    if (script) {
        writeFileSync(join(dir, "nvm.sh"), "");
    }

    for (const version of versions) {
        const bin = join(dir, "versions", "node", `v${version}`, "bin");
        mkdirSync(bin, { recursive: true });
        writeFileSync(join(bin, "node"), "");
    }

    return dir;
}

afterEach(() => {
    for (const dir of dirs.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

describe("node choice", () => {
    it("keeps a Node that fits", () => {
        const choice = chooseNode(undefined, {
            current: "26.13.1",
            range: RANGE,
            nvmDir: fakeNvm([]),
        });

        assert.equal(choice.ok, true);
        assert.equal(withNode({ PATH: "/usr/bin" }, choice).PATH, "/usr/bin");
        assert.equal(nodeBinary(choice), process.execPath);
    });

    it("keeps any Node when package.json sets no range", () => {
        assert.equal(
            chooseNode(undefined, { current: "18.0.0", range: null }).ok,
            true,
        );
    });

    it("switches to the newest nvm version that fits", () => {
        const nvmDir = fakeNvm([
            "22.22.3",
            "24.16.0",
            "24.22.3",
            "24.23.0",
            "26.2.0",
        ]);
        const choice = chooseNode(undefined, {
            current: "26.2.0",
            range: RANGE,
            nvmDir,
        });

        assert.equal(choice.ok, false);
        assert.equal(choice.switchTo?.version, "24.23.0");

        const bin = join(nvmDir, "versions", "node", "v24.23.0", "bin");

        assert.equal(
            withNode({ PATH: "/usr/bin" }, choice).PATH,
            `${bin}${delimiter}/usr/bin`,
        );
        assert.equal(nodeBinary(choice), join(bin, "node"));
        assert.ok(describeNode(choice).includes("nvm use 24.23.0"));
    });

    it("ignores version folders without a node binary", () => {
        const nvmDir = fakeNvm(["24.16.0"]);
        mkdirSync(join(nvmDir, "versions", "node", "v26.20.0", "bin"), {
            recursive: true,
        });

        assert.equal(
            chooseNode(undefined, { current: "26.2.0", range: RANGE, nvmDir })
                .switchTo,
            null,
        );
    });

    it("suggests nvm install when nothing installed fits", () => {
        const choice = chooseNode(undefined, {
            current: "26.2.0",
            range: RANGE,
            nvmDir: fakeNvm(["24.16.0"]),
        });

        assert.equal(choice.switchTo, null);
        assert.ok(choice.hint?.includes("nvm install 26"));
    });

    it("says to install Node when there's no nvm", () => {
        const nvmDir = fakeNvm([], { script: false });
        const choice = chooseNode(undefined, {
            current: "26.2.0",
            range: RANGE,
            nvmDir,
        });

        assert.equal(
            choice.hint,
            `Install a Node.js that fits ${RANGE}, then try again.`,
        );
    });
});
