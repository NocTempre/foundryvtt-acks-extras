/* global game, ui, foundry, Roll, Hooks, ChatMessage, Actor, CONST */
/**
 * Candidate rolling and the hire pipeline. Rolled results are RECORDED here;
 * generating the people is not this feature's job (docs/ROADMAP.md § Henchmen).
 */
import { MODULE_ID, HOOKS, FLAG_RECORD } from "../constants.mjs";
import { patchCandidate } from "../rules/candidate-patch.mjs";
import { henchmanWage, hiredMorale, monthlyWage, officerTitle } from "../rules/wages.mjs";
import { optResultText } from "../rules/tables.mjs";
import { henchmenSets, refuseAnswer } from "../rules.mjs";
import { noticeCard } from "../../lib/roll-card.mjs";
import { optTable } from "../../lib/tables.mjs";
import { foldName } from "../../lib/name-match.mjs";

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
import { sumEffectModifiers, hasEffectFlag, unvaluedPowers } from "../effects.mjs";
import * as adapter from "../acks-adapter.mjs";
import { settleHirelingWage } from "../wage-figure.mjs";
import HenchmanRecord from "../data/henchman-record.mjs";
import { now } from "../time.mjs";
import { nextMonthStart } from "../../lib/world-time.mjs";
import { ACTOR_TYPE } from "../../lib/vocab.mjs";
import { abilityRank } from "../../lib/capabilities.mjs";
import { actorAt, seededId, escape as esc, ownerGrant } from "../../lib/util.mjs";
import { RARITY_TIERS } from "../config.mjs";
import { hirelingsOf } from "../../lib/actor-read.mjs";
import { rankLevelOf } from "./troop-capability.mjs";
import { appendMarketLog } from "../../location/data/market-log.mjs";
import { serializeMarketWrite } from "../../markets/engine/market-writes.mjs";
import { executeAsGM, registerHandler, senderOwns, writerElsewhere } from "../../lib/sockets.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { hireHitPoints, judgePickHitPoints } from "../rules/service.mjs";
import { elanFigure, recordCalamity } from "./events.mjs";
import { splitBulkRow, takeFromRow, tallyOutcomes } from "../rules/bulk-offer.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";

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
 * Ownership grant so the hireling is VISIBLE to whoever hired it: every
 * player who owns the employer actor becomes owner of the hireling, and an
 * employer owned through its default level passes that default on, since no
 * user key names the players who own it.
 */
