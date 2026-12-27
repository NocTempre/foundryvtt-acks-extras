/* global game, ui, foundry, Actor, Hooks, ChatMessage */
/**
 * Hire a whole unit from the market as ONE lib group (skirmish scale).
 *
 * Troop rows become counted merc STACKS (per-body HP and casualties, no
 * actor-per-body), and an optional officer leads the card they land on (RR
 * 171). The card is a new company, an existing one, or a platoon card inside
 * one (`target`). An officer is a market officer hired as a lone leveled actor
 * through the full `hire()` pipeline, or a character already hired (the employer
 * in person, or one of the employer's hirelings); every kind is read by
 * `troopCapability` and written by `officerUnitFields`, so the press runs one
 * code path whoever stands in the slot. A stack's prototype is a stat block
 * made in memory that the group snapshots on `addStack`. Each head the press
 * reaches answers the Reaction to Hiring Offer first (`rollGroupHire`); the
 * writes here hire the heads that said yes. Army-scale command is not this file's.
 */
import { MODULE_ID, HOOKS } from "../constants.mjs";
import { noticeCard } from "../../lib/roll-card.mjs";
import { holdOnce } from "../../lib/hold-once.mjs";
import { drawnOnce } from "../../lib/press-safe-change.mjs";
import { GROUP_ACTOR_TYPE as GROUP_TYPE, commandByLeader, commandStatus, officerUnitFields, worldGroups } from "../../lib/group-logic.mjs";
import { billedGroups, hiredUnitsOf, rosterOf } from "./service-tree.mjs";
import { hireHere, employerOwnership, writePlaceList, answerRow, claimResolution, hasBribery, tryAgainContent } from "./hire.mjs";
import * as adapter from "../acks-adapter.mjs";
import { startingLoyalty, hireStart } from "../rules/loyalty.mjs";
import { HIRING_OUTCOMES, isHired, takeFromRow } from "../rules/bulk-offer.mjs";
import { serializeMarketWrite } from "../../markets/engine/market-writes.mjs";
import { appendMarketLog } from "../../location/data/market-log.mjs";
import { ACTOR_TYPE } from "../../lib/vocab.mjs";
import { actorAt, locOr } from "../../lib/util.mjs";
import { SLOT_VOCAB } from "../../lib/proficiency-strip.mjs";
import { executeAsGM, registerHandler, senderOwns, writerElsewhere } from "../../lib/sockets.mjs";
import { commandRungs, monthlyWage, signingBonusBonuses, signingBonusCost, typedWage, wageTroopType } from "../rules/wages.mjs";
import { leadsUnit } from "../rules/troop-capability.mjs";
import { troopCapability } from "./troop-capability.mjs";
import { hiredClassName } from "../rules/candidates.mjs";
import { CONSCRIPT_TYPE, TROOP_KINDS, printedHp, serviceFigures, serviceOfKind, troopClassName, troopKitRef, troopRow, veteranFits } from "../rules/troops.mjs";
import { byCookbookIdAsync } from "../../lib/library.mjs";
import { now } from "../time.mjs";
import { henchmenSets, refuseAnswer, refuseGroup } from "../rules.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { STOCK_HIT_DICE } from "../../lib/stock-dice.mjs";

/** Mark `count` heads of a market row hired; the rest of the row stays on the market (`takeFromRow`). The write runs on the client that holds the market's chain, and a refusal there stops the hire. */
async function takeCandidateHeads(location, candidateId, count) {
  const result = await writePlaceList(location, "takeHeads", { candidateId, count });
  if (result?.error) throw new Error(`hire group: the market refused the row (${result.error})`);
}

/** Flag on the group actor holding its pay state, `{ lastPaidTime, arrearsGp }`; a group never enters the core `henchmenList`. */
export const FLAG_GROUP_PAY = "groupPay";

const acksGroups = () => globalThis.acksExtras?.lib?.groups ?? null;

/** Longest name a new company takes, whoever typed it. */
const NAME_MAX = 80;

/** Mounted troop types, which weigh more toward the RR 169 command capacity. */
export const MOUNTED_TYPES = new Set([
  "lightCavalry", "mountedCrossbowman", "horseArcher", "mediumCavalry", "heavyCavalry",
  "cataphractCavalry", "camelArcher", "camelLancer", "warElephant", "beastRider",
]);

/** acks scores block from a candidate's rolled attributes (acks stores WIS as `.wil`). */
function scoresFromAttributes(a) {
  if (!a || a.str == null) return undefined;
  return {
    str: { value: a.str },
    int: { value: a.int },
    wis: { value: a.wil },
    dex: { value: a.dex },
    con: { value: a.con },
    cha: { value: a.cha },
  };
}

/** The per-body hit-dice die from a candidate's "1/2 HD (1d4 hp)" line, else 1d8. */
function troopHd(candidate) {
  const m = /(\d+d\d+)/i.exec(String(candidate?.hitDice ?? ""));
  return m ? m[1] : STOCK_HIT_DICE;
}

/** A troop type's name in the world's language, for its stack and the bodies drawn from it; "" for none. */
const troopName = (type) => (type ? locOr(`ACKS-HENCHMEN.troop.${type}`, type) : "");

function getCandidate(location, id) {
  return (location.system.candidates ?? []).find((c) => c.id === id) ?? null;
}

/**
 * The flags of a trained troop's body: the fighting styles, so the gear its row prints an armour class
 * and attacks with counts in full (RR 439-440). None for a conscript or a body no row is read for, who is untrained.
 * @param {object|null} row
 * @returns {object}
 */
export const troopBodyFlags = (row) => (row && row.type !== CONSCRIPT_TYPE ? { [MODULE_ID]: { styles: SLOT_VOCAB.styles.map((s) => s.token) } } : {});

