// @ts-check
/* global foundry, game, getDocumentClass */
/**
 * What a starting template's window and its class's page draw: each row as the
 * character sheet's gear row, the places a thing starts worn, and the load the
 * lot adds up to.
 */
import { LANG_PREFIX } from "./constants.mjs";
import { intBonusPicks } from "./chargen-values.mjs";
import { pathGroups } from "./paths.mjs";
import { TEMPLATE_SLOTS, bonusNeeded, extraCount, kindOf, kitOf, loadUuids, looseCount } from "./starting-templates.mjs";
import { WEAR_ICONS } from "../equipment/config.mjs";
import { wearLabel as wearWord } from "../equipment/wear.mjs";
import { handsOf } from "../equipment/weapon-sets.mjs";
import { describedGoods } from "../lib/bundles.mjs";
import { stoneLabel } from "../lib/figure-text.mjs";
import { bridgeHands, loadBar } from "../lib/frame-model.mjs";
import { encumbering6, wearableSlotsOf } from "../lib/item-model.mjs";
import { nameSides } from "../lib/name-match.mjs";
import { makeLoc } from "../lib/util.mjs";
import { ACTOR_TYPE, ITEM_TYPE, SLOT } from "../lib/vocab.mjs";

/** @typedef {import("./starting-templates.mjs").Bundle} Bundle */
/** @typedef {import("./starting-templates.mjs").KitState} KitState */
/** @typedef {import("./starting-templates.mjs").KitRow} KitRow */
/** @typedef {import("./starting-templates.mjs").WaitingRow} WaitingRow */
/** @typedef {{type?: string, name?: string, system?: Record<string, unknown>, flags?: object}} Goods what a row hands over, as plain data */
/** @typedef {{row: KitRow, goods: Goods | null, told?: {name?: unknown, system?: object}[]}} Held a listed row, what it hands over (null where its document is gone) and the wordings a description adds to it */
/** @typedef {{action: string, icon: string, title: string, cls?: string, attrs?: string}} Control */

const TEMPLATE_PREFIX = `${LANG_PREFIX}.template`;
const loc = /** @type {(key: string, data?: Record<string, string>) => string} */ (makeLoc(TEMPLATE_PREFIX));
const CHARACTER_PREFIX = "ACKS-CHARACTER.equipment";
const worn = /** @type {(key: string) => string} */ (makeLoc(CHARACTER_PREFIX));

const wearLabel = /** @type {(slot: string) => string} */ (wearWord);
const slotsOf = /** @type {(goods: unknown) => string[]} */ (wearableSlotsOf);
const groupsOf = /** @type {(system: object) => {label: string, options: {key: string, label: string}[]}[]} */ (/** @type {unknown} */ (pathGroups));

/** Every score a character can have, for the least one that gives a bonus. */
const SCORES = Array.from({ length: 30 }, (_, i) => i + 1);

/**
 * What every row of a template hands over: a kit description its base, anything else itself.
 * @param {Bundle} bundle
 * @returns {Promise<Held[]>}
 */
export async function openKit(bundle) {
  const { list } = kitOf(bundle);
  await loadUuids(list.map(({ uuid }) => uuid));
  return Promise.all(list.map(async (row) => {
    const doc = /** @type {Parameters<typeof describedGoods>[0] | null} */ (/** @type {unknown} */ (await fromUuidOrNull(row.uuid)));
    const made = doc ? await describedGoods(doc) : null;
    return { row, goods: doc ? /** @type {Goods} */ (/** @type {unknown} */ (made?.data ?? doc)) : null, told: /** @type {{name?: unknown, system?: object}[]} */ (/** @type {unknown} */ (made?.variations ?? [])) };
  }));
}

/**
 * @param {string} uuid
 * @returns {Promise<object | null>}
 */
const fromUuidOrNull = async (uuid) => {
  try {
    return await foundry.utils.fromUuid(/** @type {`Item.${string}`} */ (uuid));
  } catch {
    return null;
  }
};

/** @param {unknown} data */
const weigh = (data) => encumbering6(/** @type {Parameters<typeof encumbering6>[0]} */ (data));

/**
 * What a row weighs, in sixths of a stone.
 * @param {Held} held
 */
function weightOf({ row, goods }) {
  if (!goods?.system || kindOf(row.type) === "ability" || row.type === ITEM_TYPE.spell) return 0;
  const count = row.quantity || 1;
  return "quantity" in goods.system ? weigh({ type: goods.type, name: goods.name, flags: goods.flags, system: { ...goods.system, quantity: count } }) : weigh(goods) * count;
}

/**
 * What a whole template weighs, in sixths of a stone.
 * @param {Held[]} rows
 */
export const kitLoad6 = (rows) => rows.reduce((sum, row) => sum + weightOf(row), 0);

