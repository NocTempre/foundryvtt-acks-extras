// @ts-check
/* global fromUuid, fromUuidSync, foundry */
/**
 * A class's starting templates, read from where they are kept: the class's
 * RollTable owns the bands, and each result links a core `bundle` Item that
 * holds what the template hands over. What core's bundle row has no field for
 * (where a thing starts worn, what an Intellect bonus pays for, and the rows no
 * document stands for) is the bundle's `startingTemplate` flag.
 *
 * The edits work on a plain `KitState` and return a new one; `kitUpdate` turns
 * it into the one write a window or a build makes.
 */
import { FLAG_STARTING_TEMPLATE, MODULE_ID } from "./constants.mjs";
import { bundleRow } from "../lib/bundles-logic.mjs";
import { loadIds } from "../lib/library.mjs";
import { HAND_SLOTS, ITEM_TYPE, SLOT, WEAR_SLOTS, slotCapacity } from "../lib/vocab.mjs";

/** @typedef {"ability" | "gear" | "spell" | "coin"} RowKind */
/** @typedef {ReturnType<typeof bundleRow>} KitRow a row as core's bundle stores it */
/** @typedef {{uuid: string, at: string}} Placed a thing and the wear slot it starts in */
/**
 * A row no document stands for: a printed name the library lacks, or (`offer`) a pick the player makes.
 * @typedef {{kind: RowKind, name: string, qty: number, ref?: string, selection?: string, cost?: number, extra?: boolean, offer?: boolean, choice?: Record<string, unknown>}} WaitingRow
 */
/** @typedef {{classUuid: string, path: string, worn: Placed[], extra: string[], waiting: WaitingRow[]}} KitFlag */
/** @typedef {KitFlag & {list: KitRow[]}} KitState what a template holds, as plain data */
/** @typedef {Parameters<typeof bundleRow>[0]} RowDoc */
/** @typedef {{uuid: string, name: string, img?: string | null, type?: string, system?: {itemList?: KitRow[]}, flags?: Record<string, Record<string, unknown> | undefined>}} Bundle */
/** @typedef {{id: string, range: number[], name: string, img?: string | null, documentUuid?: string | null}} Result */
/** @typedef {{uuid: string, name: string, formula: string, results?: Iterable<Result>, isOwner?: boolean}} Table */
/** @typedef {{uuid?: string, system?: {templateTable?: string}}} TemplateClass */
/** @typedef {{name: string, ref: string, rank: number}} GrantName */
/**
 * One template as a page offers it.
 * @typedef {object} StartingTemplate
 * @property {string} id the table's result
 * @property {number} rollMin
 * @property {number} rollMax
 * @property {string} uuid the bundle's
 * @property {string} name
 * @property {string} img
 * @property {string} path the class option it belongs to, as printed
 * @property {Bundle | null} bundle null while the document is not loaded or is gone
 * @property {GrantName[]} abilities
 * @property {{name: string, qty: number}[]} items
 * @property {{name: string}[]} spells
 * @property {number} gp
 * @property {number} sp
 */

/** Places a template's window never lists: what is held in both hands, and a slung shield. */
const UNLISTED = new Set([SLOT["bothHands"], SLOT["strapped"]]);

/** The places a template can start a thing worn at, in the character sheet's order. */
export const TEMPLATE_SLOTS = Object.freeze(Object.keys(WEAR_SLOTS).filter((slot) => !UNLISTED.has(slot)));

/** The coins a printed template pays in, each by the name the system finds a purse by. */
export const COIN_NAMES = Object.freeze({ gp: "gold", sp: "silver" });

/** @type {(value: unknown) => unknown[]} */
const listOf = (value) => (Array.isArray(value) ? value : []);

/**
 * What kind of row a document makes.
 * @param {string | undefined} type
 * @returns {RowKind}
 */
export function kindOf(type) {
  if (type === ITEM_TYPE.ability) return "ability";
  if (type === ITEM_TYPE.spell) return "spell";
  return type === ITEM_TYPE.money ? "coin" : "gear";
}

/**
 * Which printed coin a name is, or "".
 * @param {string} name
 */
