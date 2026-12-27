// @ts-check
/* global game, console, CONST, Hooks, Actor, foundry */
/**
 * Moves a school a place holds of its own into a faction seated there. The
 * faction is written and read back before the place's field is emptied, and it
 * remembers its place, so a move cut off half way is taken up again and never
 * makes a second school. Nothing else writes a school onto a place.
 */
import { blankSchool } from "./fields.mjs";
import { allSchools, schoolPatch, storedSchool, unbooked } from "./store.mjs";
import { LANG_PREFIX, LOCATION_TYPE, MODULE_ID } from "../constants.mjs";
import { fighterAt } from "../games/record.mjs";
import { FACTION_TYPE } from "../../factions/constants.mjs";
import { FACTION_LEDGER, moneyRow } from "../../factions/money.mjs";
import { automationOn, unswitched } from "../../lib/automations.mjs";
import { forgetLedgers, ledgerEntry, ledgerRows } from "../../lib/ledger.mjs";
import { libraryDocsWhere } from "../../lib/library.mjs";
import { notifyFault, notifyGuidance } from "../../lib/notify.mjs";
import { inTurn } from "../../lib/record-delete.mjs";
import { isPrimaryGM, makeLoc, ownerGrant, seededId } from "../../lib/util.mjs";

/** @typedef {import("./fields.mjs").School} School */
/** @typedef {import("./fields.mjs").SchoolHouse} SchoolHouse */
/** @typedef {import("./fields.mjs").SchoolPlace} SchoolPlace */
/** @typedef {{place: string, done: boolean}} Origin the place a faction's school came from, and whether all of it is here */

const SCHOOL_PREFIX = `${LANG_PREFIX}.school`;
const loc = makeLoc(SCHOOL_PREFIX);
/** The flag a faction holds its `Origin` in. */
const ORIGIN = "schoolOf";
/** The kind of ledger a place's school kept. */
const OLD_LEDGER = "school";

/** @type {(a: unknown, b: unknown) => boolean} Whether two stored values are alike, whatever order their fields were written in. */
const same = (a, b) => foundry.utils.equals(a, b);

/**
 * The school a place still holds of its own, a copy, or null where the field is blank.
 * @param {{type: unknown, toObject: () => object}} place
 * @returns {School | null}
 */
export function heldSchool(place) {
  if (String(place.type) !== LOCATION_TYPE) return null;
  const { school } = /** @type {{system: {school: School}}} */ (place.toObject()).system;
  const blank = blankSchool();
  const filled = Object.entries(blank).some(([key, value]) => (key === "terms"
    ? Object.entries(blank.terms).some(([term, none]) => school.terms[/** @type {"worth"} */ (term)] !== none)
    : !same(school[/** @type {"keeper"} */ (key)], value)));
  return filled ? school : null;
}

/** @param {SchoolHouse} house */
const originOf = (house) => /** @type {Origin | undefined} */ (/** @type {unknown} */ (house.getFlag(/** @type {never} */ (MODULE_ID), /** @type {never} */ (ORIGIN))));

/**
 * The ids one body goes by: its own, and that of the library document it was made from.
 * @param {string} uuid
 */
const idsOf = (uuid) => [uuid, fighterAt(uuid)?._stats.compendiumSource ?? ""].map((one) => one.split(".").at(-1) ?? "").filter(Boolean);

/** @type {(a: string, b: string) => boolean} Whether two uuids are one body, or copies of one library document. */
const sameBody = (a, b) => a === b || idsOf(a).some((id) => idsOf(b).includes(id));

/**
 * Whether a faction is the school its place holds: a school there with nothing in it, or a body of no kind led by the same keeper.
 * @param {SchoolHouse} house
 * @param {string} seat
 * @param {string} keeper
 */
function standsFor({ system: { kind, school, seatUuid, leaderUuid } }, seat, keeper) {
  if (seatUuid !== seat || school.fighters.length + school.staff.length > 0) return false;
  return kind === "school" ? !keeper || !leaderUuid || sameBody(leaderUuid, keeper) : kind === "other" && keeper !== "" && sameBody(leaderUuid, keeper);
}

/**
 * The library's faction of the place this one was copied from, brought into the world, or null.
 * @param {SchoolPlace} place
 * @param {string} keeper
 */
async function fromLibrary(place, keeper) {
  const source = place._stats.compendiumSource ?? "";
  if (!source) return null;
  const shelved = /** @type {SchoolHouse[]} */ (/** @type {unknown} */ (await libraryDocsWhere("Actor", ({ type }) => type === FACTION_TYPE)));
  const held = shelved.find((one) => one.pack && one.system.seatUuid === source && (one.system.kind === "school" || (one.system.kind === "other" && sameBody(one.system.leaderUuid, keeper))));
  if (!held) return null;
  // Its own id, which the book's Adventure writes it under too.
  const data = game.actors.fromCompendium(/** @type {never} */ (held), { keepId: true });
  const made = /** @type {unknown} */ (await Actor.create(/** @type {never} */ ({ ...data, folder: place.folder?.id ?? null }), { keepId: true }));
  return /** @type {SchoolHouse | undefined} */ (made) ?? null;
}