/**
 * The Load bar of a template, against what the system lets an ordinary character carry; no bar where it says nothing.
 * @param {number} load6
 */
export function kitLoad(load6) {
  const label = loc("load", { load: stoneLabel(load6) });
  try {
    const PlainActor = getDocumentClass("Actor");
    const plain = new PlainActor(/** @type {never} */ ({ name: "-", type: ACTOR_TYPE.character }));
    const { max6 = 0, breakpoints = null } = /** @type {{encumbrance?: {max6?: number, breakpoints?: object}}} */ (/** @type {unknown} */ (plain.system)).encumbrance ?? {};
    return { label, bar: max6 > 0 ? loadBar({ value6: load6, true6: load6, max6, breakpoints }) : null };
  } catch (error) {
    console.warn("acks-extras | a template's load has no measure to stand against", error);
    return { label, bar: null };
  }
}

/**
 * The least score whose bonus reaches a count, or null where none does.
 * @param {number} bonus
 */
const scoreFor = (bonus) => SCORES.find((score) => intBonusPicks(score) >= bonus) ?? null;

/** @type {(action: string, icon: string, title: string, on?: boolean | null) => Control} */
const control = (action, icon, title, on = null) => ({ action, icon, title, ...(on === null ? {} : { attrs: `aria-pressed="${on}"`, cls: on ? "is-on" : "" }) });

/**
 * A row's name as the character sheet writes one: the thing, with its own wording before or after it.
 * @param {KitRow} row
 * @param {Goods | null} goods
 * @param {{name?: unknown, system?: {affix?: string}}[]} told
 */
function toldName(row, goods, told) {
  if (told.length === 0) return { name: row.name };
  return { name: goods?.name ?? row.name, ...nameSides(told.map(({ name, system }) => ({ name: String(name), affix: system?.affix ?? "" }))) };
}

/** Which of the window's lists a kind of row stands in. */
const LISTS = Object.freeze({ gear: "gear", coin: "coin", ability: "abilities", spell: "spells" });

/**
 * A template's rows as its window draws them.
 * @param {Bundle} bundle
 * @param {Held[]} held
 * @param {{editable: boolean, assumed: number}} options `assumed` is the Intellect bonus the class's templates spend
 */
export function kitView(bundle, held, { editable, assumed }) {
  const state = kitOf(bundle);
  const marked = [
    ...state.list.filter(({ uuid }) => state.extra.includes(uuid)).map(({ uuid, type }) => ({ key: uuid, kind: kindOf(type) })),
    ...state.waiting.flatMap(({ kind, extra }, at) => (extra ? [{ key: String(at), kind }] : [])),
  ];
  const needs = bonusNeeded(marked, assumed);
  /** @type {(key: string, some?: number) => {tag: string} | null} `some` is how many of the row it pays for, where not all */
  const awayOf = (key, some = 0) => {
    const bonus = needs.get(key);
    if (bonus === undefined) return null;
    const score = scoreFor(bonus);
    const tag = score === null ? loc("needsBonus") : loc("needsInt", { score: String(score) });
    return { tag: some > 0 ? loc("needsSome", { n: String(some), needs: tag }) : tag };
  };
  /** @type {(key: string, kind: string) => Control[]} */
  const marks = (key, kind) => (editable && assumed > 0 && (kind === "ability" || kind === "spell") ? [control("kitExtra", "fa-solid fa-brain", [awayOf(key)?.tag, loc("extraTip")].filter(Boolean).join(". "), needs.has(key))] : []);

  /** @type {(one: Held, count: number, at?: string) => object} */
  const rowOf = ({ row, goods, told = [] }, count, at = "") => {
    const kind = kindOf(row.type);
    const paid = extraCount(state, row.uuid);
    const places = kind === "gear" && goods ? slotsOf(goods) : [];
    const wear = editable && !at && places.length > 0 ? [control("kitWear", "fa-regular fa-shirt", loc("wear"))] : [];
    return {
      id: row.uuid, img: row.img, ...toldName(row, goods, told), at, movable: editable,
      stack: count > 1, qty: count, countTip: loc("countTip"), countAction: editable ? "kitCount" : "",
      line: goods ? "" : loc("gone"), gone: !goods, nameTip: row.name, away: awayOf(row.uuid, paid < (row.quantity || 1) ? paid : 0),
      controls: { state: [...marks(row.uuid, kind), ...wear], keep: editable ? [control(at ? "kitCarry" : "kitRemove", "fa-solid fa-xmark", loc(at ? "carry" : "remove"))] : [] },
    };
  };
  /** @type {(row: WaitingRow, at: number) => object} */
  const waitingRow = (row, at) => ({
    id: "", waiting: String(at), missing: true, stack: row.qty > 1, qty: row.qty, countTip: loc("countTip"), countAction: editable ? "kitCount" : "",
    glyph: row.offer ? "fa-circle-question" : "fa-hand",
    name: row.offer ? offerName(row) : [row.name, row.selection].filter(Boolean).join(", "),
    openAction: row.offer && editable ? "kitOffer" : "",
    nameTip: loc(row.offer ? "offerLine" : "missingLine"), away: awayOf(String(at)) ?? (row.offer ? null : { tag: loc("toFill") }), dropAt: row.offer || !editable ? "" : `waiting:${at}`,
    controls: {
      state: [...marks(String(at), row.kind), ...(editable && !row.offer ? [control("kitPick", "fa-solid fa-list", loc("fill"))] : [])],
      keep: editable ? [control("kitDrop", "fa-solid fa-xmark", loc("remove"))] : [],
    },
  });

  /** @type {Record<string, object[]>} */
  const lists = { gear: [], coin: [], abilities: [], spells: [] };
  for (const one of held) {
    const count = looseCount(state, one.row);
    if (count > 0) lists[LISTS[kindOf(one.row.type)]]?.push(rowOf(one, count));
  }
  for (const [at, row] of state.waiting.entries()) lists[LISTS[row.kind]]?.push(waitingRow(row, at));

  /** @param {Held} one */
  const wide = ({ goods }) => goods?.type === ITEM_TYPE.weapon && handsOf(/** @type {Parameters<typeof handsOf>[0]} */ (/** @type {unknown} */ (goods))).both;
  const placed = state.worn.flatMap(({ uuid, at }) => {
    const one = held.find(({ row }) => row.uuid === uuid);
    if (!one) return [];
    const hand = at === SLOT["mainHand"] || at === SLOT["offHand"];
    return [{ at: at === SLOT["mainHand"] && wide(one) ? SLOT["bothHands"] : at, row: rowOf(one, hand ? 1 : one.row.quantity || 1, at) }];
  });
  const places = /** @type {object[]} */ (bridgeHands([...TEMPLATE_SLOTS, SLOT["bothHands"] ?? "bothHands"].map((key) => {
    const rows = placed.filter(({ at }) => at === key).map(({ row }) => row);
    return { key, label: wearLabel(key), icon: `fa-solid ${/** @type {Record<string, string | undefined>} */ (WEAR_ICONS)[key] ?? "fa-circle"}`, rows, empty: rows.length === 0, hint: worn(`slotHint.${key}`) };
  })));
  return { places, ...lists };
}

