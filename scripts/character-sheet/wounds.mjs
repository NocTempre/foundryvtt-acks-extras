/* global game, Hooks, foundry, ChatMessage, CONFIG, console, document, DOMParser, Roll, ui */
/**
 * A character's recorded wounds: the permanent effects a core Mortal Wounds or
 * Tampering with Mortality result becomes, and the rows the Effects tab lists
 * them in.
 *
 * Core rolls both tables and posts the result as a chat card flagged
 * `flags.acks.mortalWounds`, speaking for the character. This file adds one
 * press to that card's foot, which writes ONE Active Effect on the speaking
 * character: no duration, core's result text as its description, and the record
 * below under `flags["acks-extras"].wound`. The card's table, d20 band and d6
 * are stored as the key that joins the wound to the book's row
 * (`lib/wounds.mjs`). Where that row is imported, the effect carries what the
 * row states: its statuses and changes, its roll parts at lib's `rollMods` flag,
 * the labels of what is stated and not written, and its scar tier. A wound
 * recorded with nothing imported is bare, with no statuses or changes, and its
 * scar tier is picked by hand on its row (`WOUND_TIERS`). Core's prose is
 * display only and is never read for a tier or a mechanic. Nothing rewrites a
 * recorded wound but the presses on its row (`applyRow`, and `pickPrime` for
 * the prime-requisite part alone), so a hand edit stands.
 *
 * The card is never written: a seat cannot update another seat's message, so
 * "recorded" is found by searching the character's effects for the wound whose
 * `message` is the card's uuid. The press and the foot are repainted from that
 * search on render, after a press, and whenever a wound effect is created or
 * deleted. Who may press is Foundry's own permission, the character's
 * ownership. Where the decisions were made is `docs/character-sheet/DECISIONS.md`.
 */
import { MODULE_ID, LANG } from "./constants.mjs";
import { FLAG_ROLL_MODS } from "../lib/constants.mjs";
import { bindCardButton } from "../lib/card-buttons.mjs";
import { changesLine } from "../lib/changes-line.mjs";
import { attributeModifier } from "../lib/actor-read.mjs";
import { resolveKeyAttributes } from "../classes/attributes.mjs";
import { classForActorAsync } from "../classes/registry.mjs";
import { getManager } from "../henchmen/acks-adapter.mjs";
import { compensateWoundPenalty, mayRecordPenalty, originText, recordWoundPenalty, woundPenaltyEntry } from "../henchmen/engine/events.mjs";
import { dateLabel, spanSeconds } from "../lib/world-time.mjs";
import { deadStatus } from "./old-age.mjs";
import { WOUND_DEATH_FLAG, clockBase, nextDue, periodOf, readClock } from "./wound-death-schedule.mjs";
import { LOYALTY_CHANGES, blankLoyaltyCite, penaltyDelta, penaltyKindsOf } from "../henchmen/rules/loyalty.mjs";
import { ownStatuses } from "../lib/conditions.mjs";
import { statusEffectData } from "../lib/held-condition.mjs";
import { signed } from "../lib/frame-model.mjs";
import { citeOf } from "../lib/tables.mjs";
import { makeLoc, elementOf, numOrNull as whole } from "../lib/util.mjs";
import { WOUNDS_DOC, scarringRule, scarringStanding, SCAR_TIERS, woundCell, woundJoin, woundMechanics } from "../lib/wounds.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { characterSheetSets } from "./rules.mjs";
import { startBedRest } from "./bed-rest.mjs";
import { BED_REST_FLAG, bedRests } from "../lib/bed-rest.mjs";

const loc = makeLoc(LANG);

/** The flag under `flags["acks-extras"]` that marks a wound effect and holds its record. */
export const WOUND_FLAG = "wound";

/** The scar tiers a wound row's select offers; the scarring standing counts the tier of every recorded wound. */
export const WOUND_TIERS = SCAR_TIERS;

/** The icon a recorded wound wears: a core `icons/svg` path, referenced and never copied. */
export const WOUND_ICON = "icons/svg/blood.svg";

/** Where core ships the tables its two windows roll, relative to the server root. */
const CORE_TABLES = "systems/acks/ruledata/internal_tables.json";

/** The class of the foot added to a core card. */
const FOOT = "acks-extras-wound-foot";

/**
 * The record a wound carries. `kind` is `"mortal"` or `"tampering"` (null for a
 * wound added by hand), `table` the core table's key within its `category`
 * (null where core's table file could not be read), `band` the d20 band
 * `[min, max]` and `d6` the die that picked the cell. `message` is the uuid of
 * the card it was recorded from. `applied` is `"whole"` or `"part"` where the
 * row's mechanics were written (`"part"` where it states a clause the module
 * only reports) and null where none were; `scarCount` is the row's count of the
 * tier and `labels` what the row states and no field holds (`woundMechanics`).
 * `prime` is set where the cell has a part that targets the prime requisite:
 * `options` the scores it may name (the class's key attributes, or all six where
 * the class names none), `key` the one it resolved to or the player
 * picked (null while unpicked), `changes` exactly what that part wrote, so a
 * re-pick removes those and nothing else. `join` is where the roll sat in the
 * book's table (its `tableId`, band ordinal and face) and `cite` the page that
 * table was read from, both stored when the row was applied so the wound reads
 * them without the table held; null on a wound whose row was never applied.
 * @typedef {{kind: string|null, category: string|null, table: string|null, tableName: string|null, d20: number|null, band: number[]|null, d6: number|null, tier: string, message: string|null, scarCount: number|null, labels: object[], applied: "whole"|"part"|null, prime: {key: string|null, options: string[], changes: object[]}|null, join: {tableId: string, band: number, d6: number}|null, cite: string|null}} WoundRecord
 */

