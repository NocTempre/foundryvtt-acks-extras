/* global game, canvas, ui, foundry, ChatMessage, CONST */
/**
 * Doors, and the four ways past one (RR ch. 6 "Doors"): a key, picking the
 * lock, battering it down, or bashing it open on a Dungeonbashing throw. A
 * door in this module is a wall on the scene — Foundry's own door, with its
 * own open/closed/locked state — and everything ACKS adds to it is a flag
 * beside that state. Spikes are the reason a door needs stored state at
 * all, and are what makes an evil door stayable.
 *
 * Every figure is read from the import and none is held here: the door grid's
 * rows (`doors`, RR p. 266) and the bash paragraph's figures (RR p. 267), each
 * through `formationValue`. The bash target is the basher's own Dungeonbashing
 * throw (`resolveCheck`), never a figure of this file. A bash missing a term it
 * applies is not thrown, and a door with no imported row has no batter; see
 * docs/formation/DECISIONS.md, "An unimported door figure leaves bash or batter
 * blank".
 */
import { DOOR_FLAG, MODULE_ID, formationValue } from "./constants.mjs";
import { roundsPerTurn } from "../lib/time-unit.mjs";
import { abilityMod } from "../lib/actor-read.mjs";
import { autoVerdict, explodesTwenties, isAutoSucceed, dieFloor, rollThrow, throwFigures } from "../lib/throws.mjs";
import { unset } from "../lib/util.mjs";
import { traceLine } from "../lib/roll-dialog.mjs";
import { askThrow, editedThrow, savedChange } from "../lib/throw-dialog.mjs";
import { postInChatMode, postToJudges } from "../lib/roll-audience.mjs";
import { lockAfterFailure } from "./trap-rules.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { batterOf, doorTypeOf, doorTypeReady, typeOfRow } from "./door-types.mjs";

const LANG_PREFIX = "ACKS-FORMATION.doors";

export { DOOR_FLAG };

/** Core's locked door state (`CONST.WALL_DOOR_STATES.LOCKED`), spelled out so the file reads without Foundry. */
const LOCKED = 2;

/** The highest face of the die a bash rolls (a d20). */
const DIE_TOP = 20;

/**
 * One imported magnitude: a finite number at or above `min` (a whole number
 * where `whole`), else null. Nothing stands in for a figure that is not there.
 */
function figure(key, { whole = false, min = 0 } = {}) {
  const raw = formationValue(key);
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || (whole && !Number.isInteger(n))) return null;
  return n;
}

/** The most spikes a door holds (RR p. 267), or null until imported. */
export const maxSpikes = () => figure("doorSpikeMax", { whole: true, min: 1 });

/** What a point of Strength modifier is worth on a Dungeonbashing throw (RR p. 267), or null until imported. */
export const bashStrFactor = () => figure("bashStrengthFactor");

/** The top of the unmodified results that botch a bash (RR p. 267), or null until imported. */
export const bashBotchBand = () => figure("bashBotchBand", { whole: true });

/** The damage a botch costs the basher (RR p. 267), or null until imported. */
export const bashReboundDamage = () => figure("bashReboundDamage", { whole: true });

/**
 * Kept so a caller that named the old constant still resolves it; it holds no
 * figure. The bash target now arrives from the import as the basher's own
 * Dungeonbashing throw: read it through `bashThrow` or `resolveCheck`.
 */
export const BASH_TARGET = null;

/**
 * Kept so a caller that named the old constant still resolves it; it holds no
 * figure. The Strength factor now arrives from the import: read it through
 * `bashStrFactor()`.
 */
export const BASH_STR_FACTOR = null;

/**
 * Kept so a caller that named the old constant still resolves it; it holds no
 * figure. The spike limit now arrives from the import: read it through
 * `maxSpikes()`.
 */
export const MAX_SPIKES = null;

/**
 * Kept so a caller that named the old table still resolves it; it holds no
 * row. The door kinds now arrive from the import as the door grid's rows: read
 * them through `doorRows()`.
 */
export const DOOR_KINDS = Object.freeze([]);

/**
 * Strength's contribution to a Dungeonbashing throw for a given modifier: 0 for
 * a modifier of zero, which needs no figure, and null for any other modifier
 * while the factor is not imported. The one reader every surface that resolves
 * such a throw uses. See docs/formation/DECISIONS.md, "Strength on a
 * Dungeonbashing throw has one owner".
 *
 * @param {number} strMod
 * @returns {number|null}
 */
