/**
 * The crossing's rules as arithmetic: no dice, no documents, no Foundry. A
 * crossing sends the party over one obstacle or one gap, a member at a time
 * (RR ch. 6, Spelunking and Jumping and Leaping). `crossing.mjs` supplies the
 * flag, the roll and the card; this file answers what a row may do, what a
 * landing asks for and costs, where a throw leaves a member, how far a fall is,
 * and where a rolled jump leaves a jumper (`jumpResult`) and what a jumper
 * hanging at the edge climbs (`climbUpRow`), what the water asks of a
 * swimmer each round (`swimRow`) and a squeezer (`squeezeRow`), and the rounds
 * a climb's presses spend on the clock (`pressRounds`, `crossingElapsed`, `roundsDue`).
 *
 * Every figure comes from the readers `obstacles.mjs`, `jumping.mjs` and
 * `swimming.mjs` hold,
 * so nothing here is a printed value. A figure the world has not imported
 * answers null and is named in `unknown`; the row is refused, never rolled
 * against a guess.
 *
 * A refusal has one of three classes, and the class decides who it stops:
 *
 *  - `seat`: the seat cannot press this row. Not the member's owner (binds a
 *    player only), a member whose crossing is over (`across`, `fell`: nothing
 *    is left to throw), and, for a player, a member who is down, left behind,
 *    detached or stalled. It stops the seat it names.
 *  - `absence`: a figure the answer rests on was never imported or never
 *    resolved. It stops every seat, a Judge included, because proceeding
 *    would roll against a guess.
 *  - `permission`: the table says this member may not try, a jump cannot
 *    reach, or, for a Judge, the member is down, left behind, detached or
 *    stalled. It stops a player and warns a Judge, whose throw proceeds on the
 *    member's own figure and is marked as thrown over a refusal.
 *
 * When more than one applies the row reports the first of that order.
 */
import { OBSTACLES, climbFallShare, obstaclePlan, obstacleStep, progressRate, stretchFeet, throwsFor } from "./obstacles.mjs";
import { canClear, fallFigures, landingFailure, landingSave } from "./jumping.mjs";
import { pitDamage } from "./trap-rules.mjs";
import { carriedBody } from "./constants.mjs";
import { roundsPerTurn } from "../lib/time-unit.mjs";
import { positiveFigure as positiveFeet } from "../lib/util.mjs";
import { PACES, PACE_SPEEDS, pacePrices, paceOfPick, paceRates } from "./climb-pace.mjs";
import {
  breathRounds, drowning, rescueStone, sinkFeetPerStone, swimSpeed as paceOf, swimSpeedShare, swimmingThrow, waterPenaltyAllowed,
} from "./swimming.mjs";
import { chokepointFeet, escapeFeet, plightPenalty, pushThrow, squeezeAdvance, squeezingThrow, wiggleShift } from "./squeezing.mjs";

/**
 * The climb's party-check configuration, local to the crossing. It carries
 * what `resolveCheck` reads: a holder of Climbing throws the proficiency's own
 * figure, anyone else the actor's own Adventuring figure for climbing. It is
 * not a `PARTY_CHECKS` entry, so no other consumer of that table (the skill
 * audit, the party roll) picks up a climb.
 */
export const CLIMB_CHECK = Object.freeze({
  flagKey: "climb",
  capability: "kw:climbing",
  rollKey: "climb",
  advKey: "climb",
  pattern: /climbing/i,
});

/** The refusal classes, in the order a row reports them. */
export const REFUSAL = Object.freeze({ seat: "seat", absence: "absence", permission: "permission" });

/** The states of a member's crossing that leave nothing to throw, for every seat. */
export const SETTLED = Object.freeze(["across", "fell"]);

/** The state of a member whose last miss covered no ground; a Judge may rule a re-throw. */
export const STALLED = "stalled";

/** The state of a jumper at the gap's edge, hanging, who has a climb up to make. */
export const HANGING = "hanging";

/** The state of a jumper whose distance is rolled and whose landing save is not: the save is what is left to make. */
export const LANDING = "landing";

/**
 * The obstacle a hanging jumper's climb up is thrown on. Spelunking prints no
 * column for climbing back up from an edge, so this is the crossing's own
 * reading: the face under the jumper's hands is a sheer one, which a fixed rope
 * (`ropeFixed`) makes the easy climb. One place, so a ruling that names another
 * obstacle changes one line.
 */
export const HANG_CLIMB = "sheerClimb";

/**
 * The statuses a crossing can hold on a member while they are on an obstacle.
 * Each is read from a figure the Spelunking grid carries; a status the grid
 * does not give is not held. `vulnerable` keeps the first slot of the held
 * condition's id; a swimmer whose throw failed holds `drowning`, and the
 * condition catalogue's own closure adds Vulnerable to it; a squeezer who is
 * stuck holds `stuck` the same way. A new status is appended, since the slot
 * is in the effect's id.
 */
export const CROSSING_STATUSES = Object.freeze(["vulnerable", "drowning", "stuck"]);

/**
 * The held condition one crossing keeps for one status: its holder names the
 * crossing and the status, so a release takes off what this crossing put there
 * and nothing else, and two statuses under one crossing stand as two effects.
 * The effect's `_id` is 16 letters and digits, unique to the pair.
 *
 * @param {string} crossingId the crossing's id
 * @param {string} statusId one of `CROSSING_STATUSES`
 * @returns {{holder: string, statusId: string, id: string}}
 */
export function crossingHeld(crossingId, statusId) {
  const slot = Math.max(0, CROSSING_STATUSES.indexOf(statusId));
  const id = `c${slot}${String(crossingId).replaceAll(/[^A-Z0-9]/gi, "")}`.padEnd(16, "0").slice(0, 16);
  return { holder: `crossing:${crossingId}:${statusId}`, statusId, id };
}

/** The crossing id a holder string names, or null for a holder that is no crossing's. */
export function crossingOfHolder(holder) {
  const match = /^crossing:(.+):[^:]+$/.exec(String(holder ?? ""));
  return match ? match[1] : null;
}

/**
 * The statuses a member holds after a throw: while they are still on the
 * obstacle (`climbing`, `stalled`), the ones the grid names for it; once they
 * are across or fell, none. A figure nobody imported (`vulnerable` null) holds
 * nothing.
 *
 * @param {object} o
 * @param {string} o.state the member's state after the throw
 * @param {boolean|null} [o.vulnerable] `readThrow`'s `vulnerable`
 * @returns {string[]} members of `CROSSING_STATUSES`
 */
export function heldAfter({ state, vulnerable = null } = {}) {
  if (state === DROWNING) return ["drowning"];
  if (state === STUCK) return ["stuck"];
  if (SETTLED.includes(state)) return [];
  return vulnerable === true ? ["vulnerable"] : [];
}

/** The obstacles a fall is figured on the climb's own progress. */
const CLIMBS = Object.freeze(["easyClimb", "sheerClimb", "rappel"]);

/**
 * What a seat may do with a row, from the refusals found. `refusals` are
 * `{cls, reason}`; the first of the class order is reported. `can` says whether
 * this seat may go ahead and `warn` whether it does so over a permission
 * refusal.
 */
export function settle(refusals, judge) {
  const first = (cls) => refusals.find((r) => r.cls === cls) ?? null;
  const refusal = first(REFUSAL.seat) ?? first(REFUSAL.absence) ?? first(REFUSAL.permission);
  const over = refusal?.cls === REFUSAL.permission && Boolean(judge);
  return { refusal, can: !refusal || over, warn: over };
}

/**
 * The refusals from who the seat is and where the member stands. A member who
 * is down, left behind, detached or stalled blocks a player (seat class, which
 * the GM client re-checks) and warns a Judge (permission class).
 */
export function seatRefusals({ seat, standing, state }) {
  const out = [];
  const standingCls = seat?.judge ? REFUSAL.permission : REFUSAL.seat;
  if (!seat?.judge && !seat?.owns) out.push({ cls: REFUSAL.seat, reason: "notOwner" });
  if (standing) out.push({ cls: standingCls, reason: String(standing) });
  if (state === STALLED) out.push({ cls: standingCls, reason: STALLED });
  if (SETTLED.includes(state)) out.push({ cls: REFUSAL.seat, reason: state });
  return out;
}

/**
 * A member's pace at an obstacle and who may change it. Only a Climbing holder
 * at an obstacle that prices a pace (`PACE_TABLE`) has one to pick: anyone else
 * has no pick for any seat, a refusal of structure. The pick is the base pace
 * unless the member's record names a faster one whose size is imported; its size
 * is `penalty`, 0 at the base pace, and null for a pick whose size is no longer
 * there, which `memberRow` refuses as an absence. A member who is down, left
 * behind, detached or stalled blocks a player's pick and warns a Judge's;
 * a member whose crossing is over, and a seat that does not own the member,
 * block every player.
 *
 * @param {object} o
 * @param {string} o.kind the obstacle as planned (`plan.effective`)
 * @param {boolean} [o.holds] the member holds Climbing
 * @param {string|null} [o.pick] the record's pace
 * @param {{judge?: boolean, owns?: boolean}} [o.seat]
 * @param {string|null} [o.standing]
 * @param {string} [o.state] the member's crossing state
 * @returns {{applies: boolean, pick: string|null, penalty: number|null, options: Array<{id: string, penalty: number}>,
 *   refusal: {cls: string, reason: string}|null, can: boolean, warn: boolean}}
 *   `options` are the paces whose size is imported, the nearer first. `can` and `warn` are
 *   for changing the pick; `applies` is false where there is no pick to show.
 */
