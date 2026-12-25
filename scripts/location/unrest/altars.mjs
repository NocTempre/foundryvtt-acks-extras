// @ts-check
/* global game */
/**
 * What is done to a place's altars and pools, each with its card: an altar
 * weakened, smashed or undone, its runes read, blood given to a pool, and the
 * quiet a pleased pool keeps until its time is up.
 */
import { memberActorById, getFormations } from "../../formation/formation-model.mjs";
import { STATES } from "../../formation/trap-rules.mjs";
import { springThing, trapIsSet } from "../../formation/trap-zone.mjs";
import { actorAlignment } from "../../lib/actor-read.mjs";
import { automationOn } from "../../lib/automations.mjs";
import { abilitiesNamed } from "../../lib/capabilities.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { THING_KINDS } from "../../lib/place-things-logic.mjs";
import { thingsOf, updateThingOn } from "../../lib/place-things.mjs";
import { editedThrow } from "../../lib/throw-dialog.mjs";
import { docOf, makeLoc } from "../../lib/util.mjs";
import { secondsPerDay } from "../../lib/world-time.mjs";
import { PRESS, dice, encounterNow, makeNoise, partyIn, sumOf, tell } from "./acts.mjs";
import { DEEDS, isQuiet, mayDo, pleasure, standing } from "./altar-logic.mjs";
import { measureLairs, middleOf, noiseScene } from "./ground.mjs";
import { heardAt, thrownFor } from "./logic.mjs";
import { noiseNow } from "./spot.mjs";
import { UNREST_PREFIX, act, nameOf, nowTime, storedUnrest, writeUnrest } from "./store.mjs";

/** @typedef {import("./fields.mjs").UnrestPlace} UnrestPlace */
/** @typedef {import("./fields.mjs").Altar} Altar */
/** @typedef {import("./altar-logic.mjs").Deed} Deed */
/** @typedef {import("../../lib/roll-card.mjs").RollCardRow} CardRow */
/** @typedef {Actor.Implementation} Place */
/** @typedef {{id: string, members: {actorId: string}[]}} Company */

const loc = makeLoc(UNREST_PREFIX);

/**
 * Change one altar or pool of a place.
 * @param {UnrestPlace} place
 * @param {string} id
 * @param {Partial<Altar>} patch
 */
export const patchAltar = (place, id, patch) => writeUnrest(place, { altars: { list: storedUnrest(place).altars.list.map((one) => (one.id === id ? { ...one, ...patch } : one)) } });

/** Every party on a place's map. */
export function partiesIn(/** @type {UnrestPlace} */ place) {
  const scene = noiseScene(place);
  return scene ? /** @type {(Company & {sceneId?: string})[]} */ (/** @type {unknown} */ (Object.values(getFormations()))).filter(({ sceneId }) => sceneId === String(scene.id)) : [];
}

/** @param {Company} party */
export const membersOf = (party) => party.members.flatMap(({ actorId }) => {
  const actor = /** @type {Actor.Implementation | null} */ (/** @type {unknown} */ (actorId ? memberActorById(party, actorId) : null));
  return actor ? [actor] : [];
});

/** The party one of its members gives blood for, else the one on the map. */
const partyOf = (/** @type {UnrestPlace} */ place, /** @type {string[]} */ givers) => partiesIn(place).find((party) => party.members.some(({ actorId }) => givers.includes(actorId))) ?? /** @type {Company | null} */ (/** @type {unknown} */ (partyIn(place)));

/**
 * The pleasers that stand by themselves: whether one of the givers' party is Chaotic.
 * @param {UnrestPlace} place
 * @param {string[]} givers
 */
export function pleasedBy(place, givers) {
  const party = partyOf(place, givers);
  const chaotic = Boolean(party) && membersOf(/** @type {Company} */ (party)).some((actor) => actorAlignment(actor) === "chaotic");
  return storedUnrest(place).altars.pleasers.filter((one) => one.chaotic && chaotic).map(({ id }) => id);
}

/**
 * Do something to an altar. One smashed brings what the place says and makes its noise.
 * @param {UnrestPlace} place
 * @param {string} id
 * @param {Deed} deed
 */
