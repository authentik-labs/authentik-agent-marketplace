/**
 * @file Manage authentik's local runtime stack: compose containers (Postgres + S3),
 *   `web-watch` (`pnpm --dir web run watch`), and the backend (`uv run ak allinone`, or
 *   `watchexec` when requested). Processes run detached in their own process groups with logs
 *   under `.git/akdev/logs/` and state persisted in `.git/akdev/stack.json` so they survive
 *   between tool calls and can be inspected or stopped cleanly from any session.
 */

import { spawn } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { chooseNode, withNode } from "#environment/node";
import { UV_RUN } from "#environment/python";
import { containerRuntime } from "#environment/runtime";
import { composeCommand, services } from "#environment/services";
import { failedChecks, inspect, suggestedAllowlist } from "#guard/verdict";
import { which } from "#process";
import { GIT_ENV } from "#repo";
import { type Progress, noProgress } from "#results/progress";
import { Result } from "#results/result";
import { storeDir } from "#results/store";

export type StackAction = "up" | "down" | "status" | "logs";

export type StackServiceName = "backend" | "web";

export interface ManagedProcess {
    pid: number;
    command: string[];
    log: string;
    startedAt: string;
}

export interface StackState {
    url: string;
    backend?: ManagedProcess;
    web?: ManagedProcess;
}

export interface StackUpOptions {
    /** Use `watchexec` to restart the backend on `.py` / `.rs` changes when available. */
    watchBackend?: boolean;
    /** Skip starting `pnpm --dir web run watch` (useful when working backend-only). */
    skipWeb?: boolean;
}

export interface StackDownOptions {
    /** Also stop the Docker/Podman compose containers (never passes `-v`). */
    includeContainers?: boolean;
}

export interface StackLogsOptions {
    service?: StackServiceName | "all";
    lines?: number;
}

const DEFAULT_BASE_URL = "http://localhost:9000";
const READY_PATH = "/-/health/ready/";
const WEB_ARTIFACT = "web/dist/standalone/loading/startup.html";
const WEB_BUILD_TIMEOUT_MS = 90_000;
const HEALTH_TIMEOUT_MS = 180_000;
const STOP_GRACE_MS = 5_000;

export function stackStatePath(root: string): string {
    return join(storeDir(root), "stack.json");
}

export function stackLogPath(root: string, service: StackServiceName): string {
    return join(storeDir(root, "logs"), `${service}.log`);
}

export function loadStackState(root: string): StackState | null {
    try {
        return JSON.parse(readFileSync(stackStatePath(root), "utf8")) as StackState;
    } catch {
        return null;
    }
}

export function saveStackState(root: string, state: StackState): void {
    writeFileSync(stackStatePath(root), `${JSON.stringify(state, null, 2)}\n`);
}

export function clearStackState(root: string): void {
    rmSync(stackStatePath(root), { force: true });
}

export function isProcessAlive(pid: number): boolean {
    if (!Number.isInteger(pid) || pid <= 0) {
        return false;
    }

    try {
        process.kill(pid, 0);

        return true;
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === "EPERM";
    }
}

/**
 * Read the last `lines` lines of `filePath`, or an empty string if the file doesn't exist.
 */
export function readLogTail(filePath: string, lines = 80): string {
    if (!existsSync(filePath)) {
        return "";
    }

    const content = readFileSync(filePath, "utf8");

    if (!content) {
        return "";
    }

    return content.trimEnd().split("\n").slice(-Math.max(1, lines)).join("\n");
}

/**
 * Build the backend command (`uv run ak allinone`, or wrapped in `watchexec` when requested).
 */
export function backendCommand(watchBackend: boolean, hasWatchexec = which("watchexec")): string[] {
    const base = [...UV_RUN, "ak", "allinone"];

    if (watchBackend && hasWatchexec) {
        return [
            "watchexec",
            "--on-busy-update=restart",
            "--stop-signal=SIGINT",
            "--exts",
            "py,rs",
            "--no-meta",
            "--notify",
            "--",
            ...base,
        ];
    }

    return base;
}

