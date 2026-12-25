// @ts-check
/**
 * ESLint's rule for a switch on every automation ("Every automation needs a
 * toggle in the settings menu", the owner). Whatever reacts to the world by
 * itself goes through `scripts/lib/automations.mjs`: a listener on a document's
 * change, the tracker, the clock, falling hit points or an attack is
 * `automated(<key>, fn)`, asks `automationOn(<key>)` in its own body, or is
 * `unswitched(fn)`; an attack contributor names its key as the second argument.
 * The key is a row of `automation-catalog.mjs`. Not seen: a wrapped core method,
 * and what a press works out.
 */
import { FEATURE, OWN } from "../scripts/lib/automation-catalog.mjs";

/** @typedef {import("estree").Node} Node */
/** @typedef {import("estree").CallExpression} Call */

/** @type {Set<unknown>} */
const KEYS = new Set([...Object.values(OWN).flat(), ...Object.values(FEATURE).flat()]);
/** Core's hooks that tell of a change, and the module's own that tell of a turn or an attack. */
const EVENTS = [/^(?:pre)?(?:create|update|delete)[A-Z]/u, /^combat\w/u, /^(?:move|target)Token$/u, /TURN_BEGAN|TURN_ENDED|ATTACK|INFLUENCE_MODIFIERS|HIRED/u];
/** A listener's registrar, with the place its listener stands at. */
const REGISTRARS = new Map([["onHpFall", 0], ["onWorldTimeAdvanced", 0], ["onTimeAdvanced", 0]]);

/** @type {(node: Node | undefined) => string} the name a call or a member goes by */
const nameOf = (node) => {
  if (node?.type === "MemberExpression") return nameOf(node.property);
  return node?.type === "Identifier" ? node.name : "";
};

/** @type {(call: Call, at: number) => string} an argument's text, where it is written out */
const written = (call, at) => {
  const given = call.arguments[at];
  return given?.type === "Literal" && typeof given.value === "string" ? given.value : "";
};

/**
 * The listener a call hands over, where it is one this rule reads.
 *
 * @param {Call} call
 * @returns {Node | undefined}
 */
function listenerOf(call) {
  const { callee } = call;
  if (callee.type === "Identifier") return call.arguments[REGISTRARS.get(callee.name) ?? -1];
  if (callee.type !== "MemberExpression" || nameOf(callee.object) !== "Hooks" || !["on", "once"].includes(nameOf(callee))) return undefined;
  const event = written(call, 0) || nameOf(call.arguments[0]);
  return EVENTS.some((form) => form.test(event)) ? call.arguments[1] : undefined;
}

/** @type {import("eslint").Rule.RuleModule} */
export const automations = {
  meta: { type: "problem", schema: [] },
  create: (context) => ({
    CallExpression: (/** @type {Call} */ call) => {
      const name = nameOf(call.callee);
      if ((name === "automated" || name === "automationOn") && call.arguments[0]?.type === "Literal" && !KEYS.has(written(call, 0))) {
        context.report({ node: call, message: `"${written(call, 0)}" is no row of scripts/lib/automation-catalog.mjs, so nobody can switch it off` });
      }
      if (name === "addAttackContributor" && call.callee.type === "Identifier" && nameOf(call.arguments[0]?.type === "CallExpression" ? call.arguments[0].callee : undefined) !== "unswitched" && !KEYS.has(written(call, 1))) {
        context.report({ node: call, message: "An attack contributor names its switch: a row of scripts/lib/automation-catalog.mjs, as the second argument" });
      }
      const listener = listenerOf(call);
      if (listener && !/\b(?:automated|automationOn|unswitched)\(/u.test(context.sourceCode.getText(/** @type {import("eslint").Rule.Node} */ (listener)))) {
        context.report({ node: call, message: "What the module does by itself has a switch: give it a row in scripts/lib/automation-catalog.mjs and wrap this listener in automated(<key>, …), or in unswitched(…) where it only redraws, indexes or cleans up (scripts/lib/automations.mjs)" });
      }
    },
  }),
};