export function bashStrBonus(strMod) {
  const mod = Number(strMod) || 0;
  if (!mod) return 0;
  const factor = bashStrFactor();
  return factor == null ? null : mod * factor;
}

/**
 * Strength's part in an actor's own Dungeonbashing figure, as the figure's
 * parts list it: `{kind: "strength", label, value, cite}`, with a positive
 * value lowering the target. Null where it is worth nothing, and
 * `{missing: "bashStrengthFactor"}` where the modifier is not zero and the
 * factor is not imported. The one place that figure takes its thrower's
 * Strength: `adventuringThrow` and `resolveCheck` add it, and a surface that
 * itemizes Strength itself (a bash, which takes the stronger of a pair; a
 * squeeze push) asks them for the figure without it.
 *
 * @param {Actor} actor
 * @returns {{kind: "strength", label: string, value: number, cite: string}|{missing: string}|null}
 */
export function bashStrPart(actor) {
  const value = bashStrBonus(abilityMod(actor, "str"));
  if (value == null) return { missing: "bashStrengthFactor" };
  if (!value) return null;
  return { kind: "strength", label: game.i18n.localize("ACKS-FORMATION.doors.mod.str"), value, cite: game.i18n.localize("ACKS-FORMATION.doors.page.bash") };
}

/** The key a door row is stored under: its place in the grid and its printed label together, since two rows can share a name. */
export const doorKey = (row) => `${row.ordinal}:${row.label}`;

/**
 * The imported door grid, in print order: `{key, ordinal, label, batter}`, where
 * `batter` is `{count, unit, tool}` or null for a construction the grid gives no
 * time for. Empty until the grid is imported.
 *
 * @returns {Array<{key: string, ordinal: number, label: string, batter: {count: number, unit: string, tool: string}|null}>}
 */
export function doorRows() {
  const raw = formationValue("doors");
  if (!Array.isArray(raw)) return [];
  const rows = [];
  for (const r of raw) {
    const ordinal = Number(r?.ordinal);
    const label = typeof r?.label === "string" ? r.label.trim() : "";
    if (!Number.isInteger(ordinal) || !label) continue;
    rows.push({ key: doorKey({ ordinal, label }), ordinal, label, batter: batterOf(r.batter) });
  }
  return rows;
}

/** The imported row a stored key names, or null: an unset key and one no row answers to (an older construction name) read alike. */
export const doorRow = (key) => (typeof key === "string" && key ? doorRows().find((r) => r.key === key) ?? null : null);

/**
 * A key that unlocks a door, as a container's record lists it.
 * @typedef {{uuid: string, name: string, source: unknown}} DoorKey
 */

/**
 * The lock's record as the wall stores it, which reads no table: the keys that
 * unlock it, the Judge's bonus to a Lockpicking throw here, and who failed a
 * hasty pick here (`{actorId: level}`).
 * @param {WallDocument | null | undefined} wall
 * @returns {{keys: DoorKey[], lockMod: number, pickLock: Record<string, number>}}
 */
export function doorLock(wall) {
  const f = /** @type {{keys?: unknown, lockMod?: unknown, pickLock?: Record<string, unknown>}} */ (wall?.getFlag(MODULE_ID, DOOR_FLAG) ?? {});
  const keys = Array.isArray(f.keys) ? /** @type {Partial<DoorKey>[]} */ (f.keys) : [];
  return {
    keys: keys.filter((k) => typeof k.uuid === "string" && k.uuid).map((k) => ({ uuid: k.uuid ?? "", name: k.name ?? "", source: k.source ?? null })),
    lockMod: Number(f.lockMod) || 0,
    pickLock: Object.fromEntries(Object.entries(f.pickLock ?? {}).filter(([, level]) => Number.isFinite(Number(level))).map(([id, level]) => [id, Number(level)])),
  };
}

/**
 * Read a door's ACKS state. Absent flags read as a plain, unspiked door of no
 * type. `type` is the door type it points at (`door-types.mjs`), else the grid
 * row its `kind` names, else null; `chosenKind` is what the wall stores for
 * either, whether or not anything answers to it ("" for none), so a choice that
 * cannot be read stays distinct from no choice. `stuck` is a door held shut by
 * something other than a lock, and holds only while the wall is locked.
 */
