// @ts-check
/* global Hooks, game */
/**
 * What a skirmish says to the morale throw of a platoon (SKS 6, 8): how many it
 * has lost and faces, whose voice steadies it, and that one resolved to fight
 * to the death throws no more.
 */
import { automated, unswitched } from "../lib/automations.mjs";
import { sceneFeetPerPixel } from "../lib/distance-units.mjs";
import { bodyDown } from "../lib/hp-logic.mjs";
import * as services from "../lib/services.mjs";
import { HOOKS } from "../influence/constants.mjs";
import { attachedTo, otherSide, personOf, platoonOf, sideNow, writePlatoons } from "./skirmish.mjs";
import { engagedOf } from "./skirmish-attack.mjs";
import { markOf, platoonTokens, standing, tokenOfPerson } from "./skirmish-ground.mjs";
import { STEADFAST } from "./skirmish-logic.mjs";

/** @typedef {import("./fight.mjs").FightItem} FightItem */
/** @typedef {import("./fight-logic.mjs").Platoon} Platoon */
/** @typedef {import("./skirmish.mjs").SideKey} SideKey */
/** @typedef {{token?: unknown} | null | undefined} Subject whose morale is thrown */

const MORALE = "morale";
const TO_THE_DEATH = "victoryOrDeath";

/** The platoon a body of a skirmish stands in, and its fight. */
function platoonAt(/** @type {Subject} */ subject) {
  const mark = markOf(subject?.token);
  const item = /** @type {FightItem | undefined} */ (/** @type {unknown} */ (game.items.get(mark?.fight ?? "")));
  const found = item && mark && platoonOf(item.system, mark.platoon);
  return item && found ? { item, ...found } : null;
}

/** How the morale throw of one body reads its platoon: how many it began with, how many are down, and how many stand against it. */
function bodiesOf(/** @type {Subject} */ subject) {
  const at = platoonAt(subject);
  if (!at) return null;
  const { item, side, unit } = at;
  const up = standing(item, unit);
  return { start: unit.men ?? 0, felled: Math.max(0, (unit.men ?? 0) - up), standing: up, against: sideNow(item.system, otherSide(side)).platoons.reduce((sum, foe) => sum + standing(item, foe), 0) };
}

/** What an officer's presence adds to morale, null where their sheet does not say. */
const steadies = (/** @type {string} */ uuid) => /** @type {{of: (actor: unknown) => {command: {moraleBonus: number | null} | null}} | null} */ (/** @type {unknown} */ (services.get("troop-capability")))?.of(personOf(uuid)).command?.moraleBonus ?? null;

/**
 * Whose voice steadies a platoon: its commander's, where they are up and stand in it or beside it, and else its lieutenant's.
 * @param {{item: FightItem, side: SideKey, unit: Platoon}} at
 */
export function steadiedBy({ item, side, unit }) {
  const { up } = platoonTokens(item, unit.id);
  const [body] = up;
  const with_ = attachedTo([unit]);
  const here = (/** @type {string} */ uuid) => {
    const token = uuid ? tokenOfPerson(item, uuid) : null;
    if (!token || !body || bodyDown(token)) return false;
    return with_.includes(uuid) || engagedOf([token], up, 1 / sceneFeetPerPixel(/** @type {never} */ (body.parent))).reaching.length > 0;
  };
  const uuid = [item.system.skirmish[side].commander, unit.lieutenant].find((one) => here(one) && steadies(one) !== null);
  return uuid ? { label: personOf(uuid)?.name ?? "", value: steadies(uuid) ?? 0 } : null;
}

/** Register what the morale page asks of a skirmish, and what it hears back. Once, at `init`. */
export function installSkirmishMorale() {
  services.register("skirmish-bodies", { of: bodiesOf });
  Hooks.on(/** @type {never} */ (HOOKS.INFLUENCE_MODIFIERS), /** @type {never} */ (automated("automateSkirmishAttacks", (/** @type {{targetActor?: Subject, mode?: string | null, modifiers: {label: string, value: number}[]}} */ { targetActor, mode, modifiers }) => {
    const at = mode === MORALE ? platoonAt(targetActor) : null;
    const officer = at && steadiedBy(at);
    if (officer) modifiers.push(officer);
  })));
  // The last throw says whether a platoon still throws, so throwing again puts a mistaken one right.
  Hooks.on(/** @type {never} */ ("acksExtras.influenceRollComplete"), /** @type {never} */ (unswitched((/** @type {{target?: Subject, mode?: string, outcome?: string | null}} */ { target, mode, outcome }) => {
    const at = mode === MORALE && game.user.isGM ? platoonAt(target) : null;
    if (!at) return;
    const { item, unit } = at;
    const states = unit.states.filter((state) => state !== STEADFAST);
    if (outcome === TO_THE_DEATH) states.push(STEADFAST);
    if (states.length !== unit.states.length) writePlatoons(item, { [unit.id]: { states } }).catch(console.error);
  })));
}