export function paceRow({ kind, holds = false, pick = null, seat = {}, standing = null, state = "climbing" } = {}) {
  const prices = pacePrices(kind);
  const applies = Boolean(holds) && prices !== null;
  const current = applies ? paceOfPick(pick) : null;
  const options = applies ? PACES.filter((id) => prices[id] !== null).map((id) => ({ id, penalty: prices[id] })) : [];
  const refusals = seatRefusals({ seat, standing, state });
  if (!applies) refusals.push({ cls: REFUSAL.seat, reason: "paceNone" });
  const { refusal, can, warn } = settle(refusals, seat?.judge);
  return { applies, pick: current, penalty: current ? prices[current] : 0, options, refusal, can: applies && can, warn: applies && warn };
}

/**
 * What a seat's pick writes: the pick named, or the base pace for "" or
 * `"normal"`, checked against `paceRow`'s answer. A pick outside `PACES`, or a
 * pace whose size is not imported, is refused for every seat, since nothing
 * would price it. Clearing the pick asks nothing of the table, so a pick whose
 * size has gone can still be put back to the base pace.
 *
 * @param {object} row `paceRow`'s answer for the seat that asks
 * @param {string|null} pick
 * @returns {{refusal: {cls: string, reason: string}|null, can: boolean, warn: boolean,
 *   patch: {set?: object, unset?: string[]}|null}} `patch` is a member record's change, null where refused
 */
export function paceStep(row, pick) {
  if (!row.applies) return { refusal: row.refusal, can: false, warn: false, patch: null };
  const ask = pick == null || pick === "" || pick === "normal" ? null : String(pick);
  if (ask !== null && !PACES.includes(ask)) return { refusal: { cls: REFUSAL.seat, reason: "paceOption" }, can: false, warn: false, patch: null };
  if (ask !== null && row.options.every((o) => !(o.id === ask))) return { refusal: { cls: REFUSAL.absence, reason: "pace" }, can: false, warn: false, patch: null };
  if (!row.can) return { refusal: row.refusal, can: false, warn: false, patch: null };
  return { refusal: row.refusal, can: true, warn: row.warn, patch: ask === null ? { unset: ["pace"] } : { set: { pace: ask } } };
}

/**
 * How a member may try an obstacle by proficiency, and what they hold. Three
 * ways in, the nearer first: assisted by a mountaineer (`assist`, which counts
 * only with the member's kit and the mountaineer's, and with the mountaineer
 * holding Mountaineering), Climbing, and Mountaineering with the member's own
 * kit (without it Mountaineering gives nothing). A way in is open to every
 * obstacle, the precarious path included. An assist counts at the
 * mountaineer's level, never the member's; `held` is the member's own and is
 * what an outcome's exemption reads, so an assist exempts nothing.
 *
 * @param {object} [member]
 * @param {boolean} [member.climbing] the member holds Climbing
 * @param {boolean} [member.catBurglary] the member holds Cat Burglary
 * @param {{holds?: boolean, kit?: boolean}} [member.mountaineer] the member holds Mountaineering, and carries the kit
 * @param {{holds?: boolean, kit?: boolean, assistantKit?: boolean}|null} [member.assist] the member's mountaineer:
 *   whether he holds Mountaineering, the member's kit and his own
 * @returns {{route: "assist"|"climbing"|"mountaineer"|null, assisted: boolean,
 *   held: {climbing: boolean, mountaineering: boolean, catBurglary: boolean, kit: boolean}}}
 */
export function proficiencyFor({ climbing = false, catBurglary = false, mountaineer = {}, assist = null } = {}) {
  const kit = mountaineer?.kit === true;
  const mountaineering = mountaineer?.holds === true && kit;
  const assisted = assist?.holds === true && assist?.kit === true && assist?.assistantKit === true;
  const route = assisted ? "assist" : climbing ? "climbing" : mountaineering ? "mountaineer" : null;
  return { route, assisted, held: { climbing: Boolean(climbing), mountaineering, catBurglary: Boolean(catBurglary), kit } };
}

/** The obstacles Cat Burglary's traverse term applies to: the two balancing ways across. */
export const TRAVERSES = Object.freeze(["narrowLedge", "precariousLedge"]);

/**
 * One member's row at an obstacle: what may be pressed from this seat, against
 * what, and why not.
 *
 * The member's own figure is the target. Who may try, and which figure that is,
 * is `proficiencyFor`: the Climbing holder's own `figure`, the mountaineer's
 * `ladder` (Climbing's ladder at his own level), or the assist's figure (the
 * ladder at the assisting mountaineer's level). A member with none of the three
 * throws the `figure` given, the actor's own Adventuring one, and the table's
 * Adventuring column is read only for whether they may try: the number it
 * holds is not the member's. A Climbing holder's pace (`paceRow`) raises the
 * target by its size, and a pace whose size is gone refuses the row as an
 * absence rather than throwing at the base pace's target. An assisted member
 * past the mountaineer's cap is refused as a permission, and one whose
 * mountaineer's cap is not imported as an absence. A member who holds Cat
 * Burglary adds the term its own row gives (`traverse`) to the target on a
 * narrow or precarious ledge, whichever way in they take; a holder whose row
 * carries no figure is refused as an absence there, with no target.
 *
 * @param {object} o
 * @param {string} o.kind a key of OBSTACLES
 * @param {boolean} [o.ropeFixed] a rope is fixed to the face
 * @param {boolean} [o.rigged] the rope the obstacle is crossed on is rigged (a rappel's or a crawling traverse's); false refuses the row as a permission, and the default leaves every other obstacle unasked
 * @param {boolean} [o.overload] the load on the traverse is more than its ropes bear; refuses the row as a permission
 * @param {number|string|null} [o.feet] the obstacle's length; blank is one stretch
 * @param {boolean} [o.climbing] the member holds Climbing
 * @param {boolean} [o.catBurglary] the member holds Cat Burglary
 * @param {{holds?: boolean, kit?: boolean}} [o.mountaineer] the member holds Mountaineering, and carries the kit
 * @param {{holds?: boolean, kit?: boolean, assistantKit?: boolean, figure?: object|null, cap?: number|null,
 *   rank?: number}|null} [o.assist] the member's mountaineer, as `proficiencyFor` reads it; `figure`
 *   is the throw at his level for this member, `cap` how many he leads and `rank` this member's place among them
 * @param {{target: number|null, parts?: object[]}|null} [o.figure] the member's
 *   `resolveCheck` result for `CLIMB_CHECK`, null when none resolved
 * @param {{target: number|null, parts?: object[]}|null} [o.ladder] the member's Climbing throw at their own level, for a mountaineer who holds no Climbing
 * @param {{naturalMax: number}|null} [o.leaderFace] the natural result at or below which a mountaineer's own throw fails, from his proficiency's row
 * @param {{bonus: number|null}|null} [o.traverse] Cat Burglary's balancing-traverse term for a holder (`catBurglaryTerm`), null for a member who holds none; a `bonus` of null is a row with no figure
 * @param {number} [o.judgeMod] the Judge's throw modifier; positive lowers the target
 * @param {{judge?: boolean, owns?: boolean}} [o.seat] who is pressing
 * @param {string|null} [o.standing] `down`, `leftBehind` or `detached`, else null
 * @param {{state?: string, covered?: number, throws?: number, pace?: string}|null} [o.member] the member's crossing record
 * @returns {{kind: string, effective: string|null, stretches: number|null, target: number|null,
 *   judgeMod: number, parts: object[], figure: object|null, covered: number, throws: number, state: string,
 *   refusal: {cls: string, reason: string}|null, can: boolean, warn: boolean, overCap: boolean,
 *   pace: object, proficiency: object, plan: object|null, unknown: string[]}}
 *   `traverse` is the term applied, null off a ledge or for a member who holds none. `balanceDue` is whether the record owes a balance save, which refuses the throw as a permission (`balanceRow`). `overCap` is whether the member is assisted and past their mountaineer's cap, whichever refusal the row reports first. `figure` is the throw the target was read from (the one of the way in the member takes). `pace` is
 *   `paceRow`'s answer for the member and `proficiency` is `proficiencyFor`'s. `plan` is what
 *   `readThrow` takes and is null while `can` is false; its `overRefusal` is true where a Judge goes
 *   ahead over a permission refusal, its `pace` and `paceSize` are the pick in force and what it
 *   added to the target, its `held` is the member's own proficiencies and kit, and its `leaderFace`
 *   is set only where the member holds both proficiencies, carries the kit, is not assisted and is at
 *   the base pace. `unknown` names each figure missing: `stretchFeet`, `spelunking`, `figure`, `pace`,
 *   `mountaineeringCap`, `catBurglaryTerm`.
 */