export function doorState(wall) {
  const f = wall?.getFlag?.(MODULE_ID, DOOR_FLAG) ?? wall?.flags?.[MODULE_ID]?.[DOOR_FLAG] ?? {};
  const cap = maxSpikes();
  const spikes = Math.max(0, Number(f.spikes) || 0);
  const row = f.type ? null : doorRow(f.kind);
  return {
    spikes: cap == null ? spikes : Math.min(cap, spikes),
    wedged: Boolean(f.wedged),
    evil: Boolean(f.evil),
    kind: row ? f.kind : null,
    chosenKind: [f.type, f.kind].find((held) => typeof held === "string" && held) ?? "",
    type: f.type ? doorTypeOf(f.type) : row && typeOfRow(row),
    double: Boolean(f.double),
    stuck: Boolean(f.stuck) && Number(wall?.ds) === LOCKED,
    bashMod: Number(f.bashMod) || 0,
    jammed: Boolean(f.jammed), // a pick broken off in the lock
    batteredTurns: Math.max(0, Number(f.batteredTurns) || 0),
    ...doorLock(wall),
  };
}

/**
 * The chance in a hundred that this door is found open: its type's, for a door that is shut and not held.
 * @param {WallDocument} wall
 * @returns {number|null}
 */
export const standsOpenChance = (wall) => {
  const chance = Number(wall.ds) === 0 ? Number(doorState(wall).type?.openChance ?? 0) : 0;
  return chance > 0 ? chance : null;
};

/** Is this wall a door at all? (Foundry: 1 = door, 2 = secret door.) */
export const isDoor = (wall) => Number(wall?.door) > 0;

/**
 * The bash throw, as arithmetic — no dice, no documents, so the rule can be
 * tested and shown to a player before anyone commits a round to it.
 *
 * The target is the basher's own Dungeonbashing throw, passed in. Each term
 * applies only when its input is in play (a Strength modifier, a partner, a
 * crowbar, a size step, a spike past the free first) and reads its imported
 * magnitude; the signs are the procedure's. A term that applies and is not
 * imported, and the botch band and rebound every bash needs, are named in
 * `missing`, and a plan with anything missing, or with no target, is not `ready`:
 * its `needs` and `hopeless` are null and nothing may be thrown from it.
 *
 * @param {object} o
 * @param {number|null} o.target  the basher's Dungeonbashing target; null where there is none
 * @param {boolean} [o.proficient] the basher is proficient in that throw
 * @param {number} o.strMod      Strength adjustment of the basher (the STRONGER, if a pair)
 * @param {boolean} o.pair       two adventurers heaving together
 * @param {boolean} o.crowbar    someone has a crowbar in hand
 * @param {number} o.sizeSteps   size categories away from man-sized (positive larger, negative smaller)
 * @param {number} o.spikes      spikes currently holding the door
 * @param {number} o.extra       the Judge's own modifier for an unusual door
 * @param {number} [o.door]      what the door itself adds: its type's modifier and its own
 * @param {number} [o.help]      the helpers' own Strength bonuses, at a door where each adds theirs
 * @param {number} [o.saved]     the basher's saved change, where the plan is shown; a throw adds it itself
 * @returns {{target: number|null, modifier: number, parts: object[], missing: string[], noThrow: boolean,
 *   ready: boolean, needs: number|null, hopeless: boolean|null}} `needs` is the lowest
 *   natural result that succeeds, `hopeless` is true where neither the best
 *   natural result nor an automatic success can
 */
export function bashPlan({ target = null, proficient = false, strMod = 0, pair = false, crowbar = false, sizeSteps = 0, spikes = 0, extra = 0, door = 0, help = 0, saved = 0 } = {}) {
  const parts = [];
  const missing = [];
  const term = (key, count, tableKey, sign) => {
    if (!count) return;
    const unit = figure(tableKey);
    if (unit == null) {
      if (!missing.includes(tableKey)) missing.push(tableKey);
      return;
    }
    const value = sign * count * unit;
    if (value) parts.push({ value, key });
  };
  term("str", Number(strMod) || 0, "bashStrengthFactor", 1);
  term("pair", pair ? 1 : 0, "bashPairBonus", 1);
  term("crowbar", crowbar ? 1 : 0, "bashCrowbarBonus", 1);
  const steps = Math.trunc(Number(sizeSteps) || 0);
  term("size", Math.max(0, steps), "bashSizeBonus", 1);
  term("size", Math.max(0, -steps), "bashSizePenalty", -1);
  term("spikes", Math.max(0, (Number(spikes) || 0) - 1), "bashSpikePenalty", -1);
  if (help) parts.push({ value: help, key: "help" });
  if (door) parts.push({ value: door, key: "door" });
  if (Number(extra)) parts.push({ value: Number(extra), key: "judge" });
  if (saved) parts.push({ value: saved, key: "saved" });
  // The band and the rebound are read for every bash: the die is always rolled.
  if (bashBotchBand() == null) missing.push("bashBotchBand");
  if (bashReboundDamage() == null) missing.push("bashReboundDamage");

  const modifier = parts.reduce((sum, p) => sum + p.value, 0);
  const noThrow = !Number.isFinite(target);
  const ready = !noThrow && !missing.length;
  let needs = null;
  let hopeless = null;
  if (ready) {
    const { succeedMin } = throwFigures();
    const wanted = target - modifier;
    needs = Math.max(dieFloor() ?? 1, proficient && succeedMin != null ? Math.min(wanted, succeedMin) : wanted);
    // An exploding die has no highest total, so no throw is hopeless while the twenties explode.
    hopeless = !explodesTwenties() && DIE_TOP + modifier < target && isAutoSucceed(DIE_TOP, { proficient: Boolean(proficient) }) !== true;
  }
  return { target: noThrow ? null : target, modifier, parts, missing, noThrow, ready, needs, hopeless };
}