/**
 * Build the frontend watcher command (`pnpm --dir web run watch`).
 */
export function webCommand(): string[] {
    return ["pnpm", "--dir", "web", "run", "watch"];
}

/**
 * Environment variables for spawned stack processes (macOS fork-safety + matching nvm Node).
 */
export function stackEnv(
    root: string,
    baseEnv: NodeJS.ProcessEnv = process.env,
    platform: NodeJS.Platform = process.platform,
): NodeJS.ProcessEnv {
    const env = withNode({ ...baseEnv, ...GIT_ENV }, chooseNode(root));

    if (platform === "darwin" && !env.OBJC_DISABLE_INITIALIZE_FORK_SAFETY) {
        env.OBJC_DISABLE_INITIALIZE_FORK_SAFETY = "YES";
    }

    return env;
}

export function readyUrl(baseUrl: string): string {
    return `${baseUrl.replace(/\/+$/, "")}${READY_PATH}`;
}

export async function probeHealth(baseUrl: string, timeoutMs = 2_000): Promise<boolean> {
    try {
        const response = await fetch(readyUrl(baseUrl), {
            signal: AbortSignal.timeout(timeoutMs),
        });

        return response.ok;
    } catch {
        return false;
    }
}

function spawnDetached(
    root: string,
    service: StackServiceName,
    command: string[],
    env: NodeJS.ProcessEnv,
): ManagedProcess {
    const log = stackLogPath(root, service);
    const fd = openSync(log, "w");
    const [bin, ...args] = command;

    try {
        const child = spawn(bin!, args, {
            cwd: root,
            env,
            detached: true,
            stdio: ["ignore", fd, fd],
        });

        child.unref();

        if (!child.pid) {
            throw new Error(`failed to spawn ${command.join(" ")}`);
        }

        return {
            pid: child.pid,
            command,
            log,
            startedAt: new Date().toISOString(),
        };
    } finally {
        closeSync(fd);
    }
}

async function stopProcessGroup(proc: ManagedProcess): Promise<"stopped" | "killed" | "exited"> {
    if (!isProcessAlive(proc.pid)) {
        return "exited";
    }

    const signalGroup = (signal: NodeJS.Signals) => {
        try {
            process.kill(-proc.pid, signal);
        } catch {
            try {
                process.kill(proc.pid, signal);
            } catch {
                // Already exited.
            }
        }
    };

    signalGroup("SIGTERM");

    const deadline = Date.now() + STOP_GRACE_MS;

    while (Date.now() < deadline) {
        if (!isProcessAlive(proc.pid)) {
            return "stopped";
        }

        await new Promise((r) => setTimeout(r, 200));
    }

    signalGroup("SIGKILL");

    return "killed";
}

async function waitForFile(path: string, pid: number, timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
        if (existsSync(path)) {
            return true;
        }

        if (!isProcessAlive(pid)) {
            return false;
        }

        await new Promise((r) => setTimeout(r, 500));
    }

    return existsSync(path);
}

async function waitForReady(
    baseUrl: string,
    backendPid: number,
    timeoutMs: number,
): Promise<{ ready: boolean; crashed: boolean }> {
    const deadline = Date.now() + timeoutMs;

    while (Date.now() < deadline) {
        if (!isProcessAlive(backendPid)) {
            return { ready: false, crashed: true };
        }

        if (await probeHealth(baseUrl)) {
            return { ready: true, crashed: false };
        }

        await new Promise((r) => setTimeout(r, 1_000));
    }

    return { ready: await probeHealth(baseUrl), crashed: !isProcessAlive(backendPid) };
}