export function memberRow({
  kind, ropeFixed = false, rigged = true, overload = false, feet = null, climbing = false, catBurglary = false, mountaineer = {}, assist = null, figure = null, ladder = null,
  leaderFace = null, traverse = null, judgeMod = 0, seat = {}, standing = null, member = null,
} = {}) {
  const state = member?.state ?? "climbing";
  const stretches = throwsFor(feet);
  const proficiency = proficiencyFor({ climbing, catBurglary, mountaineer, assist });
  const used = proficiency.route === "assist" ? assist?.figure : proficiency.route === "mountaineer" ? ladder : figure;
  const own = Number.isFinite(used?.target) ? used.target : null;
  const mod = Number(judgeMod) || 0;
  const base = obstaclePlan({ kind, proficient: proficiency.route !== null, classThrow: own, ropeFixed });

  const unknown = [];
  const refusals = seatRefusals({ seat, standing, state });
  // A member whose balance save is due waits on it: a player's throw is blocked, a Judge's warned, and Throw all leaves them.
  const balanceDue = member?.balance?.due === true;
  if (balanceDue) refusals.push({ cls: REFUSAL.permission, reason: "balanceDue" });
  // A rope nobody rigged, and a traverse loaded past what its ropes bear, are the Judge's to overrule: blocked for a player, a warning for a Judge.
  if (!rigged) refusals.push({ cls: REFUSAL.permission, reason: "noRope" });
  if (overload) refusals.push({ cls: REFUSAL.permission, reason: "overload" });
  if (stretches === null) {
    refusals.push({ cls: REFUSAL.absence, reason: "stretch" });
    unknown.push("stretchFeet");
  }
  if (base.reason === "unknown") refusals.push({ cls: REFUSAL.absence, reason: "kind" });
  if (base.reason === "notImported") {
    refusals.push({ cls: REFUSAL.absence, reason: "table" });
    unknown.push("spelunking");
  }
  if (own === null && base.reason !== "unknown") {
    refusals.push({ cls: REFUSAL.absence, reason: "figure" });
    unknown.push("figure");
  }
  if (base.reason === "notPermitted") refusals.push({ cls: REFUSAL.permission, reason: "notPermitted" });
  // A Mountaineering holder with no kit marked and no other way in is the Judge's to confirm: blocked for a player, a warning for a Judge.
  if (proficiency.route === null && mountaineer?.holds === true) refusals.push({ cls: REFUSAL.permission, reason: "noKit" });
  let overCap = false;
  if (proficiency.route === "assist") {
    const cap = Number.isFinite(assist?.cap) ? assist.cap : null;
    if (cap === null) {
      refusals.push({ cls: REFUSAL.absence, reason: "cap" });
      unknown.push("mountaineeringCap");
    } else if ((Number(assist?.rank) || 0) > cap) {
      overCap = true;
      refusals.push({ cls: REFUSAL.permission, reason: "overCap" });
    }
  }
  const effective = base.effective ?? null;
  const term = traverse && TRAVERSES.includes(effective ?? kind) ? traverse : null;
  const termBlank = Boolean(term) && !Number.isFinite(term.bonus);
  if (termBlank) {
    refusals.push({ cls: REFUSAL.absence, reason: "term" });
    unknown.push("catBurglaryTerm");
  }
  const pace = paceRow({ kind: effective ?? kind, holds: climbing, pick: member?.pace, seat, standing, state });
  if (pace.penalty === null) {
    refusals.push({ cls: REFUSAL.absence, reason: "pace" });
    unknown.push("pace");
  }

  const { refusal, can, warn } = settle(refusals, seat?.judge);
  const target = own === null || termBlank ? null : own - mod - (term?.bonus ?? 0) + (pace.penalty ?? 0);
  const face = Number.isFinite(leaderFace?.naturalMax) && proficiency.held.climbing && proficiency.held.mountaineering && !proficiency.assisted && !pace.pick
    ? { naturalMax: leaderFace.naturalMax }
    : null;
  return {
    kind,
    effective,
    stretches,
    target,
    judgeMod: mod,
    parts: used?.parts ?? [],
    figure: used ?? null,
    covered: Math.max(0, Number(member?.covered) || 0),
    throws: Math.max(0, Number(member?.throws) || 0),
    state,
    refusal,
    can,
    warn,
    overCap,
    balanceDue,
    traverse: term,
    pace,
    proficiency,
    plan: can
      ? {
          kind, effective, obstacle: base.obstacle, permitted: true, target, reason: null, overRefusal: warn, pace: pace.pick, paceSize: pace.penalty ?? 0,
          held: proficiency.held, leaderFace: face, proficient: base.proficient || (base.permitted && figure?.proficient === true),
        }
      : null,
    unknown,
  };
}

/**
 * Where one throw leaves a member: `obstacleStep` on the member's record. The
 * record is `{state, covered, throws, last}`, `state` being `climbing` while
 * the member is on the obstacle, `across` or `fell` once nothing is left to
 * throw, and `stalled` after a miss that covered no ground. A stalled member's
 * throw, which a Judge's ruling brings in, continues from the stretches
 * covered. A member who is across or fell takes no step and comes back as they
 * stood; a stretch count that is no count stalls the member. A miss keeps in
 * `last` the outcome row it read (`outcomeRow`, `{kind, which}`) and never the
 * row's words, which are read from the table at render, `lifted`, whether
 * the member's exemption lifted the fall that row names, and `caught`, whether
 * a second throw caught it.
 *
 * @param {object} o
 * @param {{state?: string, covered?: number, throws?: number, last?: object}|null} [o.member]
 * @param {number|null} o.stretches stretches the obstacle takes
 * @param {object} o.read a `readThrow` result
 * @param {number} [o.natural] the die's face, kept in `last`
 * @param {number} [o.total] the throw's total, kept in `last`
 * @returns {{state: string, covered: number, throws: number, last: object|null}}
 */
export function stepMember({ member = null, stretches = null, read = null, natural = null, total = null } = {}) {
  const covered = Math.max(0, Number(member?.covered) || 0);
  const throws = Math.max(0, Number(member?.throws) || 0);
  const kept = { state: member?.state ?? "climbing", covered, throws, last: member?.last ?? null };
  if (SETTLED.includes(kept.state)) return kept;
  const count = Number(stretches);
  if (!(count > 0)) return { ...kept, state: STALLED, throws: throws + 1 };
  const stepped = obstacleStep({ covered, stretches: count, read });
  return {
    state: stepped.step === "covered" ? "climbing" : stepped.step,
    covered: stepped.covered,
    throws: throws + 1,
    last: {
      natural: Number.isFinite(natural) ? natural : null,
      total: Number.isFinite(total) ? total : null,
      success: read?.success === true,
      botch: read?.botch === true,
      lifted: Boolean(read?.lifted),
      caught: read?.caught === true,
      outcomeRow: read?.outcomeRow ?? null,
    },
  };
}

/**
 * How far a member falls, and what the fall deals.
 *
 * On a climb or a rappel the distance is the stretches made times the stretch,
 * plus the imported share of the stretch in progress (RR 269). The stretch in
 * progress is the imported one, or the part of the length left where the length
 * is not a whole number of stretches. Any other way across has no height of its
 * own, so the distance is the depth the Judge gives.
 *
 * `feet` and `damage` are null with the missing figure named in `unknown`
 * (`stretchFeet`, `climbFallShare`, `depth`, `fall`) while any figure the answer rests on is
 * absent; a fall too short to deal a die has a distance and no damage.
 *
 * @param {object} o
 * @param {string} o.kind the obstacle as planned (`plan.effective`)
 * @param {number} [o.covered] stretches made before the throw that failed
 * @param {number|string|null} [o.feet] the obstacle's length; blank is one stretch
 * @param {number|string|null} [o.depth] the Judge's depth, for a way across that has none of its own
 * @returns {{feet: number|null, damage: string|null, unknown: string[], parts: Array<{key: string, value: number}>}}
 */
export function fallFromClimb({ kind, covered = 0, feet = null, depth = null } = {}) {
  if (!OBSTACLES[kind]) return { feet: null, damage: null, unknown: ["kind"], parts: [] };
  const unknown = [];
  const parts = [];
  let drop = null;
  if (CLIMBS.includes(kind)) {
    const stretch = stretchFeet();
    const share = climbFallShare();
    if (stretch === null) unknown.push("stretchFeet");
    if (share === null) unknown.push("climbFallShare");
    if (stretch !== null && share !== null) {
      // A belayer standing across has made the last stretch, which may be a part of one.
      const made = Math.max(0, Number(covered) || 0) * stretch;
      const done = Number(feet) > 0 ? Math.min(made, Number(feet)) : made;
      const length = Number(feet) > 0 ? Number(feet) : stretch;
      const attempted = Math.min(stretch, Math.max(0, length - done));
      parts.push({ key: "covered", value: done }, { key: "midpoint", value: attempted * share });
      drop = done + attempted * share;
    }
  } else if (Number(depth) > 0) {
    drop = Number(depth);
    parts.push({ key: "depth", value: drop });
  } else {
    unknown.push("depth");
  }
  if (drop === null) return { feet: null, damage: null, unknown, parts };
  const dealt = pitDamage(drop, false, { fall: fallFigures(), spike: null });
  return { feet: drop, damage: dealt.formula, unknown: [...unknown, ...dealt.unknown], parts };
}

/**
 * What a climber's fall deals when a belayer failed to slow it: the fall is the
 * length of the rope, through the same dice as any other fall. A blank rope has
 * no length to fall, so `feet` and `damage` are null with `rope` named unknown.
 *
 * @param {number|string|null} rope the rope's length in feet
 * @returns {{feet: number|null, damage: string|null, unknown: string[], parts: Array<{key: string, value: number}>}}
 */
export function fallFromRope(rope = null) {
  const drop = Number(rope) > 0 ? Number(rope) : null;
  if (drop === null) return { feet: null, damage: null, unknown: ["rope"], parts: [] };
  const dealt = pitDamage(drop, false, { fall: fallFigures(), spike: null });
  return { feet: drop, damage: dealt.formula, unknown: dealt.unknown, parts: [{ key: "rope", value: drop }] };
}

/**
 * What a fall over empty space deals when its distance is the depth the Judge
 * gave: the fall `landingOutcome` reports for the empty footing, without the
 * shortfall die, which only a landing that slipped rolls. A blank depth reads
 * unknown and nothing is dealt.
 *
 * @param {number|string|null} depth the drop, in feet
 * @returns {{feet: number|null, damage: string|null, unknown: string[], parts: Array<{key: string, value: number}>}}
 */
export function fallFromDepth(depth = null) {
  const out = landingOutcome({ footing: "empty", depth });
  const drop = Number(depth) > 0 ? Number(depth) : null;
  return { feet: out.feet, damage: out.damage, unknown: out.unknown.filter((key) => key !== "shortfallDie"), parts: drop ? [{ key: "depth", value: drop }] : [] };
}

/* -------------------------------------------- */
/*  The balance save                            */
/* -------------------------------------------- */

/** The save a member on a narrow or precarious ledge owes when hurt (RR ch. 6, Spelunking); the system's own key is read from it at the roll. */
export const BALANCE_SAVE = "paralysis";

