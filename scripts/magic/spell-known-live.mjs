// @ts-check
/* global Actor, Hooks, foundry, fromUuid, fromUuidSync, game */
/**
 * How a caster's spells are known, live: the books read for `spell-known.mjs`, the by-hand window behind a mark, the
 * deity of a prayed list, the starting book of a new caster, and the note a spell keeps of a book it was lost from.
 */
import { classForActor } from "../classes/registry.mjs";
import { FACTION_TYPE } from "../factions/constants.mjs";
import { allFactions, factionsOfMember, isFaction } from "../factions/standing.mjs";
import { isSpellbook, pagesCapacity, pagesUsed, setSpellbookSpells, spellbookOf, spellbookSpells, spellRowOf } from "../equipment/spellbook.mjs";
import { asksBoard } from "../lib/throw-dialog.mjs";
import { automationOn, unswitched } from "../lib/automations.mjs";
import { ITEM_FLAGS } from "../equipment/constants.mjs";
import { MODULE_ID } from "../lib/constants.mjs";
import { drawSocket, socketView } from "../lib/document-socket.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { foldName } from "../lib/spell-sources.mjs";
import { ensure } from "../lib/tables.mjs";
import { creatorOwns, escape, makeLoc, unset } from "../lib/util.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { listsHeldUnder, spellRead } from "./cast-capacity.mjs";
import { LANG_PREFIX } from "./constants.mjs";
import { FLAG_STUDY } from "./daily-study.mjs";
import { recordedFormulas } from "./research-formulas.mjs";
import { FLAG_DEITY, FLAG_KNOWN, formulaMissing, knownMark, knownOf, PLACES, setFrom, WAYS, wayOfList } from "./spell-known.mjs";
import { foldKey } from "./spell-logic.mjs";
import { levelUnder } from "./spell-names.mjs";

/** @typedef {import("./spell-known.mjs").Known} Known */
/** @typedef {import("./spell-known.mjs").KnownSet} KnownSet */
/** @typedef {import("./spell-known.mjs").Thing} Thing */
/** @typedef {import("./spell-known.mjs").Found} Found */
/** @typedef {{key: string, label?: string, repertoire?: string}} CastingList */
/** @typedef {{id: string, uuid: string, name: string, type: string, img: string, system: {lvl?: number | string, class?: string}, flags: Record<string, Record<string, unknown>>, _stats?: {compendiumSource?: string | null}, parent: Caster | null, update: (changes: object) => Promise<unknown>, testUserPermission: (user: unknown, level: string) => boolean}} Held an item, as these readers see it */
/** @typedef {{uuid: string, isOwner: boolean, items: Iterable<Held> & {has: (id: string) => boolean}, getFlag: (scope: string, key: string) => unknown, update: (changes: object) => Promise<unknown>, updateEmbeddedDocuments: (type: string, changes: object[]) => Promise<unknown>}} Caster */
/** @typedef {{name: string, lvl: number, uuid?: string}} BookRow */

const PREFIX = `${LANG_PREFIX}.known`;
const loc = makeLoc(PREFIX);
const KNOWN_PATH = `flags.${MODULE_ID}.${FLAG_KNOWN}`;
/** The option an update of a book carries the names of the spells taken out of it under. */
const TORN = "acksExtrasTorn";

const rowsOf = /** @type {(book: unknown) => BookRow[]} */ (spellbookSpells);
const booksIn = (/** @type {Iterable<Held>} */ items) => [...items].filter((item) => isSpellbook(item));
const spellsIn = (/** @type {Caster} */ actor) => [...actor.items].filter((item) => item.type === ITEM_TYPE.spell);
const castingOf = (/** @type {Caster} */ actor) => /** @type {CastingList[]} */ (/** @type {{system?: {casting?: unknown}} | null} */ (/** @type {unknown} */ (classForActor(/** @type {never} */ (actor))))?.system?.casting ?? []);
const flagOf = (/** @type {Held} */ spell) => /** @type {{set?: KnownSet, last?: Thing & {key?: string}}} */ (spell.flags[MODULE_ID]?.[FLAG_KNOWN] ?? {});

