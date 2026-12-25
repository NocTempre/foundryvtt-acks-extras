// @ts-check
/**
 * What a project that makes a creature is made of (RR pp. 394-397): the design
 * of a construct, its manufacture, a crossbreed and an undead raised by
 * necromancy. Its record holds a creature's figures, and everything a page
 * works from them is worked here: what it costs, how far the cost raises the
 * throw, and the limits its maker is held to. Pure: the page's figures are the
 * imported `creations` rows, and one that is not read answers null.
 */

import { cleanDesign } from "./item-design.mjs";
import { experimentLevel, experimentView } from "./research-experiment.mjs";

/** The kinds of project that make a creature, or the design of one. */
const CREATURE_KINDS = Object.freeze(["design", "construct", "crossbreed", "necromancy"]);

/**
 * Whether a kind's success is a creature in the world: a design's is a formula.
 * @param {unknown} kind
 */
export const makesCreature = (kind) => isCreatureKind(kind) && kind !== "design";

/** The costs a creature's own figures give, in the order of the panel. */
const WORKED_COSTS = Object.freeze(/** @type {const} */ (["material", "component", "research"]));

/** The marks a creature carries, and the kinds each is asked of. */
const MARKS = Object.freeze({
  undead: Object.freeze(["design", "construct"]),
  unwilling: Object.freeze(["necromancy"]),
  mindless: Object.freeze(["design", "construct", "crossbreed", "necromancy"]),
});

/**
 * @typedef {{hd: number | null, extraHd: number | null, minor: number | null, major: number | null, undead: boolean, unwilling: boolean, mindless: boolean}} Creature `extraHd` is the part of the Hit Dice a design gained past its maker's limit; a disability counts below zero.
 * @typedef {{id: string, level: number | null, craftLevel: number | null, hdTimes: number | null, hdGp: number | null, minorGp: number | null, majorGp: number | null, raise: number | null, raisePer: number | null, unwillingRaise: number | null, bonusPer: number | null, bonus: number | null, bonusCap: number | null, sample: number | null, majors: number | null, minorsPerMajor: number | null}} CreationRow
 * @typedef {{material: number | null, component: number | null, research: number | null}} Costs
 * @typedef {{kind: string, creature: Creature, costs: Costs}} CreatureProject
 * @typedef {(key: string, data?: Record<string, unknown>) => string} Localize
 */

/** @param {unknown} kind */
export const isCreatureKind = (kind) => CREATURE_KINDS.includes(String(kind));

/**
 * A number as stored, else null.
 * @param {unknown} raw
 * @returns {number | null}
 */
