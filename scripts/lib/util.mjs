// @ts-check
/* global game, CONST, Hooks, foundry, fromUuidSync, Folder, Roll, ChatMessage, document */
/**
 * Tiny cross-feature helpers: one implementation of what a feature would
 * otherwise copy (loc, num, gmIds, uuid resolution, element building, …).
 * Nothing in this file touches Foundry before it is called, so it is safe to
 * import from anywhere.
 */

import { automationSettled, isLeadClient } from "./automation-client.mjs";

/**
 * The game as far as it is built: a part is absent before it is set up.
 *
 * @returns {Partial<typeof game> | undefined}
 */
const gameParts = () => (typeof game === "undefined" ? undefined : game);

/**
 * The forced deletion of the key it is assigned to: `{key: unset()}` in an
 * update removes `key`, where `null` would store one. Foundry's own operator,
 * spelled once here so no feature reaches for the legacy `-=key` form.
 */
export const unset = () => new foundry.data.operators.ForcedDeletion();

/**
 * Keep a control left blank from storing a blank: in a form's expanded `data`, a "" at `path` goes, and clears what is
 * stored there.
 * @param {object} data changed in place
 * @param {string} path
 * @param {unknown} stored the document's own value at `path`
 */
export function dropBlank(data, path, stored) {
  if (foundry.utils.getProperty(data, path) !== "") return;
  if (stored) foundry.utils.setProperty(data, path, unset());
  else foundry.utils.deleteProperty(data, /** @type {never} */ (path));
}

/**
 * Keep the boxes of one group left unticked from being stored: Foundry sends a blank for each beside the ticked ones' values.
 * @param {object} data a form's expanded data, changed in place
 * @param {string} path the name the boxes share
 */
export function onlyTicked(data, path) {
  /** @type {unknown} */
  const sent = foundry.utils.getProperty(data, path);
  if (sent !== undefined) foundry.utils.setProperty(data, path, [sent].flat().filter((value) => typeof value === "string" && value !== ""));
}

/**
 * A value that replaces the key it is assigned to whole: `{key: replaced(v)}`
 * in an update stores exactly `v` there, where a plain object would be merged
 * into what the key holds and leave its other fields standing. Foundry's own
 * operator (`ForcedReplacement.create`), spelled once here.
 * @param {unknown} value the whole new value
 */
export const replaced = (value) => foundry.data.operators.ForcedReplacement.create(value);

/**
 * Whether an update's value is a forced deletion — what `unset()` and core's `unsetFlag` write.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export const isUnset = (value) => value instanceof foundry.data.operators.ForcedDeletion;

/**
 * Merge `ownership` into a document that is about to be created, from inside
 * its preCreate. Never write a pending document's ownership through
 * `updateSource` alone: where the creation data names no ownership, core 14
 * gives the pending document the ownership field's own initial object, and
 * `updateSource` merges into that object in place, so the write becomes the
 * level every later document of the class starts with on this client. The
 * source is given an object of its own first.
 * @param {{_source: {ownership?: object}, updateSource: (data: object) => unknown}} doc  the pending document
 * @param {Record<string, number>} ownership  the levels to merge in, by user id or `default`
 */
export function setPendingOwnership(doc, ownership) {
  doc._source.ownership = { ...doc._source.ownership };
  doc.updateSource({ ownership });
}

/** @typedef {{cls: foundry.applications.apps.DocumentSheetConfig.SheetRegistrationDescriptor<Item.ImplementationClass>["sheetClass"], default?: boolean}} SheetEntry  A registered sheet: core stores its class as `cls`, which fvtt-types calls `sheetClass`. */

/**
 * The system's default sheet class for one core Item type — the base a
 * feature's extended sheet subclasses. Resolved at READY, never at init:
 * Foundry queues every `registerSheet` call made before `game.ready`, so the
 * registry is empty until then. Null when nothing is registered; when several
 * entries compete and none is flagged default, the first by registry order is
 * taken and a warning names it.
 *
 * @param {string} type  a core Item type
 */
