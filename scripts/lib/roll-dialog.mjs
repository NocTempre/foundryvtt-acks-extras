// @ts-check
/* global game, foundry, CONFIG */
/**
 * The roll dialog every roll this module makes asks through: a situational
 * modifier and the message's visibility, the one read of the system's
 * skip-dialog key, and the audit of a rolled total back into its natural die.
 *
 * A situational modifier is a table-side adjustment, so it is written into the
 * FORMULA as its own labelled term (`+ 2[Situational]`), never folded into a
 * target: the card and the dice box then agree, and `auditOf` can read the
 * natural die back out. See docs/lib/DECISIONS.md, "One roll dialog, and the
 * natural die on the card".
 */

import { escape as esc, makeLoc } from "./util.mjs";

/**
 * The visibility modes the dialog offers, in display order.
 * `CONFIG.ChatMessage.modes` also carries `ic` (in-character styling, not
 * visibility), which is not one of them.
 */
const VISIBILITY_MODES = ["public", "gm", "blind", "self"];

const ROLL_DIALOG_PREFIX = "ACKS-LIB.rollDialog";
const loc = makeLoc(ROLL_DIALOG_PREFIX);

/** @returns {{get: (scope: string, key: string) => unknown}} the game's settings, whose system keys are not in Foundry's setting types */
function settingStore() {
  return /** @type {{get: (scope: string, key: string) => unknown}} */ (/** @type {unknown} */ (game.settings));
}

/**
 * The event property the system's skip-dialog setting names, or null when the setting is absent.
 * @returns {string | null}
 */
export function skipDialogKey() {
  try {
    const key = settingStore().get("acks", "skip-dialog-key");
    return typeof key === "string" && key ? key : null;
  } catch {
    return null;
  }
}

/**
 * Whether a roll skips its dialog: an explicit `true` from the caller, or the
 * system's skip key held on the triggering event. Anything else shows it, as
 * core's own rolls do.
 * @param {unknown} event
 * @param {unknown} [explicit]
 * @returns {boolean}
 */
export function skipDialogFor(event, explicit) {
  if (explicit === true) return true;
  const key = skipDialogKey();
  return event !== null && typeof event === "object" && key !== null && Boolean(Reflect.get(event, key));
}

/** The label a situational modifier carries as a roll term. */
export const situationalLabel = () => loc("situational");

/**
 * One signed term of a formula, ` + 2[Label]` or ` - 3`, the one spelling of a
 * term the roller (`throws.mjs` `rollThrow`) and `auditOf` share. The figure is
 * written as given; zero and anything that is no number write nothing (""),
 * and the `[label]` only where a label is given, its brackets removed.
 * @param {unknown} value
 * @param {{toString(): string} | null} [label]
 * @returns {string}
 */
export function labelledTerm(value, label) {
  const n = Number(value);
  if (!n || !Number.isFinite(n)) return "";
  const tag = label ? `[${String(label).replaceAll(/[[\]]/gu, "")}]` : "";
  return ` ${n > 0 ? "+" : "-"} ${Math.abs(n)}${tag}`;
}

/**
 * ` + 2[Situational]`, the term a bonus adds to a formula; "" for none.
 * @param {unknown} bonus
 * @returns {string}
 */
export function situationalTerm(bonus) {
  return labelledTerm(Math.trunc(Number(bonus)) || 0, situationalLabel());
}

/**
 * One field a caller adds above the modifier: `kind` is `number`, `text`,
 * `select` (its `options` are `{value, label}`, one may carry `mark: true`) or
 * `checkbox` (ticked when `value` is true, answered `"1"` ticked and `""` not;
 * `locked` draws it disabled, so the roller cannot change it and the caller
 * takes its state from its own source, not from the answer), `hint` is the line
 * under it.
 *
 * @typedef {{name: string, label: string, kind?: "number"|"text"|"select"|"checkbox", value?: string|number|boolean, options?: Array<{value: string, label: string, uuid?: string, mark?: boolean}>, hint?: string, locked?: boolean}} DialogField
 */

/**
 * The control of one caller field.
 * @param {DialogField} field
 * @returns {string}
 */
