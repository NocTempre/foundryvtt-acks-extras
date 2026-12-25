// @ts-check
/* global foundry */
/**
 * What a faction stores of the gladiator school it is: its fighters and staff
 * and the terms it is run on. Who keeps it, where it stands and its money are
 * the faction's own. Every term is blank until a Judge or an import fills it.
 */
import { bool, int, num, str } from "../../lib/fields.mjs";

/** @typedef {"training" | "ready" | "out" | "dead"} FighterState `out` for one who failed the training */
/** @typedef {{place: string, bout: string, rent: number, prize: number, death: boolean}} Booking a contest a fighter was sent to, and what is paid for it */
/** @typedef {{id: string, uuid: string, name: string, style: string, state: FighterState, unfit: boolean, ready: number | null, worth: number | null, rent: number | null, prize: number | null, fights: number[], booked: Booking, last: {bout: string, rent: number}}} Fighter `last` is the newest contest settled, for a rent handed back */
/** @typedef {{id: string, role: string, uuid: string, name: string, count: number, wage: number | null, note: string}} Staff */
/** @typedef {Record<"candidate" | "kit" | "months" | "worth" | "upkeep" | "healEach" | "perTrainer" | "perMaster" | "perGuard" | "perHealer" | "wageTrainer" | "wageMaster" | "wageGuard" | "wageHealer" | "rent" | "rentVeteran" | "deathTimes" | "prize" | "roundTo" | "fightsYear" | "gradFail" | "gradFailUnfit" | "slain" | "lost" | "slainDeath" | "freeWins" | "freeFights" | "fund" | "rivals", number | null> & Record<"gradRoll" | "fateRoll", string>} Terms */
/** @typedef {import("../../lib/ledger.mjs").LedgerRow} LedgerRow */
/** @typedef {{fighters: Fighter[], staff: Staff[], terms: Terms}} SchoolWork what a faction keeps under `system.school` */
/** @typedef {SchoolWork & {keeper: string, art: string, paidTo: number | null, log: (LedgerRow & {what: string, who: string, gp: number})[]}} School the work with the faction's leader, banner and money, as the acts read it */
/** @typedef {Actor.Stored & {system: {kind: string, school: SchoolWork, leaderUuid: string, seatUuid: string}}} SchoolHouse a faction that is a school */
/** @typedef {Actor.Stored & {system: {school: School}}} SchoolPlace a place that still holds a school of its own (`move.mjs`) */

/**
 * @template {foundry.data.fields.DataSchema} S
 * @param {S} schema
 */
const rows = (schema) => new foundry.data.fields.ArrayField(new foundry.data.fields.SchemaField(schema));
const least = () => num({ min: 0 });

/** The terms that are figures, in the order and under the heads the setup form draws them. */
export const TERM_GROUPS = Object.freeze({
  taking: /** @type {const} */ (["candidate", "kit", "months", "worth"]),
  month: /** @type {const} */ (["upkeep", "healEach"]),
  staff: /** @type {const} */ (["perTrainer", "wageTrainer", "perMaster", "wageMaster", "perGuard", "wageGuard", "perHealer", "wageHealer"]),
  renting: /** @type {const} */ (["rent", "rentVeteran", "deathTimes", "prize", "roundTo", "fightsYear", "freeWins", "freeFights"]),
  town: /** @type {const} */ (["fund", "rivals"]),
  training: /** @type {const} */ (["gradFail", "gradFailUnfit"]),
  fate: /** @type {const} */ (["slain", "lost", "slainDeath"]),
});
/** The terms that are dice, by the group they stand in. */
export const TERM_DICE = Object.freeze({ training: "gradRoll", fate: "fateRoll" });

/** What a school's staff may be. */
export const ROLES = /** @type {const} */ (["trainer", "master", "guard", "healer", "other"]);

/** Terms nobody has filled. */
const blankTerms = () => {
  /** @type {[string, string | null][]} */
  const none = [...Object.values(TERM_GROUPS).flat().map((key) => /** @type {[string, null]} */ ([key, null])), ...Object.values(TERM_DICE).map((key) => /** @type {[string, string]} */ ([key, ""]))];
  return /** @type {Terms} */ (/** @type {unknown} */ (Object.fromEntries(none)));
};

/** @returns {School} a school nobody has filled */
export const blankSchool = () => ({ keeper: "", art: "", fighters: [], staff: [], terms: blankTerms(), paidTo: null, log: [] });

/** A school's fighters, staff and terms. */
const workFields = () => ({
  fighters: rows({
    // `name` stands for one nobody has made an actor of yet.
    id: str(), uuid: str(), name: str(), style: str(), state: str({ initial: "ready" }), unfit: bool(),
    // When the training ends, in world time; null where nobody said how long it takes.
    ready: num(),
    // A figure of the fighter's own stands before the one the terms work out.
    worth: least(), rent: least(), prize: least(),
    fights: new foundry.data.fields.ArrayField(num({ nullable: false, initial: 0 })),
    booked: new foundry.data.fields.SchemaField({ place: str(), bout: str(), rent: int(0, { min: 0, integer: false }), prize: int(0, { min: 0, integer: false }), death: bool() }),
    last: new foundry.data.fields.SchemaField({ bout: str(), rent: int(0, { min: 0, integer: false }) }),
  }),
  staff: rows({ id: str(), role: str({ initial: "trainer" }), uuid: str(), name: str(), count: int(1, { min: 0 }), wage: least(), note: str() }),
  terms: new foundry.data.fields.SchemaField({
    ...Object.fromEntries(Object.values(TERM_GROUPS).flat().map((key) => [key, least()])),
    ...Object.fromEntries(Object.values(TERM_DICE).map((key) => [key, str()])),
  }),
});

/** The school a faction is. */
export const schoolField = () => new foundry.data.fields.SchemaField(workFields());

/** A school as a place held it before a school was a faction, read only to be moved (`move.mjs`). */
export const placeSchoolField = () => new foundry.data.fields.SchemaField({
  keeper: str(),
  art: str(),
  ...workFields(),
  paidTo: num(),
  log: rows({ id: str(), time: num({ nullable: false, initial: 0 }), what: str(), who: str(), gp: num({ nullable: false, initial: 0 }) }),
});
