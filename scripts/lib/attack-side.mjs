/* global game, Hooks, CONST */
/**
 * The system's attack dialog, told which side of the target the attacker stands
 * on, read from the two tokens on the map (RR p. 289).
 *
 * The side itself is `facing.mjs` `attackSide`. This file is its adapter and its
 * seat in the dialog: it turns the attacker's and the target's tokens into
 * bodies in cells and reads the scene's grid. The side read from the target's
 * rotation is not what picks core's "Flank / Rear" direction: in melee the
 * target turns to face an opponent that engages it (RR p. 291), so a flank or a
 * rear is picked only where something holds the facing (`holdOf`): another
 * opponent already engaging the target, a hidden or (at a rear) sneaking
 * attacker, a blinded or (at a rear) deafened target (RR App. B). Missile and
 * thrown attacks are not picked. Core's own change handling then re-reads the
 * choices and redraws the preview, and the submit reads the form, so the throw
 * and the card follow the choice with no second wrap of any core method. Every
 * render that replaces the dialog's options part writes one block under the
 * Direction group: a line saying how the side is achieved, and a "Pick it for
 * me" checkbox, bound to the user's own setting, that switches the pick off and
 * on (off returns a Direction the module itself checked to Front).
 *
 * The pick is only a default: the user's choice stands, and a choice made by
 * hand is never overwritten, because the pick happens once per dialog (and when
 * the box is ticked, and where a change of attack kind took it back and returns). Every render also hands the attack in flight a reader of
 * the checked direction (`ctx.directionPick`), which the conditions'
 * contributor settles against a vulnerable target each time the throw is built
 * (`settleDirection`), whether the choice is the pick's or the user's.
 * Backstab is never picked. Nothing is picked against a target that is already
 * vulnerable, where the direction bonus and the vulnerable figure are not both
 * taken (RR App. B); the line says so. A token the viewing user may not see
 * (hidden, for a non-GM) neither holds a facing nor is named.
 *
 * A dialog skipped with the system's skip key is not read: core builds a front
 * attack. On a hex grid no side is read and the line says so.
 *
 * Mixed: pure helpers (`gridKindOf`, `bodyOf`, `readSide`, `holdOf`,
 * `standsDown`, `preselects`, `lineFor`, `directionFigures`, `pickedDirection`,
 * `settleDirection`) take plain objects and read no Foundry global; the
 * hook, the setting reads and the DOM writes are the rest. A DOM node is told
 * by its `nodeType`, never by the class it was built from: a dialog first
 * rendered in a browser window of its own is built by that window's document,
 * so its nodes and its `Event` are that window's.
 */
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { attackSide, facingStep, isAdjacent, FACING_KEYS } from "./facing.mjs";
import { attackMath, conditionSet, subjectOf } from "./conditions.mjs";
import { attackInFlight } from "./patches/attack-throw.mjs";
import { CARRY_KEY, sameToken } from "./attack-retarget.mjs";
import { downCause, engagementHolds } from "./aura-reach-logic.mjs";
import { areEnemies } from "./actor-read.mjs";
import { tokenHasStatus, tokenHitPoints } from "./hp-logic.mjs";
import { isMarkerActor } from "./place.mjs";
import { shownTokenName } from "./item-run-card-logic.mjs";

/** The world setting that switches the read, the line and the pick on for every seat; read per attack. */
export const SETTING_ATTACK_SIDE = "attackSide";

/** The per-user setting that lets the module check Flank / Rear for its user; read per attack and per tick. */
export const SETTING_ATTACK_SIDE_PICK = "attackSidePick";

/** The class of the block written under the Direction group: the line and the pick's checkbox. */
export const ATTACK_SIDE_CLASS = "acks-extras-attack-side";

/** The class core's attack dialog declares, which keys the render hook. */
const DIALOG_CLASS = "attack-throw-dialog";

/** Core's direction values: the default, and the choice that holds a flank or a rear. */
const DIRECTION_FRONT = "front";
const DIRECTION_FLANK = "flank";

/** The attack kinds `attackMath` reads; anything else is read as melee. */
const KINDS = ["melee", "missile", "thrown"];

/**
 * The grid of a scene by its core type: `"gridless"`, `"square"`, `"hex"` (every
 * hexagonal type), or null where the type is not a number.
 *
 * @param {number} type `scene.grid.type`
 * @returns {"gridless"|"square"|"hex"|null}
 */