/**
 * Whether a fall of hit points puts a balance save due on a member: they are on
 * a narrow or precarious ledge, have thrown, are not across or fell, and are not
 * already waiting on one. A jump's precarious landing is no ledge and owes none here.
 *
 * @param {object} o
 * @param {string} o.kind the obstacle as planned (`row.effective ?? crossing.kind`)
 * @param {{state?: string, throws?: number, balance?: {due?: boolean}}|null} [o.member] the member's crossing record
 */
export function balanceOwed({ kind, member = null } = {}) {
  return TRAVERSES.includes(kind) && (Number(member?.throws) || 0) > 0 && !SETTLED.includes(member?.state) && member?.balance?.due !== true;
}

/**
 * A member's balance save for a seat: whether it is due, the figure to meet and
 * who may roll it. Who may roll is the owner (a Judge always), for a member who
 * is not across or fell; a member who is down, left behind or detached blocks a
 * player and warns a Judge, as a throw does, and a stalled one does not, since
 * the save is no stretch. A save the sheet has no cell for is refused for every
 * seat, and a Cat Burglary holder whose row carries no figure is an absence for
 * every seat, with no target.
 *
 * @param {object} o
 * @param {{state?: string, balance?: {due?: boolean}}|null} [o.member] the member's crossing record
 * @param {{judge?: boolean, owns?: boolean}} [o.seat]
 * @param {string|null} [o.standing] `down`, `leftBehind` or `detached`, else null
 * @param {{bonus: number|null}|null} [o.term] what Cat Burglary adds to the save for a holder (`catBurglarySaveTerm`), null for a member who holds none; a `bonus` of null is a row with no figure
 * @param {number|null} [o.base] the save's figure before the term, null where the sheet has none
 * @returns {{due: boolean, base: number|null, bonus: number, target: number|null, term: object|null,
 *   refusal: {cls: string, reason: string}|null, can: boolean, warn: boolean, unknown: string[]}}
 */
export function balanceRow({ member = null, seat = {}, standing = null, term = null, base = null } = {}) {
  const due = member?.balance?.due === true;
  const state = member?.state ?? "climbing";
  const refusals = seatRefusals({ seat, standing, state: SETTLED.includes(state) ? state : "climbing" });
  const unknown = [];
  if (!due) refusals.push({ cls: REFUSAL.seat, reason: "notDue" });
  const figure = Number.isFinite(base) ? base : null;
  if (figure === null) refusals.push({ cls: REFUSAL.seat, reason: "noCell" });
  const termBlank = Boolean(term) && !Number.isFinite(term.bonus);
  if (termBlank) {
    refusals.push({ cls: REFUSAL.absence, reason: "term" });
    unknown.push("catBurglaryTerm");
  }
  const { refusal, can, warn } = settle(refusals, seat?.judge);
  const bonus = termBlank ? 0 : Number(term?.bonus) || 0;
  return { due, base: figure, bonus, target: figure === null || termBlank ? null : figure - bonus, term, refusal, can, warn, unknown };
}

/**
 * Where a balance save leaves a member: the record's change, for
 * `writeMemberPatches`. The save is answered, so it is no longer due and its
 * total is kept as `balance.last`; a failed one marks the member fallen. A fall
 * from the crossing's depth is reported on the card and never applied.
 *
 * @param {object} o
 * @param {boolean} o.success
 * @param {number|null} [o.natural] the die's face
 * @param {number|null} [o.total] the save's total
 * @param {number|null} [o.target] the figure it met
 * @returns {{set: object, unset: string[]}}
 */
export function balanceStep({ success, natural = null, total = null, target = null } = {}) {
  const last = { natural: Number.isFinite(natural) ? natural : null, total: Number.isFinite(total) ? total : null, target: Number.isFinite(target) ? target : null, success: success === true };
  return { set: { "balance.last": last, ...(success === true ? {} : { state: "fell" }) }, unset: ["balance.due"] };
}

/* -------------------------------------------- */
/*  The rounds a crossing spends                */
/* -------------------------------------------- */

/** What a stored or billed figure is rounded to, and the slack under a whole round that is not owed. */
const ROUND_STEP = 1e-6;

/** A rounds figure at the precision the record keeps. */
const settle6 = (n) => Math.round(n * 1e6) / 1e6;

/**
 * The feet one more throw crosses: the imported stretch, or what is left of the
 * length where the last stretch is short. Null while the length is blank or not
 * a positive number, or the stretch is not imported: the throw is then made and
 * spends nothing, since no distance stands behind a time.
 *
 * @param {object} o
 * @param {number|string|null} o.length the obstacle's length in feet
 * @param {number} [o.covered] stretches made before this throw
 * @returns {number|null}
 */
export function stretchFeetAt({ length = null, covered = 0 } = {}) {
  const stretch = stretchFeet();
  const whole = typeof length === "string" && length.trim() === "" ? NaN : Number(length);
  if (stretch === null || !(whole > 0)) return null;
  const left = whole - Math.max(0, Number(covered) || 0) * stretch;
  return Math.max(0, Math.min(stretch, left));
}

/** A named speed as feet per round: exploration is a figure per turn, the others per round. Null for a name no pace reads or a speed that is no positive number. */
function feetPerRound(speeds, name) {
  if (!PACE_SPEEDS.includes(name)) return null;
  const speed = Number(speeds?.[name]);
  if (!Number.isFinite(speed) || speed <= 0) return null;
  return name === "exploration" ? speed / roundsPerTurn() : speed;
}

/** A rate cell `{share, speed}` against a member's speeds: `{share, speed, perRound}`, or null where the speed is not known. */
function rateAt(cell, speeds) {
  const per = cell ? feetPerRound(speeds, cell.speed) : null;
  return per === null ? null : { share: cell.share, speed: cell.speed, perRound: cell.share * per };
}

/**
 * What a press costs in time, as a rate or a duration, from the imported
 * figures alone; null wherever the one it needs is not imported, so the press
 * spends nothing and never a stand-in.
 *
 *  - `advance: "success"`, an obstacle that prices paces: the member's pace
 *    cell of `paceRates`, the base pace's being the exploration-speed branch
 *    that a party outside a fight moves at. No fallback to the grid's row for
 *    a pace nobody imported.
 *  - `advance: "success"`, an obstacle with no pace paragraph (the rappel): the
 *    grid's success row.
 *  - `advance: "fail"`, a miss that still covers ground: the grid's failed-throw row.
 *  - `advance: "miss"`, a miss that covers none: the outcome's own duration.
 *
 * @param {object} o
 * @param {string} o.kind the obstacle as planned
 * @param {string|null} [o.pace] the member's pick, null for the base pace
 * @param {"success"|"fail"|"miss"} [o.advance]
 * @param {{exploration?: number, combat?: number, run?: number}} [o.speeds] the member's speeds: exploration per turn, the others per round
 * @param {{rounds?: number}|null} [o.outcome] the imported outcome of a miss
 * @returns {{share: number, speed: string, perRound: number}|{rounds: number}|null}
 */
export function pressRate({ kind, pace = null, advance = "success", speeds = {}, outcome = null } = {}) {
  if (advance === "miss") {
    const rounds = Number(outcome?.rounds);
    return Number.isFinite(rounds) && rounds > 0 ? { rounds } : null;
  }
  if (advance === "fail") return rateAt(progressRate(kind, "fail"), speeds);
  const rates = paceRates(kind);
  if (!rates) return rateAt(progressRate(kind, "success"), speeds);
  return rateAt(rates[paceOfPick(pace) ?? "normal"], speeds);
}

/**
 * The rounds one throw spends, where `stepMember` left the member: a fall
 * spends none, a miss that covered no ground its outcome's own duration, a
 * stretch covered its feet over the rate of the press. `rounds` is null where a
 * figure is missing; `part` is the working, kept on the record so a tooltip
 * shows what was used and not what is imported now.
 *
 * @param {object} o
 * @param {string} o.kind the obstacle as planned
 * @param {string|null} [o.pace]
 * @param {object} [o.speeds] as `pressRate`
 * @param {number|string|null} [o.length] the obstacle's length in feet
 * @param {number} [o.before] stretches covered before the throw
 * @param {{state: string, covered: number}} o.stepped `stepMember`'s answer
 * @param {{success?: boolean, outcome?: object|null}} o.read `readThrow`'s answer
 * @returns {{rounds: number|null, part: {rounds: number, feet?: number, share?: number, speed?: string, miss?: boolean}|null}}
 */
export function pressRounds({ kind, pace = null, speeds = {}, length = null, before = 0, stepped = null, read = null } = {}) {
  if (!stepped || stepped.state === "fell") return { rounds: 0, part: null };
  const advanced = (Number(stepped.covered) || 0) > Math.max(0, Number(before) || 0);
  if (!advanced) {
    const miss = pressRate({ kind, advance: "miss", outcome: read?.outcome });
    return miss ? { rounds: miss.rounds, part: { rounds: miss.rounds, miss: true } } : { rounds: null, part: null };
  }
  const feet = stretchFeetAt({ length, covered: before });
  const rate = pressRate({ kind, pace, advance: read?.success ? "success" : "fail", speeds });
  if (feet === null || rate === null) return { rounds: null, part: null };
  const rounds = feet / rate.perRound;
  return { rounds, part: { rounds, feet, share: rate.share, speed: rate.speed } };
}

/**
 * What a member's record takes from a press: the elapsed rounds grown by the
 * press, rounded to the precision the record keeps, and the press's working
 * appended. Null where the press spent nothing.
 *
 * @param {{elapsed?: number, timed?: object[]}|null} member the record before the press
 * @param {{rounds: number|null, part: object|null}} spent a `pressRounds` answer
 * @returns {{elapsed: number, timed: object[]}|null}
 */
export function timedStep(member, spent) {
  if (!spent?.part || !Number.isFinite(spent.rounds)) return null;
  const timed = Array.isArray(member?.timed) ? member.timed : [];
  return {
    elapsed: settle6((Number(member?.elapsed) || 0) + spent.rounds),
    timed: [...timed, { ...spent.part, rounds: settle6(spent.part.rounds) }],
  };
}