export async function treatAltar(place, id, deed) {
  const altar = storedUnrest(place).altars.list.find((one) => one.id === id);
  if (!altar || !mayDo(altar.state, deed)) return;
  const smashed = deed === "smash";
  await act(place, async ({ altars }) => {
    await patchAltar(place, id, { state: DEEDS[deed].to });
    const rolls = smashed ? await Promise.all(altars.brings.map(({ roll }) => dice(roll))) : [];
    const rows = smashed ? altars.brings.map(({ uuid, name, roll }, i) => ({ name: nameOf(uuid) || name, total: rolls[i] ? sumOf(rolls[i]) : roll || "1", outcome: loc("comes"), emphasis: /** @type {const} */ ("failure") })) : [];
    const { list } = storedUnrest(place).altars;
    await tell(place, { title: altar.name, labels: { total: loc("howMany") }, sections: rows.length ? [{ rows }] : [], bare: !rows.length, lines: [loc(`deedDone.${deed}`), ...gainLines(place), loc("standLine", { n: standing(list), all: list.filter(({ pool }) => !pool).length })] }, rolls);
  });
  if (smashed && automationOn("automateNoise")) await noiseAt(place, altar);
}

/** What stands while altars do, in words. */
function gainLines(/** @type {UnrestPlace} */ place) {
  const { list, gains, heals, resists } = storedUnrest(place).altars;
  const n = standing(list);
  const name = nameOf(gains) || loc("sleeper");
  return [...(heals ? [loc("healsNow", { name, n: heals * n })] : []), ...(resists ? [loc("resistsNow", { name, n: resists * n })] : [])];
}

/**
 * Make the noise a smashed altar makes, from its own room, and the encounter throw that loudness asks for.
 * @param {UnrestPlace} place
 * @param {Altar} altar
 */
async function noiseAt(place, { uuid, name }) {
  const { noise, altars } = storedUnrest(place);
  const level = noise.levels.find(({ id }) => id === altars.level);
  if (!level) return;
  const scene = noiseScene(place);
  const middle = scene ? middleOf(scene, uuid) : null;
  const spot = middle && scene ? { scene: scene.id ?? "", ...middle } : noise.spot;
  const loud = { ...noiseNow(place, { noise: { ...noise, spot } }), level: level.id };
  await writeUnrest(place, { noise: { level: level.id, cause: "", then: level.draws } });
  await makeNoise(place, thrownFor(heardAt(loud, measureLairs(place, loud)), false));
  if (level.draws && automationOn("automateKeptEncounters")) await encounterNow(place, { why: loc("afterNoise", { level: name }) });
}

/** @typedef {{actor: Actor.Implementation, with: string, sure: boolean}} Scholar one of a party who may read the runes, and by what */

/**
 * Who of the parties on the map may read the runes, those who need no throw first.
 * @param {UnrestPlace} place
 * @returns {Scholar[]}
 */
export function scholarsIn(place) {
  const readers = storedUnrest(place).altars.readers.toSorted((a, b) => Number(b.sure) - Number(a.sure));
  return partiesIn(place).flatMap(membersOf).flatMap((actor) => {
    const by = readers.find(({ uuid, name }) => abilitiesNamed(/** @type {Parameters<typeof abilitiesNamed>[0]} */ (/** @type {unknown} */ (actor)), nameOf(uuid) || name).length);
    return by ? [{ actor, with: nameOf(by.uuid) || by.name, sure: by.sure }] : [];
  });
}

/**
 * Read an altar's runes: each scholar's throw, and none for one who knows them.
 * @param {UnrestPlace} place
 * @param {Altar} altar
 * @param {import("../../lib/throw-dialog.mjs").ThrowEdits} [edits]
 */
export async function readRunes(place, altar, edits = {}) {
  const { needs } = storedUnrest(place).altars;
  /** @type {CardRow[]} */
  const rows = [];
  const rolls = [];
  for (const { actor, with: by, sure } of scholarsIn(place)) {
    const { modifier, target, changed } = editedThrow({ target: needs }, edits[actor.id ?? ""] ?? null);
    const roll = sure ? null : await dice("1d20");
    const total = sumOf(roll) + modifier;
    const reads = sure || (target !== null && total >= target);
    rolls.push(roll);
    rows.push({ name: actor.name, total: sure ? "" : total, ...(sure || target === null ? {} : { target }), changed, detail: by, outcome: loc(reads ? "readsThem" : "readsNot"), emphasis: reads ? "success" : "muted" });
  }
  await tell(place, { title: loc("runesTitle", { name: altar.name }), labels: { total: loc("rolled"), target: loc("needs") }, bare: !rows.length, sections: rows.length ? [{ rows }] : [], lines: rows.length ? [] : [loc("nobodyReads")] }, rolls);
}

/** The place a pool lies in, null for one with none. */
export const placeOfPool = (/** @type {Altar | null} */ pool) => /** @type {Place | null} */ (/** @type {unknown} */ (docOf(pool?.uuid ?? "")));
/** The traps of a pool's place. */
export const trapsOf = (/** @type {Altar} */ pool) => thingsOf(placeOfPool(pool)).filter(({ kind }) => kind === THING_KINDS.TRAP);

