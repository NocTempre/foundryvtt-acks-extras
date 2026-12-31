// @ts-check
/* global game, foundry */
/**
 * Two pages of a place's Hire group. "Boards" lists the hiring boards here and
 * what a search costs. "Offered here" is the Judge's word on what the market
 * has where it departs from the tables: a kind switched off or given its own
 * number, a class's rarity, a kind found only here, each kept from the players
 * or shown to them.
 */
import { CLASS_TYPE } from "../classes/constants.mjs";
import { columns, openHiringBoard } from "../henchmen/apps/board-window.mjs";
import { classRows, folded, ordinal } from "../henchmen/apps/board-view.mjs";
import { searchedProficiencies } from "../henchmen/apps/proficiency-choices.mjs";
import { editPlaceList, refused } from "../henchmen/apps/refused.mjs";
import { RARITY_TIERS } from "../henchmen/config.mjs";
import { boardName, boardsOf, onBoard, searchesOf } from "../henchmen/engine/boards.mjs";
import { createPosting } from "../henchmen/engine/recruitment.mjs";
import { artOfKind, pageOf } from "../henchmen/kind-art.mjs";
import { henchmanLevels, offerableClasses } from "../henchmen/rules/availability.mjs";
import { keptOff, numberHere, peopleHere } from "../henchmen/rules/board-reach.mjs";
import { parseAvailability } from "../henchmen/rules/dice.mjs";
import { classOffer, localOffers, offerOf } from "../henchmen/rules/offers.mjs";
import { isLive, searchKey } from "../henchmen/rules/searches.mjs";
import { COMPOSITE_TROOP, fightsAs } from "../henchmen/rules/wages.mjs";
import { peopleName, troopLabel } from "../henchmen/spec-label.mjs";
import { bindSockets, heldView, rulesTableUuid, socketView } from "../lib/document-socket.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { HUMAN, PEOPLES, isBeastman } from "../lib/peoples.mjs";
import * as services from "../lib/services.mjs";
import { fieldHtml } from "../lib/roll-dialog.mjs";
import { optTable } from "../lib/tables.mjs";
import { askBoard } from "../lib/throw-dialog.mjs";
import { docOf, makeLoc, numOrNull } from "../lib/util.mjs";
import { raritySocketView } from "./rarity-socket.mjs";

/** @typedef {import("../henchmen/engine/boards.mjs").Place & {uuid: string, name: string}} Place */
/** @typedef {{actor: Place, element: HTMLElement, isEditable: boolean, render: () => unknown, _prepareTabs: (group: string) => Record<string, {active: boolean, cssClass: string}>}} Sheet */
/** @typedef {{key: string, id?: string, name: string, uuid?: string, img?: string, art?: object | null, caption: string, off: boolean, number?: string, printed?: string, gold: boolean, hidden: boolean, departs: boolean, own?: boolean, wage?: number | null, rarities?: object[], classKey?: string, bows?: object[], locked?: boolean}} OfferRow */

const LANG_PREFIX = "ACKS-LOCATION.offered";
const BOARD_PREFIX = "ACKS-HENCHMEN.board";
const loc = makeLoc(LANG_PREFIX);
const board = makeLoc(BOARD_PREFIX);

/** The partials the two pages draw with, loaded with the sheet's body. */
export const HIRE_PAGE_TEMPLATES = Object.freeze(["boards", "offered", "offered-row"].map((name) => `modules/acks-extras/templates/location/${name}.hbs`));

/** The tab group of the pages of "Offered here". */
const PAGES = "offered";
/** The pages of "Offered here", in the order a board has them. */
export const OFFERED_PAGES = Object.freeze({ tabs: ["levels", "classes", "mercenaries", "trades", "learned", "animals", "war"].map((id) => ({ id })), initial: "levels", labelPrefix: "ACKS-LOCATION.offered.page" });

/** The rows of an availability table, none where it is not imported. */
const typesOf = (/** @type {string} */ table) => (/** @type {{rows?: {type: string}[]} | null} */ (optTable("availability", table))?.rows ?? []).map((row) => row.type);

/**
 * A row that opens one of the tables a market is read from.
 * @param {string} key
 * @param {string} table
 */
const tableRow = (key, table) => (optTable("availability", table) ? heldView({ key, legend: loc("table"), uuid: rulesTableUuid("availability", table), name: loc(`tables.${table}`) }) : null);

/**
 * What the Boards page draws: every board for all to read, and the Judge's own two presses.
 * @param {Sheet} sheet
 */