/** The stat block of a troop type (`row`, its loadout A row, gives the level and class from its save cell), made in memory and never saved: the group snapshots it on addStack and mints the base its bodies need, so no actor is left over. It never passes through the system's create override, which flags a new character `isNew` and seeds it the equipment pack's coin rows that every body would carry. */
function troopPrototype(candidate, row) {
  const data = {
    name: troopName(candidate.troopType) || candidate.occupation || candidate.name || game.i18n.localize("ACKS-HENCHMEN.candidate.unnamed"),
    type: "character",
    prototypeToken: { actorLink: false },
    flags: troopBodyFlags(row),
    system: {
      details: { level: row?.level ?? candidate.level ?? 0, class: troopClassName(row) ?? hiredClassName(candidate) },
      hp: { hd: troopHd(candidate) },
    },
  };
  const scores = scoresFromAttributes(candidate.attributes);
  if (scores) data.system.scores = scores;
  return new Actor.implementation(data);
}

/**
 * Give a hired stack its row's loadout A (the bundle the rules-tables import minted for that stored row) as a
 * drawn kit. With no bundle, no import or an item missing the stack stays as bare as it was: nothing is thrown
 * and no stand-in is made.
 * @param {Actor} group
 * @param {string} stackKey
 * @param {object|null} row the stack's troop row (`troopRow`); a stack with no row stays bare
 */
export async function dressStack(group, stackKey, row) {
  if (!row?.key) return;
  try {
    const bundle = await byCookbookIdAsync("Item", troopKitRef(row.key));
    // Read when a hire needs it: the kit writer stands on lib's group documents, which a hire without a kit never loads.
    if (bundle) await (await import("../../monsters/kit-give.mjs")).giveToStack(group, stackKey, bundle, { by: "roll" });
  } catch (error) {
    console.warn(`${MODULE_ID} | a hired stack's kit was not given`, error);
  }
}

/** Is this group one of the employer's mercenary companies (a hired group of another category, a beastman band the employer pays, is not one)? */
const isCompanyOf = (employer) => (a) =>
  a?.type === GROUP_TYPE && a.system?.unit?.employerUuid === employer.uuid && a.system?.unit?.category === "mercenary";

/** The employer's first mercenary company, the card a hire goes to when none is named. */
function firstCompany(employer) {
  return game.actors.find(isCompanyOf(employer)) ?? null;
}

/**
 * The cards the Company select offers an employer: each mercenary company and
 * the platoon cards inside it (the groups its wage is read over), in reading
 * order with their depth, and the name of the officer each holds.
 * @param {Actor} employer
 * @returns {{key: string, label: string, depth: number, officerUuid: string, owned: boolean}[]} `key` is the card's uuid; `owned` is whether this seat owns the card
 */
export function companyRows(employer) {
  const rows = [];
  for (const unit of hiredUnitsOf(employer).filter(isCompanyOf(employer))) {
    const cards = billedGroups(unit);
    const seen = new Set();
    const stand = (card, depth) => {
      if (seen.has(card.uuid)) return;
      seen.add(card.uuid);
      rows.push({ key: card.uuid, label: String(card.name ?? ""), depth, officerUuid: card.system?.unit?.officerUuid ?? "", owned: Boolean(card.isOwner) });
      for (const inner of cards) if (inner !== card && inner.system?.unit?.parentGroupUuid === card.uuid) stand(inner, depth + 1);
    };
    stand(unit, 0);
  }
  return rows;
}

/** The name a new company is offered under: the employer's company, numbered from 2 where a company of that name is held. */
export function newCompanyName(employer) {
  const held = new Set(hiredUnitsOf(employer).map((a) => a.name));
  const base = game.i18n.format("ACKS-HENCHMEN.group.companyName", { name: employer.name });
  if (!held.has(base)) return base;
  for (let n = 2; ; n++) {
    const name = game.i18n.format("ACKS-HENCHMEN.group.companyNameNth", { name: employer.name, n });
    if (!held.has(name)) return name;
  }
}

/**
 * The hired human mercenaries of an employer and how many of them are veterans,
 * counted by living body over every stack of the billed groups of each of the
 * employer's mercenary companies that records a troop type (`service.type`); the
 * untrained line is no mercenary and is not counted.
 * @param {Actor} employer
 * @returns {{humans: number, veterans: number}}
 */
export function hiredHumans(employer) {
  let humans = 0;
  let veterans = 0;
  for (const unit of hiredUnitsOf(employer).filter(isCompanyOf(employer))) {
    for (const card of billedGroups(unit)) {
      for (const stack of card.system?.stacks ?? []) {
        if (!stack.service?.type || stack.service.type === CONSCRIPT_TYPE) continue;
        const n = Math.max(0, Number(stack.size?.current) || 0);
        humans += n;
        if (stack.service.veteran === true) veterans += n;
      }
    }
  }
  return { humans, veterans };
}

/** The uuids of every officer a card of the world names, so one who already leads is never offered or taken twice. */
function leadingUuids() {
  return new Set(worldGroups().map((g) => g.system?.unit?.officerUuid).filter(Boolean));
}

/**
 * Who the Officer select may offer an employer: the employer in person where
 * `troopCapability` says the employer can lead, the employer's hired characters
 * that can, and the market rows that can, each only where no card already names
 * them as its officer.
 * @param {Actor} employer
 * @param {object[]} candidates the market's available rows
 * @returns {{self: Actor|null, hired: Actor[], market: object[]}}
 */
export function officerChoices(employer, candidates) {
  const leading = leadingUuids();
  const free = (actor) => !leading.has(actor.uuid) && leadsUnit(troopCapability(actor).command);
  return {
    self: free(employer) ? employer : null,
    hired: rosterOf(employer).filter((a) => a.uuid !== employer.uuid && free(a)),
    market: (candidates ?? []).filter((c) => leadsUnit(troopCapability(c).command)),
  };
}

/** The group a card's wage is billed under: the card or its nearest ancestor that has an employer of its own, null where none does. */
export function billedRootOf(card) {
  const byUuid = new Map(worldGroups().map((g) => [g.uuid, g]));
  const seen = new Set();
  for (let at = card; at && !seen.has(at.uuid); at = byUuid.get(at.system?.unit?.parentGroupUuid)) {
    if (at.system?.unit?.employerUuid) return at;
    seen.add(at.uuid);
  }
  return null;
}

