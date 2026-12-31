// @ts-check
/**
 * The crossing a party has under way: its record, its members' rows and figures, and the
 * time it is billed. `crossing.mjs` throws and `crossing-rope.mjs` rigs.
 */
import { MODULE_ID, FORMATION_DOC } from "./constants.mjs";
import { holdsAbility } from "./ability-bridge.mjs";
import { carriedLoad, encumbranceOf, getFormation, getMemberActor, getPartyActor, isCasualty, isStackMember, realMembers } from "./formation-model.mjs";
import { carriersOf } from "./mapper-kit.mjs";
import { standsAs } from "./deployment.mjs";
import { WATER, holdsSwimming, ownSwimSpeed, rescueStone, swimmingTerm } from "./swimming.mjs";
import { contortionismTerm, holdsContortionism } from "./squeezing.mjs";
import { atBase } from "./base-logic.mjs";
import { paceTableOf } from "./climb-pace.mjs";
import { PARTY_CHECKS, citedSource, partText, resolveCheck } from "./party-rolls.mjs";
import { acrobaticsTerm } from "./jumping.mjs";
import { catBurglaryTerm, climbingFigure, holdsCatBurglary, holdsMountaineering, mountaineeringOf } from "./mountaineering.mjs";
import {
  CLIMB_CHECK,
  CROSSING_STATUSES,
  SETTLED,
  WIGGLE_SAVE,
  climbUpRow,
  crossingHeld,
  isHanging,
  jumpRow,
  landingRow,
  memberRow,
  swimRow,
  monsterStone,
  squeezeRow,
  crossingElapsed,
  roundsDue,
} from "./crossing-logic.mjs";
import { RIG_KINDS, traverseLoad } from "./rope-logic.mjs";
import { traverseLoadPerRope } from "./rope-figures.mjs";
import { abilityMod, enteredScore, hitDiceOrLevel, isMonsterChassis, ladderLevel } from "../lib/actor-read.mjs";
import { proficiencyTermsReady } from "../lib/typed-modifiers.mjs";
import { warmBorrowedClasses } from "../abilities/ability-rolls.mjs";
import { bodyWeight6, capacityStone, loadStone, movementBearing, speedsOf } from "../lib/capacity.mjs";
import { conditionSet, forbiddenBy } from "../lib/conditions.mjs";
import { saveSpec } from "../lib/saves.mjs";
import { holdCondition, releaseCondition } from "../lib/held-condition.mjs";
import { citeOf } from "../lib/tables.mjs";
import { makeLoc, positiveFigure as positive, unset } from "../lib/util.mjs";
import { keyedLanes } from "../lib/lanes.mjs";

const loc = makeLoc("ACKS-FORMATION");

/** The party actor's flag holding the crossing. */
export const CROSSING_FLAG = "crossing";

/** The kind a crossing takes over a gap; every other kind is a key of `OBSTACLES`. */
export const JUMP_KIND = "jump";

/** The kind a crossing takes through water too deep to stand in. */
export const SWIM_KIND = "swim";

/** The kind a crossing takes through a chokepoint or a squeeze. */
export const SQUEEZE_KIND = "squeeze";

export const memberPath = (/** @type {string} */ actorId) => `flags.${MODULE_ID}.${CROSSING_FLAG}.members.${actorId}`;

export const setupPath = (/** @type {string} */ key) => `flags.${MODULE_ID}.${CROSSING_FLAG}.${key}`;

/** The effect's description: what the module did, read at write time so a changed language reaches the next one made. */
const describeHeld = () => loc("crossing.heldDescription");

/**
 * Make each body carry exactly `wanted` of the crossing's statuses: the ones
 * named are held, the rest of `CROSSING_STATUSES` released. Only effects this
 * crossing marked are read or written, so the same status from a spell, a hand
 * or the mapper's kit stands.
 * @param {*} bodies
 * @param {string} crossingId
 * @param {*} wanted
 */
export async function syncHeld(bodies, crossingId, wanted) {
  for (const body of bodies) {
    for (const statusId of CROSSING_STATUSES) {
      const held = crossingHeld(crossingId, statusId);
      if (wanted.includes(statusId)) await holdCondition(body, held, { description: describeHeld() });
      else await releaseCondition(body, held);
    }
  }
}

/**
 * The bodies of the members a crossing's record names: a member the party still holds by its own, one it dropped by the world actor of its id.
 * @param {*} formation
 * @param {*} ids
 */