export function boardsView({ actor }) {
  const judge = game.user.isGM;
  return {
    judge,
    rows: boardsOf(actor).map((one) => {
      const searches = searchesOf(actor, one.id);
      const hirer = /** @type {Actor.Stored | null} */ (/** @type {unknown} */ (docOf(one.hirerUuid)));
      const level = Number(/** @type {{details?: {level?: number}} | undefined} */ (/** @type {unknown} */ (hirer?.system))?.details?.level);
      return {
        id: one.id, name: boardName(one), img: hirer?.img ?? "", art: artOfKind("everyone"),
        caption: [hirer?.name, searches.length ? board("lookingForN", { n: String(searches.length) }) : board("state.none")].filter(Boolean).join(" · "),
        lies: judge && one.presentedLevel !== null && one.presentedLevel !== level ? board("passesAs", { level: String(level), as: String(one.presentedLevel) }) : "",
        canClose: judge && one.name !== "" && searches.length === 0,
      };
    }),
    fees: tableRow("fees", "searchFees"),
  };
}

/**
 * How many searches stand here, on every board.
 * @param {Place} actor
 */
export const searchCount = (actor) => actor.system.postings.filter(isLive).length;

/**
 * One kind of the tables, as the page draws it.
 * @param {Place} place
 * @param {import("../henchmen/rules/searches.mjs").Spec} spec
 * @param {{name: string, art: object | null}} drawn
 * @returns {OfferRow}
 */
function kindRow(place, spec, { name, art }) {
  const key = searchKey(spec);
  const { market, marketClass } = place.system;
  const { off, number, hidden } = offerOf(market, key);
  const printed = numberHere(spec, null, marketClass);
  const departs = off || number !== "";
  const why = spec.troopType ? keptOff(spec.troopType, market) : null;
  return {
    key, name, art, off, hidden, departs, number: number || printed, printed, gold: number !== "", locked: why !== null,
    caption: why ? loc(why === "desert" ? "noDesert" : "notTheirs") : standsAt(departs, hidden),
    ...(spec.troopType === COMPOSITE_TROOP && fightsAs("compositeBowman", peopleHere(market)) === fightsAs("longbowman", peopleHere(market)) ? { bows: ["composite", "longbow"].map((id) => ({ id, label: loc(`bow.${id}`), on: !off && (market.compositeVariant ?? "composite") === id })) } : {}),
  };
}

/** Whose troops come here (RR 427): the choice, and what stands against it. */
function peopleSelect(/** @type {Place} */ actor) {
  const { market } = actor.system;
  const chosen = market.people ?? "";
  const domains = /** @type {{at: (place: object) => {people: string, alignment: string} | null} | null} */ (/** @type {unknown} */ (services.get("domain-people")));
  const domain = domains?.at(actor);
  const byDomain = domain?.people ?? HUMAN;
  return {
    options: [{ value: "", label: domain ? loc("byDomain", { people: peopleName(byDomain) }) : peopleName(byDomain), selected: chosen === "" }, ...PEOPLES.filter((people) => people !== byDomain || people === chosen).map((people) => ({ value: people, label: peopleName(people), selected: people === chosen }))],
    warning: isBeastman(peopleHere(market)) && domain?.alignment && domain.alignment !== "chaotic" ? loc("chaotic") : "",
    lock: game.user.isGM && typesOf("mercenaryAvailability").some((type) => keptOff(type, market)) ? loc("lockHint") : "",
  };
}

/** Where an entry stands: at the tables' word, or changed and whether players know. */
function standsAt(/** @type {boolean} */ departs, /** @type {boolean} */ hidden) {
  if (!departs) return loc("byTable");
  return loc(hidden ? "changedHidden" : "changed");
}

/**
 * The kinds found only here.
 * @param {Place} place
 * @param {string} kind
 * @returns {OfferRow[]}
 */
const ownRows = (place, kind) => localOffers(place.system.market, kind).map(({ id, name, uuid, off, number, wage, hidden }) => ({
  key: "", id, name, uuid, art: artOfKind("local"), off, number, wage, hidden, departs: true, gold: false, own: true, caption: loc(hidden ? "onlyHereHidden" : "onlyHere", { place: place.name }),
}));

/**
 * The classes, the most common first by the tables' word, those only this place has after them.
 * @param {Sheet} sheet
 * @returns {OfferRow[]}
 */
