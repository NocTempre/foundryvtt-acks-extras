// @ts-check
/** A page's number appearing and lair chance are its ordinary creature's, never its leaders', casters' or dependants'. */
import { MODULE_ID } from "./constants.mjs";
import { STANDARD_ROLE } from "../importer/leader-roles.mjs";

/** @typedef {{system?: {details?: {appearing?: object}}, flags?: {[scope: string]: {extras?: {encounter?: object}}}}} Resolved the generated creature, as far as this reads it */

const ROLE_AXIS = "role";

/**
 * Take those lines off a creature generated in any other role.
 * @param {Resolved} resolved changed in place
 * @param {{[axis: string]: unknown}} [choices] the generation's axis choices
 */
export function dropGroupLines(resolved, choices = {}) {
  const role = choices[ROLE_AXIS];
  if (!role || role === STANDARD_ROLE) return;
  if (resolved.system?.details?.appearing) resolved.system.details.appearing = { d: "", w: "" };
  delete resolved.flags?.[MODULE_ID]?.extras?.encounter;
}
