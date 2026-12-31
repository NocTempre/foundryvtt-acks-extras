// @ts-check
/* global game, ChatMessage */
/**
 * What a school's acts share: the school read and written in turn, its keeper's
 * purse, its faction's money rows, and a contest its fighter was sent to settled
 * once the games have decided it.
 */
import { LANG_PREFIX, LOCATION_TYPE } from "../constants.mjs";
import { FACTION_TYPE } from "../../lib/faction-kind.mjs";
import { moneyRow } from "../../factions/money.mjs";
import { grantGold } from "../../henchmen/acks-adapter.mjs";
import { spendGold } from "../../lib/spend-gold.mjs";
import { isDead } from "../../formation/formation-model.mjs";
import { classLevel } from "../../lib/actor-read.mjs";
import { isBeing } from "../../lib/actor-socket.mjs";
import { automationOn } from "../../lib/automations.mjs";
import { inBed } from "../../lib/bed-rest.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { inTurn } from "../../lib/record-delete.mjs";
import { renderRollCard } from "../../lib/roll-card.mjs";
import { spendableGp } from "../../lib/money.mjs";
import { makeLoc, wholeDoc } from "../../lib/util.mjs";
import { fighterAt, isFallen, markFallen } from "../games/record.mjs";
import { membersOf, otherSide } from "../games/logic.mjs";

/** @typedef {import("./fields.mjs").School} School */
/** @typedef {import("./fields.mjs").SchoolHouse} SchoolHouse */
/** @typedef {import("./fields.mjs").Fighter} Fighter */
/** @typedef {import("./fields.mjs").Booking} Booking */
/** @typedef {import("./logic.mjs").Fate} Fate */
/** @typedef {import("../games/fields.mjs").GamesPlace} GamesPlace */
/** @typedef {import("../games/fields.mjs").Bout} Bout */
/** @typedef {{what: string, who: string, gp: number}} Money one money row; `gp` is below zero where the school pays */

const SCHOOL_PREFIX = `${LANG_PREFIX}.school`;
const loc = makeLoc(SCHOOL_PREFIX);

/** @param {{type: unknown, system: unknown}} actor a faction that is a school: by its kind, or for the fighters and staff it still holds */
export function isSchool({ type, system }) {
  if (String(type) !== FACTION_TYPE) return false;
  const { kind, school } = /** @type {SchoolHouse["system"]} */ (system);
  return kind === "school" || school.fighters.length + school.staff.length > 0;
}

/** Every school of the world. */
export const allSchools = () => /** @type {SchoolHouse[]} */ (/** @type {unknown} */ (game.actors.filter((one) => isSchool(one))));

/**
 * The world's school of a uuid, or null.
 * @param {string} uuid
 */
export const schoolAt = (uuid) => {
  const house = /** @type {SchoolHouse | null} */ (/** @type {unknown} */ (wholeDoc(uuid)));
  return house && isSchool(house) ? house : null;
};

/**
 * The world's place of a uuid, or null.
 * @param {string} uuid
 */
export const placeAt = (uuid) => {
  const place = /** @type {GamesPlace | null} */ (/** @type {unknown} */ (wholeDoc(uuid)));
  return String(place?.type) === LOCATION_TYPE ? place : null;
};

/**
 * A school as plain data, a copy.
 * @param {{toObject: () => object}} house
 * @returns {School}
 */
export function storedSchool(house) {
  const { school, leaderUuid, banner, paidTo, log } = /** @type {{system: {school: import("./fields.mjs").SchoolWork, leaderUuid: string, banner: string, paidTo: number | null, log: School["log"]}}} */ (house.toObject()).system;
  return { ...school, keeper: leaderUuid, art: banner, paidTo, log };
}

/** The fields of a school its faction keeps outside `system.school`. */
const HOUSE_FIELDS = /** @type {Readonly<Record<string, string>>} */ (Object.freeze({ keeper: "leaderUuid", art: "banner", paidTo: "paidTo", log: "log" }));

/**
 * What an update of a faction writes for some of its school.
 * @param {Partial<School>} patch
 * @returns {Record<string, unknown>}
 */
export function schoolPatch(patch) {
  const said = /** @type {[string, unknown][]} */ (Object.entries(patch));
  const own = Object.fromEntries(said.filter(([key]) => !Object.hasOwn(HOUSE_FIELDS, key)));
  /** @type {[string, unknown][]} */
  const house = said.flatMap(([key, value]) => (Object.hasOwn(HOUSE_FIELDS, key) ? [/** @type {[string, unknown]} */ ([HOUSE_FIELDS[key], value])] : []));
  return { ...(Object.keys(own).length > 0 ? { school: own } : {}), ...Object.fromEntries(house) };
}

/**
 * Write some of a school.
 * @param {SchoolHouse} house
 * @param {Partial<School>} patch
 */