export async function stackStatus(root: string): Promise<Result> {
    const result = new Result("akdev_stack");
    const state = loadStackState(root);
    const url = state?.url ?? DEFAULT_BASE_URL;
    const healthy = await probeHealth(url);

    const processView = (proc?: ManagedProcess) =>
        proc
            ? {
                  running: isProcessAlive(proc.pid),
                  pid: proc.pid,
                  command: proc.command.join(" "),
                  log: proc.log,
                  startedAt: proc.startedAt,
              }
            : { running: false };

    const backend = processView(state?.backend);
    const web = processView(state?.web);

    const runtime = await containerRuntime(true);
    let containers: unknown = null;

    if (composeCommand(runtime, "status")) {
        const svc = await services(root, runtime, "status");
        containers = svc.data;
        result.checked.push("containers");
    } else {
        result.skip("containers", "no container runtime with compose on PATH");
    }

    result.checked.push("backend", "web", readyUrl(url));
    result.data = { url, healthy, backend, web, containers };

    const runningParts = [
        backend.running ? "backend" : null,
        web.running ? "web-watch" : null,
    ].filter(Boolean);

    const headline = healthy
        ? `Stack is healthy at ${url} (${runningParts.join(" + ") || "external process"})`
        : runningParts.length
          ? `Running (${runningParts.join(" + ")}) but ${readyUrl(url)} isn't ready yet`
          : "Stack is stopped";

    return result.finish(headline);
}

export function stackLogs(root: string, options: StackLogsOptions = {}): Result {
    const result = new Result("akdev_stack");
    const service = options.service ?? "all";
    const lines = options.lines ?? 80;
    const targets: StackServiceName[] = service === "all" ? ["backend", "web"] : [service];
    const logs: Record<string, { path: string; tail: string }> = {};

    for (const name of targets) {
        const path = stackLogPath(root, name);
        logs[name] = { path, tail: readLogTail(path, lines) };
        result.checked.push(`${name} log`);
    }

    result.data = { lines, logs };

    return result.finish(`Read last ${lines} line(s) of ${targets.join(" and ")} log(s)`);
}

export async function stackDown(
    root: string,
    options: StackDownOptions = {},
    progress: Progress = noProgress,
): Promise<Result> {
    const result = new Result("akdev_stack");
    const state = loadStackState(root);
    const total = options.includeContainers ? 3 : 2;
    const outcomes: Record<string, string> = {};

    progress(0, total, "stopping backend");

    if (state?.backend) {
        outcomes.backend = await stopProcessGroup(state.backend);
        result.checked.push("backend");
    } else {
        outcomes.backend = "not tracked";
    }

    progress(1, total, "stopping web-watch");

    if (state?.web) {
        outcomes.web = await stopProcessGroup(state.web);
        result.checked.push("web");
    } else {
        outcomes.web = "not tracked";
    }

    clearStackState(root);

    if (options.includeContainers) {
        progress(2, total, "stopping compose containers");
        const runtime = await containerRuntime(true);

        if (composeCommand(runtime, "down")) {
            const svc = await services(root, runtime, "down");
            outcomes.containers = svc.ok ? "stopped" : "failed";
            result.checked.push("containers");

            if (!svc.ok) {
                result.fail();
                result.data.containers = svc.toJSON();
            }
        } else {
            result.skip("containers", "no container runtime with compose on PATH");
        }
    }

    progress(total, total, "stack stopped");
    result.data.outcomes = outcomes;

    return result.finish(
        options.includeContainers
            ? "Stopped backend, web-watch, and dev containers (volumes kept)"
            : "Stopped backend and web-watch (dev containers left running)",
    );
}