export function employerOwnership(employer) {
  const OWNER = CONST.DOCUMENT_OWNERSHIP_LEVELS?.OWNER ?? 3;
  const grant = ownerGrant(employer?.ownership);
  return (employer?.ownership?.default ?? 0) >= OWNER ? { default: OWNER, ...grant } : grant;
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

/** The employer level the candidate was shown (RR 168 presented level). */
function claimedLevelFor(location, candidate, employer) {
  const postings = location.system.postings ?? [];
  const posting = postings.find(
    (p) =>
      p.status === "active"
      && p.employerUuid === employer.uuid
      && (candidate.privateToUuid ? !p.segment : p.segment === candidate.segment),
  );
  const presented = posting?.presentedLevel;
  return presented != null && presented !== adapter.getLevel(employer) ? presented : null;
}

/**
 * Update one candidate record inside a location actor. `changes` is an object
 * merged into the record, or a function of the record's current plain copy
 * that returns one; the list is replaced whole, so the read and the write both
 * run inside the market's write chain, and a function sees the record as the
 * writes before it left it. Never call it from inside a chained write.
 */
export async function updateCandidate(location, candidateId, changes) {
  return serializeMarketWrite(location, async () => {
    const candidates = (location.system.candidates ?? []).map((c) => {
      const obj = c.toObject?.() ?? foundry.utils.deepClone(c);
      return obj.id === candidateId ? foundry.utils.mergeObject(obj, typeof changes === "function" ? changes(obj) : changes) : obj;
    });
    await location.update({ "system.market.candidates": candidates });
    return candidates.find((c) => c.id === candidateId);
  });
}

function getCandidate(location, candidateId) {
  const c = (location.system.candidates ?? []).find((x) => x.id === candidateId);
  return c ? (c.toObject?.() ?? foundry.utils.deepClone(c)) : null;
}

/** Update one special-hire entry on a location actor, with `updateCandidate`'s `changes` and chain rules. */
export async function updateSpecialHire(location, specialHireId, changes) {
  return serializeMarketWrite(location, async () => {
    const entries = (location.system.specialHires ?? []).map((s) => {
      const obj = s.toObject?.() ?? foundry.utils.deepClone(s);
      return obj.id === specialHireId ? foundry.utils.mergeObject(obj, typeof changes === "function" ? changes(obj) : changes) : obj;
    });
    await location.update({ "system.market.specialHires": entries });
    return entries.find((s) => s.id === specialHireId);
  });
}

/**
 * Register a real actor as a special hire at a location. GM entries have no
 * time limit unless one is set; found recruits default to the end of the
 * current market month, the calendar month's last second (none where the
 * calendar has no month). While another client holds the market's write chain
 * the entry is built and written there (`placeSpecialAdd`); the answer is the
 * entry, or null when no GM answered or the sender owns neither the place nor
 * the actor.
 */
export async function addSpecialHire(location, actor, opts = {}) {
  // Somebody is only "for hire" where there is a market to hire them in. Exported,
  // so this guards a public entry point rather than trusting every caller: the
  // write below addresses `system.market.*`, which is genuinely null otherwise.
  if (!location?.system?.hasMarket) return null;
  if (writerElsewhere()) {
    const { origin = "gm", expiresTime = null, notes = "" } = opts;
    const answer = await executeAsGM("placeSpecialAdd", { locationUuid: location.uuid, actorUuid: actor.uuid, origin, expiresTime, notes });
    return answer?.entry ?? null;
  }
  return writeSpecialHire(location, actor, opts);
}

async function writeSpecialHire(location, actor, { origin = "gm", expiresTime = null, notes = "" } = {}) {
  const defaultExpiry = origin === "found" ? (nextMonthStart(now()) ?? 0) : 0;
  const entry = {
    id: foundry.utils.randomID(),
    actorUuid: actor.uuid,
    name: actor.name,
    img: actor.img,
    addedTime: now(),
    expiresTime: expiresTime ?? defaultExpiry,
    origin,
    status: "available",
    refusals: [],
    notes,
  };
  // The list is replaced whole, so its read sits inside the market's write chain.
  await serializeMarketWrite(location, () =>
    location.update({
      "system.market.specialHires": [...(location.system.specialHires ?? []).map((s) => s.toObject?.() ?? s), entry],
    }),
  );
  return entry;
}

/**
 * Hire an EXISTING actor (special hire): characters wire through the core
 * roster; monsters through the monster path. The record notes the origin.
 * While another client holds the market's write chain the hire runs there
 * (`placeHire`), and the answer carries the hired actor or `{error}`.
 */
export async function hireExistingActor(location, specialHireId, employer, opts = {}) {
  if (writerElsewhere()) return relayHire("special", location, specialHireId, employer, opts);
  return hireExistingActorHere(location, specialHireId, employer, opts);
}

/** `hireExistingActor` on the client that holds the write chain: it never relays. */
export const hireExistingActorHere = henchmenSets.pay.command(async (location, specialHireId, employer, opts = {}) => {
  const entry = (location.system.specialHires ?? []).find((s) => s.id === specialHireId);
  if (!entry) return { error: "no-candidate" };
  if (entry.status !== "available") return { error: "not-available" };
  const target = await actorAt(entry.actorUuid);
  if (!target) return { error: "no-candidate" };

  // A monster always serves as a henchman (`hireMonster`). A character's own
  // sheet already says what kind of hireling it is, and a hire never rewrites
  // that. Only a henchman takes a slot, so only a henchman meets the limit.
  const monster = target.type === ACTOR_TYPE.monster;
  const category = monster ? "henchman" : (opts.category ?? target.system?.retainer?.category ?? "henchman");
  if (category === "henchman" && !opts.skipLimit && !admitsHenchman(employer)) return { error: "limit" };

  let result;
  if (monster) {
    const { hireMonster } = await import("./monster.mjs");
    result = await hireMonster(target, employer, { ...opts });
  } else {
    // Visibility: the hiring player(s) become owners of their new hireling.
    await target.update({ ownership: { ...target.ownership, ...employerOwnership(employer) } });
    const loyaltyStart = startingLoyalty({
      base: opts.baseLoyalty ?? hireStart().figure,
      elan: elanFigure(target.name, opts.elan),
      bounds: adapter.loyaltyBounds(target.type),
    });
    // Only a henchman's wage falls back to the ladder.
    const wage
      = Number(target.system?.retainer?.wage) || (category === "henchman" ? henchmanWage(adapter.getWageLevel(target)) : 0);
    // Core's field is emptied here and written with the effective score only
    // once the record holds the start, so no figure of the sheet's or of an
    // earlier employer's stands in for one.
    await adapter.setRetainer(target, {
      enabled: true,
      loyalty: null,
      wage: wage ? String(wage) : "",
      managerid: employer.id,
      category,
      quantity: 1,
    });
    if (category === "henchman") await settleHirelingWage(target);
    if (category === "henchman") await adapter.setHiredXpShare(target);
    try {
      await adapter.addHenchman(employer, target.id);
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
      loyalty: { start: loyaltyStart, permanents: [] },
      counters: { calamities: 0, levelsGainedInService: 0, startLevel: adapter.getLevel(target) },
      special: { skipCalamityLoyalty: hasEffectFlag(employer, "skipCalamityLoyalty") },
    });
    await target.setFlag(MODULE_ID, FLAG_RECORD, record.toObject());
    await HenchmanRecord.logEvent(target, {
      type: "hired",
      note: game.i18n.format("ACKS-HENCHMEN.event.hiredNote", { employer: employer.name, location: location.name }),
    });
    await adapter.setLoyalty(
      target,
      effectiveLoyalty(record.toObject(), {
        chaLoyalty: adapter.getChaMod(employer),
        baseLoyaltyBonus: sumEffectModifiers(employer, "baseLoyalty"),
      }, adapter.loyaltyBounds(target.type)),
    );
    Hooks.callAll(HOOKS.HIRED, { employer, actor: target, location, record: record.toObject(), candidate: null });
    Hooks.callAll(HOOKS.ROSTER_CHANGED, { employer });
    result = { actor: target };
  }
  if (!result?.error) {
    await updateSpecialHire(location, specialHireId, { status: "hired" });
    await paySigningBonus(
      employer,
      opts.signingBonusGp,
      game.i18n.format("ACKS-HENCHMEN.hire.signingBonusReason", { name: entry.name }),
      // The bonus lands in the new hire's hands (they were just added to the
      // roster, which is the reach); a hire that made no actor pays the till.
      // It is paid where the hire is made: coin on hand, or kept there.
      { to: result?.actor ?? location, at: location, within: location, judge: Boolean(opts.judge) },
      result?.actor ?? null,
    );
  }
  return result;
}, { refuse: refuseAnswer });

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
  // Core's field is emptied until the record holds the start; see `hireExistingActor`.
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