/**
 * Make a new mercenary company named `name` for the employer, its unit block written with the create, and start its wage clock. A company begins at the loyalty the starting-loyalty reads give a hire, and with none set where they are not imported.
 * @param {unknown} leader the employer's actor; null for troops no actor leads yet
 * @param {unknown} place the location's actor, or null
 * @param {unknown} name
 * @param {{loyalty?: number|null, ownership?: object}} [opts] a loyalty that stands in place of a hire's, and the owners where there is no employer
 */
export async function createCompany(leader, place, name, { loyalty: base = hireStart().figure, ownership = {} } = {}) {
  const employer = /** @type {{uuid: string, system: {details?: {level?: number}}} | null} */ (leader);
  const location = /** @type {{uuid: string} | null} */ (place);
  const loyalty = startingLoyalty({ base, bounds: adapter.loyaltyBounds(ACTOR_TYPE.character) });
  const group = await Actor.implementation.create({
    name: name || newCompanyName(employer),
    type: GROUP_TYPE,
    ownership: employer ? employerOwnership(employer) : ownership,
    system: {
      unit: {
        category: "mercenary",
        employerUuid: employer?.uuid ?? "",
        locationUuid: location?.uuid ?? "",
        // The employer commands until an officer is written over this.
        officerLevel: Number(employer?.system.details?.level) || 0,
        ...(loyalty === null ? {} : { loyalty }),
      },
    },
  });
  if (group) await group.setFlag(MODULE_ID, FLAG_GROUP_PAY, { lastPaidTime: now(), arrearsGp: 0 });
  return group;
}

/**
 * Hire troops and/or an officer from the market onto one card. While a GM is
 * connected on another client the writes are made there, once, owned as a
 * single hire is. A seat that cannot create actors with no GM connected queues
 * the press where it owns the place (`queueGroupHire`, answered `queued`), as a
 * single hire queues, and is refused (`no-writer`) before anything is written
 * where it does not. The over-command warning shows on the seat that asked,
 * whichever client made the unit.
 *
 * The troop lines of a rolled press each carry `answers`, one outcome per head
 * in head order (`rollGroupHire` makes them): only a head whose answer hires is
 * hired, and its market row answers for the rest. A line with no `answers`
 * hires every head it names, which only a Judge's seat may ask (`roll-required`
 * to any other).
 * @param {Actor} location
 * @param {Actor} employer
 * @param {object} opts
 * @param {{groupUuid: string|null, name?: string}} [opts.target] the card the troops join: an existing company or a platoon card inside one by uuid, or `groupUuid: null` for a new company of `name`; omitted, the employer's first company, else a new one
 * @param {Array<{candidateId:string, quantity?:number, kind?:"regular"|"veteran"|"elite"|"eliteMarine"}>} [opts.troops] lines of troops: several lines may name one market row and share the heads it holds; a line's kind is regular where omitted, and a Player's seat is refused elite troops and any veteran past the share (`troopRefusal`)
 * @param {{candidateId: string, answer?: string|null}|{actorUuid: string}|null} [opts.officer] a market officer to hire, or a character already hired (the employer included), who leads the card; a market officer carrying an `answer` was rolled and is hired only when the answer hires
 * @param {number} [opts.signingBonus] the reaction bonus of the signing-bonus tier the roll was made at, priced for each head hired from its own wage
 * @param {string} [opts.resolutionId] the claim key of a resolved roll: a second application of the same id hires nothing (`resolved`)
 * @returns {Promise<{group?:Actor|null, stacks:string[], officer?:Actor|null, officerError?:string, overCommand?:object, heads?:{offered:number, hired:number}, queued?:true, error?:string}>} `group` is null where nobody hired said yes, and where the press was queued
 */
export const hireAsGroup = henchmenSets.pay.command(async (location, employer, { target, troops = [], officer = null, signingBonus = null, resolutionId = null } = {}) => {
  const picks = plainPicks({ target: target ?? defaultTarget(employer), troops, officer, signingBonus, resolutionId });
  const refused = groupHireRefusal(employer, picks);
  if (refused) return { error: refused, stacks: [] };
  let result;
  if (writerElsewhere()) {
    const answer = await executeAsGM("placeHireGroup", { locationUuid: location.uuid, employerUuid: employer.uuid, ...picks });
    if (!answer) return { error: "no-writer", stacks: [] };
    if (answer.error) return { error: answer.error, stacks: [] };
    result = { group: await actorAt(answer.groupUuid), stacks: answer.stacks ?? [], officer: await actorAt(answer.officerUuid), officerError: answer.officerError, overCommand: answer.overCommand, heads: answer.heads };
  } else if (game.user.can("ACTOR_CREATE")) {
    result = await hireAsGroupHere(location, employer, picks, game.user.isGM ? null : game.user.id);
  } else if (location.isOwner) {
    result = await queueGroupHire(location, employer, picks);
  } else {
    return { error: "no-writer", stacks: [] };
  }
  if (result.overCommand) notifyGuidance("warn", game.i18n.format(result.overCommand.key, result.overCommand.data));
  return result;
}, { refuse: refuseGroup });

/** The target a call that names none takes: the employer's first company, else a new one. */
function defaultTarget(employer) {
  return { groupUuid: employer ? (firstCompany(employer)?.uuid ?? null) : null, name: "" };
}

/** Whether some client can make the hire: a GM is connected on another client, or this seat may create actors. */
const canHire = () => writerElsewhere() || game.user.can("ACTOR_CREATE");

