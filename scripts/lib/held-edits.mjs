// @ts-check
/**
 * An edit held against what a write would put there: its key, the decision on
 * it, and whether two stored values are the same figure. Pure.
 */

/**
 * The key an edit is decided by: the document and the field, one per stored value.
 * @type {(uuid: unknown, path: unknown) => string}
 */
export const editKey = (uuid, path) => `${String(uuid)}#${String(path)}`;

/**
 * What the caller decided for one edit: "take" writes the page's value over
 * the Judge's, "keep" leaves the Judge's standing. A decision is "keep" or
 * "take" for every edit, or `{keep?: Set<key>, take?: Set<key>, all?: "keep"|"take"}`
 * per key with `all` for the rest; none, or a key it does not name, keeps.
 * @param {"keep"|"take"|{keep?: Set<string>, take?: Set<string>, all?: "keep"|"take"}|null|undefined} decision
 * @param {string} key an `editKey`
 * @returns {"keep"|"take"}
 */
export function decides(decision, key) {
  if (decision === "take" || decision === "keep") return decision;
  if (decision?.take?.has(key)) return "take";
  if (decision?.keep?.has(key)) return "keep";
  return decision?.all === "take" ? "take" : "keep";
}

/**
 * One edit, as a repair reports it to the caller that decides it: the
 * document, the field, the value the document holds, the value the page gives
 * and the page reference. `unstamped` marks a value the import wrote before
 * it recorded what it wrote, so the difference may be the page's own change
 * as readily as the Judge's; it is present only when true.
 * @param {{uuid: string, name?: string, path: string, current: unknown, page: unknown, cite?: string, unstamped?: boolean}} edit
 * @returns {{key: string, uuid: string, name: string, path: string, current: unknown, page: unknown, cite: string,
 *   unstamped?: true}}
 */
export const heldEdit = ({ uuid, name = "", path, current, page, cite = "", unstamped = false }) =>
  ({ key: editKey(uuid, path), uuid, name, path, current, page, cite, ...(unstamped ? { unstamped: true } : {}) });

/**
 * JSON with every object's keys in sorted order and undefined members dropped, so equal data writes equal text.
 * @type {(value: unknown) => string}
 */
export const stableJson = (value) => {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    const members = Object.entries(value).filter(([, held]) => held !== undefined).sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${members.map(([k, held]) => `${JSON.stringify(k)}:${stableJson(held)}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
};

/**
 * Whether two stored values are the same figure, whatever the order their
 * object keys were written in.
 * @param {unknown} a
 * @param {unknown} b
 * @returns {boolean}
 */
export const sameValue = (a, b) => stableJson(a) === stableJson(b);
