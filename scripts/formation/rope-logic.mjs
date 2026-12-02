/**
 * Rope work as arithmetic: no dice, no documents, no Foundry (RR pp. 268-270, the
 * grappling hook, rigging and belaying). `crossing-rope.mjs` supplies the roll, the flag and
 * the card; this file answers what a hook's throw is penalised by, whether a seat
 * may throw it, what the throw read leaves the hook as, when a hook that only
 * seems secure lets go, which step of a rig is next, what it spends and what a
 * traverse's ropes bear, and for belaying what the belayer's target is, what his
 * throw leaves the fall as, whether a seat may name him and how a fall passes
 * down a chain of belayers.
 *
 * The crossing's `hook` is `{by, tries, state, loose?}`: `state` is `missed`
 * (the last throw did not hook) or `fast`, `loose` marking a fast hook that is
 * not (a failed throw in the slip band), and `slipped` for one that let go.
 * `loose` is the Judges' knowledge; every seat reads a loose hook as holding.
 * The crossing's `rig` is `{by, near, far, tight, ropes, elapsed, timed}`: who
 * secured the near end, the steps done (`far` is the crawl's hook holding), the
 * ropes the rig used, and the rounds it spent with their working. A crawl's far
 * hook has no loose state: the page prints none, so a natural in the slip band is
 * a plain miss there.
 * Every figure arrives as an argument: the distance bands, the slip band, the
 * rounds of a step and the load of a rope are printed, so the importer reads them
 * (`rope-figures.mjs`) and nothing here knows one.
 */
import { REFUSAL, SETTLED, seatRefusals, settle } from "./crossing-logic.mjs";
import { STONE } from "../lib/item-model.mjs";
import { attackHits } from "../lib/throws.mjs";

/** The obstacle whose hook secures the climb's rope, and may slip. */
export const HOOK_KIND = "sheerClimb";

/** The obstacles a grappling hook is thrown on: a sheer climb's, and the far side of a crawling traverse. */
export const HOOK_KINDS = Object.freeze([HOOK_KIND, "crawl"]);

/** The obstacles a rope is rigged for: a rappel's, and a crawling traverse's. */
export const RIG_KINDS = Object.freeze(["rappel", "crawl"]);

/** The states a Judge may set a hook to by hand; the empty one is a hook not thrown. */
export const HOOK_KEYS = Object.freeze(["", "fast", "loose", "slipped"]);

