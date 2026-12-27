// @ts-check
/**
 * The rungs of an invocation-level ladder as a hand edits them: a LevelValue
 * `{kind: "conditional", on: "invocationLevel", breakpoints}` where each rung
 * is a level and the figure that holds from it up to the next rung. Foundry-free.
 *
 * The editor works on a DRAFT, a list of rungs held apart from the stored
 * value until it is saved. A rung carries what the import wrote (`outcome`,
 * `text`) through every rewrite, and a mark of its own once a hand touches it:
 * `hand` is `"edited"` or `"added"` (blank for a rung as imported), `was` the
 * figure an edit replaced and `wasAt` the level it stood at. A figure left blank
 * is `null`, never a number: the ladder resolves null for it.
 */
import { isRecord } from "./sheet-rows.mjs";

/**
 * One rung as stored; what a flag or an import wrote, so each member may be absent or off type.
 * @typedef {{atLevel?: unknown, value?: unknown, outcome?: string, text?: string, hand?: string, was?: unknown, wasAt?: unknown}} StoredRung
 */

/** @typedef {{kind: "conditional", on: string, breakpoints?: StoredRung[]}} Ladder */

/**
 * One rung of a draft: `at` is NaN for a level not yet typed, `value` null for a blank figure.
 * @typedef {{id: number, at: number, value: number | null, outcome: string, text: string, hand: string, was: number | null, wasAt: number | null}} DraftRung
 */

/** @typedef {{key: "level" | "figure" | "duplicate" | "descending", data: Record<string, number>}} RungError */

/** @typedef {{key: string, draft: DraftRung[], seed: unknown, json: string}} CarriedDraft */

/** The scale a ladder is keyed on. */
export const INVOCATION_SCALE = "invocationLevel";

/** The kind choice a switch offers for a conditional on the invocation scale; it is never stored as a kind. */
export const INVOCATION_KIND = "invocation";

/** What a hand did to a rung: changed an imported one, or made a new one. */
export const HAND = Object.freeze({ edited: "edited", added: "added" });

/**
 * True for a LevelValue that is a ladder keyed on the invocation level.
 * @param {unknown} lv the level value as stored
 * @returns {lv is Ladder}
 */
export function isInvocationLadder(lv) {
  return isRecord(lv) && lv["kind"] === "conditional" && lv["on"] === INVOCATION_SCALE;
}

/**
 * The kind a stored level value carries: a bare number and one with no kind are flat.
 * @param {unknown} lv the level value as stored
 * @returns {string}
 */
export function storedKindOf(lv) {
  const kind = isRecord(lv) ? lv["kind"] : null;
  return typeof kind === "string" && kind !== "" ? kind : "flat";
}

/**
 * The kind choice a stored level value stands on in a switch: the invocation one for its ladder, else its own kind.
 * @param {unknown} lv the level value as stored
 * @returns {string}
 */
export function kindChoiceOf(lv) {
  return isInvocationLadder(lv) ? INVOCATION_KIND : storedKindOf(lv);
}

/**
 * The fragment a kind switch writes. The invocation choice becomes the
 * conditional on the scale, keeping the rungs a value that was on the scale
 * already holds (a switch away and back loses none) and starting empty
 * otherwise; any other fragment is returned as it is.
 * @param {unknown} stored the level value as stored
 * @param {Record<string, unknown>} fragment the kind the switch chose, as the form holds it
 * @returns {Record<string, unknown>}
 */
export function withKindChoice(stored, fragment) {
  if (fragment["kind"] !== INVOCATION_KIND) return fragment;
  const keeps = isRecord(stored) && stored["on"] === INVOCATION_SCALE;
  return { ...fragment, kind: "conditional", on: INVOCATION_SCALE, breakpoints: keeps ? (stored["breakpoints"] ?? []) : [] };
}

/**
 * A typed figure as stored: blank is null, a number is itself, anything else is NaN (never a substitute number).
 * @param {unknown} raw
 * @returns {number | null}
 */
export function parseFigure(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") return raw;
  if (typeof raw !== "string") return Number.NaN;
  const text = raw.trim();
  if (text === "") return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : Number.NaN;
}

/**
 * A typed level as stored: a whole number, or NaN for a blank or anything else.
 * @param {unknown} raw
 * @returns {number}
 */
