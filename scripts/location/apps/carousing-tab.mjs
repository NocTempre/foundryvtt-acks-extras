// @ts-check
/* global foundry, fromUuid, game */
/**
 * The Carousing and Lodging pages of a place: a menu of offers, one picked at a time, and the bar
 * under it that takes the picked one for the seat's character. A right click on an offer or on the
 * bar's button opens the figures first. In edit mode a Judge adds, links and changes the offers,
 * and sets what a menu is rolled on.
 */
import { LANG_PREFIX } from "../constants.mjs";
import { isShut } from "../fire/acts.mjs";
import { opensText } from "../fire/rebuild.mjs";
import { bankedRate, carouse, hiddenToward } from "../carousing.mjs";
import { byPrice, faceOf } from "../menus.mjs";
import { isFaction } from "../../factions/standing.mjs";
import { allFactions } from "../../lib/faction-kind.mjs";
import { pickEmployer } from "../../henchmen/apps/recruit-dialog.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { bindSockets, isRollTable, socketListView, socketView } from "../../lib/document-socket.mjs";
import { gpLabel } from "../../lib/figure-text.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { grey, isShut as isGreyed } from "../../lib/greyed.mjs";
import { itemWorthTrue } from "../../lib/item-worth.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { askBoard, asksBoard, mayEditThrows, rollAction } from "../../lib/throw-dialog.mjs";
import { escape as esc, makeLoc, numOrNull } from "../../lib/util.mjs";
import { isLocation } from "../../lib/place-kind.mjs";

/** @typedef {import("../carousing.mjs").Carousing} Carousing */
/** @typedef {import("../carousing.mjs").CarouseEvent} CarouseEvent */
/** @typedef {import("../carousing.mjs").CarouseAward} CarouseAward */
/** @typedef {import("../carousing.mjs").CarouseEdit} CarouseEdit */
/** @typedef {import("../carousing.mjs").CarousePlace} CarousePlace */
/** @typedef {import("../menus.mjs").MenuKey} MenuKey */
/** @typedef {{actor: CarousePlace, element: HTMLElement, editing: boolean, _prepareTabs: (group: string) => object}} Sheet */
/** @typedef {import("../../lib/document-socket.mjs").Linked} Linked */
/** @typedef {import("../../lib/document-socket.mjs").Choice} Choice */

const CAROUSING_PREFIX = `${LANG_PREFIX}.carousing`;
const loc = makeLoc(CAROUSING_PREFIX);
const LODGING_PREFIX = `${LANG_PREFIX}.lodging`;
const lodging = makeLoc(LODGING_PREFIX);
const FIRE_PREFIX = `${LANG_PREFIX}.fire`;
const fire = makeLoc(FIRE_PREFIX);

/** @type {Record<MenuKey, {words: typeof loc, icon: string, glyph: string}>} The words each menu has of its own, and the mark of an offer with no picture. */
const FACES = {
  carousing: { words: loc, icon: "fa-wine-glass", glyph: "fa-wine-glass" },
  lodging: { words: lodging, icon: "fa-bed", glyph: "fa-bed" },
};

/** The most offers that stand in one column; a longer menu takes as many as its width holds. */
const ONE_COLUMN = 8;

/** The pages of a menu in edit mode: its offers, and what follows the roll. */
export const MENU_PAGES = Object.freeze({ tabs: [{ id: "offers" }, { id: "after" }], initial: "offers", labelPrefix: "ACKS-LOCATION.carousing.page" });

const isPerson = (/** @type {Linked & {type?: string}} */ doc) => doc.documentName === "Actor" && !isLocation(doc) && !isFaction(doc);

/** @type {(docs: Iterable<{uuid: string, name: string, img?: string | null}>) => Choice[]} */
const listOf = (docs) => [...docs].map(({ uuid, name, img }) => ({ uuid, name, img: img ?? "" }));
const tables = () => listOf(game.tables);

/** What a menu is rolled on and what follows it, by the link each socket holds. */
const SOCKETS = /** @type {Record<string, {page: string, icon: string, legend: string, hint: string, caption?: string, takes: (doc: Linked) => boolean, choices: () => Choice[]}>} */ ({
  outcomeUuid: { page: "offers", icon: "fa-table-list", legend: "outcomeTable", hint: "dropTable", takes: isRollTable, choices: tables },
  benefitUuid: { page: "offers", icon: "fa-table-list", legend: "benefitTable", hint: "dropTable", takes: isRollTable, choices: tables },
  factionUuid: { page: "after", icon: "fa-users", legend: "faction", hint: "dropFaction", caption: "factionCaption", takes: isFaction, choices: () => listOf(allFactions()) },
  burnsUuid: { page: "after", icon: "fa-fire", legend: "burnsPlace", hint: "dropPlace", caption: "burnsCaption", takes: isLocation, choices: () => listOf(game.actors.filter(isLocation)) },
});