/** A string with content, else null. */
function text(v) {
  return typeof v === "string" && v.trim() ? v : null;
}

/**
 * Read a wound's record from an effect, or null for an effect that is not one.
 * Every field is read as unknown: a tier that is not one of `WOUND_TIERS` reads
 * as `"none"`, a band that is not two numbers as null.
 * @param {{flags?: object}|null|undefined} effect
 * @returns {WoundRecord|null}
 */
export function woundOf(effect) {
  const raw = effect?.flags?.[MODULE_ID]?.[WOUND_FLAG];
  if (!raw || typeof raw !== "object") return null;
  const band = Array.isArray(raw.band) && raw.band.length === 2 ? raw.band.map(whole) : null;
  return {
    kind: raw.kind === "mortal" || raw.kind === "tampering" ? raw.kind : null,
    category: text(raw.category),
    table: text(raw.table),
    tableName: text(raw.tableName),
    d20: whole(raw.d20),
    band: band && band.every((n) => n !== null) ? band : null,
    d6: whole(raw.d6),
    tier: WOUND_TIERS.includes(raw.tier) ? raw.tier : "none",
    message: text(raw.message),
    scarCount: Number.isInteger(raw.scarCount) && raw.scarCount >= 1 ? raw.scarCount : null,
    labels: Array.isArray(raw.labels) ? raw.labels.filter((l) => l && typeof l === "object" && typeof l.key === "string") : [],
    applied: raw.applied === "whole" || raw.applied === "part" ? raw.applied : null,
    prime: primeOf(raw.prime),
    ...matchOf(raw),
  };
}

/**
 * The row a stored record was matched to: a join is a table id, a band ordinal and a face, else null.
 * @param {unknown} stored
 * @returns {Pick<WoundRecord, "join" | "cite">}
 */
function matchOf(stored) {
  const raw = /** @type {{join?: {tableId?: unknown, band?: unknown, d6?: unknown}, cite?: unknown}} */ (stored);
  /** @type {string | null} */
  const tableId = text(raw.join?.tableId);
  /** @type {(number | null)[]} */
  const [band, d6] = [whole(raw.join?.band), whole(raw.join?.d6)];
  return { join: tableId && band !== null && d6 !== null ? { tableId, band, d6 } : null, cite: text(raw.cite) };
}

/** A stored prime-requisite record read as unknown: scores only, null where it holds none. */
function primeOf(raw) {
  if (!raw || typeof raw !== "object") return null;
  const options = Array.isArray(raw.options) ? raw.options.filter((k) => SCORES.includes(k)) : [];
  return {
    key: SCORES.includes(raw.key) ? raw.key : null,
    options,
    changes: Array.isArray(raw.changes) ? raw.changes.filter((c) => c && typeof c === "object" && typeof c.key === "string") : [],
  };
}

/** The operation flag a wound's own delete carries; a delete of a wound without it is refused. */
const WOUND_DELETE = "woundDelete";

/** Operation options for deleting a recorded wound from its row: `effect.delete(woundDeleteOptions())`. */
export const woundDeleteOptions = () => ({ [MODULE_ID]: { [WOUND_DELETE]: true } });

/** Whether an effect is a recorded wound. */
export function isWoundEffect(effect) {
  return woundOf(effect) !== null;
}

/**
 * A fresh wound record: bare, tier none, every join field null unless given.
 * @param {Partial<WoundRecord>} [fields]
 * @returns {WoundRecord}
 */
export function bareWound(fields = {}) {
  return { kind: null, category: null, table: null, tableName: null, d20: null, band: null, d6: null, message: null, scarCount: null, labels: [], applied: null, prime: null, join: null, cite: null, ...fields, tier: "none" };
}

/** The wounds recorded on an actor: its own effects that carry the record. */
export function woundEffects(actor) {
  return [...(actor?.effects ?? [])].filter(isWoundEffect);
}

/** The actor's wound recorded from the card with this uuid, or null. */
export function woundForMessage(actor, uuid) {
  return uuid ? woundEffects(actor).find((e) => woundOf(e).message === uuid) ?? null : null;
}

/**
 * Index core's table file by table display name: `{kind, category, table}` for
 * each name, `kind` being `"mortal"` for the `mortal_wounds` category and
 * `"tampering"` for `tampering`. A name that appears twice is dropped as
 * ambiguous.
 * @param {object} json core's `internal_tables.json`
 * @returns {Map<string, {kind: string, category: string, table: string}>}
 */
export function indexCoreTables(json) {
  const index = new Map();
  const dupes = new Set();
  for (const [category, kind] of [["mortal_wounds", "mortal"], ["tampering", "tampering"]]) {
    const tables = json?.[category];
    if (!tables || typeof tables !== "object") continue;
    for (const [table, def] of Object.entries(tables)) {
      const name = def?.name;
      if (typeof name !== "string") continue;
      if (index.has(name)) dupes.add(name);
      index.set(name, { kind, category, table });
    }
  }
  for (const name of dupes) index.delete(name);
  return index;
}

