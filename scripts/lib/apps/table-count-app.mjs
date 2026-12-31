// @ts-check
/* global foundry, game, document, ui */
/**
 * The window of the table's question and of the hours that run (`lib/table-count.mjs`): every seat that was asked has
 * the same one, drawn from the record. Closing it puts it away on this client; a Judge's or the asker's closing takes an
 * open question back.
 */
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { clockText, clockReadingAt } from "../world-time.mjs";
import { boardView } from "../portrait-board.mjs";
import { countKey, makeLoc } from "../util.mjs";
import { SECONDS_PER_HOUR } from "../time-unit.mjs";
import { countNow, keyOf, kindOf, pressCount, runSeconds } from "../table-count.mjs";
import { JUDGE, askedKeys, hoursLeft, hoursOf, inHours, left, passed as passedOf } from "../table-count-logic.mjs";

/** @typedef {import("../table-count-logic.mjs").Count} Count */

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const WORDS_PREFIX = `${LANG_PREFIX}.tableCount`;
const loc = makeLoc(WORDS_PREFIX);
const WINDOW_ID = `${MODULE_ID}-table-count`;
/** How often a running count looks whether another hour has passed, in milliseconds. */
const LOOK = 250;

/** The states a count was put away at on this client. */
let away = "";
const stateOf = (/** @type {Count} */ { id, phase, legs }) => `${id}.${phase === "ending" ? "running" : phase}.${legs.length}`;

/** The hour a moment of the world stands at. */
const hourAt = (/** @type {number} */ at) => clockText(clockReadingAt(at));

/** The key this seat answers under. */
const ownKey = () => keyOf(/** @type {import("../table-count-logic.mjs").Person} */ (/** @type {unknown} */ (game.user)));

/** Whether this seat was asked. */
const wasAsked = (/** @type {Count} */ count) => game.user.isGM || askedKeys(kindOf(count).seats(count), count.by).includes(ownKey());

/**
 * The three zones and who stands in each.
 * @param {Count} count
 */
function boardOf(count) {
  const seats = kindOf(count).seats(count);
  const own = ownKey();
  const tiles = askedKeys(seats, count.by).map((key) => {
    const user = key === JUDGE ? game.users.activeGM : game.users.get(key);
    const names = key === JUDGE ? seats.judge : seats.players.find(({ id }) => id === key)?.names ?? [];
    return { key, zone: count.answers[key] ?? "open", name: key === own ? loc("you") : (key === JUDGE ? null : user?.name) ?? loc("judge"), img: user?.avatar ?? "", what: names.join(", ") };
  });
  const zone = (/** @type {string} */ id, /** @type {string} */ icon) => ({ id, icon, title: loc(`zone.${id}`), empty: loc("nobody") });
  return { board: boardView({ zones: [zone("yes", "fa-solid fa-check"), zone("open", "fa-solid fa-hourglass-half"), zone("no", "fa-solid fa-hand")], tiles, picked: "" }), away: seats.away.map((party) => loc("away", { party })) };
}

