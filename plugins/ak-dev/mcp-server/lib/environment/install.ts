/**
 * @file Run `make install` in a fresh authentik checkout, one prerequisite target at a time so
 *   progress updates stream cleanly to the client.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { chooseNode, describeNode, withNode } from "#environment/node";
import { run, tail } from "#process";
import { type Progress, noProgress } from "#results/progress";
import { Result } from "#results/result";

const TARGET_TIMEOUT_MS = 30 * 60_000;

/**
 * Coarse check for whether the target authentik checkout has its dev dependencies installed.
 */
export function checkoutMissingDeps(root: string): string[] {
    const missing: string[] = [];

    if (!existsSync(join(root, ".venv"))) {
        missing.push(".venv (Python)");
    }

    if (!existsSync(join(root, "node_modules"))) {
        missing.push("node_modules (Node)");
    }

    if (!existsSync(join(root, "web", "node_modules"))) {
        missing.push("web/node_modules (Web UI)");
    }

    return missing;
}

function readMakefile(root: string): string {
    try {
        return readFileSync(join(root, "Makefile"), "utf8");
    } catch {
        return "";
    }
}

/**
 * `install`'s prerequisites in the Makefile. Falls back to `install` itself when it has a recipe
 * of its own or the Makefile can't be read.
 */
export function installTargets(root: string, makefile?: string): string[] {
    const text = makefile ?? readMakefile(root);
    const match = /^install:([^#\n]*)(?:#[^\n]*)?\n(\t)?/m.exec(text);

    if (!match || match[2]) {
        return ["install"];
    }

    const targets = match[1]!.trim().split(/\s+/).filter(Boolean);

    return targets.length ? targets : ["install"];
}

/**
 * Run `make install` (or its prerequisite targets in order) inside `root`, auto-selecting a
 * compatible nvm Node when the active Node does not satisfy `engines.node`.
 */
export async function installCheckout(
    root: string,
    progress: Progress = noProgress,
): Promise<Result> {
    const result = new Result("akdev_install");
    const node = chooseNode(root);

    if (!node.ok && !node.switchTo) {
        result.fail();
        result.data.node = node;

        return result.finish(`Not started. ${describeNode(node)}`);
    }

    const targets = installTargets(root);
    const env = withNode({ ...process.env }, node);
    const steps: {
        target: string;
        ok: boolean;
        exit: number;
        output: string;
    }[] = [];

    for (const [index, target] of targets.entries()) {
        progress(
            index,
            targets.length,
            `make ${target} (${index + 1} of ${targets.length})`,
        );

        const out = await run("make", [target], {
            cwd: root,
            env,
            timeoutMs: TARGET_TIMEOUT_MS,
        });

        steps.push({
            target,
            ok: out.code === 0,
            exit: out.code,
            output: out.code === 0 ? "" : tail(out, 4000),
        });

        result.checked.push(`make ${target}`);

        if (out.code !== 0) {
            result.fail();
            result.command(`make ${target}`);
            result.data = { steps, node };
            progress(targets.length, targets.length, `make ${target} failed`);

            return result.finish(`\`make ${target}\` exited ${out.code}`);
        }
    }

    progress(targets.length, targets.length, "installed");
    result.data = { steps, node };

    const using = node.switchTo
        ? ` (using nvm Node ${node.switchTo.version})`
        : "";

    return result.finish(
        `Installed checkout dependencies via \`make install\`${using}`,
    );
}