/** The index of core's tables, fetched once per client; null where the file could not be read. */
let coreIndex;

/** Fetch core's table file and index it; a failure answers null. */
async function loadCoreTables() {
  try {
    const res = await fetch(foundry.utils.getRoute(CORE_TABLES));
    return res.ok ? indexCoreTables(await res.json()) : null;
  } catch (error) {
    console.warn(`${MODULE_ID} | core's wound tables could not be read; wounds record without a table key`, error);
    return null;
  }
}

/** Core's table index, loaded once; the load is shared, so two callers never fetch twice. */
function coreTables() {
  coreIndex ??= loadCoreTables();
  return coreIndex;
}

/**
 * The record a core card's roll result makes: the table found by its display
 * name in core's index (a name core's file does not hold leaves the kind and
 * table null), the d20 and its band, the d6, and the card's uuid.
 * @param {object} rollResult core's `flags.acks.rollResult`
 * @param {string} uuid the card's uuid
 * @param {Map<string, {kind: string, category: string, table: string}>|null} index
 * @returns {WoundRecord}
 */
export function recordFromRoll(rollResult, uuid, index) {
  const name = text(rollResult?.tableName);
  const found = name ? index?.get(name) ?? null : null;
  const min = whole(rollResult?.min);
  const max = whole(rollResult?.max);
  return bareWound({
    kind: found?.kind ?? null,
    category: found?.category ?? null,
    table: found?.table ?? null,
    tableName: name,
    d20: whole(rollResult?.d20Result),
    band: min !== null && max !== null ? [min, max] : null,
    d6: whole(rollResult?.d6Result),
    message: uuid,
  });
}

/** Plain text of an HTML string, read inertly (a parsed document runs no script and loads no image). */
export function plainText(html) {
  if (!html) return "";
  return (new DOMParser().parseFromString(String(html), "text/html").body.textContent ?? "").trim();
}

/** A wound's name from its table: "{table} wound", "{table} side effect" for a tampering result, the table's own name where its kind is unknown, a plain name with no table. */
export function woundName(/** @type {WoundRecord} */ record) {
  if (!record.tableName) return loc("wounds.nameBare");
  if (!record.kind) return record.tableName;
  return loc(record.kind === "tampering" ? "wounds.nameTampering" : "wounds.nameMortal", { table: record.tableName });
}

/** The six scores a wound's score change may name, as the system stores them. */
const SCORES = ["str", "int", "wis", "dex", "con", "cha"];

/** A formula's total, rolled once now, or null where it cannot be rolled. */
function rollDice(formula) {
  try {
    const total = new Roll(formula).evaluateSync().total;
    return Number.isFinite(total) ? total : null;
  } catch {
    return null;
  }
}

/**
 * What a wound's imported row gives its effect, or null where the row is not
 * imported or did not apply (the wound is then bare). `statuses` are the
 * conditions' own (`statusEffectData`) and `changes` the conditions' brought
 * changes followed by the row's; `brought` says the conditions brought some,
 * which then ride at `system.changes` with the rest, as a status effect's do.
 * `rollMods` is lib's flag, or null with no part. A `roll` score is rolled
 * here, once per call. A part that targets the prime requisite resolves through
 * the class's key attributes (`keyAttributesOf`) and the pick the record holds.
 * @param {Actor} actor
 * @param {WoundRecord} record the wound's join key
 * @returns {Promise<{statuses: string[], changes: object[], brought: boolean, rollMods: object|null, tier: string, scarCount: number|null, labels: object[], applied: "whole"|"part", prime: WoundRecord["prime"], join: NonNullable<WoundRecord["join"]>, cite: string}|null>}
 */
async function rowFor(actor, record) {
  const join = woundJoin(record);
  const cell = join ? woundCell(join) : null;
  if (!join || !cell || cell.applied === "none") return null;
  const scores = Object.fromEntries(SCORES.map((k) => [k, Number(actor?._source?.system?.scores?.[k]?.value)]));
  const keys = await keyAttributesOf(actor);
  const mech = woundMechanics(cell, { scores, primeKeys: keys, primeRequisite: record.prime?.key ?? null, roll: rollDice, modifierOf: attributeModifier });
  const statuses = new Set();
  const brought = [];
  for (const id of mech.statusIds) {
    const base = await statusEffectData(id);
    for (const status of base.statuses ?? [id]) statuses.add(status);
    brought.push(...Array.from(base.system?.changes ?? []).map((c) => ({ ...c })));
  }
  const parts = mech.rollMods;
  const cite = citeOf(WOUNDS_DOC, join.tableId) ?? "";
  return {
    statuses: [...statuses],
    changes: [...brought, ...mech.changes],
    brought: brought.length > 0,
    rollMods: parts.length ? { id: null, label: "", cite, sourceAlignment: null, parts } : null,
    tier: mech.scar?.tier ?? "none",
    scarCount: mech.scar?.count ?? null,
    labels: mech.labels,
    applied: cell.applied === "part" ? "part" : "whole",
    prime: mech.prime.held ? { key: mech.prime.key, options: primeOptions(keys), changes: mech.prime.changes } : null,
    join: { tableId: join.tableId, band: join.band, d6: join.d6 },
    cite,
  };
}

