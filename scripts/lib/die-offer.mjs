/* global foundry, game, Hooks, ChatMessage */
/**
 * The ask-a-die window and the Judge's offer card, for a roll whose figure
 * nothing in the world states (the unarmed strike's damage, a spell damage
 * row with no die). A feature supplies what differs: its localiser, its lang
 * keys, the check on a typed die, what the card reads from the world and what
 * its one press writes; this file owns the shape.
 *
 * The window is built here and not through `DialogV2.prompt`, which resolves
 * on the first submit: a refusal has to leave the window open with its reason
 * on it, so submit is the dialog's own and closing is this file's. What the
 * seat is offered to keep the die on (`words.keep`, by scope) is the caller's;
 * a scope with no entry shows no keep box.
 *
 * The card holds no state of its own. It is drawn from the world when it
 * renders: the press while the world can still take the die, the line that
 * replaces it otherwise. Card parts are found by `querySelector` on the
 * attributes `offerParts` names, never by `instanceof`, since a window or card
 * may be built by another document's realm. Module-internal.
 */
import { MODULE_ID } from "./constants.mjs";
import { escape as esc } from "./util.mjs";
import { bindCardButton } from "./card-buttons.mjs";

const CLASSES = ["acks-ui", "acks-extras", "acks-extras-scroll"];
const ATTACK = "attack";

/**
 * The lang keys of a prompt, in the feature's own namespace (what its `say` takes).
 * @typedef {object} DieWords
 * @property {string} errorMark  the attribute that marks the refusal's place in the window
 * @property {{label: string, fieldTip: string, hint: string, hintNone: string, invalid: string, attack: string, save: string, attackTip: string, attackTipNone: string}} keys
 *   `hint` and `attackTip` are for a seat with a keep box, `hintNone` and `attackTipNone` for one without
 * @property {Record<string, {label: string, hint: string, tip: string, save: string}>} keep  by scope: the keep box's label, hint and tip, and the Attack button's tip once the box is ticked
 */

/** The window's body: the field, its hint and the refusal's place, then the keep choice where this seat has one. */
function contentFor({ say, words, scope, fill, hintFill }) {
  const { keys } = words;
  const field = `<div class="form-group"><label>${esc(say(keys.label))}<input type="text" name="formula" autofocus data-tooltip-text="${esc(say(keys.fieldTip))}"></label>`
    + `<p class="hint">${esc(say(scope ? keys.hint : keys.hintNone, hintFill))}</p>`
    + `<p class="acks-error" ${words.errorMark} role="alert" hidden></p></div>`;
  const keep = words.keep[scope];
  if (!keep) return field;
  return field
    + `<div class="form-group"><label class="acks-check"><input type="checkbox" name="keep" data-tooltip-text="${esc(say(keep.tip, fill))}"><span>${esc(say(keep.label))}</span></label>`
    + `<p class="hint">${esc(say(keep.hint, fill))}</p></div>`;
}

/** Put the refusal on the open window and leave it open. */
function refuse(dialog, { say, words }, typed) {
  const root = dialog.element;
  const box = root?.querySelector?.(`[${words.errorMark}]`);
  if (box) {
    box.textContent = say(words.keys.invalid, { formula: String(typed ?? "").trim() });
    box.hidden = false;
  }
  const input = root?.querySelector?.('input[name="formula"]');
  input?.setAttribute?.("aria-invalid", "true");
  input?.focus?.();
}

/** Keep the button's face and tooltip true to the keep choice: Attack, or Save and attack once the box is ticked. */
function wire(dialog, { say, words, scope, fill }) {
  const { keys } = words;
  const root = dialog.element;
  const button = root?.querySelector?.(`button[data-action="${ATTACK}"]`);
  const keep = root?.querySelector?.('input[name="keep"]');
  const sync = () => {
    const keeping = !!keep?.checked;
    const face = button?.querySelector?.("span");
    if (face) face.textContent = say(keeping ? keys.save : keys.attack);
    button?.setAttribute?.("data-tooltip-text", keeping ? say(words.keep[scope].save, fill) : say(scope ? keys.attackTip : keys.attackTipNone));
  };
  keep?.addEventListener?.("change", sync);
  sync();
}

/**
 * Ask for a die. Resolves `{die, keep}`, or null when the window is closed. A
 * typed answer `validate` refuses is refused on the window, which stays open.
 * @param {object} options
 * @param {(key: string, data?: object) => string} options.say  the feature's localiser
 * @param {DieWords} options.words
 * @param {string|null} options.scope  what the keep box keeps the die on, null for no box
 * @param {string} options.title  the window's title
 * @param {object} [options.fill]  the strings' names for the keep box's hint and tips
 * @param {object} [options.hintFill]  the names the field's hint is given; none by default
 * @param {(typed: string) => string|null} options.validate  the die the typed text stands for, or null
 * @returns {Promise<{die: string, keep: boolean}|null>}
 */
export function askDie({ say, words, scope, title, fill = {}, hintFill = {}, validate }) {
  return new Promise((resolve) => {
    let settled = false;
    const settle = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const kit = { say, words, scope, fill, hintFill };
    const dialog = new foundry.applications.api.DialogV2({
      classes: CLASSES,
      window: { title },
      content: contentFor(kit),
      buttons: [{
        action: ATTACK,
        label: say(words.keys.attack),
        default: true,
        callback: (_event, button) => ({ formula: button.form.elements.formula.value, keep: !!button.form.elements.keep?.checked }),
      }],
      form: { closeOnSubmit: false },
      submit: async (answer, shown) => {
        const die = validate(answer?.formula);
        if (!die) return refuse(shown, kit, answer?.formula);
        settle({ die, keep: scope !== null && !!answer.keep });
        await shown.close();
      },
    });
    dialog.addEventListener("render", () => wire(dialog, kit));
    dialog.addEventListener("close", () => settle(null), { once: true });
    dialog.render({ force: true });
  });
}

