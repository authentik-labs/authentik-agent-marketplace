/**
 * @file Re-export of the shared plugin utils (`plugins/admin/lib`).
 *
 * This server is its own package, so Node's subpath `imports` can't alias to a
 * path outside it (ERR_INVALID_PACKAGE_TARGET). This shim quarantines the single
 * cross-package relative path so call sites use the server's normal `#shared`
 * alias (via `#*` → `./lib/*.ts`) instead of a deep `../../../` import.
 */
export { parseEnvironment } from "../../../lib/parse.ts";
