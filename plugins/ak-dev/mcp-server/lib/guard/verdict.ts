/**
 * @file Decide whether the configured database is a dev database the server may touch.
 */

import { type Environment, discover } from "#environment/discover";
import {
    allowlistChanged,
    suggestedAllowlist as suggest,
} from "#guard/allowlist";
import { type Check, staticChecks } from "#guard/checks";
import { databaseChecks } from "#guard/signals";

export type { Check } from "#guard/checks";
export { allowEntry, staticChecks } from "#guard/checks";
export { licenseSignal } from "#guard/signals";

export interface Verdict {
    ok: boolean;
    checks: Check[];
    allowlistChanged: boolean;
}

export const failedChecks = (verdict: Verdict) =>
    verdict.checks.filter((c) => !c.ok);

export async function evaluate(
    env: Environment,
    connect = true,
): Promise<Verdict> {
    const checks = staticChecks(env);

    if (connect && checks.every((c) => c.ok)) {
        checks.push(...(await databaseChecks(env)));
    } else if (connect) {
        checks.push({
            name: "database",
            ok: false,
            detail: "not checked: an earlier check failed",
        });
    }

    return {
        ok: checks.every((c) => c.ok),
        checks: checks.map(({ fix, ...check }) =>
            check.ok ? check : { ...check, fix },
        ),
        allowlistChanged: allowlistChanged(env),
    };
}

function unavailable(error: unknown): Verdict {
    return {
        ok: false,
        checks: [
            {
                name: "guard",
                ok: false,
                detail: `couldn't run: ${error instanceof Error ? error.message : String(error)}`,
                fix: "Run `akdev_status` for the full error.",
            },
        ],
        allowlistChanged: false,
    };
}

/**
 * The environment and its verdict, without throwing.
 */
export async function inspect(
    root: string,
): Promise<{ env: Environment | null; verdict: Verdict }> {
    let env: Environment | null = null;

    try {
        env = await discover(root);

        return { env, verdict: await evaluate(env) };
    } catch (error) {
        return { env, verdict: unavailable(error) };
    }
}

/**
 * The local.env.yml entry that would admit this database, for the person to review.
 */
export function suggestedAllowlist(
    env: Environment,
    verdict: Verdict,
): string | null {
    return suggest(env, failedChecks(verdict));
}