export async function writeSchool(house, patch) {
  await house.update(/** @type {Actor.UpdateData} */ (/** @type {unknown} */ ({ system: schoolPatch(patch) })));
}

/**
 * One act on a school, after every other write of its faction.
 * @template T
 * @param {SchoolHouse} house
 * @param {(school: School) => Promise<T>} work
 * @returns {Promise<T>}
 */
export const act = (house, work) => inTurn(house, () => work(storedSchool(house)));

/** The world time now, in whole seconds. */
export const nowTime = () => Math.floor(game.time.worldTime);

/**
 * Money rows added to those waiting for the ledger.
 * @param {School} school
 * @param {Money[]} money
 */
export const logged = ({ log }, money) => [...log, ...money.filter(({ gp }) => gp !== 0).map((row) => moneyRow(row))];

/** Whether the school's presses move coin. */
export const movesCoin = () => automationOn("automateSchool");

/**
 * Move a sum in or out of the keeper's purse. True where it moved, or where the
 * coin is moved by hand: the switch is off, or nobody keeps the school.
 * @param {School} school
 * @param {number} gp below zero where the school pays
 * @param {string} reason
 */
export async function move({ keeper }, gp, reason) {
  const purse = fighterAt(keeper);
  if (!movesCoin() || !purse || gp === 0) return true;
  if (gp < 0) return spendGold(/** @type {never} */ (purse), -gp, reason, { chat: false, gate: false });
  await grantGold(/** @type {never} */ (purse), gp, { gate: false });
  return true;
}

/**
 * Whether the keeper's purse holds a sum, or its coin is moved by hand.
 * @param {School} school
 * @param {number} gp
 */
export function holdsCoin({ keeper }, gp) {
  const purse = fighterAt(keeper);
  return !movesCoin() || !purse || spendableGp(/** @type {never} */ (purse)) >= gp;
}

/**
 * What a fighter's own sheet says against a contest: dead, ordered to bed, or nothing.
 * @param {string} uuid
 * @returns {"dead" | "bed" | ""}
 */
export function bodyOf(uuid) {
  const actor = fighterAt(uuid);
  if (!actor || !isBeing(actor)) return "";
  if (isDead(actor)) return "dead";
  return inBed(actor) ? "bed" : "";
}

/**
 * The fighters who are neither dead by their own sheets nor deleted from the world, for whom no upkeep is owed.
 * @param {Fighter[]} fighters
 */
export const living = (fighters) => fighters.filter(({ uuid }) => bodyOf(uuid) !== "dead" && (!uuid.startsWith("Actor.") || fighterAt(uuid) !== null));

/**
 * One fighter changed among the rest.
 * @param {School} school
 * @param {string} id
 * @param {Partial<Fighter>} patch
 */
export const withFighter = ({ fighters }, id, patch) => fighters.map((one) => (one.id === id ? { ...one, ...patch } : one));

/** @returns {Booking} */
export const unbooked = () => ({ place: "", bout: "", rent: 0, prize: 0, death: false });

/**
 * Whether this school's own row of a fighter still has the contest it was sent to before it.
 * @param {Fighter} fighter
 */
export function sentOut({ booked }) {
  const place = /** @type {{system: {games?: {card: Bout[]}}} | null} */ (/** @type {unknown} */ (booked.place ? wholeDoc(booked.place) : null));
  return place?.system.games?.card.find(({ id, winner }) => id === booked.bout && !winner) ? booked : null;
}

/**
 * The contest a fighter has before it, whichever school sent it, or null.
 * @param {Fighter} fighter
 */
export function awaits(fighter) {
  const own = sentOut(fighter);
  if (own || !fighter.uuid) return own;
  const other = allSchools().flatMap(({ system }) => system.school.fighters).find((one) => one.uuid === fighter.uuid && sentOut(one));
  return other?.booked ?? null;
}

/**
 * Whether a fighter is one with a level, whom the terms rent at the other share.
 * @param {string} uuid
 */
export const isVeteran = (uuid) => (classLevel(/** @type {never} */ (fighterAt(uuid))) || 0) > 0;

/**
 * What the coin of a contest reads as on its card.
 * @param {School} school
 * @param {{rent: number, prize: number, moved: boolean}} paid `moved` is false where the purse fell short of the prize
 */
export const coinLines = ({ keeper }, { rent, prize, moved }) => [
  ...(rent ? [loc("rentIn", { gp: gpText(rent) })] : []),
  ...(prize ? [loc("prizeOut", { gp: gpText(prize) })] : []),
  ...(moved && movesCoin() && fighterAt(keeper) ? [] : [loc("byHand")]),
];

/**
 * Mark a fighter's actor as slain, or take the mark off again.
 * @param {Actor.Stored} actor
 * @param {boolean} active
 */