export function parseLevel(raw) {
  if (typeof raw === "number") return Number.isInteger(raw) ? raw : Number.NaN;
  if (typeof raw !== "string") return Number.NaN;
  const text = raw.trim();
  if (text === "") return Number.NaN;
  const n = Number(text);
  return Number.isInteger(n) ? n : Number.NaN;
}

let lastId = 0;

/**
 * The whole number a stored level holds, or null for anything else.
 * @param {unknown} level
 * @returns {number | null}
 */
const wholeLevel = (level) => (typeof level === "number" && Number.isInteger(level) ? level : null);

/**
 * The draft of a stored ladder: one entry per rung, in stored order, each with
 * an `id` that outlives an edit of its level. A value that is not a ladder on
 * the scale has none.
 * @param {unknown} lv the stored level value
 * @returns {DraftRung[]}
 */
export function draftOf(lv) {
  if (!isInvocationLadder(lv)) return [];
  return (lv.breakpoints ?? []).map((b) => ({
    id: ++lastId,
    at: wholeLevel(b.atLevel) ?? Number.NaN,
    value: typeof b.value === "number" ? b.value : null,
    outcome: b.outcome ?? "",
    text: b.text ?? "",
    hand: b.hand ?? "",
    was: typeof b.was === "number" ? b.was : null,
    wasAt: wholeLevel(b.wasAt),
  }));
}

/**
 * A new rung a hand adds: no figure, and a level one past the last (or 1).
 * @param {DraftRung[]} draft
 * @returns {DraftRung}
 */
export function newRung(draft) {
  const last = draft.at(-1);
  return { id: ++lastId, at: last && Number.isInteger(last.at) ? last.at + 1 : 1, value: null, outcome: "", text: "", hand: HAND.added, was: null, wasAt: null };
}

/**
 * Change one rung's level or figure, in place. A rung as imported takes the
 * `edited` mark the first time either moves, keeping the figure and level it
 * replaced (an edit marked already keeps its first baseline), and a changed
 * figure drops the import's `outcome` and `text`, which described the old one.
 * @param {DraftRung} rung a draft rung
 * @param {{at?: number, value?: number|null}} change
 * @returns {DraftRung}
 */
export function editRung(rung, change) {
  const { at, value } = change;
  const levelMoved = at !== undefined && !Object.is(at, rung.at);
  const figureMoved = value !== undefined && !Object.is(value, rung.value);
  if (!levelMoved && !figureMoved) return rung;
  if (rung.hand === "") {
    rung.hand = HAND.edited;
    rung.was = rung.value;
    rung.wasAt = Number.isInteger(rung.at) ? rung.at : null;
  }
  if (levelMoved) rung.at = at;
  if (figureMoved) {
    rung.value = value;
    rung.outcome = "";
    rung.text = "";
  }
  return rung;
}

/**
 * Why a draft cannot be saved, or null: the first rung whose level is not a
 * whole number, then the first level that does not rise past the one before.
 * @param {DraftRung[]} draft
 * @returns {RungError | null}
 */
export function validateRungs(draft) {
  for (const [i, rung] of draft.entries()) {
    if (!Number.isInteger(rung.at)) return { key: "level", data: { n: i + 1 } };
    if (Number.isNaN(rung.value)) return { key: "figure", data: { n: i + 1 } };
  }
  for (const [i, rung] of draft.entries()) {
    const before = draft[i - 1];
    if (!before) continue;
    if (rung.at === before.at) return { key: "duplicate", data: { n: i + 1, level: rung.at } };
    if (rung.at < before.at) return { key: "descending", data: { n: i + 1, level: rung.at, before: before.at } };
  }
  return null;
}

/**
 * The index of every rung the error names, so a window can mark its level box.
 * @param {DraftRung[]} draft
 * @returns {Set<number>}
 */
export function invalidRungs(draft) {
  /** @type {Set<number>} */
  const bad = new Set();
  for (const [i, rung] of draft.entries()) {
    const before = draft[i - 1];
    if (!Number.isInteger(rung.at)) bad.add(i);
    if (before && Number.isInteger(rung.at) && Number.isInteger(before.at) && rung.at <= before.at) bad.add(i);
  }
  return bad;
}

/**
 * One rung as the stored shape: the import's `outcome` and `text` kept, the mark written only where a hand made one.
 * @param {DraftRung} rung
 * @returns {StoredRung}
 */
