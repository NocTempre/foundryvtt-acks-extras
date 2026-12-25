// @ts-check
/* global foundry */
/**
 * What a place stores of its unrest: how far a noise carries and what it wakes,
 * the encounter table that keeps itself, how the woken take to the party, the
 * one who may rise at dawn, the rooms cleared a day at a time, and its altars
 * and pools. Every figure is blank until a Judge or an
 * import fills it.
 */
import { bool, int, num, str } from "../../lib/fields.mjs";

/** @typedef {{feet: number | null, needs: number | null}} Step within so many feet, a throw of so much wakes */
/** @typedef {{id: string, name: string, draws: boolean, steps: Step[]}} Level a loudness; `draws` asks for an encounter throw after it */
/** @typedef {{id: string, name: string, level: string}} Cause */
/** @typedef {{id: string, name: string, time: string, unit: string, door: string}} Way how the woken get out: the dice of the time, its unit, and the door type it stands for */
/** @typedef {{id: string, uuid: string, name: string, who: string, minds: number | null, way: string, feet: number | null, needs: number | null, needsFor: string, state: string}} Lair where something sleeps; `feet` and `needs` are typed over what is worked out, `needsFor` names the loudness */
/** @typedef {{scene: string, x: number, y: number}} Spot */
/** @typedef {{levels: Level[], causes: Cause[], barrier: number | null, ways: Way[], level: string, cause: string, nearest: boolean, then: boolean, spot: Spot, lairs: Lair[]}} Noise */
/** @typedef {{uuid: string, every: number | null, arrive: string, began: number | null}} Kept */
/** @typedef {{id: string, name: string, bonus: number, talk: boolean}} Reason `talk` counts only with those who can think */
/** @typedef {{at: number, shift: number | null, fights: boolean}} Outcome what the table's result starting at `at` does to the reaction roll */
/** @typedef {{uuid: string, name: string}} Named */
/** @typedef {{uuid: string, cap: number | null, passAt: number | null, reasons: Reason[], results: Outcome[], minds: Named[]}} Waking */
/** @typedef {{id: string, uuid: string, name: string, note: string, roll: string, unit: string, after: boolean}} Riser who or what stirs, how long it takes, and whether that counts from the first on its list */
/** @typedef {{uuid: string, up: boolean, perMind: number | null, awake: number | null, chance: number | null, picked: boolean, rests: string[], wakes: Riser[], doors: Riser[]}} Sleeper `rests` are the groups a hand picked to lie down, while `picked` */
/** @typedef {{id: string, name: string, uuid: string, here: number | null, lost: number, stops: number | null, stopped: boolean, come: number | null, every: number | null, most: number | null, came: number}} Band one kind of those who clear: `here` typed over the count of their camps, how many losses stop the work, and `come` of them every so many weeks up to `most` */
/** @typedef {{band: string, n: number}} Toll */
/** @typedef {{id: string, uuid: string, name: string, who: string, was: number | null, tries: number, done: boolean, chance: number | null, tolls: Toll[]}} Chamber a room to clear; `was` is how many mindless it held at first, and a `chance` of its own, with set losses, stands in place of the table */
/** @typedef {{band: string, roll: string, up: number | null, of: number | null, rises: boolean}} Loss dice of the dead, or one dead on `up` in `of`; `rises` where they walk again */
/** @typedef {{at: number, beats: string, losses: Loss[]}} Try what the table's result starting at `at` does; `beats` is how much of a room falls */
/** @typedef {{uuid: string, first: number | null, hold: boolean, began: number | null, triedOn: number, risen: Named & {past: number | null}, bands: Band[], rooms: Chamber[], outcomes: Try[], camps: Named[], hoard: string, newcomers: string}} Clearing `risen` are the dead who walk again, fought first past so many groups */
/** @typedef {{id: string, pool: boolean, uuid: string, name: string, state: string, until: number | null, stilled: string[]}} Altar an altar or a pool; `until` ends a pool's quiet and `stilled` are the traps that quiet holds back */
/** @typedef {{id: string, uuid: string, name: string, roll: string}} Brought */
/** @typedef {Named & {sure: boolean}} Reader a proficiency that reads the runes, `sure` with no throw */
/** @typedef {{id: string, name: string, bonus: number, chaotic: boolean}} Pleaser `chaotic` follows whether one of the party is */
/** @typedef {{list: Altar[], needs: number | null, readers: Reader[], brings: Brought[], level: string, gains: string, heals: number | null, resists: number | null, harm: string, pleasedAt: number | null, quiet: number | null, pleasers: Pleaser[]}} Altars */
/** @typedef {{encounters: string, meeting: string, sleeper: string, setup: string, altars: string}} Pictures */
/** @typedef {{noise: string, encounters: string, meeting: string, sleeper: string, clearing: string, altars: string, pools: string}} Cites */
/** @typedef {{noise: Noise, kept: Kept, waking: Waking, sleeper: Sleeper, clearing: Clearing, altars: Altars, pictures: Pictures, cites: Cites}} Unrest */
/** @typedef {Actor.Stored & {system: {unrest: Unrest, roster: Iterable<{name: string, quantity: number, uuid: string}>}}} UnrestPlace */