/**
 * The faction a place's school goes to, made where there is none.
 * @param {SchoolPlace} place
 * @param {School} school
 */
async function houseFor(place, school) {
  const houses = /** @type {SchoolHouse[]} */ (/** @type {unknown} */ (game.actors.filter(({ type }) => String(type) === FACTION_TYPE)));
  const found = houses.find((one) => originOf(one)?.place === place.uuid) ?? houses.find((one) => !originOf(one) && standsFor(one, place.uuid, school.keeper)) ?? await fromLibrary(place, school.keeper);
  if (found) return found;
  const { name, img, ownership } = /** @type {{name: string, img: string, ownership: object}} */ (place.toObject());
  // The flag goes in with the faction, so a second run finds one that got no further.
  const data = { name, img, ownership, type: FACTION_TYPE, folder: place.folder?.id ?? null, system: { kind: "school", seatUuid: place.uuid }, flags: { [MODULE_ID]: { [ORIGIN]: { place: place.uuid, done: false } } } };
  const made = /** @type {unknown} */ (await Actor.create(/** @type {never} */ (data)));
  return /** @type {SchoolHouse | undefined} */ (made) ?? null;
}

/**
 * Let whoever plays a school's keeper open its faction.
 * @param {SchoolHouse} house
 */
export async function openToKeeper(house) {
  const levels = /** @type {Record<string, number>} */ (house.ownership);
  const OBSERVER = CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER;
  const owners = Object.keys(ownerGrant(fighterAt(house.system.leaderUuid)?.ownership)).filter((id) => (levels[id] ?? levels["default"] ?? 0) < OBSERVER);
  if (owners.length > 0) await house.update(/** @type {never} */ ({ ownership: { ...levels, ...Object.fromEntries(owners.map((id) => [id, OBSERVER])) } }));
}

/**
 * Hand a place's journal of money to its faction; rows come over by themselves where the faction keeps a journal already.
 * @param {SchoolPlace} place
 * @param {SchoolHouse} house
 * @returns {Promise<School["log"]>} the rows still to be written to the faction
 */
async function handLedger(place, house) {
  const entry = ledgerEntry(OLD_LEDGER, place.uuid);
  if (!entry) return [];
  if (ledgerEntry(FACTION_LEDGER, house.uuid)) return /** @type {School["log"]} */ (ledgerRows(OLD_LEDGER, place.uuid, []));
  // The flag last: until it is written the journal is still found as the place's.
  await entry.updateEmbeddedDocuments("JournalEntryPage", [...entry.pages].map(({ id }) => ({ "_id": id, "system.kind": FACTION_LEDGER })));
  await /** @type {{update: (data: object) => Promise<unknown>}} */ (/** @type {unknown} */ (entry)).update({ [`flags.${MODULE_ID}.ledger`]: { kind: FACTION_LEDGER, owner: house.uuid } });
  forgetLedgers();
  return [];
}

/**
 * Games being planned name a rented fighter's school: point them at the faction.
 * @param {string} from
 * @param {string} to
 */
async function followPlans(from, to) {
  /** @typedef {{school: string}[]} Side */
  const turned = (/** @type {Side} */ side) => side.map((one) => (one.school === from ? { ...one, school: to } : one));
  for (const place of game.actors.filter(({ type }) => String(type) === LOCATION_TYPE)) {
    const { matches } = /** @type {{system: {games: {sponsoring: {plan: {matches: {a: Side, b: Side}[]}}}}}} */ (/** @type {unknown} */ (place.toObject())).system.games.sponsoring.plan;
    if (matches.some(({ a, b }) => [...a, ...b].some(({ school }) => school === from))) await place.update(/** @type {never} */ ({ "system.games.sponsoring.plan.matches": matches.map((one) => ({ ...one, a: turned(one.a), b: turned(one.b) })) }));
  }
}

/**
 * Whether a faction holds everything its place's school did.
 * @param {SchoolHouse} house
 * @param {School} school
 */
function holdsAll(house, school) {
  const now = storedSchool(house);
  const ids = new Set(ledgerRows(FACTION_LEDGER, house.uuid, now.log).map(({ id }) => id));
  return same([now.fighters, now.staff, now.terms, now.keeper, now.paidTo], [school.fighters, school.staff, school.terms, school.keeper, school.paidTo]) && school.log.every(({ id }) => ids.has(id));
}

