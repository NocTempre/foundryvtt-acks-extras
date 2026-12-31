/* global game, ui, foundry, Actor, Hooks, ChatMessage */
/**
 * Hire a whole unit from the market as ONE lib group (skirmish scale).
 *
 * Troop rows become counted merc STACKS (per-body HP and casualties, no
 * actor-per-body), and an optional officer leads the card they land on (RR
 * 171). The card is a new company, an existing one, or a platoon card inside
 * one (`target`). An officer is a market officer hired as a lone leveled actor
 * in the same turn (`hireInTurn`), or a character already hired (the employer
 * in person, or one of the employer's hirelings); every kind is read by
 * `troopCapability` and written by `officerUnitFields`, so the press runs one
 * code path whoever stands in the slot. A stack's prototype is a stat block
 * made in memory that the group snapshots on `addStack`. Each head the press
 * reaches answers the Reaction to Hiring Offer first (`rollGroupHire`); the
 * writes here hire the heads that said yes. Army-scale command is not this file's.
 */
import { MODULE_ID, HOOKS, FLAG_GROUP_PAY } from "../constants.mjs";
import { noticeCard } from "../../lib/roll-card.mjs";
import { drawnOnce } from "../../lib/press-safe-change.mjs";
import { GROUP_ACTOR_TYPE as GROUP_TYPE, commandByLeader, commandStatus, officerUnitFields, worldGroups } from "../../lib/group-logic.mjs";
import { billedGroups, hiredUnitsOf, rosterOf } from "./service-tree.mjs";
import { listOf, marketChanges, queued, slandered, tookAnswer } from "./market-lists.mjs";
import { pressHiring, writerWords } from "./hiring-press.mjs";
import { hireInTurn, hasBribery, mayCreate, rowHeld, rowRefusal } from "./hire.mjs";
import { afterAnswers, answerRows, takeHeads } from "./offer-rows.mjs";
import { employerOwnership } from "./hire-limits.mjs";
import * as adapter from "../acks-adapter.mjs";
import { startingLoyalty, hireStart } from "../rules/loyalty.mjs";
import { HIRING_OUTCOMES, isHired } from "../rules/bulk-offer.mjs";
import { ACTOR_TYPE } from "../../lib/vocab.mjs";
import { actorAt, locOr } from "../../lib/util.mjs";
import { SLOT_VOCAB } from "../../lib/proficiency-strip.mjs";
import { gmReachable, senderOwns } from "../../lib/sockets.mjs";
import { byHandLine, reasonShown } from "../../lib/greyed.mjs";
import { defineActs } from "../../lib/market-acts.mjs";
import { unlessPassed } from "../../lib/market-queue.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { commandRungs, monthlyWage, signingBonusBonuses, signingBonusCost, typedWage, wageTroopType } from "../rules/wages.mjs";
import { leadsUnit } from "../rules/troop-capability.mjs";
import { troopCapability } from "./troop-capability.mjs";
import { hiredClassName } from "../rules/candidates.mjs";
import { CONSCRIPT_TYPE, TROOP_KINDS, peopleOf, printedHp, serviceFigures, serviceOfKind, troopClassName, troopKitRef, troopRow, veteranFits } from "../rules/troops.mjs";
import { byCookbookIdAsync } from "../../lib/library.mjs";
import { HUMAN, peopleKept } from "../../lib/peoples.mjs";
import { troopCreature } from "./troop-creature.mjs";
import { troopTitle } from "../spec-label.mjs";
import { now } from "../time.mjs";
import { henchmenSets, refuseAnswer, refuseGroup } from "../rules.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { STOCK_HIT_DICE } from "../../lib/stock-dice.mjs";

const acksGroups = () => globalThis.acksExtras?.lib?.groups ?? null;