/**
 * The time the crossing as a whole has taken, in rounds: the slowest member's,
 * counted once, after the rig's time. Members cross together, so their times
 * overlap and are not added; the rig is built before any of them crosses, so its
 * time is added to theirs. One place, so a ruling that sequences them differently
 * changes one line.
 *
 * @param {object|object[]|null} records the members' crossing records, by actor id or as a list
 * @param {number} [rigElapsed] the rounds the rig spent (`crossing.rig.elapsed`)
 * @returns {number}
 */
export function crossingElapsed(records, rigElapsed = 0) {
  const list = Array.isArray(records) ? records : Object.values(records ?? {});
  const rig = Number(rigElapsed);
  return (Number.isFinite(rig) && rig > 0 ? rig : 0) + list.reduce((most, record) => {
    const n = Number(record?.elapsed);
    return Number.isFinite(n) && n > most ? n : most;
  }, 0);
}

/**
 * The whole rounds the clock is owed: the elapsed time, rounded up, less what has
 * been billed. The elapsed time arrives as the records keep it, to a millionth, and
 * a figure within a millionth over a whole round is not owed the next one, and the billed count only grows, whatever the elapsed time does
 * after a member leaves.
 *
 * @param {number} elapsed the crossing's elapsed rounds (`crossingElapsed`)
 * @param {number} [billed] whole rounds already billed
 * @returns {{due: number, billed: number}} `billed` is the count after paying `due`
 */
export function roundsDue(elapsed, billed = 0) {
  const owed = Math.max(0, Math.ceil((Number(elapsed) || 0) - ROUND_STEP));
  const paid = Math.max(0, Math.floor(Number(billed) || 0));
  const now = Math.max(paid, owed);
  return { due: now - paid, billed: now };
}

/**
 * One member's row against a gap: `canClear`'s answer whole, with what this
 * seat may do about it. An unreachable gap is a permission refusal, so a Judge
 * is warned and a player is stopped; a jump whose figures are not imported is an
 * absence refusal and stops every seat.
 *
 * @param {number} gapFeet the distance to be cleared
 * @param {object} [o]
 * @param {object} [o.options] `canClear`'s options: dex, encumbrance, acrobatics, level, dexCap, runningStart, runSpeed
 * @param {{judge?: boolean, owns?: boolean}} [o.seat] who is pressing
 * @param {string|null} [o.standing] `down`, `leftBehind` or `detached`, else null
 * @param {{state?: string, jump?: {footing?: string}}|null} [o.member] the member's crossing record; a jumper who is
 *   across or fell has nothing left to jump, and one hanging at the edge climbs up (`climbUpRow`) instead
 * @returns {object} the `canClear` result with `refusal`, `can` and `warn`
 */
export function jumpRow(gapFeet, { options = {}, seat = {}, standing = null, member = null } = {}) {
  const cleared = canClear(gapFeet, options);
  const refusals = seatRefusals({ seat, standing, state: SETTLED.includes(member?.state) ? member.state : null });
  if (isHanging(member) && !SETTLED.includes(member?.state)) refusals.push({ cls: REFUSAL.seat, reason: HANGING });
  if (cleared.verdict === "unknown") refusals.push({ cls: REFUSAL.absence, reason: "jump" });
  if (cleared.verdict === "impossible") refusals.push({ cls: REFUSAL.permission, reason: "impossible" });
  return { ...cleared, ...settle(refusals, seat?.judge) };
}

/**
 * What a jump row offers about the landing: `landingSave`'s answer, and whether
 * the row's own refusals let a seat press it. A plain landing asks for no
 * throw, so nothing is offered; a precarious one, or a charging jump, asks for
 * the save. The save inherits the row's refusals whole: an unknown jump stops
 * every seat, an unreachable gap warns a Judge and stops a player. An acrobat
 * whose Acrobatics row carries no figure is an absence refusal of the landing's
 * own (`landingTerm`), so no save is rolled against a guess; it bites only
 * where the landing asks for a save.
 *
 * @param {{can: boolean, warn: boolean}} row a `jumpRow` result
 * @param {object} [o]
 * @param {boolean} [o.precarious] the setup marks the far side precarious
 * @param {boolean} [o.charging] the jump is made charging
 * @param {boolean} [o.acrobatics] the member holds Acrobatics
 * @param {number|null} [o.saveBonus] what the member's Acrobatics row adds to the save (`proficiencyTerm`); null for an acrobat is an absence
 * @returns {{needed: boolean, save: string, bonus: number|null, unknown: string[],
 *   refusal: {cls: string, reason: string}|null, can: boolean, warn: boolean}}
 *   `refusal` is the landing's own absence, null where the row's refusal stands
 */
export function landingRow(row, { precarious = false, charging = false, acrobatics = false, saveBonus = null } = {}) {
  const asked = landingSave({ precarious, charging, acrobatics, saveBonus });
  const blank = asked.needed && asked.bonus === null;
  const can = asked.needed && Boolean(row?.can) && !blank;
  return {
    ...asked,
    unknown: blank ? ["landingTerm"] : [],
    refusal: blank ? { cls: REFUSAL.absence, reason: "landingTerm" } : null,
    can,
    warn: can && Boolean(row?.warn),
  };
}

/** The footings a Judge picks after a failed landing, in the order a pick lists them. */
export const FOOTINGS = Object.freeze(["solid", "edge", "empty"]);

/** The state each footing leaves a jumper in: on solid ground across, on the edge hanging, over empty space fell. */
export const FOOTING_STATE = Object.freeze({ solid: "across", edge: HANGING, empty: "fell" });

/**
 * What a failed landing costs on the footing the Judge picked: `landingFailure`
 * whole, with the footing and the fall's distance beside it. A footing that is
 * no footing answers null. A fall over empty space with no depth given has no
 * distance and names `depth` in `unknown`; nothing is rolled and no hit point
 * moves here.
 *
 * @param {object} o
 * @param {string} o.footing one of `FOOTINGS`
 * @param {number|string|null} [o.depth] the drop under a fall, in feet
 * @returns {{footing: string, outcome: string, shortBy: string|null, damage: string|null, feet: number|null, unknown: string[]}|null}
 */
export function landingOutcome({ footing, depth = null } = {}) {
  if (!FOOTINGS.includes(footing)) return null;
  const drop = Number(depth) > 0 ? Number(depth) : 0;
  const failure = landingFailure(footing, drop);
  const falls = failure.outcome === "fall";
  return {
    footing,
    ...failure,
    feet: falls && drop > 0 ? drop : null,
    unknown: falls && !drop ? [...failure.unknown, "depth"] : failure.unknown,
  };
}

/**
 * Whether a member's record is a jumper hanging at the gap's edge with a climb
 * up still to make: `hanging`, or `stalled` after a climb up that covered no
 * ground. A jumper who is across or fell is not.
 *
 * @param {{state?: string, jump?: {footing?: string}}|null} [member] the member's crossing record
 */
export function isHanging(member) {
  if (!member || SETTLED.includes(member.state)) return false;
  return member.state === HANGING || (member.state === STALLED && member.jump?.footing === "edge");
}

/**
 * A hanging jumper's row for the climb up: `memberRow` on `HANG_CLIMB`, one
 * stretch long (a blank length is one), the jumper's own figure the target and
 * a stalled climb up read as a stalled member. Everything `memberRow` answers
 * stands: the table's refusals, the three classes and the Judge's warning.
 *
 * @param {object} o
 * @param {boolean} [o.ropeFixed] a rope is fixed to the face
 * @param {boolean} [o.holds] the member holds Climbing
 * @param {{target: number|null, parts?: object[]}|null} [o.figure] `resolveCheck` for `CLIMB_CHECK`
 * @param {{judge?: boolean, owns?: boolean}} [o.seat] who is pressing
 * @param {string|null} [o.standing] `down`, `leftBehind` or `detached`, else null
 * @param {{state?: string, throws?: number}|null} [o.member] the member's crossing record
 * @returns {object} a `memberRow` result
 */
export function climbUpRow({ ropeFixed = false, holds = false, figure = null, seat = {}, standing = null, member = null } = {}) {
  return memberRow({
    kind: HANG_CLIMB,
    ropeFixed,
    feet: null,
    climbing: holds,
    figure,
    seat,
    standing,
    member: { state: member?.state === STALLED ? STALLED : "climbing", covered: 0, throws: member?.throws ?? 0 },
  });
}

/**
 * Where a rolled jump leaves the jumper, from the distance the die gave, the
 * gap, the landing save (where one was asked) and the feet a failed landing
 * fell short by.
 *
 * A distance that reaches the gap lands, and with no save asked, or one made,
 * the jumper is across. A distance that does not reach it falls short of the
 * far side by the difference and over empty space. A failed landing slips back
 * by the shortfall, and where that leaves the jumper against the far edge is
 * the footing: past it, solid ground and prone; exactly on it, the edge and
 * hanging; short of it, empty space and a fall, whose distance is the
 * Judge's depth. Footing names and what each costs are `landingFailure`'s.
 *
 * `footing` is null where the jumper is across clean, or where the failed
 * landing's slip was not rolled (`unknown` names the shortfall die). A short
 * jump rolls no save and no slip, so its `unknown` never names the die.
 *
 * @param {object} o
 * @param {number} o.gap the distance to be cleared, in feet
 * @param {number} o.distance the distance the die gave, in feet
 * @param {{passed: boolean}|null} [o.save] the landing save, null where none was asked
 * @param {number|null} [o.slip] the feet a failed landing fell short by
 * @param {number|string|null} [o.depth] the drop under a fall, in feet
 * @returns {{gap: number, distance: number, clears: boolean, shortBy: number, saved: boolean|null, slip: number|null,
 *   position: number|null, footing: string|null, outcome: string|null, state: string,
 *   feet: number|null, damage: string|null, unknown: string[]}|null} null where the gap or the distance is no figure
 */
