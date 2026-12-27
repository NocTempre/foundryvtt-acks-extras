/**
 * Research projects at a location: the record, the facility a project reads and
 * the operations on both. Foundry-free: every clock reading, imported table,
 * permission and write is an argument or a dependency, so a test or a consumer
 * supplies its own.
 *
 * The record is `flags["acks-extras"].magic = {facilities, rooms, projects}` on the
 * `location` actor. `facilities` is `{library, workshop}`, the gold value the
 * place's owner writes for each (null while unset); `rooms` are its libraries and workrooms (`research-rooms.mjs`). A PROJECT is `{id, kind, subject,
 * level, casterLevel, costs, researcher, assistants, paid, posted, credited, dueDays, bucket, throw,
 * status, opened, closed}`:
 * - `kind` is one of `PROJECT_KIND`; `subject` is `{uuid, name, img}` of the spell
 *   or item (blank for none); `level` is the level of effect the facility's
 *   minimum is read by;
 * - `replaces` is the uuid of the spell a newly practised or learned one takes the repertoire place of;
 * - `room` is the id of the room a project is worked in or, for a copy, the one its formula is in; blank reads the best its researcher may use;
 * - `casterLevel` is a caster level typed for the researcher, null while their own is read;
 * - `costs` are the three costs as due, in gold, null where nothing is entered;
 * - `researcher` and `assistants` are actor uuids of the characters linked to the
 *   location (`linked`);
 * - `paid` is what the material cost was paid at the start, `{material, day}`;
 * - `posted` is the days worked and not yet credited, `[{day, pace}]`, one per calendar
 *   day, which `post` and `postRange` write, `withdraw` takes back and `credit` consumes once
 *   world time has passed the day and every rate the day is worth is read; a passed day with a
 *   rate unread stays posted;
 * - `credited` is the research done so far, `[{day, amount, by}]`, one row per counted
 *   participant and day (`by` is the actor's uuid, `amount` a gold figure above zero), which only `credit` writes;
 * - `dueDays` is the entry, made by hand, for how many days the research takes, read only while
 *   the rates it would be computed from are not imported, and counted against the days
 *   credited, which are days whose gold was read;
 * - `bucket` is the components bucket as lib stores an answer, `[{uuid, qty, fit}]`,
 *   which the end of the project settles;
 * - `throw` is `{target}` where a throw has been fixed, null otherwise;
 * - `outcome` is what Finish came to, `{result, die, total, target, day}` (`result` is
 *   `success` or `failure`), null while the project is open, and is written in the same
 *   write that closes it.
 * The researcher's sheet links to the project and does not own it.
 *
 * Nothing here is a figure. The facility's minimum, step, bonus size and cap are
 * the imported passages (`research-tables.mjs`), passed in as `tables`, and a
 * figure that is not read answers null: a verdict is then `unknown`, which blocks
 * and warns nothing, and a bonus is null.
 */
import { facilityMinimum, facilityBonus, researchRateAt, footnoteNames, assistantCapacity, assistantMinimum, substitutionPenalty, isAutoFail } from "./research-tables.mjs";
import { bucketView, settlementPlan, counts, coverage, COVERAGE, ENTRY_KIND, OUTCOME, SETTLE } from "../lib/bucket.mjs";
import { xpPartValue } from "../lib/bucket-value.mjs";
import { POWER_KIND, POWER_ROW_PREFIX } from "./power-ledger.mjs";
import { foldName } from "../lib/spell-sources.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { numOrNull as num } from "../lib/util.mjs";
import { autoVerdict } from "../lib/throws.mjs";
import { workingLevel } from "./research-needs.mjs";
import { aidRate, aidThrow } from "./research-aids.mjs";
import { aidParts, handThrown, libraryGrowth, sampleBonus } from "./research-throw.mjs";
import { withWorkedCosts } from "./research-costs.mjs";
import { dressProject } from "./research-view.mjs";
import { barsOf, cleanRooms, changedRooms, grownIn, pickRoom, placeIn, roomGate } from "./research-rooms.mjs";
import { fillsRepertoire, refusesPace, studentOf, studies } from "./research-study.mjs";
import { cleanCreature, cleanMaking, costRaise, creationFacility, creationRow, designedCreature, isCreatureKind, makesCreature, makingView } from "./research-creature.mjs";
import { FACILITY, FACILITY_KEYS, KIND_FACILITIES, UNDEAD_CONSTRUCT, formulaKind, formulaRead, isFormulaKind, needsSubject, PROJECT_KIND, subjectFits, writesSubject } from "./research-kinds.mjs";
import { aftermathOf, cleanExperiment, experimentLevel, failingBand, insightOf, methodOf, patchedExperiment, timesOf } from "./research-experiment.mjs";

export { FACILITY, FACILITY_KEYS, KIND_FACILITIES, PROJECT_KIND };

/** Every kind, in the order a picker lists them. */
export const PROJECT_KINDS = Object.freeze(Object.values(PROJECT_KIND));

/**
 * The facilities a project reads; a kind alone reads its kind's.
 * @param {unknown} project
 * @returns {ReadonlyArray<{value: string, table: string}>}
 */
function facilitiesOf(project) {
  const { kind, creature = null } = typeof project === "string" ? { kind: project } : /** @type {{kind: string, creature?: {undead: boolean} | null}} */ (project);
  if (kind === PROJECT_KIND.construct && creature?.undead) return UNDEAD_CONSTRUCT;
  return /** @type {Record<string, ReadonlyArray<{value: string, table: string}> | undefined>} */ (KIND_FACILITIES)[kind] ?? [];
}

/** The kinds of document a project's components bucket takes by a drop (lib's bucket entry kinds). */
export const COMPONENT_KINDS = Object.freeze([ENTRY_KIND.item, ENTRY_KIND.actor, ENTRY_KIND.token]);

/** The three costs a project is due, in the order the panel draws them. */
export const COST_KEYS = Object.freeze(["material", "component", "research"]);

/** The ways a day is worked: dedicated, ancillary, or both together (overtime). */
export const PACE = Object.freeze({ dedicated: "dedicated", ancillary: "ancillary", both: "both" });

/** Every pace, in the order the tab draws them. */
export const PACES = Object.freeze(Object.values(PACE));

/** The operations a request names. */
export const PROJECT_OP = Object.freeze({ create: "create", update: "update", close: "close", facility: "facility", post: "post", postRange: "postRange", withdraw: "withdraw", credit: "credit", finish: "finish", place: "place", room: "room" });

/** The die a research throw rolls; the throw is the die and the throw's modifiers against the target. */
export const THROW_DIE = "1d20";

/**
 * How a component row stands to the project: matched to the effect, a substitute for it, or a
 * miscellaneous component. The substituted share of the component cost takes a throw penalty and turns the
 * formula off, and a miscellaneous row stands as a substitute in every kind but a ritual, which takes none
 * (`barredEntries`). A row that is arcane or divine power is matched unless the Judge marks it otherwise (`projectEntries`).
 */
export const COMPONENT_FIT = Object.freeze({ matched: "matched", substitute: "substitute", miscellaneous: "miscellaneous" });

/** The reason a ritual's miscellaneous row counts for nothing (lib's entry `reason`). */
export const RITUAL_BARRED = "miscellaneous";

/**
 * The bucket's rows as a project counts them: in a ritual project a miscellaneous row carries the reason
 * `RITUAL_BARRED`, so it is listed, dimmed and never totalled, never part of the substituted share and never
 * spent. Any other kind's rows are returned as they are.
 */
export function barredEntries(project, entries) {
  if (project?.kind !== PROJECT_KIND.ritual) return entries ?? [];
  return (entries ?? []).map((e) => (e.fit === COMPONENT_FIT.miscellaneous && !e.reason ? { ...e, reason: RITUAL_BARRED } : e));
}

/** A stored bucket with a power row added: the amount joins a row already there, and a row is never held above `held`. Null where nothing can be added. */
export function withPowerRow(bucket, kind, amount, held) {
  const uuid = `power:${kind}`;
  const have = (bucket ?? []).find((r) => r.uuid === uuid);
  const room = Math.floor(Number(held)) - (have?.qty ?? 0);
  const add = Math.min(Math.floor(Number(amount)), room);
  if (!Number.isFinite(add) || add < 1) return null;
  return have ? bucket.map((r) => (r.uuid === uuid ? { ...r, qty: r.qty + add } : r)) : [...(bucket ?? []), { uuid, qty: add, fit: "" }];
}

/** The fit a stored power row stands at: matched unless the row says otherwise (power is no substitute); a document row's default is the policy's. */
export const powerRowFit = (stored) => str(stored) || COMPONENT_FIT.matched;

/**
 * A power row's value toward a component cost: its amount in gp, since the page counts arcane and divine power in
 * gp of power (RR ch. 8). `each` is that unit, so lib's `withQty` keeps the value at the row's held amount.
 */
export const powerRowValue = () => ({ each: 1, gp: null, source: "power", cite: "RR ch. 8" });

/** What becomes of the components bucket on every outcome: spent. A creature is marked, never deleted (`settlementPlan`). */
export const COMPONENT_SETTLE = Object.freeze({ [OUTCOME.success]: SETTLE.consume, [OUTCOME.failure]: SETTLE.consume, [OUTCOME.botch]: SETTLE.consume });

/** The key of the researcher's flag that records the formulas they have researched (`flags["acks-extras"].magic`). */
export const FORMULAS_KEY = "formulas";

/** Why a Finish is refused, by the reason the state names; `announce` reads `refused.<reason>`. */
const FINISH_REFUSAL = Object.freeze({ credited: "notComplete", components: "componentsShort", throw: "throwUnread", int: "intUnread", bonus: "bonusUnread", penalty: "penaltyUnread", sample: "sampleUnread", subject: "subject" });

/** The kinds whose ladder target is raised by the project's level of effect; a creature's is raised by its cost (`costRaise`). */
export const LEVEL_RAISED_KINDS = Object.freeze([PROJECT_KIND.spell, PROJECT_KIND.item, PROJECT_KIND.identify, PROJECT_KIND.ritual, PROJECT_KIND.learn]);

/**
 * Whether a kind may be worked from a sample: an item is copied from one, and a construct's design worked back from one.
 * @param {unknown} kind
 */
const takesSample = (kind) => kind === PROJECT_KIND.item || kind === PROJECT_KIND.design;

/** Why a Finish needs no throw: the researcher's formula completes an item or teaches a ritual, the project's spell is marked common, or the project is a study. */
export const NO_THROW = Object.freeze({ formula: "formula", common: "common", study: "study" });

/** What a closed project still waits on: a cast ritual waits for the caster to say where its effect goes. */
export const PENDING = Object.freeze({ placement: "placement" });

/** Where a cast ritual's effect goes: taken at once, stored on a new scroll, or stored as one charge in an item. */
export const PLACEMENT = Object.freeze({ now: "now", scroll: "scroll", charge: "charge" });

/**
 * The key, under `flags["acks-extras"].magic` on a scroll or a charged item, of the effects stored in it: a list of
 * `{uuid, name, project, day}`, one row per stored effect (`uuid` and `name` are the researcher's ritual spell, `project`
 * the project that stored it). The item's `system.charges` counts the charges; this list says whose they are.
 */
export const STORED_KEY = "stored";

/** The stored effects as `[{uuid, name, project, day}]`: a row naming no spell is dropped, and a project stores one effect once. */
export function cleanStored(raw) {
  const out = [];
  for (const row of Array.isArray(raw) ? raw : []) {
    const entry = { uuid: str(row?.uuid), name: str(row?.name), project: str(row?.project), day: dayOf(row?.day) };
    if (!entry.uuid && !entry.name) continue;
    if (entry.project && out.some((e) => e.project === entry.project)) continue;
    out.push(entry);
  }
  return out;
}

/** The stored effects with this one added; the list as it was where the project already stored its effect. */
export function withStored(stored, entry) {
  const held = cleanStored(stored);
  const next = cleanStored([...held, entry]);
  return next.length === held.length ? held : next;
}