/**
 * Move the school a place holds into its faction, and empty the place's field once the faction is seen to hold it all.
 * @param {SchoolPlace} place
 * @param {{into?: SchoolHouse | null}} [options] the faction it goes to, where the caller knows
 * @returns {Promise<SchoolHouse | null>} null where the place holds none
 */
export async function moveSchool(place, { into = null } = {}) {
  const held = heldSchool(place);
  if (!held) return null;
  const house = into ?? await houseFor(place, held);
  if (!house) throw new Error(`no faction could be made for the school of ${place.uuid}`);
  if (!originOf(house)?.done) {
    const old = await handLedger(place, house);
    const { leaderUuid } = house.system;
    const school = {
      ...held,
      // A leader who stands in the world is kept over the library's own document of the same person.
      keeper: !held.keeper || (held.keeper.startsWith("Compendium.") && leaderUuid && sameBody(held.keeper, leaderUuid)) ? leaderUuid : held.keeper,
      paidTo: held.paidTo ?? storedSchool(house).paidTo,
      log: [...old, ...held.log].map((row, i) => moneyRow({ ...row, id: row.id || seededId(`${place.uuid}|${i}`) })),
    };
    await inTurn(house, async () => {
      const { log, art } = storedSchool(house);
      const known = new Set(ledgerRows(FACTION_LEDGER, house.uuid, log).map(({ id }) => id));
      const system = { kind: "school", seatUuid: place.uuid, ...schoolPatch({ ...school, art: art || school.art, log: [...school.log.filter(({ id }) => !known.has(id)), ...log] }) };
      await house.update(/** @type {never} */ ({ system, flags: { [MODULE_ID]: { [ORIGIN]: { place: place.uuid, done: false } } } }));
    });
    if (!holdsAll(house, school)) throw new Error(`the school of ${place.uuid} did not reach ${house.uuid} whole`);
    if (!house.pack) await openToKeeper(house);
    await followPlans(place.uuid, house.uuid);
    await house.update(/** @type {never} */ ({ [`flags.${MODULE_ID}.${ORIGIN}.done`]: true }));
  }
  await place.update(/** @type {never} */ ({ "system.school": blankSchool() }));
  return house;
}

/**
 * Move a list of places' schools, and tell the Judge.
 * @param {Iterable<Actor.Stored>} places
 */
async function moveAll(places) {
  const moved = [];
  for (const place of places) {
    try {
      const house = await moveSchool(/** @type {SchoolPlace} */ (/** @type {unknown} */ (place)));
      if (house) moved.push(house.name);
    } catch (error) {
      console.error(`${MODULE_ID} | a gladiator school stays on its place`, error);
      notifyFault("error", loc("moveFailed", { place: place.name }));
    }
  }
  if (moved.length > 0) notifyGuidance("info", loc("moved", { names: moved.join(", ") }), { permanent: true });
}

/** Move every school of the world still held by a place. For the one window that runs the world's upkeep. */
export const moveSchools = () => moveAll(/** @type {Actor.Stored[]} */ (/** @type {unknown} */ (game.actors.filter((actor) => heldSchool(actor) !== null))));

/**
 * Draw again the open windows of every school with a fighter sent to a place, whose bill says whether that fighter is away.
 * @param {string} at the place's uuid
 */
function redrawSenders(at) {
  for (const house of allSchools()) if (house.system.school.fighters.some(({ booked }) => booked.place === at)) house.render(false);
}

/** Watch for a place brought in with a school of its own, a school's new keeper, a place's bill, and a copy, whose fighters are booked nowhere. */
export function installSchools() {
  Hooks.on("preCreateActor", unswitched((actor) => {
    if (String(actor.type) !== FACTION_TYPE || !actor._stats.duplicateSource) return;
    const { fighters } = storedSchool(/** @type {SchoolHouse} */ (/** @type {unknown} */ (actor)));
    if (fighters.length > 0) actor.updateSource(/** @type {never} */ ({ system: { school: { fighters: fighters.map((one) => ({ ...one, booked: unbooked() })) } } }));
  }));
  Hooks.on("createActor", unswitched((actor) => {
    if (isPrimaryGM() && !actor.pack && heldSchool(actor)) void moveAll([/** @type {Actor.Stored} */ (/** @type {unknown} */ (actor))]);
  }));
  Hooks.on("updateActor", (actor, changes) => {
    const house = /** @type {SchoolHouse} */ (/** @type {unknown} */ (actor));
    const told = /** @type {{leaderUuid?: string, kind?: string, games?: {card?: unknown}}} */ (changes.system ?? {});
    if (told.games?.card && actor.uuid) redrawSenders(actor.uuid);
    if (!(told.leaderUuid || told.kind) || String(actor.type) !== FACTION_TYPE || house.system.kind !== "school") return;
    if (!actor.pack && automationOn("automateSchool") && isPrimaryGM()) openToKeeper(house).catch(console.error);
  });
}
