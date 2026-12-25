// @ts-check
/* global foundry, fromUuidSync, game, ui */
/**
 * The Libraries tab of the location sheet: the rooms a place's owner keeps,
 * who may use each, and the press that copies a formula out of one. The sheet
 * hosts it as it does the Research tab; every write goes through
 * `acksExtras.magic.research`, and a copy is a project like any other.
 */
import { payDues } from "../factions/dues.mjs";
import { NECROMANCY, belongs, duesOwed } from "../factions/terms.mjs";
import { automationOn } from "../lib/automations.mjs";
import { bindSockets } from "../lib/document-socket.mjs";
import { libraryRows } from "../lib/library.mjs";
import { SPELL_TYPES } from "../lib/magic-vocab.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { fieldHtml } from "../lib/roll-dialog.mjs";
import { askBoard, rollAction } from "../lib/throw-dialog.mjs";
import { docOf, escape, makeLoc, numOrNull } from "../lib/util.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { FLAG_SPELL, LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { MEMBERS, ROOM_SOCKETS, libraryView } from "./library-view.mjs";
import { orderOf, standingAt } from "./research-order.mjs";
import { FACILITY, FACILITY_KEYS } from "./research-project.mjs";
import { announce, linkedCharacters, liveDeps, loc as researchLoc, recordOf, researchApi } from "./research-project-live.mjs";
import { formulasIn } from "./research-rooms.mjs";
import { showProject } from "./research-tab-parts.mjs";

const ROOMS_PREFIX = `${LANG_PREFIX}.rooms`;
const loc = makeLoc(ROOMS_PREFIX);

/** The partial the tab draws, loaded with the module's templates. */
export const LIBRARY_TAB_TEMPLATE = `modules/${MODULE_ID}/templates/magic/library-tab.hbs`;

/** The tab group of a room's pages. */
const PAGES = "library";

/** The sheet's tabs for the pages of a room, the most used first. */
export const LIBRARY_PAGES = Object.freeze({ tabs: [{ id: "formulas" }, { id: "access" }, { id: "room" }], initial: "formulas", labelPrefix: `${ROOMS_PREFIX}.page` });

/** @typedef {import("./research-rooms.mjs").Room} Room */
/** @typedef {import("./research-rooms.mjs").LibrarySpell} LibrarySpell */
/** @typedef {{uuid: string, name: string, isOwner: boolean}} Place */
/** @typedef {{actor: Place, element: HTMLElement, render: () => unknown, tabGroups: Record<string, string>, _prepareTabs: (group: string) => Record<string, {active: boolean, cssClass: string}>}} Sheet */
/** @typedef {{ok: boolean, id?: string}} Written */
/** @typedef {{rooms: Room[], projects: {status: string, room: string}[]}} Stored */
/** @typedef {{type?: string, lists?: {source?: string, level?: number | null}[]}} SpellFlag */

const storedOf = (/** @type {unknown} */ place) => /** @type {Stored} */ (/** @type {unknown} */ (recordOf(place)));
const setRoom = (/** @type {unknown} */ place, /** @type {string} */ id, /** @type {object | null} */ patch) => /** @type {Promise<Written>} */ (researchApi.setRoom(place, id, patch));
const create = (/** @type {unknown} */ place, /** @type {object} */ project) => /** @type {Promise<Written>} */ (researchApi.create(place, project));
const owns = (/** @type {string} */ uuid) => liveDeps().owns(uuid);

/**
 * The room and the person each window has picked, held by the window.
 * @type {WeakMap<object, {room: string, reader: string}>}
 */
const picks = new WeakMap();
const pickOf = (/** @type {object} */ sheet) => picks.get(sheet) ?? { room: "", reader: "" };

const typeWord = (/** @type {string} */ key) => (key === NECROMANCY ? loc("necromancy") : game.i18n.localize(/** @type {Record<string, {label: string}>} */ (SPELL_TYPES)[key]?.label ?? key));

/**
 * The name of a document, or the word for one that is gone.
 * @param {string} uuid
 */
