/**
 * @file Load optional dependencies lazily so hooks and CLI checks work even before npm install.
 */

export const PLUGIN_INSTALL_HINT =
    "Run `npm install` in the plugin's mcp-server directory (or start a new Claude Code session so the SessionStart hook installs it).";

function isMissingModule(error: unknown): boolean {
    return (error as { code?: string } | null)?.code === "ERR_MODULE_NOT_FOUND";
}

/**
 * Turn a missing-module import error into `null`; rethrow everything else.
 */
export function delegateImportError(error: unknown): null {
    if (isMissingModule(error)) {
        return null;
    }

    throw error;
}

/**
 * Format a clear message when an optional dependency isn't installed.
 */
export function formatPackageMissingMessage(pkg: string): string {
    return `\`${pkg}\` isn't installed. ${PLUGIN_INSTALL_HINT}`;
}