export function gridKindOf(type) {
  if (!Number.isFinite(type)) return null;
  const types = globalThis.CONST?.GRID_TYPES ?? { GRIDLESS: 0, SQUARE: 1 };
  if (type === types.GRIDLESS) return "gridless";
  if (type === types.SQUARE) return "square";
  return "hex";
}

/**
 * A token as a body in cells, `{x, y, w, h}`: its pixel corner over the grid's
 * cell size and its width and height in grid units. Null where any figure is
 * not a finite number or the grid has no cell size.
 *
 * @param {{x: number, y: number, width: number, height: number}} token a TokenDocument
 * @param {{size?: number, sizeX?: number, sizeY?: number}} grid the scene's grid
 * @returns {{x: number, y: number, w: number, h: number}|null}
 */
export function bodyOf(token, grid) {
  const sizeX = grid?.sizeX ?? grid?.size;
  const sizeY = grid?.sizeY ?? grid?.size;
  if (!(sizeX > 0) || !(sizeY > 0)) return null;
  const body = { x: token?.x / sizeX, y: token?.y / sizeY, w: token?.width, h: token?.height };
  return Object.values(body).every(Number.isFinite) ? body : null;
}

/**
 * What the map says of one attack: the grid kind, the side the attacker stands
 * on, and the target's rotation and the compass word for its facing. Null where
 * nothing can be said: a token missing, the two on different scenes or one
 * token, a scene with no readable grid, or bodies that overlap or have no size.
 * On a hex grid the answer is `{kind: "hex", side: null}`: it is told, not read.
 *
 * @param {{attacker: object, target: object}} tokens TokenDocuments
 * @returns {{kind: "gridless"|"square"|"hex", side: "front"|"flank"|"rear"|null, rotation: number|null, facing: string|null}|null}
 */
export function readSide({ attacker, target } = {}) {
  if (!attacker || !target || attacker === target) return null;
  if (attacker.parent !== target.parent) return null;
  if (attacker.id && attacker.id === target.id) return null;
  const grid = target.parent?.grid;
  const kind = gridKindOf(grid?.type);
  if (!kind) return null;
  if (kind === "hex") return { kind, side: null, rotation: null, facing: null };
  const rotation = target.rotation;
  const side = attackSide({ attacker: bodyOf(attacker, grid), target: bodyOf(target, grid), rotation, grid: kind });
  if (!side) return null;
  return { kind, side, rotation, facing: FACING_KEYS[facingStep(rotation)] };
}

/**
 * Whether the conditions of the two creatures give this attack a `vulnerable`
 * term: the figure is read from the registry, so a vulnerable creature whose
 * figure is not imported gives none and the preselection stands. A reader that
 * throws answers false.
 *
 * @param {object} args
 * @param {object|null} args.attackerActor
 * @param {object|null} args.targetActor
 * @param {string} [args.kind] melee, missile or thrown; anything else reads as melee
 * @param {object} [args.values] the registered condition figures; the registry's when omitted
 */
export function standsDown({ attackerActor, targetActor, kind, values } = {}) {
  try {
    const math = attackMath({
      attacker: subjectOf(attackerActor),
      target: subjectOf(targetActor),
      kind: KINDS.includes(kind) ? kind : "melee",
      values,
    });
    return math.terms.some((term) => term.condition === "vulnerable");
  } catch (err) {
    console.error(`${MODULE_ID} | the conditions of an attack could not be read for the side; the side is preselected as read`, err);
    return false;
  }
}

/**
 * The figure each direction's label in the dialog's context states, by direction
 * value: the `(+N)` its tail carries, or null where the label states none. The
 * figure is core's own and is read from what the dialog shows, never held here.
 *
 * @param {Array<{value: string, label: string}>} directions `context.directions`
 * @returns {Record<string, number|null>}
 */
export function directionFigures(directions) {
  const figures = {};
  for (const direction of Array.isArray(directions) ? directions : []) {
    const found = /\(\+?(\d+(?:\.\d+)?)\)\s*$/.exec(String(direction?.label ?? ""));
    figures[direction?.value] = found ? Number(found[1]) : null;
  }
  return figures;
}

