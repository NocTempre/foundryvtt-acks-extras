// @ts-check
/* global game, foundry, ChatMessage */
/**
 * What a school's acts share: the school read and written in turn, its keeper's
 * purse, its money ledger, and a contest its fighter was sent to settled once
 * the games have decided it.
 */
import { LANG_PREFIX, LOCATION_TYPE } from "../constants.mjs";
import { grantGold, spendGold } from "../../henchmen/acks-adapter.mjs";
import { classLevel } from "../../lib/actor-read.mjs";
import { automationOn } from "../../lib/automations.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { keyedLanes } from "../../lib/lanes.mjs";
import { registerLedger, settleLedger } from "../../lib/ledger.mjs";
import { renderRollCard } from "../../lib/roll-card.mjs";
import { spendableGp } from "../../lib/money.mjs";
import { actorOfUuid, makeLoc, numOrNull } from "../../lib/util.mjs";
import { dateLabel } from "../../lib/world-time.mjs";
import { fighterAt, isFallen, markFallen } from "../games/record.mjs";
import { membersOf, otherSide } from "../games/logic.mjs";

/** @typedef {import("./fields.mjs").School} School */
/** @typedef {import("./fields.mjs").SchoolPlace} SchoolPlace */
/** @typedef {import("./fields.mjs").Fighter} Fighter */
/** @typedef {import("./fields.mjs").Booking} Booking */
/** @typedef {import("./logic.mjs").Fate} Fate */
/** @typedef {import("../games/fields.mjs").Bout} Bout */
/** @typedef {{what: string, who: string, gp: number}} Money one money row; `gp` is below zero where the school pays */

/** The kind of ledger a school keeps. */
export const SCHOOL_LEDGER = "school";
const SCHOOL_PREFIX = `${LANG_PREFIX}.school`;
const loc = makeLoc(SCHOOL_PREFIX);
const inTurn = keyedLanes();

/**
 * The world's place of a uuid, or null.
 * @param {string} uuid
 */
export const schoolAt = (uuid) => {
  const place = /** @type {SchoolPlace | null} */ (/** @type {unknown} */ (actorOfUuid(uuid)));
  return String(place?.type) === LOCATION_TYPE ? place : null;
};

/**
 * The school of a place as plain data, a copy.
 * @param {SchoolPlace} place
 */
export const storedSchool = (place) => /** @type {{system: {school: School}}} */ (/** @type {unknown} */ (place.toObject())).system.school;

/**
 * Write some of a place's school.
 * @param {SchoolPlace} place
 * @param {Partial<School>} patch
 */
export async function writeSchool(place, patch) {
  await place.update(/** @type {Actor.UpdateData} */ (/** @type {unknown} */ ({ system: { school: patch } })));
}

/**
 * One act on a school, after those before it; its money rows then go to the ledger.
 * @template T
 * @param {SchoolPlace} place
 * @param {(school: School) => Promise<T>} work
 * @returns {Promise<T>}
 */
export async function act(place, work) {
  const answer = await /** @type {Promise<T>} */ (inTurn(place.uuid, () => work(storedSchool(place))));
  await settleLedger(SCHOOL_LEDGER, place.uuid);
  return answer;
}

/** The world time now, in whole seconds. */
export const nowTime = () => Math.floor(game.time.worldTime);

/**
 * Money rows added to those waiting for the ledger.
 * @param {School} school
 * @param {Money[]} money
 */
export const logged = ({ log }, money) => [...log, ...money.filter(({ gp }) => gp !== 0).map((row) => ({ ...row, id: foundry.utils.randomID(), time: nowTime() }))];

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
 * One fighter changed among the rest.
 * @param {School} school
 * @param {string} id
 * @param {Partial<Fighter>} patch
 */
export const withFighter = ({ fighters }, id, patch) => fighters.map((one) => (one.id === id ? { ...one, ...patch } : one));

/** @returns {Booking} */
export const unbooked = () => ({ place: "", bout: "", rent: 0, prize: 0, death: false });

/**
 * Whether a fighter still has the contest it was sent to before it.
 * @param {Fighter} fighter
 */