export const coinOf = (name) => Object.entries(COIN_NAMES).find(([, word]) => name.trim().toLowerCase() === word)?.[0] ?? "";

/**
 * What a bundle holds as a template, blank members for a bundle that is none yet.
 * @param {Bundle | null | undefined} bundle
 * @returns {KitState}
 */
export function kitOf(bundle) {
  const flag = /** @type {Partial<KitFlag>} */ (bundle?.flags?.[MODULE_ID]?.[FLAG_STARTING_TEMPLATE] ?? {});
  return {
    classUuid: flag.classUuid ?? "",
    path: flag.path ?? "",
    worn: /** @type {Placed[]} */ (listOf(flag.worn)),
    extra: /** @type {string[]} */ (listOf(flag.extra)),
    waiting: /** @type {WaitingRow[]} */ (listOf(flag.waiting)),
    list: bundle?.system?.itemList ?? [],
  };
}

/**
 * The flag half of a state.
 * @param {KitState} state
 * @returns {KitFlag}
 */
export const flagOf = ({ classUuid, path, worn, extra, waiting }) => ({ classUuid, path, worn, extra, waiting });

/**
 * The write that stores a state on its bundle.
 * @param {KitState} state
 */
export const kitUpdate = (state) => ({ "system.itemList": state.list, [`flags.${MODULE_ID}.${FLAG_STARTING_TEMPLATE}`]: flagOf(state) });

/* -------------------------------------------- */
/*  Edits                                        */
/* -------------------------------------------- */

/**
 * Add a document, or more of one already there.
 * @param {KitState} state
 * @param {RowDoc} doc
 * @param {{qty?: number, extra?: boolean}} [options]
 * @returns {KitState}
 */
export function withRow(state, doc, { qty = 1, extra = false } = {}) {
  const held = state.list.some(({ uuid }) => uuid === doc.uuid);
  const list = held
    ? state.list.map((row) => (row.uuid === doc.uuid ? { ...row, quantity: (row.quantity || 1) + qty } : row))
    : [...state.list, bundleRow(doc, qty)];
  return { ...state, list, extra: extra ? [...state.extra, ...Array.from({ length: qty }, () => doc.uuid)] : state.extra };
}

/**
 * Take a document out, with its place and its mark.
 * @param {KitState} state
 * @param {string} uuid
 * @returns {KitState}
 */
export const withoutRow = (state, uuid) => ({
  ...state,
  list: state.list.filter((row) => row.uuid !== uuid),
  worn: state.worn.filter((row) => row.uuid !== uuid),
  extra: state.extra.filter((held) => held !== uuid),
});

/**
 * How many of one a place shows: a hand holds one of a stack, any other place the whole of it.
 * @param {string} slot
 * @param {number} quantity
 */
const takenBy = (slot, quantity) => (HAND_SLOTS.includes(slot) ? 1 : quantity);

/**
 * How many of a row only an Intellect bonus pays for: `extra` names a row once for each.
 * @param {{extra: string[]}} state
 * @param {string} uuid
 */
export const extraCount = ({ extra }, uuid) => extra.filter((held) => held === uuid).length;

/**
 * Set how many a row counts; none takes it out, and a hand the count no longer fills is emptied.
 * @param {KitState} state
 * @param {string} uuid
 * @param {number} quantity
 * @returns {KitState}
 */
export function counted(state, uuid, quantity) {
  const n = Math.floor(quantity);
  if (Number.isNaN(n) || n <= 0) return withoutRow(state, uuid);
  let left = n;
  const worn = state.worn.filter((row) => row.uuid !== uuid || left-- > 0);
  const all = extraCount(state, uuid) >= (state.list.find((row) => row.uuid === uuid)?.quantity ?? 1);
  const paid = all ? n : Math.min(n, extraCount(state, uuid));
  const extra = [...state.extra.filter((held) => held !== uuid), ...Array.from({ length: paid }, () => uuid)];
  return { ...state, worn, extra, list: state.list.map((row) => (row.uuid === uuid ? { ...row, quantity: n } : row)) };
}