function classPage(sheet) {
  const { market } = sheet.actor.system;
  const docs = classRows(sheet);
  const listed = offerableClasses([market.classRarityTableId, "default"].find(Boolean));
  const own = (market.rarityOverrides ?? []).map((row) => row.classKey).filter((name) => name && listed.every((other) => folded(other) !== folded(name)));
  const rank = (/** @type {string | null} */ tier) => (tier ? RARITY_TIERS.indexOf(tier) : RARITY_TIERS.length);
  return [...listed, ...own].map((name) => ({ name, offer: classOffer(market, name, true) }))
    .sort((a, b) => rank(a.offer.book) - rank(b.offer.book) || a.name.localeCompare(b.name))
    .map(({ name, offer }) => {
      const doc = docs.get(folded(name));
      const chosen = offer.off ? "off" : (offer.rarity ?? "");
      return {
        key: "", classKey: name, name, uuid: doc?.uuid ?? "", img: doc?.img ?? "", art: artOfKind("level"), off: offer.off, hidden: offer.hidden, departs: offer.changed, gold: offer.changed,
        own: own.includes(name), caption: own.includes(name) ? loc(offer.hidden ? "onlyHereHidden" : "onlyHere", { place: sheet.actor.name }) : standsAt(offer.changed, offer.hidden),
        rarities: ["off", ...RARITY_TIERS].map((id) => ({ id, label: id === "off" ? loc("off") : game.i18n.localize(`ACKS-HENCHMEN.rarity.${id}`), selected: id === chosen })),
      };
    });
}

/** The proof that a dropped document can stand for a kind of troop or specialist. */
const KIND_DROPS = Object.freeze({ mercenaries: "mercenary", trades: "specialist" });

/**
 * The open page of "Offered here", null for a seat that does not own the place.
 * @param {Sheet} sheet
 */
export function offeredView(sheet) {
  const { actor, isEditable } = sheet;
  if (!actor.isOwner) return null;
  const pages = sheet._prepareTabs(PAGES);
  const page = Object.keys(pages).find((id) => pages[id]?.active) ?? "levels";
  const specialists = (/** @type {string} */ id) => typesOf("specialistAvailability").filter((type) => pageOf(type) === id)
    .map((type) => kindRow(actor, { kind: "specialist", specialistType: type }, { name: game.i18n.localize(`ACKS-HENCHMEN.specialist.${type}`), art: artOfKind("") }));
  /** @type {Record<string, () => {rows: OfferRow[], table: object | null, cite: string, drop?: string}>} */
  const drawn = {
    levels: () => ({ rows: henchmanLevels().map((level) => kindRow(actor, { kind: "henchman", level }, { name: loc("level", { level: ordinal(level) }), art: null })), table: tableRow("grid", "henchmanAvailability"), cite: board("cite.levels") }),
    classes: () => ({ rows: classPage(sheet), table: raritySocketView(/** @type {never} */ (sheet)), cite: board("cite.class"), drop: "class" }),
    mercenaries: () => ({ rows: [...typesOf("mercenaryAvailability").map((type) => kindRow(actor, { kind: "mercenary", troopType: type }, { name: troopLabel(type, actor.system.market), art: artOfKind(type) })), ...ownRows(actor, "mercenary")], table: tableRow("grid", "mercenaryAvailability"), cite: board("cite.levels"), drop: "kind" }),
    trades: () => ({ rows: [...specialists("trades"), ...ownRows(actor, "specialist")], table: tableRow("grid", "specialistAvailability"), cite: board("cite.kinds"), drop: "kind" }),
    learned: () => ({ rows: specialists("learned"), table: tableRow("grid", "specialistAvailability"), cite: board("cite.kinds") }),
    animals: () => ({ rows: specialists("animals"), table: tableRow("grid", "specialistAvailability"), cite: board("cite.kinds") }),
    war: () => ({ rows: specialists("war"), table: tableRow("grid", "specialistAvailability"), cite: board("cite.kinds") }),
  };
  const { rows, table, cite, drop = "" } = /** @type {NonNullable<typeof drawn[string]>} */ (drawn[page])();
  const plain = !["classes", "mercenaries"].includes(page);
  const drawable = rows.map((row) => ({ ...row, plain: plain && !row.own, editable: isEditable }));
  return {
    pages, page, editable: isEditable, ...columns(drawable.filter((row) => !row.own)), own: drawable.filter((row) => row.own), one: page === "levels", table, cite,
    title: loc(page === "classes" ? "howRare" : "howMany"), desert: page === "mercenaries" ? { on: Boolean(actor.system.market.desertRealm) } : null,
    people: page === "mercenaries" ? peopleSelect(actor) : null,
    drop: drop ? socketView({ key: "offer", legend: "", hint: loc(drop === "class" ? "dropClass" : "dropKind"), editable: isEditable, listed: drop === "class" }) : null,
  };
}