function nameOf(uuid) {
  const { name } = /** @type {{name?: string}} */ (docOf(uuid) ?? {});
  return name ?? researchLoc("gone");
}

/**
 * How many rooms a place keeps.
 * @param {unknown} place
 */
export const roomCount = (place) => storedOf(place).rooms.length;

/** The word a spell list's source holds where the spell is an arcane one. */
const ARCANE = "arcane";

/**
 * Every arcane spell the world and its compendiums hold, each at its arcane level.
 * @param {() => void} redraw called when a compendium still being read has answered
 * @returns {LibrarySpell[]}
 */
function arcaneSpells(redraw) {
  const rows = libraryRows("Item", (row) => row.type === ITEM_TYPE.spell, { redraw });
  return rows.flatMap(({ uuid, name = "", img, flags }) => {
    const { type = "", lists = [] } = /** @type {SpellFlag} */ (flags?.[MODULE_ID]?.[FLAG_SPELL] ?? {});
    const listed = lists.find(({ source = "" }) => source.toLowerCase() === ARCANE);
    // A spell typed by hand says its list and level in the system's own fields.
    const own = lists.length === 0 && !String(uuid).startsWith("Compendium.") ? /** @type {{system: {class?: string, lvl?: number}} | null} */ (/** @type {unknown} */ (docOf(uuid))) : null;
    const byHand = own?.system.class?.toLowerCase() === ARCANE ? (own.system.lvl ?? null) : null;
    return listed || byHand !== null ? [{ uuid: String(uuid), name, img: img ?? "", level: listed?.level ?? byHand, type }] : [];
  });
}

/**
 * The pages of a room, with the one the window has open: only a library holds formulas, and only the place's owner sets the room up.
 * @param {Sheet} sheet
 * @param {{holdsFormulas: boolean, editable: boolean}} room
 */
function pagesOf(sheet, { holdsFormulas, editable }) {
  const absent = new Set([...(holdsFormulas ? [] : ["formulas"]), ...(editable ? [] : ["room"])]);
  const pages = Object.fromEntries(Object.entries(sheet._prepareTabs(PAGES)).filter(([id]) => !absent.has(id)));
  const { access } = pages;
  if (access && Object.values(pages).every((page) => !page.active)) Object.assign(access, { active: true, cssClass: "active" });
  return pages;
}

/**
 * Fill the sheet's context for the tab: `context.library`.
 * @param {Sheet} sheet
 * @param {Record<string, unknown>} context
 */
export function prepareLibraryTab(sheet, context) {
  const place = sheet.actor;
  const { rooms, projects } = storedOf(place);
  const order = orderOf(place);
  const now = game.time.worldTime;
  const people = linkedCharacters(place).map((one) => ({ ...one, acts: owns(one.uuid), ...standingAt(place, one.uuid), owed: order && belongs(order, one.uuid) ? duesOwed(order.system, one.uuid, now).gp : 0 }));
  const view = libraryView({
    rooms, projects, people, ...pickOf(sheet),
    order: order && { name: order.name, terms: order.system.terms, editable: order.isOwner === true },
    library: rooms.some(({ key }) => key === FACILITY.library) ? arcaneSpells(() => { sheet.render(); }) : [],
    checks: automationOn("automateLibraryAccess"), editable: place.isOwner,
  }, { loc, spellType: typeWord, facility: (key) => researchLoc(`facility.${key}`), nameOf }, FACILITY_KEYS);
  context["library"] = { ...view, pages: view.room ? pagesOf(sheet, view.room) : null };
}

/**
 * The room drawn in the window and the person picked beside it.
 * @param {Sheet} sheet
 */
function drawnIn(sheet) {
  const { rooms } = storedOf(sheet.actor);
  const root = sheet.element;
  const id = /** @type {HTMLElement | null} */ (root.querySelector("[data-room-id]"))?.dataset["roomId"];
  const reader = /** @type {HTMLElement | null} */ (root.querySelector('[data-reader][aria-pressed="true"]'))?.dataset["reader"] ?? "";
  return { room: rooms.find((room) => room.id === id), reader };
}

