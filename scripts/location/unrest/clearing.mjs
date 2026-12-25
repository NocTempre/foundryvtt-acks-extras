// @ts-check
/**
 * The rooms of a place cleared by those who hold it, one try at a time: the
 * dead come off both sides, the risen walk the encounter table, a cleared
 * room's loot goes to the hoard and its doors stand open, and newcomers join.
 */
import { thingsOf, addThingTo, updateThingOn } from "../../lib/place-things.mjs";
import { THING_KINDS } from "../../lib/place-things-logic.mjs";
import { occupantRow } from "../../lib/place.mjs";
import { docOf, makeLoc } from "../../lib/util.mjs";
import { creatureKeys } from "../../lib/vocab.mjs";
import { secondsPerWeek } from "../../lib/world-time.mjs";
import { dealtPatch, holdsToDeal } from "../../scene-search/holds-logic.mjs";
import { LAIR } from "./fields.mjs";
import { noiseScene, openRoom } from "./ground.mjs";
import { bandAfter, dueOf, haltedBy, kindsIn, leftOf, mindlessIn, nextIn, textOf, worksOn } from "./clearing-logic.mjs";
import { PRESS, dice, sumOf, tell } from "./acts.mjs";
import { thinkersIn } from "./groups.mjs";
import { outcomeOf } from "./logic.mjs";
import { UNREST_PREFIX, act, addGroup, dayOf, keptTable, nameOf, nowTime, patchLair, rowsOf, storedUnrest, takeOff, writeRow, writeUnrest } from "./store.mjs";

/** @typedef {import("./fields.mjs").UnrestPlace} UnrestPlace */
/** @typedef {import("./fields.mjs").Unrest} Unrest */
/** @typedef {import("./fields.mjs").Band} Band */
/** @typedef {import("./fields.mjs").Chamber} Chamber */
/** @typedef {import("./fields.mjs").Clearing} Clearing */
/** @typedef {import("./clearing-logic.mjs").Bodies} Bodies */
/** @typedef {import("./logic.mjs").Group} Group */
/** @typedef {import("../../lib/roll-card.mjs").RollCardRow} CardRow */
/** @typedef {{uuid: string, name: string, quantity: number}} Line a line of a place's roster */
/** @typedef {{bodies: Bodies[], from: "table" | "text" | "roster" | "", group: Group | null, lair: string}} Held who holds a room, and where that is written */
/** @typedef {{dead: number, row: CardRow, roll: Roll | null, rises: boolean}} Fallen */

const loc = makeLoc(UNREST_PREFIX);
const PERCENT = 100;

/**
 * The stored roster of a place, a copy; none for a place that is gone.
 * @param {string} uuid
 * @returns {Line[]}
 */
function rosterOf(uuid) {
  const place = /** @type {{system?: {roster?: Iterable<Line & {toObject?: () => Line}>}} | null} */ (/** @type {unknown} */ (docOf(uuid)));
  return [...(place?.system?.roster ?? [])].map((line) => line.toObject?.() ?? line);
}

/**
 * @param {string} uuid
 * @param {Line[]} roster
 */
const writeRoster = async (uuid, roster) => /** @type {{update: (data: object) => Promise<unknown>} | null} */ (/** @type {unknown} */ (docOf(uuid)))?.update({ system: { roster } });

/**
 * Whether a roster's line is of one of the kinds of a band.
 * @param {Pick<Band, "name" | "uuid">} band
 * @returns {(line: Pick<Line, "name" | "uuid">) => boolean}
 */
function isOf({ name, uuid }) {
  const keys = new Set([name, nameOf(uuid)].filter(Boolean).flatMap((one) => [...creatureKeys(one)]));
  return (line) => (uuid !== "" && line.uuid === uuid) || [...creatureKeys(line.name)].some((key) => keys.has(key));
}

/**
 * How many of a band their camps hold: as typed, else counted.
 * @param {Clearing} clearing
 * @param {Band} band
 */
export const hereOf = ({ camps }, band) => band.here ?? camps.flatMap(({ uuid }) => rosterOf(uuid)).filter(isOf(band)).reduce((sum, { quantity }) => sum + quantity, 0);