/**
 * Everything a press reads on the asking seat before the dice are thrown: the
 * picks as plain values, whether any client can write the hire or this seat
 * can queue it on a place it owns (`no-writer` where neither), and every
 * refusal `settleHire` finds, with the troop lines planned against the market
 * as it stands. The writer settles the same again where it writes.
 * @param {Actor} location
 * @param {Actor} employer
 * @param {object} raw as `hireAsGroup` takes them
 * @returns {Promise<{error: string}|{picks: object, plan: object[], officerCandidateId: string|null}>}
 */
export const settleForRoll = henchmenSets.pay.command(async (location, employer, raw) => {
  const picks = plainPicks({ target: raw?.target ?? defaultTarget(employer), troops: raw?.troops ?? [], officer: raw?.officer ?? null });
  const refused = groupHireRefusal(employer, picks);
  if (refused) return { error: refused };
  if (!canHire() && !location.isOwner) return { error: "no-writer" };
  const settled = await settleHire(location, employer, picks, game.user.isGM ? null : game.user.id);
  if (settled.error) return { error: settled.error };
  return { picks, plan: settled.plan, officerCandidateId: settled.officerCandidateId };
}, { refuse: refuseAnswer });

/** The reason a refused hire is shown under, in the lang file's words where it has them. */
export const reasonText = (code) => locOr(`ACKS-HENCHMEN.group.error.${code}`, locOr(`ACKS-HENCHMEN.hire.error.${code}`, code));

/**
 * Tell the seat that asked what a group hire came to: the refusal, the press
 * queued until a GM connects, the officer that could not be hired, nobody
 * having said yes, or the hire with how many heads answered yes; and open the
 * company's sheet. A second application of a resolved roll (`resolved`) says
 * nothing.
 * @param {Actor} location
 * @param {object} result what `hireAsGroup` answered
 */
export function announceGroupHire(location, result) {
  const say = (level, key, data) => notifyGuidance(level, game.i18n.format(key, data));
  if (result.error === "resolved") return;
  if (result.error === "no-writer") return say("warn", "ACKS-HENCHMEN.group.noWriter");
  if (result.error === "hiring-unread") return say("warn", "ACKS-HENCHMEN.group.hiringUnread");
  if (result.error) return say("warn", "ACKS-HENCHMEN.group.hireFailed", { reason: reasonText(result.error) });
  if (result.queued) {
    say("info", "ACKS-HENCHMEN.group.queuedInfo");
    location.sheet?.render(false);
    return;
  }
  if (result.officerError) say("warn", "ACKS-HENCHMEN.group.officerFailed", { reason: reasonText(result.officerError) });
  if (!result.group) return say("info", "ACKS-HENCHMEN.group.noneHired");
  const group = result.group.name ?? "";
  if (result.heads) say("info", "ACKS-HENCHMEN.group.answeredInfo", { group, hired: result.heads.hired, offered: result.heads.offered });
  else say("info", "ACKS-HENCHMEN.group.hiredInfo", { group, stacks: result.stacks.length });
  result.group.sheet?.render(true);
  location.sheet?.render(false);
}

/** The error that stops a group hire before anything is written, else null. */
function groupHireRefusal(employer, { troops, officer }) {
  if (!acksGroups()?.addStack) return "no-lib-groups";
  if (!employer) return "no-employer";
  if (!troops.length && !officer) return "empty";
  return null;
}

/**
 * The troop lines a hire makes, each as `{candidate, count, kind, serviceType,
 * index, answers}`: the lines of one market row share the row's heads, taken in
 * the order sent, so the sum never passes what the row holds; a row that is gone,
 * no longer on offer or another employer's network find is left out. `serviceType`
 * is the wage row's type (the combined composite/longbow entry resolves to the
 * settlement's variant, which the display label does not), null for a row naming
 * no troop type. `index` is the line's place among the picks, and `answers` the
 * outcomes a roll gave its heads (cut to the heads taken), null for a line never rolled.
 * A queued press (`fromQueue`) takes its own reserved rows too.
 */
function planTroops(location, employer, troops, fromQueue = false) {
  const left = new Map();
  const plan = [];
  for (const [index, pick] of troops.entries()) {
    const candidate = getCandidate(location, pick.candidateId);
    if (!candidate || !onOffer(candidate, fromQueue)) continue;
    // a network find is in its holder's market and nobody else's
    if (candidate.networkFor && candidate.networkFor !== employer.uuid) continue;
    const held = left.has(candidate.id) ? left.get(candidate.id) : Math.max(1, Math.floor(Number(candidate.quantity ?? 1)) || 1);
    if (held < 1) continue;
    const count = Math.max(1, Math.min(Math.floor(Number(pick.quantity ?? held)) || 1, held));
    left.set(candidate.id, held - count);
    const serviceType = candidate.troopType ? wageTroopType(candidate.troopType, location.system?.market?.compositeVariant) : null;
    plan.push({ candidate, count, kind: pick.kind, serviceType, index, answers: Array.isArray(pick.answers) ? pick.answers.slice(0, count) : null });
  }
  return plan;
}

/**
 * The error that stops a plan of troop lines for a seat that is not the Judge's:
 * elite troops and elite marines are the Judge's alone (`judge-only`), a veteran
 * whose row is not read is held off (`kind-unread`), and the veterans, with this
 * hire's, may not pass the share of the employer's hired human mercenaries
 * with this hire's (`veteran-ceiling`; an unread share is no allowance). Null for a
 * Judge's seat (`requesterId` null) and for a plan with no veteran.
 */
function troopRefusal(employer, plan, requesterId) {
  if (!requesterId) return null;
  if (plan.some((line) => line.kind === "elite" || line.kind === "eliteMarine")) return "judge-only";
  const veterans = plan.filter((line) => line.kind === "veteran");
  if (!veterans.length) return null;
  if (veterans.some((line) => serviceFigures({ type: line.serviceType, ...serviceOfKind("veteran") })?.each == null)) return "kind-unread";
  const sum = (lines) => lines.reduce((n, line) => n + line.count, 0);
  const have = hiredHumans(employer);
  const fits = veteranFits({ humans: have.humans, veterans: have.veterans, addHumans: sum(plan.filter((line) => line.serviceType)), addVeterans: sum(veterans) });
  return fits === true ? null : "veteran-ceiling";
}

