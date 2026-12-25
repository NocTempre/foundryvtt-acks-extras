// @ts-check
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
import { escape as esc } from "./util.mjs";

/** The classes every dialog of the module names, so its window gets the shared frame and scroll contract. */
export const DIALOG_CLASSES = Object.freeze(["acks-ui", "acks-extras", "acks-extras-scroll"]);

/**
 * The attributes of a control, by name: `true` is a bare attribute, and a `null`, `undefined` or `false` value leaves it out.
 *
 * @typedef {Record<string, string | number | boolean | null | undefined>} Attrs
 */

/**
 * Attributes as markup: `true` is a bare attribute, `null`, `undefined` and `false` are left out.
 *
 * @param {Attrs} [attrs]
 * @returns {string}
 */
function attrsOf(attrs) {
  return Object.entries(attrs ?? {})
    .flatMap(([key, value]) => {
      if (value === null || value === undefined || value === false) return [];
      return [value === true ? ` ${key}` : ` ${key}="${esc(value)}"`];
    })
    .join("");
}

/**
 * A control wrapped by its caption (named without an id), then the optional hint line.
 *
 * @param {{ label: string, labelClass: string, control: string, hint: string }} parts
 * @returns {string}
 */
function fieldMarkup({ label, labelClass, control, hint }) {
  const caption = label ? `${esc(label)} ` : "";
  const wrapped = label || labelClass
    ? `<label${labelClass ? ` class="${esc(labelClass)}"` : ""}>${caption}${control}</label>`
    : control;
  return `${wrapped}${hint ? `<p class="hint">${esc(hint)}</p>` : ""}`;
}

/**
 * The shared shape of both questions: one `prompt` that answers the named control's value.
 *
 * @param {{ title: string, icon?: string | undefined, content: string, name: string, okLabel?: string | undefined, classes?: string[] | undefined, modal: boolean }} frame
 * @returns {Promise<string | null>}
 */
function ask({ title, icon, content, name, okLabel, classes, modal }) {
  return foundry.applications.api.DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", ...(classes ?? [])],
    window: { title, ...(icon ? { icon } : {}) },
    content,
    modal,
    ok: {
      ...(okLabel ? { label: okLabel } : {}),
      callback: (/** @type {PointerEvent | SubmitEvent} */ _event, /** @type {HTMLButtonElement} */ button) => {
        const field = button.form?.elements.namedItem(name);
        if (!field || !("value" in field)) throw new TypeError(`ask: the dialog has no control named ${name}`);
        return field.value;
      },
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
 * @param {Attrs} [opts.attrs]       further attributes of the input (`min`, `max`, `step`, `placeholder`)
 * @param {string} [opts.hint]       a line under the field
 * @param {string} [opts.okLabel]    the confirm button's words; core's own when omitted
 * @param {string} [opts.icon]       the window's icon class
 * @param {string[]} [opts.classes]  classes added to the frame's
 * @param {boolean} [opts.trim]      trim the answer's white space
 * @param {boolean} [opts.modal]     block the windows behind the dialog
 * @returns {Promise<string|null>} the field's value, or null when dismissed
 */
export async function askOne({ title, label = "", labelClass = "", name = "value", value = "", type = "text", attrs = {}, hint = "", okLabel, icon, classes, trim = false, modal = false }) {
  const control = `<input type="${esc(type)}" name="${esc(name)}" value="${esc(value)}"${attrsOf({ autofocus: true, ...attrs })}>`;
  const answer = await ask({ title, icon, name, okLabel, classes, modal, content: fieldMarkup({ label, labelClass, control, hint }) });
  return trim && typeof answer === "string" ? answer.trim() : answer;
}

/**
 * Ask for a picture's path, through Foundry's file picker.
 * @param {{title: string, label: string, value: string, hint?: string}} opts
 * @returns {Promise<string|null>} the path, "" where it was cleared, or null when dismissed
 */
export function askPicture({ title, label, value, hint = "" }) {
  const control = `<file-picker name="value" type="image" value="${esc(value)}"></file-picker>`;
  return ask({ title, name: "value", modal: false, content: fieldMarkup({ label, labelClass: "", control, hint }) });
}

/**
 * Ask for one of `options`.
 * @param {object} opts
 * @param {string} opts.title        the window title
 * @param {{value: string, label: string, uuid?: string, disabled?: boolean}[]} opts.options  the choices, in order; one with a `uuid` is a document, offered in a socket
 * @param {string} [opts.lead]       a paragraph above the field
 * @param {string} [opts.label]      the select's caption; the bare control when omitted
 * @param {string} [opts.name]       the control's name
 * @param {string} [opts.selected]   the value the select opens on
 * @param {Attrs} [opts.selectAttrs] attributes of the select (`data-tooltip-text`)
 * @param {string} [opts.labelClass] a class on the wrapping label
 * @param {string} [opts.hint]       a line under the field
 * @param {string} [opts.okLabel]    the confirm button's words; core's own when omitted
 * @param {string} [opts.icon]       the window's icon class
 * @param {string[]} [opts.classes]  classes added to the frame's
 * @param {boolean} [opts.modal]     block the windows behind the dialog
 * @returns {Promise<string|null>} the chosen value, or null when dismissed
 */
export async function pickOne({ title, options, lead = "", label = "", name = "choice", selected, selectAttrs = {}, labelClass = "", hint = "", okLabel, icon, classes, modal = false }) {
  const choices = options.map((o) => `<option value="${esc(o.value)}"${o.uuid ? ` data-uuid="${esc(o.uuid)}"` : ""}${o.disabled ? " disabled" : ""}${selected !== undefined && o.value === selected ? " selected" : ""}>${esc(o.label)}</option>`).join("");
  const control = `<select name="${esc(name)}"${attrsOf(selectAttrs)}>${choices}</select>`;
  const intro = lead ? `<p>${esc(lead)}</p>` : "";
  return ask({ title, icon, name, okLabel, classes, modal, content: `${intro}${fieldMarkup({ label, labelClass, control, hint })}` });
}