/**
 * The basher's Dungeonbashing throw, `{target, proficient}`, or null where the
 * actor has none (no actor, or a creature whose sheet carries no Adventuring
 * figure and holds no such skill). `proficient` is the party check's own report
 * of whether the basher is proficient. Loaded here, not at the top: the party
 * check pulls in the Foundry-bound half of the module, and this file's pure
 * arithmetic is imported without it.
 *
 * @param {Actor|null} actor
 * @returns {Promise<{target: number, proficient: boolean}|null>}
 */
export async function bashThrow(actor) {
  if (!actor) return null;
  const { PARTY_CHECKS, resolveCheck } = await import("./party-rolls.mjs");
  const { warmBorrowedClasses } = await import("../abilities/ability-rolls.mjs");
  await warmBorrowedClasses(actor);
  // The bash itemizes Strength itself, as the stronger of a pair (`bashPlan`).
  const check = resolveCheck(actor, PARTY_CHECKS.dungeonbashing, { strength: false });
  return check && Number.isFinite(check.target) ? { target: check.target, proficient: check.proficient } : null;
}

/**
 * The Strength adjustment a bash uses: the basher's own, whatever its sign, and
 * the stronger of the two where a partner heaves too (RR p. 267). No basher
 * reads 0.
 *
 * @param {Actor|null} actor
 * @param {Actor|null} [partner]
 * @returns {number}
 */
export function bashStrength(actor, partner = null) {
  const mods = [actor, partner].filter(Boolean).map((who) => Number(abilityMod(who, "str")) || 0);
  return mods.length ? Math.max(...mods) : 0;
}

/**
 * What the hands on a door bring to its throw. By the general rule a second pair
 * lends the stronger Strength and the pair's bonus (RR p. 267); at a door whose
 * type says so, the basher throws on their own Strength and each helper adds
 * their unmodified bonus, a penalty never counting.
 * @param {Actor|null} actor the basher
 * @param {Actor[]} team the helpers
 * @param {{helpersAdd?: boolean}|null} [type]
 * @returns {{strMod: number, pair: boolean, help: number}}
 */
export function bashHands(actor, team, type = null) {
  if (!type?.helpersAdd) return { strMod: Math.max(...[actor, ...team].map((who) => bashStrength(actor, who))), pair: team.length > 0, help: 0 };
  return { strMod: bashStrength(actor), pair: false, help: team.reduce((sum, who) => sum + Math.max(0, bashStrength(who)), 0) };
}

/** Write door state, merging over what is stored: only the keys passed are written. */
async function setDoorState(wall, patch) {
  return wall.setFlag(MODULE_ID, DOOR_FLAG, patch);
}

/**
 * The Judge's record of what the door is: its type, and whether it is evil,
 * jammed, wedged, of two leaves or stuck. Only the keys passed are written; a
 * `kind` that is not the key of an imported row (or the empty string, which
 * clears it) is ignored rather than stored, and a `type` replaces the `kind` a
 * door had. A stuck door is shut fast (core's locked state), and one no longer
 * stuck is only shut. Returns the state as stored afterwards.
 *
 * @param {WallDocument} wall
 * @param {{type?: string, kind?: string, evil?: boolean, jammed?: boolean, wedged?: boolean, double?: boolean, stuck?: boolean, lockMod?: number, bashMod?: number}} traits
 *   `type` is a door item's uuid, "" for none; `lockMod` and `bashMod` are this door's own modifiers on a Lockpicking and a Dungeonbashing throw
 */