export async function stackUp(
    root: string,
    options: StackUpOptions = {},
    progress: Progress = noProgress,
): Promise<Result> {
    const result = new Result("akdev_stack");
    const total = options.skipWeb ? 4 : 5;
    let step = 0;

    // 1. Containers (Postgres + S3) when a compose runtime is available.
    const runtime = await containerRuntime(true);

    if (composeCommand(runtime, "up")) {
        progress(step, total, "starting Postgres and S3 containers");
        const svc = await services(root, runtime, "up");
        result.checked.push("containers");
        result.data.containers = svc.data;

        if (!svc.ok) {
            result.fail();

            return result.finish(`Failed to start containers: ${svc.summary}`);
        }
    } else {
        result.skip("containers", "no container runtime with compose on PATH (assuming native DB)");
    }

    step++;

    // 2. Database guard + config check before spawning `ak allinone`.
    progress(step, total, "checking database guard");
    const { env, verdict } = await inspect(root);
    result.checked.push("guard");

    if (!verdict.ok) {
        const failed = failedChecks(verdict);
        result.fail();

        result.data = {
            ...result.data,
            guard: verdict,
            allowlistSuggestion: env ? suggestedAllowlist(env, verdict) : null,
        };

        return result.finish(
            `Database guard refused: ${failed.map((c) => `${c.name}: ${c.detail}`).join("; ")}`,
        );
    }

    const url = String(env?.config.webBaseUrl?.value || DEFAULT_BASE_URL);
    const state: StackState = { ...loadStackState(root), url };
    const spawnEnv = stackEnv(root);

    step++;

    // 3. Frontend watcher (`pnpm --dir web run watch`).
    if (!options.skipWeb) {
        progress(step, total, "starting web-watch");

        if (state.web && isProcessAlive(state.web.pid)) {
            result.checked.push("web (already running)");
        } else {
            if (!existsSync(join(root, "web", "node_modules"))) {
                result.fail();
                result.command("make web-install");

                return result.finish(
                    "web/node_modules is missing; run `akdev_install` or `make web-install` first",
                );
            }

            state.web = spawnDetached(root, "web", webCommand(), spawnEnv);
            saveStackState(root, state);
            result.checked.push("web-watch");

            // Rust embeds web/dist/standalone/loading/startup.html via include_str! at compile time.
            const startupHtml = join(root, WEB_ARTIFACT);

            if (!existsSync(startupHtml)) {
                progress(step, total, "waiting for initial web/dist build");
                const built = await waitForFile(startupHtml, state.web.pid, WEB_BUILD_TIMEOUT_MS);

                if (!built) {
                    result.fail();
                    result.data.webLog = readLogTail(state.web.log, 40);

                    return result.finish(
                        `web-watch didn't produce ${WEB_ARTIFACT} in time; check ${state.web.log}`,
                    );
                }
            }
        }

        step++;
    } else {
        result.skip("web-watch", "skipWeb=true");
    }

    // 4. Backend (`uv run ak allinone`, or `watchexec` when watchBackend=true).
    progress(step, total, "starting backend (ak allinone)");

    if (state.backend && isProcessAlive(state.backend.pid)) {
        result.checked.push("backend (already running)");
    } else {
        const useWatch = Boolean(options.watchBackend);
        const hasWatchexec = which("watchexec");

        if (useWatch && !hasWatchexec) {
            result.skip("run-watch", "watchexec isn't on PATH; running plain `uv run ak allinone`");
        }

        state.backend = spawnDetached(
            root,
            "backend",
            backendCommand(useWatch, hasWatchexec),
            spawnEnv,
        );

        saveStackState(root, state);
        result.checked.push("backend");
    }

    step++;

    // 5. Wait for `/-/health/ready/`.
    progress(step, total, `waiting for ${readyUrl(url)}`);
    const { ready, crashed } = await waitForReady(url, state.backend.pid, HEALTH_TIMEOUT_MS);
    result.checked.push(readyUrl(url));

    result.data = {
        ...result.data,
        url,
        healthy: ready,
        backend: state.backend,
        web: state.web ?? null,
    };

    if (crashed) {
        result.fail();
        result.data.backendLog = readLogTail(state.backend.log, 50);

        return result.finish(
            `Backend exited before becoming ready; see backendLog or ${state.backend.log}`,
        );
    }

    if (!ready) {
        result.unsure(
            readyUrl(url),
            `still not returning 200 after ${HEALTH_TIMEOUT_MS / 1000}s (process is still running; check akdev_stack logs)`,
        );

        return result.finish(`Started stack processes, but ${readyUrl(url)} isn't ready yet`);
    }

    progress(total, total, `ready at ${url}`);

    return result.finish(`Full stack is up and ready at ${url}`);
}
