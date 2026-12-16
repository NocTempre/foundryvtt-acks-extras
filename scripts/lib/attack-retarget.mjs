// @ts-check
/* global game, Hooks */
/**
 * The system's attack dialog follows the user's current target.
 *
 * The system reads the user's targets once, as `makeAttackThrow` starts, and
 * its dialog holds that token in a private field, so no outside code can move
 * it. While the dialog is open this file hears the seat's own `targetToken`
 * changes; when the first target is another token it records the dialog's
 * choices, closes it, and leaves a request on the attack's context
 * (`RETARGET_KEY`) that the attack seam's wrapper answers by asking the system
 * again, with the context read afresh for the new target. The system then
 * reads the new target itself and opens its dialog, and the first render of
 * that dialog gets the choices and the window's place back.
 *
 * Carried over: the attack kind, grip, range band, situational modifier and
 * message mode. Not carried: the direction and the subjacent box, which say
 * something about one target and are read again for the next (`attack-side.mjs`
 * reads the map for the new token). A target cleared to none keeps the dialog's
 * own, as the cast and influence dialogs do, and a dialog skipped with the
 * system's skip key has nothing to follow.
 *
 * Fails open. A dialog that is not the shape this file reads (no attack in
 * flight for its actor, no situational field, no `close`), or a user whose
 * targets cannot be iterated, leaves the system's dialog as it is, with one
 * console warning. Pure pieces (`carryOf`, `applyCarry`, `sameToken`) take a
 * DOM-like root and read no Foundry global; a DOM node is told by its
 * `nodeType`, and an event is made from the node's own window.
 */
import { MODULE_ID } from "./constants.mjs";
import { getPath } from "./dotted-path.mjs";
import { attackInFlight, firstTargetDoc, RETARGET_KEY } from "./patches/attack-throw.mjs";
import { isRecord } from "./sheet-rows.mjs";

/** @typedef {Record<string, unknown>} AttackCtx the attack's context, a bag the seam and this file write keys on */
/** @typedef {foundry.applications.api.ApplicationV2.Any} Dialog */
/** @typedef {HTMLInputElement | HTMLSelectElement} Field */

/** The class core's attack dialog declares, which keys the hooks. */
const DIALOG_CLASS = "attack-throw-dialog";

/** The form fields a retarget carries over, by name; `attackType` first, since it redraws the options. */
const CARRIED = ["attackType", "damageMode", "range", "situational", "messageMode"];

/** How long a change of target settles before it is followed: a click on another token releases the first and sets the second in turn. */
const SETTLE_MS = 80;

/** The key on an attack's context that holds the choices to give the next dialog: `{fields, position}`. `attack-side.mjs` reads the carried attack kind from it. */
export const CARRY_KEY = "retargetCarry";

/**
 * The open dialogs being followed, by the attack's context.
 * @type {Map<AttackCtx, Dialog>}
 */
const following = new Map();

/**
 * The pending follow of each context.
 * @type {Map<AttackCtx, ReturnType<typeof setTimeout>>}
 */
const timers = new Map();

let warned = false;

/**
 * The one console warning for a shape this file does not read.
 * @param {string} why
 */
function warnOnce(why) {
  if (warned) return;
  warned = true;
  console.warn(`${MODULE_ID} | ${why}; the system's attack dialog keeps the target it opened with.`);
}

/**
 * Whether two token documents are one token.
 * @param {unknown} a
 * @param {unknown} b
 * @returns {boolean}
 */
export function sameToken(a, b) {
  const uuid = getPath(a, "uuid");
  return uuid ? uuid === getPath(b, "uuid") : a === b;
}

/**
 * The inputs and selects of a form that a selector names.
 * @param {ParentNode} root
 * @param {string} selector
 * @returns {Field[]}
 */
function fieldsMatching(root, selector) {
  /** @type {NodeListOf<Field>} */
  const found = root.querySelectorAll(selector);
  return [...found];
}

/**
 * Whether a field is a radio button.
 * @param {Field} el
 * @returns {el is HTMLInputElement}
 */
const isRadio = (el) => el.matches("input[type=radio]");

/**
 * The carried choices of an open dialog, `{name: value}`, from its form: the
 * checked radio of a group, or the value of a text field or select.
 * @param {ParentNode} root
 * @returns {Record<string, string>}
 */
export function carryOf(root) {
  /** @type {Record<string, string>} */
  const fields = {};
  for (const name of CARRIED) {
    const checked = fieldsMatching(root, `input[name="${name}"]`).find((el) => isRadio(el) && el.checked);
    const control = checked ?? fieldsMatching(root, `input[name="${name}"], select[name="${name}"]`).find((el) => !isRadio(el));
    if (control) fields[name] = control.value;
  }
  return fields;
}

/**
 * Set carried choices on a new dialog's form. A radio is set only where its
 * option exists and is enabled. Returns the control to tell the form's change
 * handler about (the attack kind's when it moved, since it redraws the
 * options), or null when nothing differed.
 * @param {ParentNode} root
 * @param {Record<string, unknown>} fields
 * @returns {Field | null}
 */
export function applyCarry(root, fields) {
  /** @type {Field | null} */
  let told = null;
  for (const name of CARRIED) {
    if (!(name in fields)) continue;
    const value = String(fields[name]);
    const controls = fieldsMatching(root, `input[name="${name}"], select[name="${name}"]`);
    const radios = controls.filter(isRadio);
    const first = controls.at(0);
    if (radios.length) {
      const wanted = radios.find((el) => el.value === value && !el.disabled);
      if (!wanted || wanted.checked) continue;
      wanted.checked = true;
      told ??= wanted;
    } else if (first && first.value !== value) {
      first.value = value;
      told ??= first;
    }
  }
  return told;
}