/** @type {WeakMap<Sheet, Partial<Record<MenuKey, string>>>} The offer picked on each menu of an open sheet. */
const picked = new WeakMap();

/** @type {(place: CarousePlace, menu: MenuKey) => Carousing} */
const stored = (place, menu) => /** @type {{system: Record<MenuKey, Carousing>}} */ (/** @type {unknown} */ (place.toObject())).system[menu];

/**
 * What a menu's page draws for this seat, or null where it draws none.
 * @param {Sheet} sheet
 * @param {MenuKey} menu
 */
export function menuView(sheet, menu) {
  const place = sheet.actor;
  const { events, awards, turns, ...links } = /** @type {Carousing & Record<string, string>} */ (stored(place, menu));
  const judge = game.user.isGM;
  if (!judge && !events.length) return null;
  const { words, icon, glyph } = FACES[menu];
  const editing = judge && sheet.editing;
  const rolled = Boolean(links.outcomeUuid);
  const list = { key: `${menu}Menu`, legend: words("menu"), icon };
  const faceless = events.filter(({ uuid }) => faceOf(uuid).wants).length;
  const rows = byPrice(events).map((row) => offerRow(row, { rolled, editing, glyph }));
  const sockets = Object.entries(SOCKETS).map(([key, { page, icon: mark, legend, hint, caption }]) => ({ page, view: socketView({ key: `${menu}.${key}`, icon: mark, legend: loc(legend), hint: loc(hint), caption: caption ? loc(caption) : "", listed: true, uuid: links[key] ?? "" }) }));
  const on = (/** @type {string} */ page) => sockets.flatMap(({ page: own, view }) => (own === page ? [view] : []));
  return {
    menu,
    count: events.length,
    editing,
    rolled,
    many: events.length > ONE_COLUMN,
    shut: shutText(place, judge),
    pressLabel: words("press"),
    pressTip: words(rolled ? "pressTip" : "payTip"),
    nothing: words("pick"),
    list: editing
      ? { ...socketListView({ ...list, hint: loc("dropOffer"), editable: true, makeLabel: loc("add"), rows: [] }), rows, note: faceless ? loc("wantsFace", { n: faceless }) : "" }
      : { ...list, pick: true, rows, empty: !rows.length, emptyText: loc("empty") },
    edit: editing && { pages: sheet._prepareTabs(`${menu}Pages`), turns, awards, tables: on("offers"), after: on("after") },
  };
}

/**
 * One offer as a row of the menu: a radio in play, and in edit mode a link that opens what it is about.
 * @param {CarouseEvent} offer
 * @param {{rolled: boolean, editing: boolean, glyph: string}} how
 */
function offerRow({ id, name, cost, bonus, uuid }, { rolled, editing, glyph }) {
  const { img } = faceOf(uuid);
  const chips = [{ text: gpLabel(cost), tip: loc("costTip") }, ...(rolled ? [{ text: signed(bonus), tip: loc("bonusTip") }] : [])];
  const row = { uuid: id, name, nameTip: name, img, glyph: img ? "" : glyph, kind: "offer", chips };
  if (!editing) return { ...row, pick: true, radioName: "acks-extras-offer", locked: true };
  return {
    ...row, uuid: uuid || id, openAction: uuid ? "socketOpen" : "",
    editAction: "editOffer", editKey: id, editLabel: loc("edit", { name }), removeAction: "socketClear", removeLabel: loc("removeTip", { name }), deletes: true,
  };
}

/**
 * Why nobody can take an offer here now, "" where one can.
 * @param {CarousePlace} place
 * @param {boolean} judge
 */
function shutText(place, judge) {
  if (!isShut(place)) return "";
  // A player is told that it is shut, never until when.
  if (!judge) return fire("shutTip");
  const date = opensText(place);
  return fire(date ? "shutUntil" : "shut", { date });
}

/** @type {(target: Element) => MenuKey} The menu whose page an element stands on. */
const menuAt = (target) => (/** @type {HTMLElement | null} */ (target.closest("[data-menu]"))?.dataset["menu"] === "lodging" ? "lodging" : "carousing");

/** @type {(place: CarousePlace, menu: MenuKey, patch: Partial<Carousing>) => unknown} */
const write = (place, menu, patch) => place.update(/** @type {Actor.UpdateData} */ (/** @type {unknown} */ ({ system: { [menu]: patch } })));

