// @ts-check
/* global game, Hooks */
/**
 * What the seats see of a condition that rules an attack out (RR 507-515): the
 * footer lines of the system's attack card, and the notes in its attack dialog.
 *
 * The refusal itself, and the kinds a Player is not offered, are the
 * conditions' contributor (`status-effects.mjs`). This file only draws.
 *
 * The card: an attack its attacker's conditions rule out that is made anyway (a
 * Judge's, or a spell carrier's delivery) says so in one footer line, worded for
 * the Judge's seat or plainly for a Player's; a target that rules the kind of
 * attack out (a Hidden one) gets its own line on every seat's card and never blocks.
 * The lines are drawn from the stamp the attack seam leaves on the card
 * (`ATTACK_BARS_FLAG`) and never recomputed, so an old card keeps what its
 * throw told. A Player's refusal posts no card, since no attack is made.
 *
 * The dialog: where a weapon's attack dropped a kind, one line at the top of
 * the options says which kind and why; with no weapon, the radio of each kind
 * ruled out is disabled in the system's own way and its tooltip names the
 * conditions. A Judge's dialog offers every kind and is not touched. Fails
 * open: where the options markup is not found the dialog is left as it is, with
 * one console warning.
 */
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { conditionLabel } from "./conditions.mjs";
import { ATTACK_BARS_FLAG, attackInFlight } from "./patches/attack-throw.mjs";
import { barredKindsOf } from "./status-effects.mjs";
import { cardFooter } from "./attack-card-target-ac.mjs";
import { el, elementOf, makeLoc } from "./util.mjs";
import { isRecord } from "./sheet-rows.mjs";

/** @typedef {{key: string, conditions: string[], target?: string, kind?: string, judge?: boolean}} AttackBar one bar of a card's stamp */

/**
 * `attackInFlight` as this file reads it: the attack's context, whose `weapon` a dialog render tests.
 * @type {(actor: unknown) => ({weapon?: unknown} & object) | null}
 */
const flightOf = attackInFlight;

/** The class on a card line, the mark a re-render removes it by. */
export const ATTACK_BAR_CLASS = "acks-extras-attack-bar";

/** The class on the dialog's line. */
export const ATTACK_BAR_NOTE_CLASS = "acks-extras-attack-bar-note";

/** The class core's attack dialog declares, which keys the hook. */
const DIALOG_CLASS = "attack-throw-dialog";

/** The card lines' and the dialog's own lang branch (`attackBar`). */
const BAR_PREFIX = `${LANG_PREFIX}.conditionRoll.attackBar`;
const text = makeLoc(BAR_PREFIX);

/**
 * The condition ids as their labels, each once.
 * @param {Iterable<string>} ids
 * @returns {string}
 */
const namesOf = (ids) => [...new Set(ids)].map((id) => conditionLabel(id)).join(", ");

/**
 * The label core gives a kind of attack.
 * @param {string} kind
 * @returns {string}
 */
const kindName = (kind) => game.i18n.localize(`ACKS.throw.attackType.${kind}`);

/**
 * Whether a stamp row is a bar that names conditions.
 * @param {unknown} bar
 * @returns {bar is AttackBar}
 */
const isBar = (bar) => isRecord(bar) && Array.isArray(bar["conditions"]) && bar["conditions"].length > 0;

/**
 * The lines a card's stamp draws, in the stamp's order: for a `forbidden` bar
 * the conditions that ruled the attack out, with that a Judge made it anyway
 * where the bar is stamped `judge: true` and with its kind named where not,
 * for a `shielded` bar the target and the conditions that rule this kind of
 * attack out against it, and for a `shot` bar the target and why a shot at it is
 * outside the page's rules, and for a `mounted` bar who on the mount already
 * attacked, or that the mount is not trained to, and for a `vehicle` bar whose
 * attack from it is out of turn. A row that is not `{key, conditions}` draws nothing.
 *
 * @param {unknown} stamp the card's flag: a list of `AttackBar` rows where the card has one
 * @returns {string[]}
 */