export function jumpResult({ gap, distance, save = null, slip = null, depth = null } = {}) {
  const need = Number(gap);
  const reach = distance === null || distance === undefined ? NaN : Number(distance);
  if (!(need > 0) || !Number.isFinite(reach)) return null;
  const clears = reach >= need;
  const base = { gap: need, distance: reach, clears, shortBy: clears ? 0 : need - reach, saved: save ? save.passed === true : null };
  const across = { slip: null, position: reach - need, footing: null, outcome: null, state: "across", feet: null, damage: null, unknown: [] };
  if (clears && (!save || save.passed)) return { ...base, ...across };
  const slipped = clears ? (slip === null || slip === undefined ? NaN : Number(slip)) : 0;
  if (!Number.isFinite(slipped)) {
    return { ...base, ...across, state: LANDING, position: null, unknown: ["shortfallDie"] };
  }
  const position = reach - slipped - need;
  const footing = Math.abs(position) < 1e-9 ? "edge" : position > 0 ? "solid" : "empty";
  const failure = landingOutcome({ footing, depth });
  return {
    ...base,
    slip: clears ? slipped : null,
    position,
    footing,
    outcome: failure.outcome,
    state: FOOTING_STATE[footing],
    feet: failure.feet,
    damage: failure.damage,
    unknown: clears ? failure.unknown : failure.unknown.filter((key) => key !== "shortfallDie"),
  };
}

/**
 * A `jumpResult` with the footing a Judge picked in place of the one the
 * attempt reached: the footing, what it costs and the state it implies, with
 * the distance, the slip and the position left as rolled. A result that is no
 * result, or a footing that is no footing, comes back unchanged.
 *
 * @param {object|null} result a `jumpResult` answer
 * @param {string|null} footing one of `FOOTINGS`
 * @param {number|string|null} [depth] the drop under a fall, in feet
 * @returns {object|null}
 */
export function withFooting(result, footing, depth = null) {
  const failure = landingOutcome({ footing, depth });
  if (!result || !failure) return result;
  return {
    ...result,
    footing,
    outcome: failure.outcome,
    state: FOOTING_STATE[footing],
    feet: failure.feet,
    damage: failure.damage,
    unknown: failure.unknown.filter((key) => key !== "shortfallDie"),
  };
}

/** Whether a stamp `{combatId, round}` is this turn's: the same fight and the same round. */
export const sameTurn = (stamp, turn) => Boolean(stamp) && Boolean(turn) && stamp.combatId === turn.combatId && stamp.round === turn.round;

/** Whether a stamp is no later than this turn: the same fight, and a round that has not moved past the stamp's. */
export const notLater = (stamp, turn) => Boolean(stamp) && Boolean(turn) && stamp.combatId === turn.combatId && turn.round <= stamp.round;

/** The state of a swimmer who is afloat, with a throw to make each round. */
export const SWIMMING = "swimming";

/** The state of a swimmer whose throw failed: no actions, no more throws, sinking until rescued or out of breath. */
export const DROWNING = "drowning";

/**
 * One swimmer's row for the round: the throw the water asks, the pace a success
 * allows, what drowning would cost and, for a member who is drowning, what a
 * rescuer lifts.
 *
 * A creature with a swim speed of its own takes no throw (`skip` is `swimSpeed`)
 * and paces at that speed. A holder of Swimming whose target reaches nothing
 * takes none either (`skip` is `proficiency`); anyone else with a target of
 * nothing still throws. A drowning member takes no throw and no pace. `can`
 * says a throw may be pressed from this seat, which a skipped row never offers.
 *
 * A holder whose proficiency row carries no figure is an absence refusal, so no throw is
 * rolled against a guess. A water penalty the page does not let a Judge set
 * (`waterPenaltyAllowed`) is a permission refusal: a player is stopped and a
 * Judge is warned. Every other figure is null on its own, with the missing
 * import named in that figure's own `unknown`, and refuses nothing. Each figure
 * carries the parts a tooltip lists, as `{key, value}` pairs the surface names
 * and cites.
 *
 * @param {object} o
 * @param {number|null} [o.encumbrance] the stone the member carries; null is a figure
 *   nobody has (a creature that carries nothing the module reads), an absence refusal
 * @param {boolean} [o.holds] the member holds Swimming
 * @param {number|null} [o.bonus] what the member's Swimming row adds (`swimmingTerm`); null for a holder is an absence
 * @param {{combat: number|null, run: number|null}|null} [o.own] the member's own
 *   swim speed (`ownSwimSpeed`)
 * @param {{combat?: number, run?: number}} [o.speeds] the member's combat and
 *   running speed in feet, whose share a swimmer makes
 * @param {number|null} [o.conMod] the member's Constitution modifier, for their breath;
 *   null means the member has no Constitution part (a monster whose score is blank), counted as 0 and not listed
 * @param {number|string|null} [o.penalty] the water penalty as a size
 * @param {string[]} [o.conditions] keys of `WATER` ticked as its reason
 * @param {number} [o.judgeMod] the Judge's modifier to the target
 * @param {{stone: number|null}|null} [o.hauled] the body this member is carrying
 *   to the surface (`rescueStone`), added to what they carry; null stone is a
 *   figure not imported
 * @param {{combatId: string, round: number}|null} [o.turn] the round the throw is for, where a
 *   fight is running; a member whose `thrownAt` is this turn has no throw left
 * @param {{judge?: boolean, owns?: boolean}} [o.seat] who is pressing
 * @param {string|null} [o.standing] `down`, `leftBehind` or `detached`, else null
 * @param {{state?: string, drownedRounds?: number}|null} [o.member] the member's
 *   crossing record; `drownedRounds` is the rounds spent drowning so far
 * @returns {{kind: string, state: string, skip: string|null, target: number|null, needed: boolean|null,
 *   penalty: number, conditions: string[], parts: object[], refusal: {cls: string, reason: string}|null,
 *   can: boolean, warn: boolean, plan: object|null, unknown: string[],
 *   pace: {combat: number|null, run: number|null, share: number|null, own: boolean,
 *     parts: {combat: object[], run: object[]}, unknown: string[]}|null,
 *   drown: {active: boolean, rounds: number|null, feetPerRound: number|null, depthAtDeath: number|null,
 *     elapsed: number, left: number|null, depth: number|null, parts: object[], unknown: string[]},
 *   rescue: {stone: number|null, parts: object[], unknown: string[]}|null}}
 */
export function swimRow({
  encumbrance = 0, holds = false, bonus = null, own = null, speeds = {}, conMod = 0, penalty = 0, conditions = [], judgeMod = 0, hauled = null, turn = null,
  seat = {}, standing = null, member = null,
} = {}) {
  const state = member?.state ?? SWIMMING;
  const sinking = state === DROWNING;
  const exempt = [own?.combat, own?.run].some((feet) => Number(feet) > 0);
  const carried = encumbrance === null ? null : Math.max(0, Number(encumbrance) || 0);
  const lifted = hauled && Number.isFinite(hauled.stone) ? Math.max(0, hauled.stone) : 0;
  const stone = (carried ?? 0) + lifted;

  const refusals = seatRefusals({ seat, standing, state });
  if (sinking) refusals.push({ cls: REFUSAL.seat, reason: DROWNING });
  else if (turn && sameTurn(member?.thrownAt, turn)) refusals.push({ cls: REFUSAL.seat, reason: "thrown" });

  const thrown = swimmingThrow({ encumbrance: stone, proficient: holds, bonus, penalty, conditions, judgeMod });
  const unknown = [];
  const water = waterPenaltyAllowed(penalty);
  if (!exempt && !sinking) {
    if (carried === null) {
      refusals.push({ cls: REFUSAL.absence, reason: "stone" });
      unknown.push("encumbrance");
    }
    if (hauled && hauled.stone === null) {
      refusals.push({ cls: REFUSAL.absence, reason: "rescue" });
      unknown.push("carriedBodyStone");
    }
    if (thrown.unknown.length) {
      refusals.push({ cls: REFUSAL.absence, reason: "bonus" });
      unknown.push(...thrown.unknown);
    }
    if (!water.ok) refusals.push({ cls: REFUSAL.permission, reason: "penalty" });
  }

  const skip = exempt ? "swimSpeed" : thrown.needed === false ? "proficiency" : null;
  const { refusal, can: allowed, warn } = settle(refusals, seat?.judge);
  const blind = carried === null || (Boolean(hauled) && hauled.stone === null);
  const needed = exempt ? false : blind ? null : thrown.needed;
  const can = allowed && needed === true && !sinking;
  const target = exempt || blind ? null : thrown.target;

  const share = swimSpeedShare();
  const paceFor = (feet) => (Number(feet) > 0 && share !== null ? paceOf(feet) : null);
  const partsFor = (feet) => (Number(feet) > 0 && share !== null ? [{ key: "speed", value: Number(feet) }, { key: "share", value: share }] : []);
  let pace = null;
  if (exempt) {
    pace = { combat: own.combat, run: own.run, share: null, own: true, parts: { combat: [], run: [] }, unknown: [] };
  } else if (!sinking) {
    pace = {
      combat: paceFor(speeds?.combat), run: paceFor(speeds?.run), share, own: false,
      parts: { combat: partsFor(speeds?.combat), run: partsFor(speeds?.run) }, unknown: share === null ? ["swimSpeedShare"] : [],
    };
  }

  const breath = drowning({ conMod, encumbrance: stone });
  const elapsed = Math.max(0, Number(member?.drownedRounds) || 0);
  const perStone = sinkFeetPerStone();
  const base = breathRounds();
  const drownUnknown = [...(base === null ? ["breathRounds"] : []), ...(perStone === null ? ["sinkFeetPerStone"] : [])];
  const drown = {
    active: sinking,
    ...breath,
    elapsed,
    left: breath.rounds === null ? null : Math.max(0, breath.rounds - elapsed),
    depth: breath.feetPerRound === null ? null : elapsed * breath.feetPerRound,
    parts: [
      ...(base === null ? [] : [{ key: "breath", value: base }, ...(conMod === null ? [] : [{ key: "conMod", value: Number(conMod) || 0 }])]),
      { key: "encumbrance", value: stone },
      ...(perStone === null ? [] : [{ key: "sink", value: perStone }]),
    ],
    unknown: drownUnknown,
  };

  let rescue = null;
  if (sinking) {
    const body = carriedBody();
    rescue = {
      stone: rescueStone(stone),
      parts: body.stone === null || body.gearShare === null
        ? []
        : [{ key: "body", value: body.stone }, { key: "gear", value: stone }, { key: "gearShare", value: body.gearShare }],
      unknown: [...(body.stone === null ? ["carriedBodyStone"] : []), ...(body.gearShare === null ? ["carriedGearShare"] : [])],
    };
  }

  return {
    kind: "swim",
    state,
    skip,
    target,
    needed,
    penalty: water.size,
    conditions: thrown.conditions,
    parts: exempt || blind ? [] : [...thrown.parts, ...(lifted ? [{ key: "hauled", value: lifted }] : [])],
    refusal,
    can,
    warn: can && warn,
    plan: can ? { target, needed: true, conditions: thrown.conditions, overRefusal: warn, proficient: holds === true } : null,
    unknown,
    pace,
    drown,
    rescue,
  };
}