/** @type {(place: CarousePlace, menu: MenuKey, change: (offers: CarouseEvent[]) => CarouseEvent[]) => unknown} */
const writeOffers = (place, menu, change) => write(place, menu, { events: change(stored(place, menu).events) });

/** @type {(place: CarousePlace, menu: MenuKey, change: (awards: CarouseAward[]) => CarouseAward[]) => unknown} */
const writeAwards = (place, menu, change) => write(place, menu, { awards: change(stored(place, menu).awards) });

/** @param {HTMLElement} target */
const awardIdIn = (target) => /** @type {HTMLElement | null} */ (target.closest("[data-award-id]"))?.dataset["awardId"] ?? "";

/**
 * Write one box: a field of an award, or of the menu itself.
 * @param {CarousePlace} place
 * @param {HTMLInputElement} box
 */
function writeBox(place, box) {
  const patch = { [box.dataset["carousingField"] ?? ""]: box.type === "checkbox" ? box.checked : (numOrNull(box.value) ?? 0) };
  const [menu, awardId] = [menuAt(box), awardIdIn(box)];
  return awardId ? writeAwards(place, menu, (awards) => awards.map((row) => (row.id === awardId ? { ...row, ...patch } : row))) : write(place, menu, patch);
}

/** @type {(name: string, uuid?: string, cost?: number) => CarouseEvent} */
const newOffer = (name, uuid = "", cost = 0) => ({ id: foundry.utils.randomID(), name, cost, bonus: 0, uuid });

/** @type {(doc: Partial<Linked> | null) => {name: string, cost: number}} What a person or an item gives an offer of its own: its name, and an item's price. */
const givenBy = (doc) => ({
  name: doc?.name ?? "",
  cost: doc?.documentName === "Item" ? (itemWorthTrue(/** @type {Item.Implementation} */ (/** @type {unknown} */ (doc))) ?? 0) : 0,
});

/**
 * Take a person or an item: onto the offer it is dropped on, else as an offer of its own, an item at its price.
 * On an offer, its name and price replace those the thing before it gave; one that differs from what
 * that thing gives, or stands on an offer that was about nothing, was typed and stays.
 * @param {CarousePlace} place
 * @param {MenuKey} menu
 * @param {Partial<Linked>} doc
 * @param {number} at the row dropped on, -1 for none
 */
async function takeAbout(place, menu, doc, at) {
  const { uuid = "" } = doc;
  const { name, cost } = givenBy(doc);
  const onto = byPrice(stored(place, menu).events)[at];
  if (onto) {
    const was = onto.uuid ? /** @type {Linked | null} */ (/** @type {unknown} */ (await fromUuid(/** @type {`Actor.${string}`} */ (onto.uuid)))) : null;
    const gave = was && givenBy(was);
    const now = (/** @type {CarouseEvent} */ row) => ({ ...row, uuid, name: row.name === gave?.name ? name : row.name, cost: row.cost === gave?.cost ? cost : row.cost });
    return writeOffers(place, menu, (offers) => offers.map((row) => (row.id === onto.id ? now(row) : row)));
  }
  return writeOffers(place, menu, (offers) => [...offers, newOffer(name, uuid, cost)]);
}

/**
 * What an offer says of itself, typed on a board: its name, its price and its bonus.
 * @param {CarouseEvent} offer
 * @returns {Promise<CarouseEvent | null>}
 */
async function askOffer(offer) {
  const field = (/** @type {string} */ name, /** @type {string} */ label, /** @type {string} */ type, /** @type {string | number} */ value) => `<div class="form-group"><label>${esc(label)} <input type="${type}" name="${name}"${type === "number" ? ' step="any"' : ""} value="${esc(value)}"></label></div>`;
  return askBoard({
    title: loc("offerTitle"),
    content: [field("name", loc("event"), "text", offer.name), field("cost", loc("cost"), "number", offer.cost), field("bonus", loc("bonus"), "number", offer.bonus)].join(""),
    read: (valueOf) => ({ ...offer, name: [valueOf("name")?.trim(), offer.name].find(Boolean) ?? "", cost: Math.max(0, numOrNull(valueOf("cost")) ?? 0), bonus: Math.round(numOrNull(valueOf("bonus")) ?? 0) }),
    once: { icon: "fa-solid fa-floppy-disk", label: loc("keep") },
    cancel: true,
  });
}

/**
 * Take an offer off the menu, once the Judge says so: its name and figures go with it.
 * @param {CarousePlace} place
 * @param {MenuKey} menu
 * @param {number} at
 */