/**
 * The key attributes of the class bound to an actor (`system.keyAttributes`, the
 * set the class sheet's checkboxes write, its relative one read off the stored
 * scores), as score keys; empty where no class is
 * bound or it names none. Lib has no reader of its own.
 */
async function keyAttributesOf(actor) {
  const cls = await classForActorAsync(actor);
  const scores = Object.fromEntries(SCORES.map((k) => [k, Number(actor?._source?.system?.scores?.[k]?.value)]));
  return resolveKeyAttributes(cls?.system?.keyAttributes, scores).filter((k) => SCORES.includes(k));
}

/** The scores a prime-requisite part may be picked among: the class's key attributes, else every score. One alone is written at once and offers no pick. */
const primeOptions = (keys) => (keys.length ? keys : SCORES);

/** The `changes` an effect's data carries for a row: at `system.changes` where conditions brought theirs (one list, never two), else `changes`. */
const changeFields = (row) => (row.brought ? { system: { changes: row.changes } } : { changes: row.changes });

/**
 * Write one wound on an actor from a core card and return it. Nothing is
 * written to the card. Where the card's row is imported the effect carries its
 * mechanics (`rowFor`); otherwise it is bare.
 * @param {Actor} actor
 * @param {ChatMessage} message a card flagged `flags.acks.mortalWounds`
 * @returns {Promise<ActiveEffect|null>}
 */
export const recordWound = characterSheetSets.wounds.command(async (actor, message) => {
  const existing = woundForMessage(actor, message.uuid);
  if (existing) return existing;
  const result = message.flags?.acks?.rollResult ?? {};
  const record = recordFromRoll(result, message.uuid, await coreTables());
  const body = text(result.selectedEffect);
  const name = woundName(record);
  const row = await rowFor(actor, record);
  if (row) Object.assign(record, { tier: row.tier, scarCount: row.scarCount, labels: row.labels, applied: row.applied, prime: row.prime, join: row.join, cite: row.cite });
  const [effect] = await actor.createEmbeddedDocuments("ActiveEffect", [
    {
      name,
      img: WOUND_ICON,
      disabled: false,
      ...(body ? { description: `<p>${foundry.utils.escapeHTML(body)}</p>` } : {}),
      ...(row?.statuses.length ? { statuses: row.statuses } : {}),
      ...(row?.changes.length ? changeFields(row) : {}),
      // A death save is counted from the recording, which the clock's own flag says, so the clock never takes the wound for one it first sees late.
      flags: { [MODULE_ID]: { [WOUND_FLAG]: record, ...(row?.labels.some((l) => l.key === "death") ? { [WOUND_DEATH_FLAG]: { from: Math.floor(game.time?.worldTime ?? 0) } } : {}), ...(row?.rollMods ? { [FLAG_ROLL_MODS]: { ...row.rollMods, label: name } } : {}) } },
    },
  ]);
  return effect ?? null;
});

/** Whether a wound's book row is imported and applies, so the press on its row has something to write. */
export function hasRow(effect) {
  const record = woundOf(effect);
  const join = record ? woundJoin(record) : null;
  const cell = join ? woundCell(join) : null;
  return Boolean(cell) && cell.applied !== "none";
}

/** Whether a wound already carries statuses or changes, which the press would overwrite. */
export const holdsMechanics = (effect) => (effect?.statuses?.size ?? 0) > 0 || (effect?.changes?.length ?? 0) > 0;

/**
 * Rewrite a recorded wound's statuses, changes, roll parts, labels and scar tier
 * from its imported row, and nothing else (its name, description, switch and the
 * rest of its record stay). A `roll` score is rolled again, and a death save the
 * wound did not state before is stamped as applied now (`from`, the clock's
 * base). Returns whether it wrote: false where the row is not imported.
 * @param {ActiveEffect} effect a wound on a character
 * @returns {Promise<boolean>}
 */
export const applyRow = characterSheetSets.wounds.command(async (effect) => {
  const record = isWoundEffect(effect) ? woundOf(effect) : null;
  const row = record && effect.parent ? await rowFor(effect.parent, record) : null;
  if (!row) return false;
  const base = `flags.${MODULE_ID}`;
  // A death save the wound did not state before is counted from now, so the periods it has already lived owe no card.
  const stated = (labels) => labels.some((l) => l.key === "death");
  const stamp = stated(row.labels) && !stated(record.labels) ? { [`${base}.${WOUND_DEATH_FLAG}.from`]: Math.floor(game.time?.worldTime ?? 0) } : {};
  await effect.update({
    ...stamp,
    statuses: row.statuses,
    ...(row.brought ? { "system.changes": row.changes } : { changes: row.changes }),
    [`${base}.${WOUND_FLAG}.tier`]: row.tier,
    [`${base}.${WOUND_FLAG}.scarCount`]: row.scarCount,
    [`${base}.${WOUND_FLAG}.labels`]: row.labels,
    [`${base}.${WOUND_FLAG}.applied`]: row.applied,
    [`${base}.${WOUND_FLAG}.prime`]: row.prime ?? new foundry.data.operators.ForcedDeletion(),
    [`${base}.${WOUND_FLAG}.join`]: row.join,
    [`${base}.${WOUND_FLAG}.cite`]: row.cite,
    ...(row.rollMods ? { [`${base}.${FLAG_ROLL_MODS}`]: { ...row.rollMods, label: effect.name } } : { [`${base}.${FLAG_ROLL_MODS}`]: new foundry.data.operators.ForcedDeletion() }),
  });
  return true;
});

