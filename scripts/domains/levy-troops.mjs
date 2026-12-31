// @ts-check
/**
 * The troops a domain has to do with, read off the groups of the world: those
 * its own people gave, and those that keep its garrison (RR 341, 430-433). Reads
 * only; `levies.mjs` calls them up.
 */
import { LEVY_KINDS, isLevyKind, mostOf, poolOf, trainedMost } from "./levies-logic.mjs";
import { figureAt } from "./month-logic.mjs";
import { MODULE_ID } from "../lib/constants.mjs";
import { worldGroups } from "../lib/group-logic.mjs";
import { isDemiHuman, peopleOfLand, strongholdPeople } from "../lib/peoples.mjs";
import * as services from "../lib/services.mjs";
import { optTable } from "../lib/tables.mjs";

/** @typedef {import("./month.mjs").DomainActor} DomainActor */
/** @typedef {import("./levies-logic.mjs").LevyFigures} LevyFigures */
/** @typedef {import("./levies-logic.mjs").LevyKind} LevyKind */
/** @typedef {import("./levies-logic.mjs").Pool} Pool */
/** @typedef {import("../henchmen/engine/army.mjs").Troops} Troops */
/** @typedef {import("../henchmen/engine/army.mjs").Group} Group */

/** The army service, as `henchmen/engine/army.mjs` registers it. */
/** @typedef {{armyOf: typeof import("../henchmen/engine/army.mjs").armyOf, addTroops: typeof import("../henchmen/engine/army.mjs").addTroops, dropTroops: (group: Group, stackKey: string, count: number) => Promise<number>, setService: (group: Group, stackKey: string, change: import("../henchmen/engine/army.mjs").Service) => Promise<unknown>, fold: (group: Group) => Promise<void>, newCompany: (leader: Actor.Stored | null, how: {name: string, loyalty?: number | null, ownership?: object}) => Promise<Group | null>, split: (group: Group, stackKey: string, count: number) => Promise<string | null>, unitsUnder: (leader: Actor.Stored | null) => Group[], offer: (place: Actor.Stored, row: {type: string, people?: string, troops: number, leader: string}) => Promise<{error?: string}>, types: (people?: string) => string[], title: (type: string, people?: string) => string, wage: (type: string, people?: string) => number | null, fights: (type: string, people?: string) => boolean, quality: (service: {type?: string, people?: string}) => string, row: (kind: {type: string, veteran?: boolean, people?: string}) => {wage: number | null} | null, ready: () => Promise<unknown>}} ArmyService */

/** @returns {ArmyService | null} */
export const army = () => /** @type {ArmyService | null} */ (/** @type {unknown} */ (services.get("army")));

/** The flag of a group that keeps a domain's garrison: that domain's uuid. */
export const FLAG_GARRISON = "garrison";

/** The page's figures for levies, null with none imported. */
export const levyFigures = () => /** @type {LevyFigures | null} */ (optTable("domain", "levies"));

const groups = () => /** @type {Group[]} */ (worldGroups());

/** The bodies the domain's own people gave, wherever they serve. */
const levied = (/** @type {DomainActor} */ domain) => groups().flatMap(({ system }) => system.stacks).filter(({ service }) => service.domain === domain.uuid);

/**
 * How many of a kind serve, come, wait at home and were lost.
 * @param {DomainActor} domain
 * @param {LevyKind} kind
 */
function heldOf(domain, kind) {
  const bodies = levied(domain).filter(({ service }) => service.source === kind);
  const sum = (/** @type {boolean} */ home) => bodies.filter(({ service }) => (service.home === true) === home).reduce((n, { size }) => n + size.current, 0);
  const rows = domain.system.levies.filter((row) => row.kind === kind);
  // Those called back from home are still counted in the body they answer from.
  const back = rows.filter(({ stackKey }) => stackKey !== "").reduce((n, { troops }) => n + troops, 0);
  return { serving: sum(false), coming: rows.reduce((n, { troops }) => n + troops, 0), home: Math.max(0, sum(true) - back), dead: domain.system.levyDead[kind] };
}

/** What this month's vagaries make of a levy: a share more or fewer, and how many times the usual can learn a trade. */
export function levyEffects(/** @type {DomainActor} */ domain) {
  const service = /** @type {{of: (domain: DomainActor) => {key: string, value: number}[]} | null} */ (services.get("troop-effects"));
  const rows = service?.of(domain) ?? [];
  return {
    levyPct: rows.reduce((n, { key, value }) => (key === "levyPct" ? n + value : n), 0),
    qualify: rows.reduce((n, { key, value }) => (key === "levyTraining" ? n * value : n), 1),
  };
}

