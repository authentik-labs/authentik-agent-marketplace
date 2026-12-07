/**
 * @file Instructions supplied to MCP clients. First 512 chars hold the core rules (for Codex).
 */

export const INSTRUCTIONS = `\
Use these tools to check authentik changes before you report them done. Call akdev_generated \
after changing models, serializers, views or API routes. Call akdev_lint with no paths to lint \
the whole change. Use akdev_skill to read a repo skill before answering how-to questions. Results \
list what they skipped and couldn't tell; repeat that when you summarize. Nothing here pushes or \
contacts GitHub.

Tool guide:
- Call akdev_status first: it checks whether this directory is an authentik checkout, shows how \
this machine runs Postgres and containers, reports missing checkout dependencies, and shows the \
database guard verdict.
- If checkout dependencies are missing on a fresh clone, ask the person and call akdev_install.
- If Postgres isn't running, ask the person and call akdev_services with action 'up'. You can \
call akdev_generated immediately afterward without restarting the server.
- To start, stop, inspect, or read logs for the full local stack (containers + web-watch + \
ak allinone), ask the person and call akdev_stack.
- akdev_generated, akdev_lint, akdev_services, akdev_stack, and akdev_install stream progress \
when supported or return a jobId to poll with akdev_job.
- A result's \`unknown\` list means the tool couldn't tell. Never report those items as passing.
`;
