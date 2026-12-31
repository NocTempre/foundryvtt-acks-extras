/* global game, Roll, Hooks, ChatMessage, Actor, CONST */
/**
 * Candidate rolling and the hire pipeline. Rolled results are RECORDED here;
 * generating the people is not this feature's job (docs/ROADMAP.md § Henchmen).
 */
import { MODULE_ID, HOOKS, FLAG_RECORD } from "../constants.mjs";
import { henchmanWage, hiredMorale, monthlyWage, officerTitle } from "../rules/wages.mjs";
import { peopleOf } from "../rules/troops.mjs";
import { henchmenSets, refuseAnswer } from "../rules.mjs";
import { noticeCard } from "../../lib/roll-card.mjs";
import { optTable } from "../../lib/tables.mjs";
import { foldName } from "../../lib/name-match.mjs";
import { employerOwnership, limitHeld, limitOver, limitReachedMessage } from "./hire-limits.mjs";

/** Normalized package key: lowercase alphanumerics (matches the harvest). */
export const packageKey = foldName;

/** Availability specialist ids → harvested package keys (JJ 254-257). */
const SPECIALIST_PACKAGE_KEYS = Object.freeze({
  alchemist: ["alchemist"],
  animalTrainerCommon: ["animaltrainerdomestic"],
  animalTrainerWild: ["animaltrainerwild"],
  animalTrainerGiant: ["animaltrainergiant"],
  animalTrainerFantastic: ["animaltrainerfantastic"],
  armorer: ["armorer"],
  engineer: ["engineer"],
  healer: ["healer"],
  healerPhysicker: ["healerphysicker"],
  healerChirurgeon: ["healerchirugeon", "healerchirurgeon"],
  marinerNavigator: ["navigator"],
  marinerCaptain: ["shipcaptain"],
  sage: ["sage"],
  lawyer: ["lawyer"],
});
import { startingLoyalty, effectiveLoyalty, clampScore, hireStart } from "../rules/loyalty.mjs";
import { hiredClassName, isJudgePick, rollAttributes } from "../rules/candidates.mjs";
import { sumEffectModifiers, hasEffectFlag } from "../effects.mjs";
import * as adapter from "../acks-adapter.mjs";
import { settleHirelingWage } from "../wage-figure.mjs";
import HenchmanRecord from "../data/henchman-record.mjs";
import { now } from "../time.mjs";
import { ACTOR_TYPE } from "../../lib/vocab.mjs";
import { abilityRank } from "../../lib/capabilities.mjs";
import { actorAt, docOf } from "../../lib/util.mjs";
import { listOf, rowChanged } from "./market-lists.mjs";
import { pressHiring } from "./hiring-press.mjs";
import { rankLevelOf } from "./troop-capability.mjs";
import { byHandLine, reasonShown } from "../../lib/greyed.mjs";
import { defineActs } from "../../lib/market-acts.mjs";
import { unlessPassed } from "../../lib/market-queue.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { hireHitPoints, judgePickHitPoints } from "../rules/service.mjs";
import { elanFigure, recordCalamity } from "./events.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { isLive, searchKey } from "../rules/searches.mjs";

async function roll(formula) {
  return (await new Roll(formula).evaluate()).total;
}

/**
 * Pay a signing bonus through `spendGold`; a refused payment never stops the
 * hire. With `hireling` given, a refusal is written on its record as owed
 * (`terms.signingBonusOwedGp`, the agreed figure kept beside it), logged as
 * an event, and recorded as a calamity through `recordCalamity`, the path a
 * missed wage takes, which charges its loyalty point and prompts or rolls
 * the loyalty throw.
 * @returns {Promise<number>} the gp left owed — 0 when paid or when there was none
 */
async function paySigningBonus(employer, gp, reason, spendOpts, hireling = null) {
  if (!(gp > 0)) return 0;
  const paid = await adapter.spendGold(employer, gp, reason, spendOpts);
  if (paid) return 0;
  if (hireling) {
    const record = hireling.getFlag(MODULE_ID, FLAG_RECORD) ?? {};
    await hireling.setFlag(MODULE_ID, FLAG_RECORD, {
      ...record,
      terms: { ...record.terms, signingBonusGp: record.terms?.signingBonusGp ?? gp, signingBonusOwedGp: gp },
    });
    await HenchmanRecord.logEvent(hireling, {
      type: "signingBonusOwed",
      note: game.i18n.format("ACKS-HENCHMEN.service.signingOwedValue", { gp: gpText(gp) }),
    });
    await recordCalamity(hireling, game.i18n.localize("ACKS-HENCHMEN.hire.signingBonusCalamity"));
  }
  return gp;
}

/** The signing bonus a hireling's record still owes, in gp; 0 for none. */
const owedOf = (hireling) => Number(hireling?.getFlag(MODULE_ID, FLAG_RECORD)?.terms?.signingBonusOwedGp) || 0;