export async function setDoorTraits(wall, { type, kind, evil, jammed, wedged, double, stuck, lockMod, bashMod } = {}) {
  if (!isDoor(wall)) return { ok: false, reason: "notADoor" };
  const patch = {};
  if (kind !== undefined && (kind === "" || doorRow(kind))) patch.kind = kind;
  if (type !== undefined) Object.assign(patch, { type, kind: "" });
  if (double !== undefined) patch.double = double;
  if (stuck !== undefined) patch.stuck = stuck;
  if (bashMod !== undefined) patch.bashMod = bashMod;
  if (evil !== undefined) patch.evil = Boolean(evil);
  if (jammed !== undefined) patch.jammed = Boolean(jammed);
  if (wedged !== undefined) patch.wedged = wedged;
  if (lockMod !== undefined) patch.lockMod = Number(lockMod) || 0;
  if (stuck !== undefined && stuck !== doorState(wall).stuck) await wall.update({ ds: stuck ? LOCKED : 0 });
  if (Object.keys(patch).length) await setDoorState(wall, patch);
  return { ok: true, state: doorState(wall) };
}

/** Write the door's whole key list; an array is replaced outright by an update. */
export async function setDoorKeys(wall, keys) {
  if (!isDoor(wall)) return { ok: false, reason: "notADoor" };
  await setDoorState(wall, { keys });
  return { ok: true, state: doorState(wall) };
}

/**
 * Record or clear a character's failed hasty pick at this door. A record names the
 * level failed at (`lockAfterFailure`'s ledger); a clear with no level removes the
 * character's entry.
 */
export async function setFailedPick(wall, actorId, level = null) {
  if (!isDoor(wall) || !actorId) return { ok: false, reason: "notADoor" };
  const patch = level == null
    ? { pickLock: { [actorId]: unset() } }
    : { pickLock: lockAfterFailure(doorState(wall).pickLock, actorId, level) };
  await setDoorState(wall, patch);
  return { ok: true, state: doorState(wall) };
}

/**
 * Hammer one spike home. A round per spike, up to the imported limit — and a
 * spiked door is the only thing that keeps an evil door from opening for
 * whatever is on the other side. With no limit imported nothing is hammered.
 */
export async function spikeDoor(wall, actor = null, { post = true } = {}) {
  if (!isDoor(wall)) return { ok: false, reason: "notADoor" };
  const cap = maxSpikes();
  if (cap == null) return { ok: false, reason: "missing", missing: ["doorSpikeMax"] };
  const state = doorState(wall);
  if (state.spikes >= cap) return { ok: false, reason: "full" };
  await setDoorState(wall, { spikes: state.spikes + 1 });
  if (post) await announce(wall, "spiked", { name: actor?.name ?? game.i18n.localize(`${LANG_PREFIX}.someone`), n: state.spikes + 1 });
  return { ok: true, spikes: state.spikes + 1 };
}

/** Pull a spike back out — a Judge's correction, or a party recovering its iron. */
export async function unspikeDoor(wall) {
  const state = doorState(wall);
  if (!state.spikes) return { ok: false, reason: "none" };
  await setDoorState(wall, { spikes: state.spikes - 1 });
  return { ok: true, spikes: state.spikes - 1 };
}

/** The id a saved change to a bash is kept under on the basher. */
export const BASH_THROW = "bash";

/**
 * What a bash's modifier is made of, each part by name.
 * @param {{parts?: Array<{key: string, value: number}>}} plan
 * @returns {string}
 */
const bashSource = (plan) => (plan.parts ?? []).map((p) => `${game.i18n.localize(`${LANG_PREFIX}.mod.${p.key}`)} ${p.value}`).join(", ");

/**
 * The basher's throw and the plan of a bash, from who helps and what is bashed.
 * @param {Actor|null} actor
 * @param {{partner?: Actor|null, helpers?: Actor[], type?: import("./door-types.mjs").DoorType|null, door?: number, crowbar?: boolean, sizeSteps?: number, spikes?: number, extra?: number}} against
 */
async function plannedBash(actor, { partner = null, helpers = [], type = null, ...terms }) {
  const thrown = await bashThrow(actor);
  const hands = bashHands(actor, [partner, ...helpers].filter((who) => who !== null), type);
  return { thrown, plan: bashPlan({ target: thrown?.target ?? null, proficient: thrown?.proficient ?? false, ...hands, ...terms }) };
}

