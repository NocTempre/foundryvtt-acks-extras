/* global game, Hooks, foundry, fromUuidSync, Folder, Roll, ChatMessage, document */
/**
 * Tiny cross-feature helpers: one implementation of what a feature would
 * otherwise copy (loc, num, gmIds, uuid resolution, element building, …).
 * Nothing in this file touches Foundry before it is called, so it is safe to
 * import from anywhere.
 */

import { MODULE_ID } from "./constants.mjs";
import { automationSettled, isLeadClient } from "./automation-client.mjs";

/**
 * The forced deletion of the key it is assigned to: `{key: unset()}` in an
 * update removes `key`, where `null` would store one. Foundry's own operator,
 * spelled once here so no feature reaches for the legacy `-=key` form.
 */
export const unset = () => new foundry.data.operators.ForcedDeletion();

/**
 * A value that replaces the key it is assigned to whole: `{key: replaced(v)}`
 * in an update stores exactly `v` there, where a plain object would be merged
 * into what the key holds and leave its other fields standing. Foundry's own
 * operator (`ForcedReplacement.create`), spelled once here.
 * @param {*} value the whole new value
 */
export const replaced = (value) => foundry.data.operators.ForcedReplacement.create(value);

/** Whether an update's value is a forced deletion — what `unset()` and core's `unsetFlag` write. */
export const isUnset = (value) => value instanceof foundry.data.operators.ForcedDeletion;

/**
 * Merge `ownership` into a document that is about to be created, from inside
 * its preCreate. Never write a pending document's ownership through
 * `updateSource` alone: where the creation data names no ownership, core 14
 * gives the pending document the ownership field's own initial object, and
 * `updateSource` merges into that object in place, so the write becomes the
 * level every later document of the class starts with on this client. The
 * source is given an object of its own first.
 * @param {Document} doc  the pending document
 * @param {Record<string, number>} ownership  the levels to merge in, by user id or `default`
 */
export function setPendingOwnership(doc, ownership) {
  doc._source.ownership = { ...doc._source.ownership };
  doc.updateSource({ ownership });
}

/**
 * The system's default sheet class for one core Item type — the base a
 * feature's extended sheet subclasses. Resolved at READY, never at init:
 * Foundry queues every `registerSheet` call made before `game.ready`, so the
 * registry is empty until then. Null when nothing is registered; when several
 * entries compete and none is flagged default, the first by registry order is
 * taken and a warning names it.
 */
export function coreItemSheetFor(type) {
  const registered = CONFIG.Item?.sheetClasses?.[type] ?? {};
  const entries = Object.values(registered);
  const defaulted = entries.find((e) => e.default) ?? null;
  const chosen = defaulted ?? entries[0] ?? null;
  if (!defaulted && entries.length > 1) {
    console.warn(`acks-extras | no ${type} sheet is flagged default; extending ${chosen.cls?.name} by registry order.`);
  }
  return chosen?.cls ?? null;
}

/**
 * A top-level Actor folder of this name, made on demand. An existing one is
 * adopted rather than duplicated. See docs/lib/DECISIONS.md, "Generated actors
 * file into their own folder, never the template's".
 */
export async function actorFolder(name) {
  return (
    game.folders?.find((f) => f.type === "Actor" && f.name === name && !f.folder) ??
    (await Folder.create({ name, type: "Actor", sorting: "a" }))
  );
}

/** Prefix-bound i18n formatter: `makeLoc("ACKS-FORMATION")` → `loc(key, data)`. */
export const makeLoc = (prefix) => (key, data) => game.i18n.format(`${prefix}.${key}`, data);

/** A count's lang key in its plural form: `key.one` for one, `key.other` for the rest, by the rule of `lang` (the active language, else English). */
export function countKey(key, n, lang = globalThis.game?.i18n?.lang ?? "en") {
  let form = "other";
  try {
    if (new Intl.PluralRules(lang).select(n) === "one") form = "one";
  } catch {
    // A runtime with no plural rules keeps "other".
  }
  return `${key}.${form}`;
}