function controlHtml(field) {
  const name = esc(field.name);
  const value = field.value ?? "";
  if (field.kind === "select") {
    const options = (field.options ?? []).map((o) => `<option value="${esc(o.value)}"${o.uuid ? ` data-uuid="${esc(o.uuid)}"` : ""}${o.value === String(value) ? " selected" : ""}>${esc(o.label)}</option>`);
    return `<select name="${name}">${options.join("")}</select>`;
  }
  if (field.kind === "checkbox") {
    return `<input type="checkbox" name="${name}" value="1"${field.value === true ? " checked" : ""}${field.locked ? " disabled" : ""} />`;
  }
  return `<input type="${field.kind === "text" ? "text" : "number"}" name="${name}"${field.kind === "text" ? "" : " step=\"1\""} value="${esc(value)}" />`;
}

/**
 * One caller field as a form group.
 * @param {DialogField} field
 * @returns {string}
 */
export function fieldHtml(field) {
  return `<div class="form-group"><label>${esc(field.label)}</label><div class="form-fields">${controlHtml(field)}</div>${field.hint ? `<p class="hint">${esc(field.hint)}</p>` : ""}</div>`;
}

/**
 * What a field's form element answers: a checkbox's `"1"` or `""`, any other field's value as typed.
 * @param {DialogField} field
 * @param {Element | RadioNodeList | null | undefined} element
 * @returns {string}
 */
function answerOf(field, element) {
  if (field.kind === "checkbox") return element && "checked" in element && element.checked ? "1" : "";
  return valueText(element);
}

/**
 * The value a form element holds as typed, "" for none.
 * @param {Element | RadioNodeList | null | undefined} element
 * @returns {string}
 */
function valueText(element) {
  return element && "value" in element && typeof element.value === "string" ? element.value : "";
}

/**
 * The value of the control `name` in the form `button` submits.
 * @param {HTMLButtonElement} button
 * @param {string} name
 * @returns {string}
 */
function formValue(button, name) {
  return valueText(button.form?.elements.namedItem(name));
}

/** @returns {Record<string, {label?: string} | undefined>} core's chat modes by key */
function chatModes() {
  return { ...CONFIG.ChatMessage.modes };
}

/**
 * The roll's face for a dialog's button, where its press rolls.
 * @param {boolean} rolls
 * @returns {{class?: string}}
 */
const rollFace = (rolls) => (rolls ? { class: "acks-btn--roll" } : {});

/**
 * Ask for a situational modifier and a visibility mode, and any fields the
 * caller needs answered in the same window.
 *
 * @param {object} [opts]
 * @param {string} [opts.title]      the window title
 * @param {string} [opts.formula]    shown above the fields
 * @param {string} [opts.messageMode] the mode the select opens on; the chat's own when omitted
 * @param {boolean} [opts.lockMode]   the mode is not the roller's to choose: it is stated, not offered
 * @param {string} [opts.visibilityText] with `lockMode`, the line that states it, in place of the mode's name (for a card whose readers are not one of core's modes)
 * @param {number} [opts.bonus]       the modifier the field opens on
 * @param {string} [opts.hint]        replaces the modifier field's hint
 * @param {DialogField[]} [opts.fields] fields shown above the modifier; their answers come back by name, as typed
 * @param {boolean} [opts.bonusField] false leaves the modifier out (nothing is rolled), and `bonus` comes back 0
 * @param {string} [opts.okLabel]    replaces the button's word
 * @returns {Promise<{bonus: number, messageMode: string, fields: Record<string, string>}|null>} null when the dialog is closed
 */
export async function rollDetailsDialog({ title, formula, messageMode, lockMode = false, visibilityText = "", bonus = 0, hint = "", fields = [], bonusField = true, okLabel = "" } = {}) {
  const chatMode = settingStore().get("core", "messageMode");

  const mode = messageMode || (typeof chatMode === "string" ? chatMode : "");
  /**
   * @param {string} k
   * @returns {string}
   */
  const modeLabel = (k) => game.i18n.localize(chatModes()[k]?.label ?? k);
  const start = Math.trunc(bonus) || 0;
  const visibility = lockMode
    ? `<p class="hint">${esc(game.i18n.localize("CHAT.RollVisibility"))}: ${esc(visibilityText || modeLabel(mode))}</p>`
    : `<div class="form-group"><label>${esc(game.i18n.localize("CHAT.RollVisibility"))}</label>
        <div class="form-fields"><select name="messageMode">${VISIBILITY_MODES.map(
          (k) => `<option value="${k}"${k === mode ? " selected" : ""}>${esc(modeLabel(k))}</option>`,
        ).join("")}</select></div></div>`;
  const content = `
    ${formula ? `<p class="hint">${esc(formula)}</p>` : ""}
    ${fields.map(fieldHtml).join("")}
    ${bonusField ? `<div class="form-group"><label>${esc(loc("bonus"))}</label>
      <div class="form-fields"><input type="number" name="bonus" placeholder="0" step="1" value="${start || ""}" ${fields.length ? "" : "autofocus"} /></div>
      <p class="hint">${esc(hint || loc("bonusHint"))}</p></div>` : ""}
    ${visibility}`;
  return foundry.applications.api.DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title, resizable: true },
    content,
    ok: {
      label: okLabel || loc("roll"),
      ...rollFace(bonusField),
      callback: (/** @type {PointerEvent | SubmitEvent} */ _ev, /** @type {HTMLButtonElement} */ button) => ({
        bonus: bonusField ? Math.trunc(Number(formValue(button, "bonus"))) || 0 : 0,
        messageMode: lockMode ? mode : formValue(button, "messageMode") || mode,
        // `namedItem`, never `elements[name]`: a field named like a collection method (`item`) would read the method.
        fields: Object.fromEntries(fields.map((f) => [f.name, answerOf(f, button.form?.elements.namedItem(f.name))])),
      }),
    },
  });
}