/**
 * Write a change of the drawn room and draw again.
 * @param {Sheet} sheet
 * @param {string} id
 * @param {object | null} patch
 */
async function write(sheet, id, patch) {
  const written = await setRoom(sheet.actor, id, patch);
  announce(written);
  if (written.ok && id === "") {
    picks.set(sheet, { ...pickOf(sheet), room: written.id ?? "" });
    sheet.tabGroups[PAGES] = "room";
  }
  sheet.render();
}

/**
 * Start copying a formula off the drawn shelves for the person picked, and show the project.
 * @param {Sheet} sheet
 * @param {LibrarySpell} spell
 */
async function copyFormula(sheet, spell) {
  const { room, reader } = drawnIn(sheet);
  if (!room || reader === "") return;
  const made = await create(sheet.actor, { kind: "copy", subject: { uuid: spell.uuid, name: spell.name, img: spell.img ?? "" }, level: spell.level, researcher: reader, room: room.id });
  announce(made);
  if (!made.ok) return;
  showProject(sheet, made.id ?? "");
  ui.notifications.info(loc("copyStarted", { name: docOf(reader)?.name ?? "", spell: spell.name }));
  sheet.render();
}

/** @this {Sheet} */
async function onAddRoom() {
  await write(this, "", { key: FACILITY.library });
}

/**
 * @this {Sheet}
 * @param {Event} _event
 * @param {HTMLElement} target
 */
function onShowRoom(_event, target) {
  picks.set(this, { ...pickOf(this), room: target.dataset["room"] ?? MEMBERS });
  this.render();
}

/**
 * @this {Sheet}
 * @param {Event} _event
 * @param {HTMLElement} target
 */
function onShowReader(_event, target) {
  picks.set(this, { ...pickOf(this), reader: target.dataset["reader"] ?? "" });
  this.render();
}

/** @this {Sheet} */
async function onRemoveRoom() {
  const { room } = drawnIn(this);
  if (!room) return;
  const name = room.name || researchLoc(`facility.${room.key}`);
  const sure = await foundry.applications.api.DialogV2.confirm({ classes: ["acks-ui", "acks-extras", "acks-extras-scroll"], window: { title: loc("remove") }, content: `<p>${escape(loc("removeAsk", { name }))}</p>` });
  if (sure) await write(this, room.id, null);
}

/**
 * @this {Sheet}
 * @param {Event} _event
 * @param {HTMLElement} target
 */
async function onToggleType(_event, target) {
  const { room } = drawnIn(this);
  const type = target.dataset["type"] ?? "";
  if (!room) return;
  const { types } = room.stock;
  await write(this, room.id, { stock: { types: types.includes(type) ? types.filter((one) => one !== type) : [...types, type] } });
}

/**
 * @this {Sheet}
 * @param {Event} event
 * @param {HTMLElement} target
 */
async function onPayDues(event, target) {
  const order = orderOf(this.actor);
  if (order) await payDues(order, target.dataset["payer"] ?? "", event);
  this.render();
}

/**
 * The board over what an organisation asks of its members.
 * @param {import("../factions/terms.mjs").Order} order
 * @returns {Promise<import("../factions/terms.mjs").Terms | null>}
 */
function askTerms({ name, system: { terms } }) {
  const keys = [...Object.keys(SPELL_TYPES), NECROMANCY];
  const barred = keys.map((key) => `<label class="acks-extras-research__check"><input type="checkbox" name="barred.${key}" value="1"${terms.barred.includes(key) ? " checked" : ""}> ${escape(typeWord(key))}</label>`).join("");
  return askBoard({
    title: loc("termsTitle", { order: name }),
    content: [
      fieldHtml({ name: "dues", label: loc("ask.dues"), kind: "number", value: terms.dues ?? "" }),
      fieldHtml({ name: "share", label: loc("ask.share"), kind: "number", value: terms.share ?? "" }),
      fieldHtml({ name: "copies", label: loc("ask.copies"), kind: "checkbox", value: terms.copies }),
      `<fieldset class="acks-extras-rooms__barred"><legend>${escape(loc("ask.barred"))}</legend>${barred}</fieldset>`,
    ].join(""),
    read: (valueOf) => ({ dues: numOrNull(valueOf("dues")), share: numOrNull(valueOf("share")), copies: Boolean(valueOf("copies")), barred: keys.filter((key) => Boolean(valueOf(`barred.${key}`))) }),
    once: { icon: "fa-solid fa-floppy-disk", label: loc("save") },
  });
}

