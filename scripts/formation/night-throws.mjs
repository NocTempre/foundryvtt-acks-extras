// @ts-check
/* global game */
/**
 * The dice End day throws for the bodies themselves, each open to a hand on its
 * right-click board: a sleeper in armour's throw (RR ch. 6, Sleep), what a day
 * of rest heals (RR ch. 6, Healing) and the save the day's weather asks.
 * `rest.mjs`, `rest-healing.mjs` and `provision-day.mjs` throw them.
 */
import { headOf } from "./camp-head.mjs";
import { careToday } from "./healers.mjs";
import { REST_HEAL, stashReader } from "./rest-healing.mjs";
import { keyOf, mayEditKeyed } from "./edit-keys.mjs";
import { mouthsOf } from "./formation-model.mjs";
import { WEATHER_SAVE, statesAtDayEnd, weatherSaves } from "./provision-day.mjs";
import { markedCopy } from "./survival-marks.mjs";
import { travelOf, underRoof } from "./travel-state.mjs";
import { borneWeight6 } from "../lib/capacity.mjs";
import { healRate } from "../lib/heal-rate.mjs";
import { STONE } from "../lib/item-model.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { asksBoard, askThrows, editedThrow, isJudge, saveRow, savedChange } from "../lib/throw-dialog.mjs";
import { autoVerdict, rollThrow } from "../lib/throws.mjs";
import { makeLoc } from "../lib/util.mjs";

const loc = makeLoc("ACKS-FORMATION");

/** @typedef {import("../lib/throw-dialog.mjs").ThrowEdits} ThrowEdits */
/** @typedef {import("../lib/throw-dialog.mjs").ThrowRow} ThrowRow */
/** @typedef {{member: {actorId: string}, actor: Actor|null, bodies: number}} MouthRow */

/** The armoured sleeper's throw, as its row and its saved change are keyed. */
const SLEEP = "armourSleep";

/** The least total that clears a weight in stone, since the throw must beat it. */
const leastOver = (/** @type {number} */ stone) => Math.floor(stone) + 1;

/**
 * The row of the weather's save, worked out for the body as the day's meals and
 * hours leave it, which is the body that throws. The saved change stays the body's own.
 * @param {Actor} actor
 * @param {string} actorId
 * @param {import("../lib/survival.mjs").SurvivalState | undefined} state  where the day leaves its ladders
 * @returns {Promise<ThrowRow | null>}
 */
async function weatherRow(actor, actorId, state) {
  const thrower = state ? await markedCopy(/** @type {never} */ (actor), state) : actor;
  const save = saveRow(keyOf(WEATHER_SAVE, actorId), actor.name, /** @type {Parameters<typeof saveRow>[2]} */ (/** @type {unknown} */ (thrower)), "death", { magical: false });
  return save && { ...save, holder: actor, source: [loc("toll.title"), save.source].filter(Boolean).join(": ") };
}

/**
 * The rows of tonight's board. What a sleeper throws against is the Judge's to
 * know, so another seat's row shows none.
 * @param {{id: string}} formation
 * @returns {Promise<ThrowRow[]>}
 */
async function nightRows(formation) {
  const t = /** @type {{day: {kind?: string}, camp: {heads: import("./healers.mjs").CareHeads}}} */ (underRoof(travelOf(formation)));
  /** @type {ThrowRow[]} */
  const rows = [];
  /** @type {Awaited<ReturnType<typeof statesAtDayEnd>> | null} */
  let ends = null;
  const care = t.day.kind === "camp" ? careToday(formation, t.camp.heads, stashReader(formation.id)) : null;
  for (const { member: { actorId }, actor, bodies } of /** @type {MouthRow[]} */ (mouthsOf(formation).rows)) {
    if (!actor || bodies < 1) continue;
    if (weatherSaves(t, actor, actorId)) {
      ends ??= await statesAtDayEnd(formation);
      const row = await weatherRow(actor, actorId, ends.get(actorId));
      if (row) rows.push(row);
    }
    if (headOf(t.camp.heads[actorId]).armour) {
      rows.push({
        key: keyOf(SLEEP, actorId), name: actor.name, source: loc("camp.heads.whole.armour"), modifier: 0,
        target: isJudge(game.user) ? leastOver(borneWeight6(actor) / STONE) : null, holder: actor, id: SLEEP,
      });
    }
    const die = care?.hurt.has(actorId) ? healRate(/** @type {import("../lib/heal-rate.mjs").HealingActor} */ (/** @type {unknown} */ (actor)))?.die : null;
    if (!die) continue;
    const dice = [die, care?.byPatient.get(actorId)?.die].filter(Boolean).join(" + ");
    rows.push({ key: keyOf(REST_HEAL, actorId), name: actor.name, source: loc("rest.healing.row", { dice }), modifier: 0, target: null, holder: actor, id: REST_HEAL });
  }
  return rows;
}

/**
 * The night's rows this seat may change.
 * @param {{id: string}} formation
 * @returns {Promise<ThrowRow[]>}
 */
export async function editableNightRows(formation) {
  const may = mayEditKeyed(formation, game.user);
  return (await nightRows(formation)).filter((row) => may(row.key));
}

/**
 * The override board of the night's own rolls, on the seat that pressed End day.
 * A night that throws none for a body this seat may change says so and ends nothing.
 * @param {{id: string}} formation
 * @param {unknown} event
 * @returns {Promise<ThrowEdits|null>} null when the board was closed or saved, or had no row
 */
export async function askNight(formation, event) {
  if (!asksBoard(event)) return {};
  const rows = await editableNightRows(formation);
  if (!rows.length) {
    notifyGuidance("info", loc("rest.nothingToChange"));
    return null;
  }
  return askThrows({ title: loc("rest.title"), rows, event });
}

/**
 * The edits of one body's night, by what each is for.
 * @param {ThrowEdits} edits
 * @param {string} actorId
 */
export const nightEdits = (edits, actorId) => ({ sleep: edits[keyOf(SLEEP, actorId)] ?? null, heal: edits[keyOf(REST_HEAL, actorId)] ?? null });

/**
 * A sleeper in armour's throw as `restfulNight` reads it. `stone` is the weight
 * thrown against, a typed target in its place, and `worn` the weight as carried.
 * @param {Actor} actor
 * @param {import("../lib/throw-dialog.mjs").ThrowEdit|null} edit
 */
export async function sleepInArmour(actor, edit) {
  const worn = borneWeight6(actor) / STONE;
  const least = leastOver(worn);
  const { asked, target, changed } = editedThrow({ target: least }, edit, savedChange(actor, SLEEP));
  const { total: roll, natural } = await rollThrow({ asked });
  // No proficiency governs the sleeper's throw, so only the failing edge can speak.
  const auto = autoVerdict(natural, { proficient: false });
  return { worn, stone: target === null || target === least ? worn : target - 1, roll, auto, changed };
}