/** The peasant families a levy is counted over. */
export const levyFamilies = (/** @type {DomainActor} */ { system }) => system.territory.reduce((n, row) => n + row.families, 0);

/** The trained militia of a vault or a fastness, as the troop tables key it (RR 341). */
export const TRAINED = "militia";

/** @type {(land: DomainActor["system"]["land"]) => boolean} Whether a domain's militia is trained and armed: a vault's dwarves and a fastness's elves, once their row is read (RR 354-355). */
export function trainsMilitia(land) {
  const people = peopleOfLand(land);
  return isDemiHuman(people) && strongholdPeople(land.kind) === people && army()?.types(people).includes(TRAINED) === true;
}

/** The most militia a domain gives: a vault's or a fastness's by what the ordinary garrison would pay for (RR 341, 354-355). */
function militiaOf(/** @type {DomainActor} */ { system: { land } }, /** @type {number} */ families, /** @type {number | null} */ usual, /** @type {number} */ levyPct) {
  if (!trainsMilitia(land)) return usual;
  return trainedMost(families, figureAt(optTable("domain", "expenses"), "garrison", "min"), army()?.wage(TRAINED, peopleOfLand(land)) ?? null, levyPct) ?? usual;
}

/**
 * How each kind of levy stands.
 * @param {DomainActor} domain
 * @returns {Record<LevyKind, Pool>}
 */
export function poolsOf(domain) {
  const [families, figures, { levyPct }] = [levyFamilies(domain), levyFigures(), levyEffects(domain)];
  return /** @type {Record<LevyKind, Pool>} */ (Object.fromEntries(LEVY_KINDS.map((kind) => {
    const usual = mostOf(kind, families, figures, levyPct);
    return [kind, poolOf(kind === "militia" ? militiaOf(domain, families, usual, levyPct) : usual, heldOf(domain, kind))];
  })));
}

/** How many of the domain's militia are away from their families, those on their way included (RR 432). */
export function militiaAway(/** @type {DomainActor} */ domain) {
  const { serving, coming } = heldOf(domain, "militia");
  return serving + coming;
}

/** Every body of troops the domain's window lists: those its people gave and those its ruler leads. */
export function troopsOf(/** @type {DomainActor} */ domain, /** @type {Actor.Stored | null} */ ruler) {
  const service = army();
  if (!service) return [];
  const tops = new Set([...service.unitsUnder(ruler), ...groups().filter((group) => group.getFlag(MODULE_ID, FLAG_GARRISON) === domain.uuid || group.system.stacks.some((stack) => stack.service.domain === domain.uuid))]);
  /** @type {Map<string, Troops>} */
  const all = new Map();
  for (const top of tops) for (const unit of service.armyOf(top).units) all.set(`${unit.group.uuid}.${unit.stack}`, unit);
  return [...all.values()];
}

/** Whether a group keeps the domain's garrison. */
export const isGarrison = (/** @type {DomainActor} */ domain, /** @type {Group} */ group) => group.getFlag(MODULE_ID, FLAG_GARRISON) === domain.uuid;

/** What figures come to, null where there is none or one was not read. */
export const summed = (/** @type {(number | null)[]} */ figures) => (figures.length === 0 ? null : figures.reduce((sum, figure) => (sum === null || figure === null ? null : sum + figure), /** @type {number | null} */ (0)));

/**
 * What the troops of the domain's garrison are paid a month, the trained militia at home counted at what their kind earns (RR 432); null where no group keeps it or a wage was not read.
 * @param {DomainActor} domain
 * @returns {number | null}
 */
export function garrisonWages(domain) {
  const service = army();
  if (!service) return null;
  /** @type {Map<string, number | null>} */
  const paid = new Map();
  for (const group of groups()) {
    const kept = isGarrison(domain, group);
    for (const unit of service.armyOf(group).units) {
      const own = isLevyKind(unit.source) && unit.domain === domain.uuid && unit.home && unit.type !== "conscript";
      if (own || (kept && !unit.home)) paid.set(`${unit.group.uuid}.${unit.stack}`, own ? unit.worth : unit.wage);
    }
  }
  return summed([...paid.values()]);
}