/**
 * @typedef {import("./market-lists.mjs").Row & {quantity?: number, troopType?: string, name?: string, level?: number, wageGp?: number, wageUnit?: string}} Candidate
 * @typedef {{type?: string, elan?: boolean, wageTyped?: number | null}} Service what a stack is billed by
 * @typedef {{candidate: Candidate, count: number, kind: string, serviceType: string | null, index: number, answers: string[] | null}} Line
 * @typedef {Line & {hiredAnswers: string[], refusals: string[], stacks: {count: number, service: Service}[]}} AnsweredLine
 * @typedef {{lines: AnsweredLine[], officerAnswer: string | null, officerHired: boolean, heads?: {offered: number, hired: number}, stands: boolean}} Press
 * @typedef {{target: {groupUuid: string | null, name: string}, troops: object[], officer: {candidateId?: string, actorUuid?: string, answer?: string | null} | null, signingBonus: number, resolutionId: string | null}} Picks
 * @typedef {{card: Awaited<ReturnType<typeof createCompany>>, name: string, officerActor: Actor | null, officerCandidateId: string | null, plan: Line[], fromQueue: boolean}} Settled
 * @typedef {{turn: import("../../lib/market-acts.mjs").Turn, location: Actor, employer: Actor, picks: Picks, settled: Settled, press: Press, bonus: {troops: number, officer: number}, requesterId: string | null}} Job a settled press on its way to the market
 */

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
 * @param {ReturnType<typeof troopRow>} row the stack's troop row (`troopRow`); a stack with no row stays bare
 */