/** The window. One a client. */
export class TableCountApp extends HandlebarsApplicationMixin(ApplicationV2) {
  /** @override */
  static DEFAULT_OPTIONS = {
    id: WINDOW_ID,
    classes: ["acks-ui", "acks", "acks2", "acks-extras", "acks-extras-win--prompt", "acks-extras-table-count"],
    window: { title: `${WORDS_PREFIX}.title`, icon: "fa-solid fa-hourglass-half" },
    actions: { yes: TableCountApp.#send, no: TableCountApp.#send, start: TableCountApp.#send, stop: TableCountApp.#send, more: TableCountApp.#send, end: TableCountApp.#send, card: TableCountApp.#onCard },
  };

  /** @override */
  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/lib/table-count.hbs`, templates: ["window-head", "portrait-board"].map((name) => `modules/${MODULE_ID}/templates/lib/${name}.hbs`) },
    footer: { template: `modules/${MODULE_ID}/templates/lib/table-count-footer.hbs` },
  };

  /** Whether code is closing the window, so nothing is put away or taken back. */
  #auto = false;
  /** @type {ReturnType<typeof setInterval> | undefined} */
  #clock;
  /** The hours last drawn as passed. */
  #drawn = -1;

  /**
   * @override
   * @returns {Promise<Record<string, unknown> & foundry.applications.api.ApplicationV2.RenderContext>}
   */
  _prepareContext() {
    const count = countNow();
    if (!count) return Promise.resolve({});
    const kind = kindOf(count);
    const words = kind.words(count);
    const ending = count.phase === "ending";
    const shown = ending ? left(count) : runSeconds(count);
    const asking = count.phase === "asking";
    const running = ending || count.phase === "running";
    const hours = hoursOf(count, shown);
    this.#drawn = hours.filter((hour) => hour.passed).length;
    const isJudge = game.user.isGM;
    const toGo = Math.ceil(inHours(left(count) - shown));
    const stop = isJudge && running && !ending ? kind.stopsAt(count) : null;
    const gone = this.#gone(count);
    return Promise.resolve({
      asking, running, ending, isJudge, words,
      stopped: count.phase === "stopped",
      headed: { name: { asking: words.ask, running: words.running, ending: words.running, stopped: words.stopped }[count.phase] },
      hours: asking ? [] : hours.map(({ at, passed }) => ({ label: hourAt(at), passed })),
      left: loc(countKey("left", toGo), { hours: toGo }),
      length: hoursLeft(count) || "",
      hasLength: left(count) > 0,
      endLocked: words.locked ?? loc("endLocked"),
      answer: count.answers[ownKey()] ?? "",
      answers: isJudge ? askedKeys(kind.seats(count), count.by).includes(JUDGE) : true,
      meets: isJudge && count.phase === "stopped" ? kind.card(count) !== null : false,
      stop: stop === null ? null : inHours(stop - count.from - gone),
      stopTop: inHours(left(count) - gone),
      halted: count.phase === "stopped" && count.halted ? loc("halted", { name: count.halted }) : "",
      ...(asking ? boardOf(count) : {}),
    });
  }

  /**
   * @override
   * @param {object} context
   * @param {object} options
   */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this.element.addEventListener("change", (event) => {
      const field = /** @type {HTMLInputElement} */ (event.target);
      const count = countNow();
      if (!count || !field.value) return;
      if (field.name === "hours") void pressCount({ op: "hours", id: count.id, hours: field.value });
      if (field.name === "stop") void pressCount({ op: "moveStop", id: count.id, at: count.from + this.#gone(count) + Number(field.value) * SECONDS_PER_HOUR });
    });
    this.#clock = setInterval(() => {
      const count = countNow();
      // A field a Judge is typing in is not drawn over; the hours go on once it is left.
      if (count?.phase !== "running" || document.activeElement?.closest(`#${WINDOW_ID} input`)) return;
      if (hoursOf(count, runSeconds(count)).filter((hour) => hour.passed).length !== this.#drawn) void this.render();
    }, LOOK);
  }

  /**
   * @override
   * @param {object} options
   */
  async _onClose(options) {
    clearInterval(this.#clock);
    await super._onClose(options);
    const count = countNow();
    if (this.#auto || !count) return;
    away = stateOf(count);
    if (count.phase === "asking" && (game.user.isGM || count.by === game.user.id)) await pressCount({ op: "withdraw", id: count.id });
  }

  /**
   * The whole hours this window shows as passed since the count began to run, in seconds.
   * @param {Count} count
   */
  #gone(count) {
    return Math.max(0, this.#drawn * SECONDS_PER_HOUR - passedOf(count));
  }

  /** Close because the count is over. */
  async closeAuto() {
    this.#auto = true;
    await this.close();
  }

  /**
   * @this {TableCountApp}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #send(_event, target) {
    const count = countNow();
    if (count) await pressCount({ op: target.dataset["action"] ?? "", id: count.id });
  }

  /** Show the Judge's card of what is met. */
  static #onCard() {
    const count = countNow();
    const card = count && kindOf(count).card(count);
    if (!card) return;
    ui.sidebar.changeTab("chat", "primary");
    /** @type {{scrollToMessage?: (id: string) => unknown}} */ (/** @type {unknown} */ (ui.chat)).scrollToMessage?.(card.id ?? "");
    document.querySelector(`[data-message-id="${card.id}"]`)?.scrollIntoView({ block: "center" });
  }
}

/** The window on this client, if it is open. */
const openNow = () => /** @type {TableCountApp | undefined} */ (foundry.applications.instances.get(WINDOW_ID));

/**
 * Open, draw again or close this client's window, as the record says.
 * @param {Count | null} count
 */
export function drawTableCount(count) {
  const app = openNow();
  if (!count || !wasAsked(count)) void app?.closeAuto();
  else if (app) void app.render();
  else if (away !== stateOf(count)) void new TableCountApp().render({ force: true });
}

/** Show the window again on a client that put it away. */
export function showTableCount() {
  const app = openNow();
  away = "";
  if (app) app.bringToFront();
  else drawTableCount(countNow());
}