export function bodiesOfRecord(formation, ids) {
  const here = new Map(crossingMembers(formation).map((entry) => [entry.member.actorId, entry.member]));
  const bodies = new Set();
  for (const id of ids) {
    const found = here.has(id) ? carriersOf(here.get(id)) : [game.actors?.get?.(id)].filter(Boolean);
    for (const body of found) bodies.add(body);
  }
  return [...bodies];
}

/**
 * The open crossing as a copy the caller may change, or null with no party actor or none open.
 * @param {*} formation
 */
export function readCrossing(formation) {
  /** @type {*} */
  const raw = getPartyActor(formation)?.getFlag?.(MODULE_ID, CROSSING_FLAG);
  return raw && typeof raw === "object" && raw.id ? foundry.utils.deepClone(raw) : null;
}

/**
 * Write patches to members' records in one update, only while the crossing the
 * caller worked from still stands. Each key is written by its own dotted path and
 * each unset by its own, so a patch never rewrites a record a peer wrote beside
 * it: a rescuer set while a throw lands survives it. A record for a member the
 * party no longer holds is unset at the same write, as `writeMemberStep` does.
 *
 * @param {object} formation
 * @param {string} crossingId
 * @param {Array<{id: string, set?: object, unset?: string[]}>} patches keys of members' records
 * @returns {Promise<boolean>} whether the write was made
 */
export async function writeMemberPatches(formation, crossingId, patches) {
  const actor = getPartyActor(formation);
  if (!actor || !game.user.isGM) return false;
  /** @type {*} */
  const current = readCrossing(formation);
  if (!current || current.id !== crossingId) return false;
  /** @type {*} */
  const update = {};
  for (const { id, set = {}, unset: gone = [] } of patches) {
    for (const key of gone) if (!(key in set)) update[`${memberPath(id)}.${key}`] = unset();
    for (const [key, value] of Object.entries(set)) update[`${memberPath(id)}.${key}`] = value;
  }
  const held = new Set(realMembers(formation).map((m) => m.actorId));
  const dropped = Object.keys(current.members ?? {}).filter((id) => !held.has(id));
  for (const id of dropped) update[memberPath(id)] = unset();
  await actor.update(update);
  if (dropped.length) await syncHeld(bodiesOfRecord(formation, dropped), current.id, []);
  return true;
}

/** Does this actor hold Climbing: by the capability an imported entry answers to, or by a hand-made ability of that name. */
export const holdsClimbing = (/** @type {*} */ actor) => holdsAbility(actor, CLIMB_CHECK.capability, CLIMB_CHECK.pattern);

/** Does this actor hold Acrobatics, read the same two ways. */
export const holdsAcrobatics = (/** @type {*} */ actor) => holdsAbility(actor, "kw:acrobatics", /acrobatics/i);

/**
 * Why the party's own state stops a member, or null: left behind, detached or down.
 * @param {*} member
 * @param {*} actor
 */
export function standingOf(member, actor) {
  if (member.left) return "leftBehind";
  if (member.detached) return "detached";
  return isCasualty(actor, member) ? "down" : null;
}

/**
 * The stone a member carries for a jump: a carrier's share included, from the party's own reading.
 * @param {*} actor
 * @param {*} load
 */
function carriedBy(actor, load) {
  const carrier = load.carriers.find((/** @type {*} */ c) => c.actor?.id === actor.id);
  if (!carrier) return encumbranceOf(actor);
  // A monster's own pack is `stoneFor`'s to read; a jump counts its carrier's share alone.
  return isMonsterChassis(actor) ? load.sharePerCarrier ?? 0 : carrier.effEnc;
}

/**
 * The stone a member throws a swim or a squeeze against. A character's is what
 * `carriedBy` reads. A monster's is the load it carries (lib's `loadStone`) with
 * a carrier's share, or null where that cannot be read: a living creature with
 * no swim figure throws against what it carries (docs/formation/DECISIONS.md,
 * "A swim crossing holds drowning ...").
 * @param {*} actor
 * @param {*} load
 */
export function stoneFor(actor, load) {
  if (!isMonsterChassis(actor)) return carriedBy(actor, load);
  const carrier = load.carriers.find((/** @type {*} */ c) => c.actor?.id === actor.id);
  return monsterStone(loadStone(actor), carrier ? load.sharePerCarrier : 0);
}

