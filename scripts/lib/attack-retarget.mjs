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
import { attackInFlight, firstTargetDoc, RETARGET_KEY } from "./patches/attack-throw.mjs";

/** The class core's attack dialog declares, which keys the hooks. */
const DIALOG_CLASS = "attack-throw-dialog";

/** The form fields a retarget carries over, by name; `attackType` first, since it redraws the options. */
const CARRIED = ["attackType", "damageMode", "range", "situational", "messageMode"];

/** How long a change of target settles before it is followed: a click on another token releases the first and sets the second in turn. */
const SETTLE_MS = 80;

/** The key on an attack's context that holds the choices to give the next dialog: `{fields, position}`. `attack-side.mjs` reads the carried attack kind from it. */
export const CARRY_KEY = "retargetCarry";

/** The open dialogs being followed, by the attack's context. */
const following = new Map();

/** The pending follow of each context. */
const timers = new Map();

let warned = false;

/** The one console warning for a shape this file does not read. */
function warnOnce(why) {
  if (warned) return;
  warned = true;
  console.warn(`${MODULE_ID} | ${why}; the system's attack dialog keeps the target it opened with.`);
}

/** Whether two token documents are one token. */
export const sameToken = (a, b) => (a?.uuid ? a.uuid === b?.uuid : a === b);

/**
 * The carried choices of an open dialog, `{name: value}`, from its form: the
 * checked radio of a group, or the value of a text field or select.
 */
export function carryOf(root) {
  const fields = {};
  for (const name of CARRIED) {
    const checked = [...root.querySelectorAll(`input[name="${name}"]`)].find((el) => el.type === "radio" && el.checked);
    const control = checked ?? [...root.querySelectorAll(`input[name="${name}"], select[name="${name}"]`)].find((el) => el.type !== "radio");
    if (control) fields[name] = control.value;
  }
  return fields;
}

/**
 * Set carried choices on a new dialog's form. A radio is set only where its
 * option exists and is enabled. Returns the control to tell the form's change
 * handler about (the attack kind's when it moved, since it redraws the
 * options), or null when nothing differed.
 */
export function applyCarry(root, fields) {
  let told = null;
  for (const name of CARRIED) {
    if (!(name in fields)) continue;
    const value = String(fields[name]);
    const controls = [...root.querySelectorAll(`input[name="${name}"], select[name="${name}"]`)];
    const radios = controls.filter((el) => el.type === "radio");
    if (radios.length) {
      const wanted = radios.find((el) => el.value === value && !el.disabled);
      if (!wanted || wanted.checked) continue;
      wanted.checked = true;
      told ??= wanted;
    } else if (controls[0] && controls[0].value !== value) {
      controls[0].value = value;
      told ??= controls[0];
    }
  }
  return told;
}

/** Whether a rendered dialog is the shape this file reads. */
const readable = (app, root) => typeof app.close === "function" && !!root.querySelector('input[name="situational"]');

/** The render hook: a first render of the dialog is followed, and gets the choices of the one it replaced. */
function onRender(app, element, context) {
  if (!app?.options?.classes?.includes?.(DIALOG_CLASS) || element?.nodeType !== 1) return;
  try {
    const ctx = attackInFlight(context?.actor);
    if (!ctx || ctx.options?.skipDialog) return warnOnce("the attack dialog opened with no attack in flight for its actor");
    if (!readable(app, element)) return warnOnce("the attack dialog is not the shape the module reads");
    if (following.get(ctx) === app) return;
    following.set(ctx, app);
    const carry = ctx[CARRY_KEY];
    delete ctx[CARRY_KEY];
    if (!carry) return;
    const { left, top } = carry.position ?? {};
    if (Number.isFinite(left) && Number.isFinite(top)) app.setPosition?.({ left, top });
    const told = applyCarry(element, carry.fields ?? {});
    if (told) {
      const View = element.ownerDocument?.defaultView ?? globalThis;
      told.dispatchEvent(new View.Event("change", { bubbles: true }));
    }
  } catch (err) {
    console.error(`${MODULE_ID} | the attack dialog could not be followed to a new target; it keeps its first`, err);
  }
}

/** Close the dialog of the attack at the user's new target; the seam's wrapper opens the next. */
async function follow(ctx, app) {
  timers.delete(ctx);
  try {
    if (following.get(ctx) !== app || !app.rendered) return;
    const target = firstTargetDoc();
    if (!target || sameToken(target, ctx.target)) return;
    ctx[CARRY_KEY] = { fields: carryOf(app.element), position: { left: app.position?.left, top: app.position?.top } };
    ctx[RETARGET_KEY] = true;
    following.delete(ctx);
    await app.close({ animate: false });
  } catch (err) {
    delete ctx[RETARGET_KEY];
    delete ctx[CARRY_KEY];
    console.error(`${MODULE_ID} | the attack dialog could not be followed to a new target; it keeps its first`, err);
  }
}

/** The `targetToken` hook: this seat's own change of target is settled, then followed. */
function onTargetToken(user) {
  if (user?.id !== game.user?.id) return;
  for (const [ctx, app] of following) {
    if (!app.rendered) {
      following.delete(ctx);
      continue;
    }
    clearTimeout(timers.get(ctx));
    timers.set(ctx, setTimeout(() => follow(ctx, app), SETTLE_MS));
  }
}

/** The close hook: a dialog shut by the user is no longer followed. */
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
  if (game.system?.id !== "acks") return false;
  if (typeof game.user?.targets?.[Symbol.iterator] !== "function") {
    warnOnce("the user's targets cannot be read");
    return false;
  }
  Hooks.on("renderApplicationV2", onRender);
  Hooks.on("closeApplicationV2", onClose);
  Hooks.on("targetToken", onTargetToken);
  return true;
}
