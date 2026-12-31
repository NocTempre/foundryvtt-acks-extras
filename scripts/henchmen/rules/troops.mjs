/**
 * What a hired or trained body of troops is, read from the Judge's imported
 * `wages` tables (RR 114, 169, 316, 430-431, 434, 439-440): the Human Troops
 * rows, the share of veterans, the elite and marine wage additions, the gear
 * every mercenary carries, the Manual of Arms ranks and inspection, the
 * conscripts' qualifying shares and the time and cost of training them. Pure
 * module, no figure of its own: a table that was not imported, a row it lacks
 * or a cell it left blank reads as null, never as zero and never as a stand-in,
 * and nothing here throws. The extractions are
 * `importer/books/rr/table-extractions-henchmen.mjs`.
 *
 * A troop type is the mercenary wage grid's key (`lightInfantry`, `bowman`,
 * `mediumCavalry`, ...), or `conscript` for the untrained line.
 */
import { optCite } from "./tables.mjs";
import { optTable } from "../../lib/tables.mjs";
import { roundHalfEven } from "../../lib/hp-logic.mjs";
import { HUMAN, isDemiHuman, peopleIn, peopleKept } from "../../lib/peoples.mjs";
import { armyTypes, fightsAs, mercenaryMorale, peopleWage } from "./wages.mjs";