export function coreItemSheetFor(type) {
  const registered = itemConfig().Item?.sheetClasses?.[type] ?? {};
  const entries = Object.values(registered);
  const defaulted = entries.find((e) => e.default) ?? null;
  const chosen = defaulted ?? entries[0] ?? null;
  if (!defaulted && entries.length > 1) {
    console.warn(`acks-extras | no ${type} sheet is flagged default; extending ${chosen?.cls.name} by registry order.`);
  }
  return chosen?.cls ?? null;
}

/**
 * Core's config as it reads before the system registers its sheets.
 *
 * @returns {{Item?: {sheetClasses?: Record<string, Record<string, SheetEntry>>}}}
 */
const itemConfig = () => /** @type {{Item?: {sheetClasses?: Record<string, Record<string, SheetEntry>>}}} */ (/** @type {unknown} */ (CONFIG));

/**
 * A top-level Actor folder of this name, made on demand. An existing one is
 * adopted rather than duplicated. See docs/lib/DECISIONS.md, "Generated actors
 * file into their own folder, never the template's".
 *
 * @param {string} name
 */
export async function actorFolder(name) {
  return (
    gameParts()?.folders?.find((f) => f.type === "Actor" && f.name === name && !f.folder)
    ?? (await Folder.create({ name, type: "Actor", sorting: "a" }))
  );
}

/**
 * Prefix-bound i18n formatter: `makeLoc("ACKS-FORMATION")` → `loc(key, data)`.
 *
 * @param {string} prefix
 * @returns {(key: string, data?: Record<string, unknown>) => string}
 */
export const makeLoc = (prefix) => (key, data) => formatter().format(`${prefix}.${key}`, data);

/**
 * `game.i18n` as core's `format` takes it: its values may be of any kind, where fvtt-types asks for strings.
 *
 * @returns {{format: (id: string, data?: Record<string, unknown>) => string}}
 */
const formatter = () => /** @type {{format: (id: string, data?: Record<string, unknown>) => string}} */ (/** @type {unknown} */ (game.i18n));

/**
 * A count's lang key in its plural form: `key.one` for one, `key.other` for the rest, by the rule of `lang` (the active language, else English).
 *
 * @param {string} key
 * @param {number} n
 * @param {string} [lang]
 * @returns {string}
 */