export function attackBarLines(stamp) {
  /** @type {string[]} */
  const out = [];
  /** @type {unknown[]} */
  const bars = Array.isArray(stamp) ? stamp : [];
  for (const bar of bars) {
    if (!isBar(bar)) continue;
    if (bar.key === "forbidden") {
      if (bar.judge === true) out.push(text("forbidden", { conditions: namesOf(bar.conditions) }));
      else if (typeof bar.kind === "string" && bar.kind) out.push(text("forbiddenKind", { kind: kindName(bar.kind), conditions: namesOf(bar.conditions) }));
    } else if (bar.key === "shielded") {
      out.push(text("shielded", { target: bar.target ?? "", conditions: namesOf(bar.conditions) }));
    } else if (bar.key === "mounted") {
      out.push(text(bar.conditions.includes("untrained") ? "mountUntrained" : "mountSpent", { target: bar.target ?? "" }));
    } else if (bar.key === "vehicle") {
      for (const part of bar.conditions) out.push(text(`vehicle.${part}`, { target: bar.target ?? "" }));
    } else if (bar.key === "shot") {
      out.push(text("shot", { target: bar.target ?? "", conditions: namesOf(bar.conditions) }));
    }
  }
  return out;
}

/**
 * The dialog's line for the kinds a weapon's attack dropped: kinds that share
 * their conditions are one sentence, in the order given. Empty for none.
 *
 * @param {Map<string, string[]> | null | undefined} barred  kind to the conditions ruling it out
 * @param {(kind: string) => string} nameOfKind  the kind as the dialog labels it
 * @returns {string}
 */
export function attackBarNote(barred, nameOfKind) {
  /** @type {Map<string, string[]>} */
  const groups = new Map();
  for (const [kind, ids] of barred ?? []) {
    const by = namesOf(ids);
    groups.set(by, [...(groups.get(by) ?? []), nameOfKind(kind)]);
  }
  return [...groups].map(([conditions, kinds]) => text(kinds.length > 1 ? "noteMany" : "noteOne", { kinds: kinds.join(", "), conditions })).join(" ");
}

/**
 * Draw the card's lines: remove what an earlier render left, then append them to the footer, making it where the card has none.
 * @param {ChatMessage.Implementation} message
 * @param {HTMLElement} html
 */
function onRenderMessage(message, html) {
  const lines = attackBarLines(message.flags[MODULE_ID]?.[ATTACK_BARS_FLAG]);
  const card = elementOf(html)?.querySelector(".attack-throw-card");
  if (!lines.length || !card) return;
  for (const old of card.querySelectorAll(`.${ATTACK_BAR_CLASS}`)) old.remove();
  const footer = cardFooter(card);
  for (const line of lines) footer.append(el("span", ATTACK_BAR_CLASS, line));
}

let warned = false;

/**
 * The one console warning for a dialog shape this file does not read.
 * @param {string} why
 */
function warnOnce(why) {
  if (warned) return;
  warned = true;
  console.warn(`${MODULE_ID} | ${why}; the attack dialog shows no note of the kinds its conditions rule out.`);
}

/**
 * Whether a found node is a form input.
 * @param {Element | null} node
 * @returns {node is HTMLInputElement}
 */
const isInput = (node) => node?.matches("input") === true;

/**
 * Write the dialog's note, or disable the radios, for the attack in flight; every options render writes it again.
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {HTMLElement} element
 * @param {unknown} context
 */
function onRenderDialog(app, element, context) {
  if (!app.options.classes.includes(DIALOG_CLASS) || element.nodeType !== 1) return;
  try {
    const ctx = flightOf(isRecord(context) ? context["actor"] : undefined);
    if (!ctx) return;
    for (const old of element.querySelectorAll(`.${ATTACK_BAR_NOTE_CLASS}`)) old.remove();
    const barred = barredKindsOf(ctx, { offeredOnly: true });
    if (!barred.size) return;
    const options = element.querySelector(".attack-throw-options");
    if (!options) {
      warnOnce("the attack dialog has no options section");
      return;
    }
    if (ctx.weapon) {
      const note = attackBarNote(barred, kindName);
      if (note) options.prepend(el("p", ATTACK_BAR_NOTE_CLASS, note));
      return;
    }
    for (const [kind, ids] of barred) {
      const radio = element.querySelector(`input[name="attackType"][value="${kind}"]`);
      if (!isInput(radio)) continue;
      radio.disabled = true;
      radio.closest("label")?.setAttribute("data-tooltip-text", text("tip", { kind: kindName(kind), conditions: namesOf(ids) }));
    }
  } catch (error) {
    console.warn(`${MODULE_ID} | the attack dialog's note of barred kinds could not be written; the dialog is left as it is`, error);
  }
}

let hooked = false;

/** Install the render hooks that draw the card's lines and the dialog's note, once. Called where lib registers its hooks. */
export function installAttackBars() {
  if (hooked) return;
  hooked = true;
  Hooks.on("renderChatMessageHTML", onRenderMessage);
  Hooks.on("renderApplicationV2", onRenderDialog);
}