/**
 * Localize a FULL key, falling back to a supplied string when the key is not
 * in the active translation. Distinct from `makeLoc`, which binds a prefix and
 * formats: this is for vocabularies that ship a readable English fallback
 * beside each key, so a missing translation degrades to a word rather than to
 * the key itself on screen. Before `game` exists the fallback stands.
 */
export const locOr = (key, fallback) => {
  const i18n = globalThis.game?.i18n;
  return i18n?.has?.(key) ? i18n.localize(key) : fallback;
};

/**
 * The value as HTML text: `&`, `<`, `>`, `"` and `'` become entities, and an
 * absent value (null or undefined) is the empty string. Safe inside element
 * content and a quoted attribute; never inside a `<script>`, an unquoted
 * attribute or an `href`. Core's `foundry.utils.escapeHTML` does the work where
 * it exists, and the same five characters are escaped where it does not.
 */
export function escape(value) {
  const text = String(value ?? "");
  const core = globalThis.foundry?.utils?.escapeHTML;
  if (typeof core === "function") return core(text);
  return text.replace(/[&<>"']/g, (c) => ESCAPED[c]);
}

/** The entity each character `escape` handles becomes when core supplies none. */
const ESCAPED = Object.freeze({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#x27;" });

const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/**
 * A Foundry document id (16 letters and digits) that is a pure function of
 * `seed`: every client and every session handed one seed makes the same id.
 * Two writers that derive an id from the state they both read, and create
 * with it (`keepId`), collide on the server, which refuses the second create.
 * Documents are stored under these ids, so the output for a seed never changes.
 *
 * @param {string} seed
 * @returns {string}
 */
export function seededId(seed) {
  let out = "";
  for (let place = 0; place < 16; place++) {
    let h = 0x811c9dc5 ^ place;
    for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193);
    h ^= h >>> 16;
    h = Math.imul(h, 0x45d9f3b);
    h ^= h >>> 16;
    out += ID_ALPHABET[(h >>> 0) % ID_ALPHABET.length];
  }
  return out;
}

/** The value as a number, or `fallback` when it is not finite. */
export const toNum = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

/**
 * The figure rounded half-up to one decimal place, with no float noise.
 * Multiplies by ten before rounding, so 0.35 gives 0.4; Foundry's
 * `Number#toNearest(0.1)` divides by the interval and gives 0.3
 * (`docs/lib/DECISIONS.md`, "The dedup sweep's last lib pairs"). Anything
 * `*` cannot read as a number (undefined, a word, NaN) gives NaN, and null or
 * "" gives 0: coerce at the call (`tenths(Number(x) || 0)`) where the figure
 * can be absent.
 */
export const tenths = (n) => Math.round(n * 10) / 10;

/** A stored figure as a positive number, or null for anything else (absent, blank, non-finite, zero, negative). */
export function positiveFigure(value) {
  const n = Number(value);
  return value != null && value !== "" && Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * The value as a number, or **null when it was never stated**.
 *
 * Use this for anything that may be absent — a registry cell, an optional
 * field, a caller's `= null` default — never `Number.isFinite(Number(x))`:
 * `Number(null)` and `Number("")` are both 0 and 0 is finite, so that test
 * reports an unstated value as a confident zero. Zero and "unstated" are
 * different answers.
 */
export const numOrNull = (v) => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Ids of every GM user — whisper/socket-notify targets. */
export const gmIds = () => game.users.filter((u) => u.isGM).map((u) => u.id);

/** Ids of every GM user and every other user who owns `doc`: the readers of a receipt about it. */
export const judgesAndOwners = (doc) => [
  ...gmIds(),
  ...game.users.filter((u) => !u.isGM && doc?.testUserPermission?.(u, "OWNER")).map((u) => u.id),
];

/**
 * The explicit OWNER entries of an ownership map, as a map of user id to OWNER:
 * every key but `default` whose level is OWNER or higher, less the ids `skip`
 * names. The one reading of "the users who own this document" where a document
 * is made or re-granted from another's owners (a hireling, a vault, a
 * companion, a summons); a `default` level is a policy of the source and is the
 * caller's to set. Readers of a receipt use `judgesAndOwners`, which asks
 * Foundry's own test and so counts a `default` OWNER too.
 * @param {Record<string, number>} [ownership]  a document's `ownership` map
 * @param {(userId: string) => boolean} [skip]  ids to leave out (a GM seat)
 * @returns {Record<string, number>}
 */
export function ownerGrant(ownership, skip = () => false) {
  const OWNER = globalThis.CONST?.DOCUMENT_OWNERSHIP_LEVELS?.OWNER ?? 3;
  const out = {};
  for (const [id, level] of Object.entries(ownership ?? {})) if (id !== "default" && level >= OWNER && !skip(id)) out[id] = OWNER;
  return out;
}

/**
 * True on every window of the active GM's seat: the gate for an act this
 * window's own user asked for (a macro, an API call), which one window made by
 * construction. What a hook, a socket or a timer starts is `isPrimaryGM`'s.
 */
export const isActiveGMSeat = () => game.users.activeGM?.isSelf ?? false;

/**
 * True on the one window that runs the world's GM-side automation: a window of
 * the active GM's seat, and the one that seat elected (`isLeadClient`), so a
 * Judge with the world open twice runs it once. Read it once, at the trigger,
 * and pass the answer down a chain: it can change between two reads.
 */
export const isPrimaryGM = () => isActiveGMSeat() && isLeadClient();

/**
 * `isPrimaryGM()` once this window knows who leads its seat: what work a local
 * trigger starts (`ready`, `canvasReady`) awaits, since a window still joining
 * answers false.
 * @returns {Promise<boolean>}
 */
export const primaryGMSettled = () => automationSettled().then(() => isPrimaryGM());

/** The lib subsystem's storage surface (attached at import time). */
export const libStorage = () => globalThis.acksExtras.lib.storage;

/**
 * The document a uuid names, or null. Never throws: `fromUuidSync` raises on a
 * uuid into an unloaded compendium, and a render path cannot afford it.
 */
export function docOf(uuid) {
  try {
    return uuid ? (fromUuidSync(uuid) ?? null) : null;
  } catch {
    return null;
  }
}

/**
 * The document a uuid names, awaited, as its actor where it is a token's; null
 * for no uuid or one that cannot be read. Never throws.
 */
export async function actorAt(uuid) {
  const doc = uuid ? await fromUuid(uuid).catch(() => null) : null;
  return doc?.actor ?? doc ?? null;
}

/** `actorAt` without awaiting, for render paths and sync handlers: a uuid's document (`docOf`), as its actor where it is a token's. */
export function actorOfUuid(uuid) {
  const doc = docOf(uuid);
  return doc?.actor ?? doc ?? null;
}

/**
 * A `{uuid, name, missing}` reference for a stored uuid, or null for none. A
 * pointer at a document that is gone keeps its uuid as the name and reads as
 * missing, so a picker can show the dead row instead of dropping it.
 */
export function refOf(uuid) {
  if (!uuid) return null;
  const doc = docOf(uuid);
  return { uuid, name: doc?.name ?? uuid, missing: !doc };
}

/**
 * The token that replaced `tokenDoc` in the deletion that removed it, or null.
 * Core moves a token to another scene (a `teleportToken` region, a cut and
 * paste between scenes) by creating it there and then deleting the original
 * with `replacements: {[oldId]: newUuid}`. Read it inside the `deleteToken`
 * hook, while the successor is in its collection.
 */
export function replacementToken(tokenDoc, options) {
  const uuid = options?.replacements?.[tokenDoc?.id];
  return uuid ? (fromUuidSync(uuid) ?? null) : null;
}

/**
 * The token documents standing for an actor, across every scene of the world,
 * through core's `getDependentTokens`: a synthetic actor answers its own token
 * alone, a world actor every token that names it (unlinked copies included,
 * `linked` limits it to the linked ones). An unsaved token is never counted, and
 * reading the list builds no synthetic actor.
 * @param {Actor|null} actor
 * @param {{linked?: boolean}} [options]
 * @returns {TokenDocument[]}
 */
export const actorTokens = (actor, { linked = false } = {}) => actor?.getDependentTokens?.({ linked, concreteOnly: true }) ?? [];

/** The actor's token document on the scene this window views: a synthetic actor's own, else the first on the canvas, or null. */
export const viewedTokenOf = (actor) => (actor?.isToken ? actor.token : (actor?.getActiveTokens?.(false, true)?.[0] ?? null));

/**
 * Core's Font Size (the root `<html>` size) as a RATIO against the 16px root
 * the tokens' default base is written for — the JS twin of the
 * `--acks-extras-k` custom property. A window transcribed from a px design
 * canvas scales its opening size by this along with its drawing; core still
 * caps a frame at the viewport.
 *
 * Answers 1 where no root size can be read, so a construction-time default is
 * safe.
 */
export const typeScale = () => {
  const root = globalThis.document?.documentElement;
  const px = root ? Number.parseFloat(globalThis.getComputedStyle?.(root)?.fontSize) : NaN;
  return Number.isFinite(px) && px > 0 ? px / 16 : 1;
};

/** A design-canvas px figure at the seat's current type scale. */
export const atTypeScale = (px) => Math.round(px * typeScale());

/**
 * Is this application a sheet this module draws itself? An injector dresses
 * the SYSTEM's sheet; a sheet of this module's own asks each feature for what
 * it wants and places the result, so the injectors stand down on it. The
 * declared classes carry the answer: every window this module draws declares
 * `acks-extras` on its root.
 */
export const ownsSheet = (app) => !!app?.options?.classes?.includes?.("acks-extras");

/**
 * The element a render hook, a dialog callback or a context-menu entry was
 * handed: the element itself, or the first element of a jQuery or array
 * wrapper, or null. An element is told by its `nodeType`, never by
 * `instanceof`: a window first rendered inside a detached browser window has
 * a root that window's document built, and no constructor of this window
 * calls it an instance. The element test comes before the index, since a
 * `<form>` indexes its own controls.
 *
 * @param {Element|ArrayLike<Element>|null|undefined} target
 * @returns {Element|null}
 */
export function elementOf(target) {
  if (target?.nodeType === 1) return target;
  const first = target?.[0];
  return first?.nodeType === 1 ? first : null;
}

/**
 * The world actor a sidebar directory entry stands for, or null: the
 * `getActorContextOptions` entry's element carries the id as `data-entry-id`,
 * or as `data-document-id`.
 */
export function findActor(target) {
  const el = elementOf(target);
  const id = el?.dataset?.entryId ?? el?.dataset?.documentId;
  return id ? game.actors.get(id) : null;
}

/**
 * A plain roll to chat as `actor`: the formula evaluated against `data`, posted
 * with `flavor`, no threshold stated. Resolves to the evaluated Roll.
 */
export async function plainRoll(actor, formula, data, flavor) {
  const roll = await new Roll(formula, data).evaluate();
  await roll.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor });
  return roll;
}

/** A new element: `tag`, an optional class string, and optional text (set as text, never as HTML). */
export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * A factor as a fraction label: 0.6667 → "2/3". Whole numbers stay whole ("2",
 * not "200%"); a factor with no known fraction prints as a percentage.
 */
export function fractionLabel(f) {
  if (Math.abs(f - Math.round(f)) < 0.001) return String(Math.round(f));
  const known = [
    [1 / 3, "1/3"], [1 / 2, "1/2"], [2 / 3, "2/3"], [3 / 2, "3/2"],
    [2 / 9, "2/9"], [1 / 4, "1/4"], [3 / 4, "3/4"],
  ];
  const hit = known.find(([v]) => Math.abs(v - f) < 0.001);
  return hit ? hit[1] : `${Math.round(f * 100)}%`;
}

/**
 * Fire one of Foundry's own cancellable hooks where its own handler is not
 * reached, and answer whether a listener stopped it.
 * @returns {boolean} false where a listener refused
 */
export function askCoreHook(hook, ...args) {
  // hook-ok: fires the core name its caller passes
  return Hooks.call(hook, ...args) !== false;
}

/**
 * Set a `performance.mark`, which a timing script reads back from the page's
 * `performance` timeline. A seat with no timeline loses only the
 * measurement; nothing throws.
 */
export function perfMark(name) {
  try {
    globalThis.performance?.mark?.(name);
  } catch {
    /* no timeline to mark */
  }
}