/**
 * What a pick the player makes is called.
 * @param {WaitingRow} row
 */
export const offerName = ({ name, choice }) => {
  const label = typeof choice?.["label"] === "string" ? choice["label"] : "";
  return label || name ? loc("offerNamed", { label: label || name }) : loc("offer");
};

/**
 * The class option a template belongs to, as its window edits it: a list where the class states its options, else words.
 * @param {{system?: object} | null} cls
 * @param {string} path
 */
export function pathField(cls, path) {
  const all = groupsOf(cls?.system ?? {});
  const groups = all.filter(({ options }) => options.length > 0);
  const fold = (/** @type {string} */ text) => text.trim().toLowerCase();
  const group = groups.find(({ options }) => options.some(({ key, label }) => fold(key) === fold(path) || fold(label) === fold(path))) ?? groups[0];
  const labels = group?.options.map(({ label }) => label) ?? [];
  const known = labels.find((label) => fold(label) === fold(path)) ?? path;
  const shown = known && !labels.includes(known) ? [known, ...labels] : labels;
  return { label: group?.label ?? loc("path"), value: path, options: group ? shown.map((label) => ({ label, selected: label === known })) : [] };
}

/**
 * How a band reads: one roll, or from and to.
 * @param {{rollMin: number, rollMax: number}} band
 */
export const bandLabel = ({ rollMin, rollMax }) => (rollMin === rollMax ? String(rollMin) : `${rollMin}–${rollMax}`);

/**
 * The rows of a class's template table.
 * @param {import("./starting-templates.mjs").StartingTemplate[]} templates
 */
export const tableRows = (templates) =>
  Promise.all(templates.map(async (template) => {
    const { id, uuid, name, img, path, bundle, abilities, items } = template;
    return {
      id, uuid, name, img, path, gone: !bundle, band: bandLabel(template),
      abilities: abilities.map(({ name: one, rank }) => (rank > 1 ? `${one} ${rank}` : one)).join(", "),
      items: items.length,
      waiting: kitOf(bundle).waiting.filter(({ offer }) => !offer).length,
      load: bundle ? `${stoneLabel(kitLoad6(await openKit(bundle)))} ${game.i18n.localize("ACKS-CLASSES.template.stone")}` : "",
    };
  }));