/**
 * Whether one more thing fits a place: always where its figure is not known.
 * @param {string} slot
 * @param {Placed[]} worn
 */
const hasRoom = (slot, worn) => worn.filter(({ at }) => at === slot).length < (slotCapacity(slot) ?? Infinity);

/**
 * Put a thing at a place, or with "" take it off. What stood longest at a full place is carried instead. One in each
 * hand needs two of the thing; with fewer, it moves.
 * @param {KitState} state
 * @param {string} uuid
 * @param {string} slot
 * @returns {KitState}
 */
export function placedAt(state, uuid, slot) {
  const quantity = state.list.find((row) => row.uuid === uuid)?.quantity ?? 1;
  if (!slot) return { ...state, worn: state.worn.filter((row) => row.uuid !== uuid) };
  const rest = state.worn.filter((row) => row.uuid !== uuid);
  const others = hasRoom(slot, rest) ? rest : rest.toSpliced(rest.findIndex((row) => row.at === slot), 1);
  const own = state.worn.filter((row) => row.uuid === uuid && row.at !== slot);
  const kept = HAND_SLOTS.includes(slot) && own.every((row) => HAND_SLOTS.includes(row.at)) && quantity > own.length ? own : [];
  return { ...state, worn: [...others, ...kept, { uuid, at: slot }] };
}

/**
 * Take a thing out of one place, leaving it in any other.
 * @param {KitState} state
 * @param {string} uuid
 * @param {string} slot
 * @returns {KitState}
 */
export const takenOff = (state, uuid, slot) => ({ ...state, worn: state.worn.filter((row) => !(row.uuid === uuid && row.at === slot)) });

/**
 * The first of a thing's own places that is free, or "".
 * @param {KitState} state
 * @param {string[]} slots the places the thing may be worn, its likeliest first
 */
export const freePlace = (state, slots) => slots.find((slot) => TEMPLATE_SLOTS.includes(slot) && hasRoom(slot, state.worn)) ?? "";

/**
 * Mark a row as one only an Intellect bonus pays for, or clear the mark.
 * @param {KitState} state
 * @param {string} uuid
 * @returns {KitState}
 */
export function extraToggled(state, uuid) {
  const extra = state.extra.filter((held) => held !== uuid);
  const quantity = state.list.find((row) => row.uuid === uuid)?.quantity ?? 1;
  return { ...state, extra: extra.length < state.extra.length ? extra : [...extra, ...Array.from({ length: quantity }, () => uuid)] };
}

/**
 * Put a document behind a printed name.
 * @param {KitState} state
 * @param {number} at the row's place among those waiting
 * @param {RowDoc} doc
 * @returns {KitState}
 */
export function filled(state, at, doc) {
  const row = state.waiting[at];
  if (!row) return state;
  return withRow({ ...state, waiting: state.waiting.toSpliced(at, 1) }, doc, { qty: row.qty || 1, extra: Boolean(row.extra) });
}

/* -------------------------------------------- */
/*  What an Intellect bonus pays for             */
/* -------------------------------------------- */

/** @typedef {{type?: string, kind?: RowKind, name: string, extra?: boolean}} Payable */

/** @param {Payable} row */
const payKind = (row) => row.kind ?? kindOf(row.type);

/**
 * Leave out what an Intellect shortfall takes from a template (RR p. 23): of the rows marked as paid for by the
 * bonus, the last proficiencies and the first spells.
 * @template {Payable} T
 * @param {T[]} rows
 * @param {{profs: number, spells: number}} short
 * @returns {{kept: T[], dropped: string[]}}
 */
export function applyShortfall(rows, { profs, spells }) {
  /** @type {(kind: RowKind) => T[]} */
  const marked = (kind) => rows.filter((row) => row.extra && payKind(row) === kind);
  const gone = [...marked("ability").toReversed().slice(0, profs), ...marked("spell").slice(0, spells)];
  return { kept: rows.filter((row) => !gone.includes(row)), dropped: gone.map(({ name }) => name) };
}

