/* global game, Hooks, fromUuidSync */
/**
 * The monthly wage of one living body of each stack of a hired unit, as the
 * group card stores it (`flags["acks-extras"].service.wage`, `{[stack.key]:
 * {each, troop?}}`, `each` null a stack with no figure read, which bills nothing;
 * a beastman troop line adds `troop`, its own `{each, base, extra, cite, eliteCite}`,
 * which the group sheet's wage row shows beside the bill). The unit's bill, the group sheet's row line and the wage reminder
 * read it, so none of them reads a table. It is computed from the mercenary grid, the troop rows
 * and the beastman troop tables (`bodyWageFigure`), written by the update that changes
 * a card's stacks, and recomputed on every card when a table it reads is written
 * (the figure keeper). A card the keeper has not reached holds none, and its
 * stacks' figures are read inside `peeking`.
 *
 * A unit's capability (the command its officer brings) is not stored here:
 * `officerUnitFields` writes it onto the card (`system.unit`) when the officer
 * is set.
 */
import { MODULE_ID } from "./constants.mjs";
import { StoredFigure, ABSENT } from "../lib/rules/stored-figure.mjs";
import { figureKeeper } from "../lib/rules/figure-keeper.mjs";
import { peeking } from "../lib/tables.mjs";
import { GROUP_ACTOR_TYPE, groupAncestors } from "../lib/group-logic.mjs";
import { peopleWage } from "./rules/wages.mjs";
import { kindOf, peopleOf, serviceFigures, troopRow } from "./rules/troops.mjs";
import { troopWage } from "../monsters/troop-wage.mjs";
import { importedKits } from "../monsters/kits.mjs";
import { importedOrganisation } from "../monsters/organisation.mjs";
import { henchmenSets } from "./rules.mjs";

/**
 * What a stack's wage reads of a stack: its service kind and the label of its template.
 * @typedef {{service?: {type?: string, veteran?: boolean, special?: string | null, wageTyped?: number | null, unpaid?: boolean, home?: boolean} | null, template?: {label?: string} | null}} WageStack
 */

/** The beastman tables a stack's wage falls back on, as `troopWage` takes them, with the pages the row's tip names. */
export const unitWageTables = () => {
  const kits = importedKits();
  const { figures, cite } = importedOrganisation().organisation;
  return { troops: kits.troops, figures, cite: kits.troopsCite ?? null, eliteCite: cite ?? null };
};

/**
 * A beastman troop line's wage as the row shows it.
 * @typedef {{each: number | null, base: number | null, extra: number | null, cite: string | null, eliteCite: string | null}} TroopLine
 */

/**
 * The monthly wage of one living body of a hired unit's `stack` as `{each}`
 * (`each` null where no figure is read, which bills nothing), with a beastman
 * troop line's `troop` figure, which a stack billed by its service type carries too. The first figure read answers: the
 * mercenary grid's row of the stack's service type (`service.type`, RR 166-168),
 * the Human Troops row of that type (`troopRow`, RR 439), a generated beastman
 * stack's troop row with the elite addition for a special troop (`troopWage`,
 * RR 441, MM 55), then the grid row of the stack's label. A veteran, an elite
 * troop and an elite marine (`service.veteran`, `service.special`) are billed by
 * their own figure alone (`serviceFigures`): one not read bills nothing, never the
 * regular wage in its place. `read` hands the beastman tables, read once for the
 * whole bill. A wage a hand typed on the stack (`service.wageTyped`) stands over
 * all of them, with what the tables answer beside it as `worked`.
 */
/**
 * @param {WageStack} stack
 * @param {() => {troops?: object[], figures?: object, cite?: string | null, eliteCite?: string | null}} read
 * @returns {{each: number | null, troop?: TroopLine, worked?: number | null}}
 */
export function bodyWageFigure(stack, read) {
  const worked = workedWage(stack, read);
  const typed = stack.service?.wageTyped;
  // Troops who serve without wages, and those sent home, bill nothing; what their kind earns stays beside it (RR 432-433).
  if (!Number.isFinite(typed) && (stack.service?.unpaid === true || stack.service?.home === true)) return { ...worked, each: 0, worked: worked.each };
  return Number.isFinite(typed) ? { ...worked, each: Number(typed), worked: worked.each } : worked;
}

/**
 * What the tables answer for one body of `stack`, whatever a hand typed.
 * @param {WageStack} stack
 * @param {() => {troops?: object[], figures?: object, cite?: string | null, eliteCite?: string | null}} read
 * @returns {{each: number | null, troop?: TroopLine}}
 */