/**
 * Pick the score a wound's prime-requisite part changes. Writes only that part:
 * the changes the previous pick wrote (`prime.changes`) are removed from the list
 * the effect holds its changes in, the new pick's are added, and the labels of
 * the prime parts are replaced; a rolled score of another part, the scar tier and
 * every hand edit stay. A `roll` figure on the prime part keeps the result
 * already rolled (it rolls only where none is stored). Returns
 * whether it wrote: false for a wound with no prime part, a score the part may
 * not name, or no imported row.
 * @param {ActiveEffect} effect a wound on a character
 * @param {string} key the score picked
 * @returns {Promise<boolean>}
 */
export const pickPrime = characterSheetSets.wounds.command(async (effect, key) => {
  const record = isWoundEffect(effect) ? woundOf(effect) : null;
  const join = record ? woundJoin(record) : null;
  const cell = join ? woundCell(join) : null;
  if (!record?.prime || !cell || cell.applied === "none" || !effect.parent || !record.prime.options.includes(key) || record.prime.options.length < 2) return false;
  const scores = Object.fromEntries(SCORES.map((k) => [k, Number(effect.parent._source?.system?.scores?.[k]?.value)]));
  const only = { ...cell, parts: cell.parts.filter((p) => p.kind === "score" && p.attr === "prime") };
  // The stored result of a rolled prime part stands; the pick moves where it lands, never what was rolled.
  const kept = record.labels.filter((l) => l.prime && l.key === "rolled");
  const rolled = (formula) => {
    const held = kept.find((l) => String(l.formula).replace(/^-/, "") === formula);
    return Number.isFinite(held?.result) ? Math.abs(held.result) : rollDice(formula);
  };
  const mech = woundMechanics(only, { scores, primeKeys: record.prime.options, primeRequisite: key, roll: rolled, modifierOf: attributeModifier });
  const inSystem = Array.from(effect._source?.system?.changes ?? []).length > 0;
  const held = foundry.utils.deepClone(Array.from((inSystem ? effect._source.system.changes : effect._source.changes) ?? []));
  for (const gone of record.prime.changes) {
    const at = held.findIndex((c) => c.key === gone.key && c.type === gone.type && String(c.value) === String(gone.value));
    if (at !== -1) held.splice(at, 1);
  }
  held.push(...mech.prime.changes.map((c) => ({ ...c })));
  const base = `flags.${MODULE_ID}.${WOUND_FLAG}`;
  await effect.update({
    [inSystem ? "system.changes" : "changes"]: held,
    [`${base}.prime`]: { key: mech.prime.key, options: record.prime.options, changes: mech.prime.changes },
    [`${base}.labels`]: [...record.labels.filter((l) => !l.prime), ...mech.labels],
  });
  return true;
});

/** Write a bare wound by hand and return its effect: tier none, no join key, no changes. */
export async function addBareWound(actor) {
  const [effect] = await actor.createEmbeddedDocuments("ActiveEffect", [
    { name: loc("wounds.nameBare"), img: WOUND_ICON, disabled: false, flags: { [MODULE_ID]: { [WOUND_FLAG]: bareWound() } } },
  ]);
  return effect ?? null;
}

/** Set the scar tier a wound carries; a value that is not a tier is refused. */
export async function setWoundTier(effect, tier) {
  if (!WOUND_TIERS.includes(tier) || !isWoundEffect(effect)) return;
  await effect.update({ [`flags.${MODULE_ID}.${WOUND_FLAG}.tier`]: tier });
}

/**
 * The statuses of an effect as a comma line of their names, each from
 * `CONFIG.statusEffects` and the id itself where core has no entry. Only the
 * statuses it carries in its own right (`ownStatuses`) are named, not the ones
 * they imply.
 */
function statusLine(effect) {
  return ownStatuses(effect.statuses)
    .map((id) => {
      const config = CONFIG.statusEffects?.find?.((s) => s.id === id);
      return config?.name ? game.i18n.localize(config.name) : id;
    })
    .join(", ");
}

/** A score's name in a label: its key in capitals, or the word for the class's prime requisite. */
const SCORE_NAME = (attr) => (attr === "prime" ? loc("wounds.label.prime") : String(attr ?? "").toUpperCase());

/** A figure as the label shows it: signed, `×` for a scale, `=` for a set, with its unit. */
function figureText(figure, op = "add", unit = null) {
  if (typeof figure !== "number") return String(figure ?? "");
  const text = op === "scale" ? `×${figure < 0 ? -figure : figure}` : op === "set" ? `=${figure}` : signed(figure);
  return unit === "pct" ? `${text}%` : text;
}

/**
 * One label of a wound's record (`woundMechanics`) as the row shows it. A roll
 * part the module wrote reads as its figure, and a modifier it only states
 * carries "by hand".
 */