/** The row a control stands in, as the writer names it. */
function rowAt(/** @type {HTMLElement} */ control) {
  const { key = "", id = "", classKey = "" } = /** @type {HTMLElement | null} */ (control.closest("[data-offer]"))?.dataset ?? {};
  return { key, id, classKey };
}

/**
 * Wire the fields and the drop of the open page.
 * @param {Sheet} sheet
 */
export function bindOffered(sheet) {
  const { actor, element, isEditable } = sheet;
  if (!isEditable) return;
  for (const field of /** @type {NodeListOf<HTMLInputElement>} */ (element.querySelectorAll("[data-offer-field]"))) {
    field.addEventListener("change", (event) => {
      event.stopPropagation();
      changeOffer(sheet, field).catch(console.error);
    });
  }
  if (game.user.isGM) {
    // A greyed type the Judge offers anyway takes the tables' number as one set by hand.
    for (const lock of /** @type {NodeListOf<HTMLButtonElement>} */ (element.querySelectorAll('[data-action="toggleOffer"]:disabled'))) {
      lock.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        const { key } = rowAt(lock);
        const { printed = "" } = /** @type {HTMLElement | null} */ (lock.closest("[data-offer]")?.querySelector("[data-printed]"))?.dataset ?? {};
        kept(sheet, "setOffer", { key, change: { number: printed, off: false } }).catch(console.error);
      });
    }
  }
  const page = /** @type {HTMLElement | null} */ (element.querySelector("[data-offered-page]"))?.dataset["offeredPage"] ?? "";
  if (page === "classes") {
    bindSockets(element, { offer: {
      takes: (doc) => doc.documentName === "Item" && Reflect.get(doc, "type") === CLASS_TYPE, refusal: loc("notAClass"),
      choices: () => [...classRows(sheet)].flatMap(([, one]) => (classOffer(actor.system.market, one.name).book === null ? [one] : [])),
      write: (uuid, doc) => editPlaceList(/** @type {never} */ (actor), "setClass", { classKey: doc?.name ?? "", uuid, rarity: "rare" }),
    } });
    return;
  }
  if (!Object.hasOwn(KIND_DROPS, page)) return;
  bindSockets(element, { offer: {
    takes: (doc) => ["Actor", "Item"].includes(doc.documentName), refusal: loc("notAKind"),
    write: (uuid, doc) => editPlaceList(/** @type {never} */ (actor), "addOffer", { kind: KIND_DROPS[/** @type {keyof typeof KIND_DROPS} */ (page)], uuid, name: doc?.name ?? "" }),
  } });
}

/** @type {(sheet: Sheet, edit: string, args: object) => Promise<unknown>} write a field, drawn again as the place holds it where that is refused */
const kept = async (sheet, edit, args) => (await editPlaceList(sheet.actor, edit, args)) || sheet.render();

/**
 * Write what a field of a row now says. A number that is no dice and no dash is refused, and one that matches the
 * table's puts the kind back at the table.
 * @param {Sheet} sheet
 * @param {HTMLInputElement} field
 */
async function changeOffer(sheet, field) {
  const { actor } = sheet;
  const { key, id, classKey } = rowAt(field);
  if (classKey) {
    const book = classOffer(actor.system.market, classKey, true).book ?? "";
    await kept(sheet, "setClass", { classKey, rarity: field.value === book ? "" : field.value });
    return;
  }
  if (field.dataset["offerField"] === "wage") {
    await kept(sheet, "setOffer", { id, change: { wage: numOrNull(field.value) } });
    return;
  }
  const typed = field.value.trim();
  if (typed !== "" && !["-", "–"].includes(typed) && parseAvailability(typed) === null) {
    notifyGuidance("warn", loc("notDice", { text: typed }));
    sheet.render();
    return;
  }
  await kept(sheet, "setOffer", key ? { key, change: { number: typed === field.dataset["printed"] ? "" : typed } } : { id, change: { number: typed } });
}