export function countKey(key, n, lang = gameParts()?.i18n?.lang ?? "en") {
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
 *
 * @param {string} key
 * @param {string} fallback
 * @returns {string}
 */
export const locOr = (key, fallback) => {
  const i18n = bareI18n();
  return i18n?.has?.(key) ? i18n.localize(key) : fallback;
};

/**
 * `game.i18n` as a bare runtime has it: absent before `game` exists, and a stand-in may lack `has`.
 *
 * @returns {{has?: (key: string) => boolean, localize: (key: string) => string} | undefined}
 */
const bareI18n = () => gameParts()?.i18n;

/**
 * The value as HTML text: `&`, `<`, `>`, `"` and `'` become entities, and an
 * absent value (null or undefined) is the empty string. Safe inside element
 * content and a quoted attribute; never inside a `<script>`, an unquoted
 * attribute or an `href`. Core's `foundry.utils.escapeHTML` does the work where
 * it exists, and the same five characters are escaped where it does not.
 *
 * @param {{toString(): string} | null | undefined} value
 * @returns {string}
 */
export function escape(value) {
  const text = String(value ?? "");
  const core = bareFoundry()?.utils?.escapeHTML;
  if (typeof core === "function") return core(text);
  return text.replaceAll(/[&<>"']/gu, (c) => ESCAPED[c] ?? c);
}

/**
 * The `foundry` namespace as a bare runtime has it: absent, or without `utils`.
 *
 * @returns {{utils?: {escapeHTML?: (text: string) => string}} | undefined}
 */
const bareFoundry = () => globalThis.foundry;

/**
 * The entity each character `escape` handles becomes when core supplies none.
 *
 * @type {Readonly<Record<string, string>>}
 */
const ESCAPED = Object.freeze({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#x27;" });

const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/** The length of a Foundry document id. */
const ID_LENGTH = 16;

/** The 32-bit FNV offset basis and prime, and the avalanche multiplier, that `seededId` mixes with. */
const FNV_OFFSET = 0x81_1C_9D_C5;
const FNV_PRIME = 0x01_00_01_93;
const MIX_MULTIPLIER = 0x4_5D_9F_3B;

/** The shift that folds a 32-bit hash's high half onto its low half. */
const HALF_WORD = 16;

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
  for (let place = 0; place < ID_LENGTH; place++) {
    let h = FNV_OFFSET ^ place;
    for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), FNV_PRIME);
    h ^= h >>> HALF_WORD;
    h = Math.imul(h, MIX_MULTIPLIER);
    h ^= h >>> HALF_WORD;
    out += ID_ALPHABET.charAt((h >>> 0) % ID_ALPHABET.length);
  }
  return out;
}

/**
 * The value as a number, or `fallback` when it is not finite.
 *
 * @param {unknown} v
 * @param {number} [fallback]
 * @returns {number}
 */
export const toNum = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

/**
 * The figure rounded half-up to one decimal place, with no float noise.
 * Multiplies by ten before rounding, so 0.35 gives 0.4; Foundry's
 * `Number#toNearest(0.1)` divides by the interval and gives 0.3
 * (`docs/lib/DECISIONS.md`, "The dedup sweep's last lib pairs"). Anything
 * `*` cannot read as a number (undefined, a word, NaN) gives NaN, and null or
 * "" gives 0: coerce at the call (`tenths(Number(x) || 0)`) where the figure
 * can be absent.
 *
 * @param {number} n
 * @returns {number}
 */
export const tenths = (n) => Math.round(n * 10) / 10;

/**
 * A stored figure as a positive number, or null for anything else (absent, blank, non-finite, zero, negative).
 *
 * @param {unknown} value
 * @returns {number | null}
 */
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
 *
 * @param {unknown} v
 * @returns {number | null}
 */
export const numOrNull = (v) => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * Ids of every GM user — whisper/socket-notify targets.
 *
 * @returns {string[]}
 */
export const gmIds = () => game.users.filter((u) => u.isGM).map((u) => u.id);

/**
 * Ids of every GM user and every other user who owns `doc`: the readers of a receipt about it.
 *
 * @param {{testUserPermission?: (user: User.Stored, level: "OWNER") => boolean} | null | undefined} doc
 * @returns {string[]}
 */
export const judgesAndOwners = (doc) => [
  ...gmIds(),
  ...game.users.filter((u) => !u.isGM && (doc?.testUserPermission?.(u, "OWNER") ?? false)).map((u) => u.id),
];

/** Foundry's OWNER permission level, for a world where the constants are not yet loaded. */
const OWNER_LEVEL = 3;

/**
 * Core's `CONST` as a bare runtime has it: absent, or without the ownership levels.
 *
 * @returns {{DOCUMENT_OWNERSHIP_LEVELS?: {OWNER?: number}} | undefined}
 */
const bareConst = () => globalThis.CONST;

/**
 * What a document the seat creates carries so the seat owns it: nothing for a
 * Judge, who owns everything, and the creator as its OWNER for any other seat,
 * stated outright so it does not rest on core's default for a creator.
 */
export const creatorOwns = () => (game.user.isGM ? {} : { ownership: { [game.user.id]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER } });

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
  const OWNER = bareConst()?.DOCUMENT_OWNERSHIP_LEVELS?.OWNER ?? OWNER_LEVEL;
  /** @type {Record<string, number>} */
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

/**
 * The lib subsystem's storage surface (attached at import time).
 *
 * @returns {typeof import("./storage.mjs") | undefined}
 */
export const libStorage = () => /** @type {typeof import("./storage.mjs") | undefined} */ (globalThis.acksExtras?.lib["storage"]);

/**
 * The document a uuid names, or null. Never throws: `fromUuidSync` raises on a
 * uuid into an unloaded compendium, and a render path cannot afford it.
 *
 * @param {string | null | undefined} uuid
 * @returns {UuidHit | null}
 */
export function docOf(uuid) {
  try {
    return uuid ? (fromUuidSync(uuid) ?? null) : null;
  } catch {
    return null;
  }
}

/**
 * `docOf` for a caller that reads more than a name and a picture: null for one in a compendium that is not loaded, whose list entry has no data. `loadNamed` (library.mjs) loads them.
 * @param {string | null | undefined} uuid
 * @returns {UuidHit | null}
 */
export function wholeDoc(uuid) {
  const doc = docOf(uuid);
  return doc && uuid?.startsWith("Compendium.") && !("documentName" in doc) ? null : doc;
}

/** @typedef {NonNullable<ReturnType<typeof fromUuidSync>>} UuidHit  What `fromUuidSync` answers for a uuid: a document, or the index entry of one in a pack. */

/**
 * The document a uuid names, awaited, as its actor where it is a token's; null
 * for no uuid or one that cannot be read. Never throws.
 *
 * @param {string | null | undefined} uuid
 */
export async function actorAt(uuid) {
  const doc = uuid ? await fromUuid(uuid).catch(() => null) : null;
  return actorOfDoc(doc);
}

/**
 * The actor a document stands for: a token's actor, else the document itself.
 *
 * @param {UuidHit | null | undefined} doc
 * @returns {UuidHit | null}
 */
const actorOfDoc = (doc) => (doc && "actor" in doc && doc["actor"] ? /** @type {UuidHit} */ (doc["actor"]) : doc) ?? null;

/**
 * `actorAt` without awaiting, for render paths and sync handlers: a uuid's document (`docOf`), as its actor where it is a token's.
 *
 * @param {string | null | undefined} uuid
 */
export function actorOfUuid(uuid) {
  return actorOfDoc(docOf(uuid));
}

/**
 * A `{uuid, name, missing}` reference for a stored uuid, or null for none. A
 * pointer at a document that is gone keeps its uuid as the name and reads as
 * missing, so a picker can show the dead row instead of dropping it.
 *
 * @param {string | null | undefined} uuid
 * @returns {{uuid: string, name: string, missing: boolean} | null}
 */
export function refOf(uuid) {
  if (!uuid) return null;
  const doc = docOf(uuid);
  return { uuid, name: doc && "name" in doc && typeof doc.name === "string" ? doc.name : uuid, missing: !doc };
}

/**
 * The token that replaced `tokenDoc` in the deletion that removed it, or null.
 * Core moves a token to another scene (a `teleportToken` region, a cut and
 * paste between scenes) by creating it there and then deleting the original
 * with `replacements: {[oldId]: newUuid}`. Read it inside the `deleteToken`
 * hook, while the successor is in its collection.
 *
 * @param {{id?: string | null} | null | undefined} tokenDoc
 * @param {{replacements?: Record<string, string>} | null | undefined} options  the deletion's operation
 * @returns {UuidHit | null}
 */
export function replacementToken(tokenDoc, options) {
  const uuid = tokenDoc?.id ? options?.replacements?.[tokenDoc.id] : undefined;
  return uuid ? (fromUuidSync(uuid) ?? null) : null;
}

/**
 * The token documents standing for an actor, across every scene of the world,
 * through core's `getDependentTokens`: a synthetic actor answers its own token
 * alone, a world actor every token that names it (unlinked copies included,
 * `linked` limits it to the linked ones). An unsaved token is never counted, and
 * reading the list builds no synthetic actor.
 * @param {TokenHost | null | undefined} actor
 * @param {{linked?: boolean}} [options]
 * @returns {TokenDocument.Stored[]}
 */
export const actorTokens = (actor, { linked = false } = {}) => actor?.getDependentTokens?.({ linked, concreteOnly: true }) ?? [];

/**
 * An actor as far as its token lookups go. Core's `getDependentTokens` takes
 * `concreteOnly`, which fvtt-types leaves out, and a bare stand-in may lack either lookup.
 *
 * @typedef {object} TokenHost
 * @property {boolean} [isToken]
 * @property {TokenDocument.Implementation | null} [token]
 * @property {(linked: boolean, document: true) => TokenDocument.Stored[]} [getActiveTokens]
 * @property {(options: {linked?: boolean, concreteOnly?: boolean}) => TokenDocument.Stored[]} [getDependentTokens]
 */

/**
 * The actor's token document on the scene this window views: a synthetic actor's own, else the first on the canvas, or null.
 *
 * @param {TokenHost | null | undefined} actor
 * @returns {TokenDocument.Implementation | TokenDocument.Stored | null | undefined}
 */
export const viewedTokenOf = (actor) => (actor?.isToken ? actor.token : (actor?.getActiveTokens?.(false, true)[0] ?? null));

/**
 * Core's Font Size (the root `<html>` size) as a RATIO against the 16px root
 * the tokens' default base is written for — the JS twin of the
 * `--acks-extras-k` custom property. A window transcribed from a px design
 * canvas scales its opening size by this along with its drawing; core still
 * caps a frame at the viewport.
 *
 * Answers 1 where no root size can be read, so a construction-time default is
 * safe.
 *
 * @returns {number}
 */
export const typeScale = () => {
  const view = bareView();
  const root = view.document?.documentElement;
  const px = root ? Number.parseFloat(view.getComputedStyle?.(root)?.fontSize ?? "") : NaN;
  return Number.isFinite(px) && px > 0 ? px / ROOT_FONT_PX : 1;
};

/** The root font size, in px, that the design tokens' default base is written for. */
const ROOT_FONT_PX = 16;

/**
 * The window as a bare runtime has it: no document, no style lookup, no timeline.
 *
 * @returns {{document?: {documentElement?: Element | null}, getComputedStyle?: (element: Element) => {fontSize: string} | undefined, performance?: {mark?: (name: string) => unknown}}}
 */
const bareView = () => globalThis;

/**
 * A design-canvas px figure at the seat's current type scale.
 *
 * @param {number} px
 * @returns {number}
 */
export const atTypeScale = (px) => Math.round(px * typeScale());

/**
 * Is this application a sheet this module draws itself? An injector dresses
 * the SYSTEM's sheet; a sheet of this module's own asks each feature for what
 * it wants and places the result, so the injectors stand down on it. The
 * declared classes carry the answer: every window this module draws declares
 * `acks-extras` on its root.
 *
 * @param {{options?: {classes?: string[]}} | null | undefined} app
 * @returns {boolean}
 */
export const ownsSheet = (app) => Boolean(app?.options?.classes?.includes("acks-extras"));

/**
 * The element a render hook, a dialog callback or a context-menu entry was
 * handed: the element itself, or the first element of a jQuery or array
 * wrapper, or null. An element is told by its `nodeType`, never by
 * `instanceof`: a window first rendered inside a detached browser window has
 * a root that window's document built, and no constructor of this window
 * calls it an instance. The element test comes before the index, since a
 * `<form>` indexes its own controls.
 *
 * @param {Element | ArrayLike<Element> | null | undefined} target
 * @returns {Element | null}
 */
export function elementOf(target) {
  if (target === null || target === undefined) return null;
  if ("nodeType" in target && target.nodeType === 1) return target;
  const first = "length" in target ? target[0] : undefined;
  return first?.nodeType === 1 ? first : null;
}

/**
 * The world actor a sidebar directory entry stands for, or null: the
 * `getActorContextOptions` entry's element carries the id as `data-entry-id`,
 * or as `data-document-id`.
 *
 * @param {Element | ArrayLike<Element> | null | undefined} target
 * @returns {Actor.Stored | null}
 */
export function findActor(target) {
  const node = /** @type {HTMLElement | null} */ (elementOf(target));
  const id = node?.dataset["entryId"] ?? node?.dataset["documentId"];
  return id ? (game.actors.get(id) ?? null) : null;
}

/**
 * An element node, told by `nodeType` since a detached window builds its own.
 * @param {unknown} node
 * @returns {node is HTMLElement}
 */
export const isElement = (node) => typeof node === "object" && node !== null && "nodeType" in node && node.nodeType === 1;

/**
 * A plain roll to chat as `actor`: the formula evaluated against `data`, posted
 * with `flavor`, no threshold stated. Resolves to the evaluated Roll.
 *
 * @param {Actor.Stored} actor
 * @param {string} formula
 * @param {Record<string, unknown>} data
 * @param {string} flavor
 * @param {{messageMode?: ChatMessage.Mode}} [options] `toMessage`'s options, for a roll posted in a chat mode other than the seat's own
 */
export async function plainRoll(actor, formula, data, flavor, options = {}) {
  const roll = await new Roll(formula, data).evaluate();
  await roll.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor }, options);
  return roll;
}