/**
 * Who holds a room: those of it who walk the encounter table, else as typed for it or its lair, else its own occupants.
 * @param {UnrestPlace} place
 * @param {Unrest} unrest
 * @param {Pick<Chamber, "uuid" | "who">} room
 * @returns {Held}
 */
export function holdersOf(place, { noise, waking }, { uuid, who }) {
  const lair = uuid ? noise.lairs.find((one) => one.uuid === uuid) : undefined;
  const thinks = (/** @type {string} */ name) => thinkersIn(`${name} (1)`, waking.minds) > 0;
  const group = lair ? rowsOf(keptTable(place)).flatMap(({ groups }) => groups).find((one) => one.lair === lair.id) ?? null : null;
  const held = { group, lair: lair?.id ?? "" };
  const text = group?.text ?? ([who, lair?.who].find(Boolean) ?? "");
  if (lair?.state === LAIR.gone) return { ...held, bodies: [], from: "" };
  if (text) return { ...held, from: group ? "table" : "text", bodies: kindsIn(text).map((one) => ({ ...one, thinks: thinks(one.name) })) };
  return { ...held, from: "roster", bodies: rosterOf(uuid).map(({ name, quantity }) => ({ name, n: quantity, thinks: thinks(name) })) };
}

/** The groups of the risen on a place's table. */
export function risenOn(/** @type {UnrestPlace} */ place) {
  const { risen } = storedUnrest(place).clearing;
  const name = risen.name || nameOf(risen.uuid);
  const is = isOf({ name, uuid: "" });
  return name ? rowsOf(keptTable(place)).flatMap(({ groups }) => groups).filter(({ text }) => kindsIn(text).some((one) => is({ name: one.name, uuid: "" }))) : [];
}

/**
 * Write a group of the table as it is after a try.
 * @param {UnrestPlace} place
 * @param {Group} group
 * @param {Bodies[]} left
 * @param {number | null} was
 */
async function writeGroup(place, group, left, was) {
  const table = keptTable(place);
  const row = rowsOf(table).find(({ groups }) => groups.some(({ id }) => id === group.id));
  if (!textOf(left)) await takeOff(place, [group.id]);
  else if (table && row) await writeRow(table, row.from, row.groups.map((one) => (one.id === group.id ? { ...one, text: textOf(left), minds: left.filter(({ thinks }) => thinks).reduce((sum, { n }) => sum + n, 0), was } : one)));
}

/**
 * Take the fallen off a room, wherever its people are written.
 * @param {UnrestPlace} place
 * @param {Chamber} room
 * @param {Held} held
 * @param {Bodies[]} left
 */
async function writeHolders(place, room, { from, group, lair }, left) {
  if (from === "table" && group) await writeGroup(place, group, left, null);
  if (from === "text") {
    const who = textOf(left);
    if (room.who) await patchRoom(place, room.id, { who });
    else if (who) await patchLair(place, lair, { who });
  }
  if (from === "roster") await writeRoster(room.uuid, rosterOf(room.uuid).flatMap((line, i) => (left[i]?.n ? [{ ...line, quantity: left[i].n }] : [])));
  if (lair && !textOf(left)) await patchLair(place, lair, { state: LAIR.gone });
}

/**
 * Change one room of the list.
 * @param {UnrestPlace} place
 * @param {string} id
 * @param {Partial<Chamber>} patch
 */
export const patchRoom = (place, id, patch) => writeUnrest(place, { clearing: { rooms: storedUnrest(place).clearing.rooms.map((room) => (room.id === id ? { ...room, ...patch } : room)) } });

/**
 * Take the dead of a band off the camps' rosters, the first camp first.
 * @param {Clearing} clearing
 * @param {Band} band
 * @param {number} dead
 */
async function takeDead({ camps }, band, dead) {
  let left = band.here === null ? dead : 0;
  const is = isOf(band);
  for (const { uuid } of camps) {
    const roster = rosterOf(uuid);
    const line = roster.find(is);
    const falls = Math.min(line?.quantity ?? 0, left);
    left -= falls;
    if (line && falls) await writeRoster(uuid, roster.flatMap((one) => (one === line ? [{ ...one, quantity: one.quantity - falls }].filter(({ quantity }) => quantity > 0) : [one])));
  }
}

/**
 * The dead a try costs each band, thrown or as set.
 * @param {Clearing} clearing
 * @param {(import("./fields.mjs").Loss | (import("./fields.mjs").Toll & {set: true}))[]} losses
 * @returns {Promise<(Fallen & {band: Band})[]>}
 */