/** Zero the record's owed bonus and log `type` with the figure it cleared. */
async function clearOwed(hireling, owed, type) {
  const record = hireling.getFlag(MODULE_ID, FLAG_RECORD) ?? {};
  await hireling.setFlag(MODULE_ID, FLAG_RECORD, { ...record, terms: { ...record.terms, signingBonusOwedGp: 0 } });
  await HenchmanRecord.logEvent(hireling, { type, note: game.i18n.format("ACKS-HENCHMEN.service.gp", { gp: gpText(owed) }) });
}

/**
 * Pay what a hireling's record still owes of its signing bonus: the employer
 * pays the hireling through `spendGold`, as the hire tried to. Runs on a seat
 * that may edit the hireling. Paid, the owed figure is zeroed and a
 * `signingBonusPaid` event logged; refused, nothing changes and the seat is
 * told.
 * @returns {Promise<boolean>} whether it was paid
 */
export async function payOwedSigningBonus(hireling) {
  const owed = owedOf(hireling);
  if (!(owed > 0) || !hireling.isOwner) return false;
  const employer = adapter.getManager(hireling);
  const paid = employer
    ? await adapter.spendGold(employer, owed, game.i18n.format("ACKS-HENCHMEN.hire.signingBonusReason", { name: hireling.name }), { to: hireling })
    : false;
  if (!paid) {
    notifyGuidance("warn", game.i18n.format("ACKS-HENCHMEN.service.signingPayRefused", { name: hireling.name }));
    return false;
  }
  await clearOwed(hireling, owed, "signingBonusPaid");
  return true;
}

/**
 * Forgive a hireling's owed signing bonus: zeroed with a
 * `signingBonusForgiven` event, no coin moved and the wage arrears untouched.
 * Runs on a seat that may edit the hireling; any other seat, and a hireling
 * owed nothing, changes nothing and is not told.
 * @returns {Promise<boolean>} whether anything changed
 */
export async function forgiveSigningBonus(hireling) {
  const owed = owedOf(hireling);
  if (!(owed > 0) || !hireling.isOwner) return false;
  await clearOwed(hireling, owed, "signingBonusForgiven");
  return true;
}

/**
 * A new henchman's hit points, rolled through the classes feature: the class
 * the actor names (`classForActorAsync`) rebuilt level by level at its level
 * (`rerollHitPoints`, which writes the maximum, current points and the
 * climbs' record). Below 1st level nothing is attempted and the answer is
 * null. With no imported class, or a class carrying no hit dice, nothing is
 * rolled and nothing written — never a fallback die — and the slice says
 * which was missing (`hireHitPoints`).
 */
async function rollHireHitPoints(actor) {
  if (!(Number(actor.system?.details?.level) >= 1)) return null;
  const { classForActorAsync, classDocuments } = await import("../../classes/registry.mjs");
  // The answer is written once, so the classes are read first: a class
  // matched by key that a shelf has let go would otherwise read as missing.
  await classDocuments();
  const classItem = await classForActorAsync(actor);
  // Gated on a resolved class: without one `rerollHitPoints` falls to the
  // actor's own hit-dice formula, which is the system's default.
  if (!classItem) return hireHitPoints(false, null);
  const { rerollHitPoints } = await import("../../classes/levelup.mjs");
  return hireHitPoints(true, await rerollHitPoints(actor));
}

/**
 * A hireling's whole ownership after a transfer: what it holds now, without
 * the key of every user the old employer's hire granted Owner who is not among
 * the new employer's owners, and with the new employer's grant
 * (`employerOwnership`). A user outside the old grant, or holding less than
 * Owner on the hireling, is left as set.
 *
 * It is the whole map and never a diff: core's ownership field takes levels
 * only, so a deletion operator on one of its keys fails the field's validation
 * and the write is dropped. The caller writes this map as a replacement.
 * @param {Object<string, number>} current the hireling's ownership now
 * @param {Actor} from the employer the hireling leaves
 * @param {Actor} to the employer it joins
 * @returns {Object<string, number>} every key the hireling's ownership holds after the transfer
 */
export function transferOwnership(current, from, to) {
  const OWNER = CONST.DOCUMENT_OWNERSHIP_LEVELS?.OWNER ?? 3;
  const granted = employerOwnership(to);
  const dropped = new Set(Object.keys(employerOwnership(from)).filter((id) => !(id in granted) && (current?.[id] ?? 0) >= OWNER));
  const kept = Object.fromEntries(Object.entries(current ?? {}).filter(([id]) => !dropped.has(id)));
  // A default the old employer passed on falls back to none: the map is a replacement, and a missing key is not a level.
  if (dropped.has("default")) kept.default = CONST.DOCUMENT_OWNERSHIP_LEVELS?.NONE ?? 0;
  return { ...kept, ...granted };
}

/** Whether two ownership maps hold the same keys at the same levels. */
export function sameOwnership(a, b) {
  const left = Object.entries(a ?? {});
  return left.length === Object.keys(b ?? {}).length && left.every(([id, level]) => b?.[id] === level);
}

