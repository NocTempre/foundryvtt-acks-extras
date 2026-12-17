// @ts-check
/**
 * Claude Code PreToolUse hook (SubagentHandback) holding an architect's report
 * until it names the owner's calls: a heading or line `Owner's calls`, under
 * which every option that narrows, works around or goes past the owner's
 * quoted words is listed with those words, or `none`. The orchestrator puts
 * each listed call to the owner and takes none of them itself.
 */
import fs from "node:fs";

/** @typedef {{ agent_type?: string, tool_input?: { message?: unknown } }} Payload */

const NAMED = /^[ \t>*#-]*owner['’]s calls\b/imu;

const REASON = "An architect's report names the owner's calls before it is handed back. Add a section headed "
  + "\"Owner's calls\" listing every option in this design that narrows, works around or goes past the "
  + "owner's quoted words, each with those words and what it would change, or write \"Owner's calls: none\". "
  + "The orchestrator puts each listed call to the owner; none is taken for them. The owner: \"Your 'fix' "
  + "is to ignore the entire design migration?\"";

/** @returns {Payload} the hook's payload, or none where it cannot be read */
function payloadOf() {
  try {
    /** @type {unknown} */
    const read = JSON.parse(fs.readFileSync(0, "utf8"));
    return /** @type {Payload} */ (read);
  } catch {
    return {};
  }
}

const { agent_type: agent, tool_input: input } = payloadOf();
const message = input?.message;
if (agent === "architect" && typeof message === "string" && !NAMED.test(message)) {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: REASON } }));
}