export async function markSlain(actor, active) {
  if (movesCoin()) await markFallen(actor, active);
}

/**
 * A contest's end for the school: the rent taken, a win's prize paid, the contest
 * counted to the year, and one who was slain marked so.
 * @param {SchoolHouse} house
 * @param {School} school
 * @param {Fighter} fighter
 * @param {{fate: Fate, rent: number, prize: number}} end
 */
export async function settle(house, school, fighter, { fate, rent, prize }) {
  const actor = fighterAt(fighter.uuid);
  const who = actor?.name ?? "";
  const owed = fate === "won" ? prize : 0;
  // Written before any coin moves, so a second press finds it settled.
  await writeSchool(house, {
    fighters: withFighter(school, fighter.id, { booked: unbooked(), last: { bout: fighter.booked.bout, rent }, fights: [...fighter.fights, nowTime()], ...(fate === "slain" ? { state: "dead" } : {}) }),
    log: logged(school, [{ what: "rent", who, gp: rent }, { what: "prize", who, gp: -owed }]),
  });
  const moved = await move(school, rent - owed, loc("rentNote", { name: who }));
  if (fate === "slain" && actor) await markSlain(actor, true);
  return { rent, prize: owed, moved };
}

/**
 * Count a contest at every other school that keeps the same fighter, whose year is one wherever they stand.
 * @param {SchoolHouse} house the school that sent them, which has counted it
 * @param {string} uuid
 */
export async function countElsewhere(house, uuid) {
  const keeps = (/** @type {Fighter} */ one) => uuid !== "" && one.uuid === uuid;
  for (const other of allSchools().filter((one) => one.uuid !== house.uuid && one.system.school.fighters.some(keeps))) {
    await act(other, ({ fighters }) => writeSchool(other, { fighters: fighters.map((one) => (keeps(one) ? { ...one, fights: [...one.fights, nowTime()] } : one)) }));
  }
}

/**
 * Settle a decided contest with the school whose fighter was sent to it.
 * @param {string} at the uuid of the place that held it
 * @param {Bout} bout
 * @param {{prizePaid: boolean}} games whether the games themselves paid the winner
 */
export async function boutOver(at, bout, { prizePaid }) {
  const sent = (/** @type {Fighter} */ { booked }) => booked.place === at && booked.bout === bout.id;
  for (const house of allSchools().filter((one) => storedSchool(one).fighters.some(sent))) {
    const fought = storedSchool(house).fighters.filter(sent);
    await act(house, async (school) => {
      for (const fighter of school.fighters.filter(sent)) {
        const won = membersOf(bout[/** @type {"a" | "b"} */ (bout.winner)]).includes(fighter.uuid);
        const beaten = fighter.booked.death || isFallen(fighter.uuid) ? "slain" : "lost";
        const fate = won ? "won" : beaten;
        const paid = await settle(house, storedSchool(house), fighter, { fate, rent: fighter.booked.rent, prize: prizePaid ? 0 : fighter.booked.prize });
        await ChatMessage.create(/** @type {ChatMessage.CreateData} */ ({
          speaker: { alias: house.name },
          content: renderRollCard({ title: house.name, subtitle: bout[/** @type {"a" | "b"} */ (won ? bout.winner : otherSide(bout.winner))].name, flavor: loc(`fate.${fate === "lost" && bout.ends === "crowd" ? "judged" : fate}`), lines: coinLines(school, paid), bare: true }),
        }));
      }
    });
    for (const { uuid } of fought) await countElsewhere(house, uuid);
  }
}

/**
 * What the crowd made of a school's beaten fighter: a slain one is marked so, and a shamed one's rent leaves the keeper's purse.
 * @param {string} boutId
 * @param {string} uuid the fighter's actor
 * @param {{back: boolean}} verdict whether the rent goes back to the sponsor
 * @returns {Promise<{school: string, rent: number, moved: boolean} | null>} what left which school's purse, or null where no school sent it
 */
export async function condemned(boutId, uuid, { back }) {
  const sent = (/** @type {Fighter} */ one) => one.uuid === uuid && one.last.bout === boutId && one.state !== "dead";
  const house = allSchools().find((one) => storedSchool(one).fighters.some(sent));
  return house ? act(house, async (school) => {
    const fighter = school.fighters.find(sent);
    if (!fighter) return null;
    const rent = back ? fighter.last.rent : 0;
    const who = fighterAt(uuid)?.name ?? "";
    const moved = await move(school, -rent, loc("refundNote", { name: who }));
    await writeSchool(house, { fighters: withFighter(school, fighter.id, { state: "dead" }), log: logged(school, [{ what: "refund", who, gp: -rent }]) });
    return { school: house.name, rent, moved: moved && movesCoin() && Boolean(fighterAt(school.keeper)) };
  }) : null;
}