/**
 * The bonus each marked row needs, by its key: the last proficiency and the first marked spell need the most.
 * @param {{key: string, kind: RowKind}[]} marked in the template's order
 * @param {number} assumed the bonus the class's templates spend
 * @returns {Map<string, number>}
 */
export function bonusNeeded(marked, assumed) {
  const of = (/** @type {RowKind} */ kind) => marked.filter((row) => row.kind === kind);
  /** @type {(rows: {key: string}[]) => [string, number][]} */
  const priced = (rows) => rows.map(({ key }, i) => [key, Math.max(1, assumed - i)]);
  return new Map([...priced(of("ability").toReversed()), ...priced(of("spell"))]);
}

/* -------------------------------------------- */
/*  Reading a class's templates                  */
/* -------------------------------------------- */

/** @type {(uuid: string) => unknown} */
const sync = (uuid) => (uuid ? fromUuidSync(/** @type {`Item.${string}`} */ (uuid)) : null);

/** @type {(uuid: string) => Promise<unknown>} */
const load = async (uuid) => {
  try {
    return uuid ? await fromUuid(/** @type {`Item.${string}`} */ (uuid)) : null;
  } catch {
    return null;
  }
};

/**
 * Loads the documents the uuids name so `fromUuidSync` answers them whole, not
 * as a pack's index row: a compendium's ids go to `loadIds`, one read per pack.
 * @param {Iterable<string>} uuids
 */
export async function loadUuids(uuids) {
  /** @type {Map<{getIndex: unknown}, string[]>} */
  const byPack = new Map();
  /** @type {Promise<unknown>[]} */
  const loads = [];
  for (const uuid of new Set([...uuids].filter(Boolean))) {
    const { collection, id } = /** @type {{collection?: {getIndex?: unknown}, id?: string}} */ (foundry.utils.parseUuid(uuid));
    if (id && typeof collection?.getIndex === "function") {
      const pack = /** @type {{getIndex: unknown}} */ (collection);
      byPack.set(pack, [...(byPack.get(pack) ?? []), id]);
    } else loads.push(load(uuid));
  }
  for (const [pack, ids] of byPack) loads.push(loadIds(/** @type {Parameters<typeof loadIds>[0]} */ (/** @type {unknown} */ (pack)), ids).catch(() => []));
  await Promise.all(loads);
}

/**
 * What a template hands over, by name: every row a document stands for and every printed name still waiting for one.
 * @param {Bundle | null} bundle
 */
export function templateContents(bundle) {
  const { list, waiting } = kitOf(bundle);
  /** @type {GrantName[]} */
  const abilities = [];
  /** @type {{name: string, qty: number}[]} */
  const items = [];
  /** @type {{name: string}[]} */
  const spells = [];
  const coin = { gp: 0, sp: 0 };
  const rows = [
    ...list.map(({ type, name, quantity }) => ({ kind: kindOf(type), name, qty: quantity || 1, ref: "" })),
    ...waiting.filter(({ offer }) => !offer).map(({ kind, name, qty, ref = "" }) => ({ kind, name, qty, ref })),
  ];
  for (const { kind, name, qty, ref } of rows) {
    const paid = kind === "coin" ? coinOf(name) : "";
    if (kind === "ability") abilities.push({ name, ref, rank: qty });
    else if (kind === "spell") spells.push({ name });
    else if (paid === "gp" || paid === "sp") coin[paid] += qty;
    else items.push({ name, qty });
  }
  return { abilities, items, spells, ...coin };
}

/**
 * One result of a template table as a page offers it.
 * @param {Result} result
 * @param {(uuid: string) => unknown} find
 * @returns {StartingTemplate}
 */
function templateOf({ id, range, name, img, documentUuid }, find) {
  const uuid = documentUuid ?? "";
  const doc = /** @type {Bundle | null} */ (find(uuid));
  const bundle = doc?.system?.itemList ? doc : null;
  const [rollMin = 1, rollMax = rollMin] = range;
  return { id, rollMin, rollMax, uuid, name: doc?.name ?? name, img: doc?.img ?? img ?? "", path: kitOf(bundle).path, bundle, ...templateContents(bundle) };
}