/**
 * The direction checked in the dialog right now and its figure, or null where
 * none is checked. The form is the live choice: core's preview and its submit
 * both read it, so it is current where the dialog's own state lags a build.
 *
 * @param {{querySelector: Function}|null} element the dialog's root
 * @param {Record<string, number|null>} figures from `directionFigures`
 * @returns {{value: string, figure: number|null}|null}
 */
export function pickedDirection(element, figures = {}) {
  const checked = element?.querySelector?.('input[name="direction"]:checked');
  return checked ? { value: checked.value, figure: figures[checked.value] ?? null } : null;
}

/**
 * Settle the direction bonus the system's throw adds against the target's
 * `vulnerable` terms: the two are not both taken (RR App. B), and the larger
 * stands. A front pick, no pick or no vulnerable term leaves the terms alone.
 * Where the direction is the larger or equal, the vulnerable terms go; where
 * the vulnerable figure is larger they stay and `offset` is the direction's
 * figure, which the caller cancels. A figure the dialog does not state cannot
 * be compared, so the vulnerable terms go rather than stack.
 *
 * @param {Array<{condition: string, value: number}>} terms from `attackMath`
 * @param {{value: string, figure: number|null}|null} picked from `pickedDirection`
 * @returns {{terms: Array<object>, offset: number, unread: boolean}}
 */
export function settleDirection(terms, picked) {
  const same = { terms, offset: 0, unread: false };
  if (!picked || picked.value === DIRECTION_FRONT) return same;
  const vulnerable = terms.filter((term) => term.condition === "vulnerable");
  if (!vulnerable.length) return same;
  const held = vulnerable.reduce((sum, term) => sum + Number(term.value), 0);
  if (!Number.isFinite(held)) return same;
  const rest = terms.filter((term) => term.condition !== "vulnerable");
  if (!Number.isFinite(picked.figure)) return { terms: rest, offset: 0, unread: true };
  if (picked.figure >= held) return { terms: rest, offset: 0, unread: false };
  return { terms, offset: picked.figure, unread: false };
}

/** An attack kind as `attackMath` reads it: melee unless it names missile or thrown. */
const kindOf = (kind) => (KINDS.includes(kind) ? kind : "melee");

/** The condition ids that hold a facing, or that read only at a rear. */
const HIDDEN = "hidden";
const SNEAKING = "sneaking";
const BLINDED = "blinded";
const DEAFENED = "deafened";

/**
 * What holds the target's facing in a melee attack from its flank or rear, or
 * null where nothing does and the attack is front (RR p. 291: an opponent
 * engaged by a combatant that is not sneaking turns to face it; App. B for the
 * conditions). Held where
 *  1. another opponent of the target engages it: its token is next to the
 *     target, has the target in its own front arc by its own rotation, is not
 *     down, is not the attacker, and `engagementHolds`; or
 *  2. the attacker is hidden, or sneaking with a rear read; or
 *  3. the target is blinded, or deafened with a rear read.
 * Missile and thrown attacks hold nothing: the facing is not at issue.
 *
 * Returns `{by: "engaged", tokens}` (scene order), `{by: "attackerHidden"}`,
 * `{by: "attackerSneaking"}`, `{by: "targetBlinded"}` or `{by: "targetDeafened"}`.
 *
 * @param {object} args
 * @param {object|null} args.read from `readSide`
 * @param {string} [args.kind] melee, missile or thrown; anything else reads as melee
 * @param {object} args.attacker TokenDocument
 * @param {object} args.target TokenDocument
 * @param {Iterable<object>} [args.others] the scene's tokens
 * @param {(actor: object) => Iterable<string>} [args.conditionsOf] the condition ids an actor holds, implied ones included
 * @param {(a: object, b: object) => boolean|null} [args.enemies] the side test; null leaves a body out
 * @param {(token: object) => boolean} [args.isDown] whether a combatant is down
 * @param {(actor: object) => boolean} [args.isMarker] whether an actor is a place or a party marker
 * @param {(token: object) => boolean} [args.seen] whether the viewing user may know the token is there
 * @returns {{by: string, tokens?: object[]}|null}
 */