/**
 * A new element: `tag`, an optional class string, and optional text (set as text, never as HTML).
 *
 * @param {string} tag
 * @param {string} [className]
 * @param {string} [text]
 * @returns {HTMLElement}
 */
export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** The distance from a whole number inside which a factor prints whole, and from a known fraction inside which it prints as it. */
const FRACTION_TOLERANCE = 0.001;

/**
 * A factor as a fraction label: 0.6667 → "2/3". Whole numbers stay whole ("2",
 * not "200%"); a factor with no known fraction prints as a percentage.
 *
 * @param {number} f
 * @returns {string}
 */
export function fractionLabel(f) {
  if (Math.abs(f - Math.round(f)) < FRACTION_TOLERANCE) return String(Math.round(f));
  const hit = KNOWN_FRACTIONS.find((label) => {
    const [numerator, denominator] = label.split("/", 2);
    return Math.abs(Number(numerator) / Number(denominator) - f) < FRACTION_TOLERANCE;
  });
  return hit ?? `${Math.round(f * PERCENT)}%`;
}

/** The fractions `fractionLabel` prints as a fraction, as `numerator/denominator`. */
const KNOWN_FRACTIONS = ["1/3", "1/2", "2/3", "3/2", "2/9", "1/4", "3/4"];

/** The scale of a percentage. */
const PERCENT = 100;

/**
 * Fire one of Foundry's own cancellable hooks where its own handler is not
 * reached, and answer whether a listener stopped it.
 *
 * @param {string} hook
 * @param {...unknown} args
 * @returns {boolean} false where a listener refused
 */
export function askCoreHook(hook, ...args) {
  // hook-ok: fires the core name its caller passes
  return coreHooks().call(hook, ...args) !== false;
}

/**
 * `Hooks` as `askCoreHook` calls it: by a name its caller passes, which core's own names do not cover as a type.
 *
 * @returns {{call: (hook: string, ...args: unknown[]) => boolean | undefined}}
 */
const coreHooks = () => /** @type {{call: (hook: string, ...args: unknown[]) => boolean | undefined}} */ (/** @type {unknown} */ (Hooks));

/**
 * Set a `performance.mark`, which a timing script reads back from the page's
 * `performance` timeline. A seat with no timeline loses only the
 * measurement; nothing throws.
 *
 * @param {string} name
 */
export function perfMark(name) {
  try {
    bareView().performance?.mark?.(name);
  } catch {
    /* no timeline to mark */
  }
}