/** The name a document goes by now, or "" where it is gone. */
const nameOf = (/** @type {string} */ uuid) => /** @type {Thing | null} */ (/** @type {unknown} */ (uuid ? fromUuidSync(/** @type {never} */ (uuid)) : null))?.name ?? "";

/** The caster's list of that key, or null. */
const listOf = (/** @type {Caster} */ actor, /** @type {unknown} */ key) => castingOf(actor).find((list) => list.key === key) ?? null;

/** @type {(book: Held, spell: {name: string}) => Found | null} */
function foundIn(book, spell) {
  const name = foldName(spell.name);
  const row = rowsOf(book).find((one) => foldName(one.name) === name);
  return row ? { uuid: book.uuid, name: book.name, pages: row.lvl } : null;
}

/** @type {(books: Held[], spell: {name: string}) => Found | null} */
const foundAmong = (books, spell) => books.map((book) => foundIn(book, spell)).find(Boolean) ?? null;

/**
 * The deity a caster's prayed list is prayed to, by the name it has now, or null.
 * @param {unknown} holder
 * @param {string} key  the list's
 * @returns {Thing | null}
 */
function deityOf(holder, key) {
  const kept = /** @type {Record<string, Thing | undefined> | undefined} */ (/** @type {Caster} */ (holder).getFlag(MODULE_ID, FLAG_DEITY))?.[key];
  return kept ? { uuid: kept.uuid, name: nameOf(kept.uuid) || kept.name } : null;
}

/** The mark that stays with a book from bearer to bearer. */
const keyOf = (/** @type {Held} */ book) => {
  /** @type {unknown} */
  const kept = spellbookOf(book);
  return /** @type {{key?: string} | null} */ (kept)?.key ?? "";
};

/** Whether a list asks no daily study of this caster. */
const isWaived = (/** @type {Caster} */ actor, /** @type {string} */ key) => /** @type {Record<string, {waived?: boolean} | undefined> | undefined} */ (actor.getFlag(MODULE_ID, FLAG_STUDY))?.[key]?.waived === true;

/** The book a spell was last lost from, where it still holds the spell and this seat may see it: by the mark its record carries, or by name where it has none. */
function elsewhereOf(/** @type {Held} */ spell, /** @type {(Thing & {key?: string}) | undefined} */ last) {
  if (!last) return null;
  const actors = /** @type {Iterable<Caster>} */ (/** @type {unknown} */ (game.actors));
  const held = [...actors].filter((actor) => actor.uuid !== spell.parent?.uuid).flatMap((actor) => [...actor.items]);
  const all = [...held, .../** @type {Iterable<Held>} */ (/** @type {unknown} */ (game.items))];
  return foundAmong(all.filter((item) => (last.key ? keyOf(item) === last.key : item.name === last.name) && isSpellbook(item) && item.testUserPermission(game.user, "OBSERVER")), spell);
}

const readOf = /** @type {(spell: Held) => {extras: object}} */ (/** @type {unknown} */ (spellRead));

/** A spell's level on a list. */
const levelOn = (/** @type {Held} */ spell, /** @type {CastingList | null | undefined} */ list) => levelUnder(readOf(spell).extras, spell.system.lvl, new Set([foldKey(list?.key), foldKey(list?.label)].filter(Boolean))) ?? 0;

/** The class whose award gave a spell on a list, or null. */
function giverOf(/** @type {Caster} */ actor, /** @type {Held} */ spell, /** @type {string | undefined} */ key) {
  const from = spell.flags[MODULE_ID]?.["grantedFrom"];
  const cls = /** @type {{uuid: string, name: string, system: {awards?: {ref: string, list?: string}[]}} | null} */ (/** @type {unknown} */ (classForActor(/** @type {never} */ (actor))));
  return from && key && cls?.system.awards?.some((award) => award.ref === from && award.list === key) ? { uuid: cls.uuid, name: cls.name } : null;
}