/** A positive number from a field, or null. */
const positive = (value) => {
  const n = typeof value === "string" && value.trim() === "" ? NaN : Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * The throw's penalty at a distance: 0 short of the first band, the band's
 * magnitude inside one (a distance between two bands takes the farther), and
 * null past the last band or with no bands.
 *
 * @param {number} feet
 * @param {Array<{min: number, max: number, penalty: number}>|null} bands ascending
 * @returns {number|null}
 */
export function grapplePenalty(feet, bands) {
  if (!Number.isFinite(feet) || !Array.isArray(bands) || !bands.length) return null;
  if (feet < bands[0].min) return 0;
  const band = bands.find((b) => feet <= b.max);
  return band ? band.penalty : null;
}

/**
 * What a seat may do about a hook's throw for one thrower: the refusals of who
 * the seat is and where the member stands (`seatRefusals`), then of what the
 * throw rests on. A figure nobody imported refuses every seat as an absence and
 * says nothing; a blank distance, Armor Class or attack throw, a hook already
 * holding (loose or not, so the refusal tells nothing) and a distance past the
 * last band refuse as `seat`, with words. The distance is `range`, or the
 * obstacle's `length` while it is blank.
 *
 * @param {object} o
 * @param {string} o.kind the crossing's kind; only a sheer climb and a crawling traverse take a hook
 * @param {number|string|null} [o.range] the Judge's distance to the counterweight
 * @param {number|string|null} [o.length] the obstacle's length
 * @param {number|string|null} [o.ac] the counterweight's Armor Class; 0 and below are Armor Classes
 * @param {Array<{min: number, max: number, penalty: number}>|null} [o.bands] `grappleBands()`
 * @param {number|null} [o.slipBand] `grappleSlip()`
 * @param {number|null} [o.attackThrow] the thrower's own attack throw
 * @param {{judge?: boolean, owns?: boolean}} [o.seat]
 * @param {string|null} [o.standing]
 * @param {{state?: string}|null} [o.member] the thrower's crossing record
 * @param {{state?: string}|null} [o.hook] the crossing's hook
 * @param {{near?: boolean, far?: boolean}|null} [o.rig] the crossing's rig; a crawl's far hook waits on the near end and holds once `far`
 * @returns {{refusal: {cls: string, reason: string}|null, can: boolean, warn: boolean, feet: number|null, penalty: number|null,
 *   target: number|null, parts: Array<{key: string, value: number}>, unknown: string[]}}
 *   `target` is the attack throw plus the Armor Class; the penalty is a modifier on the roll, not on the target
 */
export function hookRow({ kind, range = null, length = null, ac = null, bands = null, slipBand = null, attackThrow = null, seat = {}, standing = null, member = null, hook = null, rig = null } = {}) {
  const refusals = seatRefusals({ seat, standing, state: member?.state ?? null });
  const unknown = [];
  const feet = positive(range) ?? positive(length);
  const armor = ac === null || ac === undefined || (typeof ac === "string" && ac.trim() === "") || !Number.isFinite(Number(ac)) ? null : Number(ac);
  const base = Number.isFinite(attackThrow) ? attackThrow : null;
  const crawl = kind === "crawl";
  if (!HOOK_KINDS.includes(kind)) refusals.push({ cls: REFUSAL.seat, reason: "notHook" });
  if (!Array.isArray(bands) || !bands.length) {
    refusals.push({ cls: REFUSAL.absence, reason: "hookBands" });
    unknown.push("grappleRangePenalties");
  }
  // A crawl's hook has no loose state, so it asks nothing of the slip band.
  if (!crawl && !Number.isFinite(slipBand)) {
    refusals.push({ cls: REFUSAL.absence, reason: "hookSlip" });
    unknown.push("grappleSlipBand");
  }
  if (feet === null) refusals.push({ cls: REFUSAL.seat, reason: "hookDistance" });
  if (armor === null) refusals.push({ cls: REFUSAL.seat, reason: "hookAc" });
  if (base === null) refusals.push({ cls: REFUSAL.seat, reason: "hookThrow" });
  if (crawl && rig?.near !== true) refusals.push({ cls: REFUSAL.seat, reason: "rigOrder" });
  if (crawl ? rig?.far === true : hook?.state === "fast") refusals.push({ cls: REFUSAL.seat, reason: "hookHolds" });
  const penalty = feet === null ? null : grapplePenalty(feet, bands);
  if (feet !== null && Array.isArray(bands) && bands.length && penalty === null) refusals.push({ cls: REFUSAL.seat, reason: "hookFar" });
  const { refusal, can, warn } = settle(refusals, seat?.judge);
  const known = base !== null && armor !== null;
  return {
    refusal,
    can,
    warn,
    feet,
    penalty,
    target: known ? base + armor : null,
    parts: known ? [{ key: "throw", value: base }, { key: "ac", value: armor }] : [],
    unknown,
  };
}

/**
 * Where a hook's throw leaves the hook, read as the system reads an attack
 * throw: an unmodified 1 misses and an unmodified 20 hits (unless 20s explode),
 * otherwise the total meets the target. A hit is `fast`; a miss is `loose` when
 * the unmodified die is in the slip band and `missed` otherwise.
 *
 * The two natural edges are the system's own attack resolution's
 * (`resolveAttackThrow`), not the general rule's imported figures, so a hook and
 * a sword read the same natural die alike.
 *
 * @returns {"missed"|"fast"|"loose"}
 */
export function hookRead({ natural, total, target, slipBand = null, exploding20s = false } = {}) {
  if (attackHits({ natural, total, target, exploding: exploding20s })) return "fast";
  return Number.isFinite(slipBand) && Number.isFinite(natural) && natural <= slipBand ? "loose" : "missed";
}

/**
 * The hook as a throw leaves it, and whether it fixes the rope: `{hook, ropeFixed}`
 * where `ropeFixed` is true for a hook that holds (fast or loose) and null for a
 * miss, which leaves the rope as it was. `tries` counts every throw.
 *
 * @param {{tries?: number}|null} hook the hook before the throw
 * @param {string} by the thrower's actor id
 * @param {"missed"|"fast"|"loose"} read `hookRead`'s answer
 * @param {{far?: boolean}} [o] `far`: the hook is a crawl's, which fixes no rope by itself: a hook that holds sets the rig's `far` step instead
 * @returns {{hook: object, ropeFixed: boolean|null, far: boolean}}
 */
export function hookStep(hook, by, read, { far = false } = {}) {
  const tries = Math.max(0, Number(hook?.tries) || 0) + 1;
  const holds = read !== "missed";
  return {
    hook: { by, tries, state: holds ? "fast" : "missed", ...(read === "loose" ? { loose: true } : {}) },
    ropeFixed: holds && !far ? true : null,
    far: holds && far,
  };
}

/**
 * Whether a loose hook lets go on this throw: the first failed Climbing throw
 * made on the rope while the hook is loose and the rope is fixed by it. The
 * throw is the one as `readThrow` first read it, before a caught fall.
 *
 * @param {{state?: string, loose?: boolean}|null} o.hook
 * @param {boolean} o.ropeFixed
 * @param {{ok?: boolean, success?: boolean}|null} o.read
 */
export function hookSlips({ hook = null, ropeFixed = false, read = null } = {}) {
  return hook?.loose === true && hook?.state === "fast" && ropeFixed === true && read?.ok === true && read?.success === false;
}

/**
 * The Judge's setting of the hook as the key a select names (`HOOK_KEYS`): what
 * `crossing.hook` and `ropeFixed` become, `null` hook meaning the key unsets.
 *
 * @param {string} key one of `HOOK_KEYS`
 * @param {{by?: string, tries?: number}|null} hook the hook before
 * @returns {{hook: object|null, ropeFixed: boolean}|null} null for a key that is none of them
 */
export function hookOverride(key, hook = null) {
  if (!HOOK_KEYS.includes(key)) return null;
  if (key === "") return { hook: null, ropeFixed: false };
  const held = { by: hook?.by ?? null, tries: Math.max(0, Number(hook?.tries) || 0) };
  if (key === "slipped") return { hook: { ...held, state: "slipped" }, ropeFixed: false };
  return { hook: { ...held, state: "fast", ...(key === "loose" ? { loose: true } : {}) }, ropeFixed: true };
}

/** The key a hook stands at for the Judge's select: `""`, `fast`, `loose` or `slipped`. */
export function hookKey(hook) {
  if (hook?.state === "slipped") return "slipped";
  if (hook?.state === "fast") return hook.loose === true ? "loose" : "fast";
  return "";
}

/** What every seat reads of the hook: `none`, `missed`, `holds` or `slipped`; a loose hook holds. */
export function hookPublic(hook) {
  if (hook?.state === "fast") return "holds";
  return hook?.state === "missed" || hook?.state === "slipped" ? hook.state : "none";
}

/** The ropes a rig is built with: the setup's count when it is a positive whole number, else one. */
export function ropeCount(value) {
  const n = typeof value === "string" && value.trim() === "" ? NaN : Number(value);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

/**
 * The step of a rig a press does next: `secure` the near end, then (a crawl only)
 * the far `hook` and `tighten`, then `done`. Null for an obstacle that is rigged
 * with no steps (anything but a rappel or a crawl).
 *
 * @param {object} o
 * @param {string} o.kind the crossing's kind
 * @param {{near?: boolean, far?: boolean, tight?: boolean}|null} [o.rig]
 * @returns {"secure"|"hook"|"tighten"|"done"|null}
 */
export function rigNext({ kind, rig = null } = {}) {
  if (!RIG_KINDS.includes(kind)) return null;
  if (rig?.near !== true) return "secure";
  if (kind === "rappel") return "done";
  if (rig.far !== true) return "hook";
  return rig.tight === true ? "done" : "tighten";
}

/**
 * What a seat may do about a rig's next step for one member: the refusals of who
 * the seat is and where the member stands (`seatRefusals`), then of the step. A
 * rig already done or ropes already fixed, and a step that is not the next one,
 * refuse as `seat` with words; a step whose rounds are not imported refuses
 * every seat as an absence and says nothing. The far hook is not a press of this
 * row (`hookRow` answers it): `next` names it and the row refuses as out of order.
 *
 * @param {object} o
 * @param {string} o.kind
 * @param {object|null} [o.rig] the crossing's rig
 * @param {boolean} [o.ropeFixed] the rope is fixed, by a rig or by hand
 * @param {number|string|null} [o.ropes] the setup's rope count
 * @param {{secure?: number|null, tighten?: number|null}} [o.figures] the rounds the steps take: a rappel's `secure` is per rope
 * @param {string|null} [o.step] the step the press names; the next one when omitted
 * @param {{judge?: boolean, owns?: boolean}} [o.seat]
 * @param {string|null} [o.standing]
 * @param {{state?: string}|null} [o.member] the member's crossing record
 * @returns {{refusal: {cls: string, reason: string}|null, can: boolean, warn: boolean, next: string|null, step: string|null,
 *   rounds: number|null, ropes: number, unknown: string[]}}
 *   `rounds` is what the step spends, null for the hook and where its figure is missing
 */
export function rigRow({ kind, rig = null, ropeFixed = false, ropes = null, figures = {}, step = null, seat = {}, standing = null, member = null } = {}) {
  const refusals = seatRefusals({ seat, standing, state: member?.state ?? null });
  const unknown = [];
  const next = rigNext({ kind, rig });
  const count = ropeCount(ropes);
  const asked = step ?? next;
  if (next === null) refusals.push({ cls: REFUSAL.seat, reason: "notRig" });
  else if (ropeFixed === true || next === "done") refusals.push({ cls: REFUSAL.seat, reason: "rigDone" });
  else if (asked !== next || next === "hook") refusals.push({ cls: REFUSAL.seat, reason: "rigOrder" });
  let rounds = null;
  if (next === "secure" || next === "tighten") {
    const figure = next === "secure" ? figures?.secure : figures?.tighten;
    if (asked === next && (!Number.isInteger(figure) || figure < 1)) {
      refusals.push({ cls: REFUSAL.absence, reason: "rigRounds" });
      unknown.push(kind === "rappel" ? "rappelSecureRounds" : next === "secure" ? "traverseSecureRounds" : "traverseTightenRounds");
    } else if (Number.isInteger(figure) && figure >= 1) rounds = kind === "rappel" ? figure * count : figure;
  }
  const { refusal, can, warn } = settle(refusals, seat?.judge);
  return { refusal, can, warn, next, step: asked, rounds, ropes: count, unknown };
}

/**
 * The rig after a step, and whether it is complete. `by` is the member who
 * secured the near end and `ropes` the count the rig is built with; `rounds` is
 * added to `elapsed`, with its working in `timed`, only where the clock takes the
 * time (`billed`), so a rig built on a paused clock or in a fight spends none.
 * A complete rig fixes the rope.
 *
 * @param {object} o
 * @param {object|null} o.rig the rig before
 * @param {string} o.kind
 * @param {"secure"|"tighten"} o.step
 * @param {string} o.by the member's actor id
 * @param {number} [o.ropes] the ropes the rig is built with
 * @param {number|null} [o.rounds] `rigRow`'s rounds for the step
 * @param {boolean} [o.billed] whether the clock takes the time
 * @returns {{rig: object, done: boolean}}
 */
export function rigStep({ rig = null, kind, step, by, ropes = 1, rounds = null, billed = false } = {}) {
  const prior = rig && typeof rig === "object" ? rig : {};
  const spend = billed && Number.isFinite(rounds) && rounds > 0;
  const timed = Array.isArray(prior.timed) ? prior.timed : [];
  const count = ropeCount(ropes);
  const next = {
    ...prior,
    ...(step === "secure" ? { by, near: true } : { tight: true }),
    ropes: count,
    elapsed: (Number(prior.elapsed) || 0) + (spend ? rounds : 0),
    timed: spend ? [...timed, { step, rounds, ...(kind === "rappel" ? { ropes: count } : {}) }] : timed,
  };
  return { rig: next, done: rigNext({ kind, rig: next }) === "done" };
}

/**
 * The load on a crawling traverse against what its ropes bear, in stone: the
 * members on it (a throw made, not settled) and the one about to throw, each a
 * body and the stone carried, counted once by id. `load` is null while a figure
 * it rests on is unknown and `limit` while the per-rope figure is (`unknown`
 * names which); `over` only when both are known and the load is more.
 *
 * @param {object} o
 * @param {Array<{id: string, body6: number|null, stone: number|null}>} [o.members] body in sixths of a stone, gear in stone
 * @param {{id: string, body6: number|null, stone: number|null}|null} [o.thrower]
 * @param {number|string|null} [o.ropes]
 * @param {number|null} [o.perRope] the stone one rope bears
 * @returns {{load: number|null, limit: number|null, over: boolean, unknown: string[]}}
 */
export function traverseLoad({ members = [], thrower = null, ropes = null, perRope = null } = {}) {
  const unknown = [];
  const seen = new Map();
  for (const m of [...members, ...(thrower ? [thrower] : [])]) if (m && !seen.has(m.id)) seen.set(m.id, m);
  const on = [...seen.values()];
  if (on.some((m) => !Number.isFinite(m.body6))) unknown.push("bodyWeight");
  if (on.some((m) => !Number.isFinite(m.stone))) unknown.push("stone");
  const sixths = unknown.length ? null : on.reduce((sum, m) => sum + m.body6 + Math.round(m.stone * STONE), 0);
  const limit = Number.isFinite(perRope) && perRope > 0 ? perRope * ropeCount(ropes) : null;
  if (limit === null) unknown.push("traverseLoadPerRope");
  const load = sixths === null ? null : sixths / STONE;
  return { load, limit, over: load !== null && limit !== null && load > limit, unknown };
}

/* -------------------------------------------- */
/*  Belaying (RR p. 270)                        */
/* -------------------------------------------- */

/**
 * Where a member stands along an obstacle, in feet from the start: the stretches
 * covered times the stretch, never past the length, and the whole length for a
 * member who is across. Null while the stretch is not imported.
 *
 * @param {{state?: string, covered?: number}|null} record the member's crossing record
 * @param {{length?: number|string|null, stretch?: number|null}} o `length` blank is one stretch
 * @returns {number|null}
 */
export function belayPosition(record, { length = null, stretch = null } = {}) {
  if (!Number.isFinite(stretch) || stretch <= 0) return null;
  const total = positive(length) ?? stretch;
  if (record?.state === "across") return total;
  return Math.min(total, Math.max(0, Number(record?.covered) || 0) * stretch);
}

/**
 * The rope between a belayer and the climber he secures, in feet, or null while
 * it cannot be known. A belayer who is across is further along than any climber
 * still on the obstacle; otherwise he must have covered more stretches (`ahead`).
 *
 * @returns {{feet: number|null, ahead: boolean}}
 */
export function belayDistance({ belayer = null, climber = null, length = null, stretch = null } = {}) {
  const ahead = belayer?.state === "across" ? climber?.state !== "across" : (Number(belayer?.covered) || 0) > (Number(climber?.covered) || 0);
  const from = belayPosition(climber, { length, stretch });
  const to = belayPosition(belayer, { length, stretch });
  return { feet: from === null || to === null ? null : to - from, ahead };
}

/**
 * The belayer's target: his own Dungeonbashing figure (`resolveCheck`, Strength
 * included, so it is the figure as stored) with the climber's encumbrance in
 * stone added as a penalty unless he holds both Climbing and Mountaineering.
 * The stone is applied as it is, fractions included, as a swimmer's is
 * (`swimmingThrow`). Null while the figure or a stone it rests on is unknown.
 *
 * @param {object} o
 * @param {number|null} o.figure the belayer's target
 * @param {number|null} o.stone the stone the climber carries
 * @param {boolean} [o.exempt] the belayer holds both proficiencies, the Mountaineering kit counting
 * @returns {{target: number|null, penalty: number, parts: Array<{key: string, value: number}>, unknown: string[]}}
 */
export function belayTarget({ figure = null, stone = null, exempt = false } = {}) {
  const unknown = [];
  if (!Number.isFinite(figure)) unknown.push("figure");
  const owes = exempt !== true;
  if (owes && !Number.isFinite(stone)) unknown.push("stone");
  if (unknown.length) return { target: null, penalty: 0, parts: [], unknown };
  const penalty = owes ? Math.max(0, stone) : 0;
  return { target: figure + penalty, penalty, parts: [{ key: "figure", value: figure }, ...(owes ? [{ key: "stone", value: penalty }] : [])], unknown };
}

/**
 * What a belayer's throw leaves the fall as: `held` (the throw makes and the
 * natural result is outside the danger band) and `danger` (it did not hold and
 * the natural result is in the band, or the total is short of the target by the
 * margin, so the belayer risks the fall himself). The throw makes on the general
 * rule's verdict on the natural die, which arrives as `auto` (`autoVerdict`:
 * true passes it and false fails it whatever the total), else on the total
 * meeting the target.
 *
 * @param {object} o
 * @param {number} o.natural the unmodified die
 * @param {number} o.total
 * @param {number} o.target
 * @param {number|null} o.band `belayBand()`: the top of the natural results that fail whatever the total
 * @param {number|null} o.margin `belayMargin()`: how far short of the target puts the belayer at risk
 * @param {boolean|null} [o.auto] the general rule's verdict on the natural die; null lets the total decide
 * @returns {{held: boolean, danger: boolean}}
 */
export function belayRead({ natural, total, target, band = null, margin = null, auto = null } = {}) {
  const botch = Number.isFinite(band) && Number.isFinite(natural) && natural <= band;
  const held = !botch && (auto ?? total >= target);
  const short = Number.isFinite(margin) && target - total >= margin;
  return { held, danger: !held && (botch || short) };
}

/**
 * What a seat may do about naming a belayer for a climber, and whether a belay
 * already named can be thrown: the refusals of who the seat is and where the
 * belayer stands (`seatRefusals`), then of the belay itself. A belayer who is the
 * climber, who fell, or whose rope length is blank refuses as `seat`, with words;
 * a belayer not further along, or a rope shorter than the distance between the
 * two, as `permission` (blocked for a player, warned for a Judge); a figure
 * nobody imported refuses every seat as an absence and says nothing.
 *
 * @param {object} o
 * @param {string} o.climberId
 * @param {string} o.belayerId
 * @param {{state?: string, covered?: number}|null} [o.belayer] the belayer's record
 * @param {{state?: string, covered?: number}|null} [o.climber] the climber's record
 * @param {number|string|null} [o.length] the obstacle's length
 * @param {number|null} [o.stretch] the stretch
 * @param {number|string|null} [o.rope] the rope's length
 * @param {string|null} [o.standing] the belayer's standing in the party
 * @param {{target: number|null, unknown: string[]}} [o.belay] `belayTarget`'s answer
 * @param {number|null} [o.band]
 * @param {number|null} [o.margin]
 * @param {{judge?: boolean, owns?: boolean}} [o.seat] `owns` is the seat's ownership of the belayer
 * @returns {{refusal: {cls: string, reason: string}|null, can: boolean, warn: boolean, feet: number|null, rope: number|null, unknown: string[]}}
 */
export function belayRefusal({ climberId, belayerId, belayer = null, climber = null, length = null, stretch = null, rope = null, standing = null, belay = null, band = null, margin = null, seat = {} } = {}) {
  const refusals = seatRefusals({ seat, standing, state: null });
  const unknown = [];
  const reach = positive(rope);
  if (climberId === belayerId) refusals.push({ cls: REFUSAL.seat, reason: "belaySelf" });
  if (belayer?.state === "fell") refusals.push({ cls: REFUSAL.seat, reason: "belayFell" });
  if (SETTLED.includes(climber?.state)) refusals.push({ cls: REFUSAL.seat, reason: climber.state });
  if (!Number.isFinite(stretch)) {
    refusals.push({ cls: REFUSAL.absence, reason: "stretch" });
    unknown.push("stretchFeet");
  }
  if (belay?.unknown?.includes("figure")) {
    refusals.push({ cls: REFUSAL.absence, reason: "belayFigure" });
    unknown.push("figure");
  }
  if (belay?.unknown?.includes("stone")) {
    refusals.push({ cls: REFUSAL.absence, reason: "belayStone" });
    unknown.push("stone");
  }
  for (const [key, value] of [["belayDangerBand", band], ["belayDangerMargin", margin]]) {
    if (Number.isFinite(value)) continue;
    refusals.push({ cls: REFUSAL.absence, reason: "belayFigures" });
    unknown.push(key);
  }
  if (reach === null) refusals.push({ cls: REFUSAL.seat, reason: "belayRope" });
  const { feet, ahead } = belayDistance({ belayer, climber, length, stretch });
  if (!ahead) refusals.push({ cls: REFUSAL.permission, reason: "belayBehind" });
  else if (reach !== null && feet !== null && reach < feet) refusals.push({ cls: REFUSAL.permission, reason: "belayShort" });
  const { refusal, can, warn } = settle(refusals, seat?.judge);
  return { refusal, can, warn, feet, rope: reach, unknown };
}

/**
 * Walk a fall down the chain of belayers. The faller's belayer throws (`read`);
 * where the throw leaves the faller falling and puts the belayer at risk, and his
 * own Climbing throw drops him, he is the next faller and his own belayer throws
 * in turn. A member who has been the faller once is never one again, so a ring of
 * belayers ends where it began. The walk draws no dice: `read` answers each throw.
 *
 * @param {object} o
 * @param {string} o.fallen the actor id of the climber who fell
 * @param {Record<string, {by?: string, rope?: number|null}>} o.belays each climber's belay, by actor id
 * @param {(o: {climber: string, belayer: string, rope: number|null}) => Promise<{held: boolean, danger?: boolean, drops?: boolean}>|{held: boolean, danger?: boolean, drops?: boolean}} o.read
 *   the belayer's throw for a climber; `drops` is whether his own Climbing throw failed, read only when `danger`
 * @returns {Promise<Array<{id: string, by: string|null, rope: number|null, held: boolean, danger: boolean, drops: boolean}>>}
 *   one step per faller: `by` is null where nobody belayed him, `held` that the belay stopped the fall, `drops` that the belayer is the next faller
 */
export async function belayCascade({ fallen, belays = {}, read } = {}) {
  const steps = [];
  const seen = new Set();
  let current = fallen;
  while (current && !seen.has(current)) {
    seen.add(current);
    const link = belays[current];
    const by = typeof link?.by === "string" && link.by && !seen.has(link.by) ? link.by : null;
    if (!by) {
      steps.push({ id: current, by: null, rope: null, held: false, danger: false, drops: false });
      break;
    }
    const rope = positive(link.rope);
    const got = await read({ climber: current, belayer: by, rope });
    const held = got?.held === true;
    const danger = !held && got?.danger === true;
    const drops = danger && got?.drops === true;
    steps.push({ id: current, by, rope, held, danger, drops });
    current = drops ? by : null;
  }
  return steps;
}