export function labelText(label) {
  const one = (key, data) => loc(`wounds.label.${key}`, data);
  switch (label.key) {
    case "roll": {
      const note = [label.detail, label.situational ? one("situational") : "", label.hand ? one("byHand") : ""].filter(Boolean).join(", ");
      return `${one(`roll.${label.roll}`, { figure: figureText(label.figure, "add", label.unit) })}${note ? ` (${note})` : ""}`;
    }
    case "score": return one(label.ac ? "scoreAc" : "score", { attr: SCORE_NAME(label.attr), change: figureText(label.figure, label.op) });
    case "rolled": return one("rolled", { attr: SCORE_NAME(label.attr), formula: String(label.formula).replace(/^-/, ""), result: signed(label.result) });
    case "movement": return one(label.of === "expedition" ? "expedition" : "movement", { change: figureText(label.figure, label.op) });
    case "load": return one("load", { stone: Math.round((Number(label.sixths) / 6) * 100) / 100 });
    case "bar": return one("bar", { activity: label.activity });
    case "aid": return one("aid", { count: label.count, item: label.item });
    case "rest": return one("rest", { turns: label.turns, every: label.every });
    case "death": return one("death", { every: label.every });
    case "until": return one("until");
    case "other": return one("other");
    case "deathBand": return one("deathBand");
    default: return "";
  }
}

/**
 * The line a wound's row shows: its statuses, its changes and its labels, or
 * the line that says nothing applied (a row was read and states nothing to
 * apply), or the line that says no row was imported.
 */
export function woundLine(effect, { skipDeath = false } = {}) {
  const record = woundOf(effect);
  const labels = (record?.labels ?? []).filter((l) => !(skipDeath && l.key === "death"));
  const parts = [statusLine(effect), changesLine(effect), ...labels.map(labelText)].filter(Boolean);
  if (parts.length) return parts.join(" · ");
  if (labels.length < (record?.labels.length ?? 0)) return "";
  return record?.applied ? loc("wounds.nothing") : loc("wounds.noRow");
}

/** The table, band and d6 a wound was recorded from, as one line; empty for a wound added by hand. */
export function woundSource(record) {
  if (!record.tableName && !record.band && record.d6 === null) return "";
  const band = record.band ? (record.band[0] === record.band[1] ? `${record.band[0]}` : `${record.band[0]}–${record.band[1]}`) : null;
  return [record.tableName, band, record.d6 !== null ? `d6 ${record.d6}` : null].filter(Boolean).join(" · ");
}

/**
 * "Matched to <table> · <band> · d6 <n> (<page>)" for a wound whose row was applied, else empty.
 * @param {WoundRecord} record
 * @returns {string}
 */
function matchedLine(record) {
  if (!record.join) return "";
  return `${loc("wounds.matched", { source: woundSource(record) })}${record.cite ? ` (${record.cite})` : ""}`;
}

/**
 * The page a wound's table was read from, "" where its row was never applied.
 * @param {WoundRecord} record
 * @returns {string}
 */
export function citeOfRecord(record) {
  return record.cite ?? "";
}

/**
 * The prime-requisite pick a wound's row offers, or null where there is none to
 * make: the cell has no prime part, or the class names one key attribute, which
 * was written at once.
 */
function primeCell(/** @type {WoundRecord} */ record) {
  const prime = record.prime;
  if (!prime || prime.options.length < 2) return null;
  const names = prime.options.map((k) => k.toUpperCase());
  const unbound = prime.options.length === SCORES.length;
  const cite = citeOfRecord(record);
  return {
    label: loc("wounds.label.prime"),
    of: unbound ? loc("wounds.prime.ofAny") : loc("wounds.prime.of", { keys: names.join(", ") }),
    options: [{ key: "", label: loc("wounds.prime.none"), selected: !prime.key }, ...prime.options.map((k, i) => ({ key: k, label: names[i], selected: k === prime.key }))],
    tip: [loc(unbound ? "wounds.prime.tipAny" : "wounds.prime.tip"), cite].filter(Boolean).join(" · "),
  };
}

/**
 * The inputs of a wound's death-save clock: the printed period as the stored
 * cell states it (`every`, null where the cell states no death save) and read as
 * a count and a calendar unit (`period`, null where it is none), the world time
 * the periods are counted from (`base`, the later of the start time core stamps
 * on an effect an actor holds and the time the death-save mechanic was applied,
 * `clockBase`; null where there is neither, and then the wound has no date) and the
 * clock's stored state. The one reader both the row and `wound-death.mjs` use.
 * @param {ActiveEffect.Stored} effect a wound
 * @param {WoundRecord} [record]
 */
export function woundClock(effect, record = woundOf(effect)) {
  const label = record?.labels.find((l) => l.key === "death");
  const state = readClock(effect?.flags?.[MODULE_ID]?.[WOUND_DEATH_FLAG]);
  return {
    every: label?.every ?? null,
    period: label ? periodOf(label.every) : null,
    base: clockBase(effect?.start?.time, state.from),
    state,
  };
}

/** Whether a wound owes its death saves now: it is not suppressed and the character is not dead. */
export const woundOwesSaves = (effect) => !effect.disabled && !effect.parent?.statuses?.has?.(deadStatus());

/**
 * The death-save line a wound's row shows beside its next date, or null where the
 * row stays a label: the cell states no death save, its period is not one the
 * calendar has a unit for, the clock keeps no calendar or the wound has no
 * recording date (`nextDue` answers null), the wound is suppressed or the
 * character is dead. `editable` is the Judge's seat: the date is an input there
 * and text on a player's.
 */