function storedRung(rung) {
  const edited = rung.hand === HAND.edited;
  return {
    atLevel: rung.at,
    value: rung.value,
    outcome: rung.outcome,
    text: rung.text,
    hand: rung.hand,
    was: edited ? rung.was : null,
    wasAt: edited ? rung.wasAt : null,
  };
}

/**
 * The level value a draft saves as: the stored value's own members kept (its
 * rounding), the kind and scale set, the rungs rewritten. A draft that does not
 * validate throws, so nothing invalid is ever handed to a store.
 * @param {unknown} base the stored level value
 * @param {DraftRung[]} draft
 * @returns {Ladder}
 */
export function ladderOf(base, draft) {
  const error = validateRungs(draft);
  if (error) throw new Error(`rung ladder invalid: ${error.key}`);
  const kept = isRecord(base) ? base : {};
  return { ...kept, kind: "conditional", on: INVOCATION_SCALE, breakpoints: draft.map(storedRung) };
}

/**
 * Put every rung a hand changed back as it was imported: an edit takes its
 * figure and level again, an added rung goes. A rung a hand removed is not
 * kept anywhere and stays removed.
 * @param {DraftRung[]} draft
 * @returns {DraftRung[]}
 */
export function restoreImported(draft) {
  const kept = draft.filter((rung) => rung.hand !== HAND.added);
  for (const rung of kept) {
    if (rung.hand !== HAND.edited) continue;
    rung.value = rung.was;
    if (rung.wasAt !== null && Number.isInteger(rung.wasAt)) rung.at = rung.wasAt;
    rung.hand = "";
    rung.was = null;
    rung.wasAt = null;
  }
  return kept;
}

/**
 * True when a draft holds a rung a hand changed or added, so a restore has something to do.
 * @param {DraftRung[]} draft
 * @returns {boolean}
 */
export const hasHandWork = (draft) => draft.some((rung) => rung.hand !== "");

/**
 * A draft held against the stored ladder, so a window can say whether a hand
 * moved anything since it opened: the draft's rungs as the stored shape,
 * compared with the stored ones.
 * @param {DraftRung[]} draft
 * @param {unknown} lv the stored level value
 * @returns {boolean}
 */
export function sameAsStored(draft, lv) {
  const stored = isInvocationLadder(lv) ? (lv.breakpoints ?? []) : [];
  if (stored.length !== draft.length) return false;
  return draft.every((rung, i) => {
    const b = stored[i];
    return b !== undefined && Object.is(rung.at, b.atLevel) && Object.is(rung.value, typeof b.value === "number" ? b.value : null) && rung.hand === (b.hand ?? "");
  });
}

/**
 * The drafts of every ladder one window holds, apart from the stored values and
 * keyed by figure (a row's field, a spell's path). A draft is seeded from the
 * stored ladder the first time it is read and kept through every redraw of the
 * window until it is saved or discarded; a draft nothing has changed follows the
 * stored ladder, one a hand changed does not. Every change goes through a method
 * that refuses a viewer who may not edit, so no write path past this class
 * exists for a seat that cannot edit the document. Foundry-free: the window hands in how a ladder is read
 * and who may edit.
 */
export class RungDrafts {
  /** @type {Map<string, {draft: DraftRung[], seed: unknown, json: string}>} */
  #entries = new Map();

  /**
   * @param {object} hooks
   * @param {(key: string) => unknown} hooks.read the stored level value of one figure
   * @param {() => boolean} hooks.editable whether the viewer may change a ladder
   */
  constructor({ read, editable }) {
    this.read = read;
    this.editable = editable;
  }

  /**
   * The draft of one figure's ladder, seeded or refreshed from the stored one.
   * @param {string} key
   * @returns {DraftRung[]}
   */
  draft(key) {
    const stored = this.read(key);
    const json = JSON.stringify(stored ?? null);
    let entry = this.#entries.get(key);
    if (!entry || (entry.json !== json && sameAsStored(entry.draft, entry.seed))) {
      entry = { draft: draftOf(stored), seed: structuredClone(stored ?? null), json };
      this.#entries.set(key, entry);
    }
    return entry.draft;
  }

  /**
   * True while a hand has changed the figure's draft from what is stored now.
   * @param {string} key
   * @returns {boolean}
   */
  dirty(key) {
    return this.#entries.has(key) && !sameAsStored(this.draft(key), this.read(key));
  }

