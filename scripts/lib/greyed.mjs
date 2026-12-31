// @ts-check
/**
 * A control a rule refuses: the same control in its place, greyed, with the reason on it. A press does nothing;
 * the Judge's right click goes past the rule, and what comes of it is marked as done by hand.
 */
import { byHandAt } from "./market-queue.mjs";
import { asksBoard, isJudge, rollAction } from "./throw-dialog.mjs";
import { makeLoc } from "./util.mjs";

const ACTS_PREFIX = "ACKS-LIB.marketActs";
const loc = makeLoc(ACTS_PREFIX);

/** @type {(event: Event) => boolean} whether an event is the Judge's right click */
const passesNow = (event) => asksBoard(event) && isJudge(game.user);

/** Whether a greyed button was pressed in a way that does nothing: only the Judge's right click passes it. */
export const isShut = (/** @type {Event} */ event, /** @type {Element} */ target) => target.getAttribute("aria-disabled") === "true" && !passesNow(event);

/** @type {(event: Event) => {passes?: boolean}} what a press adds to its request: the Judge's right click goes past a rule */
export const passOf = (event) => (passesNow(event) ? { passes: true } : {});

/** @type {(answers: unknown) => {passes?: boolean}} what a form adds to the request it was answered for (`askMarketForm`) */
export const passedBy = (answers) => (/** @type {{passes?: boolean} | null} */ (answers)?.passes === true ? { passes: true } : {});

/** @type {(why: string) => string} a reason as a seat reads it: the Judge's says how to go past the rule */
export const reasonShown = (why) => (why && isJudge(game.user) ? `${why} ${loc("pass")}` : why);

/**
 * Grey a button with the reason on it, or clear it where there is none.
 * @param {HTMLElement} button
 * @param {string} why the reason, "" where the button may be pressed
 * @param {string} [tip] what the button says while it may be
 */
export function grey(button, why, tip = "") {
  if (why) button.setAttribute("aria-disabled", "true");
  else button.removeAttribute("aria-disabled");
  button.dataset["tooltipText"] = why || tip;
}

/**
 * Run a window's action on a click, and on the Judge's right click, which passes what greys the button.
 * @template {object} T
 * @param {(this: T, event: Event, target: HTMLElement) => unknown} handler
 */
export function passAction(handler) {
  /**
   * @this {T}
   * @param {Event} event
   * @param {HTMLElement} target
   */
  function press(event, target) {
    return isShut(event, target) ? undefined : handler.call(this, event, target);
  }
  return rollAction(press, () => isJudge(game.user));
}

/**
 * Wire a button no action reaches: a click, and a right click where the Judge or a board takes one.
 * @param {HTMLElement} button
 * @param {(event: Event) => unknown} run
 * @param {boolean} [board] the right click opens a board for any seat
 */
export function onPress(button, run, board = false) {
  button.addEventListener("click", (event) => {
    event.preventDefault();
    if (!isShut(event, button)) run(event);
  });
  button.addEventListener("contextmenu", (event) => {
    if (!board && !isJudge(game.user)) return;
    event.preventDefault();
    if (!isShut(event, button)) run(event);
  });
}

/**
 * Keep a question's button grey while a rule refuses what its form holds, with the reason beside it, and take the
 * Judge's right click on it, which sends the form past the rule.
 * @param {HTMLElement} root the dialog, wired after whatever changes its fields
 * @param {() => string} reason why the form as it stands is refused, "" where nothing refuses it
 * @returns {() => boolean} whether the form went off on that right click
 */
export function holdForm(root, reason) {
  const form = root.querySelector("form");
  const button = /** @type {HTMLElement | null} */ (root.querySelector('footer button[data-action="ok"]'));
  let passed = false;
  if (!form || !button) return () => passed;
  const line = document.createElement("span");
  line.className = "acks-extras-frame__hint";
  line.setAttribute("role", "status");
  button.before(line);
  const tell = () => {
    const why = reason();
    line.textContent = why;
    line.hidden = !why;
    grey(button, why);
  };
  for (const type of ["input", "change", "click"]) root.addEventListener(type, tell);
  button.addEventListener("click", (event) => {
    if (passed || !isShut(event, button)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  button.addEventListener("contextmenu", (event) => {
    if (!isJudge(game.user)) return;
    event.preventDefault();
    passed = form.checkValidity();
    button.click();
  });
  tell();
  return () => passed;
}

/** @type {() => string} the gold mark of a thing done past a rule, as markup */
export const byHandChip = () => `<span class="acks-extras-frame__chip is-gold"><i class="fa-solid fa-hands-holding" aria-hidden="true"></i> ${foundry.utils.escapeHTML(loc("byHandChip"))}</span>`;

/** @type {(uuid: string) => string} `byHandChip` as a card's own line, where the press whose turn a market is in went past a rule */
export const byHandLine = (uuid) => (byHandAt(uuid) ? `<p>${byHandChip()}</p>` : "");