function deathCell(effect, /** @type {WoundRecord} */ record) {
  const clock = woundClock(effect, record);
  const due = clock.every && woundOwesSaves(effect) ? nextDue({ ...clock, span: spanSeconds }) : null;
  if (!due) return null;
  const cite = citeOfRecord(record);
  return {
    line: loc("wounds.death.line", { every: clock.every }),
    date: dateLabel(due.at),
    set: due.set,
    editable: Boolean(game.user?.isGM),
    tip: due.set
      ? loc("wounds.death.tipSet", { was: dateLabel(due.derived) })
      : [loc("wounds.death.tip", { n: due.n, recorded: dateLabel(clock.base) }), cite].filter(Boolean).join(" · "),
  };
}

/**
 * The loyalty penalty a wound's row offers a henchman, or null where it offers
 * none: the character is no henchman with an employer, the wound's category is
 * unknown (a wound made by hand), or this seat may not record a penalty and
 * none is recorded. A wound whose penalty is recorded shows the entry instead of
 * the press. A kind with no imported figure is disabled.
 * @param {Actor} actor
 * @param {ActiveEffect} effect
 * @param {WoundRecord} record
 */
function loyaltyCell(actor, effect, record) {
  const kinds = penaltyKindsOf(record.kind);
  if (!kinds.length || !getManager(actor)) return null;
  const done = woundPenaltyEntry(actor, effect.id);
  if (done) return { recorded: loc(done.entry.compensated ? "wounds.loyalty.recordedLifted" : "wounds.loyalty.recorded", { figure: signed(done.entry.delta), kind: done.entry.note ?? "" }) };
  if (!mayRecordPenalty(actor)) return null;
  const options = kinds.map((key) => {
    const delta = penaltyDelta(key);
    return { key, label: game.i18n.localize(`ACKS-HENCHMEN.penalty.${key}`), figure: delta === null ? "" : signed(delta), disabled: delta === null };
  });
  const first = options.find((o) => !o.disabled) ?? null;
  for (const o of options) o.selected = o === (first ?? options[0]);
  return {
    options,
    figure: first?.figure ?? "",
    none: !first,
    tip: first ? originText(LOYALTY_CHANGES) : loc("wounds.loyalty.noFigure", { cite: blankLoyaltyCite() }),
  };
}

/**
 * Record the loyalty penalty a wound costs its henchman (`recordWoundPenalty`),
 * once per wound, and say so. Returns whether an entry was written.
 * @param {ActiveEffect} effect a wound on a hireling
 * @param {string} kind a key of the penalty kinds the wound's category offers
 */
export async function recordWoundLoyalty(effect, kind) {
  const record = isWoundEffect(effect) ? woundOf(effect) : null;
  if (!record || !effect.parent) return false;
  const done = await recordWoundPenalty(effect.parent, { effectId: effect.id, woundKind: record.kind, kind });
  if (done.ok) ui.notifications?.info(loc("wounds.loyalty.notify", { figure: signed(done.delta), kind: game.i18n.localize(`ACKS-HENCHMEN.penalty.${kind}`) }));
  return done.ok;
}

/**
 * The scarring standing an actor's recorded wounds add up to. A suppressed wound
 * is listed with its tier but adds nothing, and a wound counts its tier as often
 * as its row states (`scarCount`).
 * @param {Actor} actor
 * @param {ReturnType<typeof scarringRule>} [rule] the imported row
 * @param {{exclude?: string|null}} [options] `exclude` is the id of a wound to leave out, one that is being deleted
 * @returns {ReturnType<typeof scarringStanding>}
 */
export function woundStanding(actor, rule = scarringRule(), { exclude = null } = {}) {
  const tiers = woundEffects(actor)
    .filter((e) => !e.disabled && e.id !== exclude)
    .flatMap((e) => {
      const { tier, scarCount } = woundOf(e);
      return tier === "none" ? [tier] : new Array(scarCount ?? 1).fill(tier);
    });
  return scarringStanding(tiers, rule);
}

/**
 * The Wounds and scars section's data for an actor: the standing line over
 * the tier of every enabled wound, and one row per wound, suppressed ones
 * included.
 * @param {Actor} actor
 * @param {{openBuckets?: Set<string>}} [options] `openBuckets` holds the `wound:<id>` keys of the rows shown open
 */
export function buildWoundsSection(actor, { openBuckets = new Set() } = {}) {
  const effects = woundEffects(actor);
  // The scarring row is read where a wound is listed, which the sheet's caller loaded the wounds set for; an actor with none reads no table.
  const rule = effects.length ? scarringRule() : null;
  const standing = woundStanding(actor, rule);
  const tierLabel = (tier) => loc(`wounds.tier.${tier}`);
  const rows = effects.map((effect) => {
    const record = woundOf(effect);
    const key = `wound:${effect.id}`;
    const imported = hasRow(effect);
    const death = deathCell(effect, record);
    return {
      id: effect.id,
      bucket: key,
      name: effect.name,
      img: effect.img,
      line: woundLine(effect, { skipDeath: Boolean(death) }),
      tier: record.tier,
      tierOptions: WOUND_TIERS.map((t) => ({ key: t, label: tierLabel(t), selected: t === record.tier })),
      disabled: Boolean(effect.disabled),
      open: openBuckets.has(key),
      description: plainText(effect.description),
      source: woundSource(record),
      canApply: imported,
      matched: matchedLine(record),
      prime: primeCell(record),
      loyalty: loyaltyCell(actor, effect, record),
      death,
    };
  });
  return {
    rows,
    standing: {
      label: loc("wounds.standing", { tier: tierLabel(standing.tier) }),
      counts: loc("wounds.counts", { minor: standing.minorCount, notable: standing.notableCount, gruesome: standing.gruesomeCount }),
      tip: rule || !effects.length ? "" : loc("wounds.standingTip"),
    },
  };
}