/** Whether one standing search is the one that brought a candidate. */
function foundThrough(/** @type {import("../rules/searches.mjs").Search & {segment: string}} */ posting, /** @type {{foundBy?: string, privateToUuid?: string, segment: string}} */ { foundBy, privateToUuid, segment: from }) {
  const { spec, segment } = posting;
  if (!isLive(posting)) return false;
  if (foundBy) return searchKey(spec) === foundBy;
  return privateToUuid ? !segment : segment === from;
}

/** The employer level the candidate was shown (RR 168 presented level). */
function claimedLevelFor(location, candidate, employer) {
  const hired = /** @type {Parameters<typeof foundThrough>[1]} */ (candidate);
  const posting = (location.system.postings ?? []).find((/** @type {Parameters<typeof foundThrough>[0]} */ p) => p.employerUuid === employer.uuid && foundThrough(p, hired));
  const presented = posting?.presentedLevel;
  return presented != null && presented !== adapter.getLevel(employer) ? presented : null;
}

/** The parts of one hire, in the order they are written. */
export const HIRE_STEPS = Object.freeze(["person", "market", "service", "coin"]);

/**
 * @typedef {import("../../lib/market-acts.mjs").Turn} Turn
 * @typedef {{blocks: boolean, count: number, max: number | null, unvalued: string[]}} Over
 * @typedef {{elan?: boolean, signingBonusGp?: number, baseLoyalty?: number, category?: string, origin?: string, skipLimit?: boolean, judge?: boolean, fromQueue?: boolean, irrefusable?: number, irrefusableOutcome?: string, noSlot?: boolean}} HireOptions
 * @typedef {{actor?: Actor, error?: string, over?: Over}} Hired the hired actor, or why nobody was
 */

/**
 * Write one part of a hire already on the market's books: one that throws is left to the Judges' note, and the hire goes on.
 * @type {(turn: Turn, part: string, who: string, write: () => Promise<unknown>) => Promise<unknown>}
 */
const enrich = (turn, part, who, write) => turn.step(part, write, who).catch((/** @type {unknown} */ error) => {
  console.error(`${MODULE_ID} | hire enrichment failed for ${who} (${part})`, error);
});

/** The ledger row of a hire: who signed with whom, and when. */
const hireRow = (actor, employer, wageGp) => ({ type: "hire", note: `${actor.name} → ${employer.name} (${wageGp ?? "?"}gp)`, actorUuid: employer.uuid });

/** Bind a character who already has a sheet to an employer: the hiring players own them, and core's retainer fields name the hire. */
async function retain(target, employer, { wage, category }) {
  await target.update({ ownership: { ...target.ownership, ...employerOwnership(employer) } });
  // Core's field is emptied here and written with the effective score only
  // once the record holds the start, so no figure of the sheet's or of an
  // earlier employer's stands in for one.
  await adapter.setRetainer(target, { enabled: true, loyalty: null, wage: wage ? String(wage) : "", managerid: employer.id, category, quantity: 1 });
}

/** The actor a special hire stands for and what the hire makes of them, or `{error}`: every refusal of the hire. */
async function readSpecial(/** @type {unknown} */ location, /** @type {{status?: string, actorUuid?: string} | undefined} */ entry, /** @type {Actor} */ employer, /** @type {HireOptions} */ opts) {
  if (!entry) return { error: "no-candidate" };
  if (entry.status !== "available") return { error: "not-available" };
  const target = await actorAt(entry.actorUuid);
  if (!target) return { error: "no-candidate" };
  // A monster always serves as a henchman (`hireMonster`). A character's own
  // sheet already says what kind of hireling it is, and a hire never rewrites
  // that. Only a henchman takes a slot, so only a henchman meets the limit.
  const monster = target.type === ACTOR_TYPE.monster;
  const category = monster ? "henchman" : (opts.category ?? target.system?.retainer?.category ?? "henchman");
  const { over, refusal } = category === "henchman" && !opts.skipLimit ? limitHeld(location, employer) : { over: null, refusal: null };
  return refusal ?? { target, monster, category, over };
}

/**
 * Hire a real actor standing at a place, inside an act's turn: a character is wired
 * through the core roster, a monster through the monster path. The market's row and
 * its ledger are written before the record and the bonus.
 * @param {Turn} turn
 * @param {string} specialHireId
 * @param {Actor} employer
 * @param {HireOptions} [opts]
 * @returns {Promise<Hired>}
 */
