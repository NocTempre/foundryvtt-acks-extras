// @ts-check
/* global game, CONST, Item, foundry */
/**
 * A book's carousing: the menu onto its places, the deeds onto the body they
 * move, and the luck token its benefit tables give. It fills what is empty and
 * leaves what a Judge set, and runs once the places, bodies and tables stand.
 */
import { LANG_PREFIX, MODULE_ID } from "../constants.mjs";
import { FLAG_LUCK, FLAG_TEMPLATE_PART } from "../../lib/constants.mjs";
import { secretBlock } from "../../lib/secrets.mjs";
import { bookText } from "../prose.mjs";
import * as carousingRecords from "../transforms/carousing-records.mjs";
import { listed, pressedNode } from "./entry-import.mjs";
import { cookbookEntry, data, stampForEntry } from "./state.mjs";
import { claimImport, createDoc, importedActor, targetFolder } from "./target.mjs";

/** @typedef {{outcome?: string, benefit?: string, faction?: string, turns?: boolean}} CarousingRow the ids a place's row links */
/** @typedef {{cite?: string, award?: number, carousing?: CarousingRow, organisation?: {joining?: {table?: string}}, fields?: Record<string, unknown>}} Row */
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
  const { award } = /** @type {Row} */ (cookbookEntry(benefit) ?? {});
  return award === undefined ? undefined : carousingRecords.awardsOf(await read(benefit), award).map((row) => ({ id: foundry.utils.randomID(), ...row }));
}

/**
 * Fill a place's menu and links.
 * @param {string} id
 * @param {CarousingRow} row
 * @param {(id: string) => Promise<Linked|null>} tableOf
 */
async function fillPlace(id, { outcome = "", benefit = "", faction = "", turns = false }, tableOf) {
  const place = await heldActor(id);
  if (!place) return;
  const held = /** @type {{events?: unknown[], awards?: unknown[], outcomeUuid?: string, benefitUuid?: string, factionUuid?: string}} */ (place.system["carousing"] ?? {});
  /** @type {Record<string, unknown>} */
  const patch = {};
  if (!held.events?.length) {
    const events = carousingRecords.menuOf(await read(id)).map((event) => ({ id: foundry.utils.randomID(), ...event }));
    if (events.length) Object.assign(patch, { events, turns });
  }
  if (!held.awards?.length) patch["awards"] = await awardsOf(benefit);
  if (!held.outcomeUuid) patch["outcomeUuid"] = (await tableOf(outcome))?.uuid;
  if (!held.benefitUuid) patch["benefitUuid"] = (await tableOf(benefit))?.uuid;
  if (!held.factionUuid && faction) patch["factionUuid"] = (await heldActor(faction))?.uuid;
  const found = Object.entries(patch).filter(([, value]) => value !== undefined);
  if (found.length) await place.update({ system: { carousing: Object.fromEntries(found) } });
}

/**
 * Fill the list of deeds a body is watched for.
 * @param {string} id
 */
async function fillDeeds(id) {
  const body = await heldActor(id);
  if (!body || /** @type {unknown[]} */ (body.system["deeds"] ?? []).length) return;
  const deeds = carousingRecords.deedsOf(await read(id));
  if (deeds.length) await body.update({ "system.deeds": deeds });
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
  for (const [id, { carousing, organisation, fields }] of rowsOfBook(bookId)) {
    const table = organisation?.joining?.table;
    const deeds = Boolean(fields?.["deeds.value"]);
    if (table) await fillOutcomes(id, table, tableOf);
    // Asked first, since `listed` reports the entry of any other book.
    if (!(carousing || deeds) || !listed(SPEC, id)) continue;
    if (carousing) await fillPlace(id, carousing, tableOf);
    if (deeds) await fillDeeds(id);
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
    const folder = /** @type {{id: string}|null} */ (await targetFolder("Item", bookId, "Treasure"));
    /** @type {unknown} */
    const cookbook = stampForEntry({}, { id, cite, book: bookId, kind: "kind.adventureItem" });
    /** @type {unknown} */
    const made = await createDoc(Item, {
      name: game.i18n.localize(`${LANG_PREFIX}.ui.luckToken`),
      img: "icons/magic/symbols/clover-luck-white-green.webp",
      type: "item",
      folder: folder?.id ?? null,
      system: { description: bookText([], cite, { id, book: bookId }), subtype: "item", quantity: 1, cost: 0, weight: 0 },
      flags: { [MODULE_ID]: { cookbook, [FLAG_LUCK]: true, [FLAG_TEMPLATE_PART]: { kind: "placeGood", key: id } } },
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