async function throwLosses(clearing, losses) {
  /** @type {(Fallen & {band: Band})[]} */
  const out = [];
  for (const loss of losses) {
    const band = clearing.bands.find(({ id }) => id === loss.band);
    if (!band) continue;
    const here = hereOf(clearing, band);
    const name = loc("lostOf", { band: band.name });
    if ("set" in loss) out.push({ band, dead: Math.min(here, loss.n), roll: null, rises: false, row: { name, total: Math.min(here, loss.n), detail: loc("lossSet") } });
    else if (loss.of) {
      const roll = await dice(`1d${loss.of}`);
      const falls = sumOf(roll) <= (loss.up ?? 0);
      out.push({ band, dead: falls ? Math.min(here, 1) : 0, roll, rises: loss.rises, row: { name, total: sumOf(roll), target: loss.up ?? 0, targetSuffix: "-", detail: `1d${loss.of}`, outcome: loc(falls ? "oneLost" : "noneLost"), emphasis: falls ? "failure" : "muted" } });
    } else {
      const roll = await dice(loss.roll);
      out.push({ band, dead: Math.min(here, sumOf(roll)), roll, rises: loss.rises, row: { name, total: Math.min(here, sumOf(roll)), detail: loss.roll } });
    }
  }
  return out;
}

/**
 * Move what a room's things still hold to the hoard, as one thing named for the room; a reset of a thing fills it anew.
 * @param {string} from
 * @param {string} hoard
 * @param {string} name
 * @returns {Promise<number>} how many rows moved
 */
async function moveLoot(from, hoard, name) {
  const [room, to] = [from, hoard].map((uuid) => /** @type {Actor.Implementation | null} */ (/** @type {unknown} */ (docOf(uuid))));
  if (!room || !to || room === to) return 0;
  const full = thingsOf(room).map((thing) => ({ thing, holds: holdsToDeal(thing) })).filter(({ holds }) => holds.length);
  const holds = full.flatMap((one) => one.holds).map((hold, i) => ({ ...hold, id: `hold-${i + 1}` }));
  if (!holds.length) return 0;
  await addThingTo(to, { kind: THING_KINDS.CONTAINER, params: { name: loc("lootFrom", { name }), holds } });
  for (const { thing, holds: gone } of full) await updateThingOn(room, thing.id, { state: dealtPatch(thing, gone) });
  return holds.length;
}

/**
 * Let the newcomers due join: the losses are made good by as many, and the place they go to holds them.
 * @param {UnrestPlace} place
 * @returns {Promise<{name: string, n: number}[]>}
 */
async function settleNewcomers(place) {
  const { clearing } = storedUnrest(place);
  const due = newcomersDue(clearing);
  if (!due.length) return [];
  const come = new Map(due.map(({ band, n }) => [band.id, n]));
  await writeUnrest(place, { clearing: { bands: clearing.bands.map((band) => {
    const n = come.get(band.id) ?? 0;
    return n ? { ...bandAfter(band, -n), came: band.came + n } : band;
  }) } });
  const roster = rosterOf(clearing.newcomers);
  for (const { band, n } of due) {
    const at = roster.findIndex(isOf(band));
    const actor = docOf(band.uuid);
    const held = roster[at];
    if (held) roster[at] = { ...held, quantity: held.quantity + n };
    else roster.push(/** @type {Line} */ (actor ? occupantRow(actor, { quantity: n, hidden: true }) : { uuid: "", name: band.name, quantity: n, hidden: true }));
  }
  if (clearing.newcomers) await writeRoster(clearing.newcomers, roster);
  return due.map(({ band: { name }, n }) => ({ name, n }));
}

/**
 * The newcomers due and not yet there.
 * @param {Clearing} clearing
 */
function newcomersDue({ bands, began }) {
  const weeks = began === null ? 0 : (nowTime() - began) / secondsPerWeek();
  return bands.map((band) => ({ band, n: dueOf(band, weeks) })).filter(({ n }) => n > 0);
}

/** @param {{name: string, n: number}[]} came */
const cameLine = (came) => (came.length ? [loc("newcomers", { who: textOf(came) })] : []);