async function removeOffer(place, menu, at) {
  const row = byPrice(stored(place, menu).events)[at];
  if (row && (await confirmDelete({ text: loc("remove", { name: row.name }) }))) await writeOffers(place, menu, (offers) => offers.filter(({ id }) => id !== row.id));
}

/**
 * Make an offer nothing stands for, as typed.
 * @param {CarousePlace} place
 * @param {MenuKey} menu
 */
async function makeOffer(place, menu) {
  const offer = await askOffer(newOffer(loc("newEvent", { n: stored(place, menu).events.length + 1 })));
  if (offer) await writeOffers(place, menu, (offers) => [...offers, offer]);
  return null;
}

/**
 * Wire a menu's list and sockets in edit mode.
 * @param {Sheet} sheet
 * @param {MenuKey} menu
 */
function bindEditing({ actor: place, element }, menu) {
  bindSockets(element, {
    [`${menu}Menu`]: {
      takes: (doc) => doc.documentName === "Item" || isPerson(doc), refusal: loc("dropOffer"),
      write: (_uuid, doc, at) => doc && takeAbout(place, menu, doc, at),
      remove: (at) => removeOffer(place, menu, at),
      make: () => makeOffer(place, menu),
    },
    ...Object.fromEntries(Object.entries(SOCKETS).map(([key, { hint, takes, choices }]) => [`${menu}.${key}`, { takes, choices, refusal: loc(hint), write: (/** @type {string} */ uuid) => write(place, menu, { [key]: uuid }) }])),
  });
}

/**
 * Stand the page on the offer picked: its row marked, and its name and figures on the bar.
 * @param {Sheet} sheet
 * @param {HTMLElement} page
 */
function showPicked(sheet, page) {
  const menu = menuAt(page);
  const { events, outcomeUuid } = stored(sheet.actor, menu);
  const offer = events.find(({ id }) => id === picked.get(sheet)?.[menu]);
  for (const radio of /** @type {NodeListOf<HTMLInputElement>} */ (page.querySelectorAll('input[type="radio"]'))) {
    radio.checked = radio.value === offer?.id;
    radio.closest("li")?.classList.toggle("is-used", radio.checked);
  }
  const name = page.querySelector("[data-offer-name]");
  const line = page.querySelector("[data-offer-line]");
  const button = /** @type {HTMLElement | null} */ (page.querySelector("[data-offer-press]"));
  if (!name || !line || !button) return;
  name.textContent = offer?.name ?? FACES[menu].words("pick");
  line.textContent = offer ? loc(outcomeUuid ? "lineRolled" : "line", { cost: gpLabel(offer.cost), bonus: signed(offer.bonus) }) : "";
  const { words } = FACES[menu];
  grey(button, offer ? shutText(sheet.actor, game.user.isGM) : words("pick"), words(outcomeUuid ? "pressTip" : "payTip"));
}

/**
 * Wire one menu's page.
 * @param {Sheet} sheet
 * @param {HTMLElement} page
 */
function bindMenu(sheet, page) {
  const menu = menuAt(page);
  if (game.user.isGM && sheet.editing) bindEditing(sheet, menu);
  const pick = (/** @type {HTMLElement} */ row) => {
    picked.set(sheet, { ...picked.get(sheet), [menu]: row.dataset["uuid"] ?? "" });
    showPicked(sheet, page);
  };
  for (const row of /** @type {NodeListOf<HTMLElement>} */ (page.querySelectorAll('li[data-kind="offer"]:has(input[type="radio"])'))) {
    row.addEventListener("change", (event) => {
      event.stopPropagation();
      pick(row);
    });
    row.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      pick(row);
      press(sheet, page, event).catch(console.error);
    });
  }
  showPicked(sheet, page);
}

/**
 * Wire the menus' pages, whose fields write by their own listener.
 * @param {Sheet} sheet
 */
export function bindMenus(sheet) {
  for (const page of /** @type {NodeListOf<HTMLElement>} */ (sheet.element.querySelectorAll(".acks-extras-menu[data-menu]"))) bindMenu(sheet, page);
  for (const box of /** @type {NodeListOf<HTMLInputElement>} */ (sheet.element.querySelectorAll("[data-carousing-field]"))) {
    box.addEventListener("change", (event) => {
      event.stopPropagation();
      Promise.resolve(writeBox(sheet.actor, box)).catch(console.error);
    });
  }
}

/**
 * The figures of one offer, changed on the board. A Judge alone sees the hidden standing, the share
 * banked and the experience gained, and may save the offer's own figures; a menu that is not rolled
 * for has none of the roll's.
 * @param {CarousePlace} place
 * @param {MenuKey} menu
 * @param {CarouseEvent} row
 * @param {Actor.Stored} actor
 * @returns {Promise<CarouseEdit | null>}
 */