/** @this {Sheet} */
async function onEditTerms() {
  const order = orderOf(this.actor);
  const said = order ? await askTerms(order) : null;
  if (order && said) await order.update({ "system.terms": said });
  this.render();
}

/** The actions the location sheet spreads into its own. */
export const LIBRARY_TAB_ACTIONS = {
  addRoom: onAddRoom,
  showRoom: onShowRoom,
  showReader: onShowReader,
  removeRoom: onRemoveRoom,
  toggleRoomType: onToggleType,
  payDues: rollAction(onPayDues),
  editTerms: onEditTerms,
};

/**
 * What a room's control holds, by its type; a type not named is words.
 * @type {Record<string, (box: HTMLInputElement) => boolean | number | null>}
 */
const VALUE_OF = { checkbox: ({ checked }) => checked, number: ({ value }) => numOrNull(value) };

/**
 * Wire the tab after a render.
 * @param {Sheet} sheet
 */
export function bindLibraryTab(sheet) {
  const root = sheet.element;
  const { room } = drawnIn(sheet);
  if (!room) return;
  for (const box of /** @type {NodeListOf<HTMLInputElement>} */ (root.querySelectorAll("[data-room-field]"))) {
    box.addEventListener("change", (event) => {
      event.stopPropagation();
      write(sheet, room.id, foundry.utils.expandObject({ [box.dataset["roomField"] ?? ""]: VALUE_OF[box.type]?.(box) ?? box.value.trim() })).catch(console.error);
    });
  }
  const { named, spells } = room;
  const redraw = () => {
    sheet.render();
  };
  const held = () => formulasIn(room, arcaneSpells(redraw));
  const levelOf = (/** @type {unknown} */ doc) => /** @type {{system?: {lvl?: number}} | null} */ (doc)?.system?.lvl ?? null;
  const isSpell = (/** @type {unknown} */ doc) => /** @type {{type?: string}} */ (doc).type === ITEM_TYPE.spell;
  bindSockets(root, {
    [ROOM_SOCKETS.named]: {
      takes: ({ documentName }) => documentName === "Actor", refusal: loc("namedRefusal"),
      write: (uuid) => write(sheet, room.id, { named: [...named, uuid] }),
      remove: (at) => write(sheet, room.id, { named: named.filter((_, i) => i !== at) }),
    },
    [ROOM_SOCKETS.extra]: {
      takes: isSpell, refusal: loc("spellRefusal"),
      write: (uuid, doc) => write(sheet, room.id, { spells: [...spells, { uuid, name: doc?.name ?? "", level: levelOf(doc) }] }),
      remove: (at) => write(sheet, room.id, { spells: spells.filter((_, i) => i !== at) }),
    },
  }, { editable: sheet.actor.isOwner });
  bindSockets(root, {
    [ROOM_SOCKETS.copy]: {
      takes: (doc) => isSpell(doc) && held().some((spell) => spell.uuid === doc.uuid || spell.name === doc.name), refusal: loc("copyRefusal"),
      choices: () => held().map(({ uuid, name, img, level }) => ({ uuid: uuid || name, name, img: img ?? "", caption: level === null ? "" : loc("spellLevel", { n: level }) })),
      write: async (uuid) => {
        const spell = held().find((one) => (one.uuid || one.name) === uuid) ?? held().find((one) => one.name === fromUuidSync(uuid)?.name);
        if (spell) await copyFormula(sheet, spell);
        else notifyGuidance("warn", loc("copyRefusal"));
      },
    },
  });
}