/** @typedef {(name: string) => string | null} ValueOf */
/** The name typed for a new board. */
const namedIn = (/** @type {ValueOf} */ valueOf) => (valueOf("name") ?? "").trim();
/** Who the Judge puts up for hire. */
const someoneIn = (/** @type {ValueOf} */ valueOf) => ({ classKey: valueOf("classKey") ?? "", level: numOrNull(valueOf("level")), proficiencyName: valueOf("proficiencyName") ?? "", ranks: numOrNull(valueOf("ranks")) ?? 1 });

/** @type {Record<string, (this: Sheet, event: Event, target: HTMLElement) => Promise<void>>} */
export const HIRE_PAGE_ACTIONS = {
  async openBoard(_event, target) {
    await openHiringBoard(this.actor, target.dataset["board"]);
  },
  async closeBoard(_event, target) {
    refused(await onBoard(this.actor, "close", target.dataset["board"] ?? ""));
  },
  async toggleOffer(_event, target) {
    const { key, id } = rowAt(target);
    const change = { off: target.getAttribute("aria-pressed") === "true" };
    await editPlaceList(/** @type {never} */ (this.actor), "setOffer", key ? { key, change } : { id, change });
  },
  /** One of the two bows, or neither where the lit one is pressed. */
  async pickBow(_event, target) {
    const { key } = rowAt(target);
    await editPlaceList(/** @type {never} */ (this.actor), "pickBow", { key, bow: target.dataset["bow"], off: target.getAttribute("aria-pressed") === "true" });
  },
  async hideOffer(_event, target) {
    const { key, id, classKey } = rowAt(target);
    const hidden = target.getAttribute("aria-pressed") !== "true";
    await editPlaceList(/** @type {never} */ (this.actor), classKey ? "setClass" : "setOffer", classKey ? { classKey, hidden } : { ...(key ? { key } : { id }), change: { hidden } });
  },
  async dropOffer(_event, target) {
    const { id, classKey } = rowAt(target);
    await editPlaceList(/** @type {never} */ (this.actor), classKey ? "setClass" : "dropOffer", classKey ? { classKey, rarity: "" } : { id });
  },
  /** A board for somebody who plays no character: the Judge names it. */
  async addBoard() {
    if (!game.user.isGM) return;
    const name = await askBoard({
      title: board("forSomeoneElse"), content: fieldHtml({ name: "name", kind: "text", label: board("whose"), value: "", hint: board("whoseHint") }),
      read: namedIn, once: { icon: "fa-solid fa-check", label: board("open") }, cancel: true,
    });
    if (!name) return;
    const id = `judge.${foundry.utils.randomID()}`;
    if (!refused(await onBoard(this.actor, "open", id, { name }))) await openHiringBoard(this.actor, id);
  },
  /** The Judge puts somebody of a class, a level or a proficiency up for hire; what is left blank is rolled. */
  async placeSomeone() {
    if (!game.user.isGM) return;
    const classes = [...classRows(this).values()].sort((a, b) => a.name.localeCompare(b.name));
    const profs = searchedProficiencies(this);
    const pick = (/** @type {{uuid: string, name: string}[]} */ rows) => [{ value: "", label: board("rolled") }, ...rows.map(({ uuid, name }) => ({ value: name, label: name, uuid }))];
    const said = await askBoard({
      title: board("someoneForHire"),
      content: [
        fieldHtml({ name: "classKey", kind: "select", label: board("class"), value: "", options: pick(classes) }),
        fieldHtml({ name: "level", label: board("level"), value: "", hint: board("levelHint") }),
        fieldHtml({ name: "proficiencyName", kind: "select", label: board("proficiency"), value: "", options: pick(profs) }),
        fieldHtml({ name: "ranks", label: board("ranks"), value: 1 }),
      ].join(""),
      read: someoneIn,
      once: { icon: "fa-solid fa-user-plus", label: board("putUp") }, cancel: true,
    });
    if (!said) return;
    const byProficiency = said.classKey ? "henchmanByClassProficiency" : "henchmanByProficiency";
    const kind = said.proficiencyName ? byProficiency : "henchmanByClass";
    const spec = { kind, classKey: said.classKey, level: said.level, ...(said.proficiencyName ? { proficiencyName: said.proficiencyName, proficiencyRanks: said.ranks } : {}) };
    const made = /** @type {import("../henchmen/engine/boards.mjs").Answer & {placedName?: string}} */ (await createPosting(/** @type {never} */ (this.actor), spec, null, {}));
    if (!refused(made)) notifyGuidance("info", board("placed", { name: made.placedName ?? "?" }));
  },
};
