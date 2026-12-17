// @ts-check
/**
 * Claude Code PreToolUse hook (SubagentHandback) holding an architect's report
 * until it names the owner's calls: a heading or line `Owner's calls`, under
 * which every option that narrows, works around or goes past the owner's
 * quoted words is listed with those words, or `none`, and a `Reuse ladder`,
 * which names for each mechanism its rung (reuse, extend, enhance, invent) and
 * the existing thing it reuses or extends. The orchestrator puts each listed
 * call to the owner and takes none of them itself.
 */
import fs from "node:fs";

/** @typedef {{ agent_type?: string, tool_input?: { message?: unknown } }} Payload */

const NAMED = /^[ \t>*#-]*owner['’]s calls\b/imu;
const LADDER = /^[ \t>*#-]*reuse ladder\b/imu;

const REASON = "An architect's report names the owner's calls before it is handed back. Add a section headed "
  + "\"Owner's calls\" listing every option in this design that narrows, works around or goes past the "
  + "owner's quoted words, each with those words and what it would change, or write \"Owner's calls: none\". "
  + "The orchestrator puts each listed call to the owner; none is taken for them. The owner: \"Your 'fix' "
  + "is to ignore the entire design migration?\"";

const LADDER_REASON = "An architect's report climbs the design ladder before it is handed back. Add a section "
  + "headed \"Reuse ladder\" naming, for each mechanism, its rung (reuse, extend, enhance or invent) and the "
  + "existing thing in Foundry core, the system or lib that it reuses or extends; a mechanism on the invent "
  + "rung is also listed under \"Owner's calls\". The owner: \"How many times do I need to repeat the "
  + "instruction to design once, apply broadly.\" and \"It's in the one line reuse > extend > enrich > explore "
  + "(new design is last)\"";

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
const missing = agent === "architect" && typeof message === "string"
  ? [NAMED.test(message) ? null : REASON, LADDER.test(message) ? null : LADDER_REASON].filter(Boolean)
  : [];
if (missing.length) {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: missing.join(" ") } }));
}
