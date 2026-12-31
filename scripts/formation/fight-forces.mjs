// @ts-check
/* global game */
/**
 * The Forces and Figures pages of a fight's window: each side with its
 * commander, its platoons and who leads them, and the scale its numbers pick;
 * then what each platoon and creature is rated by. The sockets they draw are
 * wired by `sideSockets`.
 */
import { automationOn } from "../lib/automations.mjs";
import { hitDiceOrLevel, classLevel } from "../lib/actor-read.mjs";
import { heldView, socketListView, socketView } from "../lib/document-socket.mjs";
import { isGroupActor } from "../lib/group-logic.mjs";
import { scaleOf } from "../lib/scale.mjs";
import { makeLoc } from "../lib/util.mjs";
import { isCreatureOrGroup, libraryChoices } from "../lib/library-choices.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";
import { SKIRMISH_PREFIX } from "./constants.mjs";
import { FIGHT_PREFIX, fightNow, foesFrom, optionsNow, partyNamed, writeFight } from "./fight.mjs";
import { SOCKETS, fieldOf, worthNow } from "./fight-view.mjs";
import { PLATOONS, SIDES, attachedTo, personOf, platoonOf, scaleNow, sideNow, writePlatoons } from "./skirmish.mjs";
import { feetOf, seatCommander, underWay } from "./skirmish-run.mjs";
import { standing } from "./skirmish-ground.mjs";
import { bandsFrom } from "./unit-source.mjs";

/** @typedef {import("./fight.mjs").FightItem} FightItem */
/** @typedef {import("./fight.mjs").FightSystem} FightSystem */
/** @typedef {import("./fight.mjs").Goer} Goer */
/** @typedef {import("./fight-logic.mjs").Platoon} Platoon */
/** @typedef {import("./skirmish.mjs").SideKey} SideKey */
/** @typedef {import("../lib/document-socket.mjs").Socket} Socket */
/** @typedef {ReturnType<typeof fightNow>} Now */

const loc = makeLoc(FIGHT_PREFIX);
const say = makeLoc(SKIRMISH_PREFIX);

/** From how many on a seat that is no Judge's reads a round number of creatures, and to what. */
const ROUND_FROM = 20;
const ROUND_TO = 10;
const ROUND_FEW = 5;

/** The sockets of one side and of its platoons. */
const KEYS = Object.freeze({ commander: "fight-commander-", lieutenant: "fight-lieutenant-", with: "fight-with-" });

const without = (/** @type {string[]} */ list, /** @type {string} */ uuid) => list.filter((held) => held !== uuid);

/** What a leader is, under their name: their level, or their Hit Dice. */
function ranked(/** @type {string} */ uuid) {
  const actor = personOf(uuid);
  if (!actor) return "";
  return actor.type === ACTOR_TYPE.character ? loc("level", { level: String(classLevel(actor)) }) : say("hitDice", { hd: String(hitDiceOrLevel(/** @type {never} */ (actor))) });
}

/** The expedition's people who neither lead nor go with a platoon. */
const freeOf = (/** @type {FightSystem} */ system, /** @type {Goer[]} */ goers) => {
  const taken = new Set([system.skirmish.ours.commander, ...attachedTo(system.units)]);
  return goers.filter(({ uuid }) => !taken.has(uuid));
};

/** Which of the goers each of the two lists shows. */
export function goersShown(/** @type {FightSystem} */ system, /** @type {Now} */ now) {
  const free = freeOf(system, now.heroes);
  const split = optionsNow().rear;
  return { heroes: split ? free.filter(({ rear }) => !rear) : free, rear: split ? free.filter(({ rear }) => rear) : [] };
}

const about = (/** @type {number} */ count) => {
  const to = count < ROUND_FROM ? ROUND_FEW : ROUND_TO;
  return loc("about", { n: String(count < to ? count : Math.round(count / to) * to) });
};

/**
 * One side of the Forces page.
 * @param {FightItem} item
 * @param {SideKey} side
 * @param {{editable: boolean, judge: boolean, counted: number}} seat
 */