/** What a lair's sleepers are doing. */
export const LAIR = Object.freeze({ asleep: "", stirring: "stirring", walking: "walking", met: "met", gone: "gone" });
/** How much of a room a try beats. */
export const BEATS = Object.freeze({ none: "", half: "half", all: "all" });
/** What has been done to an altar. */
export const ALTAR = Object.freeze({ dark: "", weakened: "weakened", smashed: "smashed", gone: "gone" });
/** The units a time is counted in. */
export const UNITS = Object.freeze(["round", "turn", "day"]);

/**
 * @template {foundry.data.fields.DataSchema} S
 * @param {S} schema
 */
const part = (schema) => new foundry.data.fields.SchemaField(schema);
/**
 * @template {foundry.data.fields.DataSchema} S
 * @param {S} schema
 */
const rows = (schema) => new foundry.data.fields.ArrayField(part(schema));
const words = () => new foundry.data.fields.ArrayField(str());
const least = () => num({ min: 0 });
const risers = () => rows({ id: str(), uuid: str(), name: str(), note: str(), roll: str(), unit: str(), after: bool() });

/** The unrest of a place. */
export const unrestField = () => part({
  noise: part({
    levels: rows({ id: str(), name: str(), draws: bool(), steps: rows({ feet: least(), needs: num({ integer: true }) }) }),
    causes: rows({ id: str(), name: str(), level: str() }),
    barrier: least(),
    ways: rows({ id: str(), name: str(), time: str(), unit: str(), door: str() }),
    level: str(),
    cause: str(),
    nearest: bool(),
    // Whether an encounter throw follows; the loudness picked sets it.
    then: bool(),
    spot: part({ scene: str(), x: int(), y: int() }),
    lairs: rows({ id: str(), uuid: str(), name: str(), who: str(), minds: least(), way: str(), feet: least(), needs: num({ integer: true }), needsFor: str(), state: str() }),
  }),
  kept: part({ uuid: str(), every: least(), arrive: str(), began: num() }),
  waking: part({
    uuid: str(),
    cap: least(),
    passAt: num({ integer: true }),
    reasons: rows({ id: str(), name: str(), bonus: int(1), talk: bool() }),
    results: rows({ at: int(), shift: num({ integer: true }), fights: bool() }),
    minds: rows({ uuid: str(), name: str() }),
  }),
  sleeper: part({ uuid: str(), up: bool(), perMind: least(), awake: least(), chance: least(), picked: bool(), rests: words(), wakes: risers(), doors: risers() }),
  clearing: part({
    uuid: str(), first: least(), hold: bool(), began: num(), triedOn: int(), hoard: str(), newcomers: str(),
    risen: part({ uuid: str(), name: str(), past: least() }),
    bands: rows({ id: str(), name: str(), uuid: str(), here: least(), lost: int(), stops: least(), stopped: bool(), come: least(), every: least(), most: least(), came: int() }),
    rooms: rows({ id: str(), uuid: str(), name: str(), who: str(), was: least(), tries: int(), done: bool(), chance: least(), tolls: rows({ band: str(), n: int() }) }),
    outcomes: rows({ at: int(), beats: str(), losses: rows({ band: str(), roll: str(), up: least(), of: least(), rises: bool() }) }),
    camps: rows({ uuid: str(), name: str() }),
  }),
  altars: part({
    list: rows({ id: str(), pool: bool(), uuid: str(), name: str(), state: str(), until: num(), stilled: words() }),
    needs: num({ integer: true }),
    readers: rows({ uuid: str(), name: str(), sure: bool() }),
    brings: rows({ id: str(), uuid: str(), name: str(), roll: str() }),
    level: str(), gains: str(), heals: least(), resists: least(),
    harm: str(), pleasedAt: num({ integer: true }), quiet: least(),
    pleasers: rows({ id: str(), name: str(), bonus: int(1), chaotic: bool() }),
  }),
  pictures: part({ encounters: str(), meeting: str(), sleeper: str(), setup: str(), altars: str() }),
  // The pages each tab stands on, as the footer links them.
  cites: part({ noise: str(), encounters: str(), meeting: str(), sleeper: str(), clearing: str(), altars: str(), pools: str() }),
});