export async function hireSpecialInTurn(turn, specialHireId, employer, opts = {}) {
  const { location } = turn;
  const entry = listOf(location, "specialHires").find((s) => s.id === specialHireId);
  const read = await readSpecial(location, entry, employer, opts);
  if (read.error) return read;
  const { target, monster, category, over } = read;

  // Only a henchman's wage falls back to the ladder.
  const wage = Number(target.system?.retainer?.wage) || (category === "henchman" ? henchmanWage(adapter.getWageLevel(target)) : 0);
  const made = await turn.step("person", async () => {
    if (monster) return (await import("./monster.mjs")).hireMonster(target, employer, { ...opts });
    await retain(target, employer, { wage, category });
    return { actor: target };
  }, target.name);
  if (made?.error) return { error: made.error };
  const { actor } = made;
  await turn.save(rowChanged(location, "specialHires", specialHireId, { status: "hired" }), [hireRow(actor, employer, actor.system?.retainer?.wage ?? null)]);

  let record = null;
  if (!monster) {
    await enrich(turn, "service", actor.name, async () => {
      record = await enterKnown({ location, employer, entry, actor, category, opts });
    });
  }
  // Paid where the hire is made, coin on hand or kept there, into the hands of the new hire, whom the roster now reaches.
  await payBonus(turn, employer, opts, actor, { at: location });
  // A monster's own path has told of it already.
  if (!monster) {
    Hooks.callAll(HOOKS.HIRED, { employer, actor, location, record, candidate: null });
    Hooks.callAll(HOOKS.ROSTER_CHANGED, { employer });
  }
  return { actor, ...(over ? { over } : {}) };
}

/** What a hireling who already had a sheet enters service with: the wage's stamp, the core roster, the record and the effective loyalty. */
async function enterKnown({ location, employer, entry, actor, category, opts }) {
  if (category === "henchman") await settleHirelingWage(actor);
  if (category === "henchman") await adapter.setHiredXpShare(actor);
  try {
    await adapter.addHenchman(employer, actor.id);
  } catch (error) {
    console.warn(`${MODULE_ID} | core addHenchman failed for special hire`, error);
  }
  const record = new HenchmanRecord({
    origin: entry.origin === "found" ? "adventure" : "manual",
    locationUuid: location.uuid,
    settlementName: location.name,
    hiredTime: now(),
    terms: {
      wageBasis: category === "henchman" ? "level" : category,
      lastPaidTime: now(),
      signingBonusGp: opts.signingBonusGp ?? null,
    },
    loyalty: {
      start: startingLoyalty({ base: opts.baseLoyalty ?? hireStart().figure, elan: elanFigure(actor.name, opts.elan), bounds: adapter.loyaltyBounds(actor.type) }),
      permanents: [],
    },
    counters: { calamities: 0, levelsGainedInService: 0, startLevel: adapter.getLevel(actor) },
    special: { skipCalamityLoyalty: hasEffectFlag(employer, "skipCalamityLoyalty") },
  }).toObject();
  await actor.setFlag(MODULE_ID, FLAG_RECORD, record);
  await HenchmanRecord.logEvent(actor, {
    type: "hired",
    note: game.i18n.format("ACKS-HENCHMEN.event.hiredNote", { employer: employer.name, location: location.name }),
  });
  await adapter.setLoyalty(
    actor,
    effectiveLoyalty(record, {
      chaLoyalty: adapter.getChaMod(employer),
      baseLoyaltyBonus: sumEffectModifiers(employer, "baseLoyalty"),
    }, adapter.loyaltyBounds(actor.type)),
  );
  return record;
}

/** A hire's signing bonus, paid to the hireling as the act's step "coin"; one the purse refuses is owed and stops nothing. */
const payBonus = (turn, employer, { signingBonusGp, judge }, actor, { at = null } = {}) => enrich(turn, "coin", actor.name, async () => {
  const gp = Number(signingBonusGp) || 0;
  if (gp <= 0) return null;
  const reason = game.i18n.format("ACKS-HENCHMEN.hire.signingBonusReason", { name: actor.name });
  return (await paySigningBonus(employer, gp, reason, { to: actor, at, within: turn.location, judge: Boolean(judge) }, actor)) === 0;
});

/**
 * Put a character actor that already exists on an employer's roster, with no
 * settlement behind the hire — a henchman a player brings with them on an
 * imported sheet. The record's origin is `manual`; `loyalty` is the score the
 * henchman HAS, so the record's start is set to whatever gives that score
 * under this employer, and `morale` is written to the sheet's own morale field.
 * @param {Actor} employer
 * @param {Actor} actor a character
 * @param {{loyalty?: number|null, morale?: number|null}} [opts]
 * @returns {Promise<{actor: Actor}>}
 */