/**
 * Whether a rendered dialog is the shape this file reads.
 * @param {{close?: unknown}} app
 * @param {ParentNode} root
 * @returns {boolean}
 */
const readable = (app, root) => typeof app.close === "function" && Boolean(root.querySelector("input[name=situational]"));

/**
 * Remove keys this module put on an attack's context.
 * @param {AttackCtx} ctx
 * @param {...string} keys
 */
function dropKeys(ctx, ...keys) {
  for (const key of keys) {
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- the context is a bag the seam and this file key by their own constants
    delete ctx[key];
  }
}

/**
 * The context of the attack a rendered dialog belongs to, or null (with the one warning) where the dialog is not the shape this file reads.
 * @param {Dialog} app
 * @param {HTMLElement} element
 * @param {unknown} context
 * @returns {AttackCtx | null}
 */
function dialogContext(app, element, context) {
  /** @type {unknown} */
  const ctx = attackInFlight(getPath(context, "actor"));
  if (!isRecord(ctx) || getPath(ctx, "options.skipDialog")) {
    warnOnce("the attack dialog opened with no attack in flight for its actor");
    return null;
  }
  if (!readable(app, element)) {
    warnOnce("the attack dialog is not the shape the module reads");
    return null;
  }
  return ctx;
}

/**
 * Give a followed dialog the choices and the window's place the one it replaced carried.
 * @param {Dialog} app
 * @param {HTMLElement} element
 * @param {unknown} carry
 */
function restoreCarry(app, element, carry) {
  if (!isRecord(carry)) return;
  const position = carry["position"];
  const left = getPath(position, "left");
  const top = getPath(position, "top");
  if (typeof left === "number" && typeof top === "number" && Number.isFinite(left) && Number.isFinite(top)) void app.setPosition({ left, top });
  const fields = carry["fields"];
  const told = applyCarry(element, isRecord(fields) ? fields : {});
  if (told) {
    const View = element.ownerDocument.defaultView ?? globalThis;
    told.dispatchEvent(new View.Event("change", { bubbles: true }));
  }
}

/**
 * The render hook: a first render of the dialog is followed, and gets the choices of the one it replaced.
 * @param {Dialog} app
 * @param {HTMLElement} element
 * @param {unknown} context
 */
function onRender(app, element, context) {
  if (!app.options.classes.includes(DIALOG_CLASS) || element.nodeType !== 1) return;
  try {
    const ctx = dialogContext(app, element, context);
    if (!ctx || following.get(ctx) === app) return;
    following.set(ctx, app);
    const carry = ctx[CARRY_KEY];
    dropKeys(ctx, CARRY_KEY);
    restoreCarry(app, element, carry);
  } catch (err) {
    console.error(`${MODULE_ID} | the attack dialog could not be followed to a new target; it keeps its first`, err);
  }
}

/**
 * Close the dialog of the attack at the user's new target; the seam's wrapper opens the next.
 * @param {AttackCtx} ctx
 * @param {Dialog} app
 * @returns {Promise<void>}
 */
async function follow(ctx, app) {
  timers.delete(ctx);
  try {
    if (following.get(ctx) !== app || !app.rendered) return;
    const target = firstTargetDoc();
    if (!target || sameToken(target, ctx["target"])) return;
    ctx[CARRY_KEY] = { fields: carryOf(app.element), position: { left: app.position.left, top: app.position.top } };
    ctx[RETARGET_KEY] = true;
    following.delete(ctx);
    await app.close({ animate: false });
  } catch (err) {
    dropKeys(ctx, RETARGET_KEY, CARRY_KEY);
    console.error(`${MODULE_ID} | the attack dialog could not be followed to a new target; it keeps its first`, err);
  }
}

/** @returns {{system?: {id: string}, user?: {id?: string, targets?: {[Symbol.iterator]?: unknown}} | null} | undefined} the game, where it exists */
const gameNow = () => (typeof game === "undefined" ? undefined : game);

/**
 * The `targetToken` hook: this seat's own change of target is settled, then followed.
 * @param {{id?: string | null} | null | undefined} user
 */
function onTargetToken(user) {
  if (user?.id !== gameNow()?.user?.id) return;
  for (const [ctx, app] of following) {
    if (!app.rendered) {
      following.delete(ctx);
      continue;
    }
    clearTimeout(timers.get(ctx));
    timers.set(ctx, setTimeout(() => {
      void follow(ctx, app);
    }, SETTLE_MS));
  }
}

/**
 * The close hook: a dialog shut by the user is no longer followed.
 * @param {Dialog} app
 */
function onClose(app) {
  for (const [ctx, held] of following) {
    if (held !== app) continue;
    following.delete(ctx);
    clearTimeout(timers.get(ctx));
    timers.delete(ctx);
  }
}

/**
 * Install the hooks. At `ready`, after the attack seam and the side read, so
 * the context the render hook finds is the seam's.
 *
 * @returns {boolean} whether the hooks are installed
 */
export function installAttackRetarget() {
  if (gameNow()?.system?.id !== "acks") return false;
  if (typeof gameNow()?.user?.targets?.[Symbol.iterator] !== "function") {
    warnOnce("the user's targets cannot be read");
    return false;
  }
  Hooks.on("renderApplicationV2", onRender);
  Hooks.on("closeApplicationV2", onClose);
  Hooks.on("targetToken", onTargetToken);
  return true;
}
