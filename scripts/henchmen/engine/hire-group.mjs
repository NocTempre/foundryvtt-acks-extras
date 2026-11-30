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
 * code path whoever stands in the slot. A stack's prototype is one hidden
 * stat-block actor the group snapshots on `addStack`. Army-scale command is not
 * this file's.
 */
import { MODULE_ID, HOOKS } from "../constants.mjs";
import { GROUP_ACTOR_TYPE as GROUP_TYPE, commandByLeader, commandStatus, officerUnitFields, worldGroups } from "../../lib/group-logic.mjs";
import { billedGroups, hiredUnitsOf, rosterOf } from "./service-tree.mjs";
import { hireHere, employerOwnership, writePlaceList, actorAt, senderOwns } from "./hire.mjs";
import { registerHandler } from "../../lib/sockets.mjs";
import { writerElsewhere, relayToWriter } from "../../markets/engine/market-writes.mjs";
import { commandRungs, hiredMorale, wageTroopType } from "../rules/wages.mjs";
import { leadsUnit } from "../rules/troop-capability.mjs";
import { troopCapability } from "./troop-capability.mjs";
import { hiredClassName } from "../rules/candidates.mjs";
import { troopClassName, troopKitRef, troopRow } from "../rules/troops.mjs";
import { byCookbookIdAsync } from "../../lib/library.mjs";
import { now } from "../time.mjs";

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
const MOUNTED_TYPES = new Set([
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
  const m = String(candidate?.hitDice ?? "").match(/(\d+d\d+)/i);
  return m ? m[1] : "1d8";
}

function getCandidate(location, id) {
  return (location.system.candidates ?? []).find((c) => c.id === id) ?? null;
}

/** A bare stat-block prototype actor for a troop type (`row`, its loadout A row, gives the level and class from its save cell), snapshotted by the group on addStack. Created through the base `Actor.create`, never `Actor.implementation.create`: the system's create override flags a new character `isNew` and seeds it the equipment pack's coin rows, and a stack's snapshot copies both into every body it stands for. */
async function createTroopPrototype(candidate, employer, row) {
  const data = {
    name: candidate.troopType || candidate.occupation || candidate.name || game.i18n.localize("ACKS-HENCHMEN.candidate.unnamed"),
    type: "character",
    ownership: employerOwnership(employer),
    prototypeToken: { actorLink: false },
    system: {
      details: { level: row?.level ?? candidate.level ?? 0, class: troopClassName(row) ?? hiredClassName(candidate) },
      hp: { hd: troopHd(candidate) },
    },
  };
  const scores = scoresFromAttributes(candidate.attributes);
  if (scores) data.system.scores = scores;
  return Actor.create(data);
}

/**
 * Give a hired stack its row's loadout A (the bundle the rules-tables import minted for that stored row) as a
 * drawn kit. With no bundle, no import or an item missing the stack stays as bare as it was: nothing is thrown
 * and no stand-in is made.
 */
async function dressStack(group, stackKey, row) {
  if (!row?.key) return;
  try {
    const bundle = await byCookbookIdAsync("Item", troopKitRef(row.key));
    // Read when a hire needs it: the kit writer stands on lib's group documents, which a hire without a kit never loads.
    if (bundle) await (await import("../../monsters/kit-give.mjs")).giveToStack(group, stackKey, bundle, { by: "roll" });
  } catch (err) {
    console.warn(`${MODULE_ID} | a hired stack's kit was not given`, err);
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
      rows.push({ key: card.uuid, label: String(card.name ?? ""), depth, officerUuid: card.system?.unit?.officerUuid ?? "", owned: !!card.isOwner });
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
function billedRootOf(card) {
  const byUuid = new Map(worldGroups().map((g) => [g.uuid, g]));
  const seen = new Set();
  for (let at = card; at && !seen.has(at.uuid); at = byUuid.get(at.system?.unit?.parentGroupUuid)) {
    if (at.system?.unit?.employerUuid) return at;
    seen.add(at.uuid);
  }
  return null;
}

/** Make a new mercenary company named `name` for the employer, its unit block written with the create, and start its wage clock. */
async function createCompany(employer, location, name) {
  const group = await Actor.implementation.create({
    name: name || newCompanyName(employer),
    type: GROUP_TYPE,
    ownership: employerOwnership(employer),
    system: {
      unit: {
        category: "mercenary",
        employerUuid: employer.uuid,
        locationUuid: location?.uuid ?? "",
        // The employer commands until an officer is written over this.
        officerLevel: Number(employer.system?.details?.level ?? 0) || 0,
      },
    },
  });
  if (group) await group.setFlag(MODULE_ID, FLAG_GROUP_PAY, { lastPaidTime: now(), arrearsGp: 0 });
  return group;
}

/**
 * Hire troops and/or an officer from the market onto one card. While a GM is
 * connected on another client the writes are made there, once, owned as a
 * single hire is; a seat that cannot create actors with no GM connected is
 * refused (`no-writer`) before anything is written. The over-command warning
 * shows on the seat that asked, whichever client made the unit.
 * @param {Actor} location
 * @param {Actor} employer
 * @param {object} opts
 * @param {{groupUuid: string|null, name?: string}} [opts.target] the card the troops join: an existing company or a platoon card inside one by uuid, or `groupUuid: null` for a new company of `name`; omitted, the employer's first company, else a new one
 * @param {Array<{candidateId:string, quantity?:number}>} [opts.troops]
 * @param {{candidateId: string}|{actorUuid: string}|null} [opts.officer] a market officer to hire, or a character already hired (the employer included), who leads the card
 * @returns {Promise<{group?:Actor|null, stacks:string[], officer?:Actor|null, officerError?:string, overCommand?:object, error?:string}>}
 */
export async function hireAsGroup(location, employer, { target, troops = [], officer = null } = {}) {
  const picks = plainPicks({ target: target ?? defaultTarget(employer), troops, officer });
  const refused = groupHireRefusal(employer, picks);
  if (refused) return { error: refused, stacks: [] };
  let result;
  if (writerElsewhere()) {
    const answer = await relayToWriter("placeHireGroup", { locationUuid: location.uuid, employerUuid: employer.uuid, ...picks });
    if (!answer) return { error: "no-writer", stacks: [] };
    if (answer.error) return { error: answer.error, stacks: [] };
    result = { group: await actorAt(answer.groupUuid), stacks: answer.stacks ?? [], officer: await actorAt(answer.officerUuid), officerError: answer.officerError, overCommand: answer.overCommand };
  } else if (game.user.can("ACTOR_CREATE")) {
    result = await hireAsGroupHere(location, employer, picks, game.user.isGM ? null : game.user.id);
  } else {
    return { error: "no-writer", stacks: [] };
  }
  if (result.overCommand) ui.notifications?.warn(game.i18n.format(result.overCommand.key, result.overCommand.data));
  return result;
}

/** The target a call that names none takes: the employer's first company, else a new one. */
function defaultTarget(employer) {
  return { groupUuid: employer ? (firstCompany(employer)?.uuid ?? null) : null, name: "" };
}

/** The error that stops a group hire before anything is written, else null. */
function groupHireRefusal(employer, { troops, officer }) {
  if (!acksGroups()?.addStack) return "no-lib-groups";
  if (!employer) return "no-employer";
  if (!troops.length && !officer) return "empty";
  return null;
}

/**
 * Everything a hire reads before it writes anything: the card the troops join
 * (an existing one must still be there and billed under this employer, else a new
 * company is made) and the officer (who must be able to lead, free of any card,
 * and, when a market row, still on offer). Each refusal is a code; an officer who
 * is a character already hired is the employer or one of the employer's roster.
 * @returns {Promise<{error: string}|{card: Actor|null, name: string, officerActor: Actor|null, officerCandidateId: string|null}>}
 */
async function settleHire(location, employer, { target, officer }, requesterId) {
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
    if (candidate.status !== "available") return { error: "not-available" };
    if (candidate.networkFor && candidate.networkFor !== employer.uuid) return { error: "not-yours" };
    if (!leadsUnit(troopCapability(candidate).command)) return { error: "not-an-officer" };
    officerCandidateId = candidate.id;
  } else if (officer?.actorUuid) {
    officerActor = await actorAt(officer.actorUuid);
    if (!officerActor) return { error: "no-officer" };
    if (officerActor.uuid !== employer.uuid && !rosterOf(employer).some((a) => a.uuid === officerActor.uuid)) return { error: "not-hired" };
    if (!leadsUnit(troopCapability(officerActor).command)) return { error: "not-an-officer" };
    if (leadingUuids().has(officerActor.uuid)) return { error: "officer-leads" };
  }
  if (requesterId && !senderOwns(requesterId, ...[card, officerActor].filter(Boolean))) return { error: "not-yours" };
  return { card, name: target.name, officerActor, officerCandidateId };
}

/**
 * `hireAsGroup` on the client that makes the actors: it never relays, so the
 * relayed handler runs it without a second round trip. Settles every refusal
 * first (`settleHire`), so nothing is paid or written for a hire that is refused.
 * Answers the card, its stack keys, the officer, an officer that could not be
 * hired, and, where the unit is larger than its commander can lead, the notice's
 * key and data for the asking seat to show.
 * @param {string|null} requesterId the user whose ownership of the card and the officer is checked, null for a Judge's seat
 */
async function hireAsGroupHere(location, employer, picks, requesterId = null) {
  const refused = groupHireRefusal(employer, picks);
  if (refused) return { error: refused, stacks: [] };
  const settled = await settleHire(location, employer, picks, requesterId);
  if (settled.error) return { error: settled.error, stacks: [] };
  const groups = acksGroups();

  const group = settled.card ?? (await createCompany(employer, location, settled.name));
  if (!group) return { error: "group-create-denied", stacks: [] };

  // Troops → counted merc stacks (one hidden prototype each).
  const stacks = [];
  for (const pick of picks.troops) {
    const candidate = getCandidate(location, pick.candidateId);
    if (!candidate || candidate.status === "hired") continue;
    // a network find is in its holder's market and nobody else's
    if (candidate.networkFor && candidate.networkFor !== employer.uuid) continue;
    // Never more heads than the row holds, whoever sent the count.
    const held = Math.max(1, Math.floor(Number(candidate.quantity ?? 1)) || 1);
    const count = Math.max(1, Math.min(Math.floor(Number(pick.quantity ?? held)) || 1, held));
    // The service type keys the wage and troop rows: the combined composite/longbow entry
    // resolves to the settlement's variant, which the display label does not.
    const serviceType = candidate.troopType ? wageTroopType(candidate.troopType, location.system?.market?.compositeVariant) : null;
    const row = serviceType ? troopRow({ type: serviceType }) : null;
    const proto = await createTroopPrototype(candidate, employer, row);
    if (!proto) continue;
    const key = await groups.addStack(group, proto, { count });
    if (key) {
      stacks.push(key);
      // Mounted weight (command capacity) and RR 166 base morale.
      const mounted = MOUNTED_TYPES.has(candidate.troopType);
      // An unread base is stored as null (unknown), never as a 0 that claims
      // the troop type adds nothing. The combined composite/longbow entry is
      // read as the settlement's variant, as the wage row is.
      const baseMorale = hiredMorale("mercenary", candidate.troopType, location.system?.market?.compositeVariant);
      await groups.patchStack(group, key, (s) => {
        if (candidate.troopType) {
          s.template.label = candidate.troopType;
          s.service = { ...s.service, type: serviceType };
        }
        s.mounted = mounted;
        s.baseMorale = baseMorale;
      });
      await dressStack(group, key, row);
    }
    await takeCandidateHeads(location, pick.candidateId, count);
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
  if (settled.officerCandidateId) {
    const result = await hireHere(location, settled.officerCandidateId, employer, { category: "specialist" });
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
  ChatMessage.create({
    content: stacks.length || !officer
      ? game.i18n.format("ACKS-HENCHMEN.group.hiredChat", { employer: employer.name, group: group.name, stacks: stacks.length, total: group.system.totalCurrent })
      : game.i18n.format("ACKS-HENCHMEN.group.ledChat", { employer: employer.name, group: group.name, officer: officer.name }),
    speaker: ChatMessage.getSpeaker({ actor: employer }),
  });
  return { group, stacks, officer, officerError, overCommand };
}

/** The officer a call names, as a plain value: a market row to hire or an actor's uuid, else null. */
function plainOfficer(officer) {
  if (typeof officer?.candidateId === "string" && officer.candidateId) return { candidateId: officer.candidateId };
  if (typeof officer?.actorUuid === "string" && officer.actorUuid) return { actorUuid: officer.actorUuid };
  return null;
}

/** The picks a call carries, as plain values: the payload's shape is never trusted, and a name is trimmed and held to a length. */
function plainPicks({ target, troops, officer }) {
  const name = typeof target?.name === "string" ? target.name.trim().slice(0, NAME_MAX) : "";
  return {
    target: { groupUuid: typeof target?.groupUuid === "string" && target.groupUuid ? target.groupUuid : null, name },
    troops: (Array.isArray(troops) ? troops : [])
      .filter((p) => p && typeof p.candidateId === "string")
      .map((p) => ({ candidateId: p.candidateId, quantity: p.quantity == null ? null : Math.floor(Number(p.quantity)) || 1 })),
    officer: plainOfficer(officer),
  };
}

// The relayed group hire, on the GM's client. The unit is written into the place and
// owned by the employer's owners, so the sender must own both, the card the troops
// join and the officer actor taken (`settleHire` checks the last two once they resolve).
registerHandler("placeHireGroup", async ({ locationUuid, employerUuid, requestUserId, ...raw }) => {
  const [location, employer] = await Promise.all([actorAt(locationUuid), actorAt(employerUuid)]);
  if (!location || !employer) return { error: "no-candidate" };
  if (!senderOwns(requestUserId, location, employer)) return { error: "not-yours" };
  const result = await hireAsGroupHere(location, employer, plainPicks(raw), requestUserId ?? null);
  if (result.error) return { error: result.error };
  return { groupUuid: result.group?.uuid ?? "", stacks: result.stacks, officerUuid: result.officer?.uuid ?? "", officerError: result.officerError ?? undefined, overCommand: result.overCommand };
});
