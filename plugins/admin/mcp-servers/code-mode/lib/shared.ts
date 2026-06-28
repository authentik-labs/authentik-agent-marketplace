/**
 * @file Re-export of the shared plugin utils (`plugins/admin/lib`).
 *
 * This server is its own package, so Node's subpath `imports` can't alias to a
 * path outside it (ERR_INVALID_PACKAGE_TARGET). This shim quarantines the
 * cross-package relative paths so call sites use the server's normal `#shared`
 * alias (via `#*` → `./lib/*.ts`) instead of deep `../../../` imports.
 */
export { parseEnvironment } from "../../../lib/parse.ts";
export {
    resolveDocsURL,
    resolveIntegrationsURL,
} from "../../../lib/resolve.ts";
