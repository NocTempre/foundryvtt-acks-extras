// @ts-check
/**
 * Who tends whom on a day of rest (RR p. 112, Healing). The night's rows name a
 * patient's healer (`camp-head.mjs`, `healer`); a row left alone is given one
 * here, and both the rows and End day read this one answer.
 *
 * How many a healer tends and the die his care adds are his own Healing's
 * `patients` limitation and `patientCare` roll, else the imported definition's.
 * With neither, no healer is given and a named one adds nothing.
 */
import { getMemberActor, realMembers } from "./formation-model.mjs";
import { restTarget, stashReader } from "./rest-healing.mjs";
import { isGroupActor } from "../lib/group-logic.mjs";
import { resolveLevelValue } from "../lib/vocab.mjs";
import { PROFICIENCY_QUERIES, consumedRows, proficiencyRows } from "../lib/typed-modifiers.mjs";
import { actorAlignment } from "../lib/actor-read.mjs";
import { itemCite } from "../lib/library.mjs";
import { makeLoc } from "../lib/util.mjs";
import { animalNeeds, isDiceExpression } from "../lib/survival.mjs";

const loc = makeLoc("ACKS-FORMATION");

/** A `healer` answer that refuses care. */
const NO_HEALER = "none";

const PATIENTS_CONDITION = "patients";
const CARE_ROLL = "patientCare";

/** @typedef {{id: string, name: string, cap: number|null, die: string|null, cite: string, hurt: boolean, patients: string[]}} Healer */
/** @typedef {{members?: object[], id?: string}} CareParty */
/** @typedef {{actorId: string}} CareMember */
/** @typedef {{by: string, name: string, times: number, cite: string}} Comfort  One member's Consolation. */
/** @typedef {{stash: () => Map<string, object>, healer: Healer|null, tending: boolean, comfort: Comfort|null}} BodyCare */
/** @typedef {{id: string, name: string, type?: string, flags?: unknown}} CareActor */
/** @typedef {Record<string, {healer?: string}|undefined>} CareHeads the night's answers by `member.actorId` */
/** @typedef {{type?: string, condition?: string, value?: unknown, key?: string, formula?: unknown}} CareRow */

/**
 * What one actor brings as a healer, or null without Healing.
 * @param {CareActor} actor
 * @returns {{cap: number|null, die: string|null, cite: string}|null}
 */
function careOf(actor) {
  const held = proficiencyRows(actor, PROFICIENCY_QUERIES.healing);
  if (!held) return null;
  const limit = (/** @type {CareRow} */ r) => r.type === "limitation" && r.condition === PATIENTS_CONDITION;
  const care = (/** @type {CareRow} */ r) => r.key === CARE_ROLL && isDiceExpression(r.formula);
  const row = /** @type {CareRow|undefined} */ (held.rows.find(limit) ?? held.library.find(limit));
  const roll = /** @type {CareRow|undefined} */ (held.rolls.find(care) ?? held.libraryRolls.find(care));
  const cap = resolveLevelValue(row?.value, held.rank, { rank: held.rank });
  return {
    cap: cap != null && cap > 0 ? Math.floor(cap) : null,
    die: roll ? String(roll.formula).replaceAll(/\s+/gu, "") : null,
    cite: held.cite,
  };
}

/**
 * The party's healers and each patient's. A named healer stands, past the
 * number he can tend too; then the worst hurt of the rest are given to the
 * healers with room. A healer who is hurt is given nobody, because a day spent
 * tending is not one spent resting, and he tends if a row names him.
 *
 * @param {CareParty} formation
 * @param {CareHeads} heads
 * @param {() => Map<string, object>} stash  `stashReader`'s
 * @returns {{healers: Healer[], byPatient: Map<string, Healer>, patients: Set<string>, hurt: Set<string>}}
 *   `patients` are the bodies that may be tended at all, `hurt` those a day of rest would heal
 */
export function careToday(formation, heads, stash) {
  /** @type {Healer[]} */
  const healers = [];
  /** @type {{id: string, missing: number}[]} */
  const hurt = [];
  /** @type {Set<string>} */
  const hurtAll = new Set();
  /** @type {Set<string>} */
  const patients = new Set();
  for (const member of /** @type {CareMember[]} */ (realMembers(formation))) {
    const actor = /** @type {CareActor|null} */ (getMemberActor(member));
    if (!actor || isGroupActor(actor)) continue;
    const { hp } = restTarget(formation.id, member, actor, stash) ?? {};
    if (!hp || hp.value <= 0) continue;
    const missing = hp.max - hp.value;
    const care = careOf(actor);
    if (care) healers.push({ id: member.actorId, name: actor.name, hurt: missing > 0, patients: [], ...care });
    if (missing > 0) hurtAll.add(member.actorId);
    if (animalNeeds(actor).stated) continue;
    patients.add(member.actorId);
    if (missing > 0) hurt.push({ id: member.actorId, missing });
  }

  /** @type {Map<string, Healer>} */
  const byPatient = new Map();
  const give = (/** @type {string} */ id, /** @type {Healer} */ healer) => {
    byPatient.set(id, healer);
    healer.patients.push(id);
  };
  /** @type {{id: string, missing: number}[]} */
  const open = [];
  for (const row of hurt) {
    const said = heads[row.id]?.healer ?? "";
    const named = healers.find((h) => h.id === said && h.id !== row.id);
    if (named) give(row.id, named);
    else if (said !== NO_HEALER) open.push(row);
  }
  for (const { id } of open.sort((a, b) => b.missing - a.missing)) {
    const free = healers.find((h) => h.id !== id && h.die && !h.hurt && h.patients.length < (h.cap ?? 0));
    if (free) give(id, free);
  }
  const resting = [...hurtAll].filter((id) => healers.every((h) => h.id !== id || h.patients.length === 0));
  return { healers, byPatient, patients, hurt: new Set(resting) };
}