/**
 * The reader of how each of a caster's spells is known. The books are read once for every spell asked about.
 * @param {unknown} holder
 * @returns {(spell: unknown, list?: CastingList | null, options?: {bare?: boolean}) => Known} `bare` leaves out what a hand set
 */
export function knownReader(holder) {
  const actor = /** @type {Caster} */ (holder);
  const books = booksIn(actor.items);
  const loose = new Set(recordedFormulas(actor.uuid).filter((row) => row.kind === "spell").map((row) => foldName(row.name || row.key)));
  return (doc, list = null, { bare = false } = {}) => {
    const spell = /** @type {Held} */ (doc);
    const { set: stored, last } = flagOf(spell);
    const kept = bare ? null : stored ?? null;
    // A copy of the caster carries its own copy of the book, under the same id.
    const held = kept?.uuid ? [...actor.items].find((item) => item.id === kept.uuid?.split(".").at(-1)) : null;
    const set = kept && held ? { ...kept, uuid: held.uuid } : kept;
    const carried = foundAmong(books, spell);
    const isLoose = loose.has(foldName(spell.name));
    return knownOf({
      way: wayOfList(list), level: levelOn(spell, list), set, carried, last: last ?? null,
      setHeld: Boolean(held),
      loose: isLoose,
      elsewhere: carried || isLoose ? null : elsewhereOf(spell, last),
      deity: list ? deityOf(actor, list.key) : null, giver: giverOf(actor, spell, list?.key),
    });
  };
}

/**
 * The marks of a caster's rows (`knownMark`), by spell and list.
 * @param {unknown} holder
 * @param {{editing?: boolean}} [seat]
 */
export function knownMarks(holder, { editing = false } = {}) {
  const actor = /** @type {Caster} */ (holder);
  const read = knownReader(actor);
  return (/** @type {unknown} */ spell, /** @type {unknown} */ key = null) => {
    const list = listOf(actor, key);
    const { name } = /** @type {Held} */ (spell);
    const mark = knownMark(read(spell, list), { loc, spell: name, deity: list ? (deityOf(actor, list.key)?.uuid ?? "") : "", waived: Boolean(list) && isWaived(actor, String(list?.key)) });
    if (mark) return { ...mark, opens: nameOf(mark.opens) ? mark.opens : "", asks: actor.isOwner };
    return editing ? { tone: "", icon: "fa-book", word: loc("unset"), tail: "", quiet: true, opens: "", loose: false, label: loc("tip.unset", { spell: name }), asks: true } : null;
  };
}

/**
 * The formula a cast goes without, or null: the spell alone is then thrown for (`cast-fail.mjs`).
 * @param {unknown} doc  the spell cast
 * @param {CastingList | null} [list]  the list it is cast through
 * @param {{needed?: boolean}} [cast]  `needed` false for a power, which is cast from no formula
 * @returns {{name: string, at: string} | null}
 */
export function formulaGone(doc, list = null, { needed = true } = {}) {
  const spell = /** @type {Held} */ (doc);
  const actor = spell.parent;
  if (!needed || !actor || spell.type !== ITEM_TYPE.spell || !automationOn("automateMissingFormula")) return null;
  if (list && isWaived(actor, list.key)) return null;
  const known = knownReader(actor)(spell, list);
  return formulaMissing(known) ? { name: known.name, at: known.at } : null;
}

/* -------------------------------------------- */
/*  The by-hand window                           */
/* -------------------------------------------- */

/**
 * Open what a mark stands for, on the page that shows its spells.
 * @param {string} uuid
 */