export const enrollHenchman = henchmenSets.pay.command(async (employer, actor, { loyalty = null, morale = null } = {}) => {
  await actor.update({ ownership: { ...actor.ownership, ...employerOwnership(employer) } });
  const chaLoyalty = adapter.getChaMod(employer);
  const baseLoyaltyBonus = sumEffectModifiers(employer, "baseLoyalty");
  const have = Number.isFinite(Number(loyalty)) && loyalty !== null ? Number(loyalty) : null;
  const loyaltyBounds = adapter.loyaltyBounds(actor.type);
  const start = have === null ? startingLoyalty({ base: hireStart().figure, bounds: loyaltyBounds }) : have - chaLoyalty - baseLoyaltyBonus;
  const wage = Number(actor.system?.retainer?.wage) || henchmanWage(adapter.getWageLevel(actor));
  // Core's field is emptied until the record holds the start; see `hireSpecialInTurn`.
  await adapter.setRetainer(actor, { enabled: true, loyalty: null, wage: String(wage), managerid: employer.id, category: "henchman", quantity: 1 });
  await settleHirelingWage(actor);
  await adapter.setHiredXpShare(actor);
  if (morale !== null && Number.isFinite(Number(morale))) await actor.update({ "system.details.morale": clampScore(Number(morale), adapter.moraleBounds(actor.type)) });
  await adapter.addHenchman(employer, actor.id);
  const record = new HenchmanRecord({
    origin: "manual",
    hiredTime: now(),
    terms: { wageBasis: "level", lastPaidTime: now() },
    loyalty: { start, permanents: [] },
    counters: { calamities: 0, levelsGainedInService: 0, startLevel: adapter.getLevel(actor) },
    special: { skipCalamityLoyalty: hasEffectFlag(employer, "skipCalamityLoyalty") },
  });
  await actor.setFlag(MODULE_ID, FLAG_RECORD, record.toObject());
  await adapter.setLoyalty(actor, effectiveLoyalty(record.toObject(), { chaLoyalty, baseLoyaltyBonus }, loyaltyBounds));
  Hooks.callAll(HOOKS.HIRED, { employer, actor, location: null, record: record.toObject(), candidate: null });
  Hooks.callAll(HOOKS.ROSTER_CHANGED, { employer });
  return { actor };
}, { refuse: refuseAnswer });

/**
 * Why a market row cannot be hired by an employer as it stands, or null.
 * @param {{status?: string, networkFor?: string, kind?: string, actorUuid?: string, refusals?: {result?: string}[]} | undefined} candidate
 * @param {{uuid: string | null}} employer
 * @param {boolean} [fromQueue] whether the row may be held for the queued hire now being made
 * @returns {string | null}
 */
export function rowRefusal(candidate, employer, fromQueue = false) {
  if (!candidate) return "no-candidate";
  if (candidate.status === "slandered") return "slandered";
  if (candidate.actorUuid && candidate.status === "available" && candidate.refusals?.some((r) => r.result === "refuseSlander")) return "slandered";
  if (candidate.status !== "available" && !(fromQueue && candidate.status === "reserved")) return "not-available";
  // A network find is in its holder's market and nobody else's.
  return candidate.networkFor && candidate.networkFor !== employer.uuid ? "network-find" : null;
}

/** What `rowRefusal` answers by a rule, which the Judge may pass; the rest is a row that is not there. */
const ROW_RULES = new Set(["slandered", "network-find"]);

/**
 * `rowRefusal` in the turn of a hire.
 * @param {unknown} location the market whose turn it is
 * @param {Parameters<typeof rowRefusal>[0]} candidate
 * @param {{uuid: string | null}} employer
 * @param {boolean} [fromQueue]
 * @returns {{error: string, passable?: boolean} | null}
 */
export function rowHeld(location, candidate, employer, fromQueue = false) {
  const error = rowRefusal(candidate, employer, fromQueue);
  if (!error) return null;
  return ROW_RULES.has(error) ? unlessPassed(location, { error }) : { error };
}

/** @type {(candidate: {kind?: string}) => string} What kind of hireling a market row makes. */
const categoryOf = (candidate) => (["mercenary", "specialist"].includes(candidate.kind) ? candidate.kind : "henchman");

/**
 * Whether this seat may make a hireling's actor. It is read before the create is
 * attempted: a refused create raises core's own error notice, which a hire that is
 * queued instead must not.
 */
export const mayCreate = () => game.user.can("ACTOR_CREATE");

/**
 * Hire a market row inside an act's turn: create the hireling actor, write the
 * market, then the core roster, the HenchmanRecord, the effective loyalty and the
 * signing bonus. Every refusal comes before the first write.
 * @param {Turn} turn
 * @param {string} candidateId
 * @param {Actor} employer
 * @param {HireOptions} [opts]
 * @returns {Promise<Hired>}
 */