export function holdOf({ read, kind, attacker, target, others = [], conditionsOf = () => [], enemies = areEnemies, isDown = () => false, isMarker = () => false, seen = () => true } = {}) {
  if (read?.side !== "flank" && read?.side !== "rear") return null;
  if (kindOf(kind) !== "melee") return null;
  const grid = target?.parent?.grid;
  const held = (token) => new Set(conditionsOf(token?.actor) ?? []);
  const targetBody = bodyOf(target, grid);
  const engaged = [];
  for (const other of others ?? []) {
    if (!other || sameToken(other, attacker) || sameToken(other, target)) continue;
    if (!seen(other) || isMarker(other.actor) || isDown(other)) continue;
    if (enemies(other, target) !== true) continue;
    const body = bodyOf(other, grid);
    if (!isAdjacent({ attacker: body, target: targetBody })) continue;
    if (attackSide({ attacker: targetBody, target: body, rotation: other.rotation, grid: read.kind }) !== "front") continue;
    if (!engagementHolds({ token: other, actor: other.actor }, { token: target, actor: target?.actor }, { conditionsOf })) continue;
    engaged.push(other);
  }
  if (engaged.length) return { by: "engaged", tokens: engaged };
  const mine = held(attacker);
  const theirs = held(target);
  const rear = read.side === "rear";
  if (mine.has(HIDDEN)) return { by: "attackerHidden" };
  if (rear && mine.has(SNEAKING)) return { by: "attackerSneaking" };
  if (theirs.has(BLINDED)) return { by: "targetBlinded" };
  if (rear && theirs.has(DEAFENED)) return { by: "targetDeafened" };
  return null;
}

/**
 * Whether the module picks core's Flank / Rear: the user has the pick on, the
 * attack is melee from a flank or a rear whose facing is held, and no
 * stand-down applies. A ranged attack is never picked.
 *
 * @param {{read: object|null, kind?: string, hold?: object|null, down?: boolean, pick?: boolean}} view
 */
export const preselects = ({ read, kind, hold = null, down = false, pick = true } = {}) =>
  pick === true && !down && !!hold && (read?.side === "flank" || read?.side === "rear") && kindOf(kind) === "melee";

/** The names of the bodies that engage, first two and a count; a name the viewer may not see reads as another combatant. */
function namesFor(tokens, nameOf, loc) {
  const names = tokens.map((token) => nameOf(token) ?? loc("names.other"));
  if (names.length === 1) return names[0];
  if (names.length === 2) return loc("names.two", { a: names[0], b: names[1] });
  return loc("names.more", { a: names[0], b: names[1], count: names.length - 2 });
}

/**
 * The line under the Direction group and its tooltip, or null for none: which
 * side was read and how it is achieved. A name appears only through `nameOf`,
 * which answers null where the viewer may not see one. `loc(key, data)`
 * localizes a key of the lib's attackSide lang family.
 *
 * @param {object|null} read from `readSide`
 * @param {boolean} down whether the stand-down applies
 * @param {(key: string, data?: object) => string} loc
 * @param {{kind?: string, hold?: object|null, nameOf?: (token: object) => string|null}} [how]
 * @returns {{line: string, tip: string}|null}
 */
export function lineFor(read, down, loc, { kind, hold = null, nameOf = () => null } = {}) {
  if (!read) return null;
  if (!read.side) return { line: loc("line.hex"), tip: loc("tip.hex") };
  const side = loc(`side.${read.side}`);
  const facing = loc(`facing.${read.facing}`);
  const degrees = Math.round(read.rotation * 10) / 10;
  const tip = `${loc("tip.read", { side, facing, rotation: degrees })} ${loc("tip.setting")}`;
  if (read.side === "front") return { line: loc("line.front", { facing }), tip };
  const where = loc(`where.${read.side}`);
  if (kindOf(kind) !== "melee") return { line: loc("line.ranged", { where }), tip };
  if (!hold) return { line: loc("line.open", { where }), tip };
  const how = loc(`line.by.${hold.by}`, { names: hold.tokens ? namesFor(hold.tokens, nameOf, loc) : "" });
  const line = loc("line.held", { side, facing, how });
  return down ? { line: `${line}${loc("line.downSuffix")}`, tip: `${tip} ${loc("tip.stoodDown")}` } : { line, tip };
}

/** Whether the world setting leaves the read on. */
const enabled = () => game.settings.get(MODULE_ID, SETTING_ATTACK_SIDE) !== false;