export async function openKnown(uuid) {
  const doc = /** @type {{name: string, testUserPermission: (user: unknown, level: string) => boolean, sheet?: {tabGroups?: Record<string, string>, render: (options: object) => unknown} | null} | null} */ (/** @type {unknown} */ (await fromUuid(/** @type {`Item.${string}`} */ (uuid))));
  if (doc && !doc.testUserPermission(game.user, "LIMITED")) {
    notifyGuidance("info", loc("closed", { name: doc.name }));
    return;
  }
  const sheet = doc?.sheet;
  if (sheet?.tabGroups && isSpellbook(/** @type {never} */ (doc))) sheet.tabGroups["primary"] = "contents";
  await sheet?.render({ force: true });
}

/** @type {Record<string, (doc: {documentName: string, type?: string}) => boolean>} What each way's socket takes. */
const TAKES = {
  book: (doc) => doc.documentName === "Item" && doc.type === ITEM_TYPE.item,
  prayer: (doc) => isFaction(/** @type {never} */ (doc)),
  given: () => true,
};

/**
 * A press on a spell's mark: it on the character sheet opens the book, the deity or the giver, and a right click, or a press with nothing to open, the window that sets it by hand.
 * @this {{actor: Caster & {items: {get: (id: string) => Held | undefined}}, isEditable: boolean, changeTab: (tab: string, group: string) => void}}
 * @param {Event} event
 * @param {HTMLElement} target
 */
export async function pressKnown(event, target) {
  const spell = this.actor.items.get(target.closest("[data-item-id]")?.getAttribute("data-item-id") ?? "");
  if (!spell) return;
  const { uuid, loose } = target.dataset;
  const byHand = asksBoard(event);
  if (uuid && !byHand) await openKnown(uuid);
  else if (loose && !byHand) this.changeTab("spellbook", "primary");
  else if (this.isEditable) await askKnown(spell, listOf(this.actor, target.closest("[data-tradition]")?.getAttribute("data-tradition")));
}

/**
 * A press on the deity's name over a prayed list.
 * @param {Event} _event
 * @param {HTMLElement} target
 */
export const pressDeity = (_event, target) => openKnown(target.dataset["uuid"] ?? "");

/** Buttons of which one is on. */
const choiceHtml = (/** @type {string} */ name, /** @type {readonly string[]} */ values, /** @type {string} */ on, /** @type {string} */ words) =>
  `<div class="acks-extras-known__choice" role="group" aria-label="${escape(loc(`ask.${name}`))}">${values.map((value) => `<button type="button" class="acks-extras-frame__chip" data-${name}="${value}" aria-pressed="${value === on}">${escape(loc(`${words}.${value}`))}</button>`).join("")}</div>`;

/**
 * Ask how a spell is known, prefilled as it stands, and keep what the hand changed.
 * @param {unknown} doc  the spell
 * @param {CastingList | null} list
 */