function workedWage(stack, read) {
  const type = stack.service?.type;
  const tables = read();
  const found = troopWage(stack, tables);
  const line = found ? { troop: { each: found.each, base: found.base, extra: found.extra, cite: tables.cite ?? null, eliteCite: tables.eliteCite ?? null } } : {};
  if (type && kindOf(stack.service) !== "regular") return { each: serviceFigures(stack.service)?.each ?? null, ...line };
  const people = peopleOf(stack.service);
  const grid = (key) => (key ? peopleWage(key, people) : null);
  const gridWage = grid(type);
  if (gridWage != null) return { each: gridWage, ...line };
  const rowWage = type ? troopRow({ type, people })?.wage ?? null : null;
  if (rowWage != null) return { each: rowWage, ...line };
  return found ? { each: found.each, ...line } : { each: grid(stack.template?.label) ?? null };
}

/** The stored figure of `stack` on `card`, or undefined where nothing of this shape is stored for it (an older shape reads as nothing). */
const storedFigure = (card, stack) => {
  const stored = card?.flags?.[MODULE_ID]?.service?.wage;
  const figure = stored && Object.hasOwn(stored, stack?.key) ? stored[stack.key] : undefined;
  return figure && typeof figure === "object" ? figure : undefined;
};

/**
 * The wage figure of one living body of `stack` on `card`: the stored figure,
 * else (a card nothing has stored yet) the tables read inside `peeking`.
 * @param {Actor} card the group card holding the stack
 * @param {object} stack
 * @param {() => object} [read] the beastman tables, memoised by a caller reading many stacks
 * @returns {{each: number|null, troop?: TroopLine, worked?: number|null}|null}
 */
export function stackWage(card, stack, read = unitWageTables) {
  return storedFigure(card, stack) ?? peeking(() => bodyWageFigure(stack, read));
}

/** The monthly wage of one living body of `stack` on `card` (`stackWage`'s `each`); null bills nothing. */
export function stackEach(card, stack, read = unitWageTables) {
  return stackWage(card, stack, read)?.each ?? null;
}

/** Whether a card is part of a hired unit: it has an employer, or sits inside a card that has. */
const hiredCard = (card) =>
  Boolean(card.system?.unit?.employerUuid) || groupAncestors(card).some((uuid) => Boolean(fromUuidSync(uuid)?.system?.unit?.employerUuid));

/** The version the stored figure is at: the figure keeper recomputes a card stored at an older one. */
const WAGE_FIGURE_VERSION = 5;

/** The stacks' wage figure; see the file header. */
class UnitWageFigure extends StoredFigure {
  id = "unitWage";

  /** Raised so the first `ready` of a world updated to this figure stores it on the cards it holds. */
  version = WAGE_FIGURE_VERSION;

  /** The mercenary grid, the human troop rows and their elite figures, and the beastman troops and elite addition. */
  tables = { wages: ["mercenaryWages", "demiHumanTroops", "veteranShare", "eliteTroops", "eliteMarines", "commonGear"], monsters: ["beastmanTroops", "beastmanOrganisation"], armyTables: ["mercenaryWages"] };

  absent = ABSENT.KEEP;

  /** The `unit` set: the wages and the monsters documents a stack's wage reads. */
  get set() {
    return henchmenSets.unit;
  }

  targets() {
    return (game.actors ?? []).filter((actor) => actor.type === GROUP_ACTOR_TYPE);
  }

  /** `{[stack.key]: gp|null}` for a card that is part of a hired unit or holds a stack with a troop type; undefined for any other. */
  compute(card) {
    const stacks = card.system?.stacks ?? [];
    if (!stacks.length || !(hiredCard(card) || stacks.some((stack) => stack.service?.type))) return undefined;
    let tables = null;
    const read = () => (tables ??= unitWageTables());
    return Object.fromEntries(stacks.map((stack) => [stack.key, bodyWageFigure(stack, read)]));
  }

  read(card) {
    return card?.flags?.[MODULE_ID]?.service?.wage;
  }

  update(card, value) {
    if (value === undefined) return null;
    return this.differs(card, value) ? { [`flags.${MODULE_ID}.service.wage`]: value } : null;
  }
}

/** The unit wage figure, registered with the keeper. */
export const unitWageFigure = figureKeeper.register(new UnitWageFigure());

/** Store a card's wage figures where they differ from what it holds: an entry of the `unit` set, so the tables load first and a card is never written from a table that did not. */
const settleUnitWage = henchmenSets.unit.command(async (card) => {
  const value = unitWageFigure.compute(card);
  const data = unitWageFigure.update(card, value);
  if (data) await card.update(data);
}, { refuse: () => null });

/**
 * Hook a group card's creation and its update to the figure: the seat that wrote
 * the stacks stores the wages they bill. Registered once, at `init`.
 */
export function installUnitWage() {
  const settle = (card) => settleUnitWage(card).catch((error) => console.error(`${MODULE_ID} | a unit's wage could not be stored`, error));
  Hooks.on("createActor", (card, _options, userId) => {
    if (card.type === GROUP_ACTOR_TYPE && userId === game.userId && card.system?.stacks?.length) void settle(card);
  });
  Hooks.on("updateActor", (card, changes, _options, userId) => {
    if (card.type === GROUP_ACTOR_TYPE && userId === game.userId && changes?.system && ("stacks" in changes.system || "unit" in changes.system)) void settle(card);
  });
}