/** The card's foot, repainted from what the character holds: the press, or the "Recorded" line with its Open link. */
function paintFoot(message, root) {
  for (const old of root.querySelectorAll(`.${FOOT}`)) old.remove();
  if (!message?.flags?.acks?.mortalWounds) return;
  const actor = ChatMessage.getSpeakerActor?.(message.speaker) ?? game.actors?.get(message.speaker?.actor);
  if (!actor?.isOwner) return;
  const foot = document.createElement("div");
  foot.className = FOOT;
  const done = woundForMessage(actor, message.uuid);
  if (done) {
    const said = document.createElement("span");
    said.textContent = loc("wounds.recordedOn", { name: actor.name });
    const open = document.createElement("button");
    open.type = "button";
    open.className = `${FOOT}__open`;
    open.textContent = loc("wounds.open");
    open.addEventListener("click", (event) => {
      event.preventDefault();
      woundForMessage(actor, message.uuid)?.sheet?.render(true);
    });
    foot.append(said, open);
  } else {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `${FOOT}__press`;
    button.textContent = loc("wounds.record", { name: actor.name });
    bindCardButton(
      button,
      async () => {
        await recordWound(actor, message);
        paintFoot(message, root);
      },
      { failed: "recording a wound failed" },
    );
    foot.append(button);
  }
  (root.querySelector(".message-content") ?? root).append(foot);
  void bedPress({ actor, message, foot });
}

/**
 * The bed rest of a Mortal Wounds card's foot: the press, or the line that says
 * the wounded is in bed. A Tampering card has none, which only core's table index tells.
 * @param {{actor: object, message: {uuid: string, flags: {acks: {rollResult: object}}}, foot: HTMLElement}} card
 */
async function bedPress({ actor, message, foot }) {
  const record = recordFromRoll(message.flags.acks.rollResult, message.uuid, await coreTables());
  if (record.kind !== "mortal") return;
  if (bedRests(actor).some((effect) => effect.flags[MODULE_ID][BED_REST_FLAG].message === message.uuid)) {
    const said = document.createElement("span");
    said.textContent = game.i18n.localize("ACKS-CHARACTER.bedRest.resting");
    foot.append(said);
    return;
  }
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = game.i18n.localize("ACKS-CHARACTER.bedRest.name");
  button.dataset.tooltip = "ACKS-CHARACTER.bedRest.tip";
  bindCardButton(button, async (_button, event) => startBedRest(actor, await bandOfRecord(record), message.uuid, event), { board: true, failed: "starting a bed rest failed" });
  foot.append(button);
}

/** The book's band a record's roll falls in, 1 to 8, or null where the wound table is not imported. */
const bandOfRecord = characterSheetSets.wounds.command((/** @type {WoundRecord} */ record) => Promise.resolve(woundJoin(record)?.band ?? null));

/** Repaint the foot of every card of the chat log that offers this wound's press, after a wound is made or removed. */
function repaintCards(effect) {
  const uuid = woundOf(effect)?.message ?? effect.flags?.[MODULE_ID]?.[BED_REST_FLAG]?.message;
  if (!uuid || typeof document === "undefined") return;
  const id = uuid.split(".").pop();
  const message = game.messages?.get(id);
  if (!message) return;
  for (const root of document.querySelectorAll(`[data-message-id="${id}"]`)) paintFoot(message, root);
}

/**
 * Wire the press onto core's Mortal Wounds and Tampering with Mortality
 * cards, and keep each card's foot in step with the wounds the character
 * holds. Called once, from the character sheet's init.
 */
export function registerWounds() {
  // A status toggle (the token HUD, the condition palette) ends an effect that
  // holds that status alone, and a wound's effect may: the wound is the record,
  // not the status, so only its row's delete (`woundDeleteOptions`) removes it.
  Hooks.on("preDeleteActiveEffect", (effect, options) => {
    if (!isWoundEffect(effect) || options?.[MODULE_ID]?.[WOUND_DELETE]) return true;
    notifyGuidance("warn", loc("wounds.deleteRefused", { name: effect.name ?? "" }));
    return false;
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const root = elementOf(html);
    if (root) paintFoot(message, root);
  });
  for (const hook of ["createActiveEffect", "deleteActiveEffect"]) Hooks.on(hook, repaintCards);
  // The seat that deleted a mortal wound marks its loyalty entry compensated; a tampering side effect's stays for a Judge to lift.
  Hooks.on("deleteActiveEffect", (effect, _options, userId) => {
    if (userId !== game.user?.id || !isWoundEffect(effect) || !effect.parent) return;
    compensateWoundPenalty(effect.parent, effect.id).catch((error) => console.error(`${MODULE_ID} | a deleted wound's loyalty entry could not be compensated`, error));
  });
}