/**
 * Everything a hire reads before it writes anything: the card the troops join
 * (an existing one must still be there and billed under this employer, else a new
 * company is made) and the officer (who must be able to lead, free of any card,
 * and, when a market row, still on offer). Each refusal is a code; an officer who
 * is a character already hired is the employer or one of the employer's roster.
 * The troop lines are planned here too (`planTroops`) and refused for a seat that
 * may not take them (`troopRefusal`). A queued press (`fromQueue`) finds its
 * market rows reserved, and takes them as on offer.
 * @returns {Promise<{error: string}|{card: Actor|null, name: string, officerActor: Actor|null, officerCandidateId: string|null, plan: object[], fromQueue: boolean}>}
 */
async function settleHire(location, employer, { target, officer, troops }, requesterId, fromQueue = false) {
  let card = null;
  if (target.groupUuid) {
    card = await actorAt(target.groupUuid);
    if (!card || card.type !== GROUP_TYPE) return { error: "no-target" };
    const root = billedRootOf(card);
    if (!root || root.system.unit.employerUuid !== employer.uuid || root.system.unit.category !== "mercenary") return { error: "not-your-company" };
  }
  let officerActor = null;
  let officerCandidateId = null;
  if (officer?.candidateId) {
    const candidate = getCandidate(location, officer.candidateId);
    if (!candidate) return { error: "no-candidate" };
    if (!onOffer(candidate, fromQueue)) return { error: "not-available" };
    if (candidate.networkFor && candidate.networkFor !== employer.uuid) return { error: "not-yours" };
    if (!leadsUnit(troopCapability(candidate).command)) return { error: "not-an-officer" };
    officerCandidateId = candidate.id;
  } else if (officer?.actorUuid) {
    officerActor = await actorAt(officer.actorUuid);
    if (!officerActor) return { error: "no-officer" };
    if (officerActor.uuid !== employer.uuid && rosterOf(employer).every((a) => !(a.uuid === officerActor.uuid))) return { error: "not-hired" };
    if (!leadsUnit(troopCapability(officerActor).command)) return { error: "not-an-officer" };
    if (leadingUuids().has(officerActor.uuid)) return { error: "officer-leads" };
  }
  if (requesterId && !senderOwns(requesterId, ...[card, officerActor].filter(Boolean))) return { error: "not-yours" };
  const plan = planTroops(location, employer, troops, fromQueue);
  const refused = troopRefusal(employer, plan, requesterId);
  if (refused) return { error: refused };
  return { card, name: target.name, officerActor, officerCandidateId, plan, fromQueue };
}

/** Whether a market row may be hired: on offer, or held for the queued press that is now being hired (`fromQueue`). */
const onOffer = (candidate, fromQueue) => candidate.status === "available" || (fromQueue && candidate.status === "reserved");

/**
 * `hireAsGroup` on the client that makes the actors: it never relays, so the
 * relayed handler runs it without a second round trip. Settles every refusal
 * first (`settleHire`), so nothing is paid or written for a hire that is refused,
 * and holds a seat that is not the Judge's to a rolled press (`roll-required`).
 * A press carrying a claim key (`resolutionId`) is applied once: the key is
 * claimed on the press's first market row before anything is written, and a
 * second application finds it taken (`resolved`).
 * Answers the card, its stack keys, the officer, an officer that could not be
 * hired, how many heads of a rolled press said yes, and, where the unit is
 * larger than its commander can lead, the notice's key and data for the asking
 * seat to show.
 * @param {string|null} requesterId the user whose ownership of the card and the officer is checked, null for a Judge's seat
 */
const hireAsGroupHere = henchmenSets.pay.command(async (location, employer, picks, requesterId = null) => {
  // Every row hired writes the market, and a big market's sheet takes seconds to draw.
  return drawnOnce(location, () => applyPress(location, employer, picks, requesterId, writeGroupHire));
}, { refuse: refuseGroup });

/**
 * Settle a press and hand it to `write` once: the refusals, `roll-required`
 * and the claim of `hireAsGroupHere`, whichever write follows them. A queued
 * press being hired (`fromQueue`) takes its reserved rows as on offer.
 */
async function applyPress(location, employer, picks, requesterId, write, fromQueue = false) {
  const refused = groupHireRefusal(employer, picks);
  if (refused) return { error: refused, stacks: [] };
  const settled = await settleHire(location, employer, picks, requesterId, fromQueue);
  if (settled.error) return { error: settled.error, stacks: [] };
  const rolledOfficer = !settled.officerCandidateId || Object.hasOwn(picks.officer, "answer");
  if (requesterId && (settled.plan.some((line) => !line.answers) || !rolledOfficer)) return { error: "roll-required", stacks: [] };
  const id = picks.resolutionId;
  if (!id) return write(location, employer, picks, settled, requesterId);
  return holdOnce(pressesInFlight, id, { error: "resolved", stacks: [] }, async () => {
    const row = settled.plan[0]?.candidate.id ?? settled.officerCandidateId;
    if (!row || !(await claimResolution(location, { resolutionId: id, candidateId: row }))) return { error: "resolved", stacks: [] };
    return await write(location, employer, picks, settled, requesterId);
  });
}

/** The claim keys being applied on this client now, so a second delivery of one finds it taken before the market is read. */
const pressesInFlight = new Set();

/**
 * Queue a press on a place this seat owns, for a seat that cannot create
 * actors while no GM is connected: settled and claimed as a hire is, by this
 * seat's user (`applyPress`), then written as `writeQueuedPress`.
 */
function queueGroupHire(location, employer, picks) {
  return applyPress(location, employer, picks, game.user.id, writeQueuedPress);
}