/** @typedef {{operator?: unknown, results?: unknown, faces?: unknown, total?: unknown, number?: unknown, flavor?: unknown, options?: {flavor?: unknown}}} AuditTerm One evaluated term of a roll. */

/** @typedef {{terms?: Array<AuditTerm | null | undefined>, total?: unknown}} AuditRoll A roll, or a stand-in holding the same terms. */

/**
 * A rolled total read back into its natural die and what was added to it:
 * `{natural, terms: [{value, label}], total}`, or null when the formula is bare
 * dice, holds more than one dice term, or is anything but a plain sum.
 * Duck-typed over the evaluated terms, so it reads a Roll and a test's
 * stand-in alike.
 * @param {AuditRoll | null | undefined} roll
 * @returns {{natural: number, terms: Array<{value: number, label: string}>, total: number} | null}
 */
export function auditOf(roll) {
  if (!roll) return null;
  const terms = roll.terms ?? [];
  let sign = 1;
  /** @type {number | null} */
  let natural = null;
  /** @type {Array<{value: number, label: string}>} */
  const added = [];
  for (const term of terms) {
    if (typeof term?.operator === "string") {
      if (term.operator === "+") sign = 1;
      else if (term.operator === "-") sign = -1;
      else return null;
      continue;
    }
    if (Array.isArray(term?.results) && Number.isFinite(Number(term.faces))) {
      if (natural != null) return null;
      natural = sign * Number(term.total);
    } else if (typeof term?.number === "number") {
      const flavor = term.flavor ?? term.options?.flavor;
      added.push({ value: sign * term.number, label: typeof flavor === "string" ? flavor : "" });
    } else {
      return null;
    }
    sign = 1;
  }
  if (natural == null || !added.length) return null;
  return { natural, terms: added, total: Number(roll.total) };
}

/**
 * A die and what was added to it as the line a card prints: "Natural 14 + 2
 * (Situational) = 16", a part of zero left out, or "Natural 14" for a bare die;
 * "" where the natural die is not known.
 * @param {{natural: number | null | undefined, parts?: Array<{value: number, label?: string}>, total?: number | null}} thrown
 * @returns {string}
 */
export function traceOf({ natural, parts = [], total = null }) {
  if (typeof natural !== "number") return "";
  const terms = parts
    .filter((part) => part.value !== 0)
    .map((part) => ` ${part.value < 0 ? "−" : "+"} ${Math.abs(part.value)}${part.label ? ` (${part.label})` : ""}`)
    .join("");
  return terms ? loc("audit", { natural, terms, total: total ?? "" }) : loc("bare", { natural });
}

/**
 * `auditOf` as the line a card prints, or "" when there is nothing to audit.
 * @param {AuditRoll | null | undefined} roll
 * @returns {string}
 */
export function auditLine(roll) {
  const audit = auditOf(roll);
  return audit ? traceOf({ natural: audit.natural, parts: audit.terms, total: audit.total }) : "";
}

/**
 * The die behind a card's result, always worded: `auditLine`, or the natural
 * result of a bare die, or the formula where the roll is no plain sum.
 * @param {(AuditRoll & {formula?: string}) | null | undefined} roll
 * @returns {string}
 */
export function traceLine(roll) {
  const line = auditLine(roll);
  if (line || !roll) return line;
  const [only, ...rest] = roll.terms ?? [];
  return rest.length === 0 && Array.isArray(only?.results) ? traceOf({ natural: Number(roll.total) }) : roll.formula ?? "";
}