/** @typedef {{givers: string[], picked: Set<string>, by?: number, needs?: number | null}} Offering who gives blood, by actor id, and what else pleases the pool */

/**
 * Give a pool blood: the harm to each giver, then its throw. A pleased pool is quiet for its days and its trap with it.
 * @param {UnrestPlace} place
 * @param {string} id
 * @param {Offering} offering
 */
export const giveBlood = (place, id, { givers, picked, by = 0, needs }) => act(place, async ({ altars }) => {
  const pool = altars.list.find((one) => one.id === id);
  if (!pool || !givers.length) return;
  /** @type {CardRow[]} */
  const harmed = [];
  const rolls = [];
  for (const giver of givers) {
    const roll = await dice(altars.harm);
    rolls.push(roll);
    harmed.push({ name: game.actors.get(giver)?.name ?? "", total: roll ? sumOf(roll) : "", detail: altars.harm, outcome: roll ? loc("harm") : "", emphasis: "failure" });
  }
  const target = needs === undefined ? altars.pleasedAt : needs;
  const roll = await dice("2d6");
  const worth = pleasure(altars.pleasers, picked);
  const total = sumOf(roll) + worth + by;
  const pleased = target !== null && total >= target;
  if (pleased) await quieten(place, pool, altars.quiet ?? 1);
  /** @type {CardRow} */
  const row = { name: loc("thePool"), total, detail: loc("poolParts", { roll: sumOf(roll), reasons: signed(worth), by: signed(by) }), ...(target === null ? {} : { target, outcome: loc(pleased ? "pleased" : "hungry"), emphasis: pleased ? "success" : "failure" }) };
  const traps = pleased ? [] : trapsOf(pool).filter(({ state }) => trapIsSet(/** @type {string | undefined} */ (state["state"])));
  await tell(place, {
    title: loc("bloodTitle", { name: pool.name }), labels: { total: loc("rolled"), target: loc("needs") },
    sections: [{ rows: harmed, labels: { total: loc("damage") } }, { rows: [row] }],
    lines: [loc("harmReported"), ...(target === null ? [] : [pleased ? loc("quietFor", { n: altars.quiet ?? 1 }) : loc("staysHungry")])],
    buttons: traps.length ? [{ action: PRESS.pool, label: loc("springPool"), rolls: true, data: { place: place.uuid, pool: id, givers: givers.join(" ") } }] : [],
  }, [...rolls, roll]);
});

/**
 * Keep a pool quiet for some days, its set traps held back.
 * @param {UnrestPlace} place
 * @param {Altar} pool
 * @param {number} days 0 ends its quiet
 */
export async function quieten(place, pool, days) {
  const at = placeOfPool(pool);
  const stilled = days ? [...new Set([...pool.stilled, ...trapsOf(pool).filter(({ state }) => trapIsSet(/** @type {string | undefined} */ (state["state"]))).map(({ id }) => id)])] : pool.stilled;
  for (const thing of trapsOf(pool)) if (stilled.includes(thing.id)) await updateThingOn(at, thing.id, { state: { state: days ? STATES.disarmed : STATES.armed } });
  await patchAltar(place, pool.id, { until: days ? nowTime() + days * secondsPerDay() : null, stilled: days ? stilled : [] });
}

/**
 * Set off a hungry pool's trap on those who gave it blood.
 * @param {UnrestPlace} place
 * @param {string} id
 * @param {string[]} givers
 */
export async function springPool(place, id, givers) {
  const pool = storedUnrest(place).altars.list.find((one) => one.id === id);
  const at = pool ? placeOfPool(pool) : null;
  const party = partyOf(place, givers);
  if (!pool || !at || !party) return;
  for (const thing of trapsOf(pool)) {
    for (const giver of givers) {
      await springThing(party, at, thing.id, giver);
      // The pool stays set, so it goes off on each of them.
      await updateThingOn(at, thing.id, { state: { state: STATES.armed } });
    }
  }
}

/**
 * End the quiet of every pool whose time is up, and say so.
 * @param {UnrestPlace} place
 */
export const wakePools = (place) => act(place, async ({ altars }) => {
  const over = altars.list.filter((one) => one.until !== null && !isQuiet(one, nowTime()));
  for (const pool of over) {
    await quieten(place, pool, 0);
    await tell(place, { title: pool.name, bare: true, lines: [loc("hungryAgain")] }, []);
  }
});