/** The henchmen of `employer` that take a place under the limit. */
export const countedHenchmen = (employer) => hirelingsOf(employer).henchmen.filter((actor) =>
  ((actor.system?.retainer?.category ?? "") === "" || actor.system.retainer.category === "henchman") && !actor.getFlag(MODULE_ID, FLAG_RECORD)?.special?.noSlot);

/**
 * Henchman-limit check for an employer: `adapter.getRetainMax` against core
 * the henchmen the Followers tab shows (`hirelingsOf`), minus record.special.noSlot members
 * (follower companions). `max` is null where the employer has no Charisma
 * score or the world has not imported the limit's base, `why` says which
 * ("charisma" | "import", null with a figure), and such an employer is always
 * `ok`. `unvalued` names the limit powers held with no imported value.
 * @returns {{count:number, max:number|null, why:"charisma"|"import"|null, ok:boolean, unvalued: string[]}}
 */
export function checkHenchmanLimit(employer) {
  const max = adapter.getRetainMax(employer);
  const count = countedHenchmen(employer).length;
  return { count, max, why: adapter.retainGap(employer), ok: max === null || count < max, unvalued: unvaluedPowers(employer, "retainBonus") };
}

/** The over-the-limit notice for `limit`, naming any limit power that holds no imported value. */
export function limitReachedMessage(employer, limit) {
  const msg = game.i18n.format("ACKS-HENCHMEN.hire.limitReached", { name: employer.name, count: limit.count, max: limit.max });
  if (!limit.unvalued?.length) return msg;
  return `${msg} ${game.i18n.format("ACKS-HENCHMEN.hire.limitUnvalued", { powers: limit.unvalued.join(", ") })}`;
}