function sideView(item, side, { editable, judge, counted }) {
  const { system } = item;
  const { commander, points, reach } = sideNow(system, side);
  const open = judge || side === "ours";
  const shown = new Set(system.foes.filter((foe) => foe.shown).map(({ id }) => id));
  const list = PLATOONS[side];
  const seen = open ? system[list] : system[list].filter(({ foeId }) => shown.has(foeId));
  const words = { side: say(`side.${side}`) };
  const fought = underWay(item);
  return {
    side, open, list, counted: open ? say("counted", { n: String(counted) }) : "",
    commander: open ? socketView({ key: `${KEYS.commander}${side}`, legend: say("commander"), uuid: commander?.uuid ?? "", caption: ranked(commander?.uuid ?? ""), hint: say("commanderDrop"), editable, listed: true }) : null,
    points: judge ? fieldOf(`skirmish.${side}.points`, points) : null,
    reach: judge ? fieldOf(`skirmish.${side}.reach`, reach) : null,
    pointsSaid: say("pointsOf", words), reachSaid: say("reachOf", words),
    platoons: seen.map((unit) => ({
      id: unit.id, men: unit.men, whole: unit.whole,
      stands: fought ? say("stands", { n: String(standing(item, unit)) }) : "",
      about: about(standing(item, unit)),
      held: heldView({ key: `${SOCKETS.unit}${unit.id}`, legend: loc("platoon"), uuid: open ? unit.uuid : "", name: unit.name || loc("platoon") }),
      formation: open ? say(`formation.${unit.formation}`) : "",
      lieutenant: open ? socketView({ key: `${KEYS.lieutenant}${unit.id}`, legend: say("lieutenant"), uuid: unit.lieutenant, hint: say("lieutenantDrop"), editable }) : null,
      with: open && side === "ours" ? socketListView({ key: `${KEYS.with}${unit.id}`, legend: say("with"), icon: "", hint: say("withDrop"), editable, rows: unit.heroes.map((uuid) => ({ uuid, name: personOf(uuid)?.name ?? "" })) }) : null,
    })),
    withs: open && side === "ours",
  };
}

/** The scale of the fight as three tabs, the one its numbers pick filled unless a hand chose another. */
function scaleView(/** @type {FightItem} */ { system }, /** @type {ReturnType<typeof scaleNow>} */ now, /** @type {boolean} */ editable) {
  const offered = system.skirmish.scale || (automationOn("automateSkirmishScale") ? now.worked : null);
  const n = String(now.counted);
  const from = now.from === null ? "" : String(now.from);
  // The figures come from two books: with one of them read, a step still without its figure says so, so every step has a line or none has.
  const missing = now.from === null && now.battleFrom === null ? "" : say("scale.missing");
  const steps = [
    { value: "combat", why: from && say("scale.fewer", { from }) },
    { value: "skirmish", why: from && say("scale.count", { n, from }) },
    { value: "battle", why: now.battleFrom === null ? "" : say("scale.battleFrom", { from: String(now.battleFrom) }) },
  ].map(({ value, why }) => ({ value, why: why || missing, label: say(`scale.${value}`), tip: say(`scale.${value}Tip`) }));
  return { at: offered, view: scaleOf({ label: say("scale.head"), steps, on: offered, action: "fightScale", locked: !editable }), blank: now.from === null ? say("scale.unread") : "" };
}

/**
 * The Forces page: both sides, who goes free, and the scale.
 * @param {FightItem} item
 * @param {Now} now
 * @param {{editable: boolean, judge: boolean}} seat
 */
