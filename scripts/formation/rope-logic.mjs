/**
 * Rope work as arithmetic: no dice, no documents, no Foundry (RR p. 268, the
 * grappling hook). `crossing-rope.mjs` supplies the roll, the flag and the card;
 * this file answers what a hook's throw is penalised by, whether a seat may
 * throw it, what the throw read leaves the hook as, and when a hook that only
 * seems secure lets go.
 *
 * The crossing's `hook` is `{by, tries, state, loose?}`: `state` is `missed`
 * (the last throw did not hook) or `fast`, `loose` marking a fast hook that is
 * not (a failed throw in the slip band), and `slipped` for one that let go.
 * `loose` is the Judges' knowledge; every seat reads a loose hook as holding.
 * Every figure arrives as an argument: the distance bands and the slip band are
 * printed, so the importer reads them (`rope-figures.mjs`) and nothing here knows
 * one.
 */
import { REFUSAL, seatRefusals, settle } from "./crossing-logic.mjs";

/** The obstacle a hook secures a rope on. */
export const HOOK_KIND = "sheerClimb";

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
 * @param {string} o.kind the crossing's kind; only a sheer climb takes a hook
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
 * @returns {{refusal: {cls: string, reason: string}|null, can: boolean, warn: boolean, feet: number|null, penalty: number|null,
 *   target: number|null, parts: Array<{key: string, value: number}>, unknown: string[]}}
 *   `target` is the attack throw plus the Armor Class; the penalty is a modifier on the roll, not on the target
 */
export function hookRow({ kind, range = null, length = null, ac = null, bands = null, slipBand = null, attackThrow = null, seat = {}, standing = null, member = null, hook = null } = {}) {
  const refusals = seatRefusals({ seat, standing, state: member?.state ?? null });
  const unknown = [];
  const feet = positive(range) ?? positive(length);
  const armor = ac === null || ac === undefined || (typeof ac === "string" && ac.trim() === "") || !Number.isFinite(Number(ac)) ? null : Number(ac);
  const base = Number.isFinite(attackThrow) ? attackThrow : null;
  if (kind !== HOOK_KIND) refusals.push({ cls: REFUSAL.seat, reason: "notHook" });
  if (!Array.isArray(bands) || !bands.length) {
    refusals.push({ cls: REFUSAL.absence, reason: "hookBands" });
    unknown.push("grappleRangePenalties");
  }
  if (!Number.isFinite(slipBand)) {
    refusals.push({ cls: REFUSAL.absence, reason: "hookSlip" });
    unknown.push("grappleSlipBand");
  }
  if (feet === null) refusals.push({ cls: REFUSAL.seat, reason: "hookDistance" });
  if (armor === null) refusals.push({ cls: REFUSAL.seat, reason: "hookAc" });
  if (base === null) refusals.push({ cls: REFUSAL.seat, reason: "hookThrow" });
  if (hook?.state === "fast") refusals.push({ cls: REFUSAL.seat, reason: "hookHolds" });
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
 * @returns {"missed"|"fast"|"loose"}
 */
export function hookRead({ natural, total, target, slipBand = null, exploding20s = false } = {}) {
  const hit = natural !== 1 && ((natural === 20 && !exploding20s) || total >= target);
  if (hit) return "fast";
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
 */
export function hookStep(hook, by, read) {
  const tries = Math.max(0, Number(hook?.tries) || 0) + 1;
  const holds = read !== "missed";
  return {
    hook: { by, tries, state: holds ? "fast" : "missed", ...(read === "loose" ? { loose: true } : {}) },
    ropeFixed: holds ? true : null,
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