function figure(raw) {
  if (raw === null || raw === undefined || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/**
 * What a project makes, cleaned to its shape: a creature, or an item's design; each null for a kind that makes no such thing.
 * @param {{kind?: unknown, creature?: unknown, itemDesign?: unknown}} raw
 */
export const cleanMaking = (raw) => ({ creature: isCreatureKind(raw.kind) ? cleanCreature(raw.creature) : null, itemDesign: raw.kind === "item" ? cleanDesign(raw.itemDesign) : null });

/**
 * A stored creature cleaned to its shape.
 * @param {unknown} stored
 * @returns {Creature}
 */
export function cleanCreature(stored) {
  const raw = /** @type {Record<string, unknown>} */ (stored && typeof stored === "object" ? stored : {});
  const hd = figure(raw["hd"]);
  const extra = figure(raw["extraHd"]);
  return {
    hd: hd !== null && hd > 0 ? hd : null,
    extraHd: extra !== null && extra > 0 ? extra : null,
    minor: figure(raw["minor"]),
    major: figure(raw["major"]),
    undead: raw["undead"] === true,
    unwilling: raw["unwilling"] === true,
    mindless: raw["mindless"] === true,
  };
}

/**
 * The page's row for a kind, null while it is not imported.
 * @param {unknown} tables
 * @param {string} kind
 * @returns {CreationRow | null}
 */
export function creationRow(tables, kind) {
  const { creations } = /** @type {{creations?: CreationRow[]}} */ (tables ?? {});
  return creations?.find((row) => row.id === kind) ?? null;
}

/**
 * What a creature costs by its Hit Dice and abilities; null while a figure it needs is not there.
 * @param {Creature} creature
 * @param {CreationRow | null} row
 * @returns {number | null}
 */
function creatureCost({ hd, minor, major }, row) {
  if (hd === null || !row) return null;
  const parts = [[hd, row.hdGp], [minor ?? 0, row.minorGp], [major ?? 0, row.majorGp]];
  let gp = 0;
  for (const [count, each] of parts) {
    if (count === 0) continue;
    if (each === null || each === undefined) return null;
    gp += /** @type {number} */ (count) * each;
  }
  return Math.max(0, gp);
}

/**
 * The costs a creature's figures give its project: only necromancy is paid in components too.
 * @param {string} kind
 * @param {Creature} creature
 * @param {CreationRow | null} row
 * @returns {Costs}
 */
function workedCosts(kind, creature, row) {
  const gp = creatureCost(creature, row);
  return { material: gp, component: kind === "necromancy" ? gp : null, research: gp };
}

/**
 * A changed project with its costs worked again. A cost a hand typed stays: only one
 * that is blank, or is still what the earlier figures gave, is written.
 * @param {unknown} earlier null for a project being started
 * @param {unknown} changed
 * @param {unknown} tables
 * @returns {unknown}
 */
export function withWorkedCosts(earlier, changed, tables) {
  const before = /** @type {CreatureProject | null} */ (earlier);
  const after = /** @type {CreatureProject} */ (changed);
  if (!isCreatureKind(after.kind)) return after;
  const row = creationRow(tables, after.kind);
  const was = before ? workedCosts(before.kind, before.creature, row) : null;
  const now = workedCosts(after.kind, after.creature, row);
  const costs = { ...after.costs };
  for (const key of WORKED_COSTS) {
    const typed = before !== null && after.costs[key] !== before.costs[key];
    const free = costs[key] === null || costs[key] === was?.[key];
    if (!typed && free && now[key] !== null) costs[key] = now[key];
  }
  return { ...after, costs };
}

/**
 * The creature a design's formula holds: what was designed, and the Hit Dice a breakthrough added past the limit.
 * @param {unknown} project
 * @param {{count: number} | null} aftermath
 * @returns {{creature?: Creature}} empty for a project of another kind
 */
export function designedCreature(project, aftermath) {
  const { kind, creature } = /** @type {CreatureProject} */ (project);
  if (kind !== "design") return {};
  const gained = aftermath?.count ?? 0;
  return { creature: gained > 0 && creature.hd !== null ? { ...creature, hd: creature.hd + gained, extraHd: (creature.extraHd ?? 0) + gained } : creature };
}

/**
 * How far the project's cost raises its throw, null while a figure it needs is not read.
 * @param {unknown} project
 * @param {unknown} tables
 * @returns {number | null}
 */
export function costRaise(project, tables) {
  const { kind, creature, costs } = /** @type {CreatureProject} */ (project);
  const row = creationRow(tables, kind);
  const each = kind === "necromancy" && creature.unwilling ? row?.unwillingRaise : row?.raise;
  if (costs.research === null || !row?.raisePer || each === null || each === undefined) return null;
  return Math.floor(costs.research / row.raisePer) * each;
}

/**
 * The surplus a place's value buys on the throw, in the shape `facilityBonus` reads.
 * @param {CreationRow | null} row
 */
export const creationFacility = (row) => (row ? { present: true, byHand: false, cite: null, bonus: { step: row.bonusPer, size: row.bonus, cap: row.bonusCap } } : null);

/** The kinds whose maker reads the level of effect: a creature is read by its cost, and only a necromancy's substitutes keep the level. */
const LEVEL_KINDS = Object.freeze(["spell", "item", "identify", "ritual", "necromancy"]);

/**
 * The page's limits this project is past, each a key and what its words name.
 * @param {CreatureProject} project
 * @param {unknown} tables
 * @param {{level: number | null, int: number | null}} maker
 * @returns {{key: string, data: Record<string, number>}[]}
 */
function limitsPast({ kind, creature }, tables, { level, int }) {
  const row = creationRow(tables, kind);
  if (!row || level === null) return [];
  /** @type {{key: string, data: Record<string, number>}[]} */
  const past = [];
  if (row.level !== null && level < row.level) past.push(row.craftLevel === null ? { key: "level", data: { n: row.level } } : { key: "levelCraft", data: { n: row.level, craft: row.craftLevel } });
  const most = level * (row.hdTimes ?? 1);
  if (creature.hd !== null && creature.hd - (creature.extraHd ?? 0) > most) past.push({ key: "hd", data: { n: most } });
  if (row.majors !== null && row.minorsPerMajor) {
    const cap = row.majors + Math.max(0, int ?? 0);
    if ((creature.major ?? 0) + (creature.minor ?? 0) / row.minorsPerMajor > cap) past.push({ key: "abilities", data: { n: cap } });
  }
  return past;
}

/**
 * The creature's part of a project as the tab draws it, null for a project of another kind.
 * @param {CreatureProject} project
 * @param {{tables: unknown, loc: Localize, can: boolean, maker: {level: number | null, int: number | null}, known: boolean}} at
 */
function creatureView(project, { tables, loc, can, maker, known }) {
  if (!isCreatureKind(project.kind)) return null;
  const { creature, kind } = project;
  const cite = loc(`cite.${kind}`);
  const boxes = /** @type {const} */ (["hd", "minor", "major", "extraHd"]).filter((key) => key !== "extraHd" || kind === "design" || kind === "construct");
  const warnings = limitsPast(project, tables, maker).map(({ key, data }) => ({ text: loc(`creature.past.${key === "levelCraft" ? "level" : key}`), tip: loc(`creature.pastTip.${key}`, { ...data, cite }) }));
  if (kind === "construct" && !known) warnings.push({ text: loc("creature.past.formula"), tip: loc("creature.pastTip.formula", { cite }) });
  return {
    legend: loc("creature.legend"),
    figures: boxes.map((key) => ({ key, label: loc(`creature.${key}`), tip: loc(`creature.${key}Tip`, { cite }), value: creature[key] ?? "", text: String(creature[key] ?? "") })),
    marks: Object.entries(MARKS).filter(([, kinds]) => kinds.includes(kind)).map(([key]) => ({ key, label: loc(`creature.${key}`), tip: loc(`creature.${key}Tip`, { cite }), checked: creature[/** @type {keyof typeof MARKS} */ (key)] })),
    warnings,
    editable: can,
  };
}

/**
 * The parts of a project the tab draws for what is made and how it is experimented with.
 * @param {unknown} drawn
 * @param {{tables: unknown, loc: Localize, can: boolean, known: boolean, reads: {levelOf: (uuid: string) => number | null, intBonusOf: (uuid: string) => number | null, giftedOf: (uuid: string) => boolean}}} at
 */
export function makingView(drawn, { reads, ...at }) {
  const project = /** @type {CreatureProject & {researcher: string, itemDesign: object | null, experiment: import("./research-experiment.mjs").Experiment}} */ (drawn);
  const { researcher, kind } = project;
  const level = reads.levelOf(researcher);
  return {
    hasLevel: LEVEL_KINDS.includes(kind),
    // An item is priced by its effects in a window of its own (`apps/item-design-window.mjs`).
    design: kind === "item" && (at.can || project.itemDesign !== null) ? { label: at.loc("design"), tip: at.loc("designTip", { cite: at.loc("cite.itemDesign") }) } : null,
    creature: creatureView(project, { ...at, maker: { level, int: reads.intBonusOf(researcher) } }),
    experiment: experimentView(project, { ...at, level: experimentLevel(level, reads.giftedOf(researcher), at.tables) }),
  };
}