export async function askKnown(doc, list) {
  const spell = /** @type {Held} */ (doc);
  const actor = /** @type {Caster} */ (spell.parent);
  const read = knownReader(actor);
  const now = read(spell, list);
  const base = read(spell, list, { bare: true });
  /** @type {{way: import("./spell-known.mjs").Way, at: import("./spell-known.mjs").Place | "", held: Thing}} */
  const state = { way: now.way || "book", at: now.at, held: { uuid: now.uuid, name: now.name } };
  const content = `${choiceHtml("way", WAYS, state.way, "way")}<div data-known-thing></div><div class="acks-extras-known__fields" data-known-book>
    <div class="form-group"><label for="acks-extras-known-pages">${escape(loc("ask.pages"))}</label><div class="form-fields"><input id="acks-extras-known-pages" class="acks-input" type="number" name="pages" min="0" step="1" value="${now.way === "book" ? now.pages : base.pages || levelOn(spell, list)}"></div></div>
    <div class="form-group"><label>${escape(loc("ask.at"))}</label><div class="form-fields">${choiceHtml("at", PLACES, state.at, "place")}</div></div></div>
    <p class="hint">${escape(loc("ask.hint"))}</p>`;
  const { DialogV2 } = /** @type {{DialogV2: {wait: (config: object) => Promise<unknown>}}} */ (/** @type {unknown} */ (foundry.applications.api));
  const answer = await DialogV2.wait({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-win--slim"],
    window: { title: loc("ask.title", { spell: spell.name }), icon: "fa-solid fa-book" },
    content,
    rejectClose: false,
    render: (/** @type {Event} */ _event, /** @type {{element: HTMLElement}} */ dialog) => { wireAsk(dialog.element, state, actor, list); },
    buttons: [
      ...(flagOf(spell).set ? [{ action: "reset", icon: "fa-solid fa-rotate-left", label: loc("ask.reset"), callback: () => "reset" }] : []),
      { action: "cancel", icon: "fa-solid fa-xmark", label: loc("ask.cancel"), callback: () => null },
      { action: "ok", icon: "fa-solid fa-check", label: loc("ask.save"), default: true, callback: (/** @type {Event} */ _event, /** @type {HTMLButtonElement} */ button) => ({ pages: Number.parseInt(/** @type {HTMLInputElement | undefined} */ (button.form?.elements.namedItem("pages"))?.value ?? "", 10) }) },
    ],
  });
  if (answer === "reset") await spell.update({ [`${KNOWN_PATH}.set`]: unset() });
  if (!answer || typeof answer !== "object") return;
  const { pages } = /** @type {{pages: number}} */ (answer);
  const set = setFrom({ way: state.way, ...state.held, pages: Number.isFinite(pages) ? Math.max(0, pages) : null, at: state.at }, base);
  await spell.update({ [`${KNOWN_PATH}.set`]: set ?? unset() });
}

/** Wire the by-hand window: the way picked shows its own socket and fields. */
function wireAsk(/** @type {HTMLElement} */ root, /** @type {{way: string, at: string, held: Thing}} */ state, /** @type {Caster} */ actor, /** @type {CastingList | null} */ list) {
  const place = /** @type {HTMLElement} */ (root.querySelector("[data-known-thing]"));
  const book = /** @type {HTMLElement} */ (root.querySelector("[data-known-book]"));
  const draw = async () => {
    book.hidden = state.way !== "book";
    place.hidden = state.way === "born";
    if (place.hidden) return;
    const { uuid, name } = state.held;
    const view = socketView({ key: "known", legend: loc(`ask.thing.${state.way}`), uuid, word: name, hint: loc(`ask.drop.${state.way}`), listed: state.way !== "given" });
    await drawSocket(place, view, {
      takes: TAKES[state.way] ?? (() => false), refusal: loc(`ask.drop.${state.way}`),
      choices: () => (state.way === "book" ? booksIn(actor.items).map((one) => ({ uuid: one.uuid, name: one.name, img: one.img })) : deityChoices(actor, list?.key)),
      write: (to, doc) => {
        state.held = { uuid: to, name: doc?.name ?? nameOf(to) };
        const carried = [...actor.items].some((item) => item.uuid === to) ? "hand" : "left";
        if (state.way === "book") press("at", to ? carried : "");
        return draw();
      },
    });
  };
  const press = (/** @type {"way" | "at"} */ name, /** @type {string} */ value) => {
    state[name] = value;
    for (const button of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll(`[data-${name}]`))) button.setAttribute("aria-pressed", String(button.dataset[name] === value));
  };
  for (const button of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll("[data-way], [data-at]"))) {
    button.addEventListener("click", () => {
      const { way, at } = button.dataset;
      if (at) press("at", at);
      if (!way || way === state.way) return;
      state.held = way === "prayer" ? (deityOf(actor, list?.key ?? "") ?? { uuid: "", name: "" }) : { uuid: "", name: "" };
      press("way", way);
      draw().catch(console.error);
    });
  }
  draw().catch(console.error);
}

/* -------------------------------------------- */
/*  The deity of a prayed list                   */
/* -------------------------------------------- */