/**
 * Hire a press queued on the place (`writeQueuedPress`), on a GM's client. It
 * is settled again as the user who queued it, whose ownership of the employer,
 * the card and the officer is checked as a relayed press's is, and its claim
 * key is the queue entry's own id, so a second sweep of the entry hires
 * nothing (`resolved`). An entry naming no known user is refused
 * (`no-requester`): a blank requester is the Judge's seat, which no queued
 * press speaks for.
 * @param {Actor} location
 * @param {Actor} employer
 * @param {{id: string, userId: string, press: object}} entry the `pendingHires` entry
 * @returns {Promise<object>} what `hireAsGroupHere` answers
 */
export const hireQueuedPress = henchmenSets.pay.command(async (location, employer, entry) => {
  const userId = entry.userId;
  if (!userId || !game.users.get(userId)) return { error: "no-requester", stacks: [] };
  if (!senderOwns(userId, employer)) return { error: "not-yours", stacks: [] };
  return applyPress(location, employer, plainPicks({ ...entry.press, resolutionId: entry.id }), userId, writeGroupHire, true);
}, { refuse: refuseGroup });

/** The market rows a queued press holds reserved: each troop line's and a market officer's. */
export const queuedRows = (press) => [...(press?.troops ?? []).map((line) => line?.candidateId), press?.officer?.candidateId].filter((id) => typeof id === "string" && id);

/**
 * What a settled press comes to before anything is written: each troop line's
 * heads that said yes (`accepted`, `elan`) and that refused (`refusals`), a
 * market officer's answer, how many heads a rolled press offered and hired,
 * and whether anyone stands on the card. A line never rolled answers yes for
 * every head.
 */
function readPress(picks, settled) {
  const lines = settled.plan.map((line) => {
    const answers = line.answers ?? Array.from({ length: line.count }, () => "accept");
    return {
      ...line,
      hiredAnswers: answers.filter((o) => isHired(o)),
      accepted: answers.filter((o) => o === "accept").length,
      elan: answers.filter((o) => o === "acceptElan").length,
      refusals: answers.filter((o) => o && !isHired(o)),
    };
  });
  const rolled = settled.plan.some((line) => line.answers) || (settled.officerCandidateId && Object.hasOwn(picks.officer, "answer"));
  const officerAnswer = settled.officerCandidateId ? (Object.hasOwn(picks.officer, "answer") ? picks.officer.answer : "accept") : null;
  const officerHired = isHired(officerAnswer);
  const standing = lines.reduce((n, line) => n + line.accepted + line.elan, 0);
  const offered = lines.reduce((n, line) => n + line.count, 0) + (settled.officerCandidateId ? 1 : 0);
  return {
    lines,
    officerAnswer,
    officerHired,
    heads: rolled ? { offered, hired: standing + (officerHired ? 1 : 0) } : undefined,
    stands: standing > 0 || officerHired || Boolean(settled.officerActor),
  };
}

/** Answer the heads of a press that refused on their market rows (`answerRow`), the market officer's among them, and post the Try again line where one did. */
async function answerRefusals(location, employer, { lines, officerAnswer, officerHired }, settled) {
  const refusalsOf = new Map();
  for (const line of lines) if (line.refusals.length) refusalsOf.set(line.candidate.id, [...(refusalsOf.get(line.candidate.id) ?? []), ...line.refusals]);
  if (officerAnswer && !officerHired) refusalsOf.set(settled.officerCandidateId, [officerAnswer]);
  for (const [row, outcomes] of refusalsOf) await answerRow(location, employer, row, outcomes);
  if ([...refusalsOf.values()].some((outcomes) => outcomes.includes("tryAgain"))) {
    void ChatMessage.create({ content: tryAgainContent(employer), speaker: ChatMessage.getSpeaker({ actor: employer }) });
  }
}

/**
 * The writes of a settled press queued for the next GM connect. The heads that
 * refused answer on their market rows as a hire's do (`answerRefusals`). The
 * heads that said yes, and a market officer who did, are taken from their rows
 * as reserved, and the entry naming those rows, with only their answers, is
 * appended to `pendingHires` in the same write, so no row stays reserved for an
 * entry that was never written. Nothing is queued where nobody said yes.
 * Answers `queued` and the heads.
 */
async function writeQueuedPress(location, employer, picks, settled, requesterId) {
  const press = readPress(picks, settled);
  await answerRefusals(location, employer, press, settled);
  if (!press.stands) return { group: null, stacks: [], officer: null, heads: press.heads };
  const written = await serializeMarketWrite(location, async () => {
    const candidates = (location.system.candidates ?? []).map((c) => c.toObject?.() ?? foundry.utils.deepClone(c));
    const reserve = (id, count) => {
      const at = candidates.findIndex((c) => c.id === id && c.status === "available");
      if (at === -1) return null;
      const { rows, takenId } = takeFromRow(candidates[at], count, () => foundry.utils.randomID(), "reserved");
      candidates.splice(at, 1, ...rows);
      return takenId;
    };
    const troops = [];
    for (const line of press.lines) {
      const candidateId = line.hiredAnswers.length ? reserve(line.candidate.id, line.hiredAnswers.length) : null;
      if (candidateId) troops.push({ candidateId, quantity: line.hiredAnswers.length, kind: line.kind, answers: line.hiredAnswers });
    }
    let officer = settled.officerCandidateId ? null : picks.officer;
    if (settled.officerCandidateId && press.officerHired) {
      const candidateId = reserve(settled.officerCandidateId, 1);
      if (candidateId) officer = { candidateId, answer: press.officerAnswer };
    }
    // Every row another write took meanwhile: nothing is left to queue.
    if (!troops.length && !officer) return false;
    const entry = {
      id: foundry.utils.randomID(),
      candidateId: "",
      specialHireId: "",
      employerUuid: employer.uuid,
      signingGp: 0,
      time: now(),
      result: { outcome: "", natural: 0, total: 0 },
      userId: requesterId,
      press: { target: picks.target, troops, officer, signingBonus: picks.signingBonus },
    };
    const queue = [...(location.system.pendingHires ?? []).map((p) => p.toObject?.() ?? p), entry];
    const reserved = { time: now(), type: "reserve", note: `queued hire for ${employer.name}`, actorUuid: employer.uuid };
    const log = appendMarketLog((location.system.market?.marketLog ?? []).map((l) => l.toObject?.() ?? l), reserved);
    await location.update({ "system.market.candidates": candidates, "system.market.pendingHires": queue, "system.market.marketLog": log });
    return true;
  });
  if (!written) return { error: "not-available", stacks: [] };
  void ChatMessage.create({
    content: noticeCard("reserved", `<p>${game.i18n.format("ACKS-HENCHMEN.group.queuedChat", { employer: employer.name })}</p>`),
    speaker: ChatMessage.getSpeaker({ actor: employer }),
  });
  return { queued: true, stacks: [], heads: press.heads };
}