/**
 * Whether the world's `enforceHenchmanLimit` policy lets `employer` take one
 * more henchman. Over the limit, `warn` says so and lets the hire through, and
 * `block` says so and refuses. Every hire of a henchman asks this before it
 * writes anything.
 */
function admitsHenchman(employer) {
  const mode = game.settings.get(MODULE_ID, "enforceHenchmanLimit");
  if (mode === "off") return true;
  const limit = checkHenchmanLimit(employer);
  if (limit.ok) return true;
  const msg = limitReachedMessage(employer, limit);
  if (mode === "block") {
    notifyGuidance("error", msg);
    return false;
  }
  notifyGuidance("warn", msg);
  return true;
}

/**
 * Hire a candidate: create the hireling actor, wire it into the core roster,
 * write the HenchmanRecord, compute and store effective loyalty.
 *
 * @param {Actor} location
 * @param {string} candidateId
 * @param {Actor} employer
 * @param {object} [opts] - { elan, irrefusable, signingBonusGp, baseLoyalty,
 *                            category, origin, skipLimit, judge }
 * @returns {Promise<{actor: Actor}|{error: string}>}
 */
export async function hire(location, candidateId, employer, opts = {}) {
  if (writerElsewhere()) return relayHire("candidate", location, candidateId, employer, opts);
  return hireHere(location, candidateId, employer, opts);
}

/**
 * `hire` on the client that holds the write chain: it never relays, so the
 * relayed handler and the queued-hire sweep run it without a second round trip
 * and a hire is never made twice.
 */