export function forcesView(item, now, { editable, judge }) {
  const { system } = item;
  const scale = scaleNow(system, now.heroes);
  const { heroes, rear } = goersShown(system, now);
  const row = (/** @type {Goer} */ { uuid, name, img, level, employer }) => ({ uuid, name, img, caption: loc(employer === null ? "level" : "hirelingLevel", { level: String(level) }) });
  const list = (/** @type {string} */ key, /** @type {string} */ legend, /** @type {string} */ icon, /** @type {string} */ hint, /** @type {object[]} */ rows) => socketListView({ key, legend, icon, hint, editable, listed: true, rows: /** @type {never} */ (rows) });
  return {
    parties: list(SOCKETS.parties, loc("parties"), "fa-people-group", loc("partiesDrop"), system.parties.map((id) => {
      const party = /** @type {{name: string, actorId?: string} | null} */ (partyNamed(id));
      return { uuid: party?.actorId ? `Actor.${party.actorId}` : "", name: party?.name ?? "", img: game.actors.get(party?.actorId ?? "")?.img ?? "" };
    })),
    place: judge ? socketView({ key: SOCKETS.place, legend: loc("place"), icon: "fa-map-location-dot", uuid: system.placeUuid, hint: loc("placeDrop"), editable, listed: true }) : null,
    heroes: list(SOCKETS.heroes, say("free"), "fa-user", loc("heroesDrop"), heroes.map(row)),
    rear: optionsNow().rear ? list(SOCKETS.rear, loc("rear"), "fa-person-walking-arrow-loop-left", loc("rearDrop"), rear.map(row)) : null,
    out: now.goers.filter(({ going }) => !going).map(({ uuid, name }) => ({ uuid, name })),
    ours: sideView(item, "ours", { editable, judge, counted: scale.ours.counted }),
    theirs: sideView(item, "theirs", { editable, judge, counted: scale.theirs.counted }),
    foesNamed: judge ? theirName(item) : loc("met"),
    unitDrop: socketView({ key: SOCKETS.units, legend: loc("platoons"), hint: loc("platoonsDrop"), editable, listed: true }),
    foeDrop: socketView({ key: SOCKETS.foes, legend: loc("met"), hint: loc("metDrop"), editable, listed: true }),
    scale: judge ? scaleView(item, scale, editable) : null,
  };
}

/** What the other side is called: the one kind met, or those met. */
const theirName = (/** @type {FightItem} */ { system: { foes } }) => (foes.length === 1 && foes[0]?.name ? foes[0].name : loc("met"));

/**
 * The Figures page: what the one roll and the skirmish read of each platoon and of those met.
 * @param {FightItem} item
 * @param {Now} now
 */
export function figuresView(item, now) {
  const { system } = item;
  const led = new Set(now.units.map(({ id }) => id));
  const speeds = (/** @type {Platoon} */ unit) => ({ path: "speed", row: "", typed: unit.speed !== null, shown: unit.speed ?? feetOf(item, unit)["march"] ?? "", worked: "" });
  const rated = (/** @type {SideKey} */ side) => system[PLATOONS[side]].map((unit) => ({
    ...unit, row: `${PLATOONS[side]}.${unit.id}`, size: say(`size.${unit.size}`), speed: speeds(unit), idle: side === "ours" && !led.has(unit.id),
    held: heldView({ key: `${SOCKETS.rated}${unit.id}`, legend: loc("platoon"), uuid: unit.uuid, name: unit.name || loc("platoon") }),
  }));
  const commands = (/** @type {SideKey} */ side) => fieldOf(`skirmish.${side}.strategic`, sideNow(system, side).strategic);
  return {
    ours: rated("ours"), theirs: rated("theirs"),
    strategy: { ours: commands("ours"), theirs: commands("theirs") },
    foes: system.foes.map((foe) => ({ ...foe, held: heldView({ key: `${SOCKETS.foe}${foe.id}`, legend: loc("creature"), uuid: foe.uuid, name: foe.name || loc("creature") }) })),
    worth: fieldOf("hand.xpTotal", { worked: worthNow(system), value: now.worth, typed: system.hand.xpTotal !== null }),
    lair: system.lair,
  };
}

/**
 * Take somebody of the expedition along where they were not.
 * @param {FightSystem} now
 * @param {string} uuid
 * @param {boolean} known
 */
const along = ({ heroes, out }, uuid, known) => ({ out: without(out, uuid), ...(known ? {} : { heroes: [...without(heroes, uuid), uuid] }) });

const freed = (/** @type {Platoon} */ unit, /** @type {string} */ uuid) => ({ ...unit, lieutenant: unit.lieutenant === uuid ? "" : unit.lieutenant, heroes: without(unit.heroes, uuid) });

/**
 * Somebody goes free: out of the platoon they went with, and no longer in command.
 * @param {FightSystem} now
 * @param {string} uuid
 * @returns {import("./fight.mjs").Change}
 */
export function setFree({ units, skirmish }, uuid) {
  const { ours } = skirmish;
  return { units: units.map((unit) => freed(unit, uuid)), ...(ours.commander === uuid ? { skirmish: { ...skirmish, ours: { ...ours, commander: "", points: null, reach: null, strategic: null } } } : {}) };
}

