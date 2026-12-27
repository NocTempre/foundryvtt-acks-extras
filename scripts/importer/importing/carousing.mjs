// @ts-check
/* global game, CONST, Item, foundry */
/**
 * A book's carousing and lodging: the menu onto its places, the deeds onto the body they
 * move, and the luck token its benefit tables give. It fills what is empty and
 * leaves what a Judge set, and runs once the places, bodies and tables stand.
 */
import { LANG_PREFIX, MODULE_ID } from "../constants.mjs";
import { FLAG_LUCK, FLAG_TEMPLATE_PART } from "../../lib/constants.mjs";
import { secretBlock } from "../../lib/secrets.mjs";
import { bookText } from "../prose.mjs";
import * as carousingRecords from "../transforms/carousing-records.mjs";
import { figureOf } from "../transforms/games-records.mjs";
import { capital, numberAt, spanAt, timeAt } from "../transforms/unrest-records.mjs";
import { listed, pressedNode } from "./entry-import.mjs";
import { passagesOf } from "./games.mjs";
import { deedsLeft, secretsPatch } from "./place-secrets.mjs";
import { cookbookEntry, data, stampForEntry } from "./state.mjs";
import { PLACE_GOOD, claimImport, createDoc, importedActor, importedItem, placeGoodHeld, targetFolder } from "./target.mjs";

/** @typedef {{outcome?: string, benefit?: string, faction?: string, turns?: boolean, burns?: string, people?: Record<string, string>}} CarousingRow the ids a place's row links; `burns` is the place its fires burn, `people` who each offer is about, by its printed row */
/** @typedef {{entry: string, roll: At, on: At, weeks: At, cause: string, blame: string, before: string, after: string, building?: Building}} FireRow where a place's fires are printed, and the ids of their tables */
/** @typedef {{structure: string, stories: [number, number]}} Building the cookbook id of the structure a place is built as, and how many stories the place has to that structure's */
/** @typedef {import("../transforms/unrest-records.mjs").At} At */
/** @typedef {{cite?: string, award?: number, burns?: number[], standing?: Record<string, number>, carousing?: CarousingRow, lodging?: CarousingRow, fire?: FireRow, acts?: Record<string, string>, stands?: Record<string, string>, offers?: Record<string, string>, tracker?: import("./place-secrets.mjs").TrackerRow, secrets?: import("./place-secrets.mjs").SecretsRow, organisation?: {joining?: {table?: string}}, fields?: Record<string, unknown>}} Row */
/** @typedef {{uuid: string}} Linked */
/** @typedef {{system: Record<string, Record<string, unknown>|unknown[]>, update: (data: object) => Promise<unknown>}} Written */

const SPEC = Object.freeze({ label: "carousing", noun: "carousing menu or list of deeds", serves: carousingRecords.serves, node: carousingRecords.nodeOf });

/** @param {string} bookId */
const rowsOfBook = (bookId) => Object.entries(/** @type {Map<string, {entries?: Record<string, Row>}>} */ (data.books).get(bookId)?.entries ?? {});

/**
 * @param {string} id
 * @returns {Promise<import("../transforms/carousing-records.mjs").Columns>}
 */
async function read(id) {
  const { node } = /** @type {{node: {fields: object}|null}} */ (await pressedNode(id, SPEC));
  return node?.fields ?? {};
}

/** @param {string} id */
const heldActor = async (id) => /** @type {(Written & Linked)|null} */ (/** @type {unknown} */ (await importedActor(id, { copies: false })));

/**
 * The experience a benefit table's row says it gives, from the character its `award` names; undefined where it names none.
 * @param {string} benefit the table's cookbook id
 */
async function awardsOf(benefit) {
  const { award, burns, standing } = /** @type {Row} */ (/** @type {{entry?: object}|null} */ (cookbookEntry(benefit))?.entry ?? {});
  return award === undefined ? undefined : carousingRecords.awardsOf(await read(benefit), award, { burns, standing }).map((row) => ({ id: foundry.utils.randomID(), ...row }));
}

/**
 * The offers an entry prints, each linked to the person it is about, where they are in the world.
 * @param {string} id
 * @param {Record<string, string>} [people]
 */
async function offersOf(id, people) {
  const printed = carousingRecords.menuOf(await read(id), people);
  return Promise.all(printed.map(async ({ about, ...offer }) => {
    const person = about ? await heldActor(about) : null;
    return { id: foundry.utils.randomID(), ...offer, uuid: person?.uuid ?? "" };
  }));
}

/**
 * Fill one of a place's two menus and its links.
 * @param {string} id
 * @param {"carousing" | "lodging"} menu the field the menu is held in
 * @param {CarousingRow} row
 * @param {(id: string) => Promise<Linked|null>} tableOf
 */