/** Whether this user has the pick on. */
const pickOn = () => game.settings.get(MODULE_ID, SETTING_ATTACK_SIDE_PICK) !== false;

/** What each open dialog was read as: `{read, attacker, target, ctx, kind, view, preselected, picked, waits, dispatching, bound}`; `waits` is a pick taken back on a change of attack kind. */
const reads = new WeakMap();

/** The map's read of the attack the dialog was opened for, with its tokens, or `{read: null}` where there is none to make. */
function readFor(context) {
  if (!enabled()) return { read: null };
  const ctx = attackInFlight(context?.actor);
  if (!ctx || ctx.options?.skipDialog || !ctx.token || !ctx.target) return { read: null };
  const read = readSide({ attacker: ctx.token, target: ctx.target });
  return read ? { read, ctx, attacker: ctx.token, target: ctx.target } : { read: null };
}

/** Whether a token is down: hit points at or below zero, or the defeated status. */
const tokenDown = (token) =>
  downCause({
    hp: tokenHitPoints(token, token.baseActor)?.value ?? null,
    defeated: tokenHasStatus(token, token.baseActor, globalThis.CONFIG?.specialStatusEffects?.DEFEATED ?? "dead"),
  }) !== null;

/** The read for one attack kind: `{read, kind, down, hold}`. */
function viewOf(entry, kind) {
  const { read, ctx, attacker, target } = entry;
  const sided = read.side === "flank" || read.side === "rear";
  const down = sided && standsDown({ attackerActor: ctx.actor, targetActor: target.actor, kind });
  const hold = sided
    ? holdOf({
        read, kind, attacker, target,
        others: [...(target.parent?.tokens ?? [])],
        conditionsOf: (actor) => conditionSet(actor?.statuses ?? []),
        isDown: tokenDown,
        isMarker: isMarkerActor,
        seen: (token) => game.user?.isGM === true || token.hidden !== true,
      })
    : null;
  return { read, kind, down, hold };
}

/** The name of a token as the viewer may see it, or null. */
const nameOfToken = (token) =>
  shownTokenName(
    { name: token.name, displayName: token.displayName, isOwner: token.testUserPermission?.(game.user, "OWNER") === true, isSecret: token.isSecret === true },
    globalThis.CONST?.TOKEN_DISPLAY_MODES ?? {},
  );

/**
 * Check core's Flank / Rear and tell the dialog, unless it is shut or a choice
 * is already made. The module's own dispatch is marked on the entry so the
 * dialog's change watcher does not take it for a hand pick.
 */
function preselectFlank(element, entry) {
  const flank = element.querySelector(`input[name="direction"][value="${DIRECTION_FLANK}"]`);
  const chosen = element.querySelector('input[name="direction"]:checked');
  if (!flank || flank.disabled || (chosen && chosen.value !== DIRECTION_FRONT)) return;
  flank.checked = true;
  entry.picked = true;
  signalChange(element, entry, flank);
}

/** Return Direction to Front where the module's own pick is still the checked one. */
function releaseFlank(element, entry) {
  if (!entry.picked) return;
  entry.picked = false;
  const front = element.querySelector(`input[name="direction"][value="${DIRECTION_FRONT}"]`);
  const chosen = element.querySelector('input[name="direction"]:checked');
  if (!front || front.disabled || chosen?.value !== DIRECTION_FLANK) return;
  front.checked = true;
  signalChange(element, entry, front);
}

/** Tell core's form a control changed, from the dialog's own window. */
function signalChange(element, entry, control) {
  const View = element.ownerDocument?.defaultView ?? globalThis;
  entry.dispatching = true;
  try {
    control.dispatchEvent(new View.Event("change", { bubbles: true }));
  } finally {
    entry.dispatching = false;
  }
}

/** The checkbox's change: saved for the user; core never hears it, since it names no field. */
function onPickChange(event, element, entry) {
  event.stopPropagation();
  const on = event.target.checked === true;
  Promise.resolve(game.settings.set(MODULE_ID, SETTING_ATTACK_SIDE_PICK, on)).catch((err) =>
    console.error(`${MODULE_ID} | the attack dialog's pick could not be saved`, err));
  if (!on) return releaseFlank(element, entry);
  if (preselects({ ...entry.view, pick: true })) preselectFlank(element, entry);
}