/**
 * Where one swimmer's throw leaves their record, as a patch: what to set, what
 * to unset, and the member a failed rescuer lets go. A success keeps the member
 * afloat. A failure makes them drowning with one round counted and, where a
 * fight is running, stamps that round so the member's own turn that round does
 * not count it again. A rescuer who fails drops the body they were lifting, so
 * the hauling link goes and the body they held is named in `released`.
 *
 * @param {object} o
 * @param {{throws?: number, hauling?: string}|null} [o.member] the member's record before the throw
 * @param {boolean} o.success the throw made its target
 * @param {number|null} [o.natural] the die's face, kept in `last`
 * @param {number|null} [o.total] the throw's total, kept in `last`
 * @param {{combatId: string, round: number}|null} [o.turn] the fight and round the throw is for, where one is running
 * @returns {{set: object, unset: string[], released: string|null}} keys of the member's record
 */
export function swimThrowStep({ member = null, success, natural = null, total = null, turn = null } = {}) {
  const throws = Math.max(0, Number(member?.throws) || 0) + 1;
  const set = { state: success ? SWIMMING : DROWNING, throws, last: { natural, total, success: Boolean(success) } };
  const unset = [];
  if (turn) set.thrownAt = { combatId: turn.combatId, round: turn.round };
  let released = null;
  if (!success) {
    set.drownedRounds = 1;
    if (turn) set.drownedAt = { combatId: turn.combatId, round: turn.round };
    else unset.push("drownedAt");
    unset.push("breathOut", "rescuer");
    if (member?.hauling) {
      unset.push("hauling");
      released = member.hauling;
    }
  }
  return { set, unset, released };
}

/**
 * What a drowning member's own turn adds: one round counted, once for each
 * round of a fight. A member who is not drowning, a turn with no fight, and a
 * turn no later than the one already counted (the Judge stepping back, the
 * tracker re-sorting) add nothing and answer null. The round the count reaches
 * the breath's last is reported once (`breathOut`), and never again.
 *
 * @param {object} o
 * @param {{state?: string, drownedRounds?: number, drownedAt?: object, breathOut?: boolean}|null} o.member
 * @param {{combatId: string, round: number}|null} o.turn
 * @param {number|null} o.rounds the member's breath in rounds (`drowning`), null until imported
 * @returns {{set: object, elapsed: number, left: number|null, breathOut: boolean}|null}
 */
export function swimTick({ member = null, turn = null, rounds = null } = {}) {
  if (member?.state !== DROWNING || !turn) return null;
  if (notLater(member.drownedAt, turn)) return null;
  const elapsed = Math.max(0, Number(member.drownedRounds) || 0) + 1;
  const left = rounds === null ? null : Math.max(0, rounds - elapsed);
  const breathOut = left === 0 && !member.breathOut;
  const set = { drownedRounds: elapsed, drownedAt: { combatId: turn.combatId, round: turn.round } };
  if (breathOut) set.breathOut = true;
  return { set, elapsed, left, breathOut };
}

/**
 * Whether a member may take a drowning member's weight, as the reason they may
 * not, or null. A rescuer is not the drowning member, not drowning themselves,
 * not down, left behind or detached, and not already carrying another.
 *
 * @param {object} o
 * @param {{actorId: string, state?: string}} o.drowner
 * @param {{actorId: string, state?: string, hauling?: string}} o.rescuer
 * @param {string|null} [o.standing] `down`, `leftBehind` or `detached` for the rescuer, else null
 * @returns {null|"notDrowning"|"self"|"drowning"|"standing"|"busy"}
 */
export function rescueRefusal({ drowner, rescuer, standing = null } = {}) {
  if (drowner?.state !== DROWNING) return "notDrowning";
  if (rescuer?.actorId === drowner.actorId) return "self";
  if (rescuer?.state === DROWNING) return "drowning";
  if (standing) return "standing";
  if (rescuer?.hauling && rescuer.hauling !== drowner.actorId) return "busy";
  return null;
}

/**
 * Whether a refusal of `rescueRefusal` is a circumstance rather than structure:
 * the rescuer is down, detached, left behind or busy, which a player's seat is
 * stopped by and a Judge is warned of. Not the drowning member's own state, not
 * a rescuer rescuing themselves, not one who is drowning: those stay refused.
 *
 * @param {string|null} reason a `rescueRefusal` answer
 * @returns {boolean}
 */
export const rescueIsCircumstance = (reason) => reason === "standing" || reason === "busy";

/**
 * The patch that brings a drowning member to the surface: afloat again with no
 * rounds counted and every link and stamp of the drowning gone. The rescuer the
 * member had is named in `released`, so their hauling goes with it.
 *
 * @param {{rescuer?: string}|null} member the member's record
 * @returns {{set: object, unset: string[], released: string|null}}
 */
export function haulStep(member) {
  return { set: { state: SWIMMING, drownedRounds: 0 }, unset: ["rescuer", "drownedAt", "breathOut"], released: member?.rescuer ?? null };
}

/** The state of a squeezer who is working through a narrowing, with a throw to make each round. */
export const SQUEEZING = "squeezing";

/** The state of a squeezer whose throw was botched: no action but an escape, and vulnerable. */
export const STUCK = "stuck";

/** The two ways out of being stuck: wiggling backwards on a save, pushing forward on a Dungeonbashing throw. */
export const ESCAPES = Object.freeze(["wiggle", "push"]);

/** The saving throw a wiggle back is made against, by the system's key (RR ch. 6, Squeezing). */
export const WIGGLE_SAVE = "paralysis";

/**
 * A monster's stone for a swim or squeeze throw: the load it carries (lib's
 * `loadStone`, null where it cannot be known) with the share it takes on as a
 * carrier of the party's casualties. A load nobody can read stays null, which
 * the row refuses as an absence rather than throwing against nothing.
 *
 * @param {number|null} load the creature's own carried stone
 * @param {number} [share] the carrier's share of the casualties' weight
 * @returns {number|null}
 */
export const monsterStone = (load, share = 0) => (load === null || !Number.isFinite(Number(load)) ? null : Number(load) + (Number(share) || 0));

/**
 * One squeezer's row for the round: the throw that carries them on, how far
 * they have come, and, once stuck, each way out with its own target.
 *
 * A member who is squeezing has the squeezing throw; a stuck one has only the
 * two escapes; one who came through has nothing left. Every action reads its
 * own absences: a stone nobody has, a Contortionism bonus a holder needs and
 * nobody imported, a squeeze with no length set, a squeeze whose member has no
 * combat speed to be carried by, an escape distance, the failed pushes' step,
 * the member's Dungeonbashing figure or saving-throw cell. Each is an absence
 * refusal, so nothing is rolled against a guess. A made throw on a squeeze
 * carries the member their combat speed (`squeezeAdvance`); a chokepoint reads
 * no speed. A
 * chokepoint whose set length is no chokepoint's (`chokepointFeet`) is a
 * permission refusal: a player is stopped and a Judge is warned. A member who
 * has thrown this round has no throw or escape left, for every seat.
 *
 * @param {object} o
 * @param {number|null} [o.encumbrance] the stone carried; null (a creature that carries nothing the module reads) is an absence refusal
 * @param {boolean} [o.holds] the member holds Contortionism
 * @param {number|null} [o.saveTerm] what the holder's Contortionism row adds to the Paralysis save the wiggle rolls
 *   (`contortionismTerm`); null for a holder is an absence refusal of the wiggle, and a non-holder's is not read
 * @param {"chokepoint"|"squeeze"} [o.shape] what the Judge says the narrowing is
 * @param {number|string|null} [o.length] the squeeze's length in feet
 * @param {number} [o.judgeMod] the Judge's modifier; positive lowers a target
 * @param {{target: number|null, parts?: object[]}|null} [o.pushFigure] the member's `resolveCheck` for Dungeonbashing
 * @param {number} [o.strMod] the member's Strength modifier, which the push adds to; 0 for a monster whose score is blank
 * @param {{base: number|null}|null} [o.save] the member's own Paralysis target (null base: no cell)
 * @param {{combatId: string, round: number}|null} [o.turn] the round the throw is for, where a fight is running
 * @param {{judge?: boolean, owns?: boolean}} [o.seat] who is pressing
 * @param {string|null} [o.standing] `down`, `leftBehind` or `detached`, else null
 * @param {{state?: string, covered?: number, throws?: number, tries?: number, plight?: number}|null} [o.member] the member's record
 * @param {{combat?: number|null}|null} [o.speeds] the member's speeds in feet per round; `combat` is what a made throw carries them
 * @returns {object} `{kind: "squeeze", state, shape, chokepoint, length, covered, throws, tries, plight, advance,
 *   target, parts, unknown, refusal, can, warn, plan, escape}`; `escape` is `{active, tries, plight, penalty, can, warn,
 *   wiggle, push}`, each way `{target, parts, unknown, refusal, can, warn, plan}`
 */