async function fillPlace(id, menu, { outcome = "", benefit = "", faction = "", turns = false, burns = "", people }, tableOf) {
  const place = await heldActor(id);
  if (!place) return;
  const held = /** @type {{events?: unknown[], awards?: unknown[], outcomeUuid?: string, benefitUuid?: string, factionUuid?: string, burnsUuid?: string}} */ (place.system[menu] ?? {});
  /** @type {Record<string, unknown>} */
  const patch = {};
  if (!held.events?.length) {
    const events = await offersOf(id, people);
    if (events.length) Object.assign(patch, { events, turns });
  }
  if (!held.awards?.length) patch["awards"] = await awardsOf(benefit);
  const links = /** @type {[keyof typeof held, string, typeof tableOf][]} */ ([["outcomeUuid", outcome, tableOf], ["benefitUuid", benefit, tableOf], ["factionUuid", faction, heldActor], ["burnsUuid", burns, heldActor]]);
  for (const [key, linked, find] of links) if (linked && !held[key]) patch[key] = (await find(linked))?.uuid;
  const found = Object.entries(patch).filter(([, value]) => value !== undefined);
  const filled = Object.fromEntries(found);
  if (found.length) await place.update({ system: menu === "lodging" ? { lodging: filled } : { carousing: filled } });
}

/**
 * The structure a place is rebuilt as, and what that takes: its own cost for each of its stories, as many as the place has.
 * @param {Building | undefined} building
 * @returns {Promise<Record<string, unknown>>}
 */
async function rebuiltAs(building) {
  const structure = building && /** @type {{uuid: string, system: {costGp?: number|null}}|null} */ (/** @type {unknown} */ (await importedItem(building.structure)));
  if (!structure) return {};
  const [has, of] = building.stories;
  const { costGp } = structure.system;
  return { buildingUuid: structure.uuid, cost: costGp ? Math.round((costGp * has) / of) : null };
}

/**
 * Fill what a place's fires are thrown and read on, each part only where it is blank.
 * @param {string} id
 * @param {FireRow} row
 * @param {(id: string) => Promise<Linked|null>} tableOf
 */
async function fillFire(id, { entry, roll, on, weeks, building, ...tables }, tableOf) {
  const place = await heldActor(id);
  if (!place) return;
  const held = /** @type {Record<string, unknown>} */ (place.system["fire"] ?? {});
  const paras = await passagesOf(entry, "description");
  /** @type {Record<string, unknown>} */
  const printed = { roll: timeAt(paras, roll), on: figureOf(timeAt(paras, on)), weeks: numberAt(paras, weeks) };
  Object.assign(printed, await rebuiltAs(building));
  for (const [key, table] of Object.entries(tables)) printed[`${key}Uuid`] = (await tableOf(table))?.uuid;
  const found = Object.entries(printed).filter(([key, value]) => (held[key] ?? "") === "" && (value ?? "") !== "");
  if (found.length) await place.update({ system: { fire: Object.fromEntries(found) } });
}

/** The words of a phrase, the first with a capital. */
const phraseOf = async (/** @type {import("./place-secrets.mjs").Phrase} */ { entry, ...span }) => capital(spanAt(await passagesOf(entry, "description"), span));

/**
 * Fill the list of deeds a body is watched for, and what its page is called.
 * @param {string} id
 * @param {Row} row
 */
async function fillDeeds(id, { acts, offers, tracker }) {
  const body = await heldActor(id);
  if (!body) return;
  const { deeds: held = [], trackerLabel, trackerCite } = /** @type {{deeds?: import("./place-secrets.mjs").Deed[], trackerLabel?: string, trackerCite?: string}} */ (/** @type {unknown} */ (body.system));
  const deeds = deedsLeft(held, carousingRecords.deedsOf(await read(id), acts, offers));
  const patch = {
    ...(deeds && { deeds }),
    ...(tracker && !trackerLabel && { trackerLabel: await phraseOf(tracker.label) }),
    ...(tracker && !trackerCite && { trackerCite: tracker.cite }),
  };
  if (Object.keys(patch).length) await body.update({ system: patch });
}

/**
 * Fill who of a place wakes again and where, and its hidden ways out.
 * @param {string} id
 * @param {import("./place-secrets.mjs").SecretsRow} stated
 */
async function fillSecrets(id, stated) {
  const place = await heldActor(id);
  const find = async (/** @type {string} */ of) => /** @type {{uuid: string, name: string}|null} */ (/** @type {unknown} */ (await heldActor(of)));
  const patch = place ? await secretsPatch(place.system, stated, { find, say: phraseOf }) : {};
  if (place && Object.keys(patch).length) await place.update({ system: patch });
}

/**
 * Link the rows of a table to whom they stand for, or to the table that says who, beside what they read. A row that hands something out already keeps it.
 * @param {string} id
 * @param {Record<string, string>} stands the cookbook id of the person or table, by the first number of the row
 * @param {(id: string) => Promise<Linked|null>} tableOf
 */