/**
 * Who consoles this body for the day (RR p. 64, Consolation): another member whose power
 * multiplies what rest heals. One of another alignment is not consoled, nor an animal.
 * @param {CareParty} formation
 * @param {string} actorId
 * @returns {Comfort|null}
 */
function comfortOf(formation, actorId) {
  const members = /** @type {CareMember[]} */ (realMembers(formation));
  const body = /** @type {CareActor|null} */ (getMemberActor(members.find((m) => m.actorId === actorId)));
  if (!body || animalNeeds(body).stated) return null;
  const creed = actorAlignment(body);
  for (const member of members) {
    const actor = /** @type {CareActor|null} */ (getMemberActor(member));
    if (!actor || member.actorId === actorId) continue;
    const other = actorAlignment(actor);
    if (creed && other && creed !== other) continue;
    const row = /** @type {{item: {name: string} & import("../lib/library.mjs").LibraryDoc, value: number|null}[]} */ (consumedRows(actor, "restHealing")).find((r) => Number(r.value) > 1);
    if (row) return { by: actor.name, name: row.item.name, times: Number(row.value), cite: itemCite(row.item) };
  }
  return null;
}

/**
 * What the closing day's care is for each member, as `healRestDay` takes it.
 * A day that is no day of rest has none.
 * @param {CareParty} formation
 * @param {CareHeads} heads
 * @param {{kind?: string}|null} day
 * @returns {(member: CareMember) => BodyCare}
 */
export function restCare(formation, heads, day) {
  const stash = stashReader(formation.id);
  const care = day?.kind === "camp" ? careToday(formation, heads, stash) : null;
  return ({ actorId }) => ({
    stash,
    healer: care?.byPatient.get(actorId) ?? null,
    tending: Boolean(care?.healers.some((h) => h.id === actorId && h.patients.length)),
    comfort: care ? comfortOf(formation, actorId) : null,
  });
}

/**
 * Each row's healer choices on a day of rest, by `member.actorId`: whom the day
 * gives with nothing said, nobody, and every healer but the body itself. A body
 * with no choice to make has no entry.
 * @param {CareParty} formation
 * @param {{day: {kind?: string}, camp: {heads: CareHeads}}} t  a `travelOf` result
 * @returns {Map<string, {options: {value: string, label: string, selected: boolean}[], label: string}>}
 */
export function healerChoices(formation, { day, camp }) {
  /** @type {ReturnType<typeof healerChoices>} */
  const out = new Map();
  if (day.kind !== "camp") return out;
  const { healers, byPatient, patients } = careToday(formation, camp.heads, stashReader(formation.id));
  const load = (/** @type {Healer} */ h) => (h.cap === null ? h.name : loc("camp.heads.healer.load", { name: h.name, count: h.patients.length, cap: h.cap }));
  for (const id of patients) {
    const others = healers.filter((h) => h.id !== id);
    if (!others.length) continue;
    const said = camp.heads[id]?.healer ?? "";
    const chosen = said === NO_HEALER || others.some((h) => h.id === said) ? said : "";
    const given = chosen ? undefined : byPatient.get(id);
    const options = [
      { value: "", label: given ? loc("camp.heads.healer.given", { name: given.name }) : loc("camp.heads.healer.nobodyGiven") },
      { value: NO_HEALER, label: loc("camp.heads.healer.none") },
      ...others.map((h) => ({ value: h.id, label: load(h) })),
    ].map((o) => ({ ...o, selected: o.value === chosen }));
    out.set(id, { options, label: options.find((o) => o.selected)?.label ?? "" });
  }
  return out;
}

/**
 * What a healer's care, a consoling member and a place of power added to one body's day of rest, as the tail of the
 * card's words; empty for a body neither reached.
 * @param {{care?: {roll: number, die: string, name: string, cite: string}|null, ground?: {points: number, name: string}, comfort?: (Comfort & {points: number})|null}} healing
 * @returns {string}
 */
export function careNote({ care, ground, comfort }) {
  return (comfort ? `; ${loc(comfort.cite ? "rest.healing.consoledCited" : "rest.healing.consoled", comfort)}` : "") + (care ? `; ${loc(care.cite ? "rest.healing.tendedCited" : "rest.healing.tended", care)}` : "") + (ground?.points ? `; ${loc("rest.healing.ground", ground)}` : "");
}