/** A finite number from a stored cell, or null for a blank, a dash, a word or a non-finite figure. */
function figure(v) {
  if (v === null || v === undefined || v === "" || typeof v === "boolean") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** The read rows of one table, a missing-row placeholder left out; empty where the table is absent or holds no rows. */
function rowsOf(/** @type {string} */ tableId) {
  const rows = optTable("wages", tableId)?.rows;
  return Array.isArray(rows) ? rows.filter((r) => r && typeof r === "object" && !r.__missing) : [];
}

/** A stored text cell as it stands, or null for a blank or a cell that is not text. */
const text = (v) => (typeof v === "string" && v !== "" ? v : null);

/**
 * A rider's stored cell and its mount's as `{rider, mount}`, null where both are
 * blank. `read` types each cell (`figure` or `text`).
 */
function pairOf(rider, mount, read) {
  const pair = { rider: read(rider), mount: read(mount) };
  return pair.rider === null && pair.mount === null ? null : pair;
}

/**
 * One Human Troops row as the troop row of a type, veteran flag and loadout, or
 * null where the table is not imported, holds no such row, or the row is
 * unread. The loadout letter defaults to "A" (RR 438: the others are at the
 * Judge's discretion); a type that prints one loadout answers to any letter.
 * There is no veteran conscript. Dwarves and elves have rows of their own and no
 * veteran ones, since all of theirs are veterans (RR 430, 439); conscripts are
 * the same of every people. A beastman has no row here.
 *
 * A mounted row prints its rider's figure and its mount's, stored as cells apart:
 * `ac`, `hd` and `hp` are each `{rider, mount}`, `mount` null for a foot row, whose
 * cell is one figure whatever it holds (the conscripts' half hit die). `hd` is the
 * printed hit dice as text (it may carry a modifier, "1-1" or "1+1"), `ac` and
 * `hp` are numbers. `saveClass` is the saving throw code's class letter and `level`
 * its number, the class level the body stands at. `note` is the loadout's gear as
 * printed. Every figure that is blank is null.
 *
 * A crewed row (`crewed`: a mount carrying several riders, a war elephant) keeps
 * the same pair, the rider figure standing for each crew member and the mount
 * figure for the mount. How many riders it carries is the printed label's and
 * is not read, so no total over the crew is derived from the pair, and the
 * row's single `wage` is returned as printed. The grids' attack, damage and
 * battle rating columns are stored and have no reader here.
 *
 * @param {{type: string, veteran?: boolean, loadout?: string|null, people?: string}} spec
 * @returns {{key: string, type: string, veteran: boolean, loadout: string|null, mounted: boolean, crewed: boolean,
 *   ac: {rider: number|null, mount: number|null}|null, move: number|null,
 *   hd: {rider: string|null, mount: string|null}|null, hp: {rider: number|null, mount: number|null}|null,
 *   saveClass: string|null, level: number|null, morale: number|null, wage: number|null,
 *   note: string|null, people?: string}|null}
 */
export function troopRow({ type, veteran = false, loadout = "A", people = HUMAN } = {}) {
  if (!type) return null;
  const rows = rowsOf(troopTable({ type, veteran, people })).filter((r) => r.type === type && peopleIn(r.people) === (type === CONSCRIPT_TYPE ? HUMAN : people));
  const letter = loadout === null || loadout === undefined ? "A" : String(loadout).toUpperCase();
  const row = rows.find((r) => (r.loadout ?? null) === letter) ?? (rows.length === 1 && (rows[0].loadout ?? null) === null ? rows[0] : null);
  if (!row) return null;
  return {
    key: String(row.key ?? ""),
    type,
    veteran: Boolean(veteran),
    loadout: row.loadout ?? null,
    ...peopleKept(peopleIn(row.people)),
    mounted: row.mounted === true,
    crewed: row.crewed === true,
    ac: pairOf(row.ac, row.acMount, figure),
    move: figure(row.move),
    hd: pairOf(row.hd, row.hdMount, text),
    hp: pairOf(row.hp, row.hpMount, figure),
    saveClass: text(row.saveClass),
    level: figure(row.saveLevel),
    morale: figure(row.morale),
    wage: figure(row.wage),
    note: text(row.note),
  };
}

/** The table a troop's row stands in; "" for a people that has none here. */
function troopTable({ type = "", veteran = false, people = HUMAN }) {
  if (people === HUMAN || type === CONSCRIPT_TYPE) return veteran ? "humanTroopsVeteran" : "humanTroops";
  return isDemiHuman(people) ? "demiHumanTroops" : "";
}

/**
 * Every stored row of one people's grid, for humans the regular or the veteran one, as `troopRow` reads it, in
 * table order, the crewed rows included; empty where the table is not imported.
 * @param {{veteran?: boolean, people?: string}} [opts]
 * @returns {NonNullable<ReturnType<typeof troopRow>>[]}
 */
export function troopRows({ veteran = false, people = HUMAN } = {}) {
  return rowsOf(troopTable({ veteran, people }))
    .filter((r) => peopleIn(r.people) === people)
    .map(({ type, loadout }) => troopRow({ type, veteran, loadout: loadout ?? null, people }))
    .filter(Boolean);
}

/** The cookbook id of the kit bundle minted for one stored troop row (`row.key`), so the import that mints it and the hire that gives it meet on the row. */
export const troopKitRef = (rowKey, people = HUMAN) => `def.kit.${people}.${rowKey}`;

/**
 * The troop key a kit suits and a hired stack reads as (`suits.troops`, the stack's service facts): the
 * troop type, with a veteran's under a prefix of its own so a regular stack is never offered a veteran's gear.
 */
export const troopKitKey = ({ type, veteran = false }) => (veteran ? `veteran.${type}` : String(type ?? ""));

/** The class a save cell's letter names; the troop grids print one letter, some in small capitals, and a letter not named here has no class. */
const SAVE_CLASS = Object.freeze({ F: "fighter", D: "dwarven vaultguard", E: "elven spellsword" });

/** The hit points a troop row prints for each body of it (RR 438-440), the rider's of a mounted one; null where none is read. */
export const printedHp = (row) => (Number.isInteger(row?.hp?.rider) && row.hp.rider >= 1 ? row.hp.rider : null);

/** The class name a body of this row stands as, from its save cell, or null where the cell is blank or opens with a letter this table does not name. */
export const troopClassName = (/** @type {{saveClass?: string | null} | null | undefined} */ row) => /** @type {Record<string, string | undefined>} */ (SAVE_CLASS)[(row?.saveClass ?? "").toUpperCase()] ?? null;

/**
 * The share of hired human mercenaries who may be veterans (RR 430), as a
 * fraction of one, or null where it is not imported or is not a share of the whole.
 */
export function veteranShare() {
  const pct = figure(optTable("wages", "veteranShare")?.share);
  return pct !== null && pct >= 0 && pct <= 100 ? pct / 100 : null;
}

/**
 * How many of `humans` hired human mercenaries may be veterans: the whole
 * number the share allows without passing it. Null where the share is not
 * imported or `humans` is not a count.
 */
export function veteranCeiling(humans) {
  const share = veteranShare();
  const count = figure(humans);
  if (share === null || count === null || count < 0) return null;
  return Math.floor(Math.round(count * share * 1e6) / 1e6);
}

/**
 * The three figures of an elite troop's wage addition, `{wageExtra, wageEvery,
 * wageMin}` (a step of regular wage, the gold each step adds, and the least
 * addition), from the Revised Rulebook's copy (RR 434), or null where it is not
 * imported. The beastman stacks read the same three keys from MM p. 55's copy.
 */
export function eliteFigures() {
  const t = optTable("wages", "eliteTroops");
  if (!t) return null;
  const out = { wageExtra: figure(t.wageExtra), wageEvery: figure(t.wageEvery), wageMin: figure(t.wageMin) };
  return Object.values(out).every((v) => v === null) ? null : out;
}

/**
 * The gold an elite troop's monthly wage rises by: `figures.wageExtra` for each
 * `figures.wageEvery` of the regular wage `base`, worked in proportion so a
 * wage between two steps takes a part of one, rounded as the book rounds every
 * figure (RR p. 10, a half to the even whole), and held at `figures.wageMin`.
 * Null where `base` or a figure is not a number or a step is not above zero.
 * @param {number} base the regular monthly wage
 * @param {{wageExtra?: number, wageEvery?: number, wageMin?: number}|null} figures
 * @returns {number|null}
 */
export function eliteAddition(base, figures) {
  const { wageExtra, wageEvery, wageMin } = figures ?? {};
  const b = figure(base);
  const extra = figure(wageExtra);
  const every = figure(wageEvery);
  const least = figure(wageMin);
  if (b === null || extra === null || every === null || least === null || !(every > 0)) return null;
  // The product first: a whole gold figure over a whole step is exact in floating point, so a half is seen as one.
  return Math.max(least, roundHalfEven((b * extra) / every));
}

/**
 * The elite marines (RR 316): `share`, the fraction of a coastal realm's
 * mercenaries that may be elite marines, and `wageExtra`, the gold a month they
 * cost beyond their type's. Either is null where unread; null where the table is not imported.
 * @returns {{share: number|null, wageExtra: number|null}|null}
 */
export function eliteMarines() {
  const t = optTable("wages", "eliteMarines");
  if (!t) return null;
  const pct = figure(t.share);
  return { share: pct !== null && pct >= 0 && pct <= 100 ? pct / 100 : null, wageExtra: figure(t.wageExtra) };
}

/**
 * The gear every mercenary carries beyond his type's loadout (RR 169), as
 * `{all, cavalry, missile}`: each a list of gear names as printed, an item that
 * leads with a count keeping it, or null where that list is
 * unread. Null where the table is not imported.
 */
export function commonGear() {
  const t = optTable("wages", "commonGear");
  if (!t) return null;
  const list = (v) => (Array.isArray(v) && v.length ? v.map(String) : null);
  return { all: list(t.all), cavalry: list(t.cavalry), missile: list(t.missile) };
}

/**
 * The Manual of Arms figures (RR 114): `lightRanks` and `heavyRanks`, the ranks
 * that train the light and the heavy types; `capacity`, the troops one marshal
 * trains at once; and `inspection`, `{turns, per, bonus, lasts, unit}`: an
 * inspection takes `turns` turns for each `per` troops, grants `bonus` to
 * morale, and lasts `lasts` of `unit` ("day"). Any figure unread is null;
 * null where the table is not imported.
 * @returns {{lightRanks: number|null, heavyRanks: number|null, capacity: number|null,
 *   inspection: {turns: number|null, per: number|null, bonus: number|null, lasts: number|null, unit: string|null}}|null}
 */
export function manualOfArms() {
  const t = optTable("wages", "manualOfArms");
  if (!t) return null;
  return {
    lightRanks: figure(t.lightRanks),
    heavyRanks: figure(t.heavyRanks),
    capacity: figure(t.capacity),
    inspection: {
      turns: figure(t.inspectTurns),
      per: figure(t.inspectPer),
      bonus: figure(t.inspectBonus),
      lasts: figure(t.inspectLasts),
      unit: text(t.inspectUnit),
    },
  };
}

/**
 * The troop types a marshal can train (RR 114), in table order, or null where
 * the ranks that open the light and the heavy tiers are not both imported. The
 * page opens types in steps: the light tier (its ranks) trains light infantry
 * and slingers, and with a mounted skill light cavalry, and with a missile skill
 * crossbowmen, bowmen and longbowmen, and horse archers where both bowmen and
 * light cavalry are open; the heavy tier (its ranks) trains heavy infantry, and
 * medium and heavy cavalry where heavy infantry and light cavalry are open, and
 * cataphract cavalry where bowmen and heavy cavalry are open. The page names no
 * other type.
 * @param {{ranks: number, riding?: boolean, missile?: boolean}} who ranks of Manual of Arms, Mounted Combat or Riding, and a missile fighting style or bow Weapon Focus
 * @returns {string[]|null}
 */
export function trainableTypes({ ranks, riding = false, missile = false } = {}) {
  const manual = manualOfArms();
  const light = manual?.lightRanks ?? null;
  const heavy = manual?.heavyRanks ?? null;
  const have = figure(ranks) ?? 0;
  if (light === null || heavy === null) return null;
  const open = new Set();
  if (have >= light) {
    open.add("lightInfantry");
    open.add("slinger");
    if (riding) open.add("lightCavalry");
    if (missile) ["crossbowman", "bowman", "longbowman"].forEach((t) => open.add(t));
    if (open.has("bowman") && open.has("lightCavalry")) open.add("horseArcher");
  }
  if (have >= heavy) {
    open.add("heavyInfantry");
    if (open.has("heavyInfantry") && open.has("lightCavalry")) {
      open.add("mediumCavalry");
      open.add("heavyCavalry");
    }
    if (open.has("bowman") && open.has("heavyCavalry")) open.add("cataphractCavalry");
  }
  const order = ["lightInfantry", "slinger", "bowman", "crossbowman", "longbowman", "lightCavalry", "horseArcher", "heavyInfantry", "mediumCavalry", "heavyCavalry", "cataphractCavalry"];
  return order.filter((t) => open.has(t));
}

/**
 * The fraction of a pool of conscripts that qualifies for a troop type (RR 431),
 * the column of their people over the pool the table is headed by, or null where either is
 * not imported or the type is not in the table.
 */
export function conscriptShare(type, people = HUMAN) {
  const row = rowsOf("conscriptShares").find((r) => r.type === type);
  const pool = figure(optTable("wages", "conscriptPool")?.pool);
  const qualifying = figure(/** @type {Record<string, unknown> | undefined} */ (row)?.[people]);
  return qualifying === null || pool === null || !(pool > 0) ? null : qualifying / pool;
}

/**
 * The time and cost to train conscripts into a troop type (RR 431), per troop:
 * `time` as `{value, unit}` (the table's own unit, "month"), and `training` and
 * `equipment` in gold. Any figure unread is null; null where the table is not
 * imported or holds no row for the type.
 * @param {string} type
 * @returns {{time: {value: number, unit: string}|null, training: number|null, equipment: number|null}|null}
 */
export function troopTraining(type) {
  const row = rowsOf("troopTraining").find((r) => r.type === type);
  if (!row) return null;
  const value = figure(row.timeValue);
  const unit = text(row.timeUnit);
  return {
    time: value !== null && unit ? { value, unit } : null,
    training: figure(row.training),
    equipment: figure(row.equipment),
  };
}

/** The page a troop table or figure was read from (`mercenaryWages`, `humanTroops`, `demiHumanTroops`, `humanTroopsVeteran`, `veteranShare`, `eliteTroops`, `eliteMarines`, `commonGear`, `manualOfArms`, `conscriptShares`, `troopTraining`); null where none is recorded. */
export function troopCite(tableId) {
  return optTable("wages", tableId) ? optCite("wages", tableId) : null;
}

/**
 * The troop types a hired stack of a people can be of, as the stored tables name them:
 * the mercenary wage grid's types in table order, then those of the people's own rows and of
 * the armies' table it does not hold, and the untrained line. A type the page prints a dash for is
 * left out. Empty where neither is imported.
 * @param {string} [people]
 * @returns {string[]}
 */
export function troopTypes(people = HUMAN) {
  const grid = optTable("wages", "mercenaryWages")?.rows;
  /** @type {Set<string>} */
  const types = new Set((Array.isArray(grid) ? grid : []).map((r) => r?.type).filter((t) => typeof t === "string" && t));
  for (const r of troopRows({ people })) if (r.type) types.add(r.type);
  if (people !== HUMAN) for (const type of armyTypes(people)) types.add(type);
  if (people !== HUMAN && troopRow({ type: CONSCRIPT_TYPE })) types.add(CONSCRIPT_TYPE);
  return [...types].filter((type) => fightsAs(type, people));
}

/** The kinds of hired human troop, in the order the Kind select lists them: the wage row a kind reads is `serviceFigures`'. */
export const TROOP_KINDS = Object.freeze(["regular", "veteran", "elite", "eliteMarine"]);

/** The troop type of the untrained line (RR 430-432), which is no mercenary and no part of the veteran share. */
export const CONSCRIPT_TYPE = "conscript";

/**
 * The kind a stack's `service` records (`veteran`, `special`): `regular` for
 * neither, `veteran`, `elite` or `eliteMarine`; null where it records a veteran
 * and a special troop at once, which no table prints.
 * @param {{veteran?: boolean, special?: string|null}|null|undefined} service
 * @returns {"regular"|"veteran"|"elite"|"eliteMarine"|null}
 */
export function kindOf(service) {
  const special = service?.special === "elite" || service?.special === "eliteMarine" ? service.special : null;
  const veteran = service?.veteran === true;
  if (veteran && special) return null;
  return special ?? (veteran ? "veteran" : "regular");
}

/** The `{veteran, special}` a stack's `service` records for a kind; a word that is no kind is regular. */
export function serviceOfKind(kind) {
  return { veteran: kind === "veteran", special: kind === "elite" || kind === "eliteMarine" ? kind : null };
}

/** The trained militia of a dwarven vault or an elven fastness (RR 341, 439). */
export const MILITIA_TYPE = "militia";

/** The people a stack's `service` says it is of, human where it says none. */
export const peopleOf = (/** @type {Service | null | undefined} */ service) => peopleIn(service?.people);

/**
 * How good a body of troops is, in one word, or "" where its `service` names no type: a dwarf's
 * or an elf's mercenary is a veteran and its militia a regular's equal (RR 430).
 * @param {Service | null | undefined} service
 * @returns {"" | "untrained" | "regular" | "veteran" | "elite" | "eliteMarine"}
 */
export function qualityOf(service) {
  if (!service?.type) return "";
  if (service.type === CONSCRIPT_TYPE) return "untrained";
  const kind = kindOf(service);
  if (kind === "elite" || kind === "eliteMarine") return kind;
  if (isDemiHuman(peopleOf(service))) return service.type === MILITIA_TYPE ? "regular" : "veteran";
  return service.veteran ? "veteran" : "regular";
}

/** What a stack keeps of where its troops came from, whatever they are trained into (`engine/army.mjs`). */
const ORIGIN_KEYS = Object.freeze(/** @type {const} */ (["source", "domain", "raisedAt", "shift", "qualify", "unpaid", "home", "people"]));

/** @typedef {{type?: string, veteran?: boolean, special?: string | null, source?: string, domain?: string, raisedAt?: number, shift?: number, qualify?: number, unpaid?: boolean, home?: boolean, people?: string}} Service */

/** @type {(stack: unknown) => Service} What a stack's `service` says; nothing for a stack that has none. */
export const serviceIn = (stack) => /** @type {{service?: Service} | null | undefined} */ (stack)?.service ?? {};

/** The part of a stack's `service` that says where its troops came from. */
export const originOf = (/** @type {Service} */ service) => Object.fromEntries(ORIGIN_KEYS.flatMap((key) => (service[key] === undefined ? [] : [[key, service[key]]])));

/** A stack's base morale by its kind, with what its people's mood moved it by as they were raised (`service.shift`, RR 432); null where the kind's figure is not stored. */
export function serviceMorale(/** @type {Service} */ service) {
  const { morale } = /** @type {{morale: number | null}} */ (serviceFigures(/** @type {never} */ (service)) ?? { morale: null });
  return morale === null ? null : morale + (service.shift ?? 0);
}

/**
 * What a body of a hired human stack is paid and starts at, by its `service`
 * (`type`, `veteran`, `special`), read from the stored tables. A regular troop
 * is the mercenary grid's row of its type (the Human Troops row where the grid
 * has none); a veteran's wage and morale are the veteran grid's row of the same
 * type (RR 440); an elite troop or an elite marine is the regular wage plus the
 * addition (`eliteAddition` over the elite figures, RR 434, or the marines'
 * wage extra, RR 316) at the regular morale. A figure that is not read is null,
 * never the regular one standing in: a stack whose figure is null bills nothing.
 * Null where `service` names no type. A people other than human is read from its
 * own columns and rows (RR 429, 439): a dwarven or elven veteran is the row all
 * of theirs stand in, and no page prints a beastman veteran.
 *
 * `base` is the regular wage an addition stands on, `extra` the addition, and
 * `cite` and `extraCite` the pages they were read from (null where none is
 * recorded). `reason` is blank where the wage is read, else `kind` (both a veteran
 * and a special troop recorded), `noRow` (no veteran row), `noBase` (no regular
 * wage) or `noExtra` (no addition).
 * @param {{type?: string, veteran?: boolean, special?: string|null, people?: string}|null|undefined} service
 * @returns {{kind: string|null, each: number|null, morale: number|null, base: number|null, extra: number|null,
 *   cite: string|null, extraCite: string|null, reason: string}|null}
 */
export function serviceFigures(service) {
  const type = service?.type ? String(service.type) : "";
  if (!type) return null;
  const stated = kindOf(service);
  const people = peopleOf(service);
  const kind = stated === "veteran" && isDemiHuman(people) ? "regular" : stated;
  const out = { kind, each: null, morale: null, base: null, extra: null, cite: null, extraCite: null, reason: "" };
  if (kind === null) return { ...out, reason: "kind" };
  const gridWage = figure(peopleWage(type, people));
  const row = troopRow({ type, people });
  const rowWage = gridWage === null ? row?.wage ?? null : null;
  const regular = gridWage ?? rowWage;
  const regularCite = gridWage !== null ? troopCite("mercenaryWages") : rowWage !== null ? troopCite(troopTable({ type, people })) : null;
  const regularMorale = mercenaryMorale(type, people) ?? (people === HUMAN ? null : row?.morale ?? null);
  if (kind === "regular") return { ...out, each: regular, morale: regularMorale, base: regular, cite: regularCite, reason: regular === null ? "noBase" : "" };
  if (kind === "veteran") {
    const veteran = troopRow({ type, veteran: true, people });
    const each = veteran?.wage ?? null;
    return { ...out, each, morale: veteran?.morale ?? null, cite: troopCite("humanTroopsVeteran"), reason: !veteran ? "noRow" : each === null ? "noBase" : "" };
  }
  const extra = regular === null ? null : kind === "elite" ? eliteAddition(regular, eliteFigures()) : eliteMarines()?.wageExtra ?? null;
  const reason = regular === null ? "noBase" : extra === null ? "noExtra" : "";
  return { ...out, each: reason ? null : regular + extra, morale: regularMorale, base: regular, extra, cite: regularCite, extraCite: troopCite(kind === "elite" ? "eliteTroops" : "eliteMarines"), reason };
}

/**
 * Whether `addVeterans` more veterans fit the share (RR 430) once `addHumans`
 * more human mercenaries are hired, beside the `veterans` of `humans` already
 * hired: true or false, or null where the share is not imported.
 * @param {{humans: number, veterans: number, addHumans: number, addVeterans: number}} counts
 * @returns {boolean|null}
 */
export function veteranFits({ humans, veterans, addHumans, addVeterans }) {
  const ceiling = veteranCeiling((figure(humans) ?? 0) + (figure(addHumans) ?? 0));
  return ceiling === null ? null : (figure(veterans) ?? 0) + (figure(addVeterans) ?? 0) <= ceiling;
}

/**
 * The most heads one line of a hire may take: what its market row still holds
 * beside the row's other lines (`cap` less `rowOthers`) and, for a Player's
 * veteran line, as many as the share of the employer's human mercenaries allows
 * once this hire's other heads (`allOthers`, `otherVeterans` of them veterans)
 * are counted. A Judge's seat is held by the row alone.
 * @param {{cap: number, rowOthers: number, allOthers: number, otherVeterans: number, kind: string, judge: boolean, humans: number, veterans: number}} line
 * @returns {number}
 */
export function lineLimit({ cap, rowOthers, allOthers, otherVeterans, kind, judge, humans, veterans }) {
  const room = Math.max(0, (figure(cap) ?? 0) - (figure(rowOthers) ?? 0));
  if (judge || kind !== "veteran") return room;
  for (let n = room; n > 0; n--) {
    if (veteranFits({ humans, veterans, addHumans: (figure(allOthers) ?? 0) + n, addVeterans: (figure(otherVeterans) ?? 0) + n }) === true) return n;
  }
  return 0;
}

/**
 * The kinds one troop type is offered in, for the seat that asks: a Judge's seat
 * every kind, a Player's the regular and the veteran only. A kind is `unread`
 * where the figure it bills is not stored (a Judge is warned, and a Player's is
 * held off, `disabled`), and a Player's veteran is held off as well where the
 * share is not imported. The veterans apart are the humans' alone (RR 430).
 * @param {string} type
 * @param {{judge: boolean, people?: string}} seat
 * @returns {{kind: string, unread: boolean, disabled: boolean}[]}
 */
export function kindOptions(type, { judge, people = HUMAN }) {
  const unread = (kind) => serviceFigures({ type, people, ...serviceOfKind(kind) })?.each == null;
  return TROOP_KINDS.filter((kind) => people === HUMAN || kind !== "veteran").filter((kind) => judge || kind === "regular" || kind === "veteran").map((kind) => {
    const gone = kind !== "regular" && unread(kind);
    const heldOff = kind === "veteran" && veteranShare() === null;
    return { kind, unread: gone, disabled: !judge && kind !== "regular" && (gone || heldOff) };
  });
}