/**
 * One Dungeonbashing attempt against anything: the basher's own throw, the plan
 * (`bashPlan`) with Strength, pair, crowbar, size, spikes and the Judge's term,
 * the die (`rollThrow`), the general rule on the natural die and the botch band
 * (RR p. 267). A door's bash (`bashDoor`) and a container's (`equipment/locks.mjs`
 * `bashOpen`) are this one function; it writes nothing and posts nothing, so the
 * caller applies the outcome and says it (`bashCard`).
 *
 * The natural die is read first: an automatic success (a basher holding the
 * skill) or an automatic failure decides the throw whatever the total, each read
 * through `lib/throws.mjs` and absent until imported; otherwise the total against
 * the target decides. A botch is a failure whose natural result is in the
 * imported band.
 *
 * Refused, before any die is rolled, with `{ok: false, reason: "noThrow"}` where
 * the actor has no Dungeonbashing throw, and `{ok: false, reason: "missing",
 * missing}` where a term it applies is not imported; `missing` names the
 * figures. Whoever helps throws nothing: what they lend the basher is `bashHands`.
 *
 * @param {object} [o]
 * @param {Actor|null} [o.actor] the basher
 * @param {Actor|null} [o.partner] a second basher heaving too
 * @param {Actor[]} [o.helpers] any others
 * @param {import("./door-types.mjs").DoorType|null} [o.type] the type of door, which says what helpers lend
 * @param {number} [o.door] what the door itself adds
 * @param {boolean} [o.crowbar]
 * @param {number} [o.sizeSteps] size categories away from man-sized
 * @param {number} [o.spikes] spikes holding what is bashed
 * @param {number} [o.extra] the Judge's own modifier
 * @param {import("../lib/throw-dialog.mjs").ThrowEdit|null} [o.edit] what a hand changed before the throw (`askBash`)
 * @returns {Promise<{ok: false, reason: "noThrow"|"missing", missing: string[]}|{ok: true, success: boolean, botch: boolean, natural: number|null, total: number, plan: object, damage: number, roll: object, changed: string}>}
 *   `damage` is the rebound a botch costs the basher, 0 otherwise; `plan` holds the target thrown against
 */
export async function bashAttempt({ actor = null, edit = null, ...against } = {}) {
  const { thrown, plan } = await plannedBash(actor, against);
  if (!plan.ready) return { ok: false, reason: plan.noThrow ? "noThrow" : "missing", missing: plan.missing };

  const { asked, target, changed } = editedThrow(plan, edit, savedChange(actor, BASH_THROW));
  const { roll, natural, total } = await rollThrow({ parts: [plan.modifier], asked });
  const success = autoVerdict(natural, { proficient: thrown.proficient }) ?? total >= target;
  const botch = !success && natural >= 1 && natural <= bashBotchBand();
  return { ok: true, success, botch, natural, total, plan: { ...plan, target }, damage: botch ? bashReboundDamage() : 0, roll, changed };
}

/**
 * The override board of a bash, on the seat that pressed; a saved change
 * is kept on the basher. A bash that cannot be thrown asks nothing, and the throw says why.
 * @param {{actor: Actor, title: string, event?: Event|null, partner?: Actor|null, helpers?: Actor[], type?: import("./door-types.mjs").DoorType|null, door?: number, crowbar?: boolean, sizeSteps?: number, spikes?: number, extra?: number}} o
 * @returns {Promise<import("../lib/throw-dialog.mjs").ThrowEdit|null>} `bashAttempt`'s `edit`; null when the board was closed or saved
 */
export async function askBash({ actor, title, event = null, ...against }) {
  const { plan } = await plannedBash(actor, against);
  if (!plan.ready) return {};
  return askThrow({ title, name: actor.name, source: bashSource(plan), modifier: plan.modifier, target: plan.target, holder: actor, id: BASH_THROW, event });
}

/**
 * Post a bash's card: the basher, the total against the target, the outcome
 * word, and the rebound's damage reported (never written, the way a trap reports
 * its own). The one card a door's bash and a container's both make; `opened` is
 * the success word of what was bashed, and a failure reads the door's own
 * "holds" and rebound words.
 *
 * @param {object} o
 * @param {Actor|null} o.actor
 * @param {{success: boolean, botch: boolean, total: number, plan: {target: number, parts?: Array<{key: string, value: number}>}, damage: number, roll: object, changed?: string}} o.attempt a rolled `bashAttempt`
 * @param {string} [o.opened] the localized success word; the door's by default
 * @param {string} [o.flavor] the localized chat flavour; the door's by default
 */