/** The factions a deity's socket offers: those the caster belongs to first, then every deity and temple. */
function deityChoices(/** @type {Caster} */ actor, key = "") {
  /** @typedef {{uuid: string, name: string, img: string, system: {kind?: string}}} Faction */
  const mine = /** @type {Faction[]} */ (/** @type {unknown} */ (factionsOfMember(actor.uuid)));
  const all = /** @type {Faction[]} */ (/** @type {unknown} */ (allFactions())).filter((one) => /** @type {{visible?: boolean}} */ (one).visible !== false);
  const now = deityOf(actor, key)?.uuid;
  const kinds = new Set(["deity", "temple"]);
  // The first that holds of one and not the other puts it ahead.
  const ahead = [(/** @type {Faction} */ one) => one.uuid === now, (/** @type {Faction} */ one) => mine.includes(one), (/** @type {Faction} */ one) => one.system.kind === "deity"];
  const order = (/** @type {Faction} */ a, /** @type {Faction} */ b) => {
    const first = ahead.find((holds) => holds(a) !== holds(b));
    if (!first) return a.name.localeCompare(b.name);
    return first(a) ? -1 : 1;
  };
  return all.filter((one) => kinds.has(one.system.kind ?? "") || ahead.some((holds) => holds(one))).sort(order).map(({ uuid, name, img }) => ({ uuid, name, img }));
}

/**
 * What a prayed list says of its deity: its name for the line, and in edit mode the socket that holds it. Null for a list not prayed for.
 * @param {unknown} holder
 * @param {unknown} key  the list's
 * @param {{editing: boolean}} seat
 */
export function deityView(holder, key, { editing }) {
  const list = listOf(/** @type {Caster} */ (holder), key);
  if (!list || wayOfList(list) !== "prayer") return null;
  const deity = deityOf(holder, list.key);
  const held = deity ?? { uuid: "", name: "" };
  const mayMake = !deity && Actor.canUserCreate(/** @type {never} */ (game.user));
  const socket = socketView({ key: `deity-${list.key}`, legend: loc("prays"), uuid: held.uuid, word: held.name, hint: loc("ask.drop.prayer"), listed: !deity, makeLabel: mayMake ? loc("newDeity") : "" });
  return { ...held, shown: Boolean(deity) && !editing, tip: loc("opens", { name: held.name }), socket: editing ? socket : null };
}

/**
 * The sockets of a caster's prayed lists, as `bindSockets` wires them.
 * @param {unknown} holder
 * @returns {Record<string, import("../lib/document-socket.mjs").Socket>}
 */
export function deitySockets(holder) {
  const actor = /** @type {Caster} */ (holder);
  return Object.fromEntries(castingOf(actor).filter((list) => wayOfList(list) === "prayer").map((list) => [`deity-${list.key}`, {
    takes: (doc) => isFaction(/** @type {never} */ (doc)),
    refusal: loc("ask.drop.prayer"),
    choices: () => deityChoices(actor, list.key),
    make: async () => /** @type {never} */ (await Actor.create(/** @type {never} */ ({ name: loc("newDeity"), type: FACTION_TYPE, system: { kind: "deity" }, ...creatorOwns() }))),
    write: async (uuid, doc) => {
      const name = doc?.name ?? /** @type {Thing | null} */ (/** @type {unknown} */ (uuid ? await fromUuid(/** @type {never} */ (uuid)) : null))?.name ?? "";
      await actor.update({ [`flags.${MODULE_ID}.${FLAG_DEITY}.${list.key}`]: uuid ? { uuid, name } : unset() });
    },
  }]));
}

/* -------------------------------------------- */
/*  Writing in a book, and losing one            */
/* -------------------------------------------- */

/** The studied spells of a caster with no formula at hand, as a book's rows; `fresh` leaves out those whose book is left or lost. */
function unwritten(/** @type {Caster} */ actor, { fresh = false } = {}) {
  const casting = castingOf(actor);
  const read = knownReader(actor);
  return spellsIn(actor).flatMap((spell) => {
    const list = /** @type {CastingList[]} */ (listsHeldUnder(casting, readOf(spell))).find((one) => wayOfList(one) === "book");
    const known = list && read(spell, list);
    return known?.way === "book" && (fresh ? !known.at : known.at !== "hand") ? [spellRowOf(spell, levelOn(spell, list))] : [];
  });
}