/**
 * A monster's row with its stone parts marked as its own load, so each tooltip names that source.
 * @param {*} row
 * @param {*} monster
 */
function markLoad(row, monster) {
  if (!monster) return row;
  const mark = (/** @type {*} */ parts) => parts?.map((/** @type {*} */ part) => (part.key === "encumbrance" ? { ...part, source: "load" } : part));
  const way = (/** @type {*} */ w) => (w ? { ...w, parts: mark(w.parts) } : w);
  return {
    ...row,
    parts: mark(row.parts),
    ...(row.drown ? { drown: { ...row.drown, parts: mark(row.drown.parts) } } : {}),
    ...(row.escape ? { escape: { ...row.escape, wiggle: way(row.escape.wiggle), push: way(row.escape.push) } } : {}),
  };
}

/**
 * The members a crossing lists: real members with an actor, not a stack standing for several bodies.
 * @param {*} formation
 */
export function crossingMembers(formation) {
  return realMembers(formation)
    .filter((member) => !isStackMember(member) && !atBase(member))
    .map((member) => ({ member, actor: getMemberActor(member) }))
    .filter((entry) => entry.actor);
}

/**
 * Waits for the proficiency terms and for the class Items any member's throw borrows from, so the figure a writer reads next is not short on a cold seat.
 * @param {Parameters<typeof crossingMembers>[0]} formation
 * @returns {Promise<void>}
 */
export async function crossingReadsReady(formation) {
  await proficiencyTermsReady();
  for (const { actor } of crossingMembers(formation)) await warmBorrowedClasses(actor);
}

/**
 * One member's row for a seat: the logic's answer with the figure it was read
 * from. A seat that is a GM is the Judge; any other is its owner's or a
 * bystander's. `owns` states the seat's ownership outright where the caller
 * has established it for a user other than this client's (the GM client
 * answering a relayed throw); left null it is read from this client's user.
 * A row that carries the Judge's modifier also carries who set it
 * (`row.judgeModBy`), which its tooltip names.
 * @param {*} formation
 * @param {*} crossing
 * @param {*} member
 */
export function rowFor(formation, crossing, member, options = {}) {
  /** @type {*} */
  const entry = rowOf(formation, crossing, member, options);
  if (entry.row && !entry.jump) entry.row.judgeModBy = crossing.judgeModBy ?? null;
  return entry;
}

/**
 * One member's row, before it is told who set the Judge's modifier.
 * @param {*} formation
 * @param {*} crossing
 */
function rowOf(formation, crossing, /** @type {*} */ { member, actor }, { judge = game.user.isGM, owns = null, load = null } = {}) {
  owns ??= (judge || (actor.isOwner ?? false));
  const seat = { judge, owns };
  const standing = standingOf(member, actor);
  const record = crossing.members?.[member.actorId] ?? null;
  if (crossing.kind === SWIM_KIND) return swimEntry(formation, crossing, { member, actor }, { seat, standing, record, load: load ?? carriedLoad(formation) });
  if (crossing.kind === SQUEEZE_KIND) return squeezeEntry(formation, crossing, { member, actor }, { seat, standing, record, load: load ?? carriedLoad(formation) });
  if (crossing.kind === JUMP_KIND) {
    const level = hitDiceOrLevel(actor) || 0;
    const options = {
      // A monster's DEX is the one a Judge entered; blank, the jump takes the creature's assumed score.
      dex: enteredScore(actor, "dex") ?? actor.system?.scores?.dex?.value,
      encumbrance: carriedBy(actor, load ?? carriedLoad(formation)),
      acrobatics: holdsAcrobatics(actor),
      level,
      runningStart: crossing.runUp !== false,
    };
    const gap = positive(crossing.gap);
    const row = jumpRow(gap ?? 0, { options, seat: /** @type {*} */ (seat), standing, member: record });
    // What Acrobatics adds to the save is the holder's own row, read once; the landing carries it for its tooltip.
    const term = options.acrobatics ? acrobaticsTerm(actor) : null;
    const landing = {
      ...landingRow(/** @type {*} */ (row), {
        precarious: Boolean(crossing.precarious), charging: Boolean(crossing.charging), acrobatics: options.acrobatics, saveBonus: term?.bonus ?? null,
      }),
      term,
    };
    const hanging = isHanging(record);
    // A jumper hanging at the edge climbs up: the member's own climb figure, on the climb rows' logic.
    const figure = hanging ? resolveCheck(actor, CLIMB_CHECK) : null;
    const holds = hanging ? holdsClimbing(actor) : false;
    const climb = hanging ? climbUpRow({ ropeFixed: Boolean(crossing.ropeFixed), holds, figure, seat: /** @type {*} */ (seat), standing, member: record }) : null;
    return { actor, member, jump: true, standing, options, gapSet: gap !== null, row, landing, record, hanging, figure, holds, climb };
  }
  const figure = resolveCheck(actor, CLIMB_CHECK);
  const holds = holdsClimbing(actor);
  const { inputs, lead } = leadInputs(formation, { member, actor }, crossing);
  // A rappel and a crawl are crossed on a rope somebody rigged, and a crawl's ropes bear a load.
  const rope = crossing.kind === CRAWL_KIND ? crawlLoadFor(formation, crossing, { member, actor }, load ?? carriedLoad(formation)) : null;
  const row = memberRow({
    kind: crossing.kind, ropeFixed: Boolean(crossing.ropeFixed), rigged: !RIG_KINDS.includes(crossing.kind) || Boolean(crossing.ropeFixed), overload: rope?.over === true,
    feet: positive(crossing.length), climbing: holds, figure,
    ...inputs,
    judgeMod: crossing.judgeMod, seat: /** @type {*} */ (seat), standing, member: record,
  });
  return { actor, member, jump: false, standing, figure, holds, row, lead, rope };
}