export async function dressStack(group, stackKey, row) {
  if (!row?.key) return;
  try {
    const bundle = await byCookbookIdAsync("Item", troopKitRef(row.key, row.people));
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
      for (const { service, size } of /** @type {{service?: Service, size?: {current?: number}}[]} */ (card.system?.stacks ?? [])) {
        if (!service?.type || service.type === CONSCRIPT_TYPE || peopleOf(service) !== HUMAN) continue;
        const n = Math.max(0, Number(size?.current) || 0);
        humans += n;
        if (service.veteran === true) veterans += n;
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
  return group ?? null;
}

/**
 * Hire troops and/or an officer from the market onto one card, from any seat: one
 * act, "hiring.group". A seat that cannot create actors with no GM connected queues
 * the press where it owns the place (answered `queued`), as a single hire queues.
 * The over-command warning shows on the seat that asked, whichever client made the
 * unit.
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
 * @param {string} [opts.resolutionId] the press's key, that of its roll: a second application of the same id hires nothing
 * @returns {Promise<{group?:Actor|null, stacks:string[], officer?:Actor|null, officerError?:string, overCommand?:object, heads?:{offered:number, hired:number}, queued?:true, error?:string}>} `group` is null where nobody hired said yes, and where the press was queued
 */
export const hireAsGroup = henchmenSets.pay.command(async (location, employer, { target, troops = [], officer = null, signingBonus = null, resolutionId = null, passes = false } = {}) => {
  const picks = plainPicks({ target: target ?? defaultTarget(employer), troops, officer, signingBonus, resolutionId, passes });
  const refused = groupHireRefusal(employer, picks);
  if (refused) return { error: refused, stacks: [] };
  const answer = await pressHiring("group", location, { ...picks, employerUuid: employer.uuid });
  if (answer.error) return { ...answer, stacks: [] };
  const { groupUuid, officerUuid, ...told } = answer;
  const result = { ...told, group: await actorAt(groupUuid), officer: await actorAt(officerUuid) };
  const over = /** @type {{key: string, data: Record<string, string>} | undefined} */ (result.overCommand);
  if (over) notifyGuidance("warn", game.i18n.format(over.key, over.data));
  return result;
}, { refuse: refuseGroup });

/** The target a call that names none takes: the employer's first company, else a new one. */
function defaultTarget(employer) {
  return { groupUuid: employer ? (firstCompany(employer)?.uuid ?? null) : null, name: "" };
}

/**
 * Everything a press reads on the asking seat before the dice are thrown: the
 * picks as plain values, whether any client can write the hire (`no-writer`
 * where none can, which this seat has been told), and every refusal `settleHire` finds, with the troop lines planned against the market
 * as it stands. The writer settles the same again where it writes.
 * @param {Actor} location
 * @param {Actor} employer
 * @param {object} raw as `hireAsGroup` takes them
 * @returns {Promise<{error: string}|{picks: object, plan: object[], officerCandidateId: string|null}>}
 */
export const settleForRoll = henchmenSets.pay.command(async (location, employer, raw) => {
  const picks = plainPicks({ target: raw?.target ?? defaultTarget(employer), troops: raw?.troops ?? [], officer: raw?.officer ?? null, passes: raw.passes });
  const refused = groupHireRefusal(employer, picks);
  if (refused) return { error: refused };
  if (!location.isOwner && !gmReachable()) return { error: "no-writer" };
  const settled = await settleHire(location, employer, picks, game.user.isGM ? null : game.user.id, { pass: (rule) => (picks.passes && game.user.isGM ? null : { ...rule, passable: true }) });
  if (settled.error) return settled;
  return { picks, plan: settled.plan, officerCandidateId: settled.officerCandidateId };
}, { refuse: refuseAnswer });

/** @type {(code: string) => string} The reason a refused hire is shown under, in the lang file's words where it has them. */
export const reasonText = (code) => writerWords(code) ?? locOr(`ACKS-HENCHMEN.group.error.${code}`, locOr(`ACKS-HENCHMEN.hire.error.${code}`, code));

/**
 * Tell the seat that asked what a group hire came to: the refusal, the press
 * queued until a GM connects, the officer that could not be hired, nobody
 * having said yes, or the hire with how many heads answered yes; and open the
 * company's sheet. A press with no GM to write it was told so already.
 * @param {Actor} location
 * @param {object} result what `hireAsGroup` answered
 */
export function announceGroupHire(location, result) {
  const say = (/** @type {"info" | "warn" | "error"} */ level, /** @type {string} */ key, /** @type {Record<string, string>} */ data) => notifyGuidance(level, game.i18n.format(key, data));
  if (result.error === "no-writer") return;
  if (result.error === "bonus-short") return say("warn", "ACKS-HENCHMEN.group.bonusShort", { name: result.payer, gp: gpText(result.gp) });
  const words = result.error ? writerWords(result.error) : null;
  if (words) {
    notifyGuidance("warn", words);
    return;
  }
  if (result.error === "hiring-unread") return say("warn", "ACKS-HENCHMEN.group.hiringUnread");
  if (result.error) return say("warn", "ACKS-HENCHMEN.group.hireFailed", { reason: result.passable ? reasonShown(reasonText(result.error)) : reasonText(result.error) });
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
    if (rowRefusal(candidate, employer, fromQueue)) continue;
    const { troopType, people } = /** @type {{troopType?: string, people?: string}} */ (candidate);
    const held = left.has(candidate.id) ? left.get(candidate.id) : Math.max(1, Math.floor(Number(candidate.quantity ?? 1)) || 1);
    if (held < 1) continue;
    const count = Math.max(1, Math.min(Math.floor(Number(pick.quantity ?? held)) || 1, held));
    left.set(candidate.id, held - count);
    const serviceType = troopType ? wageTroopType(troopType, /** @type {string | undefined} */ (location.system?.market?.compositeVariant), peopleOf({ people })) : null;
    plan.push({ candidate, count, kind: pick.kind, serviceType, index, answers: Array.isArray(pick.answers) ? pick.answers.slice(0, count) : null });
  }
  return plan;
}

/** @typedef {import("../rules/troops.mjs").Service} Service */
/** @typedef {{candidate: {people?: string}, count: number, kind: string, serviceType: string | null}} TroopLine */

/**
 * The error that stops a plan of troop lines for a seat that is not the Judge's:
 * elite troops and elite marines are the Judge's alone (`judge-only`), a veteran
 * whose row is not read is held off (`kind-unread`), and the veterans, with this
 * hire's, may not pass the share of the employer's hired human mercenaries
 * with this hire's (`veteran-ceiling`; an unread share is no allowance). A Judge's
 * seat (`requesterId` null) is held to a share that is read, and to nothing else.
 * @param {Actor} employer
 * @param {TroopLine[]} plan
 * @param {string | null} requesterId
 */
function troopRefusal(employer, plan, requesterId) {
  if (requesterId && plan.some((line) => line.kind === "elite" || line.kind === "eliteMarine")) return "judge-only";
  const isHuman = (/** @type {TroopLine} */ { candidate }) => peopleOf(candidate) === HUMAN;
  const veterans = plan.filter((line) => line.kind === "veteran");
  if (veterans.length === 0) return null;
  if (requesterId && veterans.some((line) => serviceFigures({ type: line.serviceType ?? "", people: line.candidate.people, ...serviceOfKind("veteran") })?.each == null)) return "kind-unread";
  // The share is of humans alone: every dwarf and elf is a veteran (RR 430).
  if (!veterans.some(isHuman)) return null;
  const sum = (/** @type {TroopLine[]} */ lines) => lines.reduce((n, line) => n + line.count, 0);
  const have = hiredHumans(employer);
  const fits = veteranFits({ humans: have.humans, veterans: have.veterans, addHumans: sum(plan.filter((line) => line.serviceType && isHuman(line))), addVeterans: sum(veterans.filter(isHuman)) });
  return fits === true || (fits === null && !requesterId) ? null : "veteran-ceiling";
}

/**
 * Everything a hire reads before it writes anything: the card the troops join
 * (an existing one must still be there and billed under this employer, else a new
 * company is made) and the officer (who must be able to lead, free of any card,
 * and, when a market row, still on offer). Each refusal is a code; an officer who
 * is a character already hired is the employer or one of the employer's roster.
 * The troop lines are planned here too (`planTroops`) and refused for a seat that
 * may not take them (`troopRefusal`). A queued press (`fromQueue`) finds its
 * market rows reserved, and takes them as on offer. `pass` answers a rule's refusal,
 * or null where the Judge's press goes past it.
 * @param {Actor} location
 * @param {Actor} employer
 * @param {Picks} picks
 * @param {string | null} requesterId
 * @param {{fromQueue?: boolean, pass: (rule: {error: string}) => {error: string, passable?: boolean} | null}} how
 * @returns {Promise<{error: string, passable?: boolean}|Settled>}
 */
async function settleHire(location, employer, { target, officer, troops }, requesterId, { fromQueue = false, pass }) {
  let card = null;
  if (target.groupUuid) {
    card = await actorAt(target.groupUuid);
    if (card?.type !== GROUP_TYPE) return { error: "no-target" };
    const root = billedRootOf(card);
    if (root?.system.unit.employerUuid !== employer.uuid || root.system.unit.category !== "mercenary") return { error: "not-your-company" };
  }
  let officerActor = null;
  let officerCandidateId = null;
  if (officer?.candidateId) {
    const candidate = getCandidate(location, officer.candidateId);
    const refusal = rowHeld(location, candidate, employer, fromQueue);
    if (refusal) return refusal;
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
  const rule = troopRefusal(employer, plan, requesterId);
  const refused = rule ? pass({ error: rule }) : null;
  if (refused) return refused;
  return { card, name: target.name, officerActor, officerCandidateId, plan, fromQueue };
}

/**
 * Settle a press and write it, inside an act's turn: every refusal first
 * (`settleHire`), so nothing is paid or written for a press that is refused, a
 * seat that is not the Judge's held to a rolled press (`roll-required`), and the
 * bonus of those who said yes against the employer's coin (`bonus-short`). A seat
 * that cannot create actors queues it.
 * @param {import("../../lib/market-acts.mjs").Turn} turn
 * @param {Actor|null} employer
 * @param {unknown} raw the picks as `hireAsGroup` takes them
 * @param {string|null} requesterId the user whose ownership of the card and the officer is checked, null for a Judge's seat
 * @param {boolean} [fromQueue] whether the press was queued, and takes its reserved rows as on offer
 * @returns {Promise<import("../../lib/market-acts.mjs").Answer>} `groupUuid`, `stacks`, `officerUuid`, `officerError`, `overCommand`, `heads` and `queued`, as `hireAsGroup` reads them
 */
export async function pressInTurn(turn, employer, raw, requesterId, fromQueue = false) {
  const location = /** @type {Actor} */ (/** @type {unknown} */ (turn.location));
  const picks = plainPicks(raw);
  const refused = groupHireRefusal(employer, picks);
  if (refused) return { error: refused };
  if (tookAnswer(location, turn.request.resolutionId)) return { error: "duplicate" };
  const settled = await settleHire(location, employer, picks, requesterId, { fromQueue, pass: (rule) => unlessPassed(location, rule) });
  if (settled.error) return settled;
  const rolledOfficer = !settled.officerCandidateId || Object.hasOwn(picks.officer, "answer");
  if (requesterId && (settled.plan.some((line) => !line.answers) || !rolledOfficer)) return { error: "roll-required" };
  const press = readPress(picks, settled);
  const bonus = bonusOf(location, employer, picks, settled, press);
  const gp = bonus.troops + bonus.officer;
  if (gp > 0 && Math.round(adapter.getGold(employer, { within: location }) * 100) < Math.round(gp * 100)) return { error: "bonus-short", payer: employer.name, gp };
  const job = { turn, location, employer, picks, settled, press, bonus, requesterId };
  // Every row hired writes the market, and a big market's sheet takes seconds to draw.
  return drawnOnce(location, () => (mayCreate() ? writeGroupHire(job) : writeQueuedPress(job)));
}

defineActs({
  // A press is a rolled one or the Judge's own, so like an offer to one hireling it asks that its sender own
  // the employer, whose coin is spent and whose owners own the unit, and not the place.
  "hiring.group": {
    rules: henchmenSets.recruit,
    steps: ["coin", "company", "market", "troops"],
    writes: (_location, /** @type {{employerUuid: string, target?: {groupUuid?: string}, officer?: {actorUuid?: string}}} */ { employerUuid, target, officer }) => Promise.all([employerUuid, target?.groupUuid, officer?.actorUuid].map(actorAt)),
    run: async (turn) => pressInTurn(turn, await actorAt(turn.request.employerUuid), turn.request, turn.request.requestUserId ?? null),
  },
});

/** @type {(press: unknown) => string[]} The market rows a queued press holds reserved: each troop line's and a market officer's. */
export const queuedRows = (press) => [...(press?.troops ?? []).map((line) => line?.candidateId), press?.officer?.candidateId].filter((id) => typeof id === "string" && id);

/**
 * What a settled press comes to before anything is written: each troop line's
 * heads that said yes (`accepted`, `elan`) and that refused (`refusals`), a
 * market officer's answer, how many heads a rolled press offered and hired,
 * and whether anyone stands on the card. A line never rolled answers yes for
 * every head.
 * @param {Picks} picks
 * @param {Settled} settled
 * @returns {Press}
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
    lines: lines.map((line) => ({ ...line, stacks: stacksOf(line) })),
    officerAnswer,
    officerHired,
    heads: rolled ? { offered, hired: standing + (officerHired ? 1 : 0) } : undefined,
    stands: standing > 0 || officerHired || Boolean(settled.officerActor),
  };
}

/**
 * The stacks a line's heads stand in: those who said yes, and those who said it with élan apart, each with the service it is billed by.
 * @param {Line & {accepted: number, elan: number}} line
 * @returns {{count: number, service: Service}[]}
 */
function stacksOf({ candidate, serviceType, kind, accepted, elan }) {
  return [[accepted, false], [elan, true]].filter(([count]) => count).map((/** @type {[number, boolean]} */ [count, withElan]) => {
    /** @type {Service} */
    const service = { ...(serviceType ? { type: serviceType, ...serviceOfKind(kind), ...peopleKept(peopleOf(candidate)) } : {}), ...(withElan ? { elan: true } : {}) };
    service.wageTyped = keptWage(candidate, service, kind);
    return { count, service };
  });
}

/**
 * The market as a press's refusals leave it, the market officer's among them (`answerRows`).
 * @param {Job} job
 */
function refusalsOf({ turn, location, employer, settled, press: { lines, officerAnswer, officerHired } }) {
  /** @type {Map<string, (string | null)[]>} */
  const answers = new Map();
  for (const { candidate, refusals } of lines) if (refusals.length) answers.set(candidate.id, [...(answers.get(candidate.id) ?? []), ...refusals]);
  if (settled.officerCandidateId && officerAnswer && !officerHired) answers.set(settled.officerCandidateId, [officerAnswer]);
  return answerRows(listOf(location, "candidates"), employer, answers, turn.request.resolutionId);
}

/** @type {(lines: AnsweredLine[]) => {id: string, count: number}[]} The heads a press's lines hire, by market row. */
const takesOf = (lines) => lines.filter(({ hiredAnswers }) => hiredAnswers.length).map(({ candidate, hiredAnswers }) => ({ id: candidate.id, count: hiredAnswers.length }));

/**
 * The one write of a press queued for the next GM connect: the heads that
 * refused answer on their market rows, the heads that said yes, and a market
 * officer who did, are reserved on rows of their own, and the entry naming those
 * rows, with only their answers, joins `pendingHires`. Nothing is queued where
 * nobody said yes.
 * @param {Job} job
 * @returns {Promise<import("../../lib/market-acts.mjs").Answer>}
 */
async function writeQueuedPress(job) {
  const { turn, location, employer, picks, settled, press, requesterId } = job;
  const refusals = refusalsOf(job);
  if (!press.stands) {
    await turn.save({ ...marketChanges({ candidates: refusals.rows }), ...slandered(location, refusals.lines) });
    afterAnswers(location, employer, refusals);
    return { ok: true, stacks: [], heads: press.heads };
  }
  const hiring = press.lines.filter(({ hiredAnswers }) => hiredAnswers.length);
  const officerId = press.officerHired ? settled.officerCandidateId : null;
  const { rows, taken } = takeHeads(refusals.rows, [...takesOf(hiring), ...(officerId ? [{ id: officerId, count: 1 }] : [])], "reserved");
  const named = settled.officerCandidateId ? null : picks.officer;
  const { changes, row } = queued(location, employer, [{
    id: foundry.utils.randomID(),
    candidateId: "",
    specialHireId: "",
    employerUuid: employer.uuid,
    signingGp: 0,
    time: now(),
    result: { outcome: "", natural: 0, total: 0 },
    userId: requesterId,
    press: {
      target: picks.target,
      troops: hiring.map(({ hiredAnswers, kind }, at) => ({ candidateId: taken[at], quantity: hiredAnswers.length, kind, answers: hiredAnswers })),
      officer: officerId ? { candidateId: taken.at(-1), answer: press.officerAnswer } : named,
      signingBonus: picks.signingBonus,
    },
  }]);
  await turn.save({ ...marketChanges({ candidates: rows }), ...slandered(location, refusals.lines), ...changes }, [row]);
  afterAnswers(location, employer, refusals);
  void ChatMessage.create({
    content: noticeCard("reserved", `<p>${game.i18n.format("ACKS-HENCHMEN.group.queuedChat", { employer: employer.name })}</p>`),
    speaker: ChatMessage.getSpeaker({ actor: employer }),
  });
  return { ok: true, queued: true, stacks: [], heads: press.heads };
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
const wageOfHeads = (/** @type {Candidate} */ candidate, /** @type {Parameters<typeof serviceFigures>[0]} */ service) => typedWage(candidate) ?? serviceFigures(service)?.each ?? monthlyWage(candidate.wageGp, candidate.wageUnit);

/** The monthly wage a hired stack keeps as its own: the one a hand set on its row, else the row's for regular troops no table prices; null where the tables bill it. */
const keptWage = (/** @type {unknown} */ candidate, /** @type {Parameters<typeof serviceFigures>[0]} */ service, /** @type {unknown} */ kind) => {
  const { wageGp, wageUnit } = /** @type {{wageGp: number | string | null, wageUnit?: string}} */ (candidate);
  return typedWage(candidate) ?? (kind === "regular" && (serviceFigures(service)?.each ?? null) === null ? monthlyWage(wageGp, wageUnit) : null);
};

/**
 * What a press's signing bonus comes to, each head hired priced from its own wage: the troops' part and the market officer's.
 * @param {Actor} location
 * @param {Actor} employer
 * @param {Picks} picks
 * @param {Settled} settled
 * @param {Press} press
 */
function bonusOf(location, employer, picks, settled, press) {
  const tier = signingTierOf(picks.signingBonus);
  const officer = press.officerHired ? getCandidate(location, settled.officerCandidateId) : null;
  return {
    troops: press.lines.reduce((sum, { candidate, stacks }) => sum + stacks.reduce((n, { count, service }) => n + count * signingGpOf(employer, tier, wageOfHeads(candidate, service)), 0), 0),
    officer: officer ? signingGpOf(employer, tier, monthlyWage(officer.wageGp, officer.wageUnit)) : 0,
  };
}

/**
 * The writes of a settled hire. The troops' bonus is paid before anyone joins: a
 * stack has no hireling to receive it, so the employer's coin is spent and no one
 * is credited. The card is made only once a head or an officer is to stand on it, so
 * a press every head refuses leaves no empty company. The market is written once,
 * its refusals and the heads taken together, before the troops stand on the card.
 * @param {Job} job
 * @returns {Promise<import("../../lib/market-acts.mjs").Answer>}
 */
async function writeGroupHire(job) {
  const { turn, location, employer, settled, press, bonus, requesterId } = job;
  const groups = acksGroups();
  const { lines, officerAnswer, officerHired, heads, stands } = press;
  const refusals = refusalsOf(job);
  if (!stands) {
    await turn.save({ ...marketChanges({ candidates: refusals.rows }), ...slandered(location, refusals.lines) });
    afterAnswers(location, employer, refusals);
    return { ok: true, stacks: [], heads };
  }
  if (bonus.troops > 0) {
    const reason = game.i18n.format("ACKS-HENCHMEN.group.signingReason", { group: settled.card?.name ?? (settled.name || newCompanyName(employer)) });
    const paid = await turn.step("coin", () => adapter.spendGold(employer, bonus.troops, reason, { within: location, judge: !requesterId }));
    if (!paid) return { error: "bonus-short", payer: employer.name, gp: bonus.troops };
  }
  const group = settled.card ?? (await turn.step("company", () => createCompany(employer, location, settled.name)));
  if (!group) return { error: "group-create-denied" };
  await turn.save(
    { ...marketChanges({ candidates: takeHeads(refusals.rows, takesOf(lines), "hired").rows }), ...slandered(location, refusals.lines) },
    [{ type: "hire", note: `${group.name} → ${employer.name}`, actorUuid: employer.uuid, gp: 0 - bonus.troops }],
  );
  afterAnswers(location, employer, refusals);

  const stacks = [];
  for (const { candidate, kind, serviceType, stacks: standing } of lines) {
    // The row the body is read from: a veteran's own row, any other kind's regular row
    // (an elite troop or an elite marine adds to the wage and nothing else). It gives the
    // prototype its level and class and the stack its loadout A.
    const people = peopleOf(candidate);
    const row = serviceType ? troopRow({ type: serviceType, veteran: kind === "veteran", people }) : null;
    const creature = serviceType ? await troopCreature(people, serviceType) : null;
    for (const { count, service } of standing) {
      await turn.step("troops", async () => {
        const key = await groups.addStack(group, creature ?? troopPrototype(candidate, row), { count, fixedHp: printedHp(row) });
        if (!key) return null;
        stacks.push(key);
        await groups.patchStack(group, key, (s) => {
          if (candidate.troopType) s.template.label = troopTitle(candidate.troopType, people);
          s.service = { ...s.service, ...service };
          if (!creature) s.template.uuid = null;
          // Mounted weight (command capacity) and the kind's RR 166 / RR 440 base morale: an
          // unread base is stored as null (unknown), never as a 0 that claims the troop type
          // adds nothing, and never the regular figure in a veteran's place.
          s.mounted = MOUNTED_TYPES.has(candidate.troopType);
          s.baseMorale = serviceFigures(service)?.morale ?? null;
        });
        await dressStack(/** @type {never} */ (group), key, row);
        return key;
      }, `${count} ${troopName(candidate.troopType) || candidate.name || ""}`.trim());
    }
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
    const result = await hireInTurn(turn, settled.officerCandidateId, employer, {
      category: "specialist",
      fromQueue: settled.fromQueue,
      ...(officerAnswer === "acceptElan" ? { elan: true } : {}),
      ...(bonus.officer > 0 ? { signingBonusGp: bonus.officer, judge: !requesterId } : {}),
    });
    officer = result.actor ?? null;
    if (result.error) officerError = result.error;
  }
  if (officer) {
    await turn.step("company", () => group.update({ "system.unit.officerUuid": officer.uuid, ...officerUnitFields(troopCapability(officer).command, employerLevel) }));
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
    content: noticeCard("musters", `${byHandLine(location.uuid)}<p>${stacks.length || !officer
      ? game.i18n.format("ACKS-HENCHMEN.group.hiredChat", { employer: employer.name, group: group.name, stacks: stacks.length, total: group.system.totalCurrent })
      : game.i18n.format("ACKS-HENCHMEN.group.ledChat", { employer: employer.name, group: group.name, officer: officer.name })}</p>`),
    speaker: ChatMessage.getSpeaker({ actor: employer }),
  });
  return { ok: true, groupUuid: group.uuid, stacks, officerUuid: officer?.uuid ?? "", ...(officerError ? { officerError } : {}), ...(overCommand ? { overCommand } : {}), heads };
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

/** @type {(raw: {target?: {groupUuid?: unknown, name?: unknown} | null, troops?: unknown, officer?: unknown, signingBonus?: unknown, resolutionId?: unknown, passes?: unknown}) => Picks} The picks a call carries, as plain values: the payload's shape is never trusted, and a name is trimmed and held to a length. */
function plainPicks({ target, troops, officer, signingBonus = null, resolutionId = null, passes = false }) {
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
    ...(passes === true ? { passes } : {}),
  };
}