/** The reaction bonus a roll chose, as the signing-bonus tier (1 to 3) that buys it, 0 for none or one the import does not read. */
function signingTierOf(bonus) {
  const bonuses = signingBonusBonuses();
  return bonuses ? ([1, 2, 3].find((tier) => bonuses[tier] === Number(bonus)) ?? 0) : 0;
}

/** What one head's signing bonus costs at a monthly wage: its tier's pay period of that wage, 0 where the tier or the wage is not read. */
function signingGpOf(employer, tier, wage) {
  if (!tier || !(wage > 0)) return 0;
  return signingBonusCost(tier, wage, hasBribery(employer))?.gp ?? 0;
}

/** The monthly wage a row's heads are priced a signing bonus on: what their stack bills, else the wage the row states. */
const wageOfHeads = (candidate, service) => typedWage(candidate) ?? serviceFigures(service)?.each ?? monthlyWage(candidate.wageGp, candidate.wageUnit);

/** The monthly wage a hired stack keeps as its own: the one a hand set on its row, else the row's for regular troops no table prices; null where the tables bill it. */
const keptWage = (/** @type {unknown} */ candidate, /** @type {Parameters<typeof serviceFigures>[0]} */ service, /** @type {unknown} */ kind) => {
  const { wageGp, wageUnit } = /** @type {{wageGp: number | string | null, wageUnit?: string}} */ (candidate);
  return typedWage(candidate) ?? (kind === "regular" && (serviceFigures(service)?.each ?? null) === null ? monthlyWage(wageGp, wageUnit) : null);
};

/**
 * The writes of a settled hire. Each troop line is hired for the heads whose
 * answer hires (every head of a line never rolled): an answer of élan stands as
 * a stack of its own (`service.elan`), and the rest of a row's heads, those
 * that refused and those not asked, answer through the market row
 * (`answerRow`). The card is made only once a head or an officer is to stand on
 * it, so a press every head refuses leaves no empty company. A signing bonus is
 * paid for each head hired, priced from its own wage; a stack has no hireling to
 * receive it, so the employer's coin is spent and no one is credited.
 */
async function writeGroupHire(location, employer, picks, settled, requesterId) {
  const groups = acksGroups();
  const press = readPress(picks, settled);
  const { lines, officerAnswer, officerHired, heads, stands } = press;
  const officerRow = settled.officerCandidateId ? getCandidate(location, settled.officerCandidateId) : null;

  // The card is made before any market row answers, so a card that cannot be made leaves the market and the claim's rows as they were; it is made only once a head or an officer is to stand on it.
  const group = settled.card ?? (stands ? await createCompany(employer, location, settled.name) : null);
  if (stands && !group) return { error: "group-create-denied", stacks: [] };

  // The heads that refused are answered on their market rows next, so the heads that said yes are taken from what remains of each row.
  await answerRefusals(location, employer, press, settled);

  if (!stands) return { group: null, stacks: [], officer: null, heads };

  // Troops → counted merc stacks.
  const tier = signingTierOf(picks.signingBonus);
  let signingTotal = 0;
  const stacks = [];
  for (const { candidate, kind, serviceType, accepted, elan } of lines) {
    // The row the body is read from: a veteran's own row, any other kind's regular row
    // (an elite troop or an elite marine adds to the wage and nothing else). It gives the
    // prototype its level and class and the stack its loadout A.
    const row = serviceType ? troopRow({ type: serviceType, veteran: kind === "veteran" }) : null;
    const fixedHp = printedHp(row);
    let taken = 0;
    for (const [count, withElan] of [[accepted, false], [elan, true]]) {
      if (!count) continue;
      const proto = troopPrototype(candidate, row);
      taken += count;
      const key = await groups.addStack(group, proto, { count, fixedHp });
      if (!key) continue;
      stacks.push(key);
      // Mounted weight (command capacity) and the kind's RR 166 / RR 440 base morale.
      const mounted = MOUNTED_TYPES.has(candidate.troopType);
      // An unread base is stored as null (unknown), never as a 0 that claims
      // the troop type adds nothing, and never the regular figure in a veteran's place.
      const service = { ...(serviceType ? { type: serviceType, ...serviceOfKind(kind) } : {}), ...(withElan ? { elan: true } : {}) };
      service.wageTyped = keptWage(candidate, service, kind);
      const baseMorale = serviceFigures(service)?.morale ?? null;
      await groups.patchStack(group, key, (s) => {
        if (candidate.troopType) s.template.label = troopName(candidate.troopType);
        s.service = { ...s.service, ...service };
        s.template.uuid = null;
        s.mounted = mounted;
        s.baseMorale = baseMorale;
      });
      await dressStack(group, key, row);
      signingTotal += count * signingGpOf(employer, tier, wageOfHeads(candidate, service));
    }
    if (taken) await takeCandidateHeads(location, candidate.id, taken);
  }
  if (signingTotal > 0) {
    await adapter.spendGold(employer, signingTotal, game.i18n.format("ACKS-HENCHMEN.group.signingReason", { group: group.name }), { within: location, judge: !requesterId });
  }

  // Officer: a market officer is hired as a lone leveled actor, a character already
  // hired is taken as he is, and either leads the card. The two figures cached on
  // the card are read by the same `troopCapability` and written by the same
  // `officerUnitFields` a chart's drop of any actor uses; an unread figure is null,
  // never a 0 that claims the officer adds nothing, and a level the officer does
  // not have is the employer's, who then leads in person. A card's earlier officer
  // stays hired: only the card's pointer moves.
  let officer = settled.officerActor;
  let officerError = null;
  const employerLevel = Number(employer.system?.details?.level ?? 0) || 0;
  if (settled.officerCandidateId && officerHired) {
    const signingBonusGp = signingGpOf(employer, tier, monthlyWage(officerRow?.wageGp, officerRow?.wageUnit));
    const result = await hireHere(location, settled.officerCandidateId, employer, {
      category: "specialist",
      ...(settled.fromQueue ? { fromQueue: true } : {}),
      ...(officerAnswer === "acceptElan" ? { elan: true } : {}),
      ...(signingBonusGp > 0 ? { signingBonusGp, judge: !requesterId } : {}),
    });
    officer = result?.actor ?? null;
    if (result?.error) officerError = result.error;
  }
  if (officer) {
    await group.update({ "system.unit.officerUuid": officer.uuid, ...officerUnitFields(troopCapability(officer).command, employerLevel) });
  }

  // RR 169: warn when the unit is larger than its commander can lead; the hire
  // still stands. With no ladder imported the status is null and nothing shows.
  // The bodies of every card of the unit count to their own leader, so a chart
  // started on the unit does not empty the count. The unit is the card's billed
  // root, whichever card of it took the hire.
  const fresh = game.actors.get(group.id) ?? group;
  const rungs = commandRungs();
  let overCommand = null;
  for (const { level, infantry, cavalry } of commandByLeader(billedGroups(billedRootOf(fresh) ?? fresh), { employerLevel, employerUuid: employer.uuid })) {
    const command = commandStatus({ infantry, cavalry }, level, rungs);
    if (!command?.over) continue;
    overCommand = command.rung
      ? { key: "ACKS-HENCHMEN.group.overCommand", data: { infantry, cavalry, capInfantry: command.rung.infantry, capCavalry: command.rung.cavalry } }
      : { key: "ACKS-HENCHMEN.group.overCommandRank", data: { infantry, cavalry } };
    break;
  }

  Hooks.callAll(HOOKS.ROSTER_CHANGED, { employer });
  void ChatMessage.create({
    content: noticeCard("musters", `<p>${stacks.length || !officer
      ? game.i18n.format("ACKS-HENCHMEN.group.hiredChat", { employer: employer.name, group: group.name, stacks: stacks.length, total: group.system.totalCurrent })
      : game.i18n.format("ACKS-HENCHMEN.group.ledChat", { employer: employer.name, group: group.name, officer: officer.name })}</p>`),
    speaker: ChatMessage.getSpeaker({ actor: employer }),
  });
  return { group, stacks, officer, officerError, overCommand, heads };
}