export async function hireInTurn(turn, candidateId, employer, opts = {}) {
  const { location } = turn;
  const candidate = listOf(location, "candidates").find((c) => c.id === candidateId);
  const refusal = rowHeld(location, candidate, employer, opts.fromQueue);
  if (refusal) return refusal;

  // A mercenary officer with no level of his own begins at his rank's level (RR 171): the actor, the record's rolled level and the level gains are counted from it.
  const level = candidate.level ?? rankLevelOf(candidate.specialistType);

  const category = opts.category ?? categoryOf(candidate);

  // Payroll bills a month at a time: a wage the row states per another unit is
  // stated monthly here, and one that cannot be converted is left blank.
  const wageGp = monthlyWage(candidate.wageGp, candidate.wageUnit);

  // Limit enforcement (setting-gated) — only true henchmen consume slots.
  const { over, refusal: full } = category === "henchman" && !opts.skipLimit ? limitHeld(location, employer) : { over: null, refusal: null };
  if (full) return full;
  if (!mayCreate()) return { error: "actor-create-denied" };

  // Attributes roll once, at hire, on the imported formula (JJ 252); none imported, none rolled.
  if (candidate.attributes?.str == null) {
    const rolled = await turn.dice(`attributes ${candidateId}`, () => rollAttributes(roll));
    if (rolled) candidate.attributes = rolled;
  }

  // A mercenary officer begins where the officers' page puts it, every other
  // hire where the loyalty page does; neither read, the start is null.
  const loyaltyStart = startingLoyalty({
    base: opts.baseLoyalty ?? hireStart({ officer: Boolean(officerTitle(candidate.specialistType)) }).figure,
    elan: elanFigure(candidate.name, opts.elan),
    irrefusable: opts.irrefusable ?? null,
    bounds: adapter.loyaltyBounds(ACTOR_TYPE.character),
  });

  // A troop's or specialist's imported morale figure is the sheet's own morale
  // field, the one store; none imported, the field stays as the system leaves it.
  const moraleFigure = hiredMorale(category, candidate.troopType, location.system?.market?.compositeVariant, candidate.specialistType, peopleOf(candidate));
  const hiredMoraleField = Number.isFinite(moraleFigure) ? { morale: clampScore(moraleFigure, adapter.moraleBounds(ACTOR_TYPE.character)) } : {};

  // A henchman starts with the imported experience share on the sheet's own
  // field; none imported, the field stays as the system leaves it.
  const xpShare = category === "henchman" ? adapter.hiredXpShare() : null;
  const hiredXpField = xpShare == null ? {} : { xp: { share: xpShare } };

  // 1. Create the hireling actor with retainer fields pre-set so every guard
  //    in core addHenchman passes (actor.mjs:236-272).
  const actorData = {
    name: candidate.name || game.i18n.localize("ACKS-HENCHMEN.candidate.unnamed"),
    type: "character",
    ownership: employerOwnership(employer),
    prototypeToken: { actorLink: true },
    system: {
      retainer: {
        enabled: true,
        loyalty: null,
        wage: String(wageGp ?? ""),
        managerid: employer.id,
        category,
        quantity: candidate.quantity ?? 1,
      },
      details: {
        level: level ?? 0,
        age: candidate.age ?? undefined,
        class: hiredClassName(candidate),
        ...hiredMoraleField,
        ...hiredXpField,
      },
    },
  };
  if (candidate.attributes?.str != null) {
    actorData.system.scores = {
      str: { value: candidate.attributes.str },
      int: { value: candidate.attributes.int },
      wis: { value: candidate.attributes.wil },
      dex: { value: candidate.attributes.dex },
      con: { value: candidate.attributes.con },
      cha: { value: candidate.attributes.cha },
    };
  }
  const actor = await turn.step("person", async () => {
    try {
      return (await Actor.create(actorData)) ?? null;
    } catch (error) {
      // Nobody was made, which is a refusal: the hire can wait or be asked for again.
      console.error(`${MODULE_ID} | hireling actor creation failed`, error);
      return null;
    }
  }, actorData.name);
  if (!actor) return { error: "actor-create-denied" };

  // Commit on the market first; everything after is enrichment. See
  // docs/henchmen/DECISIONS.md, "Commit the hire before enriching it".
  await turn.save(rowChanged(location, "candidates", candidateId, { status: "hired", ...(candidate.attributes ? { attributes: candidate.attributes } : {}) }), [hireRow(actor, employer, wageGp)]);
  await enrich(turn, "service", actor.name, () => enterService({ location, employer, candidate, actor, category, level, loyaltyStart, opts }));
  await payBonus(turn, employer, opts, actor);

  // The stored record, which carries a bonus left owed after it was built.
  Hooks.callAll(HOOKS.HIRED, { employer, actor, location, record: actor.getFlag(MODULE_ID, FLAG_RECORD) ?? null, candidate });
  Hooks.callAll(HOOKS.ROSTER_CHANGED, { employer });
  void ChatMessage.create({
    content: noticeCard("hired", `${byHandLine(location.uuid)}<p>${game.i18n.format("ACKS-HENCHMEN.hire.hiredChat", { name: actor.name, employer: employer.name, wage: wageGp ?? "?" })}</p>`),
    speaker: ChatMessage.getSpeaker({ actor: employer }),
  });
  return { actor, ...(over ? { over } : {}) };
}