/** @typedef {{room?: string, total?: number | null}} Trying the room picked by hand, and what the table is taken to come to */

/**
 * A group of the risen as those who hold a room; none of them thinks.
 * @param {Group | null} group
 * @returns {Held}
 */
const risenAs = (group) => ({ bodies: kindsIn(group?.text ?? "").map((one) => ({ ...one, thinks: false })), from: "table", group, lair: "" });

/**
 * One try at a room, with its card: the next in order, or the one picked.
 * @param {UnrestPlace} place
 * @param {Trying} [how]
 */
export const clearRoom = (place, { room: picked = "", total: typed = null } = {}) => act(place, async () => {
  const came = await settleNewcomers(place);
  const unrest = storedUnrest(place);
  const { clearing } = unrest;
  const chosen = clearing.rooms.find(({ id }) => id === picked);
  const { group, room } = chosen ? { group: null, room: chosen } : nextIn(clearing, risenOn(place));
  const title = loc("clearTitle", { name: room?.name ?? clearing.risen.name });
  if (!group && !room) {
    await tell(place, { title: loc("tab.clearing"), bare: true, lines: [...cameLine(came), loc("allCleared")] }, []);
    return;
  }
  const held = room ? holdersOf(place, unrest, room) : risenAs(group);
  const was = (room ?? group)?.was ?? mindlessIn(held.bodies);
  const tried = held.bodies.some(({ n }) => n > 0) ? await tryAt(clearing, room, held.bodies, { was, typed }) : { left: [], rows: [], rolls: [], fallen: [], lines: [loc("nobodyThere")] };
  if (!tried) {
    await tell(place, { title, bare: true, lines: [...cameLine(came), loc("noTries")] }, []);
    return;
  }
  const { left, rows, rolls, fallen, lines } = tried;
  if (room) await writeHolders(place, room, held, left);
  else if (group) await writeGroup(place, group, left, was);
  const cleared = !textOf(left);
  const after = await countDead(place, fallen);
  const walk = await raise(place, fallen);
  const ends = room ? await settleRoom(place, room, { cleared, was }) : [];
  await writeUnrest(place, { clearing: { triedOn: dayOf(unrest), began: clearing.began ?? nowTime() } });
  await tell(place, {
    title, labels: { total: loc("rolled"), target: loc("needs") }, bare: !rows.length, sections: rows.length ? [{ rows }] : [],
    lines: [...cameLine(came), ...lines, loc(cleared ? "beatenAll" : "stillHeld", { who: textOf(left) }), ...walk, ...ends, ...(haltedBy(after) ? [loc("losesStop")] : [])],
  }, rolls);
});

/** @typedef {{left: Bodies[], rows: CardRow[], rolls: (Roll | null)[], fallen: (Fallen & {band: Band})[], lines: string[]}} Tried */

/**
 * The throws of a try: on the table, or at a room's own chance with its set losses.
 * @param {Clearing} clearing
 * @param {Chamber | null} room
 * @param {Bodies[]} bodies
 * @param {{was: number, typed: number | null}} at
 * @returns {Promise<Tried | null>} null where nothing says what a try brings
 */
async function tryAt(clearing, room, bodies, { was, typed }) {
  if (room && room.chance !== null) {
    const roll = await dice(`1d${PERCENT}`);
    const at = typed ?? sumOf(roll);
    const wins = at <= room.chance;
    const fallen = await throwLosses(clearing, room.tolls.map((toll) => ({ ...toll, set: true })));
    /** @type {CardRow} */
    const row = { name: loc("theTry"), total: at, target: room.chance, targetSuffix: "-", detail: loc("ownOdds"), outcome: loc(wins ? "allFall" : "noneFall"), emphasis: wins ? "success" : "failure" };
    return { left: wins ? leftOf(bodies, "all", was) : bodies, rows: [row, ...fallen.map((one) => one.row)], rolls: [roll], fallen, lines: [] };
  }
  const { formula = "" } = /** @type {{formula?: string} | null} */ (/** @type {unknown} */ (docOf(clearing.uuid))) ?? {};
  const roll = typed === null ? await dice(formula) : null;
  const at = typed ?? (roll ? sumOf(roll) : null);
  const does = at === null ? null : outcomeOf(clearing.outcomes, at);
  if (at === null || !does) return null;
  const fallen = await throwLosses(clearing, does.losses);
  const left = leftOf(bodies, does.beats, was);
  const fell = kindsFallen(bodies, left);
  /** @type {CardRow} */
  const row = { name: loc("theTry"), total: at, detail: roll ? roll.formula : loc("byHand"), outcome: fell ? loc("fell", { who: fell }) : loc("noneFall"), emphasis: fell ? "success" : "failure" };
  return { left, rows: [row, ...fallen.map((one) => one.row)], rolls: [roll, ...fallen.map((one) => one.roll)], fallen, lines: [] };
}