export function awaits({ booked }) {
  const place = /** @type {{system: {games?: {card: Bout[]}}} | null} */ (/** @type {unknown} */ (booked.place ? actorOfUuid(booked.place) : null));
  return place?.system.games?.card.find(({ id, winner }) => id === booked.bout && !winner) ?? null;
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
 * @param {SchoolPlace} place
 * @param {School} school
 * @param {Fighter} fighter
 * @param {{fate: Fate, rent: number, prize: number}} end
 */
export async function settle(place, school, fighter, { fate, rent, prize }) {
  const actor = fighterAt(fighter.uuid);
  const who = actor?.name ?? "";
  const owed = fate === "won" ? prize : 0;
  // Written before any coin moves, so a second press finds it settled.
  await writeSchool(place, {
    fighters: withFighter(school, fighter.id, { booked: unbooked(), last: { bout: fighter.booked.bout, rent }, fights: [...fighter.fights, nowTime()], ...(fate === "slain" ? { state: "dead" } : {}) }),
    log: logged(school, [{ what: "rent", who, gp: rent }, { what: "prize", who, gp: -owed }]),
  });
  const moved = await move(school, rent - owed, loc("rentNote", { name: who }));
  if (fate === "slain" && actor) await markSlain(actor, true);
  return { rent, prize: owed, moved };
}

/**
 * Settle a decided contest with the school whose fighter was sent to it.
 * @param {string} at the uuid of the place that held it
 * @param {Bout} bout
 * @param {{prizePaid: boolean}} games whether the games themselves paid the winner
 */
export async function boutOver(at, bout, { prizePaid }) {
  const sent = (/** @type {Fighter} */ { booked }) => booked.place === at && booked.bout === bout.id;
  const places = game.actors.filter((one) => String(one.type) === LOCATION_TYPE && storedFighters(one).some(sent));
  for (const one of places) {
    const place = /** @type {SchoolPlace} */ (/** @type {unknown} */ (one));
    await act(place, async (school) => {
      for (const fighter of school.fighters.filter(sent)) {
        const won = membersOf(bout[/** @type {"a" | "b"} */ (bout.winner)]).includes(fighter.uuid);
        const beaten = fighter.booked.death || isFallen(fighter.uuid) ? "slain" : "lost";
        const fate = won ? "won" : beaten;
        const paid = await settle(place, storedSchool(place), fighter, { fate, rent: fighter.booked.rent, prize: prizePaid ? 0 : fighter.booked.prize });
        await ChatMessage.create(/** @type {ChatMessage.CreateData} */ ({
          speaker: { alias: place.name },
          content: renderRollCard({ title: place.name, subtitle: bout[/** @type {"a" | "b"} */ (won ? bout.winner : otherSide(bout.winner))].name, flavor: loc(`fate.${fate === "lost" && bout.ends === "crowd" ? "judged" : fate}`), lines: coinLines(school, paid) }),
        }));
      }
    });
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
  const place = /** @type {SchoolPlace | undefined} */ (/** @type {unknown} */ (game.actors.find((one) => String(one.type) === LOCATION_TYPE && storedFighters(one).some(sent))));
  return place ? act(place, async (school) => {
    const fighter = school.fighters.find(sent);
    if (!fighter) return null;
    const rent = back ? fighter.last.rent : 0;
    const who = fighterAt(uuid)?.name ?? "";
    const moved = await move(school, -rent, loc("refundNote", { name: who }));
    await writeSchool(place, { fighters: withFighter(school, fighter.id, { state: "dead" }), log: logged(school, [{ what: "refund", who, gp: -rent }]) });
    return { school: place.name, rent, moved: moved && movesCoin() && Boolean(fighterAt(school.keeper)) };
  }) : null;
}

/**
 * The fighters a place's school holds, none where it has no school.
 * @param {Actor.Stored} actor
 */
const storedFighters = (actor) => /** @type {{school?: School}} */ (/** @type {unknown} */ (actor.system)).school?.fighters ?? [];

registerLedger(SCHOOL_LEDGER, {
  title: (uuid) => (schoolAt(uuid) ? loc("ledgerTitle", { place: schoolAt(uuid)?.name }) : ""),
  owners: () => game.actors.filter((one) => String(one.type) === LOCATION_TYPE).map(({ uuid }) => uuid),
  waiting: (uuid) => {
    const place = schoolAt(uuid);
    return place ? storedSchool(place).log : [];
  },
  rewrite: async (uuid, change) => {
    const place = schoolAt(uuid);
    if (place) await inTurn(uuid, () => writeSchool(place, { log: /** @type {School["log"]} */ (change(storedSchool(place).log)) }));
  },
  columns: [
    { key: "time", label: `${SCHOOL_PREFIX}.col.when`, value: ({ time }) => dateLabel(time) },
    { key: "what", label: `${SCHOOL_PREFIX}.col.what`, value: ({ what }) => loc(`money.${String(what)}`) },
    { key: "who", label: `${SCHOOL_PREFIX}.col.who`, edit: "text", value: ({ who }) => (typeof who === "string" ? who : "") },
    { key: "gp", label: `${SCHOOL_PREFIX}.col.gp`, edit: "number", value: ({ gp }) => numOrNull(gp) ?? 0 },
  ],
});
