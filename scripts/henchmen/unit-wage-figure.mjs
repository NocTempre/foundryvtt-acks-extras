/* global game, Hooks, fromUuidSync */
/**
 * The monthly wage of one living body of each stack of a hired unit, as the
 * group card stores it (`flags["acks-extras"].service.wage`, `{[stack.key]:
 * gp|null}`, null a stack with no figure read, which bills nothing). The unit's
 * bill, the group sheet's row line and the wage reminder read it, so none of
 * them reads a table. It is computed from the mercenary grid, the troop rows
 * and the beastman troop tables (`bodyWage`), written by the update that changes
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
import { mercenaryWage } from "./rules/wages.mjs";
import { kindOf, serviceFigures, troopRow } from "./rules/troops.mjs";
import { troopWage } from "../monsters/troop-wage.mjs";
import { importedKits } from "../monsters/kits.mjs";
import { importedOrganisation } from "../monsters/organisation.mjs";
import { henchmenSets } from "./rules.mjs";

/** The beastman tables a stack's wage falls back on, as `troopWage` takes them. */
export const unitWageTables = () => ({ troops: importedKits().troops, figures: importedOrganisation().organisation.figures });

/**
 * The monthly wage of one living body of a hired unit's `stack`, or null where
 * no figure is read, which bills nothing. The first figure read answers: the
 * mercenary grid's row of the stack's service type (`service.type`, RR 166-168),
 * the Human Troops row of that type (`troopRow`, RR 439), a generated beastman
 * stack's troop row with the elite addition for a special troop (`troopWage`,
 * RR 441, MM 55), then the grid row of the stack's label. A veteran, an elite
 * troop and an elite marine (`service.veteran`, `service.special`) are billed by
 * their own figure alone (`serviceFigures`): one not read bills nothing, never the
 * regular wage in its place. `read` hands the beastman tables, read once for the
 * whole bill.
 */
export function bodyWage(stack, read) {
  const type = stack.service?.type;
  if (type && kindOf(stack.service) !== "regular") return serviceFigures(stack.service)?.each ?? null;
  const grid = (key) => (key ? mercenaryWage(key) : null);
  const gridWage = grid(type);
  if (gridWage != null) return gridWage;
  const rowWage = type ? troopRow({ type })?.wage ?? null : null;
  if (rowWage != null) return rowWage;
  const troop = troopWage(stack, read());
  return troop ? troop.each : grid(stack.template?.label);
}

/** The figure `card` stores for `stack`: a number, null where none was read, or undefined where nothing is stored for it. */
const storedEach = (card, stack) => {
  const stored = card?.flags?.[MODULE_ID]?.service?.wage;
  return stored && Object.hasOwn(stored, stack?.key) ? stored[stack.key] : undefined;
};

/**
 * The monthly wage of one living body of `stack` on `card`: the stored figure,
 * else (a card nothing has stored yet) the tables read inside `peeking`, which
 * answers null while they load. Null bills nothing.
 * @param {Actor} card the group card holding the stack
 * @param {object} stack
 * @param {() => object} [read] the beastman tables, memoised by a caller reading many stacks
 * @returns {number|null}
 */
export function stackEach(card, stack, read = unitWageTables) {
  const stored = storedEach(card, stack);
  return stored !== undefined ? stored : peeking(() => bodyWage(stack, read));
}

/** Whether a card is part of a hired unit: it has an employer, or sits inside a card that has. */
const hiredCard = (card) =>
  !!card.system?.unit?.employerUuid || groupAncestors(card).some((uuid) => !!fromUuidSync(uuid)?.system?.unit?.employerUuid);

/** The stacks' wage figure; see the file header. */
class UnitWageFigure extends StoredFigure {
  id = "unitWage";

  /** Raised from 1 so the first `ready` of a world updated to this figure stores it on the cards it holds. */
  version = 2;

  /** The mercenary grid, the human troop rows and their elite figures, and the beastman troops and elite addition. */
  tables = { wages: ["mercenaryWages", "veteranShare", "eliteTroops", "eliteMarines", "commonGear"], monsters: ["beastmanTroops", "beastmanOrganisation"] };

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
    return Object.fromEntries(stacks.map((stack) => [stack.key, bodyWage(stack, read) ?? null]));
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
const settleUnitWage = henchmenSets.unit.command(async function settleUnitWage(card) {
  const value = unitWageFigure.compute(card);
  const data = unitWageFigure.update(card, value);
  if (data) await card.update(data);
}, { refuse: () => null });

/**
 * Hook a group card's creation and its update to the figure: the seat that wrote
 * the stacks stores the wages they bill. Registered once, at `init`.
 */
export function installUnitWage() {
  const settle = (card) => settleUnitWage(card).catch((err) => console.error(`${MODULE_ID} | a unit's wage could not be stored`, err));
  Hooks.on("createActor", (card, _options, userId) => {
    if (card.type === GROUP_ACTOR_TYPE && userId === game.userId && card.system?.stacks?.length) void settle(card);
  });
  Hooks.on("updateActor", (card, changes, _options, userId) => {
    if (card.type === GROUP_ACTOR_TYPE && userId === game.userId && changes?.system && ("stacks" in changes.system || "unit" in changes.system)) void settle(card);
  });
}
