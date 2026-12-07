/**
 * @file Oxfmt configuration for authentik-agent-marketplace.
 */

import { DefaultIgnorePatterns, createOxfmtConfig } from "@goauthentik/oxfmt-config";

export default createOxfmtConfig({
    ignorePatterns: [...DefaultIgnorePatterns, "pnpm-lock.yaml", ".github/**"],
});