/** The obstacle a rig's far hook and load belong to: the crawling traverse. */
const CRAWL_KIND = "crawl";

/**
 * The load on a crawling traverse (`traverseLoad`): each member whose throw is made
 * and not settled, and the member about to throw, as body and gear in stone. A
 * figure nobody imported leaves the load blank and refuses nothing.
 *
 * @param {object} formation
 * @param {*} crossing
 * @param {{member: object, actor: object}|null} thrower the member about to throw, or null for the load as it stands
 * @param {object} [load] the party's carried load, as `carriedLoad` reads it
 * @returns {{load: number|null, limit: number|null, over: boolean, unknown: string[]}}
 */
export function crawlLoadFor(formation, crossing, thrower = null, load = carriedLoad(formation)) {
  const weigh = (/** @type {*} */ entry) => ({ id: entry.member.actorId, body6: bodyWeight6(entry.actor), stone: stoneFor(entry.actor, load) });
  const onRope = crossingMembers(formation).filter((entry) => {
    const record = crossing.members?.[entry.member.actorId];
    return record && Number(record.throws) > 0 && !SETTLED.includes(record.state);
  });
  return traverseLoad({ members: onRope.map(weigh), thrower: thrower ? weigh(thrower) : null, ropes: crossing.ropes, perRope: traverseLoadPerRope() });
}

/** The party actor's flag holding what a setup seat marks on each member, which outlasts one crossing. */
export const LEAD_FLAG = "crossingLead";

/**
 * What a setup seat has marked on the party's members for Mountaineering:
 * `{[actorId]: {kit?: true, assistedBy?: string}}`, `kit` whether the member
 * carries the gear and `assistedBy` the actor id of the member whose
 * mountaineering leads them. It is the member's setup, so it stands from one
 * crossing of the party to the next; a mark for a member the party no longer
 * holds is never read. Nothing reads a sheet's inventory.
 * @param {*} formation
 */
export function leadMarks(formation) {
  const raw = getPartyActor(formation)?.getFlag?.(MODULE_ID, LEAD_FLAG);
  return raw && typeof raw === "object" ? raw : {};
}

/**
 * The member's inputs to `memberRow` for the ways Mountaineering lets them try,
 * and what the view says of them, from the member's marks (`leadMarks`). A
 * mountaineer who carries the kit reads Climbing's ladder at their own level; an
 * assisted member reads it at the leading member's, with their own conditions,
 * and is counted against that member's cap in the order the roster lists
 * those he leads. An `assistedBy` naming nobody the party holds, or a member who
 * holds no Mountaineering, assists no one, and a member who holds Climbing or
 * Mountaineering is not assisted: no leader is read and no chip is drawn.
 * A Cat Burglary holder's balancing-traverse term (`catBurglaryTerm`) rides with them as
 * `inputs.traverse`.
 *
 * A crawling traverse's rigger (`crossing.rig.by`) who holds Mountaineering with the kit marked
 * leads, at his own level, every assistable member whose marks name no leader of their own;
 * the member's own kit and the cap read as they do for a marked leader (`proficiencyFor`).
 *
 * @param {object} formation
 * @param {{member: object, actor: object}} entry
 * @param {object|null} [crossing] the open crossing, for the crawl's rigger
 * @returns {{inputs: object, lead: {mountaineering: object|null, mark: {kit: boolean, assistedBy: string|null},
 *   leader: {id: string, name: string, level: number, cite: string|null, cap: number|null, rank: number, rigged: boolean}|null}}}
 *   `lead.mountaineering` is the member's own Mountaineering rows (`mountaineeringOf`), `lead.leader` the member who assists them,
 *   `rigged` where that is the rigger and no mark of theirs
 */