/**
 * How many of a book's bearer's studied spells have no formula at hand.
 * @param {unknown} book
 */
export function unwrittenCount(book) {
  const actor = /** @type {Held} */ (book).parent;
  return actor?.items ? unwritten(actor).length : 0;
}

/**
 * Write a caster's studied spells into the books they carry, each into the first with room, or into the one named.
 * @param {unknown} holder
 * @param {unknown} [only]
 * @param {{fresh?: boolean}} [which]  only those no book was ever recorded for
 * @returns {Promise<number>} how many were written
 */
export async function writeRepertoire(holder, only = null, which = {}) {
  const actor = /** @type {Caster} */ (holder);
  const books = only ? [/** @type {Held} */ (only)] : booksIn(actor.items);
  await ensure("equipment");
  const room = pagesCapacity();
  const left = unwritten(actor, which);
  let written = 0;
  for (const book of books) {
    let used = Number(pagesUsed(book));
    const fits = [];
    for (const row of [...left]) {
      if (room !== null && used + row.lvl > room) continue;
      used += row.lvl;
      fits.push(...left.splice(left.indexOf(row), 1));
    }
    if (fits.length) await setSpellbookSpells(book, [...rowsOf(book), ...fits]);
    written += fits.length;
  }
  return written;
}

/**
 * Put a new caster's spells in the spell book they start with (RR p. 182), where the automation is on.
 * @param {unknown} actor
 */
export async function writeStartingBook(actor) {
  if (automationOn("automateStartingBook")) await writeRepertoire(actor, null, { fresh: true });
}

/** Have an actor's spells remember the book their formula went with, where no other at hand holds it. */
async function remember(/** @type {Held} */ book, /** @type {string[]} */ names) {
  const actor = book.parent;
  if (!actor?.items || !names.length) return;
  const gone = new Set(names.map((name) => foldName(name)));
  const read = knownReader(actor);
  const changes = spellsIn(actor).filter((spell) => gone.has(foldName(spell.name)) && read(spell, null, { bare: true }).at !== "hand").map((spell) => ({ _id: spell.id, [`${KNOWN_PATH}.last`]: { uuid: book.uuid, name: book.name, key: keyOf(book) } }));
  if (changes.length) await actor.updateEmbeddedDocuments("Item", changes);
}

const mine = (/** @type {string} */ userId) => userId === game.user.id;

/** Register the note a spell keeps when its book leaves its caster, or its page is taken out. */
export function registerSpellKnown() {
  const on = /** @type {(hook: string, listener: (...args: never[]) => unknown) => void} */ (/** @type {unknown} */ (Hooks.on.bind(Hooks)));
  on("preUpdateItem", unswitched((/** @type {Held} */ item, /** @type {object} */ changes, /** @type {Record<string, unknown>} */ options) => {
    const next = /** @type {BookRow[] | undefined} */ (foundry.utils.getProperty(changes, `flags.${MODULE_ID}.${ITEM_FLAGS.SPELLBOOK}.spells`));
    if (!Array.isArray(next)) return;
    const kept = new Set(next.map((row) => foldName(row.name)));
    options[TORN] = rowsOf(item).map((row) => row.name).filter((name) => !kept.has(foldName(name)));
  }));
  on("updateItem", unswitched((/** @type {Held} */ item, /** @type {object} */ _changes, /** @type {Record<string, unknown>} */ options, /** @type {string} */ userId) => {
    const torn = /** @type {string[] | undefined} */ (options[TORN]);
    if (mine(userId) && torn) remember(item, torn).catch(console.error);
  }));
  on("deleteItem", unswitched((/** @type {Held} */ item, /** @type {object} */ _options, /** @type {string} */ userId) => {
    if (mine(userId) && isSpellbook(item)) remember(item, rowsOf(item).map((row) => row.name)).catch(console.error);
  }));
}
