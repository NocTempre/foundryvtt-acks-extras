/* global foundry */
/**
 * The ONE-FIELD questions of the module's dialogs: `askOne` for a text or
 * number field and `pickOne` for a select, both in the module's dialog frame
 * (`DIALOG_CLASSES`, which the layout contract holds every dialog to naming).
 * Each resolves the field's value as the string the control holds, or null when
 * the dialog is dismissed, so a caller converts (`Number(raw)`) after its own
 * null test. An empty field is "", never null; core resolves a nullish
 * callback result to the button's action string, and a control's value is
 * never nullish.
 *
 * A dialog that asks for more than one field, or has more than one button,
 * keeps its own `DialogV2` call.
 */

/** The classes every dialog of the module names, so its window gets the shared frame and scroll contract. */
export const DIALOG_CLASSES = Object.freeze(["acks-ui", "acks-extras", "acks-extras-scroll"]);

const esc = (text) => foundry.utils.escapeHTML(String(text ?? ""));

/** Attributes as markup: `true` is a bare attribute, `null`, `undefined` and `false` are left out. */
function attrsOf(attrs) {
  return Object.entries(attrs ?? {})
    .filter(([, value]) => value !== null && value !== undefined && value !== false)
    .map(([key, value]) => (value === true ? ` ${key}` : ` ${key}="${esc(value)}"`))
    .join("");
}

/** A control wrapped by its caption (named without an id), then the optional hint line. */
function fieldMarkup({ label, labelClass, control, hint }) {
  const caption = label ? `${esc(label)} ` : "";
  const wrapped = label || labelClass
    ? `<label${labelClass ? ` class="${esc(labelClass)}"` : ""}>${caption}${control}</label>`
    : control;
  return `${wrapped}${hint ? `<p class="hint">${esc(hint)}</p>` : ""}`;
}

/** The shared shape of both questions: one `prompt` that answers the named control's value. */
function ask({ title, icon, content, name, okLabel, classes, modal }) {
  return foundry.applications.api.DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", ...(classes ?? [])],
    window: { title, ...(icon ? { icon } : {}) },
    content,
    modal: Boolean(modal),
    ok: {
      ...(okLabel ? { label: okLabel } : {}),
      callback: (_event, button) => button.form.elements.namedItem(name).value,
    },
  });
}

/**
 * Ask for one text or number value.
 * @param {object} opts
 * @param {string} opts.title        the window title
 * @param {string} [opts.label]      the field's caption; the bare control when omitted
 * @param {string} [opts.labelClass] a class on the wrapping label
 * @param {string} [opts.name]       the control's name
 * @param {string|number} [opts.value] what the field opens on
 * @param {string} [opts.type]       the input type
 * @param {object} [opts.attrs]      further attributes of the input (`min`, `max`, `step`, `placeholder`)
 * @param {string} [opts.hint]       a line under the field
 * @param {string} [opts.okLabel]    the confirm button's words; core's own when omitted
 * @param {string} [opts.icon]       the window's icon class
 * @param {string[]} [opts.classes]  classes added to the frame's
 * @param {boolean} [opts.trim]      trim the answer's white space
 * @param {boolean} [opts.modal]     block the windows behind the dialog
 * @returns {Promise<string|null>} the field's value, or null when dismissed
 */
export async function askOne({ title, label = "", labelClass = "", name = "value", value = "", type = "text", attrs = {}, hint = "", okLabel, icon, classes, trim = false, modal = false } = {}) {
  const control = `<input type="${esc(type)}" name="${esc(name)}" value="${esc(value)}"${attrsOf({ autofocus: true, ...attrs })}>`;
  const answer = await ask({ title, icon, name, okLabel, classes, modal, content: fieldMarkup({ label, labelClass, control, hint }) });
  return trim && typeof answer === "string" ? answer.trim() : answer;
}

/**
 * Ask for one of `options`.
 * @param {object} opts
 * @param {string} opts.title        the window title
 * @param {{value: string, label: string, disabled?: boolean}[]} opts.options  the choices, in order
 * @param {string} [opts.lead]       a paragraph above the field
 * @param {string} [opts.label]      the select's caption; the bare control when omitted
 * @param {string} [opts.name]       the control's name
 * @param {string} [opts.selected]   the value the select opens on
 * @param {object} [opts.selectAttrs] attributes of the select (`data-tooltip-text`)
 * @param {string} [opts.labelClass] a class on the wrapping label
 * @param {string} [opts.hint]       a line under the field
 * @param {string} [opts.okLabel]    the confirm button's words; core's own when omitted
 * @param {string} [opts.icon]       the window's icon class
 * @param {string[]} [opts.classes]  classes added to the frame's
 * @param {boolean} [opts.modal]     block the windows behind the dialog
 * @returns {Promise<string|null>} the chosen value, or null when dismissed
 */
export async function pickOne({ title, options, lead = "", label = "", name = "choice", selected, selectAttrs = {}, labelClass = "", hint = "", okLabel, icon, classes, modal = false } = {}) {
  const choices = (options ?? []).map((o) => `<option value="${esc(o.value)}"${o.disabled ? " disabled" : ""}${selected !== undefined && o.value === selected ? " selected" : ""}>${esc(o.label)}</option>`).join("");
  const control = `<select name="${esc(name)}"${attrsOf(selectAttrs)}>${choices}</select>`;
  const intro = lead ? `<p>${esc(lead)}</p>` : "";
  return ask({ title, icon, name, okLabel, classes, modal, content: `${intro}${fieldMarkup({ label, labelClass, control, hint })}` });
}