async function askFigures(place, menu, row, actor) {
  const judge = game.user.isGM;
  const offers = stored(place, menu);
  const rolled = Boolean(offers.outcomeUuid);
  /** @type {Partial<Record<keyof CarouseEdit, number | null>>} */
  const given = { cost: row.cost };
  if (rolled) given.bonus = row.bonus;
  if (judge && rolled) given.hidden = (await hiddenToward(offers, actor, menu)).hidden;
  if (judge) given.rate = rolled ? /** @type {number | null | undefined} */ (await bankedRate()) ?? null : null;
  if (judge && rolled) given.xp = null;
  const fields = /** @type {Exclude<keyof CarouseEdit, "open">[]} */ (Object.keys(given));
  return askBoard({
    title: loc("boardTitle", { event: row.name, name: actor.name }),
    content: fields.map((key) => `<div class="form-group"><label>${esc(loc(`board.${key}`))} <input type="number" name="${key}" step="${key === "cost" ? "any" : "1"}" value="${esc(given[key] ?? "")}"></label></div>`).join(""),
    read: (valueOf) => /** @type {CarouseEdit} */ (Object.fromEntries(fields.flatMap((key) => {
      const typed = numOrNull(valueOf(key));
      return typed === null ? [] : [[key, typed]];
    }))),
    save: judge ? async ({ cost = row.cost, bonus = row.bonus }) => {
      await writeOffers(place, menu, (events) => events.map((e) => (e.id === row.id ? { ...e, cost, bonus } : e)));
    } : null,
    ...(rolled ? {} : { once: { icon: "fa-solid fa-coins", label: loc("payOnce") } }),
  });
}

/**
 * Take the offer picked, for the seat's character.
 * @param {Sheet} sheet
 * @param {HTMLElement} target
 * @param {Event} event
 */
async function press(sheet, target, event) {
  const { actor: place } = sheet;
  const menu = menuAt(target);
  const { words } = FACES[menu];
  const row = stored(place, menu).events.find(({ id }) => id === picked.get(sheet)?.[menu]);
  if (!row) {
    notifyGuidance("warn", words("pick"));
    return;
  }
  const board = asksBoard(event) && mayEditThrows(game.user);
  if (isShut(place) && !(board && game.user.isGM)) {
    notifyGuidance("warn", shutText(place, game.user.isGM));
    return;
  }
  const chosen = /** @type {unknown} */ (await pickEmployer(null, { title: words("who"), label: loc("whoLabel") }));
  const actor = /** @type {Actor.Stored | null} */ (chosen);
  if (!actor) {
    notifyGuidance("warn", words("noCharacter"));
    return;
  }
  const edit = board ? await askFigures(place, menu, row, actor) : {};
  if (edit) await carouse({ placeUuid: place.uuid, menu, eventId: row.id, actorUuid: actor.uuid, edit: { ...edit, open: board } });
}

/**
 * A press for a Judge's seat.
 * @param {(place: CarousePlace, target: HTMLElement) => unknown} act
 * @returns {(this: Sheet, event: Event, target: HTMLElement) => Promise<void>}
 */
const judges = (act) => async function pressed(_event, target) {
  if (game.user.isGM) await act(this.actor, target);
};

const take = () => rollAction(/** @type {(this: Sheet, event: Event, target: HTMLElement) => Promise<void>} */ (async function pressed(event, target) {
  if (!isGreyed(event, target)) await press(this, target, event);
}));

/** The pages' presses, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const CAROUSING_ACTIONS = {
  carouse: take(),
  payOffer: take(),
  editOffer: judges(async (place, target) => {
    const menu = menuAt(target);
    const row = stored(place, menu).events.find(({ id }) => id === target.dataset["key"]);
    const offer = row && (await askOffer(row));
    if (offer) await writeOffers(place, menu, (offers) => offers.map((one) => (one.id === offer.id ? offer : one)));
  }),
  addCarousingAward: judges((place, target) => writeAwards(place, menuAt(target), (awards) => [...awards, { id: foundry.utils.randomID(), total: Math.max(0, ...awards.map((row) => row.total)) + 1, xp: 0, burns: false, standing: 0 }])),
  removeCarousingAward: judges(async (place, target) => {
    const menu = menuAt(target);
    const row = stored(place, menu).awards.find((award) => award.id === awardIdIn(target));
    if (row && (await confirmDelete({ text: loc("removeAward", { total: row.total }) }))) await writeAwards(place, menu, (awards) => awards.filter((award) => award.id !== row.id));
  }),
};