export function squeezeRow({
  encumbrance = 0, holds = false, saveTerm = null, shape = "squeeze", length = null, judgeMod = 0, pushFigure = null, strMod = 0, save = null,
  turn = null, seat = {}, standing = null, member = null, speeds = null,
} = {}) {
  const state = member?.state ?? SQUEEZING;
  const stuck = state === STUCK;
  const carried = encumbrance === null ? null : Math.max(0, Number(encumbrance) || 0);
  const chokepoint = shape === "chokepoint";
  const feet = positiveFeet(length);
  const covered = Math.max(0, Number(member?.covered) || 0);
  const tries = Math.max(0, Number(member?.tries) || 0);
  const plight = Math.max(0, Number(member?.plight) || 0);

  const common = seatRefusals({ seat, standing, state });
  if (turn && sameTurn(member?.thrownAt, turn)) common.push({ cls: REFUSAL.seat, reason: "thrown" });
  if (carried === null) common.push({ cls: REFUSAL.absence, reason: "stone" });

  const action = (extra, unknown) => {
    const { refusal, can, warn } = settle([...common, ...extra], seat?.judge);
    return { refusal, can, warn, unknown };
  };

  const thrown = squeezingThrow({ encumbrance: carried ?? 0, proficient: holds, judgeMod });
  const advance = squeezeAdvance(speeds);
  const squeezeExtra = [];
  const squeezeUnknown = [...(carried === null ? ["encumbrance"] : []), ...thrown.unknown];
  if (thrown.unknown.length) squeezeExtra.push({ cls: REFUSAL.absence, reason: "bonus" });
  if (!chokepoint && feet === null) {
    squeezeExtra.push({ cls: REFUSAL.absence, reason: "length" });
    squeezeUnknown.push("length");
  }
  if (!chokepoint && advance === null) {
    squeezeExtra.push({ cls: REFUSAL.absence, reason: "speed" });
    squeezeUnknown.push("speed");
  }
  if (chokepoint && feet !== null) {
    const limit = positiveFeet(chokepointFeet());
    if (limit !== null && feet >= limit) squeezeExtra.push({ cls: REFUSAL.permission, reason: "shape" });
  }
  const squeeze = action(squeezeExtra, squeezeUnknown);
  const blind = carried === null || thrown.unknown.length > 0 || (!chokepoint && (feet === null || advance === null));
  const target = blind ? null : thrown.target;
  const canThrow = squeeze.can && state === SQUEEZING && !blind;

  const out = escapeFeet();
  const way = (name) => {
    const unknown = [...(carried === null ? ["encumbrance"] : [])];
    const extra = [];
    let figure;
    if (name === "wiggle") {
      const shift = wiggleShift({ encumbrance: carried ?? 0, plight, judgeMod, saveTerm: holds ? saveTerm : 0 });
      unknown.push(...shift.unknown);
      if (!Number.isFinite(save?.base)) {
        unknown.push("save");
        extra.push({ cls: REFUSAL.absence, reason: "noCell" });
      }
      if (shift.unknown.some((name) => name !== "contortionismSave")) extra.push({ cls: REFUSAL.absence, reason: "step" });
      if (shift.unknown.includes("contortionismSave")) extra.push({ cls: REFUSAL.absence, reason: "bonus" });
      figure = { target: shift.shift === null || !Number.isFinite(save?.base) ? null : save.base + shift.shift, parts: shift.parts };
    } else {
      const pushed = pushThrow({ figure: pushFigure, encumbrance: carried ?? 0, proficient: holds, plight, strMod, judgeMod });
      unknown.push(...pushed.unknown);
      if (pushed.unknown.length) extra.push({ cls: REFUSAL.absence, reason: pushed.unknown.includes("figure") ? "figure" : "bonus" });
      figure = { target: pushed.target, parts: pushed.parts };
    }
    if (out == null) {
      unknown.push("escapeFeet");
      extra.push({ cls: REFUSAL.absence, reason: "escapeFeet" });
    }
    const verdict = action(extra, unknown);
    const blindWay = carried === null || figure.target === null || out == null;
    const can = verdict.can && stuck && !blindWay;
    return {
      target: blindWay ? null : figure.target,
      parts: figure.parts,
      unknown: verdict.unknown,
      refusal: verdict.refusal,
      can,
      warn: can && verdict.warn,
      // The push is a Dungeonbashing check, so its holder is the figure's own skilled flag; the wiggle is a save, which its thrower reads as proficient.
      plan: can ? { target: figure.target, overRefusal: verdict.warn, way: name, ...(name === "push" ? { proficient: pushFigure?.proficient === true } : {}) } : null,
    };
  };
  const wiggle = way("wiggle");
  const push = way("push");

  return {
    kind: "squeeze",
    state,
    shape: chokepoint ? "chokepoint" : "squeeze",
    chokepoint,
    length: feet,
    covered,
    throws: Math.max(0, Number(member?.throws) || 0),
    tries,
    plight,
    advance,
    target,
    parts: blind ? [] : thrown.parts,
    unknown: squeeze.unknown,
    refusal: squeeze.refusal,
    can: canThrow,
    warn: canThrow && squeeze.warn,
    plan: canThrow ? { target, needed: true, overRefusal: squeeze.warn, proficient: holds === true } : null,
    escape: {
      active: stuck,
      tries,
      plight,
      penalty: plightPenalty(plight).value,
      can: wiggle.can || push.can,
      warn: (wiggle.can && wiggle.warn) || (push.can && push.warn),
      wiggle,
      push,
    },
  };
}

/**
 * Where one squeezing throw leaves a member, as a patch: what to set and what
 * to unset. A made throw clears a chokepoint, or carries the member along a
 * squeeze by `advance` feet, the member's round of movement (the length's end
 * is through; an advance not known carries nothing). A miss is no progress for
 * the round. A botch, a miss whose die is inside the imported band, leaves the
 * member stuck with no escape tried. The member's turn is stamped where a fight is running, so one throw
 * counts for one round.
 *
 * @param {object} o
 * @param {{covered?: number, throws?: number}|null} [o.member]
 * @param {boolean} o.success the total made the target
 * @param {boolean} [o.botch] the unmodified die is inside the botch band
 * @param {number|null} [o.natural]
 * @param {number|null} [o.total]
 * @param {{combatId: string, round: number}|null} [o.turn]
 * @param {boolean} [o.chokepoint] the narrowing is a chokepoint, which one made throw clears
 * @param {number|null} [o.length] the squeeze's length in feet
 * @param {number|null} [o.advance] what a made throw carries along a squeeze, in feet
 * @returns {{set: object, unset: string[]}} keys of the member's record
 */
export function squeezeThrowStep({ member = null, success, botch = false, natural = null, total = null, turn = null, chokepoint = false, length = null, advance = null } = {}) {
  const before = Math.max(0, Number(member?.covered) || 0);
  const made = Boolean(success) && !botch;
  const end = positiveFeet(length);
  const set = { throws: Math.max(0, Number(member?.throws) || 0) + 1, last: { kind: "squeeze", natural, total, success: made, botch: Boolean(botch) } };
  if (turn) set.thrownAt = { combatId: turn.combatId, round: turn.round };
  let state = SQUEEZING;
  let covered = before;
  if (made) {
    if (chokepoint) state = "across";
    else if (advance !== null && advance !== undefined) {
      covered = end === null ? before + advance : Math.min(end, before + advance);
      if (end !== null && covered >= end) state = "across";
    }
  } else if (botch) {
    state = STUCK;
    set.tries = 0;
    set.plight = 0;
  }
  set.state = state;
  set.covered = covered;
  return { set, unset: [] };
}

/**
 * Where one escape leaves a stuck member, as a patch. A success ends the
 * condition: a wiggle back retreats the member by `feet` (never past the start)
 * and a push carries them forward by `feet`, through where that reaches a
 * chokepoint's far side or the squeeze's length. A miss leaves them stuck with
 * one more try counted, and a failed push worsens the plight by one step.
 *
 * @param {object} o
 * @param {{covered?: number, tries?: number, plight?: number}|null} [o.member]
 * @param {"wiggle"|"push"} o.way
 * @param {boolean} o.success
 * @param {number|null} [o.natural]
 * @param {number|null} [o.total]
 * @param {{combatId: string, round: number}|null} [o.turn]
 * @param {boolean} [o.chokepoint]
 * @param {number|null} [o.length] the squeeze's length in feet
 * @param {number} o.feet the distance an escape carries
 * @returns {{set: object, unset: string[]}}
 */
export function escapeStep({ member = null, way, success, natural = null, total = null, turn = null, chokepoint = false, length = null, feet } = {}) {
  const before = Math.max(0, Number(member?.covered) || 0);
  const set = { last: { kind: way, natural, total, success: Boolean(success), botch: false } };
  if (turn) set.thrownAt = { combatId: turn.combatId, round: turn.round };
  if (!success) {
    set.state = STUCK;
    set.tries = Math.max(0, Number(member?.tries) || 0) + 1;
    set.plight = Math.max(0, Number(member?.plight) || 0) + (way === "push" ? 1 : 0);
    return { set, unset: [] };
  }
  const run = Math.max(0, Number(feet) || 0);
  const reach = way === "push" ? before + run : Math.max(0, before - run);
  const end = positiveFeet(length);
  const through = way === "push" && (chokepoint || (end !== null && reach >= end));
  set.state = through ? "across" : SQUEEZING;
  set.covered = through && end !== null ? end : reach;
  return { set, unset: ["tries", "plight"] };
}