function leadInputs(formation, { member, actor }, crossing = null) {
  /** @type {*} */
  const marks = leadMarks(formation);
  const mine = holdsMountaineering(actor);
  const kit = marks[/** @type {*} */ (member).actorId]?.kit === true;
  // Only a member who holds neither Climbing nor Mountaineering is assisted, as the Assisted by select is drawn.
  const assistable = (/** @type {*} */ body) => !holdsClimbing(body) && !holdsMountaineering(body);
  const markedLeader = (/** @type {*} */ id, /** @type {*} */ body) => {
    const named = marks[id]?.assistedBy;
    return typeof named === "string" && named !== id && assistable(body) ? named : null;
  };
  const rigBy = /** @type {*} */ (crossing)?.kind === CRAWL_KIND && typeof /** @type {*} */ (crossing).rig?.by === "string" && marks[/** @type {*} */ (crossing).rig.by]?.kit === true ? /** @type {*} */ (crossing).rig.by : null;
  // A mark of the member's own wins; the rigger leads the rest who carry the kit, since a member without it gains nothing from him and must not take a place under his cap.
  const leaderOf = (/** @type {*} */ id, /** @type {*} */ body) => markedLeader(id, body) ?? (rigBy && rigBy !== id && assistable(body) && marks[id]?.kit === true ? rigBy : null);
  const by = leaderOf(/** @type {*} */ (member).actorId, actor);
  const rigged = by !== null && by === rigBy && markedLeader(/** @type {*} */ (member).actorId, actor) === null;
  const catBurglary = holdsCatBurglary(actor);
  const traverse = catBurglary ? catBurglaryTerm(actor, "traverse") : null;
  const inputs = {
    catBurglary,
    traverse: catBurglary ? { label: traverse?.label ?? "", cite: traverse?.cite ?? "", bonus: traverse?.bonus ?? null } : null,
    mountaineer: { holds: mine, kit }, assist: null, ladder: null, leaderFace: null,
  };
  const own = mine ? mountaineeringOf(actor) : null;
  const out = { inputs, lead: { mountaineering: own, mark: { kit, assistedBy: rigged ? null : by }, leader: null } };
  if (mine) {
    inputs.leaderFace = /** @type {*} */ (own?.face ?? null);
    if (kit) inputs.ladder = /** @type {*} */ (climbingFigure(actor, ladderLevel(actor)));
  }
  if (!by) return out;
  const members = crossingMembers(formation);
  const lead = members.find((entry) => entry.member.actorId === by);
  if (!lead || !holdsMountaineering(lead.actor)) return out;
  const led = members.filter((entry) => leaderOf(entry.member.actorId, entry.actor) === by);
  const theirs = mountaineeringOf(/** @type {*} */ (lead.actor));
  const rank = led.findIndex((entry) => entry.member.actorId === /** @type {*} */ (member).actorId) + 1;
  inputs.assist = /** @type {*} */ ({
    holds: true,
    kit,
    assistantKit: marks[by]?.kit === true,
    figure: climbingFigure(actor, ladderLevel(lead.actor)),
    cap: theirs?.cap ?? null,
    rank,
  });
  out.lead.leader = /** @type {*} */ ({ id: by, name: /** @type {*} */ (lead.actor).name, level: ladderLevel(lead.actor), cite: theirs?.cite ?? null, cap: theirs?.cap ?? null, rank, rigged });
  return out;
}

/**
 * The water penalty a setup names, as a size: none, an imported step the pick holds, or the larger figure typed.
 * @param {*} crossing
 */
export function swimPenalty(crossing) {
  const pick = crossing?.penaltyPick ?? "none";
  if (pick === "none") return 0;
  if (pick === "larger") return positive(crossing?.penaltyLarger) ?? 0;
  return positive(pick) ?? 0;
}

