/**
 * The list behind lib's one stack-row slot (`registerStackRowControl`): each
 * feature that puts a line or a press on a stack's row on the group sheet
 * registers one source here, and the slot is answered by their lines in the order
 * they were registered. A source is `(group, stack) => object[]|null`, one of lib's
 * row controls (docs/lib/API.md); one that throws or answers null leaves only
 * its own lines out.
 */
import { MODULE_ID } from "./constants.mjs";

/** @type {Array<(group: object, stack: object) => object[]|null>} */
const sources = [];

/**
 * Add a source of row controls.
 * @param {(group: object, stack: object) => object[]|null} fn
 * @returns {() => void} removes the source
 */
export function registerRowControlSource(fn) {
  if (typeof fn !== "function") return () => {};
  sources.push(fn);
  return () => {
    const at = sources.indexOf(fn);
    if (at !== -1) sources.splice(at, 1);
  };
}

/**
 * The controls of a stack's row: every registered source's lines, in the order
 * the sources were registered. This is the function lib's slot is given.
 * @param {object} group
 * @param {object} stack
 * @returns {object[]}
 */
export function composeRowControls(group, stack) {
  const lines = [];
  for (const source of sources) {
    try {
      const answer = source(group, stack);
      if (Array.isArray(answer)) lines.push(...answer);
    } catch (error) {
      console.warn(`${MODULE_ID} | a stack-row control source failed`, error);
    }
  }
  return lines;
}