async function fillStands(id, stands, tableOf) {
  const table = /** @type {{results: Iterable<TableRow>, createEmbeddedDocuments: (type: string, data: object[]) => Promise<unknown>}|null} */ (/** @type {unknown} */ (await tableOf(id)));
  const rows = [...(table?.results ?? [])];
  const links = await Promise.all(Object.entries(stands).map(async ([from, of]) => {
    const range = rows.find((row) => row.range[0] === Number(from))?.range;
    if (!range || rows.some((row) => row.documentUuid && row.range[0] === range[0])) return [];
    const doc = /** @type {{uuid: string, name: string, img: string}|null} */ (/** @type {unknown} */ ((await heldActor(of)) ?? (await tableOf(of))));
    return doc ? [{ type: CONST.TABLE_RESULT_TYPES.DOCUMENT, name: doc.name, img: doc.img, documentUuid: doc.uuid, range: [...range] }] : [];
  }));
  if (table && links.flat().length) await table.createEmbeddedDocuments("TableResult", links.flat());
}

/**
 * Link the table a body's outcomes are read off, where its joining names none.
 * @param {string} id
 * @param {string} table
 * @param {(id: string) => Promise<Linked|null>} tableOf
 */
async function fillOutcomes(id, table, tableOf) {
  const body = await heldActor(id);
  const { tableUuid = "", outcomes = [] } = /** @type {{tableUuid?: string, outcomes?: unknown[]}} */ (body?.system["joining"] ?? {});
  const found = body && !tableUuid && outcomes.length ? await tableOf(table) : null;
  if (body && found) await body.update({ system: { joining: { tableUuid: found.uuid } } });
}

/**
 * Fill every menu and list of deeds a book prints, and link the tables its bodies are joined by.
 * @param {string} bookId
 * @param {(id: string) => Promise<Linked|null>} tableOf the imported table of a cookbook id
 */
export async function fillCarousing(bookId, tableOf) {
  for (const [id, row] of rowsOfBook(bookId)) {
    const { carousing, lodging, fire, organisation, fields, stands, secrets } = row;
    const table = organisation?.joining?.table;
    const deeds = Boolean(fields?.["deeds.value"]);
    if (table) await fillOutcomes(id, table, tableOf);
    if (stands) await fillStands(id, stands, tableOf);
    // Asked first, since `listed` reports the entry of any other book.
    if (!(carousing || lodging || deeds) || !listed(SPEC, id)) continue;
    if (carousing) await fillPlace(id, "carousing", carousing, tableOf);
    if (lodging) await fillPlace(id, "lodging", lodging, tableOf);
    if (fire) await fillFire(id, fire, tableOf);
    if (secrets) await fillSecrets(id, secrets);
    if (deeds) await fillDeeds(id, row);
  }
}

/**
 * The book's luck token, made once however many tables give it.
 * @param {string} bookId
 * @param {string} cite
 */
async function luckToken(bookId, cite) {
  const id = `${bookId}.luckToken`;
  const build = async () => {
    const name = game.i18n.localize(`${LANG_PREFIX}.ui.luckToken`);
    const before = await placeGoodHeld(id, name);
    if (before) return before;
    const folder = /** @type {{id: string}|null} */ (await targetFolder("Item", bookId, "Treasure"));
    /** @type {unknown} */
    const cookbook = stampForEntry({}, { id, cite, book: bookId, kind: "kind.adventureItem" });
    /** @type {unknown} */
    const made = await createDoc(Item, {
      name,
      img: "icons/magic/symbols/clover-luck-white-green.webp",
      type: "item",
      folder: folder?.id ?? null,
      system: { description: bookText([], cite, { id, book: bookId }), subtype: "item", quantity: 1, cost: 0, weight: 0 },
      flags: { [MODULE_ID]: { cookbook, [FLAG_LUCK]: true, [FLAG_TEMPLATE_PART]: { kind: PLACE_GOOD, key: id, name } } },
    });
    return /** @type {object|null} */ (made);
  };
  /** @type {unknown} */
  const token = await claimImport(id, build);
  return /** @type {{uuid: string, name: string, img: string}|null} */ (token);
}

/** @typedef {{type: string, text?: string, name?: string, img?: string, documentUuid?: string, range: [number, number]}} TableRow */

/**
 * A table's rows as a carouse reads them: what follows the character a total's `judge` names is a Secret, for the
 * Judge's card alone, and each total `luck` names gives a luck token as well.
 * @param {string} bookId
 * @param {string} id the table's cookbook id
 * @param {{cite?: string, luck?: number[], judge?: Record<string, number>}} entry
 * @param {TableRow[]} rows
 * @returns {Promise<TableRow[]>}
 */
export async function carousingRows(bookId, id, { cite = "", luck = [], judge = {} }, rows) {
  const told = rows.map((row) => {
    const from = judge[row.range[0]];
    if (from === undefined || !row.text) return row;
    return { ...row, text: `${row.text.slice(0, from)}${secretBlock(`secret-${id.replaceAll(".", "-")}-${row.range[0]}`, row.text.slice(from))}` };
  });
  const token = luck.length ? await luckToken(bookId, cite) : null;
  if (!token) return told;
  const { uuid, name, img } = token;
  return [...told, ...luck.map((at) => /** @type {TableRow} */ ({ type: CONST.TABLE_RESULT_TYPES.DOCUMENT, name, img, documentUuid: uuid, range: [at, at] }))];
}
