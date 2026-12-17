// @ts-check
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

/** @typedef {import("./card-buttons.mjs").CardButton} CardButton */

const CLASSES = ["acks-ui", "acks-extras", "acks-extras-scroll"];
const ATTACK = "attack";

/**
 * An element node, told by `nodeType` since a detached window builds its own.
 * @param {unknown} node
 * @returns {node is HTMLElement}
 */
const isElement = (node) => typeof node === "object" && node !== null && "nodeType" in node && node.nodeType === 1;

/**
 * The first element under `root` that a selector names.
 * @param {Element | null | undefined} root
 * @param {string} selector
 * @returns {HTMLElement | null}
 */
function partOf(root, selector) {
  const found = root?.querySelector(selector);
  return isElement(found) ? found : null;
}

/**
 * The first text or checkbox input under `root` that a selector names.
 * @param {Element | null | undefined} root
 * @param {string} selector
 * @returns {HTMLInputElement | null}
 */
function inputIn(root, selector) {
  const found = partOf(root, selector);
  return found && isInput(found) ? found : null;
}

/**
 * The control a form holds under a name, as `form.elements[name]` answers; the DOM types omit that named lookup.
 * @param {HTMLFormElement | null} form
 * @param {string} name
 * @returns {{value?: string, checked?: boolean} | undefined}
 */
const controlNamed = (form, name) => /** @type {Record<string, {value?: string, checked?: boolean} | undefined> | undefined} */ (form?.elements)?.[name];

/**
 * A text or checkbox input.
 * @param {HTMLElement} el
 * @returns {el is HTMLInputElement}
 */
const isInput = (el) => el.matches("input");

/**
 * A button, or whatever the card lays out as one.
 * @param {HTMLElement} el
 * @returns {el is CardButton}
 */
const isCardButton = (el) => "disabled" in el && typeof el.disabled === "boolean";

/**
 * The first button under `root` that a selector names, as a card button.
 * @param {Element | null | undefined} root
 * @param {string} selector
 * @returns {CardButton | null}
 */
function buttonIn(root, selector) {
  const found = partOf(root, selector);
  return found && isCardButton(found) ? found : null;
}

/**
 * The lang keys of a prompt, in the feature's own namespace (what its `say` takes).
 * @typedef {object} DieWords
 * @property {string} errorMark  the attribute that marks the refusal's place in the window
 * @property {{label: string, fieldTip: string, hint: string, hintNone: string, invalid: string, attack: string, save: string, attackTip: string, attackTipNone: string}} keys
 *   `hint` and `attackTip` are for a seat with a keep box, `hintNone` and `attackTipNone` for one without
 * @property {Record<string, {label: string, hint: string, tip: string, save: string}>} keep  by scope: the keep box's label, hint and tip, and the Attack button's tip once the box is ticked
 */

/**
 * @typedef {object} DieKit  What the window's parts read.
 * @property {(key: string, data?: object) => string} say  the feature's localiser
 * @property {DieWords} words
 * @property {string | null} scope
 * @property {object} fill
 * @property {object} hintFill
 */

/**
 * The keep box's words for a scope, if the caller gave it one.
 * @param {DieWords} words
 * @param {string | null} scope
 * @returns {DieWords["keep"][string] | undefined}
 */
const keepWordsOf = (words, scope) => (scope === null ? undefined : words.keep[scope]);

/**
 * The window's body: the field, its hint and the refusal's place, then the keep choice where this seat has one.
 * @param {DieKit} kit
 * @returns {string}
 */
function contentFor({ say, words, scope, fill, hintFill }) {
  const { keys } = words;
  const field = `<div class="form-group"><label>${esc(say(keys.label))}<input type="text" name="formula" autofocus data-tooltip-text="${esc(say(keys.fieldTip))}"></label>`
    + `<p class="hint">${esc(say(scope ? keys.hint : keys.hintNone, hintFill))}</p>`
    + `<p class="acks-error" ${words.errorMark} role="alert" hidden></p></div>`;
  const keep = keepWordsOf(words, scope);
  if (!keep) return field;
  return `${field}<div class="form-group"><label class="acks-check"><input type="checkbox" name="keep" data-tooltip-text="${esc(say(keep.tip, fill))}"><span>${esc(say(keep.label))}</span></label>`
    + `<p class="hint">${esc(say(keep.hint, fill))}</p></div>`;
}

/**
 * A dialog's root, absent while it is not rendered.
 * @param {{element?: HTMLElement | undefined}} dialog
 * @returns {HTMLElement | undefined}
 */
const rootOf = (dialog) => dialog.element;

/**
 * Put the refusal on the open window and leave it open.
 * @param {{element?: HTMLElement | undefined}} dialog
 * @param {DieKit} kit
 * @param {string | undefined} typed what the seat typed
 */
function refuse(dialog, { say, words }, typed) {
  const root = rootOf(dialog);
  const box = partOf(root, `[${words.errorMark}]`);
  if (box) {
    box.textContent = say(words.keys.invalid, { formula: (typed ?? "").trim() });
    box.hidden = false;
  }
  const input = partOf(root, "input[name=\"formula\"]");
  input?.setAttribute("aria-invalid", "true");
  input?.focus();
}