/** The markets magic kinds a charge cannot be stored in: a consumable is used up whole. */
const CONSUMABLE_KINDS = Object.freeze(["potion", "scroll"]);

/**
 * Why an item cannot take a stored charge, or "" where it can. `item` is what the world says of it,
 * `{documentName, hasCharges, kind, currency, parentUuid}`: `hasCharges` is whether its type carries `system.charges`,
 * `kind` its markets magic kind. The item must be held by an actor, and `ownsItem` is whether the requester owns it (the item
 * follows its holder's ownership); the researcher need not hold it.
 * Reasons are `refused.<reason>` strings: `chargeItem` (not an item), `chargeKind` (no charges, or a consumable), `chargeHeld`
 * (nobody holds it), `itemOwner` (the requester does not own it).
 */
export function chargeRefusal(item, { ownsItem = false } = {}) {
  if (!item || item.documentName !== "Item") return "chargeItem";
  if (item.hasCharges !== true || item.currency === true || CONSUMABLE_KINDS.includes(item.kind)) return "chargeKind";
  if (!item.parentUuid) return "chargeHeld";
  if (ownsItem !== true) return "itemOwner";
  return "";
}

/**
 * What the placement prompt shows for a choice: `{ok, why, dropActive}`. The drop zone is live for a charge alone, and Confirm
 * is held for a charge until the dropped item (`item`, null before one is dropped) is one a charge can go in.
 */
export function placementState(mode, item, { ownsItem = false } = {}) {
  if (!Object.values(PLACEMENT).includes(mode)) return { ok: false, why: "placement", dropActive: false };
  if (mode !== PLACEMENT.charge) return { ok: true, why: "", dropActive: false };
  if (!item) return { ok: false, why: "needItem", dropActive: true };
  const why = chargeRefusal(item, { ownsItem });
  return { ok: why === "", why, dropActive: true };
}

/** Is this a closed ritual project still waiting on where its effect goes? Only a ritual that was cast ever is. */
const awaitsPlacement = (p) => p.status === "closed" && p.kind === PROJECT_KIND.ritual && p.outcome?.pending === PENDING.placement;

/** The most days one range post takes: a bound on one write, not a rule of the book. */
export const RANGE_MAX = 366;

/** The fields an update may change. */
export const UPDATE_FIELDS = Object.freeze(["subject", "level", "costs", "paid", "throw", "dueDays", "assistants", "bucket", "common", "sample", "creature", "experiment", "itemDesign", "casterLevel", "replaces", "room"]);

