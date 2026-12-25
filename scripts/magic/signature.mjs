// @ts-check
/**
 * Spell signatures (RR ch. 5, "Spell Signatures", p. 183): what a caster's magic
 * looks like in the player's own words, who can tell whose it is, and which
 * arcane casts a scene still holds for Sensing Power. Foundry-free.
 *
 * A caster keeps `{look, order}`: the look of every spell, and the order or
 * tradition a recognition names. A spell keeps a `look` of its own, which stands
 * in place of the caster's.
 */
import { FLAG_SIGNATURE, FLAG_TRACES, LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { makeLoc, numOrNull } from "../lib/util.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";
import { SECONDS_PER_HOUR } from "../lib/time-unit.mjs";

const SIGNATURE_PREFIX = `${LANG_PREFIX}.signature`;

/** The signatures' strings. */
export const signatureLoc = makeLoc(SIGNATURE_PREFIX);

/** @typedef {{flags?: unknown}} Flagged a document, read only for its flags */

/** @typedef {{look: string, order: string, kind: string}} Signature a cast's look, the order it is recognised as, and its magic kind ("" where the cast is of none) */

/** @typedef {{id: string, look: string, order: string, kind: string, caster: string, spell: string, at: number, hidden?: boolean}} Trace one cast a scene holds; `at` is its world time, `hidden` the Judge's */

/** @typedef {{token: string, name: RegExp, cite: string, saved: string}} Recogniser the proficiency that tells one magic kind's signatures, and the id its saved change is kept under */

/**
 * Who recognises a signature, by the cast's magic kind.
 * @type {Readonly<{arcane: Recogniser, divine: Recogniser}>}
 */
const RECOGNISERS = Object.freeze({
  arcane: { token: "kw:collegiatewizardry", name: /^collegiate wizardry/iu, cite: "RR p. 108", saved: "recognise-arcane" },
  divine: { token: "kw:theology", name: /^theology/iu, cite: "RR p. 119", saved: "recognise-divine" },
});

/** The proficiency that senses the signatures a scene holds, and its page. */
export const SENSING = Object.freeze({ token: "kw:sensingpower", name: /^sensing power/iu, cite: "RR p. 118" });

/** The casts a scene keeps, the oldest dropped first. */
const TRACES_KEPT = 100;

/** The longest look or order name taken from another seat. */
const TEXT_LIMIT = 1000;

const SECONDS_PER_MINUTE = 60;

/**
 * Text as stored, trimmed; "" for anything else.
 * @param {unknown} value
 * @returns {string}
 */
const textOf = (value) => (typeof value === "string" ? value.trim().slice(0, TEXT_LIMIT) : "");

/**
 * One of the module's flags on a document.
 * @param {unknown} doc
 * @param {string} key
 * @returns {unknown}
 */
function flagOf(doc, key) {
  const flags = isRecord(doc) ? doc["flags"] : null;
  const own = isRecord(flags) ? flags[MODULE_ID] : null;
  return isRecord(own) ? own[key] : null;
}

/**
 * The signature a caster or a spell item keeps, each part "" where none is written.
 * @param {unknown} doc
 * @returns {{look: string, order: string}}
 */
export function signatureKept(doc) {
  const kept = flagOf(doc, FLAG_SIGNATURE);
  return isRecord(kept) ? { look: textOf(kept["look"]), order: textOf(kept["order"]) } : { look: "", order: "" };
}

/**
 * The signature one cast shows: the spell's own look, else its caster's.
 * @param {unknown} caster
 * @param {unknown} spell
 * @param {string | null} kind  the cast's magic kind (`castMagicKind`)
 * @returns {Signature}
 */
export function signatureOf(caster, spell, kind) {
  const own = signatureKept(caster);
  return { look: signatureKept(spell).look || own.look, order: own.order, kind: kind ?? "" };
}

/**
 * The proficiencies that may recognise a signature: its kind's, or either where the cast is of none.
 * @param {string} kind
 * @returns {Recogniser[]}
 */
export function recognisersOf(kind) {
  if (kind === "arcane") return [RECOGNISERS.arcane];
  return kind === "divine" ? [RECOGNISERS.divine] : [RECOGNISERS.arcane, RECOGNISERS.divine];
}

/**
 * Whether two order names are one, whatever their case; a blank one is no order.
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
export const sameOrder = (a, b) => a !== "" && a.toLowerCase() === b.toLowerCase();

/**
 * The Recognise button of a card; `row` names which of the card's signatures it is for.
 * @param {string} action
 * @param {number} [row]
 * @returns {import("../lib/roll-card.mjs").RollCardAction}
 */
export const recogniseButton = (action, row = 0) => ({ action, label: signatureLoc("recognise"), icon: "fa-solid fa-magnifying-glass", tooltip: signatureLoc("recogniseTip"), data: { row } });

/**
 * One cast as a scene keeps it, read from what a seat sent or a scene holds; null where it has no id or time.
 * @param {unknown} raw
 * @returns {Trace | null}
 */
export function traceOf(raw) {
  if (!isRecord(raw)) return null;
  const id = textOf(raw["id"]);
  const at = numOrNull(raw["at"]);
  if (!id || at === null) return null;
  const said = { look: textOf(raw["look"]), order: textOf(raw["order"]), kind: textOf(raw["kind"]), caster: textOf(raw["caster"]), spell: textOf(raw["spell"]) };
  return { id, ...said, at, ...(raw["hidden"] === true ? { hidden: true } : {}) };
}

/**
 * The casts a scene holds, oldest first.
 * @param {unknown} scene
 * @returns {Trace[]}
 */
export function tracesOf(scene) {
  const kept = flagOf(scene, FLAG_TRACES);
  if (!Array.isArray(kept)) return [];
  return kept.map((raw) => traceOf(raw)).filter((trace) => trace !== null);
}

/**
 * A scene's casts with more put on, the newest ones kept.
 * @param {Trace[]} traces
 * @param {Trace[]} more
 * @returns {Trace[]}
 */
export const withTraces = (traces, more) => [...traces, ...more].toSorted((a, b) => a.at - b.at).slice(-TRACES_KEPT);

/**
 * The casts sensed now, newest first: those the Judge has not hidden, as far back
 * as `hours`. A cast later than now is one the clock was turned back over, and is left out.
 * @param {Trace[]} traces
 * @param {{now: number, hours: number}} when
 * @returns {Trace[]}
 */
export const sensedOf = (traces, { now, hours }) => traces.filter((t) => t.hidden !== true && t.at <= now && now - t.at <= hours * SECONDS_PER_HOUR).toReversed();

/**
 * How long ago a cast was, in words.
 * @param {number} seconds
 * @returns {string}
 */
export function agoText(seconds) {
  const minutes = Math.floor(seconds / SECONDS_PER_MINUTE);
  const perHour = SECONDS_PER_HOUR / SECONDS_PER_MINUTE;
  if (minutes < 1) return signatureLoc("agoNow");
  if (minutes < perHour) return signatureLoc("agoMinutes", { minutes });
  return signatureLoc("agoHours", { hours: Math.floor(minutes / perHour), minutes: minutes % perHour });
}
