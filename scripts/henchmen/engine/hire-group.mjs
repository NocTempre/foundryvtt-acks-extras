/* global game, ui, foundry, Actor, Hooks, ChatMessage */
/**
 * Hire a whole unit from the market as ONE lib group (skirmish scale).
 *
 * Troop rows become counted merc STACKS (per-body HP and casualties, no
 * actor-per-body), and an optional officer is hired as a lone leveled actor
 * through the full `hire()` pipeline and LINKED as the group's commander
 * (RR 171). A stack's prototype is one hidden stat-block actor the group
 * snapshots on `addStack`. Army-scale command is not this file's.
 */
import { MODULE_ID, HOOKS } from "../constants.mjs";
import { GROUP_ACTOR_TYPE as GROUP_TYPE, clampOfficerMoraleBonus } from "../../lib/group-logic.mjs";
import { hireHere, employerOwnership, writePlaceList, actorAt, senderOwns } from "./hire.mjs";
import { registerHandler } from "../../lib/sockets.mjs";
import { writerElsewhere, relayToWriter } from "../../markets/engine/market-writes.mjs";
import { commandRungs, hiredMorale, officerMoraleModifier, officerTitle, wageTroopType } from "../rules/wages.mjs";
import { optTable } from "../rules/tables.mjs";
import { hiredClassName } from "../rules/candidates.mjs";
import { now } from "../time.mjs";

/** Mark `count` heads of a market row hired; the rest of the row stays on the market (`takeFromRow`). The write runs on the client that holds the market's chain, and a refusal there stops the hire. */
async function takeCandidateHeads(location, candidateId, count) {
  const result = await writePlaceList(location, "takeHeads", { candidateId, count });
  if (result?.error) throw new Error(`hire group: the market refused the row (${result.error})`);
}

/** Flag on the group actor holding its pay state, `{ lastPaidTime, arrearsGp }`; a group never enters the core `henchmenList`. */
export const FLAG_GROUP_PAY = "groupPay";

const acksGroups = () => globalThis.acksExtras?.lib?.groups ?? null;

/** Mounted troop types, which weigh more toward the RR 169 command capacity. */
const MOUNTED_TYPES = new Set([
  "lightCavalry", "mountedCrossbowman", "horseArcher", "mediumCavalry", "heavyCavalry",
  "cataphractCavalry", "camelArcher", "camelLancer", "warElephant", "beastRider",
]);

/** The COMMAND level for RR 169 capacity: a hired mercOfficer's RR 171 rank if present, else the employer's level. A marshal never sets it. */
function commandLevel(specialistType, employer) {
  const title = officerTitle(specialistType);
  if (title) {
    const row = (optTable("wages", "mercenaryOfficers")?.rows ?? []).find((r) => r.title === title);
    if (row?.level) return row.level;
  }
  return Number(employer?.system?.details?.level ?? 0) || 0;
}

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

/** A bare stat-block prototype actor for a troop type, snapshotted by the group on addStack. Created through the base `Actor.create`, never `Actor.implementation.create`: the system's create override flags a new character `isNew` and seeds it the equipment pack's coin rows, and a stack's snapshot copies both into every body it stands for. */
async function createTroopPrototype(candidate, employer) {
  const data = {
    name: candidate.troopType || candidate.occupation || candidate.name || game.i18n.localize("ACKS-HENCHMEN.candidate.unnamed"),
    type: "character",
    ownership: employerOwnership(employer),
    prototypeToken: { actorLink: false },
    system: {
      details: { level: candidate.level ?? 0, class: hiredClassName(candidate) },
      hp: { hd: troopHd(candidate) },
    },
  };
  const scores = scoresFromAttributes(candidate.attributes);
  if (scores) data.system.scores = scores;
  return Actor.create(data);
}