/** A finite number of at least zero, else null. */
const gold = (raw) => {
  if (raw === null || raw === undefined || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

/** A whole number of at least one, else null. */
const level = (raw) => {
  if (raw === null || raw === undefined || raw === "") return null;
  const n = Math.trunc(Number(raw));
  return Number.isFinite(n) && n >= 1 ? n : null;
};

/** A day stamp: a finite whole number, else null. */
const dayOf = (raw) => (raw === null || raw === undefined || raw === "" || !Number.isFinite(Number(raw)) ? null : Math.trunc(Number(raw)));

/** A string, trimmed; "" for anything that is not text. */
const str = (raw) => (typeof raw === "string" ? raw.trim() : "");

/** A subject as `{uuid, name, img}`; every key blank for none. */
export function cleanSubject(raw) {
  return { uuid: str(raw?.uuid), name: str(raw?.name), img: str(raw?.img) };
}

/** The costs as `{material, component, research}`, each gold or null. */
export function cleanCosts(raw) {
  return Object.fromEntries(COST_KEYS.map((key) => [key, gold(raw?.[key])]));
}

/** A stored bucket answer cleaned to `[{uuid, qty, fit}]`; a row with no uuid is dropped. */
export function cleanBucket(raw) {
  const seen = new Set();
  const out = [];
  for (const row of Array.isArray(raw) ? raw : []) {
    const uuid = str(row?.uuid);
    if (!uuid || seen.has(uuid)) continue;
    seen.add(uuid);
    out.push({ uuid, qty: Math.max(1, Math.trunc(Number(row?.qty)) || 1), fit: str(row?.fit) });
  }
  return out;
}

/** The posted days as `[{day, pace}]`: a day stands once, a row with no day or an unknown pace is dropped, and the days run in order. */
export function cleanPosted(raw) {
  const seen = new Set();
  const out = [];
  for (const row of Array.isArray(raw) ? raw : []) {
    const day = dayOf(row?.day);
    if (day === null || seen.has(day) || !PACES.includes(row?.pace)) continue;
    seen.add(day);
    out.push({ day, pace: row.pace });
  }
  return out.sort((a, b) => a.day - b.day);
}

/**
 * The credited rows as `[{day, amount, by}]`. A row stands once for its day and
 * participant, which is what keeps crediting idempotent whatever writes the record
 * twice. A row with no day or with no amount above zero is dropped: a figure that
 * was not read is never written as a credit.
 */
export function cleanCredited(raw) {
  const seen = new Set();
  const out = [];
  for (const row of Array.isArray(raw) ? raw : []) {
    const entry = { day: dayOf(row?.day), amount: gold(row?.amount), by: str(row?.by) };
    if (entry.day === null || entry.amount === null || entry.amount <= 0) continue;
    const key = `${entry.day}|${entry.by}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(entry);
  }
  return out;
}

/** A list of uuids, each once and none blank. */
const uuids = (raw) => [...new Set((Array.isArray(raw) ? raw : []).map(str).filter(Boolean))];

/**
 * What Finish came to as stored: `{result, die, total, target, day}`, or null where there is none to read. A Finish
 * that made no throw has no die, total or target and names why in `noThrow` (`NO_THROW`); a cast ritual names what it
 * waits on in `pending` (`PENDING`) until the caster answers, and then names the answer in `placed` (`PLACEMENT`). An experiment's `breakthrough` is its degree.
 * @param {unknown} stored
 */
export function cleanOutcome(stored) {
  const raw = /** @type {Record<string, unknown> | null | undefined} */ (stored);
  if (!raw || typeof raw !== "object" || !["success", "failure"].includes(raw.result)) return null;
  const noThrow = Object.values(NO_THROW).includes(raw.noThrow) ? raw.noThrow : null;
  const pending = Object.values(PENDING).includes(raw.pending) ? raw.pending : null;
  const placed = Object.values(PLACEMENT).includes(raw.placed) ? raw.placed : null;
  const breakthrough = level(raw.breakthrough);
  return { result: raw.result, die: num(raw.die), total: num(raw.total), target: num(raw.target), day: dayOf(raw.day), ...(noThrow ? { noThrow } : {}), ...(pending ? { pending } : {}), ...(placed ? { placed } : {}), ...(breakthrough ? { breakthrough } : {}) };
}

/**
 * One stored project cleaned to its shape, or null for one with no id or a kind
 * this module does not know. The researcher is never one of the assistants. `common`
 * is the mark that a spell is common (no research throw), set by an owner of the researcher; it is false for any other kind.
 * `sample` is the mark that an item project is worked from a sample of the item (RR ch. 8), set the same way.
 * @param {unknown} stored
 */
export function cleanProject(stored) {
  const raw = /** @type {Record<string, unknown> | null | undefined} */ (stored);
  if (!raw || typeof raw !== "object" || typeof raw.id !== "string" || !raw.id || !PROJECT_KINDS.includes(raw.kind)) return null;
  const researcher = str(raw.researcher);
  const target = level(raw.throw?.target);
  const study = studies(raw);
  return {
    id: raw.id,
    kind: raw.kind,
    subject: cleanSubject(raw.subject),
    level: level(raw.level),
    casterLevel: level(raw.casterLevel),
    costs: cleanCosts(raw.costs),
    researcher,
    assistants: study ? [] : uuids(raw.assistants).filter((u) => u !== researcher),
    replaces: fillsRepertoire(raw.kind) ? str(raw.replaces) : "",
    room: str(raw.room),
    paid: { material: gold(raw.paid?.material), day: dayOf(raw.paid?.day) },
    posted: cleanPosted(raw.posted),
    credited: cleanCredited(raw.credited),
    dueDays: level(raw.dueDays),
    bucket: cleanBucket(raw.bucket),
    throw: target === null ? null : { target },
    common: raw.kind === PROJECT_KIND.spell && raw.common === true,
    sample: takesSample(raw.kind) && raw.sample === true,
    ...cleanMaking(raw),
    experiment: cleanExperiment(study ? null : raw.experiment),
    outcome: raw.status === "closed" ? cleanOutcome(raw.outcome) : null,
    status: raw.status === "closed" ? "closed" : "open",
    opened: dayOf(raw.opened),
    closed: dayOf(raw.closed),
  };
}

/** The stored flag cleaned: `{facilities: {<FACILITY_KEYS>}, rooms: [...], projects: [...]}`. An unknown shape reads as empty. */
export function readRecord(raw) {
  return {
    facilities: Object.fromEntries(FACILITY_KEYS.map((key) => [key, gold(raw?.facilities?.[key])])),
    rooms: cleanRooms(raw?.rooms, FACILITY_KEYS),
    projects: (Array.isArray(raw?.projects) ? raw.projects : []).map(cleanProject).filter(Boolean),
  };
}

/** The projects not yet closed. */
export const openProjects = (projects) => (projects ?? []).filter((p) => p.status === "open");

/**
 * The research a project has had credited, in gold.
 * @param {unknown} project
 */
export const creditedTotal = (project) => (/** @type {{credited?: {amount: number}[]} | null} */ (project)?.credited ?? []).reduce((n, c) => n + c.amount, 0);

/** Whether a project, or a kind of one, reads a facility value. */
export const usesFacility = (project, value) => facilitiesOf(project).some((f) => f.value === value);

/**
 * How many researchers share one facility value (RR 391, 393): each with an open project whose kind
 * reads it counts once, and so does the one of a project being created (`adding`). `inRoom` keeps those who read the same room.
 */
export function sharersOf(projects, value, { adding = null, inRoom = () => true } = {}) {
  const using = [...openProjects(projects), ...(adding ? [adding] : [])].filter((p) => usesFacility(p, value) && inRoom(p));
  return new Set(using.map((p) => p.researcher)).size;
}

/** The value a page asks of a facility for a level of effect; an identification's is its own figure. */
const printedMinimum = (table, { facility, tables, level: effect }) => (table === "identify" ? (tables?.identification?.research ?? null) : facilityMinimum(facility, effect));

/**
 * What one facility says about a project: the value the location holds, how many
 * researchers share it, each one's share, the minimum the project's level needs,
 * whether the whole value meets it (`ok`, `below` or `unknown` where a figure is
 * not read) and the throw bonus the share's surplus buys (RR pp. 391, 393: sharing
 * divides the value for the bonus alone). `tables` is `readResearchTables()`. With rooms the value is the one the project
 * reads (`pickRoom`): `room` is its id and `barred` why its researcher may not use it.
 * @returns {{value: string, table: string, room: string, barred: string, gp: number, sharers: number, share: number, minimum: number|null, verdict: string, bonus: number|null, cite: string|null, byHand: boolean, present: boolean}[]}
 */
export function facilityVerdicts(project, { facilities, rooms = [], readerOf = () => null, projects, tables, adding = false }) {
  const made = isCreatureKind(project.kind);
  return facilitiesOf(project).map(({ value, table }) => {
    const facility = made ? creationFacility(creationRow(tables, table)) : (tables?.facilities?.[table] ?? null);
    const place = { facilities: facilities ?? {}, rooms, readerOf };
    const { id: room, gp, barred } = pickRoom(project, value, place);
    const sharers = Math.max(1, sharersOf(projects, value, { adding: adding ? project : null, inRoom: (p) => pickRoom(p, value, place).id === room }));
    const share = gp / sharers;
    // A creature's place must be worth what the creature costs.
    const minimum = made ? project.costs.research : printedMinimum(table, { facility, tables, level: project.level });
    const verdict = minimum === null ? "unknown" : gp >= minimum ? "ok" : "below";
    const bonus = minimum === null ? null : facilityBonus(facility, { value: gp, required: minimum, sharers });
    return { value, table, room, barred, gp, sharers, share, minimum, verdict, bonus, cite: facility?.cite ?? null, byHand: facility?.byHand === true, present: facility?.present === true };
  });
}

/**
 * Whether a project may stand at the facilities it reads: a value below the
 * imported minimum blocks a Player and warns a Judge, and a figure that is not
 * read does neither.
 * @returns {{ok: true, warn?: string}|{ok: false, reason: string}}
 */
export function facilityGate(verdicts, { judge }) {
  if (verdicts.every((v) => !(v.verdict === "below"))) return { ok: true };
  return judge ? { ok: true, warn: "facility" } : { ok: false, reason: "facility" };
}

/** The throw the researcher's level reads on the ladder, or null where the ladder or the level is unread. */
export function ladderThrow(ladder, researcherLevel) {
  return Number.isFinite(researcherLevel) ? (researchRateAt(ladder, researcherLevel, { full: true })?.throw ?? null) : null;
}

/** The researchers' uuids a project names, the researcher first. */
export const participantsOf = (project) => [project.researcher, ...project.assistants].filter(Boolean);

/* ------------------------------ days and their credit ----------------------------- */

/** Round a gold sum off the float's tail. Never tidy a share or a rate that is then rounded up: `DUST` is what such a sum may be off by. */
const [tidy, DUST] = [(/** @type {number} */ n) => Math.round(n * 1e9) / 1e9, 1e-6];

/**
 * The share of a day's rate a pace applies: the whole rate when dedicated, the
 * imported ancillary share when ancillary, and both together for overtime. Null
 * where the share is not read.
 */
export function paceFactor(prose, pace) {
  if (pace === PACE.dedicated) return 1;
  const share = prose?.ancillary?.share ?? null;
  if (share === null) return null;
  if (pace === PACE.ancillary) return share;
  return pace === PACE.both ? 1 + share : null;
}

/**
 * Who works a project and what each one's day is worth: the researcher first, then
 * the assistants in their listed order. A person is `{uuid, role, level, rate, counts,
 * why}`; `rate` is the ladder's rate for the level (null where it is not read), and
 * `counts` says whether the person adds it to the project. The rate is the imported
 * ladder's, read for the project's kind: a rung the footnote marks reads the printed
 * rate where the footnote names the kind (`footnoteNames`) and the footnote's rate
 * otherwise, and null where what decides it is not read. An assistant counts only
 * where the imported assistant levels say so: at or above the level that aids a
 * researcher, and within the number the researcher manages (`assistantCapacity`). `why`
 * is "" for a person who counts, else "below" (under the level), "over" (past the number
 * managed) or "unread" (a figure that decides it is not read). `ctx` is `{tables,
 * levelOf(uuid, project), intBonusOf(uuid), aidsOf(project, uuid), scribeRanksOf(uuid)}`: what a person's own abilities add (`researchAids`) and
 * a copyist's ranks, which a study's one worker is weighed by (`studyRate`); an Intellect bonus that is not read (null) counts as zero here.
 * @returns {{uuid: string, role: "researcher"|"assistant", level: number|null, rate: number|null, counts: boolean, why: string}[]}
 */
export function weighParticipants(project, { tables, levelOf = () => null, intBonusOf = () => 0, aidsOf = () => [], scribeRanksOf } = {}) {
  const student = studentOf(project, scribeRanksOf, tables);
  if (student) return [student];
  const named = footnoteNames(tables?.ladder, project.kind === PROJECT_KIND.design ? PROJECT_KIND.construct : formulaKind(project.kind));
  const rateOf = (at, uuid) => aidedRate(printedRate(tables, at, named), aidsOf(project, uuid));
  const researcherLevel = workingLevel(project, levelOf);
  const minimum = assistantMinimum(tables?.assistants, "aid");
  const capacity = assistantCapacity(tables?.assistants, { level: researcherLevel, intBonus: intBonusOf(project.researcher) ?? 0 });
  const own = rateOf(researcherLevel, project.researcher);
  // Haste is the experimenter's alone: an assistant works at their own rate.
  const people = [{ uuid: project.researcher, role: "researcher", level: researcherLevel, rate: own === null ? null : own * timesOf(project, tables, "haste"), counts: true, why: "" }];
  let taken = 0;
  for (const uuid of project.assistants) {
    const level = levelOf(uuid, project) ?? null;
    let why = "";
    if (minimum === null || capacity === null) why = "unread";
    else if (level === null || level < minimum) why = "below";
    else if (taken >= capacity) why = "over";
    if (!why) taken++;
    people.push({ uuid, role: "assistant", level, rate: rateOf(level, uuid), counts: !why, why });
  }
  return people;
}

/**
 * @typedef {{uuid: string, counts: boolean, rate: number | null, why?: string | null}} Worker A participant as `weighParticipants` reads it.
 */

/** The ladder's rate at a level, null where either is not read. */
const printedRate = (tables, at, named) => (at === null || at === undefined ? null : (researchRateAt(tables?.ladder, at, { named })?.rate ?? null));

/** A printed rate with what the worker's own abilities add. */
const aidedRate = (rate, aids) => (rate === null ? null : tidy(rate * aidRate(aids)));

/**
 * What one day at a pace credits: each counted person's rate times the pace's share,
 * and their sum. A figure not read leaves that person's amount null and the sum null.
 * @param {Worker[]} people
 * @returns {{entries: {by: string, amount: number|null}[], total: number|null}}
 */
export function dayAmounts(people, prose, pace) {
  const factor = paceFactor(prose, pace);
  const entries = people.filter((p) => p.counts).map((p) => ({ by: p.uuid, amount: p.rate !== null && factor !== null ? tidy(p.rate * factor) : null }));
  const known = entries.length > 0 && entries.every((e) => e.amount !== null);
  return { entries, total: known ? tidy(entries.reduce((n, e) => n + e.amount, 0)) : null };
}

/**
 * What a posted day credits now: one entry per counted participant, `{by, amount}`, or
 * null while a figure that decides it is unread. The day waits as a whole: an assistant
 * whose counting is unread leaves it undecided, and so does any counted participant whose
 * rate is not read at the pace, because a credit written without them could never be
 * corrected.
 * @returns {{by: string, amount: number}[]|null}
 */
export function creditableDay(people, prose, pace) {
  if (people.some((p) => p.why === "unread")) return null;
  const { entries } = dayAmounts(people, prose, pace);
  return entries.length && entries.every((e) => e.amount !== null && e.amount > 0) ? entries : null;
}

/**
 * Credit a project's posted days that world time has passed: each such day leaves
 * `posted` and adds one `credited` row per counted participant, valued by the rates read
 * now. A passed day whose rates are not all read (`creditableDay`) is left posted and
 * credits nothing, so a later call with the rates read credits it. A (day, participant)
 * already credited adds nothing, so the same call twice, or from two clients, changes
 * nothing the second time. `ctx` is `{today, tables, levelOf, intBonusOf}`.
 * @returns {{project: object, credited: number}} the project and how many days it credited
 */
export function creditDue(project, ctx) {
  const passed = project.posted.filter((row) => row.day < ctx.today);
  if (!passed.length) return { project, credited: 0 };
  const people = weighParticipants(project, ctx);
  const have = new Set(project.credited.map((c) => `${c.day}|${c.by}`));
  const standing = new Set(project.credited.map((c) => c.day));
  const added = [];
  const done = new Set();
  for (const row of passed) {
    // A day already credited that a write left posted too leaves `posted` with no row added.
    const entries = standing.has(row.day) ? [] : creditableDay(people, ctx.tables?.prose, row.pace);
    if (entries === null) continue;
    done.add(row.day);
    for (const e of entries) {
      const key = `${row.day}|${e.by}`;
      if (have.has(key)) continue;
      have.add(key);
      added.push({ day: row.day, amount: e.amount, by: e.by });
    }
  }
  if (!done.size) return { project, credited: 0 };
  return { project: { ...project, posted: project.posted.filter((row) => !done.has(row.day)), credited: [...project.credited, ...added] }, credited: done.size };
}

/**
 * Where a project stands: the gold and the days credited, the days posted (`posted` those
 * not yet passed, `waiting` those passed and not yet credited, `unread` those of the waiting
 * that a rate not read holds back), what each participant does, and the due. The due is
 * computed while the rates and the research cost are read: the days already credited and
 * those of the posted that the cost needs, plus the days the rest takes at a dedicated day's rate (`dueBy`
 * "ladder"). Otherwise it is the entered `dueDays` (`dueBy` "judge", the value's name) or unknown; a day held
 * back for a rate not read is posted and not credited, so it counts toward neither. `complete`
 * is whether the research cost is credited: by the gold once it reaches the cost, not before
 * while the rates are read, and by the entered days where they are not; null where no cost
 * and no days are known. `dueDay` is the calendar day the last needed day falls on, were each
 * remaining day worked in turn from today. `heldDays` are the calendar days of the held ones.
 */
export function progressOf(project, ctx) {
  const prose = ctx.tables?.prose;
  const people = weighParticipants(project, ctx);
  const undecided = people.some((p) => p.why === "unread");
  const creditedDays = new Set(project.credited.map((c) => c.day)).size;
  const creditedGp = tidy(creditedTotal(project));
  const postedAll = project.posted.length;
  const waiting = project.posted.filter((row) => row.day < ctx.today).length;
  const standing = new Set(project.credited.map((c) => c.day));
  const held = project.posted.filter((row) => row.day < ctx.today && !standing.has(row.day) && creditableDay(people, prose, row.pace) === null);
  const pending = project.posted.filter((row) => !held.includes(row));
  const daily = dayAmounts(people, prose, PACE.dedicated).total;
  const expected = pending.map((row) => dayAmounts(people, prose, row.pace).total);
  const dueGp = project.costs.research;
  const rateRead = daily !== null && daily > 0;
  const computable = dueGp !== null && rateRead && !undecided && !held.length && expected.every((n) => n !== null);
  let dueDays = null;
  let dueBy = null;
  let needed = pending.length;
  if (computable) {
    let left = dueGp - creditedGp;
    needed = 0;
    while (needed < expected.length && left > DUST) left -= expected[needed++];
    dueDays = creditedDays + needed + Math.ceil(Math.max(0, left) / daily - DUST);
    dueBy = "ladder";
  } else if (project.dueDays !== null) {
    dueDays = project.dueDays;
    dueBy = "judge";
  }
  let complete = null;
  if (dueGp !== null && creditedGp >= dueGp - DUST) complete = true;
  else if (dueGp !== null && rateRead) complete = false;
  else if (project.dueDays !== null) complete = creditedDays >= project.dueDays;
  else if (dueGp !== null) complete = false;
  const lastPosted = needed > 0 ? pending[needed - 1].day : null;
  const remainingDays = dueDays === null ? null : Math.max(0, dueDays - creditedDays - pending.length);
  const lastCredited = project.credited.reduce((n, c) => Math.max(n, c.day), -Infinity);
  const dueDay = remainingDays === null ? null : remainingDays > 0 ? Math.max(ctx.today, (lastPosted ?? ctx.today - 1) + 1) + remainingDays - 1 : (lastPosted ?? (Number.isFinite(lastCredited) ? lastCredited : null));
  return { people, creditedGp, creditedDays, posted: postedAll - waiting, waiting, unread: held.length, heldDays: held.map((row) => row.day), daily, dueGp, dueDays, dueBy, dueDay, complete };
}

/**
 * Whether the assistants a project names may stand: one that does not count for being
 * under the level, or past the number the researcher manages, blocks a Player and warns a
 * Judge; one whose figure is not read does neither. `names` limits the check to the
 * assistants just added (a removal never trips it); omit it to check them all.
 * @returns {{ok: true, warn?: string}|{ok: false, reason: string}}
 */
export function assistantGate(people, { judge, names = null }) {
  const asked = people.filter((p) => p.role === "assistant" && (names === null || names.includes(p.uuid)));
  const reason = asked.some((p) => p.why === "below") ? "assistantLevel" : asked.some((p) => p.why === "over") ? "assistantCount" : null;
  if (!reason) return { ok: true };
  return judge ? { ok: true, warn: reason } : { ok: false, reason };
}

/** Join two gate answers: a refusal wins, and every warning is kept in `warns`. */
function joinGates(...gates) {
  const refused = gates.find((g) => g.ok === false);
  if (refused) return refused;
  const warns = gates.map((g) => g.warn).filter(Boolean);
  return warns.length ? { ok: true, warn: warns[0], warns } : { ok: true };
}

/* ------------------------- the components, the throw, the formula ------------------------- */

/**
 * The policy of a project's components bucket (lib's bucket policy): the kinds a drop may be, the fit a
 * row opens on (a row whose own names, or the names its effects answer to, match the subject's name is
 * matched; any other document is a substitute until the seat changes it, and a power row is matched, `powerRowFit`), the amount due and what an outcome does
 * to the rows. `loc` words the fit labels; `cite` is the page of the amount due; `partXp(doc)` answers null for a document that
 * is no monster part and `{xp, effects}` for one (`xp` null where the monster's award is not read), which a ritual values by.
 */
export function componentPolicy(project, { loc = (key) => key, cite = "", partXp = null } = {}) {
  const names = project.subject.name ? [project.subject.name] : [];
  const ritual = project.kind === PROJECT_KIND.ritual;
  return {
    accepts: { kinds: COMPONENT_KINDS },
    fit: {
      options: [
        { key: COMPONENT_FIT.matched, label: loc("fit.matched"), names, tone: "ok" },
        { key: COMPONENT_FIT.substitute, label: loc("fit.substitute"), tone: "warn" },
        { key: COMPONENT_FIT.miscellaneous, label: loc("fit.miscellaneous"), tone: "warn" },
      ],
      fallback: COMPONENT_FIT.substitute,
    },
    due: { gp: project.costs.component, cite },
    settle: COMPONENT_SETTLE,
    // A ritual, and a necromancy, value a monster part by the XP of the monster it came from (a part of another document stays at its own cost).
    ...((ritual || project.kind === PROJECT_KIND.necromancy) && partXp ? { value: (doc) => { const part = partXp(doc); return part ? xpPartValue({ xp: part.xp, effects: part.effects, cite }) : null; } } : {}),
  };
}

/**
 * The share of the component cost the rows that are substitutes (or miscellaneous, which stands as one) make up, and how many such rows
 * there are. `share` is 0 with none, and null where a substitute's value or the cost is not read
 * (a share that cannot be told is never taken for none). A share above the whole is held to one.
 * @returns {{share: number|null, substituted: number}}
 */
export function substitutedShare(entries, dueGp) {
  const rows = (entries ?? []).filter((e) => counts(e) && (e.fit === COMPONENT_FIT.substitute || e.fit === COMPONENT_FIT.miscellaneous));
  if (!rows.length) return { share: 0, substituted: 0 };
  const values = rows.map((e) => num(e.value?.gp));
  const due = num(dueGp);
  if (due === null || due <= 0 || values.some((v) => v === null)) return { share: null, substituted: rows.length };
  return { share: Math.min(1, values.reduce((n, v) => n + v, 0) / due), substituted: rows.length };
}

/** A subject as the formula record matches it: its cookbook id, its uuid and its name folded. */
export const subjectRef = (subject, cookbookId = "") => ({ cookbookId: str(cookbookId), uuid: str(subject?.uuid), key: foldName(subject?.name) });

/** Whether two subject refs are one: by the cookbook id, else by uuid, else by the folded name. */
export function sameSubject(a, b) {
  if (a.cookbookId && b.cookbookId) return a.cookbookId === b.cookbookId;
  if (a.uuid && b.uuid) return a.uuid === b.uuid;
  return Boolean(a.key) && a.key === b.key;
}

/** The stored formulas as `[{kind, key, name, uuid, cookbookId, day, project}]`: a kind this module does not record and a repeat of one are dropped. */
export function cleanFormulas(raw) {
  const out = [];
  for (const row of Array.isArray(raw) ? raw : []) {
    if (!isFormulaKind(row?.kind)) continue;
    const entry = { kind: row.kind, key: str(row.key), name: str(row.name), uuid: str(row.uuid), cookbookId: str(row.cookbookId), day: dayOf(row.day), project: str(row.project), ...(row.kind === PROJECT_KIND.design ? { creature: cleanCreature(row.creature) } : {}) };
    if (!entry.key && !entry.uuid && !entry.cookbookId) continue;
    if (out.some((e) => e.kind === entry.kind && sameSubject(e, entry))) continue;
    out.push(entry);
  }
  return out;
}

/** The researcher's formula a project of this kind works from for a subject, null for none. */
export const formulaFor = (formulas, kind, ref) => cleanFormulas(formulas).find((e) => e.kind === formulaRead(kind) && sameSubject(e, ref)) ?? null;

/** Whether the researcher's formulas hold what a project of this kind works from. */
export const knowsFormula = (formulas, kind, ref) => formulaFor(formulas, kind, ref) !== null;

/** The formulas with this one added; the list as it was where the subject is already held. */
export function withFormula(formulas, entry) {
  const held = cleanFormulas(formulas);
  return cleanFormulas([...held, entry]).length === held.length ? held : cleanFormulas([...held, entry]);
}

/** Why a project worked the ordinary way makes no throw, null where it makes one. */
function noThrowOf(project, formula) {
  if (studies(project)) return NO_THROW.study;
  if ((project.kind === PROJECT_KIND.item || project.kind === PROJECT_KIND.learn) && formula.used) return NO_THROW.formula;
  return project.kind === PROJECT_KIND.spell && project.common === true ? NO_THROW.common : null;
}

/**
 * The research throw as the project stands: the target (a stored one taken whole, else the ladder's rung for
 * the researcher's level raised by the project's level of effect, `levelRaise`), the researcher's Intellect bonus
 * (`intBonusOf(uuid)`, null where it is not read), the facility bonus (the sum of what each facility's verdict reads),
 * the penalty a substituted share takes (`substitutionPenalty`; null while its figures are not read) and whether the
 * researcher's formula is applied: it is known and no substitute is held. `modifier` is what the die is changed by.
 * A throw is never made with a figure missing (`finishState`): a target not read is null (the ladder's rung without
 * the project's level included), `intUnread` is true while the Intellect bonus is not read, `bonusUnread` while any
 * facility's bonus is not read (its table, its figures or the project's level) and `penaltyUnread` while a substitute
 * is held and the penalty's size is not read. `modifier` counts an unread part as nothing, for display only.
 * `ground` is what `groundOf(project)` gives (`research-ground.mjs`), `sample` what working from a sample adds, 0 where the project has none and null while its size is not read.
 * `noThrow` names why no throw is made (`NO_THROW`: an item whose formula is applied, or a spell marked
 * common) and is null where one is; the throw's parts are not held then. `components` is the bucket against the
 * component cost: `hold` is true while the cost is owed and the counted rows do not meet it or a counted row's value
 * is not read (a kind with no component cost is never held).
 * @returns {{target: number|null, by: "hand"|"ladder"|null, levelRaise: number, costRaise: number, insight: number, method: string, int: number|null, intUnread: boolean, bonus: number, bonusRead: boolean, bonusUnread: boolean, share: number|null, substituted: number, penalty: number|null, penaltyUnread: boolean, sample: number|null, ground: number, modifier: number, formula: {known: boolean, used: boolean}, noThrow: string|null, components: {due: number|null, total: number, short: boolean, unread: boolean, hold: boolean}}}
 */
export function throwPlan(project, { tables, levelOf = () => null, intBonusOf = () => null, aidsOf = () => [], verdicts = [], entries: held = [], known = false, groundOf = () => 0 }) {
  const aids = aidsOf(project, project.researcher);
  const entries = barredEntries(project, held);
  const base = ladderThrow(tables?.ladder, workingLevel(project, levelOf));
  const hand = project.throw?.target ?? null;
  const raise = LEVEL_RAISED_KINDS.includes(project.kind) ? project.level : costRaise(project, tables);
  const ladder = base !== null && raise !== null ? base + raise : null;
  const method = methodOf(project, tables);
  const insight = insightOf(project, tables);
  const raisedBy = hand === null && ladder !== null ? raise : 0;
  const bonuses = verdicts.map((v) => v.bonus);
  const bonus = bonuses.reduce((n, b) => n + (b ?? 0), 0);
  const int = num(intBonusOf(project.researcher));
  const { share, substituted } = substitutedShare(entries, project.costs.component);
  const raw = substituted === 0 ? 0 : share === null || project.level === null ? null : substitutionPenalty(tables?.prose, { level: project.level, share });
  const penalty = Number.isFinite(raw) ? raw : null;
  const sample = sampleBonus(project, tables);
  const ground = groundOf(project);
  const formula = { known, used: known && substituted === 0 };
  const due = num(project.costs.component);
  const cover = due !== null && due > 0 ? coverage(entries, due) : null;
  return {
    target: hand ?? ladder,
    by: hand !== null ? "hand" : ladder !== null ? "ladder" : null,
    levelRaise: isCreatureKind(project.kind) ? 0 : raisedBy,
    costRaise: isCreatureKind(project.kind) ? raisedBy : 0,
    insight,
    method: method?.name ?? "",
    int,
    intUnread: int === null,
    bonus,
    bonusRead: bonuses.length > 0 && bonuses.every((b) => b !== null),
    bonusUnread: bonuses.some((b) => b === null),
    share,
    substituted,
    penalty,
    penaltyUnread: substituted > 0 && penalty === null,
    sample,
    ground,
    aids,
    modifier: bonus + (penalty ?? 0) + (int ?? 0) + (sample ?? 0) + insight + ground + aidThrow(aids),
    formula,
    // An experiment always throws: it is the throw that is experimented with.
    noThrow: method ? null : noThrowOf(project, formula),
    components: cover
      ? { due, total: cover.total, short: cover.status === COVERAGE.short, unread: cover.status === COVERAGE.unknown, hold: cover.status !== COVERAGE.covered }
      : { due, total: 0, short: false, unread: false, hold: false },
  };
}

/**
 * The throw's result for a natural die: the total, whether the die is in the research's own imported automatic-failure band
 * (`auto`), and the outcome. Either that band or the general rule's failing edge fails the throw; the general rule's
 * succeeding edge passes it (the researcher is qualified by reaching the throw), and the total decides otherwise.
 * `die` is the first face; `rolled` is the whole die's total, which differs from it only where the die explodes
 * (the system's Exploding 20s), and is what the modifier adds to. `band` is the failing band the holder's own ability
 * narrows it to, `{naturalMax}` (`failBandOf`), or null where none is held or read; it only ever narrows the imported band.
 */
export function throwResult(plan, prose, die, rolled = die, band = null) {
  const auto = isAutoFail(prose, die, band?.naturalMax) === true;
  const total = rolled + plan.modifier;
  const edge = autoVerdict(die, { proficient: true });
  const success = !auto && (edge ?? total >= plan.target);
  return { die, total, target: plan.target, auto, success, outcome: success ? OUTCOME.success : OUTCOME.failure };
}

/**
 * Whether Finish may be pressed and, where it may not, why: `credited` (the research cost is not credited), `components` (the component cost is not met by the bucket, or a
 * row's value is not read), then, unless the plan makes no throw (`noThrow`): `throw` (no target is read), `int` (the
 * Intellect bonus is not read), `bonus` (a facility's bonus is not read) `penalty` (a substitute is held and its
 * penalty's size is not read) or `sample` (the size of a sample's bonus is not read); and last `subject` (an identification with no item to identify, a ritual with no spell, or a subject whose
 * document does not suit the kind). A throw is never rolled with a figure missing, and the throw is made after the
 * component cost is paid. `subjectType` is the resolved subject document's type, or null where it names none.
 * @returns {{ok: boolean, why: string}}
 */
export function finishState(project, prog, plan, { subjectType = null } = {}) {
  if (prog.complete !== true) return { ok: false, why: "credited" };
  if (plan.components?.hold) return { ok: false, why: "components" };
  if (!plan.noThrow) {
    if (plan.target === null) return { ok: false, why: "throw" };
    if (plan.intUnread) return { ok: false, why: "int" };
    if (plan.bonusUnread) return { ok: false, why: "bonus" };
    if (plan.penaltyUnread) return { ok: false, why: "penalty" };
    if (plan.sample === null) return { ok: false, why: "sample" };
  }
  const named = subjectType !== null;
  if ((needsSubject(project.kind) && !named) || (named && !subjectFits(project.kind, subjectType))) return { ok: false, why: "subject" };
  return { ok: true, why: "" };
}

/* --------------------------------- the operations -------------------------------- */

/**
 * The operations on a location's record, over the dependencies of the place they run.
 * `deps`: `read(location)` the stored flag, `write(location, patch)` a direct update
 * of `{facilities}` and/or `{projects}`, `canWrite(location)`, `relay(request)` the
 * GM's answer or undefined, `today()`, `isJudge()`, `owns(uuid)` whether this user
 * owns the actor, `linked(location)` the uuids of the characters linked to it,
 * `turn(location, task, ...args)` the queue its ops wait in (none where they cannot overlap), `tables()` the imported research tables, `newId()`, and, for the rates a day is
 * worth, `levelOf(uuid)` a participant's class level (null where there is none) and
 * `intBonusOf(uuid)` an Intellect bonus. A Finish adds `outcome` (the world's half, `finish` lists it) and
 * `canFinish(location, id)`, whether this seat may write everything a Finish touches, and `place` (the writers of where a cast ritual's
 * effect goes, `outcome.place`, `outcome.heldItem`, `outcome.placeCard`) with `canPlace(location, args)`, whether this seat may write what a placement touches.
 */
export function projectOps(deps) {
  const recordOf = (location) => readRecord(deps.read(location));
  /** What the rates and the assistants need, as this client has it. */
  const ctxOf = () => {
    const tables = deps.tables();
    const levelOf = deps.levelOf ?? (() => null);
    const giftedOf = deps.giftedOf ?? (() => false);
    return { today: deps.today(), tables, levelOf, intBonusOf: deps.intBonusOf ?? (() => 0), aidsOf: deps.aidsOf ?? (() => []), scribeRanksOf: deps.scribeRanksOf, groundOf: deps.groundOf, giftedOf, experimentLevelOf: (project) => experimentLevel(workingLevel(project, levelOf), giftedOf(project.researcher), tables) };
  };

  /** Whether the way a researcher comes by their spells lets them take the project on (`deps.barOf`): a bar blocks a Player and warns a Judge. */
  const comesBy = (project, { judge }) => {
    const bar = deps.barOf?.(project);
    if (!bar) return { ok: true };
    return judge ? { ok: true, warn: bar } : { ok: false, reason: bar };
  };
  const placeOf = (location, record) => placeIn(record, (uuid) => deps.readerOf?.(location, uuid) ?? null);
  /** Whether a project may stand where it is worked: the facilities' worth and who may use them. */
  const standsAt = (project, place, { judge, tables, adding = false }) => {
    const verdicts = facilityVerdicts(project, { ...place, tables, adding });
    return joinGates(roomGate(barsOf(project, verdicts, studies(project) ? place : null), { judge }), facilityGate(verdicts, { judge }));
  };

  /** The changed project with the page's costs worked in, where this world has them worked (`deps.worksCosts`). */
  const costed = (before, after) => ((deps.worksCosts?.() ?? true) ? withWorkedCosts(before, after, deps.tables()) : after);

  /** A construct with a subject whose design its researcher holds, and no Hit Dice of its own yet, given the design's figures. */
  async function fromDesign(project) {
    if (project.kind !== PROJECT_KIND.construct || project.creature.hd !== null || !project.subject.name) return project;
    const { cookbookId } = (await deps.outcome?.subject?.(project)) ?? {};
    const design = formulaFor(await deps.outcome?.formulas?.(project.researcher), project.kind, subjectRef(project.subject, cookbookId));
    return design ? { ...project, creature: design.creature } : project;
  }

  /**
   * Finish a project (ruling 223): throw, then stamp the outcome and close the project in one write (so a second
   * press finds it closed and throws nothing), write the result, settle the components bucket, and post the card.
   * A project that needs no throw (`plan.noThrow`) rolls nothing and succeeds; its card is handed `rolled: null` and a result with no die.
   * `deps.outcome` is the world's half: `subject(project)` the resolved subject's `{type, cookbookId}` or null,
   * `entries(project)` the bucket's rows as lib entries, `formulas(uuid)` the researcher's recorded formulas, `roll(formula)`
   * the die as `{die, rolled?}` (its first face and its whole total where it explodes), `band(uuid)` the failing band the
   * researcher's own ability narrows the throw's to, `{naturalMax}` or null (optional; a missing one throws the printed band), `deliver`, `identify`, `addSpell`, `blank` and `recordFormula` the writers, `creature(project)` the one that makes a creature, `table(formula)` a throw on a table as `{total, roll}`, `settle(project, plan)` and
   * `card(summary)`. A writer that throws is reported in `failed` and stops nothing after it: the bucket is settled and the
   * card posted whatever happened. A Player's request is held to what the sender owns: every component and an identified item.
   * `rawEdit` is what a hand changed on the board (`askThrow`), read again here; `out.savedChange(uuid)` is the change the researcher keeps.
   * A spell's success adds the library's printed share of the gold spent to the place's library (RR p. 391), in the write that closes the project.
   * A ritual's success writes no document: its stamp carries `pending: "placement"`, which the project's card shows until the caster says where the effect goes.
   */
  async function finish(location, record, project, who, rawEdit = null) {
    const out = deps.outcome;
    if (!out) return { ok: false, reason: "op" };
    const judge = who.judge === true;
    const ctx = ctxOf();
    if (!Number.isFinite(ctx.today)) return { ok: false, reason: "noClock" };
    const gate = joinGates(
      standsAt(project, placeOf(location, record), { judge, tables: ctx.tables }),
      assistantGate(weighParticipants(project, ctx), { judge }),
    );
    if (!gate.ok) return gate;
    const doc = await out.subject(project);
    const entries = barredEntries(project, await out.entries(project));
    const ref = subjectRef(project.subject, doc?.cookbookId);
    const known = knowsFormula(await out.formulas(project.researcher), project.kind, ref);
    const verdicts = facilityVerdicts(project, { ...placeOf(location, record), tables: ctx.tables });
    const planned = throwPlan(project, { tables: ctx.tables, levelOf: ctx.levelOf, intBonusOf: ctx.intBonusOf, aidsOf: ctx.aidsOf, verdicts, entries, known, groundOf: ctx.groundOf });
    const plan = handThrown(planned, rawEdit, out.savedChange, project.researcher);
    const state = finishState(project, progressOf(project, ctx), plan, { subjectType: doc?.type ?? null });
    if (!state.ok) return { ok: false, reason: FINISH_REFUSAL[state.why] };
    if (!judge) {
      if (entries.some((e) => counts(e) && e.kind !== ENTRY_KIND.power && who.owns(e.uuid) !== true)) return { ok: false, reason: "bucketOwner" };
      if (writesSubject(project.kind) && who.owns(project.subject.uuid) !== true) return { ok: false, reason: "subjectOwner" };
    }
    // A Finish with no throw rolls no die and succeeds; the card and the stamp carry no die, total or target.
    const rolled = plan.noThrow ? null : await out.roll(THROW_DIE);
    const band = plan.noThrow ? null : failingBand(project, { own: await out.band?.(project.researcher), gifted: ctx.giftedOf(project.researcher), tables: ctx.tables });
    const result = plan.noThrow ? { die: null, total: null, target: null, auto: false, success: true, outcome: OUTCOME.success, noThrow: plan.noThrow } : throwResult(plan, ctx.tables?.prose, rolled.die, rolled.rolled, band);
    const aftermath = await aftermathOf(project, result, {
      tables: ctx.tables,
      level: ctx.experimentLevelOf(project),
      assistants: weighParticipants(project, ctx).filter((p) => p.role === "assistant" && p.counts).map((p) => p.uuid),
      roll: (formula) => out.table(formula),
    });
    // A cast ritual waits for the caster to say where its effect goes.
    const waits = result.success && project.kind === PROJECT_KIND.ritual;
    const stamp = { result: result.success ? "success" : "failure", die: result.die, total: result.total, target: result.target, day: ctx.today, ...(plan.noThrow ? { noThrow: plan.noThrow } : {}), ...(waits ? { pending: PENDING.placement } : {}), ...(aftermath?.degree ? { breakthrough: aftermath.degree } : {}) };
    const shelf = verdicts.find((v) => v.value === FACILITY.library)?.room ?? "";
    const grown = result.success ? libraryGrowth(project, record.rooms.find((room) => room.id === shelf)?.gp ?? (shelf ? null : record.facilities.library), ctx.tables) : null;
    await deps.write(location, { projects: record.projects.map((p) => (p.id === project.id ? { ...p, status: "closed", closed: ctx.today, outcome: stamp } : p)), ...(grown ? grownIn(record, FACILITY.library, shelf, grown.value) : {}) });
    const written = grown ? [{ what: "library", gp: grown.gp }] : [];
    const failed = [];
    const attempt = async (what, fn) => {
      try {
        const got = await fn();
        written.push({ what, ...(got && typeof got === "object" ? got : {}) });
      } catch (error) {
        failed.push({ what, error: String(error?.message ?? error) });
      }
    };
    let made = null;
    if (result.success) {
      if (studies(project)) await attempt(project.kind, () => out.study(project));
      else if (project.kind === PROJECT_KIND.identify) await attempt("identify", () => out.identify(project));
      else if ((project.kind === PROJECT_KIND.spell || project.kind === PROJECT_KIND.learn) && doc) await attempt("spell", () => out.addSpell(project));
      else if (project.kind === PROJECT_KIND.item && doc) await attempt("item", () => out.deliver(project));
      else if (makesCreature(project.kind)) await attempt("creature", () => out.creature(project));
      else if (project.kind === PROJECT_KIND.spell || project.kind === PROJECT_KIND.item) {
        await attempt("blank", async () => (made = await out.blank(project)));
      }
      if (waits) written.push({ what: "ritual", name: project.subject.name });
      if (isFormulaKind(formulaKind(project.kind))) await attempt("formula", () => out.recordFormula(project, { ...ref, uuid: ref.uuid || made?.uuid || "", day: ctx.today, ...designedCreature(project, aftermath) }));
    }
    const settlement = settlementPlan(entries, result.success ? OUTCOME.success : OUTCOME.failure, COMPONENT_SETTLE);
    let settled = null;
    try {
      settled = await out.settle(project, settlement);
    } catch (error) {
      failed.push({ what: "settle", error: String(error?.message ?? error) });
    }
    try {
      await out.card({ location, project, plan, result, rolled, written, failed, settled, made, aftermath });
    } catch (error) {
      failed.push({ what: "card", error: String(error?.message ?? error) });
    }
    return { ok: true, id: project.id, outcome: stamp.result, ...(waits ? { pending: PENDING.placement } : {}), die: result.die, total: result.total, target: result.target, auto: result.auto, modifier: plan.modifier, formula: plan.formula, noThrow: plan.noThrow, written, failed, settled, ...(gate.warn ? { warn: gate.warn, warns: gate.warns } : {}) };
  }

  /**
   * Say where a cast ritual's effect goes (ruling 224): the closed project that waits on it (`pending: "placement"`) is stamped
   * answered, and a scroll is made or a charge stored. A scroll or a charge is written after the stamp, so a second press finds the
   * project answered; a writer that throws puts the wait back and nothing more is posted. `take effect now` writes nothing here: the
   * cast that resolves the effect opens on the requester's own client, which asks this only once it has been made. An item for
   * a charge is read here, and it must be held by an actor the requester owns (`chargeRefusal`).
   */
  async function place(location, record, args, who) {
    const out = deps.outcome;
    if (!out?.place) return { ok: false, reason: "op" };
    const judge = who.judge === true;
    const project = record.projects.find((p) => p.id === args.id);
    if (!project || !awaitsPlacement(project)) return { ok: false, reason: "notAwaiting" };
    if (!judge && who.owns(project.researcher) !== true) return { ok: false, reason: "owner" };
    if (!Object.values(PLACEMENT).includes(args.mode)) return { ok: false, reason: "placement" };
    const item = args.mode === PLACEMENT.charge ? await out.heldItem(str(args.itemUuid)) : null;
    if (args.mode === PLACEMENT.charge) {
      const why = chargeRefusal(item, { ownsItem: item?.parentUuid ? who.owns(item.parentUuid) === true : false });
      if (why) return { ok: false, reason: why };
    }
    const today = deps.today();
    const { pending: _waited, ...answered } = project.outcome;
    const stamped = (outcome) => record.projects.map((p) => (p.id === project.id ? { ...p, outcome } : p));
    await deps.write(location, { projects: stamped({ ...answered, placed: args.mode }) });
    const entry = { uuid: project.subject.uuid, name: project.subject.name, project: project.id, day: Number.isFinite(today) ? today : null };
    let written = null;
    if (args.mode !== PLACEMENT.now) {
      try {
        written = await out.place(project, args.mode, { item, entry });
      } catch (error) {
        await deps.write(location, { projects: stamped(project.outcome) });
        return { ok: false, reason: "placeFailed", error: String(error?.message ?? error) };
      }
    }
    const failed = [];
    try {
      await out.placeCard({ project, mode: args.mode, written });
    } catch (error) {
      failed.push({ what: "card", error: String(error?.message ?? error) });
    }
    return { ok: true, id: project.id, mode: args.mode, spell: { uuid: project.subject.uuid, name: project.subject.name }, written, failed };
  }

  /** Run one op here, on a location this client may write, once `deps.turn` says the one before it has landed; `who` is the requester's: `{judge, owns(uuid)}`. */
  const apply = (location, op, args, who) => (deps.turn ? deps.turn(location, work, location, op, args, who) : work(location, op, args, who));
  async function work(location, op, args, who) {
    if (!location) return { ok: false, reason: "noLocation" };
    const record = recordOf(location);
    const judge = who.judge === true;
    const projectOf = (id) => record.projects.find((p) => p.id === id) ?? null;
    const mayAct = (project) => judge || who.owns(project.researcher) === true;

    if (op === PROJECT_OP.facility) {
      // A facility's value is the place's: whoever owns the location writes it.
      if (who.owns(location.uuid) !== true) return { ok: false, reason: "owner" };
      if (!FACILITY_KEYS.includes(args.key)) return { ok: false, reason: "facility" };
      const gp = gold(args.gp);
      if (args.gp !== null && args.gp !== "" && args.gp !== undefined && gp === null) return { ok: false, reason: "amount" };
      await deps.write(location, { facilities: { ...record.facilities, [args.key]: gp } });
      return { ok: true, key: args.key, gp };
    }

    if (op === PROJECT_OP.room) {
      if (who.owns(location.uuid) !== true) return { ok: false, reason: "owner" };
      const changed = changedRooms(record.rooms, { id: str(args.id), patch: args.patch ?? null }, { keys: FACILITY_KEYS, newId: deps.newId });
      if (!changed) return { ok: false, reason: "noRoom" };
      await deps.write(location, { rooms: changed.rooms });
      return { ok: true, id: changed.id };
    }

    if (op === PROJECT_OP.create) {
      const spec = args.spec ?? {};
      if (!PROJECT_KINDS.includes(spec.kind)) return { ok: false, reason: "kind" };
      const linked = new Set(deps.linked(location));
      const researcher = str(spec.researcher);
      if (!researcher || !linked.has(researcher)) return { ok: false, reason: "researcher" };
      if (!judge && who.owns(researcher) !== true) return { ok: false, reason: "owner" };
      const assistants = uuids(spec.assistants).filter((u) => u !== researcher);
      if (assistants.some((u) => !linked.has(u))) return { ok: false, reason: "assistant" };
      const today = deps.today();
      const paid = spec.paid?.material === undefined || spec.paid?.material === null || spec.paid?.material === "" ? spec.paid : { ...spec.paid, day: spec.paid.day ?? today };
      const asked = cleanProject({ ...spec, id: "draft", researcher, assistants, paid, status: "open", opened: today, posted: [], credited: [], bucket: [] });
      const draft = costed(null, await fromDesign(asked));
      const gate = joinGates(
        standsAt(draft, placeOf(location, record), { judge, tables: deps.tables(), adding: true }),
        assistantGate(weighParticipants(draft, ctxOf()), { judge }),
        comesBy(draft, { judge }),
      );
      if (!gate.ok) return gate;
      const id = deps.newId();
      const project = { ...draft, id };
      await deps.write(location, { projects: [...record.projects, project] });
      return { ok: true, id, project, ...(gate.warn ? { warn: gate.warn, warns: gate.warns } : {}) };
    }

    if (op === PROJECT_OP.credit) {
      // Every open project the requester may act on, or the one named; nothing is written when no day is due.
      const ctx = ctxOf();
      if (!Number.isFinite(ctx.today)) return { ok: false, reason: "noClock" };
      let credited = 0;
      const next = record.projects.map((p) => {
        if (p.status !== "open" || (args.id && p.id !== args.id) || !mayAct(p)) return p;
        const done = creditDue(p, ctx);
        credited += done.credited;
        return done.project;
      });
      if (credited) await deps.write(location, { projects: next });
      return { ok: true, credited };
    }

    if (op === PROJECT_OP.place) return place(location, record, args, who);

    const project = projectOf(args.id);
    if (!project || project.status !== "open") return { ok: false, reason: "noProject" };
    if (!mayAct(project)) return { ok: false, reason: "owner" };
    // A page is copied, a spell practised and a treatise read on a dedicated day alone.
    if (refusesPace(project, op, args)) return { ok: false, reason: "studyPace" };

    if (op === PROJECT_OP.finish) return finish(location, record, project, who, args.edit);

    if (op === PROJECT_OP.post) {
      const ctx = ctxOf();
      const pace = args.pace ?? PACE.dedicated;
      if (!PACES.includes(pace)) return { ok: false, reason: "pace" };
      const day = args.day === undefined || args.day === null ? ctx.today : dayOf(args.day);
      if (day === null || !Number.isFinite(ctx.today)) return { ok: false, reason: "day" };
      if (project.posted.some((row) => row.day === day) || project.credited.some((c) => c.day === day)) return { ok: false, reason: "duplicate" };
      const gate = joinGates(
        standsAt(project, placeOf(location, record), { judge, tables: ctx.tables }),
        assistantGate(weighParticipants(project, ctx), { judge }),
      );
      if (!gate.ok) return gate;
      const posted = cleanPosted([...project.posted, { day, pace }]);
      await deps.write(location, { projects: record.projects.map((p) => (p.id === project.id ? { ...p, posted } : p)) });
      return { ok: true, id: project.id, day, pace, ...(gate.warn ? { warn: gate.warn, warns: gate.warns } : {}) };
    }

    if (op === PROJECT_OP.postRange) {
      const ctx = ctxOf();
      const pace = args.pace ?? PACE.dedicated;
      if (!PACES.includes(pace)) return { ok: false, reason: "pace" };
      const count = Number(args.days);
      const from = args.from === undefined || args.from === null || args.from === "" ? ctx.today : dayOf(args.from);
      if (!Number.isInteger(count) || count < 1 || count > RANGE_MAX || from === null || !Number.isFinite(ctx.today)) return { ok: false, reason: "range" };
      const taken = new Set([...project.posted.map((row) => row.day), ...project.credited.map((c) => c.day)]);
      const days = Array.from({ length: count }, (_, i) => from + i);
      const fresh = days.filter((day) => !taken.has(day));
      const skipped = days.filter((day) => taken.has(day));
      if (!fresh.length) return { ok: true, id: project.id, pace, posted: [], skipped };
      // The gates are read once for the whole range, so a warning is told once.
      const gate = joinGates(
        standsAt(project, placeOf(location, record), { judge, tables: ctx.tables }),
        assistantGate(weighParticipants(project, ctx), { judge }),
      );
      if (!gate.ok) return gate;
      const posted = cleanPosted([...project.posted, ...fresh.map((day) => ({ day, pace }))]);
      await deps.write(location, { projects: record.projects.map((p) => (p.id === project.id ? { ...p, posted } : p)) });
      return { ok: true, id: project.id, pace, posted: fresh, skipped, ...(gate.warn ? { warn: gate.warn, warns: gate.warns } : {}) };
    }

    if (op === PROJECT_OP.withdraw) {
      // A day credited is never taken back, even where a stale write left it posted too.
      const day = dayOf(args.day);
      if (project.credited.some((c) => c.day === day)) return { ok: false, reason: "credited" };
      if (project.posted.every((row) => !(row.day === day))) return { ok: false, reason: "notPosted" };
      await deps.write(location, { projects: record.projects.map((p) => (p.id === project.id ? { ...p, posted: p.posted.filter((row) => row.day !== day) } : p)) });
      return { ok: true, id: project.id, day };
    }

    if (op === PROJECT_OP.close) {
      const next = record.projects.map((p) => (p.id === project.id ? { ...p, status: "closed", closed: deps.today() } : p));
      await deps.write(location, { projects: next });
      return { ok: true, id: project.id };
    }

    if (op === PROJECT_OP.update) {
      const patch = args.patch ?? {};
      const keys = Object.keys(patch);
      if (keys.some((key) => !UPDATE_FIELDS.includes(key))) return { ok: false, reason: "field" };
      // The common mark is a boolean on a spell project; written on any other kind it would store nothing, so it is refused.
      if (patch.common !== undefined && (typeof patch.common !== "boolean" || project.kind !== PROJECT_KIND.spell)) return { ok: false, reason: "field" };
      if (patch.sample !== undefined && (typeof patch.sample !== "boolean" || !takesSample(project.kind))) return { ok: false, reason: "field" };
      const linked = new Set(deps.linked(location));
      if (patch.assistants !== undefined && uuids(patch.assistants).some((u) => u !== project.researcher && !linked.has(u))) return { ok: false, reason: "assistant" };
      // A patch of a keyed field changes the keys it names; the rest of that field stays.
      const joined = { ...patch };
      for (const key of ["subject", "costs", "paid", "creature"]) if (patch[key] !== undefined) joined[key] = { ...project[key], ...patch[key] };
      if (patch.experiment !== undefined) joined.experiment = patchedExperiment(project.experiment, patch.experiment);
      if (joined.paid?.material !== undefined && joined.paid.material !== null && joined.paid.material !== "" && patch.paid?.day === undefined && project.paid.material === null) joined.paid.day = deps.today();
      const changed = cleanProject({ ...project, ...joined, id: project.id, kind: project.kind, researcher: project.researcher, posted: project.posted, credited: project.credited, status: "open" });
      const merged = costed(project, patch.subject === undefined ? changed : await fromDesign(changed));
      const added = merged.assistants.filter((u) => !project.assistants.includes(u));
      const gate = joinGates(
        added.length ? assistantGate(weighParticipants(merged, ctxOf()), { judge, names: added }) : { ok: true },
        patch.subject === undefined ? { ok: true } : comesBy(merged, { judge }),
      );
      if (!gate.ok) return gate;
      await deps.write(location, { projects: record.projects.map((p) => (p.id === project.id ? merged : p)) });
      return { ok: true, id: project.id, project: merged, ...(gate.warn ? { warn: gate.warn, warns: gate.warns } : {}) };
    }

    return { ok: false, reason: "op" };
  }

  /** Run an op where the seat may write the location, else ask the GM's client; `{ok: false, reason: "noGm"}` where none answers. */
  async function run(location, op, args = {}) {
    const who = { judge: deps.isJudge(), owns: (uuid) => deps.owns(uuid) };
    // A Finish writes documents beyond the location (the researcher, the components, the subject), so the seat must be able to write all of them.
    const here = op === PROJECT_OP.finish && deps.canFinish ? deps.canFinish(location, args.id) : op === PROJECT_OP.place && deps.canPlace ? deps.canPlace(location, args) : deps.canWrite(location);
    if (here) return apply(location, op, args, who);
    const answer = await deps.relay({ locationUuid: location?.uuid, op, args });
    return answer && typeof answer === "object" ? answer : { ok: false, reason: "noGm" };
  }

  return {
    apply,
    run,
    record: recordOf,
    /** A project started: `spec` is `{kind, subject, level, researcher, assistants}`, with the costs, `paid`, `throw` and `dueDays` and `common` the researcher's owner's. */
    create: (location, spec) => run(location, PROJECT_OP.create, { spec }),
    /** A project's fields changed (`UPDATE_FIELDS`); the researcher and the kind never change. */
    update: (location, id, patch) => run(location, PROJECT_OP.update, { id, patch }),
    /** A day posted: `{pace, day}`, the pace dedicated and the day today unless named. */
    post: (location, id, { pace, day } = {}) => run(location, PROJECT_OP.post, { id, pace, day }),
    /** A range of days posted by an owner of the researcher: `{pace, from, days}`, each day once; a day already posted or credited is skipped and named. */
    postRange: (location, id, { pace, from, days } = {}) => run(location, PROJECT_OP.postRange, { id, pace, from, days }),
    /** A posted day, not yet credited, taken back: a Judge's any, a Player's on a project of a character they own. */
    withdraw: (location, id, day) => run(location, PROJECT_OP.withdraw, { id, day }),
    /** The posted days world time has passed credited, on one project or on every project the requester may act on. */
    credit: (location, id) => run(location, PROJECT_OP.credit, id ? { id } : {}),
    /** A project finished: the throw, the outcome stamped as it closes, the result written, the bucket settled and the card posted (`finish`). */
    finish: (location, id, edit = null) => run(location, PROJECT_OP.finish, { id, edit }),
    /** A cast ritual's effect placed: `{mode, itemUuid}` (`PLACEMENT`; the item is for `charge`); see `place`. */
    place: (location, id, { mode, itemUuid } = {}) => run(location, PROJECT_OP.place, { id, mode, itemUuid }),
    /** A project closed: it stays on the record and counts for no facility. */
    close: (location, id) => run(location, PROJECT_OP.close, { id }),
    /** A facility's value in gold, null to blank it; the place's owner's. */
    setFacility: (location, key, gp) => run(location, PROJECT_OP.facility, { key, gp }),
    /** A room changed, added on a blank id or, on a null patch, taken away; the place's owner's. */
    setRoom: (location, id, patch) => run(location, PROJECT_OP.room, { id, patch }),
  };
}

/* ------------------------------------ the panel ----------------------------------- */

const GLYPH = Object.freeze({ copy: "fa-copy", practice: "fa-book-bookmark", read: "fa-glasses", spell: "fa-wand-sparkles", item: "fa-gem", identify: "fa-magnifying-glass", ritual: "fa-moon", learn: "fa-book-open", design: "fa-compass-drafting", construct: "fa-monument acks-extras-gi--rock-golem", crossbreed: "fa-dragon acks-extras-gi--centaur", necromancy: "fa-crow acks-extras-gi--raven" });

/** The powers the Add power row offers, in the order the board draws them. */
export const POWER_PILLS = Object.freeze([POWER_KIND.arcane, POWER_KIND.divine]);

/** The most cells the day strip draws; the count it labels is always the whole. */
const STRIP_MAX = 60;

/** A gold figure as a panel prints it (lib's `gpText`); an absent one stays blank. */
const goldText = (n) => (n === null || n === undefined ? "" : gpText(n));

/**
 * What the Research tab renders. `loc(key, data)` is the localizer of the
 * feature's lang group (the `research` group under the magic root) and `bucketLoc` lib's bucket
 * group. `linked` is `[{uuid, name, img}]`, `owns(uuid)` whether this viewer owns
 * the actor, `entries[projectId]` the project's bucket rows resolved to lib
 * entries, `levelOf(uuid)` a participant's class level or null, `intBonusOf(uuid)` an
 * Intellect bonus and `paceOf(id)` the pace this window has chosen for a project's day.
 * `reads` is what `research-view.mjs` reads of the researcher beside those (`Reads`).
 * `giftedOf(uuid)` is whether a participant holds the Experimenting ability,
 * `formulasOf(uuid)` is a researcher's recorded formulas, `cookbookOf(uuid)` a subject's cookbook id and
 * `subjectTypeOf(uuid)` the type of the subject's document, null where it resolves to none, `powerOf(uuid, kind)` the power of a kind
 * a researcher holds and `addPowerOf(id)` this window's Add power row for a project, `{open, kind, amount}`.
 * `facilityEditable` is whether the viewer owns the place, which draws the facility values as inputs; `judge` is the
 * viewer's role: a Judge acts on every project, and the severity of a gate reads it (blocks a Player, warns a Judge).
 */
export function panelModel({ record, readerOf = () => null, tables, linked, today, loc: localize, bucketLoc, judge, facilityEditable = false, owns, entries = {}, levelOf = () => null, intBonusOf = () => 0, aidsOf = () => [], scribeRanksOf = () => 0, reads = {}, groundOf = () => 0, giftedOf = () => false, paceOf = () => PACE.dedicated, formulasOf = () => [], cookbookOf = () => "", subjectTypeOf = () => null, powerOf = () => 0, addPowerOf = () => ({}) }) {
  /** @type {import("./research-creature.mjs").Localize} */
  const loc = localize;
  const open = openProjects(record.projects);
  const nameOf = (uuid) => linked.find((a) => a.uuid === uuid)?.name ?? loc("gone");
  const imgOf = (uuid) => linked.find((a) => a.uuid === uuid)?.img ?? "";
  const citeOf = (table) => loc(`cite.${table}`);

  const facilities = FACILITY_KEYS.map((key) => {
    const raw = record.facilities[key];
    return {
      key,
      label: loc(`facility.${key}`),
      value: raw ?? "",
      text: raw === null ? "" : goldText(raw),
      editable: facilityEditable === true,
      unit: loc("gp"),
      inputLabel: loc("facilityInput", { label: loc(`facility.${key}`) }),
      tip: loc("facilityTip", { label: loc(`facility.${key}`), cite: loc(`facilityCite.${key}`) }),
    };
  });

  const projects = open.map((p) => {
    const can = judge || owns(p.researcher) === true;
    const place = placeIn(record, readerOf);
    const verdictRows = facilityVerdicts(p, { ...place, tables });
    const verdicts = verdictRows.map((v) => {
      const page = v.byHand ? "" : (v.cite ?? citeOf(v.table));
      const label = loc(`facility.${v.value}`);
      if (v.minimum === null) return { tone: "", glyph: "fa-book", text: loc("verdictUnreadText", { label }), tip: loc("verdictUnread", { label, cite: page }), aria: loc("verdictUnreadAria", { label }) };
      const parts = loc("verdictParts", { label, gp: goldText(v.gp), sharers: v.sharers, share: goldText(v.share), minimum: goldText(v.minimum), cite: page ? ` (${page})` : "" });
      if (v.verdict === "below") return { tone: "warn", glyph: "fa-triangle-exclamation", text: loc("below", { label }), tip: parts, aria: loc("below", { label }) };
      const bonusText = v.bonus === null ? loc("bonusUnread") : loc("bonus", { n: v.bonus, label });
      return { tone: "ok", glyph: "fa-check", text: bonusText, tip: parts, aria: bonusText };
    });
    const due = p.costs.research;
    const done = creditedTotal(p);
    const prog = progressOf(p, { today, tables, levelOf, intBonusOf, aidsOf, scribeRanksOf });
    const subject = p.subject;
    const held = barredEntries(p, entries[p.id] ?? []);
    const ref = subjectRef(subject, cookbookOf(subject.uuid));
    const known = knowsFormula(formulasOf(p.researcher), p.kind, ref);
    const plan = throwPlan(p, { tables, levelOf, intBonusOf, aidsOf, verdicts: verdictRows, entries: held, known, groundOf });
    const throwTarget = plan.target;
    const state = finishState(p, prog, plan, { subjectType: subject.uuid ? subjectTypeOf(subject.uuid) : null });
    // What is still to be credited and held, told together so that one is not met only to find the next.
    const { hold, unread, total, due: wanted } = plan.components;
    const left = { research: Math.max(0, tidy((due ?? 0) - done)), components: hold && !unread ? Math.max(0, tidy(wanted - total)) : 0 };
    const lackingParts = ["credited", "components"].includes(state.why) ? Object.entries(left).filter(([, gp]) => gp > 0).map(([key, gp]) => loc(`left.${key}`, { n: goldText(gp) })) : [];
    const lacking = lackingParts.length ? loc("left.head", { list: lackingParts.join(", ") }) : "";
    const ladderCite = citeOf("ladder");
    const proseCite = citeOf("prose");
    // The pages of the facility passages whose bonus is not read: what a held Finish points at.
    const bonusCite = [...new Set(verdictRows.filter((v) => v.bonus === null).map((v) => (v.byHand ? citeOf(v.table) : (v.cite ?? citeOf(v.table)))))].filter(Boolean).join(", ");
    const unreadTip = { bonus: loc("throwPartBonusUnread", { cite: bonusCite }), penalty: loc("throwPartPenaltyUnread", { cite: proseCite }), int: loc("throwPartIntUnread"), sample: loc("throwPartSampleUnread", { cite: citeOf("sample") }) };
    // The component cost against the bucket: what the rows come to and the page of the cost, or the page alone where a row's value is not read.
    const componentsTip = plan.components.unread ? loc("componentsTipUnread", { cite: citeOf("costs") }) : loc("componentsTipShort", { total: goldText(plan.components.total), due: goldText(plan.components.due), cite: citeOf("costs") });
    // The throw's parts, each named: where the target came from, the level it is raised by, the Intellect bonus, the facility bonus, the substitutes' penalty and the formula.
    const throwParts = [
      plan.by === "hand" ? loc("throwTipHand") : loc("throwTip", { cite: ladderCite }),
      ...(plan.levelRaise ? [loc("throwPartLevel", { n: plan.levelRaise })] : []),
      ...(plan.costRaise ? [loc("throwPartCost", { n: plan.costRaise, cite: citeOf(p.kind) })] : []),
      ...(plan.insight ? [loc("throwPartInsight", { n: plan.insight })] : []),
      plan.intUnread ? unreadTip.int : loc("throwPartInt", { n: plan.int >= 0 ? `+${plan.int}` : String(plan.int) }),
      plan.bonusUnread ? unreadTip.bonus : loc("throwPartBonus", { n: plan.bonus }),
      ...(plan.substituted ? [plan.penaltyUnread ? unreadTip.penalty : loc("throwPartPenalty", { n: plan.penalty, cite: proseCite })] : []),
      ...(p.sample ? [plan.sample === null ? unreadTip.sample : loc("throwPartSample", { n: plan.sample })] : []),
      ...(plan.ground ? [loc("throwPartGround", { n: plan.ground })] : []),
      ...aidParts(plan.aids),
      ...(known ? [plan.formula.used ? loc("throwPartFormula") : loc("throwPartFormulaOff")] : []),
    ].join(" · ");
    // With no throw the tip says why and lists no throw part.
    const finishTip = plan.noThrow ? loc(`finishTipNo.${plan.noThrow}`, { cite: citeOf("costs") }) : loc("finishTip", { parts: throwParts });
    const personOf = (uuid) => prog.people.find((x) => x.uuid === uuid);
    const rateView = (uuid) => {
      const who = personOf(uuid);
      const why = who && who.role === "assistant" && who.why ? loc(`assistantWhy.${who.why}`, { cite: citeOf("assistants") }) : "";
      if (!who || who.rate === null) return { text: "", tone: why && who?.why !== "unread" ? "warn" : "", tip: why ? `${loc("rateUnread", { cite: ladderCite })} · ${why}` : loc("rateUnread", { cite: ladderCite }) };
      const text = goldText(who.rate);
      return { text, tone: why && who.why !== "unread" ? "warn" : "", tip: why ? `${loc("rateTip", { cite: ladderCite })} · ${why}` : loc("rateTip", { cite: ladderCite }) };
    };
    const byWho = (uuid) => p.credited.filter((c) => c.by === uuid && c.amount !== null);
    const creditedParts = prog.people
      .filter((x) => byWho(x.uuid).length)
      .map((x) => loc("creditedPart", { name: nameOf(x.uuid), amount: goldText(tidy(byWho(x.uuid).reduce((n, c) => n + c.amount, 0))), n: byWho(x.uuid).length }));
    const postedDays = prog.posted + prog.waiting;
    const dueSource = prog.dueBy === "judge" ? loc("dueJudge") : prog.dueBy === "ladder" ? loc("dueLadder", { cite: ladderCite }) : loc("dueUnread", { cite: ladderCite });
    const cells = Math.min(STRIP_MAX, Math.max(prog.dueDays ?? 0, prog.creditedDays + postedDays));
    // A day held for an unread rate is a waiting cell ("w"); the rest of the posted are "p".
    const postedCells = p.posted.map((row) => (prog.heldDays.includes(row.day) ? "w" : "p"));
    const stripCells = Array.from({ length: cells }, (_, i) => (i < prog.creditedDays ? "c" : i < prog.creditedDays + postedDays ? postedCells[i - prog.creditedDays] : ""));
    const stripText = [["posted", postedDays - prog.unread], ["waiting", prog.unread], ["left", Math.max(0, (prog.dueDays ?? 0) - prog.creditedDays - postedDays)]].filter(([, n]) => n > 0).map(([key, n]) => loc(`strip.${key}`, { n })).join(" · ");
    // The posted days not yet credited, each with the tag it wears and the withdraw a viewer who may act on the project has.
    const postedList = p.posted.map((row) => {
      const waiting = prog.heldDays.includes(row.day);
      return {
        day: row.day,
        pace: loc(`paceName.${row.pace}`),
        state: waiting ? { text: loc("tagWaiting"), tone: "warn", tip: loc("waitingTip", { cite: ladderCite }) } : { text: loc("tagPosted") },
        canWithdraw: can,
        withdrawLabel: loc("withdrawDay", { day: row.day }),
      };
    });
    // The due: a box for a viewer who may act on the project while it cannot be computed from the rates, else none (the tile of days shows it).
    const dueByHand = can && prog.dueBy !== "ladder";
    const dueRow = dueByHand ? { byHand: true, label: loc("dueByHand"), value: p.dueDays ?? "", inputLabel: loc("dueInput"), tip: loc("dueByHandTip", { cite: ladderCite }) } : null;
    const paceChosen = paceOf(p.id);
    const factor = (pace) => paceFactor(tables?.prose, pace);
    // A power row says how much of the held power it takes; a ritual's barred row loses its reason line to the chip it wears instead.
    const rowExtras = Object.fromEntries(
      held.flatMap((e) => {
        if (e.kind === ENTRY_KIND.power) return [[e.uuid, { caption: loc("powerCaption", { n: e.qty, held: e.cap ?? e.qty }), captionTip: loc("powerLedgerTip", { name: e.name, who: nameOf(p.researcher), n: e.cap ?? e.qty }) }]];
        return e.reason === RITUAL_BARRED ? [[e.uuid, { reason: "" }]] : [];
      }),
    );
    const bucket = bucketView(componentPolicy(p, { loc, cite: citeOf("costs") }), held, {
      key: p.id,
      loc: bucketLoc,
      legend: loc("components"),
      icon: "fa-flask",
      locked: !can,
      dropText: loc("dropComponents"),
      emptyText: loc("noComponents"),
      rows: rowExtras,
    });
    bucket.rows = bucket.rows.map((row) => (rowExtras[row.uuid]?.reason === "" && row.fit ? { ...row, fit: { ...row.fit, label: loc("barred"), tone: "bad", tip: loc("barredTip", { cite: citeOf("costs") }) } } : row));
    // The Add power row: the kind this window holds, how much of it the researcher holds and how much of that is not in the bucket yet.
    const adding = addPowerOf(p.id) ?? {};
    const powerKind = POWER_PILLS.includes(adding.kind) ? adding.kind : POWER_PILLS[0];
    const powerHeld = Math.max(0, Math.floor(Number(powerOf(p.researcher, powerKind))) || 0);
    const powerRoom = Math.max(0, powerHeld - (p.bucket.find((r) => r.uuid === `${POWER_ROW_PREFIX}${powerKind}`)?.qty ?? 0));
    const addPower = {
      show: can,
      open: adding.open === true,
      label: loc("addPower"),
      tip: loc("addPowerTip"),
      pillsLabel: loc("powerPillsLabel"),
      kinds: POWER_PILLS.map((key) => ({ key, label: loc(`powerPill.${key}`), pressed: key === powerKind })),
      kind: powerKind,
      amount: adding.amount ?? "",
      amountLabel: loc("powerAmountLabel"),
      max: powerRoom,
      heldText: loc("powerOfHeld", { n: powerHeld }),
      heldTip: loc("powerLedgerTip", { name: loc(`powerName.${powerKind}`), who: nameOf(p.researcher), n: powerHeld }),
      // With none held the row says so; with all of it in the bucket already it says that.
      note: powerHeld < 1 ? loc(`powerNone.${powerKind}`) : powerRoom < 1 ? loc("powerAllIn") : "",
      addLabel: loc("addPowerGo"),
      disabled: powerRoom < 1,
    };
    const ancillary = tables?.prose?.ancillary;
    const view = {
      id: p.id,
      kind: p.kind,
      kindLabel: loc(`kind.${p.kind}`),
      glyph: GLYPH[p.kind],
      img: subject.img,
      name: subject.name || loc(`kind.${p.kind}`),
      level: p.level ?? "",
      ...makingView(p, { tables, loc, can, known, reads: { ...reads, levelOf, intBonusOf, giftedOf } }),
      levelLabel: loc("levelLabel"),
      levelTip: loc("levelTip", { cite: citeOf("library") }),
      // The common-spell mark, on a spell project only: a checkbox for a viewer who may act on the project, and for any other a text row shown while the mark is set.
      common: p.kind === PROJECT_KIND.spell && (can || p.common)
        ? { editable: can, checked: p.common === true, tip: loc("commonTip", { cite: citeOf("costs") }), rowLabel: loc("commonRow"), rowText: loc("commonRowText") }
        : null,
      // The sample mark, on an item project only, offered and shown as the common mark is.
      sample: takesSample(p.kind) && (can || p.sample)
        ? { editable: can, checked: p.sample === true, tip: loc("sampleTip", { cite: citeOf(p.kind === PROJECT_KIND.design ? "design" : "sample") }), rowLabel: loc("sampleLabel") }
        : null,
      can,
      judge,
      researcher: { uuid: p.researcher, name: nameOf(p.researcher), img: imgOf(p.researcher), role: loc("researcher"), rate: rateView(p.researcher) },
      assistants: p.assistants.map((uuid) => ({ uuid, name: nameOf(uuid), img: imgOf(uuid), role: loc("assistant"), rate: rateView(uuid), removeLabel: loc("removeAssistant", { name: nameOf(uuid) }) })),
      addChoices: linked.filter((a) => a.uuid !== p.researcher && !p.assistants.includes(a.uuid)).map((a) => ({ uuid: a.uuid, name: a.name })),
      addLabel: loc("addLinked"),
      costs: COST_KEYS.map((key) => ({
        key,
        label: loc(`cost.${key}`),
        value: p.costs[key] ?? "",
        text: goldText(p.costs[key]),
        editable: can,
        inputLabel: loc("costInput", { label: loc(`cost.${key}`) }),
        tip: loc("costTip", { label: loc(`cost.${key}`), cite: citeOf("costs") }),
      })),
      paid: { value: p.paid.material ?? "", text: goldText(p.paid.material), editable: can, label: loc("paid"), inputLabel: loc("paidInput"), tip: p.paid.day === null ? loc("paidTip") : loc("paidTipDay", { day: p.paid.day }) },
      progress: {
        text: due === null ? goldText(done) : loc("progress", { done: goldText(done), due: goldText(due) }),
        label: loc("credited"),
        tip: creditedParts.length ? loc("creditedTip", { parts: creditedParts.join(" · "), cite: ladderCite }) : loc("progressTip", { n: p.credited.length, cite: ladderCite }),
        pct: due ? Math.min(100, Math.round((done / due) * 100)) : 0,
      },
      day: { credited: prog.creditedDays, due: prog.dueDays, tip: loc("dayTip", { credited: prog.creditedDays, posted: postedDays, source: dueSource }) },
      strip: { show: cells > 0, cells: stripCells, aria: stripText, text: stripText },
      due: dueRow,
      postedList: { show: postedList.length > 0, rows: postedList, aria: loc("postedListAria") },
      pace: {
        name: `pace-${p.id}`,
        legend: loc("paceLegend"),
        options: PACES.map((value) => {
          const f = factor(value);
          const share = ancillary && value !== PACE.dedicated ? `${ancillary.numerator}/${ancillary.denominator}` : "";
          return { value, label: loc(`pace.${value}`), name: loc(`paceName.${value}`), checked: value === paceChosen, tip: value === PACE.dedicated ? loc("paceTip.dedicated") : f === null ? loc("paceUnread", { cite: citeOf("prose") }) : loc(`paceTip.${value}`, { share, cite: citeOf("prose") }) };
        }),
      },
      // Post days… opens the range prompt, for a viewer who may act on the project.
      post: { label: loc("postDays"), can, tip: loc("postDaysTip") },
      verdicts,
      // A project that makes no throw shows why in the chip, with no target.
      throw: plan.noThrow ? { text: loc(`finishTag.${plan.noThrow}`), tip: finishTip } : throwTarget === null ? { text: "", tip: loc("throwUnread", { cite: citeOf("ladder") }) } : { text: loc("throw", { n: throwTarget }), tip: throwParts },
      formula: known ? { text: loc("formulaKnown"), tone: plan.formula.used ? "ok" : "", tip: plan.formula.used ? loc("formulaTip") : loc("formulaOffTip") } : null,
      throwLabel: loc("throwLabel"),
      bucket,
      addPower,
      closeLabel: loc("close", { name: subject.name || loc(`kind.${p.kind}`) }),
      // Finish is live for a viewer who may act on the project once the state allows it; a disabled one carries its reason.
      finish: { label: plan.noThrow ? loc(`finishNo.${plan.noThrow}`) : loc("finish"), tag: plan.noThrow ? { text: loc(`finishTag.${plan.noThrow}`), tip: finishTip } : null, why: state.ok ? "" : lacking || loc(`finishWhy.${state.why}`), live: state.ok && can, tip: state.ok ? finishTip : state.why === "components" ? componentsTip : (unreadTip[state.why] ?? loc(`finishWhy.${state.why}`)) },
      opened: p.opened ?? "",
      today,
    };
    return dressProject(view, p, { tables, loc, reads: { ...reads, levelOf }, rate: prog.people[0].rate, bars: barsOf(p, verdictRows, studies(p) ? place : null), rooms: place.rooms.filter((room) => (p.kind === PROJECT_KIND.copy ? room.key === FACILITY.library : usesFacility(p, room.key))) });
  });

  return {
    judge,
    facilities,
    projects,
    openCount: open.length,
    // A cast ritual waits for the caster to say where its effect goes: Choose is live for a Judge and for the researcher's owner.
    awaiting: record.projects.filter(awaitsPlacement).map((p) => {
      const can = judge || owns(p.researcher) === true;
      return { id: p.id, name: p.subject.name || loc(`kind.${p.kind}`), researcher: p.researcher, tag: { text: loc("awaiting"), tip: loc("awaitingTip") }, choose: { label: loc("choose"), tip: can ? loc("chooseTip") : loc("chooseOwnerTip"), live: can } };
    }),
    closed: record.projects.filter((p) => p.status === "closed" && !awaitsPlacement(p)).map((p) => ({ id: p.id, name: p.subject.name || loc(`kind.${p.kind}`), day: p.closed ?? "", dayText: p.closed === null ? "" : loc("closedOn", { day: p.closed }) })),
    canCreate: linked.some((a) => judge || owns(a.uuid) === true),
    createLabel: loc("newProject"),
    noLinked: linked.length === 0,
  };
}