/**
 * A class's template table where it is loaded, else null.
 * @param {TemplateClass | null | undefined} cls
 */
export function templateTableOf(cls) {
  const table = /** @type {Table | null} */ (sync(cls?.system?.templateTable ?? ""));
  return table?.results ? table : null;
}

/**
 * The templates a table links, the lowest band first.
 * @param {Table | null} table
 * @param {(uuid: string) => unknown} [find]
 */
export const templatesOn = (table, find = sync) =>
  [...(table?.results ?? [])].filter(({ documentUuid }) => documentUuid).map((result) => templateOf(result, find)).sort((a, b) => a.rollMin - b.rollMin);

/**
 * A class's templates, loaded from its table.
 * @param {TemplateClass | null | undefined} cls
 * @returns {Promise<StartingTemplate[]>}
 */
export async function readTemplates(cls) {
  const table = /** @type {Table | null} */ (await load(cls?.system?.templateTable ?? ""));
  const uuids = [...(table?.results ?? [])].map(({ documentUuid }) => documentUuid ?? "").filter(Boolean);
  await loadUuids(uuids);
  const docs = new Map(await Promise.all(uuids.map(async (uuid) => /** @type {[string, unknown]} */ ([uuid, await load(uuid)]))));
  return templatesOn(table, (uuid) => docs.get(uuid) ?? null);
}

/**
 * The templates a roll legally offers: the rolled band and every lower one (RR p. 23).
 * @template {{rollMin: number}} T
 * @param {T[]} templates
 * @param {number} roll
 */
export const legalTemplates = (templates, roll) => templates.filter(({ rollMin }) => rollMin <= roll).toSorted((a, b) => a.rollMin - b.rollMin);

/**
 * What a template is called in a list: its name, with the class option it belongs to.
 * @param {{name: string, path: string}} template
 */
export const templateLabel = ({ name, path }) => (path ? `${name} (${path})` : name);

/**
 * The keys a pick list is matched against to keep a package's own abilities off it.
 * @param {StartingTemplate | null} template
 */
export function templateGrantKeys(template) {
  const abilities = template?.abilities ?? [];
  return {
    refs: new Set(abilities.map(({ ref }) => ref).filter(Boolean)),
    names: new Set(abilities.map(({ name }) => name.trim().toLowerCase()).filter(Boolean)),
  };
}

/**
 * One row to hand over: its document, how many, and where they start worn.
 * @typedef {{uuid: string, doc: unknown, quantity: number, type: string, name: string, extra: boolean, worn: string[]}} OpenRow
 */

/**
 * A template opened for a character: each row's document, the names of the rows whose document is gone, and the rows none stands for.
 * @param {{bundle: Bundle | null} | null} template
 * @returns {Promise<{rows: OpenRow[], missing: string[], waiting: WaitingRow[]}>}
 */
export async function expandTemplate(template) {
  const state = kitOf(template?.bundle);
  const { list, worn, waiting } = state;
  await loadUuids(list.map(({ uuid }) => uuid));
  const open = (await Promise.all(list.map(async ({ uuid, quantity, type, name }) => {
    const row = { uuid, doc: await load(uuid), type, name, worn: worn.filter((held) => held.uuid === uuid).map(({ at }) => at) };
    const paid = Math.min(quantity || 1, extraCount(state, uuid));
    const own = (quantity || 1) - paid;
    return [...(own > 0 ? [{ ...row, quantity: own, extra: false }] : []), ...(paid > 0 ? [{ ...row, quantity: paid, extra: true, worn: own > 0 ? [] : row.worn }] : [])];
  }))).flat();
  return { rows: open.filter(({ doc }) => doc), missing: [...new Set(open.filter(({ doc }) => !doc).map(({ name }) => name))], waiting };
}

/**
 * How many of a row are carried once its places are filled.
 * @param {KitState} state
 * @param {KitRow} row
 */
export function looseCount({ worn }, { uuid, quantity }) {
  const count = quantity || 1;
  return Math.max(0, count - worn.filter((row) => row.uuid === uuid).reduce((sum, { at }) => sum + takenBy(at, count), 0));
}