/** Whether somebody may lead a side or a platoon: a character, or a single creature on the other side. */
const leads = (/** @type {SideKey} */ side) => (/** @type {import("../lib/document-socket.mjs").Linked} */ doc) => {
  const { type } = /** @type {{type?: string}} */ (/** @type {unknown} */ (doc));
  return type === ACTOR_TYPE.character || (side === "theirs" && isCreatureOrGroup(doc) && !isGroupActor(/** @type {never} */ (doc)));
};

/** Those who lead the other side are of those met too: one with no line among them is given it, so that they count for its worth. */
async function countMet(/** @type {FightItem} */ item, /** @type {SideKey} */ side, /** @type {string} */ uuid) {
  if (side === "ours" || !uuid || item.system.foes.some((foe) => foe.uuid === uuid)) return;
  const more = await foesFrom(uuid);
  const own = await bandsFrom(more);
  await writeFight(item, ({ foes, bands }) => ({ foes: [...foes, ...more], bands: [...bands, ...own] }));
}

/**
 * The sockets of both sides: their commanders, and each platoon's lieutenant and those who go with it. Nobody is with two platoons.
 * @param {FightItem} item
 * @returns {Record<string, Socket>}
 */
export function sideSockets(item) {
  const { goers } = fightNow(item);
  const known = new Set(goers.map(({ uuid }) => uuid));
  // Those who go come first on their own side's list, and everybody else of the world after them.
  const choices = (/** @type {SideKey} */ side) => async () => {
    const all = await libraryChoices("Actor", ({ type, pack }) => pack === null && (type === "character" || (side === "theirs" && type === "monster")));
    if (side === "theirs") return all;
    const going = goers.filter((one) => one.going).map(({ uuid, name, img }) => ({ uuid, name, img }));
    return [...going, ...all.filter(({ uuid }) => going.every((one) => one.uuid !== uuid))];
  };
  /** @type {(side: SideKey, id: string, uuid: string, change: (unit: Platoon) => Partial<Platoon>) => Promise<void>} */
  const attach = async (side, id, uuid, change) => {
    await writeFight(item, (now) => ({
      [PLATOONS[side]]: now[PLATOONS[side]].map((unit) => freed(unit, uuid)).map((unit) => (unit.id === id ? { ...unit, ...change(unit) } : unit)),
      ...(side === "ours" ? along(now, uuid, known.has(uuid)) : {}),
    }));
    await countMet(item, side, uuid);
  };
  const refusal = (/** @type {SideKey} */ side) => say(side === "ours" ? "leaderRefused" : "foeLeaderRefused");
  const sockets = SIDES.flatMap((side) => {
    const base = { takes: leads(side), refusal: refusal(side), choices: choices(side) };
    return /** @type {[string, Socket][]} */ ([
      [`${KEYS.commander}${side}`, {
        ...base,
        write: async (/** @type {string} */ uuid) => {
          await writeFight(item, (now) => ({ skirmish: { ...now.skirmish, [side]: { ...now.skirmish[side], commander: uuid, points: null, reach: null, strategic: null } }, ...(side === "ours" && uuid ? along(now, uuid, known.has(uuid)) : {}) }));
          await countMet(item, side, uuid);
          await seatCommander(item, side);
        },
      }],
      ...item.system[PLATOONS[side]].flatMap(({ id }) => [
        [`${KEYS.lieutenant}${id}`, { ...base, write: (/** @type {string} */ uuid) => (uuid ? attach(side, id, uuid, () => ({ lieutenant: uuid })) : writePlatoons(item, { [id]: { lieutenant: "" } })) }],
        [`${KEYS.with}${id}`, {
          ...base,
          write: (/** @type {string} */ uuid) => attach(side, id, uuid, ({ heroes }) => ({ heroes: [...heroes, uuid] })),
          remove: (/** @type {number} */ index) => writePlatoons(item, { [id]: { heroes: (platoonOf(item.system, id)?.unit.heroes ?? []).toSpliced(index, 1) } }),
        }],
      ]),
    ]);
  });
  return Object.fromEntries(sockets);
}