/** What a new hireling enters service with: the wage's stamp, the proficiency package, the core roster, hit points, the record and the effective loyalty. */
async function enterService({ location, employer, candidate, actor, category, level, loyaltyStart, opts }) {
  await settleHirelingWage(actor);

  // Grant the candidate's proficiency package (JJ 254-257) as real ability
  // items via the lib `ability-provider` contract — the items' effects then
  // feed hiring/loyalty/obedience rolls automatically. 0th henchmen key by
  // occupation; specialists map their availability type onto the package
  // labels as printed (naming glue, code by rule — incl. the book's own
  // "chirugeon" spelling). Missing provider or tables degrades to no grants.
  try {
    const provider = globalThis.acksExtras?.lib?.services?.get?.("ability-provider");
    const packs = optTable("people", "occupationPackages");
    const keys = candidate.occupation
      ? [packageKey(candidate.occupation), packageKey(String(candidate.occupation).replace(/\(.*$/, ""))]
      : (SPECIALIST_PACKAGE_KEYS[candidate.specialistType] ?? []);
    const pack = packs ? keys.map((k) => packs[k]).find(Boolean) : null;
    if (provider && pack?.length) {
      const { items, missing } = await provider.resolve(pack);
      if (items.length) await actor.createEmbeddedDocuments("Item", items);
      if (missing.length) console.warn(`${MODULE_ID} | unresolved proficiencies for ${actor.name}: ${missing.join(", ")}`);
    }
  } catch (error) {
    console.error(`${MODULE_ID} | proficiency grant failed for ${actor.name}`, error);
  }

  // 2. Core roster (reuse, not reimplement).
  try {
    await adapter.addHenchman(employer, actor.id);
  } catch (error) {
    console.warn(`${MODULE_ID} | core addHenchman failed; roster link incomplete`, error);
  }

  // Hit points (enrichment — non-fatal): a henchman of an imported class at
  // 1st level or above gets them rolled; the record keeps what was rolled or
  // what was missing.
  // A class left to the Judge has nothing to roll by until one is bound
  // (the Service panel's Pick class), and the record says so.
  let hp = null;
  if (category === "henchman" && isJudgePick(candidate)) hp = judgePickHitPoints();
  else if (category === "henchman") {
    try {
      hp = await rollHireHitPoints(actor);
    } catch (error) {
      console.error(`${MODULE_ID} | hit point roll failed for ${actor.name}`, error);
    }
  }

  // 3. Module record.
  const record = new HenchmanRecord({
    origin: opts.origin ?? "market",
    locationUuid: location.uuid,
    settlementName: location.name,
    hiredTime: now(),
    identity: {
      gender: candidate.gender ?? "",
      culture: candidate.culture ?? "",
      age: candidate.age ?? null,
      occupation: candidate.occupation ?? "",
      appearance: candidate.appearance ?? "",
    },
    rolled: {
      attributes: candidate.attributes ?? {},
      classKey: candidate.classKey ?? "",
      classRarity: candidate.classRarity ?? "",
      specialistType: candidate.specialistType ?? "",
      template: candidate.template ?? "",
      level: level ?? null,
      hpRoll: hp?.hpRoll ?? null,
      hpSteps: hp?.hpSteps ?? [],
      hpUnrolled: hp?.hpUnrolled ?? "",
      doubleD100: candidate.doubleD100 ?? [],
    },
    terms: {
      wageBasis: category === "mercenary" ? "mercenary" : category === "specialist" ? "specialist" : "level",
      signingBonusGp: opts.signingBonusGp ?? null,
      claimedEmployerLevel: claimedLevelFor(location, candidate, employer),
      lastPaidTime: now(),
    },
    loyalty: { start: loyaltyStart, permanents: [] },
    counters: { calamities: 0, levelsGainedInService: 0, startLevel: level ?? 0 },
    special: {
      skipCalamityLoyalty: hasEffectFlag(employer, "skipCalamityLoyalty"),
      noSlot: Boolean(opts.noSlot),
      irrefusableResult: opts.irrefusableOutcome ?? "",
    },
  });
  await actor.setFlag(MODULE_ID, FLAG_RECORD, record.toObject());
  await HenchmanRecord.logEvent(actor, {
    type: "hired",
    note: game.i18n.format("ACKS-HENCHMEN.event.hiredNote", { employer: employer.name, location: location.name }),
  });

  // 4. Effective loyalty (employer CHA + baseLoyalty effects) → core field so
  //    the system's own loyalty roll button shows the right score.
  const employerMods = {
    chaLoyalty: adapter.getChaMod(employer),
    baseLoyaltyBonus: sumEffectModifiers(employer, "baseLoyalty"),
  };
  await adapter.setLoyalty(actor, effectiveLoyalty(record.toObject(), employerMods, adapter.loyaltyBounds(actor.type)));
}

/** @type {(hired: Hired & {queued?: boolean}) => import("../../lib/market-acts.mjs").Answer} An act's answer to a hire: the actor by its uuid, as an answer crosses between seats. */
export const answered = ({ actor, error, ...rest }) => (error ? { ...rest, error } : { ...rest, ok: true, ...(actor ? { actorUuid: actor.uuid } : {}) });

/** What a caller may say of its hire: a player's word never lifts the limit, declares a payment or takes a row held for another. */
const optionsOf = (turn) => {
  const { judge = false, skipLimit = false, fromQueue: _held, ...plain } = turn.request.opts ?? {};
  return { ...plain, judge: turn.judge && Boolean(judge), skipLimit: turn.judge && Boolean(skipLimit) };
};

/** A hire asked for by a macro: its asker owns the place and the employer, whose coin it spends. */
const hireAct = (run, writes) => ({
  rules: henchmenSets.recruit,
  steps: [...HIRE_STEPS],
  writes: async (location, /** @type {{employerUuid: string, id: string}} */ { employerUuid, id }) => [await actorAt(employerUuid), ...(await writes(location, id))],
  yours: async (location, /** @type {{employerUuid: string}} */ { employerUuid }) => [location, await actorAt(employerUuid)],
  run: async (turn) => {
    const employer = await actorAt(turn.request.employerUuid);
    return employer ? answered(await run(turn, turn.request.id, employer, optionsOf(turn))) : { error: "no-employer" };
  },
});

/** @type {(location: unknown, id: string) => Promise<(import("../../lib/market-acts.mjs").Written | null)[]>} The actor a special hire stands for, as a list of the documents hiring them writes. */
export const specialTarget = async (location, id) => [await actorAt(listOf(location, "specialHires").find((s) => s.id === id)?.actorUuid)];

defineActs({
  "hiring.hire": { ...hireAct(hireInTurn, () => []), creates: ["Actor"] },
  "hiring.hireSpecial": hireAct(hireSpecialInTurn, specialTarget),
});

/** @type {(employer: Actor, over?: Over, passable?: boolean) => void} Say on this seat that a hire goes past the henchman limit: a refusal where the world blocks it, `passable` by a control's right click, else a warning. */
export const tellLimit = (employer, over, passable = false) => {
  const text = over ? limitReachedMessage(employer, over) : "";
  if (over) notifyGuidance(over.blocks ? "error" : "warn", passable ? reasonShown(text) : text);
};

/** @type {(entry: {actorUuid?: string, kind?: string}) => string} What a hire would make of a market row, or of the actor a special hire stands for. */
const placeOf = (entry) => {
  if (!entry.actorUuid) return categoryOf(entry);
  const actor = /** @type {{type?: string, system?: {retainer?: {category?: string}}} | null} */ (docOf(entry.actorUuid));
  return actor?.type === ACTOR_TYPE.monster ? "henchman" : (actor?.system?.retainer?.category ?? "henchman");
};

/**
 * Why an offer to somebody would be refused before its throw, as this seat reads it, or "": the rules the writer asks.
 * @param {unknown} row a market row or a special hire
 * @param {{uuid: string | null} | null} employer null where nobody is named yet
 * @returns {string}
 */
export function offerWhy(row, employer) {
  const entry = /** @type {Parameters<typeof rowRefusal>[0]} */ (row);
  const error = rowRefusal(entry, employer ?? { uuid: entry?.networkFor ?? "" });
  const said = error ? game.i18n.localize(`ACKS-HENCHMEN.hire.error.${error}`) : "";
  if (said) return ROW_RULES.has(String(error)) ? reasonShown(said) : said;
  const over = employer && entry && placeOf(entry) === "henchman" ? limitOver(/** @type {never} */ (employer)) : null;
  return over?.blocks ? reasonShown(limitReachedMessage(employer, over)) : "";
}

/** Ask for a hire and give a macro what it reads: the hired actor, or `{error}`. */
async function askHire(/** @type {string} */ act, /** @type {unknown} */ location, /** @type {unknown} */ id, /** @type {{uuid: string} | null} */ employer, /** @type {unknown} */ opts) {
  const answer = /** @type {{error?: string, over?: Over, actorUuid?: string}} */ (await pressHiring(act, location, { id, employerUuid: employer?.uuid ?? "", opts }));
  tellLimit(/** @type {never} */ (employer), answer.over);
  return answer.error ? { error: answer.error } : { actor: await actorAt(answer.actorUuid) };
}

/**
 * Hire a candidate of a market, from any seat (`hireInTurn`).
 * @param {Actor} location
 * @param {string} candidateId
 * @param {Actor} employer
 * @param {object} [opts] as `hireInTurn` takes them, `fromQueue` left out
 * @returns {Promise<{actor: Actor}|{error: string}>}
 */
export const hire = (location, candidateId, employer, opts = {}) => askHire("hire", location, candidateId, employer, opts);

/** Hire an existing actor offered at a place, from any seat (`hireSpecialInTurn`); answers as `hire` does. */
export const hireExistingActor = (location, specialHireId, employer, opts = {}) => askHire("hireSpecial", location, specialHireId, employer, opts);

/** @type {(employer: Actor) => boolean} Whether the actor holds the Bribery proficiency, which halves what a signing bonus costs. */
export const hasBribery = (employer) => abilityRank(employer, "Bribery") > 0;