/**
 * Keep the button's face and tooltip true to the keep choice: Attack, or Save and attack once the box is ticked.
 * @param {{element?: HTMLElement | undefined}} dialog
 * @param {DieKit} kit
 */
function wire(dialog, { say, words, scope, fill }) {
  const { keys } = words;
  const root = rootOf(dialog);
  const button = partOf(root, `button[data-action="${ATTACK}"]`);
  const keep = inputIn(root, "input[name=\"keep\"]");
  const keepWords = keepWordsOf(words, scope);
  const sync = () => {
    const keeping = keep?.checked === true;
    const face = button?.querySelector("span");
    if (face) face.textContent = say(keeping ? keys.save : keys.attack);
    button?.setAttribute("data-tooltip-text", keeping && keepWords ? say(keepWords.save, fill) : say(scope ? keys.attackTip : keys.attackTipNone));
  };
  keep?.addEventListener("change", sync);
  sync();
}

/**
 * Ask for a die. Resolves `{die, keep}`, or null when the window is closed. A
 * typed answer `validate` refuses is refused on the window, which stays open.
 * @param {object} options
 * @param {DieKit["say"]} options.say  the feature's localiser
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
    /** @param {{die: string, keep: boolean} | null} value */
    const settle = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    /** @type {DieKit} */
    const kit = { say, words, scope, fill, hintFill };
    const dialog = new foundry.applications.api.DialogV2({
      classes: CLASSES,
      window: { title },
      content: contentFor(kit),
      buttons: [{
        action: ATTACK,
        label: say(words.keys.attack),
        default: true,
        callback: (_event, button) => ({ formula: controlNamed(button.form, "formula")?.value ?? "", keep: controlNamed(button.form, "keep")?.checked === true }),
      }],
      form: { closeOnSubmit: false },
      submit: async (answer) => {
        const given = answerOf(answer);
        const die = validate(given.formula ?? "");
        if (!die) {
          refuse(dialog, kit, given.formula);
          return;
        }
        settle({ die, keep: scope !== null && given.keep === true });
        await dialog.close();
      },
    });
    dialog.addEventListener("render", () => {
      wire(dialog, kit);
    });
    dialog.addEventListener("close", () => {
      settle(null);
    }, { once: true });
    void dialog.render({ force: true });
  });
}

/**
 * What the ask-a-die button's callback answered.
 * @param {unknown} answer
 * @returns {{formula?: string, keep?: boolean}}
 */
function answerOf(answer) {
  if (typeof answer !== "object" || answer === null) return {};
  const formula = "formula" in answer && typeof answer.formula === "string" ? answer.formula : undefined;
  return { ...(formula === undefined ? {} : { formula }), keep: "keep" in answer && answer.keep === true };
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

/**
 * The world's users, null before the game has loaded them.
 * @returns {typeof game.users | null}
 */
function worldUsers() {
  return typeof game === "undefined" ? null : game.users;
}

/**
 * This seat's user, null before the game has loaded it.
 * @returns {typeof game.user | null}
 */
function seatUser() {
  return typeof game === "undefined" ? null : game.user;
}

/**
 * The ids of every other seat that may modify world settings: the seats an offer is whispered to.
 * @returns {string[]}
 */
export function judgeSeats() {
  const me = seatUser()?.id;
  return [...(worldUsers() ?? [])].filter((user) => user.can("SETTINGS_MODIFY") && user.id !== me).map((user) => user.id);
}

/**
 * Whisper an offer card to the seats `judgeSeats` named.
 * @param {{to: string[], content: string, speaker?: object, flags: object, failed: string}} options
 *   `flags` is what the card keeps under the module's scope; `failed` is the line logged after the module id when the post fails
 * @returns {Promise<ChatMessage.Stored|null>} null when the card could not be posted
 */
export async function postOffer({ to, content, speaker, flags, failed }) {
  try {
    return (await ChatMessage.create({ content, whisper: to, speaker, flags: { [MODULE_ID]: flags } })) ?? null;
  } catch (error) {
    console.warn(`${MODULE_ID} | ${failed}`, error);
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
  const button = partOf(root, `[${parts.press}]`);
  const result = partOf(root, `[${parts.result}]`);
  const ignore = partOf(root, `[${parts.ignore}]`);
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
  const button = buttonIn(root, `[${parts.press}]`);
  if (!button || button.dataset["bound"]) return;
  button.dataset["bound"] = "1";
  bindCardButton(button, async () => {
    if (!may()) {
      refresh();
      return undefined;
    }
    await act();
    return undefined;
  }, { failed });
}

/**
 * Draw every offer card this client renders.
 * @param {ReturnType<typeof offerParts>} parts
 * @param {string} flag  the flag under the module's scope that marks the card and holds what it offered (it carries a `die`)
 * @param {(root: HTMLElement, offer: object, message: ChatMessage) => void} bind  binds one card; `message` is the card's own message
 */
export function registerOfferCard(parts, flag, bind) {
  Hooks.on("renderChatMessageHTML", (message, html) => {
    /** @type {unknown} */
    const offer = message.getFlag(MODULE_ID, flag);
    const root = partOf(html, `[${parts.mark}]`);
    if (typeof offer === "object" && offer !== null && "die" in offer && offer.die && root) bind(root, offer, message);
  });
}