export async function bashCard({ actor = null, attempt, opened = null, flavor = null }) {
  const { success, botch, total, plan, damage, roll, changed } = attempt;
  const name = actor?.name ?? game.i18n.localize(`${LANG_PREFIX}.someone`);
  const fed = [bashSource(plan), traceLine(roll), changed].filter(Boolean).map((line) => `<p class="hint">${foundry.utils.escapeHTML(line)}</p>`).join("");
  const damageLine = damage
    ? `<p><strong>${game.i18n.format(`${LANG_PREFIX}.damageTo`, { name: foundry.utils.escapeHTML(name), damage })}</strong>`
    + ` <em>${game.i18n.localize(`${LANG_PREFIX}.damageIsReported`)}</em></p>`
    : "";
  await postInChatMode({
    speaker: ChatMessage.getSpeaker({ actor }),
    flavor: flavor ?? game.i18n.localize(`${LANG_PREFIX}.bashFlavor`),
    content: `<p>${game.i18n.format(`${LANG_PREFIX}.bashResult`, {
      name,
      total,
      target: plan.target,
      outcome: success ? opened ?? game.i18n.localize(`${LANG_PREFIX}.opened`) : game.i18n.localize(`${LANG_PREFIX}.${botch ? "botched" : "held"}`),
    })}</p>${fed}${damageLine}`,
    rolls: [roll],
  });
}

/**
 * What a door brings to a throw against it, as `bashAttempt` and `askBash` take it.
 * @param {WallDocument} wall
 */
export function doorTerms(wall) {
  const { spikes, type, bashMod } = doorState(wall);
  return { spikes, type, door: (type?.forceMod ?? 0) + bashMod };
}

/**
 * Heave at the door: a `bashAttempt` against it, with the door's spikes, its
 * type's modifier and its own in the plan. The door opens at once on a success, and its spikes tear out with it;
 * a failure whose natural result falls in the botch band hurts the basher, and
 * the card says so. Refusals are `bashAttempt`'s, and a wall that is not a door
 * answers `notADoor`. With `post` false the result is the caller's to report: no
 * card is made and the dice come back as `roll`.
 * @param {WallDocument} wall
 */
export async function bashDoor(wall, { actor = null, partner = null, helpers = [], crowbar = false, sizeSteps = 0, extra = 0, post = true, edit = null } = {}) {
  if (!isDoor(wall)) return { ok: false, reason: "notADoor" };
  await doorTypeReady(wall);
  const attempt = await bashAttempt({ actor, partner, helpers, crowbar, sizeSteps, ...doorTerms(wall), extra, edit });
  if (!attempt.ok) return attempt;

  if (attempt.success) {
    // Forced open: Foundry's own door state opens, and the spikes tore out
    // with it. A door held shut by nothing is no longer locked either.
    await wall.update({ ds: 1 });
    await setDoorState(wall, { spikes: 0, wedged: false, stuck: false });
  }
  if (post) await bashCard({ actor, attempt });
  return attempt;
}

/**
 * Battering a door down asks no throw at all — only time, and only for a
 * door whose type names a time and a tool. Returns the time as the type
 * counts it (`count` of `unit`, with `tool`) and in `rounds`, so the
 * turn engine can spend it. A door of no type answers `noRow` and shows
 * nothing; a type that gives no time answers `tooSolid`. Whether the party
 * holds the tool is the Judge's call.
 *
 * @returns {{ok: true, count: number, unit: string, tool: string, rounds: number, row: object}|{ok: false, reason: "noRow"|"tooSolid", row?: object}}
 */
export function batterPlan(wall) {
  const row = doorState(wall).type;
  if (!row) return { ok: false, reason: "noRow" };
  if (!row.batter) return { ok: false, reason: "tooSolid", row };
  const { count, unit, tool } = row.batter;
  return { ok: true, count, unit, tool, rounds: unit === "turn" ? count * roundsPerTurn() : count, row };
}

/**
 * Batter the door down: Foundry's own door state opens, and the time
 * `batterPlan` priced is spent on the clock of the formation holding the
 * basher (reason "action"). With no basher, or no formation holding them,
 * the door still opens and no time is spent; `spent` is then 0 and `formation`
 * null, so the caller can say so.
 *
 * @param {WallDocument} wall
 * @param {Actor|null} actor  the one swinging the tool
 * @param {object} [opts]
 * @param {boolean} [opts.spend] spend the time on the clock; the turn plan
 *   passes false, having spent its time as it passed
 * @returns {Promise<{ok: boolean, reason?: string, count?: number, unit?: string, tool?: string, rounds?: number, spent?: number, formation?: string|null}>}
 *   `spent` is in rounds
 */
