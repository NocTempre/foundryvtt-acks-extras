/* global game, Hooks, CONST */
/**
 * The system's attack dialog, told which side of the target the attacker stands
 * on, read from the two tokens on the map (RR p. 289).
 *
 * The side itself is `facing.mjs` `attackSide`. This file is its adapter and its
 * seat in the dialog: it turns the attacker's and the target's tokens into
 * bodies in cells, reads the scene's grid, and on the dialog's first render
 * checks core's "Flank / Rear" direction when the map reads flank or rear.
 * Core's own change handling then re-reads the choices and redraws the preview,
 * and the submit reads the form, so the throw and the card follow the choice
 * with no second wrap of any core method. Every render that replaces the
 * dialog's options part also writes one line under the Direction group naming
 * what was read.
 *
 * The preselection is only a default: the user's pick stands, and a pick made
 * by hand is never overwritten, because the preselection happens once per
 * dialog. Every render also hands the attack in flight a reader of the checked
 * direction (`ctx.directionPick`), which the conditions' contributor settles
 * against a vulnerable target each time the throw is built (`settleDirection`),
 * whether the pick is the preselection's or the user's. Backstab is never preselected. Nothing is preselected against a
 * target that is already vulnerable, where the direction bonus and the
 * vulnerable figure are not both taken (RR App. B); the line says so. Whether
 * a target may turn to face its attacker stays with the Judge (RR p. 291): the
 * read is of the token's rotation as the map holds it, and a table that grants
 * the turn rotates the token first.
 *
 * A dialog skipped with the system's skip key is not read: core builds a front
 * attack. On a hex grid no side is read and the line says so.
 *
 * Mixed: pure helpers (`gridKindOf`, `bodyOf`, `readSide`, `standsDown`,
 * `preselects`, `lineFor`, `directionFigures`, `pickedDirection`, `settleDirection`) take plain objects and read no Foundry global; the
 * hook, the setting read and the DOM writes are the rest. A DOM node is told
 * by its `nodeType`, never by the class it was built from: a dialog first
 * rendered in a browser window of its own is built by that window's document,
 * so its nodes and its `Event` are that window's.
 */
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { attackSide, facingStep, FACING_KEYS } from "./facing.mjs";
import { attackMath, subjectOf } from "./conditions.mjs";
import { attackInFlight } from "./patches/attack-throw.mjs";

/** The world setting that switches the read on; read per attack. */
export const SETTING_ATTACK_SIDE = "attackSide";

/** The class of the one line written under the Direction group. */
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

/** Whether a read earns the flank / rear preselection: a flank or a rear, and no stand-down. */
export const preselects = (read, down) => (read?.side === "flank" || read?.side === "rear") && !down;

/**
 * The line under the Direction group and its tooltip for a read, or null for
 * none. No token name is in either. `loc(key, data)` localizes a key of the
 * lib's attackSide lang family.
 *
 * @param {object|null} read from `readSide`
 * @param {boolean} down whether the stand-down applies
 * @param {(key: string, data?: object) => string} loc
 * @returns {{line: string, tip: string}|null}
 */
export function lineFor(read, down, loc) {
  if (!read) return null;
  if (!read.side) return { line: loc("line.hex"), tip: loc("tip.hex") };
  const quiet = (read.side === "flank" || read.side === "rear") && down;
  const side = loc(`side.${read.side}`);
  const degrees = Math.round(read.rotation * 10) / 10;
  const tip = loc("tip.read", { side, facing: loc(`facing.${read.facing}`), rotation: degrees });
  return {
    line: loc(quiet ? "line.readDown" : "line.read", { side }),
    tip: quiet ? `${tip} ${loc("tip.stoodDown")}` : tip,
  };
}

/** Whether the world setting leaves the read on. */
const enabled = () => game.settings.get(MODULE_ID, SETTING_ATTACK_SIDE) !== false;

/** What each open dialog was read as, once: `{read, down, preselected}`. */
const reads = new WeakMap();

/** The read of the attack the dialog was opened for, or null where there is none to make. */
function readFor(context) {
  if (!enabled()) return { read: null, down: false };
  const ctx = attackInFlight(context?.actor);
  if (!ctx || ctx.options?.skipDialog || !ctx.token || !ctx.target) return { read: null, down: false };
  const read = readSide({ attacker: ctx.token, target: ctx.target });
  if (!read) return { read: null, down: false };
  const down = standsDown({ attackerActor: ctx.actor, targetActor: ctx.target.actor, kind: context?.choices?.attackType });
  return { read, down };
}

/** Check core's Flank / Rear and tell the dialog, unless it is shut or a choice is already made. */
function preselectFlank(element) {
  const flank = element.querySelector(`input[name="direction"][value="${DIRECTION_FLANK}"]`);
  const chosen = element.querySelector('input[name="direction"]:checked');
  if (!flank || flank.disabled || (chosen && chosen.value !== DIRECTION_FRONT)) return;
  flank.checked = true;
  const View = element.ownerDocument?.defaultView ?? globalThis;
  flank.dispatchEvent(new View.Event("change", { bubbles: true }));
}

/** Write the one line under the Direction group, in place of any earlier one. */
function writeLine(element, read, down) {
  for (const earlier of element.querySelectorAll(`.${ATTACK_SIDE_CLASS}`)) earlier.remove();
  const words = lineFor(read, down, (key, data) => game.i18n.format(`${LANG_PREFIX}.attackSide.${key}`, data));
  const group = element.querySelector('input[name="direction"]')?.closest(".form-group");
  if (!words || !group) return;
  const line = element.ownerDocument.createElement("p");
  line.className = `hint ${ATTACK_SIDE_CLASS}`;
  line.textContent = words.line;
  line.setAttribute("data-tooltip-text", words.tip);
  group.append(line);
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
    if (!entry) {
      entry = { ...readFor(context), preselected: false };
      reads.set(app, entry);
    }
    if (!options?.parts || options.parts.includes("options")) writeLine(element, entry.read, entry.down);
    if (entry.preselected) return;
    entry.preselected = true;
    if (preselects(entry.read, entry.down)) preselectFlank(element);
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