/**
 * The names a card's parts carry, from the card's own name: its class, the mark on
 * its root and the attributes of its press, its result line and its ignore line.
 * @param {string} name  for example `unarmed-offer`
 */
export function offerParts(name) {
  return Object.freeze({
    cls: `acks-extras-${name}`,
    mark: `data-${name}`,
    press: `data-${name}-save`,
    result: `data-${name}-result`,
    ignore: `data-${name}-ignore`,
  });
}

/**
 * The card's markup: the title, the sentence, the one press and what ignoring it does.
 * @param {object} options
 * @param {(key: string, data?: object) => string} options.say  the feature's localiser; the card reads its `offer.title`, `offer.body`, `offer.saveTip`, `offer.save` and `offer.ignore`
 * @param {ReturnType<typeof offerParts>} options.parts
 * @param {object} options.fill  the strings' names
 * @param {string} [options.ignoreMore]  a second sentence on the ignore line
 */
export function offerMarkup({ say, parts, fill, ignoreMore = "" }) {
  return `<div class="acks-ui acks-extras ${parts.cls}" ${parts.mark}>`
    + `<h3>${esc(say("offer.title"))}</h3>`
    + `<p>${esc(say("offer.body", fill))}</p>`
    + `<p class="hint" ${parts.result} hidden></p>`
    + `<button type="button" ${parts.press} data-tooltip-text="${esc(say("offer.saveTip", fill))}">${esc(say("offer.save"))}</button>`
    + `<p class="hint" ${parts.ignore}>${esc(say("offer.ignore", fill))}${ignoreMore ? ` ${esc(ignoreMore)}` : ""}</p>`
    + `</div>`;
}

/** The ids of every other seat that may modify world settings: the seats an offer is whispered to. */
export function judgeSeats() {
  return [...(game.users ?? [])].filter((user) => user.can?.("SETTINGS_MODIFY") && user.id !== game.user.id).map((user) => user.id);
}

/**
 * Whisper an offer card to the seats `judgeSeats` named.
 * @param {{to: string[], content: string, speaker?: object, flags: object, failed: string}} options
 *   `flags` is what the card keeps under the module's scope; `failed` is the line logged after the module id when the post fails
 * @returns {Promise<ChatMessage|null>} null when the card could not be posted
 */
export async function postOffer({ to, content, speaker, flags, failed }) {
  try {
    return await ChatMessage.create({ content, whisper: to, speaker, flags: { [MODULE_ID]: flags } });
  } catch (err) {
    console.warn(`${MODULE_ID} | ${failed}`, err);
    return null;
  }
}

/**
 * Draw the card for the world as it is: the press while `offered`, else the line
 * that replaces it, with the ignore line gone.
 * @param {HTMLElement} root  the card's root
 * @param {ReturnType<typeof offerParts>} parts
 * @param {{offered: boolean, text: string}} state  `text` is the line shown when the press is not
 */
export function drawOffer(root, parts, { offered, text }) {
  const button = root.querySelector(`[${parts.press}]`);
  const result = root.querySelector(`[${parts.result}]`);
  const ignore = root.querySelector(`[${parts.ignore}]`);
  if (offered) {
    if (button) button.hidden = false;
    if (result) result.hidden = true;
    return;
  }
  if (button) button.hidden = true;
  if (ignore) ignore.hidden = true;
  if (result) {
    result.textContent = text;
    result.hidden = false;
  }
}

/**
 * Draw a rendered card and wire its one press, once per button. The press is
 * refused, and the card drawn again, where `may` says the world cannot take the
 * die; otherwise `act` writes it and draws the card.
 * @param {HTMLElement} root  the card's root
 * @param {ReturnType<typeof offerParts>} parts
 * @param {object} options
 * @param {() => void} options.first  the card's first draw, which may wait on what it reads
 * @param {() => void} options.refresh  draws the card again
 * @param {() => boolean} options.may  whether this seat may still write the die
 * @param {() => Promise<void>} options.act  writes the die and draws the card
 * @param {string} options.failed  the line logged when the press throws
 */
export function bindOffer(root, parts, { first, refresh, may, act, failed }) {
  first();
  const button = root.querySelector(`[${parts.press}]`);
  if (!button || button.dataset.bound) return;
  button.dataset.bound = "1";
  bindCardButton(button, async () => {
    if (!may()) return refresh();
    await act();
    return undefined;
  }, { failed });
}

/**
 * Draw every offer card this client renders.
 * @param {ReturnType<typeof offerParts>} parts
 * @param {string} flag  the flag under the module's scope that marks the card and holds what it offered (it carries a `die`)
 * @param {(root: HTMLElement, offer: object) => void} bind  binds one card
 */
export function registerOfferCard(parts, flag, bind) {
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const offer = message?.getFlag?.(MODULE_ID, flag);
    const root = html?.querySelector?.(`[${parts.mark}]`);
    if (offer?.die && root) bind(root, offer);
  });
}