/** The keys of `WATER` a setup has ticked, in WATER's order. */
export const swimConditions = (/** @type {*} */ crossing) => Object.keys(WATER).filter((/** @type {*} */ key) => crossing?.[`water${key[0].toUpperCase()}${key.slice(1)}`] === true);

/**
 * The fight and round a member's turn is in, where a fight is running with a
 * combatant standing as this member (`standsAs`): a member inside the party
 * token, or with no combatant, has none. `current` says whether it is that
 * combatant's turn now.
 *
 * @param {*} formation
 * @param {*} member
 * @returns {{combatId: string, round: number, combatantId: string, current: boolean}|null}
 */
export function crossingTurn(formation, member) {
  for (const combat of game.combats ?? []) {
    if (!combat.started) continue;
    const found = [...(combat.combatants ?? [])].find((c) => standsAs(formation, member, c.token));
    if (found) return { combatId: combat.id, round: combat.round, combatantId: found.id, current: combat.combatant?.id === found.id };
  }
  return null;
}

/**
 * A member's own speeds: exploration in feet per turn, combat and run in feet per
 * round. A character's are the figures every seat reads (lib's `speedsOf`);
 * `lifted`, a body hauled, takes the system's calculation for the stone borne
 * alone. A creature on the monster chassis (a monster, an animal) has no
 * encumbrance for that calculation, a stated load or not, so it moves at its own
 * speeds (`speedsOf` again). A speed none gives is null.
 * @param {*} actor
 * @param {*} stone
 */
export function memberSpeeds(actor, stone, lifted = false) {
  if (lifted) {
    const max = capacityStone(actor);
    const bearing = max == null || !Number.isFinite(stone) ? null : movementBearing({ stone, max, mod: actor.system?.movement?.mod });
    return { exploration: bearing?.exploration ?? null, combat: bearing?.combat ?? null, run: bearing?.running ?? null };
  }
  return speedsOf(actor);
}

/**
 * The speeds a swimmer's row reads: combat and run, from `memberSpeeds`.
 * @param {*} actor
 * @param {*} stone
 * @param {*} lifted
 */
function swimSpeeds(actor, stone, lifted) {
  const { combat, run } = memberSpeeds(actor, stone, lifted);
  return { combat, run };
}

/**
 * One member's swim row for a seat, with what the view and the throw read beside it.
 * @param {*} formation
 * @param {*} crossing
 */
function swimEntry(formation, crossing, /** @type {*} */ { member, actor }, /** @type {*} */ { seat, standing, record, load }) {
  const monster = isMonsterChassis(actor);
  const stone = stoneFor(actor, load);
  const bodyId = record?.hauling ?? null;
  const bodyEntry = bodyId ? crossingMembers(formation).find((e) => e.member.actorId === bodyId) : null;
  const hauled = bodyEntry ? { stone: rescueStone(carriedBy(bodyEntry.actor, load)) } : null;
  const turn = crossingTurn(formation, member);
  const term = swimmingTerm(actor);
  // The blank-Constitution test on conMod is monster-only on purpose: a monster with none entered omits the modifier line, an animal shows 0.
  const row = markLoad(swimRow({
    encumbrance: stone, holds: holdsSwimming(actor), bonus: term?.bonus ?? null, own: ownSwimSpeed(actor), speeds: /** @type {*} */ (swimSpeeds(actor, (stone ?? 0) + (hauled?.stone ?? 0), Boolean(hauled))),
    conMod: actor.type === "monster" && enteredScore(actor, "con") === null ? null : abilityMod(actor, "con"), penalty: swimPenalty(crossing), conditions: swimConditions(crossing),
    judgeMod: crossing.judgeMod, hauled, turn: turn && { combatId: turn.combatId, round: turn.round }, seat, standing, member: record,
  }), monster);
  const windedBy = forbiddenBy(conditionSet(actor.statuses ?? []), "run");
  return { actor, member, swim: true, standing, row, record, stone, hauled, bodyId, turn, term, winded: windedBy.length > 0, windedBy };
}

/** The page every Spelunking figure names. */
export const spelunkingRef = () => loc("crossing.ref.spelunking");

/** The imported page of a table of the formation's document, or null. */
export const citeFor = (/** @type {*} */ table) => citeOf(FORMATION_DOC, table);