/** Write the block under the Direction group, in place of any earlier one: the line, and the checkbox where a side was read. */
function writeLine(element, entry) {
  for (const earlier of element.querySelectorAll(`.${ATTACK_SIDE_CLASS}`)) earlier.remove();
  const { read, down, hold, kind } = entry.view ?? {};
  const words = lineFor(read, down, (key, data) => game.i18n.format(`${LANG_PREFIX}.attackSide.${key}`, data), { kind, hold, nameOf: nameOfToken });
  const group = element.querySelector('input[name="direction"]')?.closest(".form-group");
  if (!words || !group) return;
  const doc = element.ownerDocument;
  const block = doc.createElement("div");
  block.className = ATTACK_SIDE_CLASS;
  const line = doc.createElement("p");
  line.className = `${ATTACK_SIDE_CLASS}__line`;
  line.textContent = words.line;
  line.setAttribute("data-tooltip-text", words.tip);
  block.append(line);
  if (read.side) {
    const label = doc.createElement("label");
    label.className = `${ATTACK_SIDE_CLASS}__pick`;
    label.setAttribute("data-tooltip-text", game.i18n.localize(`${LANG_PREFIX}.attackSide.pick.tip`));
    const box = doc.createElement("input");
    box.type = "checkbox";
    box.checked = pickOn();
    box.addEventListener("change", (event) => onPickChange(event, element, entry));
    label.append(box, doc.createTextNode(` ${game.i18n.localize(`${LANG_PREFIX}.attackSide.pick.label`)}`));
    block.append(label);
  }
  group.append(block);
}

/** The render hook: the first render of the attack dialog reads and preselects, every options render writes the line. */
function onRenderApplication(app, element, context, options) {
  if (!app?.options?.classes?.includes?.(DIALOG_CLASS) || element?.nodeType !== 1) return;
  try {
    // The attack in flight reads the direction from this form each time the throw is built, whatever the setting says.
    const ctx = attackInFlight(context?.actor);
    if (ctx) {
      const figures = context?.directions ? directionFigures(context.directions) : (ctx.directionFigures ?? {});
      ctx.directionFigures = figures;
      ctx.directionPick = () => pickedDirection(element, figures);
    }
  } catch (err) {
    console.error(`${MODULE_ID} | the attack dialog's direction could not be bound; a picked direction is not settled against the target's conditions`, err);
  }
  try {
    let entry = reads.get(app);
    const first = !entry;
    if (first) {
      entry = { ...readFor(context), preselected: false, picked: false, waits: false, dispatching: false, bound: false };
      reads.set(app, entry);
    }
    if (!entry.read) return;
    // A retarget's first render still holds the kind to be carried; the dialog's own comes after it.
    const carried = first ? entry.ctx?.[CARRY_KEY]?.fields?.attackType : undefined;
    entry.view = viewOf(entry, carried ?? context?.choices?.attackType);
    if (!entry.bound) {
      entry.bound = true;
      // A direction changed by anything but the module's own dispatch is a hand pick, which Untick leaves alone.
      element.addEventListener("change", (event) => {
        if (!entry.dispatching && event.target?.matches?.('input[name="direction"]')) entry.picked = entry.waits = false;
      });
    }
    if (!options?.parts || options.parts.includes("options")) writeLine(element, entry);
    const earned = preselects({ ...entry.view, pick: pickOn() });
    const firstPick = !entry.preselected;
    entry.preselected = true;
    if (earned && (firstPick || entry.waits)) {
      entry.waits = false;
      preselectFlank(element, entry);
    } else if (!earned && entry.picked) {
      // The attack kind moved to one that is not picked: the module's own pick goes back, and returns with the kind.
      entry.waits = true;
      releaseFlank(element, entry);
    }
  } catch (err) {
    console.error(`${MODULE_ID} | the attack dialog's side could not be read; the dialog stands as the system builds it`, err);
  }
}

/**
 * Install the render hook. At `ready`, after the conditions are installed, since
 * the stand-down reads them.
 *
 * @returns {boolean} whether the hook is installed
 */
export function installAttackSide() {
  if (game.system?.id !== "acks") return false;
  Hooks.on("renderApplicationV2", onRenderApplication);
  return true;
}