/**
 * @param {Bodies[]} before
 * @param {Bodies[]} left
 */
const kindsFallen = (before, left) => textOf(before.map((one, i) => ({ ...one, n: one.n - (left[i]?.n ?? 0) })));

/**
 * Write each band's dead, on its own count and off its camps.
 * @param {UnrestPlace} place
 * @param {(Fallen & {band: Band})[]} fallen
 */
async function countDead(place, fallen) {
  const { clearing } = storedUnrest(place);
  for (const { band, dead } of fallen) if (dead) await takeDead(clearing, band, dead);
  const bands = clearing.bands.map((band) => fallen.filter((one) => one.band.id === band.id).reduce((now, { dead }) => bandAfter(now, dead), band));
  await writeUnrest(place, { clearing: { bands } });
  return bands;
}

/**
 * Send the dead who walk again to the encounter table.
 * @param {UnrestPlace} place
 * @param {Fallen[]} fallen
 */
async function raise(place, fallen) {
  const { risen } = storedUnrest(place).clearing;
  const n = fallen.filter(({ rises }) => rises).reduce((sum, { dead }) => sum + dead, 0);
  const name = risen.name || nameOf(risen.uuid);
  if (!n || !name) return [];
  const text = textOf([{ name, n }]);
  const row = await addGroup(place, { text, from: "", lair: "", minds: 0 });
  return [row === null ? loc("riseNoTable", { who: text }) : loc("rise", { who: text, row })];
}

/**
 * Mark a room tried, and one cleared as looted with its doors open.
 * @param {UnrestPlace} place
 * @param {Chamber} room
 * @param {{cleared: boolean, was: number}} came
 * @returns {Promise<string[]>} the card's lines
 */
async function settleRoom(place, room, { cleared, was }) {
  const { hoard } = storedUnrest(place).clearing;
  const opened = await openRoom(noiseScene(place), room.uuid);
  await patchRoom(place, room.id, { tries: room.tries + 1, was, done: cleared });
  const moved = cleared ? await moveLoot(room.uuid, hoard, room.name) : 0;
  return [...(opened ? [loc("doorsStand")] : []), ...(moved ? [loc("lootGoes", { name: nameOf(hoard) })] : [])];
}

/**
 * Let the newcomers due join, with a card.
 * @param {UnrestPlace} place
 */
export const letJoin = (place) => act(place, async () => {
  const came = await settleNewcomers(place);
  await tell(place, { title: loc("newcomersTitle"), bare: true, lines: came.length ? cameLine(came) : [loc("noNewcomers")] }, []);
});

/**
 * What a dawn asks of a place's clearing: a card with the next try's button, the newcomers' button, or none.
 * @param {UnrestPlace} place
 * @param {number} dawns
 */
export function tellClearing(place, dawns) {
  const unrest = storedUnrest(place);
  const { clearing } = unrest;
  const day = dayOf(unrest);
  const works = worksOn(clearing, day);
  const due = newcomersDue(clearing);
  if (!works && !due.length) return null;
  const { group, room } = nextIn(clearing, risenOn(place));
  return tell(place, {
    title: loc("clearingDay", { day }), bare: true,
    lines: [...due.map(({ band: { name }, n }) => loc("dueBand", { name, n })), ...(works ? [loc(dawns > 1 ? "clearNexts" : "clearNext", { n: dawns, name: room?.name ?? group?.text ?? "" })] : [])],
    buttons: [
      ...(works ? [{ action: PRESS.clear, label: loc("clearNow"), rolls: true, data: { place: place.uuid } }] : []),
      ...(due.length ? [{ action: PRESS.arrive, label: loc("letJoin"), icon: "fa-solid fa-people-group", data: { place: place.uuid } }] : []),
    ],
  }, []);
}