/**
 * Who set the Judge's modifier, as words for a tooltip: the user's name, or the
 * Judge for a Judge's id and for an id no user holds or none recorded. The name
 * is plain text, written to a `data-tooltip-text` attribute and never as HTML.
 * @param {string|null} id the user id the crossing's `judgeModBy` holds
 */
export function judgeModSetBy(id) {
  const user = id ? game.users?.get?.(id) : null;
  return user && !user.isGM ? loc("crossing.judgeModBy", { name: user.name }) : loc("crossing.judgeModByJudge");
}

/**
 * A member's target as a tooltip: where the figure was read from with the figure
 * it starts at, each part that moved it with the page its import cites, and the
 * Judge's modifier where one is set, the pace the member moves at with its own
 * page (`pace`: `{label, size, cite}` from `paceOfRow`), and the term a
 * Cat Burglary holder's own row adds on a ledge (`term`: `{label, bonus, cite}`). `resolveCheck` itemizes only what lowered
 * the figure, so the starting figure (a ladder's rung at the member's level, or the
 * sheet's stored figure) is read back as the target plus those parts, and carries
 * the page of the throw that supplied it (`figure.cite`; a stored figure has none).
 * Conditions arrive as a part of the figure. The procedure's page ends the line
 * unless the figure or a part names its own.
 * @param {*} figure
 */
export function targetTooltip(figure, judgeMod = 0, pace = null, judgeModBy = null, term = null) {
  if (!figure) return spelunkingRef();
  const parts = figure.parts ?? [];
  const mod = Number(judgeMod) || 0;
  const start = Number.isFinite(figure.target) ? figure.target + parts.reduce((/** @type {*} */ sum, /** @type {*} */ part) => sum + part.value, 0) : null;
  const source = start === null ? figure.source : loc("crossing.tip.base", { source: figure.source, base: start });
  const extra = [];
  if (mod) extra.push(partText({ value: mod, label: `${loc("crossing.judgeMod")} (${judgeModSetBy(judgeModBy)})` }));
  if (pace) extra.push(`${partText({ value: -(/** @type {*} */ (pace).size), label: /** @type {*} */ (pace).label })} (${/** @type {*} */ (pace).cite})`);
  if (Number.isFinite(/** @type {*} */ (term)?.bonus) && /** @type {*} */ (term).bonus) extra.push(`${partText({ value: /** @type {*} */ (term).bonus, label: /** @type {*} */ (term).label })}${/** @type {*} */ (term).cite ? ` (${/** @type {*} */ (term).cite})` : ""}`);
  const line = citedSource({ source, cite: figure.cite, parts }, extra);
  return figure.cite || parts.some((/** @type {*} */ part) => part.cite) ? line : [line, spelunkingRef()].join(" · ");
}

/**
 * The words a refusal gets on the row. A refusal for a figure nobody imported has none.
 * @param {*} refusal
 * @param {*} actor
 */
export function refusalText(refusal, actor) {
  if (!refusal || refusal.cls === "absence") return "";
  const key = `ACKS-FORMATION.crossing.refusal.${refusal.reason}`;
  return game.i18n.has(key) ? game.i18n.format(key, { name: actor.name }) : "";
}

/** The page every pace figure names. */
export const paceRef = () => loc("crossing.ref.pace");

/** The pace's name as the pick words it: the base pace, or a faster one. */
export const paceName = (/** @type {*} */ pace) => loc(`crossing.pace.${pace ?? "normal"}`);

/**
 * The pace a row moves at as a part of its target: its name, size and the page the
 * pair was imported from, or null at the base pace or where the size is gone.
 * @param {*} row
 */
export function paceOfRow(row) {
  const pace = row.pace;
  if (!pace?.pick || !(pace.penalty > 0)) return null;
  return {
    label: loc("crossing.pace.part", { pace: paceName(pace.pick) }),
    size: pace.penalty,
    cite: citeFor(paceTableOf(row.effective)) ?? paceRef(),
  };
}

/**
 * The words of a fall's distance and dice, on the card (hit points said to stand) or on the row; unknown where the depth is blank.
 * @param {*} fall
 * @param {*} onCard
 */
export function fallWords(fall, onCard) {
  if (fall.feet === null) return loc(onCard ? "crossing.card.fallUnknown" : "crossing.fellUnknown");
  const key = onCard ? (fall.damage ? "crossing.card.fall" : "crossing.card.fallNoDice") : (fall.damage ? "crossing.fell" : "crossing.fellNoDice");
  return loc(key, { feet: fall.feet, damage: fall.damage ?? "" });
}

