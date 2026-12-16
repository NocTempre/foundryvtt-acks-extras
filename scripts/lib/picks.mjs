// @ts-check
/**
 * A staging pick is a control whose value an action reads when its button is
 * pressed — the member a light goes to, the spell a tracker starts — and that
 * nothing stores. It carries `data-pick="<key>"` and no `name`, so it never
 * rides a form's submit data.
 *
 * A re-render between the pick and the press would reset a pick to its first
 * option. `readPicks` takes the values out of the element being replaced and
 * `restorePicks` writes them into its replacement, from a sheet's
 * `_preSyncPartState` / `_syncPartState`; `isPick` is the test its change
 * handler returns on, so a pick alone is never a submit. `PicksMixin` is all
 * three on one window.
 *
 * Only a pick the user changed is carried: one still holding what its template
 * rendered takes whatever the next render gives it. An action that writes a
 * pick into the document calls `spendPicks` before the write, so the redraw
 * shows what was stored rather than what was typed.
 *
 * A restore writes `value` and fires no change event, so a window that shows
 * or hides something by a pick's value sets that from the restored value in
 * `_onRender`, which runs after the parts are synced.
 *
 * Foundry-free: the controls are read through `querySelectorAll`, `dataset`,
 * `value`, `defaultValue` and, on a select, `options`; the mixin only calls
 * up its base.
 */

/** Every staging pick inside a part. */
export const PICK_SELECTOR = "[data-pick]";

/** @typedef {HTMLElement & {value: string, defaultValue?: string, options?: HTMLOptionsCollection, dataset: {pick: string}}} PickControl  An input, a select or a button carrying `data-pick`; a button has no `defaultValue`. */

/** @typedef {{querySelectorAll?: ParentNode["querySelectorAll"]}} PickRoot  What the picks are read under; an element, or whatever a window holds before it renders. */

/**
 * The staging picks under a root, in document order.
 * @param {PickRoot | null | undefined} root
 * @returns {PickControl[]}
 */
function picksUnder(root) {
  return /** @type {PickControl[]} */ ([...(root?.querySelectorAll?.(PICK_SELECTOR) ?? [])]);
}

/**
 * Whether a pick holds something other than what its template rendered: an
 * input against its `value` attribute, a select against the option it opened
 * on (the one marked `selected`, else its first).
 * @param {PickControl} control
 * @returns {boolean}
 */
export function pickChanged(control) {
  if (control.options) {
    const options = [...control.options];
    const opened = options.find((option) => option.defaultSelected) ?? options[0];
    return control.value !== (opened?.value ?? "");
  }
  return control.value !== (control.defaultValue ?? "");
}

/**
 * The value of every changed staging pick under `root`, by its `data-pick`
 * key. A key names one control: where a template repeats a pick per row, the
 * row's key goes into it, or every row is restored to the last row's value.
 * @param {PickRoot | null | undefined} root
 * @returns {Map<string, string>}
 */
export function readPicks(root) {
  /** @type {Map<string, string>} */
  const picks = new Map();
  for (const control of picksUnder(root)) {
    if (pickChanged(control)) picks.set(control.dataset.pick, control.value);
  }
  return picks;
}

/**
 * Mark the named picks under `root` as read: each takes its current value as
 * the one it was rendered with, so `readPicks` no longer carries it.
 * @param {PickRoot | null | undefined} root
 * @param {Iterable<string | undefined>} keys  `data-pick` keys
 */
export function spendPicks(root, keys) {
  const spent = new Set(keys);
  for (const control of picksUnder(root)) {
    if (!spent.has(control.dataset.pick)) continue;
    if (control.options) for (const option of control.options) option.defaultSelected = option.selected;
    else control.defaultValue = control.value;
  }
}

/**
 * Write the picks read off the replaced element into the new one. A select
 * whose options no longer hold the value keeps the template's own default,
 * since setting a select to a value it does not offer leaves it with no
 * option chosen at all.
 * @param {PickRoot | null | undefined} root
 * @param {Map<string, string> | null | undefined} picks
 */
export function restorePicks(root, picks) {
  if (!picks?.size) return;
  for (const control of picksUnder(root)) {
    const value = picks.get(control.dataset.pick);
    if (value === undefined) continue;
    if (control.options && ![...control.options].some((option) => option.value === value)) continue;
    control.value = value;
  }
}

/**
 * Whether an event's target is a staging pick or sits inside one.
 * @param {EventTarget | null | undefined} target
 * @returns {boolean}
 */
export function isPick(target) {
  // An element is told by its nodeType, never `instanceof`: a detached window's nodes come from another realm.
  const node = /** @type {Node | null | undefined} */ (target);
  return node?.nodeType === 1 && /** @type {Element} */ (node).closest(PICK_SELECTOR) !== null;
}

/** @typedef {foundry.applications.api.HandlebarsApplicationMixin.PartState & {picks?: Map<string, string>}} PicksPartState */

// eslint-disable-next-line jsdoc/reject-any-type -- TypeScript requires a mixin's base constructor to take `any[]` (TS2545)
/** @typedef {new (...args: any[]) => InstanceType<foundry.applications.api.HandlebarsApplicationMixin.Mix<typeof foundry.applications.api.ApplicationV2>>} HandlebarsBase  A class a HandlebarsApplicationMixin returns. */

/**
 * Staging picks on a window. `Base` is a HandlebarsApplicationMixin over an
 * ApplicationV2, which owns the two part-sync hooks. Every part keeps its
 * picks across a re-render, and a pick's change never reaches the form's
 * submit, which on a submit-on-change form would write and redraw.
 * @template {HandlebarsBase} TBase
 * @param {TBase} Base
 */
export function PicksMixin(Base) {
  return class PicksApplication extends Base {
    /**
     * A staging pick's value is read off the part being replaced.
     * @override
     * @param {string} partId
     * @param {HTMLElement} newElement
     * @param {HTMLElement} priorElement
     * @param {PicksPartState} state
     */
    _preSyncPartState(partId, newElement, priorElement, state) {
      super._preSyncPartState(partId, newElement, priorElement, state);
      state.picks = readPicks(priorElement);
    }

    /**
     * A staging pick's value is written into the part's replacement.
     * @override
     * @param {string} partId
     * @param {HTMLElement} newElement
     * @param {HTMLElement} priorElement
     * @param {PicksPartState} state
     */
    _syncPartState(partId, newElement, priorElement, state) {
      super._syncPartState(partId, newElement, priorElement, state);
      restorePicks(newElement, state.picks);
    }

    /**
     * A pick's change is not the form's.
     * @override
     * @param {foundry.applications.api.ApplicationV2.FormConfiguration} formConfig
     * @param {Event} event
     */
    _onChangeForm(formConfig, event) {
      if (isPick(event.target)) return undefined;
      return super._onChangeForm(formConfig, event);
    }
  };
}