/** Find the employer's existing merc group (a hired group of another category, a beastman band the employer pays, is not one), else create one named for them, its unit block written with the create. */
async function findOrCreateGroup(employer, location) {
  const existing = game.actors.find((a) => a.type === GROUP_TYPE && a.system?.unit?.employerUuid === employer.uuid && a.system?.unit?.category === "mercenary");
  if (existing) return existing;
  const group = await Actor.implementation.create({
    name: game.i18n.format("ACKS-HENCHMEN.group.companyName", { name: employer.name }),
    type: GROUP_TYPE,
    ownership: employerOwnership(employer),
    system: {
      unit: {
        category: "mercenary",
        employerUuid: employer.uuid,
        locationUuid: location?.uuid ?? "",
        // The employer commands until a hired mercOfficer overrides this.
        officerLevel: Number(employer.system?.details?.level ?? 0) || 0,
      },
    },
  });
  // Start the wage clock.
  if (group) await group.setFlag(MODULE_ID, FLAG_GROUP_PAY, { lastPaidTime: now(), arrearsGp: 0 });
  return group;
}

/**
 * Hire troops (and optionally an officer) from the market as one group. While
 * a GM is connected on another client the unit is made there, once, owned as
 * a single hire is; a seat that cannot create actors with no GM connected is
 * refused (`no-writer`) before anything is written. The over-command warning
 * shows on the seat that asked, whichever client made the unit.
 * @param {Actor} location
 * @param {Actor} employer
 * @param {object} opts
 * @param {Array<{candidateId:string, quantity?:number}>} opts.troops
 * @param {string|null} [opts.officerCandidateId]
 * @returns {Promise<{group?:Actor|null, stacks:string[], officer?:Actor|null, error?:string}>}
 */
export async function hireAsGroup(location, employer, { troops = [], officerCandidateId = null } = {}) {
  const refused = groupHireRefusal(employer, troops, officerCandidateId);
  if (refused) return { error: refused, stacks: [] };
  let result;
  if (writerElsewhere()) {
    const answer = await relayToWriter("placeHireGroup", { locationUuid: location.uuid, employerUuid: employer.uuid, troops, officerCandidateId });
    if (!answer) return { error: "no-writer", stacks: [] };
    if (answer.error) return { error: answer.error, stacks: [] };
    result = { group: await actorAt(answer.groupUuid), stacks: answer.stacks ?? [], officer: await actorAt(answer.officerUuid), overCommand: answer.overCommand };
  } else if (game.user.can("ACTOR_CREATE")) {
    result = await hireAsGroupHere(location, employer, { troops, officerCandidateId });
  } else {
    return { error: "no-writer", stacks: [] };
  }
  if (result.overCommand) ui.notifications?.warn(game.i18n.format(result.overCommand.key, result.overCommand.data));
  return result;
}

/** The error that stops a group hire before anything is written, else null. */
function groupHireRefusal(employer, troops, officerCandidateId) {
  if (!acksGroups()?.addStack) return "no-lib-groups";
  if (!employer) return "no-employer";
  if (!troops.length && !officerCandidateId) return "empty";
  return null;
}

/**
 * `hireAsGroup` on the client that makes the actors: it never relays, so the
 * relayed handler runs it without a second round trip. Answers the group, its
 * stack keys, the officer and, where the unit is larger than its commander can
 * lead, the notice's key and data for the asking seat to show.
 */