export const hireHere = henchmenSets.recruit.command(async (location, candidateId, employer, opts = {}) => {
  const candidate = getCandidate(location, candidateId);
  if (!candidate) return { error: "no-candidate" };
  const okStatus = candidate.status === "available" || (opts.fromQueue && candidate.status === "reserved");
  if (!okStatus) return { error: "not-available" };
  // A network find is in its holder's market and nobody else's.
  if (candidate.networkFor && candidate.networkFor !== employer?.uuid) return { error: "not-yours" };

  // Attributes roll once, at hire, on the imported formula (JJ 252); none imported, none rolled.
  if (candidate.attributes?.str == null) {
    const rolled = await rollAttributes(roll);
    if (rolled) {
      candidate.attributes = rolled;
      await updateCandidate(location, candidateId, { attributes: rolled });
    }
  }

  // A mercenary officer with no level of his own begins at his rank's level (RR 171): the actor, the record's rolled level and the level gains are counted from it.
  const level = candidate.level ?? rankLevelOf(candidate.specialistType);

  const category = opts.category ?? (candidate.kind === "mercenary" ? "mercenary" : candidate.kind === "specialist" ? "specialist" : "henchman");

  // Payroll bills a month at a time: a wage the row states per another unit is
  // stated monthly here, and one that cannot be converted is left blank.
  const wageGp = monthlyWage(candidate.wageGp, candidate.wageUnit);

  // Limit enforcement (setting-gated) — only true henchmen consume slots.
  if (category === "henchman" && !opts.skipLimit && !admitsHenchman(employer)) return { error: "limit" };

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
  const moraleFigure = hiredMorale(category, candidate.troopType, location.system?.market?.compositeVariant, candidate.specialistType);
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
  // Actor creation needs a permission the seat may not have (player hiring
  // with no GM online and no Create Actor grant) — callers turn this error
  // into a QUEUED hire that materializes at the next GM connect. The permission
  // is read before the create is attempted: a refused create raises core's own
  // error notice and a console error, which a queued hire must not.
  if (!game.user.can("ACTOR_CREATE")) return { error: "actor-create-denied" };
  let actor = null;
  try {
    actor = await Actor.create(actorData);
  } catch {
    actor = null;
  }
  if (!actor) return { error: "actor-create-denied" };

  // Commit on the market first; everything after is enrichment. See
  // docs/henchmen/DECISIONS.md, "Commit the hire before enriching it".
  await updateCandidate(location, candidateId, { status: "hired" });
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

  // 3. Module record (enrichment — non-fatal; see the commit above).
  let record;
  try {
    record = new HenchmanRecord({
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
  } catch (error) {
    console.error(`${MODULE_ID} | hire enrichment failed for ${actor.name} (record/loyalty incomplete)`, error);
  }

  // 5. Market ledger (rollback record): who signed with whom, and when.
  try {
    const entry = { time: now(), type: "hire", note: `${actor.name} → ${employer.name} (${wageGp ?? "?"}gp)`, actorUuid: employer.uuid };
    // The log is replaced whole, so its read sits inside the market's write chain.
    await serializeMarketWrite(location, async () => {
      const log = (location.system.market?.marketLog ?? []).map((l) => l.toObject?.() ?? l);
      await location.update({ "system.market.marketLog": appendMarketLog(log, entry) });
    });
  } catch {
    /* ledger is best-effort */
  }
  await paySigningBonus(
    employer,
    opts.signingBonusGp,
    game.i18n.format("ACKS-HENCHMEN.hire.signingBonusReason", { name: actor.name }),
    { to: actor, within: location, judge: Boolean(opts.judge) },
    actor,
  );

  // The stored record, which carries a bonus left owed after it was built.
  Hooks.callAll(HOOKS.HIRED, { employer, actor, location, record: actor.getFlag(MODULE_ID, FLAG_RECORD) ?? null, candidate });
  Hooks.callAll(HOOKS.ROSTER_CHANGED, { employer });
  void ChatMessage.create({
    content: noticeCard("hired", `<p>${game.i18n.format("ACKS-HENCHMEN.hire.hiredChat", { name: actor.name, employer: employer.name, wage: wageGp ?? "?" })}</p>`),
    speaker: ChatMessage.getSpeaker({ actor: employer }),
  });
  return { actor };
}, { refuse: refuseAnswer });

/** Whether the actor holds the Bribery proficiency, which halves what a signing bonus costs. */
export const hasBribery = (employer) => abilityRank(employer, "Bribery") > 0;

/** The subject a refuse-and-slander names: the employer who made the offer. */
export const slanderSubject = (employer) => ({ scope: "character", uuid: employer.uuid });

/** One refuse-and-slander recorded against the employer who made the offer, at this place. */
export function slanderEntry(employer, npcName) {
  return {
    id: foundry.utils.randomID(),
    subject: slanderSubject(employer),
    npcName,
    time: now(),
    note: game.i18n.localize("ACKS-HENCHMEN.recruit.slanderNote"),
  };
}

/**
 * The chat line a Try again answer posts, with the words the book prints for
 * that result under it where the Judge imported them (the name and page alone
 * where not).
 */
export function tryAgainContent(employer) {
  const line = game.i18n.format("ACKS-HENCHMEN.recruit.tryAgainChat", { employer: employer.name });
  const words = optResultText("reactionToHiring", "tryAgain");
  return noticeCard("tryAgain", `<p>${line}</p>${words ? `<p>${esc(words)}</p>` : ""}`);
}

/** How long a claim waits for a rival's write to land before it reads the row again. */
const CLAIM_SETTLE_MS = 300;

/**
 * Claim a resolved roll for one application: `payload.resolutionId` is written
 * on the market row the roll answered (`payload.candidateId`, or the special
 * hire's), and the claim holds only when that id is still the one the row
 * carries after the writes settle (last claim wins, losers abort). A payload
 * with no id, or whose row is gone or already carries the id, claims nothing.
 * @param {Actor} location
 * @param {{resolutionId?: string, candidateId?: string|null, specialHireId?: string|null}} payload
 * @returns {Promise<boolean>}
 */
export async function claimResolution(location, payload) {
  const resolutionId = payload.resolutionId;
  if (!resolutionId) return false; // no claim key, nothing to guard the apply with
  const read = () => {
    const list = payload.candidateId ? location.system.candidates : location.system.specialHires;
    const id = payload.candidateId ?? payload.specialHireId;
    const entry = (list ?? []).find((e) => e.id === id);
    return entry ? (entry.toObject?.() ?? entry) : null;
  };
  const entry = read();
  if (!entry) return false;
  if (entry.lastResolutionId === resolutionId) return false; // replay of an applied roll
  const write = { lastResolutionId: resolutionId };
  if (payload.candidateId) await updateCandidate(location, payload.candidateId, write);
  else await updateSpecialHire(location, payload.specialHireId, write);
  await new Promise((r) => setTimeout(r, CLAIM_SETTLE_MS));
  return read()?.lastResolutionId === resolutionId; // last claim wins; losers abort
}

/**
 * Answer some heads of one market row: the row splits by the answers
 * (`splitBulkRow`), the heads not answered stay on it under its own id, every
 * group that answered alike becomes a row of its own, and each head that
 * refused and slandered speaks against the employer as one NPC does. The row's
 * read and both writes sit inside the market's write chain. The heads that
 * accepted come back as `split.hires` for the caller to hire; a press that
 * hires its own heads passes the refusals alone.
 * @param {Actor} location
 * @param {Actor} employer
 * @param {string} candidateId
 * @param {(string|null)[]} answers - one outcome per head answered
 * @returns {Promise<{tally: Record<string, number>, split: object}|null>} null where the row is gone or no longer on offer
 */
export async function answerRow(location, employer, candidateId, answers) {
  const applied = await serializeMarketWrite(location, async () => {
    const row = (location.system.candidates ?? []).find((c) => c.id === candidateId);
    const plain = row ? (row.toObject?.() ?? foundry.utils.deepClone(row)) : null;
    if (!plain || plain.status !== "available") return null;
    const reached = answers.slice(0, Math.max(1, Number(plain.quantity) || 1));
    const tally = tallyOutcomes(reached);
    const split = splitBulkRow(plain, tally, { employerUuid: employer.uuid, time: now(), newId: () => foundry.utils.randomID() });
    const candidates = (location.system.candidates ?? []).flatMap((c) => {
      const obj = c.toObject?.() ?? foundry.utils.deepClone(c);
      return obj.id === candidateId ? split.rows : [obj];
    });
    const update = { "system.market.candidates": candidates };
    if (split.slandered) {
      update["system.market.slander"] = [
        ...marketRows(location, "slander"),
        ...Array.from({ length: split.slandered }, () => slanderEntry(employer, plain.name ?? "")),
      ];
    }
    await location.update(update);
    return { tally, split };
  });
  if (applied?.split.slandered) Hooks.callAll(HOOKS.SLANDER_CHANGED, { location, subject: slanderSubject(employer) });
  return applied;
}

/**
 * The market's lists a sheet edits row by row, with the fields a form may set on
 * a row and a blank row to start from. Each row carries an `id`, and every op
 * and every form addresses a row by it, never by its place in the list.
 */
const ROW_LISTS = {
  slander: { fields: ["subject", "npcName", "note"], blank: () => ({ subject: { scope: "all", uuid: "" }, npcName: "", time: now(), note: "" }) },
  demographics: { fields: ["culture", "weight"], blank: () => ({ culture: "", weight: 1 }) },
  rarityOverrides: { fields: ["classKey", "rarity"], blank: () => ({ classKey: "", rarity: RARITY_TIERS[0] }) },
  classShifts: { fields: ["steps", "months", "note"], blank: () => ({ steps: 0, months: 1, since: now(), note: "" }) },
};

/**
 * A market list's rows as plain copies, each with an `id`. A row with no stored
 * id takes one derived from list and index: every seat reading one state
 * derives the same, so a form drawn before ids were stored still names its own
 * rows. Every writer of a whole list spreads these rows, so the first write
 * stores the ids the open forms show.
 * @param {Actor} location
 * @param {"slander"|"demographics"|"rarityOverrides"|"classShifts"} list
 * @returns {object[]}
 */
export function marketRows(location, list) {
  const seen = new Set();
  return [...(location.system.market?.[list] ?? [])].map((row, index) => {
    const plain = foundry.utils.deepClone(row.toObject?.() ?? row);
    let id = plain.id || seededId(`${list}|${index}`);
    if (seen.has(id)) id = seededId(`${id}|${index}`);
    seen.add(id);
    return { ...plain, id };
  });
}

/**
 * The form's rows of one list that differ from those held, as `{ id, ...the
 * fields that differ }`. A row whose id the place does not hold is dropped.
 */
export function changedMarketRows(location, list, rows) {
  const held = new Map(marketRows(location, list).map((r) => [r.id, r]));
  return Object.values(rows ?? {}).flatMap((row) => {
    const was = held.get(row?.id);
    if (!was) return [];
    const changed = ROW_LISTS[list].fields.filter((f) => f in row && !foundry.utils.equals(row[f], was[f]));
    return changed.length ? [{ id: row.id, ...Object.fromEntries(changed.map((f) => [f, row[f]])) }] : [];
  });
}

const rowFields = (list, row) => Object.fromEntries(Object.entries(row ?? {}).filter(([k]) => ROW_LISTS[list].fields.includes(k)));
const newRow = (list, row) => ({ ...ROW_LISTS[list].blank(), ...rowFields(list, row), id: foundry.utils.randomID() });
const writeList = (location, list, rows) => location.update({ [`system.market.${list}`]: rows });
const blockedOf = (location) => [...(location.system.market?.blockedClasses ?? [])];

/**
 * The market's lists a place's sheet edits by hand, each as a function of the
 * place and the op's arguments that reads the list and writes it whole; every
 * one runs inside the market's write chain. A row op names its list and is
 * ignored for a list `ROW_LISTS` does not hold; blocked classes are plain
 * strings and are addressed by value.
 */
const LIST_OPS = {
  removeSpecial: (location, { id }) =>
    location.update({
      "system.market.specialHires": (location.system.specialHires ?? []).map((s) => s.toObject?.() ?? s).filter((s) => s.id !== id),
    }),
  removeCandidate: (location, { id }) =>
    location.update({
      "system.market.candidates": (location.system.candidates ?? []).map((c) => c.toObject?.() ?? c).filter((c) => c.id !== id),
    }),
  patchCandidate,
  addCandidate: (/** @type {Actor.Stored & {system: {toObject: () => {market: {candidates: object[]}}}}} */ location, /** @type {{row: object}} */ { row }) =>
    location.update(/** @type {never} */ ({ "system.market.candidates": [...location.system.toObject().market.candidates, { ...row, id: foundry.utils.randomID() }] })),
  takeHeads: (location, { candidateId, count }) =>
    location.update({
      "system.market.candidates": (location.system.candidates ?? []).flatMap((c) => {
        const obj = c.toObject?.() ?? foundry.utils.deepClone(c);
        return obj.id === candidateId ? takeFromRow(obj, count, () => foundry.utils.randomID()).rows : [obj];
      }),
    }),
  addRow: (location, { list, row }) => {
    if (!Object.hasOwn(ROW_LISTS, list)) return undefined;
    return writeList(location, list, [...marketRows(location, list), newRow(list, row)]);
  },
  removeRow: (location, { list, id }) => {
    if (!Object.hasOwn(ROW_LISTS, list)) return undefined;
    return writeList(location, list, marketRows(location, list).filter((r) => r.id !== id));
  },
  /**
   * A sheet form's changed rows of one list, `[{ id, ...fields }]`, set over the
   * rows as the writer holds them now: a row is found by its id, a row the form
   * did not send stands, and an id the writer no longer holds is ignored.
   */
  patchRows: (location, { list, rows }) => {
    if (!Object.hasOwn(ROW_LISTS, list)) return undefined;
    const edits = new Map(Object.values(rows ?? {}).map((r) => [r?.id, r]));
    const held = marketRows(location, list);
    if (held.every((r) => !edits.has(r.id))) return undefined;
    return writeList(location, list, held.map((row) => (edits.has(row.id) ? { ...row, ...rowFields(list, edits.get(row.id)) } : row)));
  },
  /** One list replaced by `rows`, each a new row of the fields it names (a dropped table). */
  setRows: (location, { list, rows }) => {
    if (!Object.hasOwn(ROW_LISTS, list)) return undefined;
    return writeList(location, list, Object.values(rows ?? {}).map((r) => newRow(list, r)));
  },
  addBlocked: (location, { value }) => {
    const held = blockedOf(location);
    const named = String(value ?? "");
    if (!named || held.includes(named)) return undefined;
    return location.update({ "system.market.blockedClasses": [...held, named] });
  },
  changeBlocked: (location, { from, to }) => {
    const held = blockedOf(location);
    const at = held.indexOf(from);
    if (at === -1) return undefined;
    held[at] = String(to ?? "");
    return location.update({ "system.market.blockedClasses": held });
  },
  removeBlocked: (location, { value }) => {
    const held = blockedOf(location);
    const at = held.indexOf(value);
    if (at === -1) return undefined;
    held.splice(at, 1);
    return location.update({ "system.market.blockedClasses": held });
  },
};

/** The fields of a special hire a sheet's relayed edit may set: its decision time limit and its note. */
const SPECIAL_FIELDS = new Set(["expiresTime", "notes"]);

/**
 * Write one of a place's lists on the client that holds the market's write
 * chain: here, or the connected GM's client when this seat is not it. `op` is
 * a key of `LIST_OPS`, or `patchSpecial` with `{ id, changes }` limited to
 * `SPECIAL_FIELDS`. A relayed call is refused unless its sender owns the place.
 * @param {Actor} location
 * @param {string} op
 * @param {object} [args]
 * @returns {Promise<{error?: string}|undefined>}
 */
export function writePlaceList(location, op, args = {}) {
  if (writerElsewhere()) return executeAsGM("placeListWrite", { locationUuid: location.uuid, op, args });
  return runPlaceListWrite(location, op, args);
}

async function runPlaceListWrite(location, op, args, requestUserId = null) {
  if (!senderOwns(requestUserId, location)) return { error: "not-yours" };
  // A relayed edit that arrives after the market was removed would re-create it.
  if (!location.system?.market) return { error: "no-market" };
  if (op === "patchSpecial") {
    const changes = Object.fromEntries(Object.entries(args.changes ?? {}).filter(([key]) => SPECIAL_FIELDS.has(key)));
    await updateSpecialHire(location, args.id, changes);
  } else if (LIST_OPS[op]) {
    await serializeMarketWrite(location, () => LIST_OPS[op](location, args));
  } else return { error: "no-op" };
  return {};
}

registerHandler("placeListWrite", async ({ locationUuid, op, args, requestUserId }) => {
  const location = await actorAt(locationUuid);
  if (!location) return { error: "no-place" };
  return runPlaceListWrite(location, op, args, requestUserId);
});

registerHandler("placeSpecialAdd", async ({ locationUuid, actorUuid, origin, expiresTime, notes, requestUserId }) => {
  const [location, actor] = await Promise.all([actorAt(locationUuid), actorAt(actorUuid)]);
  if (!location || !actor) return { error: "no-place" };
  if (!senderOwns(requestUserId, location, actor)) return { error: "not-yours" };
  // Only the Judge's own seat places a "gm" entry; a player's is the owner's.
  const claimed = requestUserId ? (origin === "found" ? "found" : "owner") : origin;
  const entry = await writeSpecialHire(location, actor, { origin: claimed, expiresTime, notes });
  return { entry };
});

/**
 * Ask the market's writer to make a hire, and give the caller what `hire`
 * would have: the hired actor, or `{error}`. No answer reads as `no-writer`.
 */
async function relayHire(kind, location, id, employer, opts) {
  const answer = await executeAsGM("placeHire", { locationUuid: location.uuid, kind, id, employerUuid: employer?.uuid ?? "", opts });
  if (!answer) return { error: "no-writer" };
  if (answer.error) return { error: answer.error };
  return { actor: await actorAt(answer.actorUuid) };
}

registerHandler("placeHire", async ({ locationUuid, kind, id, employerUuid, opts, requestUserId }) => {
  const [location, employer] = await Promise.all([actorAt(locationUuid), actorAt(employerUuid)]);
  if (!location || !employer) return { error: "no-candidate" };
  // The hire writes the place and pays from the employer's coin: the sender owns both.
  if (!senderOwns(requestUserId, location, employer)) return { error: "not-yours" };
  // What a Judge alone may grant is read from who sent the call, never from the payload.
  const { judge, skipLimit, fromQueue, ...plain } = opts ?? {};
  const given = requestUserId ? { ...plain, judge: false } : { ...plain, judge: Boolean(judge), skipLimit, fromQueue };
  const result = kind === "special" ? await hireExistingActorHere(location, id, employer, given) : await hireHere(location, id, employer, given);
  return result?.error ? { error: result.error } : { actorUuid: result?.actor?.uuid ?? "" };
});