/**
 * Whether the party's clock takes a crossing's time now: read from the stored
 * formation, since the one a sheet holds may be older than a fight that began
 * or a pause. A party in a fight is billed by its combat rounds, and a paused
 * clock is billed for nothing. A formation with no clock has none to bill.
 * @param {*} formationId
 * @param {*} fallback
 */
export function clockOpen(formationId, fallback) {
  const live = getFormation(formationId) ?? fallback;
  return Boolean(live?.clock) && !live.combat?.active && !live.clock.paused;
}

/** The billers in the turn, keyed by formation: two presses landing together are billed one after the other. */
const billQueues = keyedLanes();

/**
 * Put the rounds a crossing has taken and not yet paid on the party's clock.
 * The crossing's time is the slowest member's (`crossingElapsed`), rounded up
 * (`roundsDue`); the whole rounds paid are written as the crossing's `rounds`
 * by their own path, then the clock advances by what was owed, as a drag of the
 * party token bills a move: the turn counts as moved and the turn plan's open
 * entries are cancelled. Billers of one formation run one after another and read
 * the formation fresh inside the turn, so two presses landing together pay once.
 * A GM client's work; nothing is billed for a crossing that is no longer the one
 * open, in a fight, or on a paused clock.
 *
 * @param {string} formationId
 * @param {string} crossingId the crossing the caller worked on
 * @returns {Promise<number>} the whole rounds put on the clock
 */
export function billCrossing(formationId, crossingId) {
  return billQueues(formationId, () => payCrossing(formationId, crossingId));
}

/**
 * One turn of the biller: read, check, write the rounds paid, advance the clock.
 * @param {*} formationId
 * @param {string} crossingId
 */
async function payCrossing(formationId, crossingId) {
  if (!game.user.isGM || !clockOpen(formationId, null)) return 0;
  const formation = getFormation(formationId);
  const actor = formation && getPartyActor(formation);
  const crossing = actor && readCrossing(formation);
  if (!crossing || crossing.id !== crossingId) return 0;
  const { due, billed } = roundsDue(crossingElapsed(crossing.members, crossing.rig?.elapsed), crossing.rounds);
  if (due <= 0) return 0;
  await actor.update({ [setupPath("rounds")]: billed });
  formation.clock.movedThisTurn = true;
  try {
    const { cancelPlanForMove } = await import("./turn-plan-store.mjs");
    await cancelPlanForMove(formation);
  } catch (error) {
    console.error(`${MODULE_ID} | turn plan: cancelling for the crossing failed`, error);
  }
  const { advanceRounds } = await import("./turn-engine.mjs");
  await advanceRounds(formation, due, { reason: "crossing" });
  return due;
}

/**
 * One squeezer's entry for a seat: the logic's row with what the view and the throw read beside it.
 * @param {*} formation
 * @param {*} crossing
 */
function squeezeEntry(formation, crossing, /** @type {*} */ { member, actor }, /** @type {*} */ { seat, standing, record, load }) {
  const monster = isMonsterChassis(actor);
  const stone = stoneFor(actor, load);
  const turn = crossingTurn(formation, member);
  const save = { base: actor.system?.saves?.[WIGGLE_SAVE]?.value == null ? null : saveSpec(actor, WIGGLE_SAVE, { magical: false }).target };
  // The push itemizes Strength itself (`pushThrow`), so the figure is read without it.
  const pushFigure = resolveCheck(actor, PARTY_CHECKS.dungeonbashing, { strength: false });
  const holds = holdsContortionism(actor);
  // What Contortionism adds to the wiggle's save is the holder's own row, read once.
  const term = holds ? contortionismTerm(actor) : null;
  const row = markLoad(squeezeRow({
    encumbrance: stone, holds, saveTerm: term?.bonus ?? null, shape: crossing.shape === "squeeze" ? "squeeze" : "chokepoint", length: crossing.length, judgeMod: crossing.judgeMod,
    pushFigure, strMod: abilityMod(actor, "str"), save, turn: turn && { combatId: turn.combatId, round: turn.round }, seat, standing, member: record,
    speeds: { combat: memberSpeeds(actor, stone).combat },
  }), monster);
  return { actor, member, squeeze: true, standing, row, record, stone, holds, term, turn, pushFigure, save };
}