export async function batterDoor(wall, actor = null, { spend = true } = {}) {
  if (!isDoor(wall)) return { ok: false, reason: "notADoor" };
  await doorTypeReady(wall);
  const plan = batterPlan(wall);
  if (!plan.ok) return { ok: false, reason: plan.reason };
  const { count, unit, tool, rounds } = plan;
  await wall.update({ ds: 1 });
  await setDoorState(wall, { stuck: false });
  if (!spend) return { ok: true, count, unit, tool, rounds, spent: 0, formation: null };
  // Loaded here, not at the top: the turn engine pulls in the Foundry-bound
  // half of the module, and this file's pure arithmetic is imported without it.
  const { getFormationForActor } = await import("./formation-model.mjs");
  const { advanceRounds } = await import("./turn-engine.mjs");
  const formation = actor?.id ? getFormationForActor(actor.id) : null;
  if (formation) await advanceRounds(formation, rounds, { reason: "action" });
  return { ok: true, count, unit, tool, rounds, spent: formation ? rounds : 0, formation: formation?.name ?? null };
}

/**
 * Show a secret door: the wall becomes an ordinary door. Only `door` is
 * written, so its open/closed/locked state and every flag, the `door` flag
 * included, stay as they were. A wall that is already an ordinary door is
 * left alone and no write is made, so a second call is harmless. Only a GM
 * client writes (a player's client may not update walls); anywhere else the
 * call refuses and nothing is written. Nothing throws.
 *
 * @param {WallDocument|null} wall
 * @returns {Promise<{ok: true, revealed: boolean}|{ok: false, reason: "noWall"|"notGM"|"notADoor"}>}
 *   `revealed` is true when this call turned a secret door into a door and
 *   false when the wall already showed as one; `reason` names the refusal.
 */
export async function revealSecretDoor(wall) {
  if (!wall) return { ok: false, reason: "noWall" };
  if (!game.user?.isGM) return { ok: false, reason: "notGM" };
  const types = CONST.WALL_DOOR_TYPES;
  const secret = types?.SECRET ?? 2;
  if (Number(wall.door) !== secret) {
    return isDoor(wall) ? { ok: true, revealed: false } : { ok: false, reason: "notADoor" };
  }
  await wall.update({ door: types?.DOOR ?? 1 });
  return { ok: true, revealed: true };
}

/** The formula of a chance in a hundred. */
const PERCENTILE = "1d100";

/**
 * Throw whether a door is found standing open, against the chance its type
 * gives; a success opens it. The card is the Judges' alone, since it tells
 * what stands behind a door nobody has reached. A right click opens the board.
 * @param {WallDocument} wall
 * @param {{event?: Event|null}} [options]
 * @returns {Promise<{ok: false, reason: string}|{ok: true, open: boolean, total: number}>}
 */
export async function throwStandsOpen(wall, { event = null } = {}) {
  await doorTypeReady(wall);
  const { type } = doorState(wall);
  const chance = standsOpenChance(wall);
  if (!type || !chance) return { ok: false, reason: "noChance" };
  const title = game.i18n.localize(`${LANG_PREFIX}.standsOpen`);
  const edit = await askThrow({ title, name: type.name, source: PERCENTILE, target: chance, event });
  if (!edit) return { ok: false, reason: "closed" };
  const { asked, target, changed } = editedThrow({ target: chance }, edit, null);
  const { roll, total } = await rollThrow({ formula: PERCENTILE, asked });
  const open = total <= target;
  if (open) await wall.update({ ds: 1 });
  const line = game.i18n.format(`${LANG_PREFIX}.${open ? "foundOpen" : "foundShut"}`, { name: type.name, total, target });
  await postToJudges({ flavor: title, content: [line, traceLine(roll), changed].filter(Boolean).map((text) => `<p>${foundry.utils.escapeHTML(text)}</p>`).join(""), rolls: [roll] });
  return { ok: true, open, total };
}

/** A one-line note in chat, for the things that are not rolls. */
async function announce(wall, key, data) {
  await postToJudges({ content: `<p>${game.i18n.format(`${LANG_PREFIX}.${key}`, data)}</p>` });
}

/** The door the Judge means: the one selected on the Walls layer. */
export function selectedDoor() {
  const walls = canvas?.walls?.controlled ?? [];
  const doors = walls.map((w) => w.document).filter(isDoor);
  if (!doors.length) {
    notifyGuidance("warn", game.i18n.localize(`${LANG_PREFIX}.selectADoor`));
    return null;
  }
  return doors[0];
}