async function hireAsGroupHere(location, employer, { troops = [], officerCandidateId = null } = {}) {
  const refused = groupHireRefusal(employer, troops, officerCandidateId);
  if (refused) return { error: refused, stacks: [] };
  const groups = acksGroups();

  const group = await findOrCreateGroup(employer, location);
  if (!group) return { error: "group-create-denied", stacks: [] };

  // Troops → counted merc stacks (one hidden prototype each).
  const stacks = [];
  for (const pick of troops) {
    const candidate = getCandidate(location, pick.candidateId);
    if (!candidate || candidate.status === "hired") continue;
    // a network find is in its holder's market and nobody else's
    if (candidate.networkFor && candidate.networkFor !== employer.uuid) continue;
    // Never more heads than the row holds, whoever sent the count.
    const held = Math.max(1, Math.floor(Number(candidate.quantity ?? 1)) || 1);
    const count = Math.max(1, Math.min(Math.floor(Number(pick.quantity ?? held)) || 1, held));
    const proto = await createTroopPrototype(candidate, employer);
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
          // The wage row's key: the combined composite/longbow entry resolves
          // to the settlement's variant, which the display label does not.
          s.template.wageType = wageTroopType(candidate.troopType, location.system?.market?.compositeVariant);
        }
        s.mounted = mounted;
        s.baseMorale = baseMorale;
      });
    }
    await takeCandidateHeads(location, pick.candidateId, count);
  }

  // Officer: a lone leveled actor, linked as commander, with the RR 171 morale
  // modifier and level cached on the group.
  let officer = null;
  if (officerCandidateId) {
    const offCand = getCandidate(location, officerCandidateId);
    const specialistType = offCand?.specialistType ?? "";
    const result = await hireHere(location, officerCandidateId, employer, { category: "specialist" });
    officer = result?.actor ?? null;
    if (officer) {
      // An unread modifier is stored as null (unknown), never as a 0 that
      // claims the officer adds nothing; a read one is held to the field's range.
      await group.update({
        "system.unit.officerUuid": officer.uuid,
        "system.unit.officerMoraleBonus": clampOfficerMoraleBonus(officerMoraleModifier(specialistType)),
        "system.unit.officerLevel": commandLevel(specialistType, employer),
      });
    }
  }

  // RR 169: warn when the unit is larger than its commander can lead; the hire
  // still stands. With no ladder imported the status is null and nothing shows.
  const settled = game.actors.get(group.id) ?? group;
  const command = settled.system.commandStatus(commandRungs());
  let overCommand = null;
  if (command?.over) {
    const { infantry, cavalry } = settled.system.troopCounts;
    overCommand = command.rung
      ? { key: "ACKS-HENCHMEN.group.overCommand", data: { infantry, cavalry, capInfantry: command.rung.infantry, capCavalry: command.rung.cavalry } }
      : { key: "ACKS-HENCHMEN.group.overCommandRank", data: { infantry, cavalry } };
  }

  Hooks.callAll(HOOKS.ROSTER_CHANGED, { employer });
  ChatMessage.create({
    content: game.i18n.format("ACKS-HENCHMEN.group.hiredChat", {
      employer: employer.name,
      group: group.name,
      stacks: stacks.length,
      total: group.system.totalCurrent,
    }),
    speaker: ChatMessage.getSpeaker({ actor: employer }),
  });
  return { group, stacks, officer, overCommand };
}

/** The picks a relayed call carries, as plain values: the payload's shape is never trusted. */
function plainPicks({ troops, officerCandidateId }) {
  return {
    troops: (Array.isArray(troops) ? troops : [])
      .filter((p) => p && typeof p.candidateId === "string")
      .map((p) => ({ candidateId: p.candidateId, quantity: p.quantity == null ? null : Math.floor(Number(p.quantity)) || 1 })),
    officerCandidateId: typeof officerCandidateId === "string" && officerCandidateId ? officerCandidateId : null,
  };
}

// The relayed group hire, on the GM's client. The unit is written into the place and
// owned by the employer's owners, so the sender must own both.
registerHandler("placeHireGroup", async ({ locationUuid, employerUuid, requestUserId, ...picks }) => {
  const [location, employer] = await Promise.all([actorAt(locationUuid), actorAt(employerUuid)]);
  if (!location || !employer) return { error: "no-candidate" };
  if (!senderOwns(requestUserId, location, employer)) return { error: "not-yours" };
  const result = await hireAsGroupHere(location, employer, plainPicks(picks));
  if (result.error) return { error: result.error };
  return { groupUuid: result.group?.uuid ?? "", stacks: result.stacks, officerUuid: result.officer?.uuid ?? "", overCommand: result.overCommand };
});