/** The outcomes a roll may give a head, as plain values: anything else is no answer (null), so the head is neither hired nor refused. */
const plainAnswers = (answers) => answers.slice(0, 1000).map((a) => (HIRING_OUTCOMES.includes(a) ? a : null));

/** The officer a call names, as a plain value: a market row to hire (with the answer a roll gave it, where it was rolled) or an actor's uuid, else null. */
function plainOfficer(officer) {
  if (typeof officer?.candidateId === "string" && officer.candidateId) {
    return { candidateId: officer.candidateId, ...(Object.hasOwn(officer, "answer") ? { answer: HIRING_OUTCOMES.includes(officer.answer) ? officer.answer : null } : {}) };
  }
  if (typeof officer?.actorUuid === "string" && officer.actorUuid) return { actorUuid: officer.actorUuid };
  return null;
}

/** The picks a call carries, as plain values: the payload's shape is never trusted, and a name is trimmed and held to a length. */
function plainPicks({ target, troops, officer, signingBonus = null, resolutionId = null }) {
  const name = typeof target?.name === "string" ? target.name.trim().slice(0, NAME_MAX) : "";
  return {
    target: { groupUuid: typeof target?.groupUuid === "string" && target.groupUuid ? target.groupUuid : null, name },
    troops: (Array.isArray(troops) ? troops : [])
      .filter((p) => p && typeof p.candidateId === "string")
      .map((p) => ({
        candidateId: p.candidateId,
        quantity: p.quantity == null ? null : Math.floor(Number(p.quantity)) || 1,
        kind: TROOP_KINDS.includes(p.kind) ? p.kind : "regular",
        ...(Array.isArray(p.answers) ? { answers: plainAnswers(p.answers) } : {}),
      })),
    officer: plainOfficer(officer),
    signingBonus: Number.isFinite(Number(signingBonus)) ? Number(signingBonus) : 0,
    resolutionId: typeof resolutionId === "string" && resolutionId ? resolutionId : null,
  };
}

// The relayed group hire, on the GM's client. A relayed press is a rolled one
// (`roll-required`), so like a relayed offer to one hireling it asks that the sender own
// the employer, whose coin is spent and whose owners own the unit, and not the place; the
// card the troops join and the officer actor taken are checked once they resolve (`settleHire`).
registerHandler("placeHireGroup", async ({ locationUuid, employerUuid, requestUserId, ...raw }) => {
  const [location, employer] = await Promise.all([actorAt(locationUuid), actorAt(employerUuid)]);
  if (!location || !employer) return { error: "no-candidate" };
  if (!senderOwns(requestUserId, employer)) return { error: "not-yours" };
  const result = await hireAsGroupHere(location, employer, plainPicks(raw), requestUserId ?? null);
  if (result.error) return { error: result.error };
  return { groupUuid: result.group?.uuid ?? "", stacks: result.stacks, officerUuid: result.officer?.uuid ?? "", officerError: result.officerError ?? undefined, overCommand: result.overCommand, heads: result.heads };
});
