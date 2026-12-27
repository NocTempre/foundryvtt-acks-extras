// @ts-check
/**
 * How a sheet writes a list of rows without losing what it does not show.
 * Foundry-free, so the harness can assert it.
 *
 * An array field is updated by replacing it whole, and each row is cleaned as
 * a complete value: a row field the form does not render resets to its schema
 * initial, and an update keyed through a row's index
 * (`system.templates.0.abilities`) replaces the outer list with that one row.
 * `keepUnrenderedFields` answers the first from a sheet's `_processFormData`;
 * `rowListUpdate` answers the second for its add and delete controls. A
 * submitted list stays keyed by index until the model cleans it: read it with
 * `rowsOf`.
 */

/**
 * A plain object: not null, not an array.
 * @param {unknown} v
 * @returns {v is Record<string, unknown>}
 */
export function isRecord(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/**
 * Whether a form key is an array slot: digits only.
 * @param {string} key
 * @returns {boolean}
 */
export function isIndex(key) {
  return /^\d+$/u.test(key);
}

/**
 * The rows of a list as an array, from an array or from the index-keyed object
 * a form submits for one (`{0: {...}, 1: {...}}`), in index order.
 * @param {unknown} value
 * @returns {unknown[]}
 */
export function rowsOf(value) {
  if (!isKeyed(value)) return [];
  return Object.keys(value).filter(isIndex).sort((a, b) => Number(a) - Number(b)).map((k) => value[k]);
}

/**
 * An array or a plain object, whose members the form names by key (an array's
 * by its digits).
 * @param {unknown} v
 * @returns {v is Record<string, unknown>}
 */
function isKeyed(v) {
  return Array.isArray(v) || isRecord(v);
}

/**
 * The member of a keyed node under `key`, or undefined where the node is not one.
 * @param {unknown} node
 * @param {string} key
 * @returns {unknown}
 */
function memberOf(node, key) {
  return isKeyed(node) ? node[key] : undefined;
}

/**
 * Fill each array element in `submitted` (a sheet's expanded form data) with
 * whatever its stored twin in `source` (the document's `_source`) holds and
 * the form did not send; mutates and returns `submitted`.
 *
 * A submitted value always wins and a stored one only fills an absence, at
 * every depth of the element. The form still decides how many elements an
 * array holds: an element is never added or dropped here. Outside arrays
 * nothing is filled, since an update merges plain objects and already keeps
 * what was not sent.
 *
 * @template T
 * @param {T} submitted
 * @param {unknown} source
 * @returns {T}
 */
export function keepUnrenderedFields(submitted, source) {
  descend(submitted, source);
  return submitted;
}

/**
 * Walk a sent object beside its stored twin, filling the arrays found.
 * @param {unknown} sent
 * @param {unknown} stored
 */
function descend(sent, stored) {
  if (!isRecord(sent) || !isRecord(stored)) return;
  for (const [key, value] of Object.entries(sent)) {
    const prior = stored[key];
    if (Array.isArray(prior) && isKeyed(value)) fillSlots(value, prior);
    else descend(value, prior);
  }
}

/**
 * The form sends an array as one or keyed by index; only index keys are slots.
 * @param {Record<string, unknown>} sent
 * @param {unknown[]} stored
 */
function fillSlots(sent, stored) {
  for (const key of Object.keys(sent)) {
    if (isIndex(key)) sent[key] = fillElement(sent[key], stored[Number(key)]);
  }
}

/**
 * One sent element filled from its stored twin.
 * @param {unknown} sent
 * @param {unknown} stored
 * @returns {unknown}
 */
function fillElement(sent, stored) {
  if (Array.isArray(stored) && isKeyed(sent)) {
    fillSlots(sent, stored);
  } else if (isRecord(sent) && isRecord(stored)) {
    for (const [key, value] of Object.entries(stored)) {
      sent[key] = key in sent ? fillElement(sent[key], value) : structuredClone(value);
    }
  }
  return sent;
}

/**
 * The update that applies `change` to the list of rows at `path` (dotted,
 * inside `system`) and writes it without losing a row: a path through a row of
 * an outer list writes that outer list whole. `system` is a plain copy of the
 * document's system source and is mutated; `change(list)` edits the list in
 * place. Returns null when a row on the path no longer exists.
 *
 * @param {Record<string, unknown>} system
 * @param {string} path
 * @param {(list: unknown[]) => void} change
 * @returns {Record<string, unknown> | null}
 */
export function rowListUpdate(system, path, change) {
  const keys = path.split(".");
  const last = keys.pop() ?? "";
  /** @type {unknown} */
  const root = system;
  const parent = keys.reduce(memberOf, root);
  if (!isKeyed(parent)) return null;
  const stored = parent[last];
  /** @type {unknown[]} */
  let list = [];
  if (Array.isArray(stored)) list = stored;
  else parent[last] = list;
  change(list);
  const cut = keys.findIndex(isIndex);
  const outer = cut === -1 ? [...keys, last] : keys.slice(0, cut);
  return { [`system.${outer.join(".")}`]: outer.reduce(memberOf, root) };
}

/**
 * What a stored value says, for telling an edit from a form sent back as it
 * stood: a figure and its text are the same, and a blank, however it is written, says nothing.
 * @param {unknown} value
 * @returns {string}
 */
export function saying(value) {
  if (Array.isArray(value)) return value.length ? `[${value.map(saying).join()}]` : "";
  if (isRecord(value)) {
    const said = Object.entries(value).map(([key, one]) => [key, saying(one)]).filter(([, text]) => text).map(([key, text]) => `${key}:${text}`);
    said.sort((a, b) => a.localeCompare(b));
    return said.length ? `{${said.join()}}` : "";
  }
  if (value === "") return "";
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? JSON.stringify(String(value)) : "";
}

/** @type {(mark: unknown) => unknown} A gate's mark, null where it is off. */
const markOf = (mark) => (mark === undefined || mark === false || mark === "" ? null : mark);

/**
 * What an effect row says (`saying`). A gate's mark that is off says nothing, so a gate that stores it off and one without it are the same.
 * @param {{gate?: {ambush?: unknown, occasion?: unknown}}} row
 * @returns {string}
 */
export const sayingOfRow = ({ gate, ...row }) => saying({ ...row, gate: { ...gate, ambush: markOf(gate?.ambush), occasion: markOf(gate?.occasion) } });

/**
 * Whether two lists hold the same picks, in whatever order.
 * @param {unknown} one
 * @param {unknown} other
 * @returns {boolean}
 */
export function samePicks(one, other) {
  if (!Array.isArray(one) || !Array.isArray(other)) return false;
  const sorted = (/** @type {unknown[]} */ picks) => picks.map(saying).sort((a, b) => a.localeCompare(b)).join();
  return sorted(one) === sorted(other);
}