  /**
   * Change one rung of a draft; false for a viewer who may not edit, or a rung that is not there.
   * @param {string} key
   * @param {number} index
   * @param {{at?: number, value?: number | null}} change
   * @returns {boolean}
   */
  change(key, index, change) {
    const rung = this.editable() ? this.draft(key)[index] : null;
    if (!rung) return false;
    editRung(rung, change);
    return true;
  }

  /**
   * Add a rung to a draft.
   * @param {string} key
   * @returns {boolean}
   */
  add(key) {
    if (!this.editable()) return false;
    const draft = this.draft(key);
    draft.push(newRung(draft));
    return true;
  }

  /**
   * Remove the rung at `index` from a draft.
   * @param {string} key
   * @param {number} index
   * @returns {boolean}
   */
  remove(key, index) {
    if (!this.editable() || !this.draft(key)[index]) return false;
    this.draft(key).splice(index, 1);
    return true;
  }

  /**
   * Put every imported figure back in a draft and drop its added rungs; a removed rung stays removed.
   * @param {string} key
   * @returns {boolean}
   */
  restore(key) {
    if (!this.editable()) return false;
    const draft = this.draft(key);
    draft.splice(0, draft.length, ...restoreImported(draft));
    return true;
  }

  /**
   * Drop the drafts of these figures, so the next read starts again from what is stored; with none named, all of them.
   * @param {string[]} [keys]
   */
  discard(keys = [...this.#entries.keys()]) {
    for (const key of keys) this.#entries.delete(key);
  }

  /**
   * The first reason none of these figures' drafts can be saved, `{key, data, field}`, or null.
   * @param {string[]} keys
   * @returns {(RungError & {field: string}) | null}
   */
  verdict(keys) {
    for (const field of keys) {
      const error = validateRungs(this.draft(field));
      if (error) return { ...error, field };
    }
    return null;
  }

  /**
   * The drafts a hand changed, copied so another holder can take them up: a
   * window that closes and opens again on the same figures hands them across.
   * A draft nothing changed is left out, since the next holder seeds the same.
   * @returns {CarriedDraft[]}
   */
  carry() {
    return [...this.#entries.keys()].filter((key) => this.dirty(key)).flatMap((key) => {
      const entry = this.#entries.get(key);
      return entry ? [structuredClone({ key, ...entry })] : [];
    });
  }

  /**
   * Take up drafts another holder carried. A draft is taken only where this
   * holder stores the ladder it was drafted from, so one carried to a different
   * figure is dropped; nothing is taken for a viewer who may not edit. Nothing
   * is stored: the drafts are as unsaved here as they were there.
   * @param {CarriedDraft[]} [carried] what `carry` answered
   * @returns {number} how many drafts were taken
   */
  adopt(carried) {
    if (!this.editable()) return 0;
    let taken = 0;
    for (const { key, draft, seed, json } of carried ?? []) {
      if (JSON.stringify(this.read(key) ?? null) !== json) continue;
      this.#entries.set(key, structuredClone({ draft, seed, json }));
      taken++;
    }
    return taken;
  }

  /**
   * The level values these figures save as, `{key: levelValue}`, for each whose
   * draft a hand changed. Refused with a throw for a viewer who may not edit and
   * for a draft that does not validate, so nothing invalid reaches a store.
   * @param {string[]} keys
   * @returns {Record<string, Ladder>}
   */
  toSave(keys) {
    if (!this.editable()) throw new Error("rung ladder: the viewer may not edit");
    /** @type {Record<string, Ladder>} */
    const out = {};
    for (const key of keys) {
      const draft = this.draft(key);
      const error = validateRungs(draft);
      if (error) throw new Error(`rung ladder invalid: ${error.key}`);
      if (this.dirty(key)) out[key] = ladderOf(this.read(key), draft);
    }
    return out;
  }
}

/**
 * A step of a level table, and a figure as a row stores it.
 * @typedef {{atLevel?: number | null, value?: number | null}} Rung
 * @typedef {{kind?: string, breakpoints?: Rung[]}} LevelValue
 */

/**
 * A level table with a rung added a step past its last, or the one at `index` taken out.
 * @param {LevelValue} value
 * @param {string | undefined} index
 * @returns {LevelValue}
 */
export function stepRungs(value, index) {
  const rungs = [...(value.breakpoints ?? [])];
  const last = rungs.at(-1);
  if (index === undefined) rungs.push({ atLevel: (last?.atLevel ?? 0) + 1, value: last?.value ?? null });
  else rungs.splice(Number(index), 1);
  return { ...value, breakpoints: rungs };
}
