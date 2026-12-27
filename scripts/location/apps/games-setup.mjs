// @ts-check
/* global game, foundry */
/**
 * The plain form a Judge sets a place's games up on: the bill and its
 * pictures, how a contest ends and the table each way is rolled on, what every
 * result of those tables stands for, how many contests a day holds, and what
 * the house does about its bets, how the crowd judges the beaten, and what
 * putting games on costs. A tab holds each. It saves as it is typed in, and an import
 * fills the same fields.
 */
import { LANG_PREFIX, MODULE_ID } from "../constants.mjs";
import { storedGames, writeGames } from "../games/acts.mjs";
import { tableOf } from "../games/draw.mjs";
import { VERDICTS } from "../games/crowd-logic.mjs";
import { CROWD_FIGURES, ENDS, SIDES, SPONSOR_FIGURES } from "../games/logic.mjs";
import { BY_WORTH } from "../games/ring-xp.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { bindSockets, drawSocket, isRollTable, socketView } from "../../lib/document-socket.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { fieldHtml } from "../../lib/roll-dialog.mjs";
import { htmlText } from "../../lib/secrets.mjs";
import { askBoard } from "../../lib/throw-dialog.mjs";
import { escape as esc, makeLoc, numOrNull } from "../../lib/util.mjs";

/** @typedef {import("../games/fields.mjs").Games} Games */
/** @typedef {import("../games/fields.mjs").GamesPlace} GamesPlace */
/** @typedef {import("../games/fields.mjs").GameList} GameList */
/** @typedef {import("../games/fields.mjs").GameRow} GameRow */
/** @typedef {import("../games/fields.mjs").Member} Member */
/** @typedef {import("../games/fields.mjs").Pair} Pair */
/** @typedef {foundry.applications.api.ApplicationV2.RenderContext} RenderContext */
/** @typedef {foundry.applications.api.ApplicationV2.RenderOptions} RenderOptions */

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const GAMES_PREFIX = `${LANG_PREFIX}.games`;
const loc = makeLoc(GAMES_PREFIX);
/** How many of its people a side's row has room for beyond those it holds. */
const SPARE = 1;
/** Which part of a new picture shows, in percent from its left edge. */
const MIDDLE = 50;

/** @param {Member[]} members */
const namesOf = async (members) => {
  const names = [];
  for (const { count, name, tableUuid } of members) {
    const said = tableUuid ? loc("drawnFrom", { name: (await tableOf(tableUuid))?.name ?? loc("goneTable") }) : name;
    names.push(count > 1 ? `${count} ${said}` : said);
  }
  return names.join(", ");
};

/**
 * What stands for a result nobody has written up.
 * @param {string} list
 * @param {number} at
 * @returns {GameRow}
 */
const blankRow = (list, at) => ({ id: foundry.utils.randomID(), list, at, a: [], b: [], oddsA: null, oddsB: null, value: null, house: false, once: false, again: 0, on: "", times: 1 });

/**
 * What a result stands for, as the form's columns say it.
 * @param {Games} games
 * @param {GameList} list
 * @param {GameRow | undefined} row
 */
async function meaning(games, list, row) {
  if (!row) return { who: "", odds: "", value: "" };
  return {
    who: row.again ? loc("againOn", { n: row.again, list: games.lists.find((one) => one.id === (row.on || list.id))?.name ?? "" }) : [await namesOf(row.a), await namesOf(row.b)].filter(Boolean).join(` ${loc("against")} `),
    odds: row.oddsA !== null && row.oddsB !== null ? `${row.oddsA} : ${row.oddsB}` : "",
    value: row.value === null ? "" : gpText(row.value),
  };
}

/**
 * One list as the form draws it, with its table's results.
 * @param {Games} games
 * @param {GameList} list
 * @param {number} index
 */
async function listView(games, list, index) {
  const table = list.fighters ? null : await tableOf(list.tableUuid);
  const results = [];
  for (const result of (table?.results.contents ?? []).toSorted((x, y) => x.range[0] - y.range[0])) {
    const [from, to] = result.range;
    const row = games.rows.find((one) => one.list === list.id && one.at === from);
    results.push({ at: from, range: from === to ? String(from) : `${from}-${to}`, text: htmlText(result.description || result.name), ...(await meaning(games, list, row)) });
  }
  return { ...list, index, results, socket: socketView({ key: `list-${list.id}`, legend: loc(list.fighters ? "fighterTable" : "contestTable"), icon: "fa-table-list", hint: loc("dropTable"), uuid: list.tableUuid }) };
}

/**
 * What each result of the crowd's table may be said to mean.
 * @param {Games["crowd"]} crowd
 */
async function crowdView({ tableUuid, map, ...figures }) {
  const table = await tableOf(tableUuid);
  const results = (table?.results.contents ?? []).toSorted((x, y) => x.range[0] - y.range[0]).map((result) => {
    const [from, to] = result.range;
    return { at: from, range: from === to ? String(from) : `${from}-${to}`, text: htmlText(result.description || result.name), verdict: map.find((one) => one.at === from)?.verdict ?? "" };
  });
  return {
    results,
    socket: socketView({ key: "crowd", legend: loc("crowdTable"), icon: "fa-table-list", hint: loc("dropTable"), uuid: tableUuid }),
    figures: CROWD_FIGURES.map((key) => ({ key, label: loc(`crowd.${key}`), value: figures[key] })),
    verdicts: { "": loc("verdict.none"), ...Object.fromEntries(VERDICTS.map((one) => [one, loc(`verdict.${one}`)])) },
  };
}

/** The setup form of one place's games. */
class GamesSetup extends HandlebarsApplicationMixin(ApplicationV2) {
  /** @override */
  static DEFAULT_OPTIONS = {
    tag: "form",
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-games-setup", "acks-extras-win--sheet", "acks-extras-win--tall", "acks-extras-least--page"],
    window: { icon: "fa-solid fa-gear", resizable: true, contentClasses: ["standard-form"] },
    form: { handler: GamesSetup.#onSubmit, submitOnChange: true, closeOnSubmit: false },
    actions: {
      addList: GamesSetup.#addList,
      removeList: GamesSetup.#removeList,
      editRow: GamesSetup.#editRow,
      addPair: GamesSetup.#addPair,
      removePair: GamesSetup.#removePair,
      addMark: GamesSetup.#addMark,
      removeMark: GamesSetup.#removeMark,
    },
  };

  /** @override */
  static TABS = {
    primary: {
      tabs: [{ id: "bill", icon: "fa-solid fa-scroll" }, { id: "pictures", icon: "fa-solid fa-image" }, { id: "pairs", icon: "fa-solid fa-images" }, { id: "day", icon: "fa-solid fa-calendar-day" }, { id: "lists", icon: "fa-solid fa-hand-fist" }, { id: "crowd", icon: "fa-solid fa-people-group" }, { id: "sponsor", icon: "fa-solid fa-crown" }],
      initial: "bill",
      labelPrefix: `${GAMES_PREFIX}.setupTab`,
    },
  };

  /** @override */
  static PARTS = { tabs: { template: "templates/generic/tab-navigation.hbs" }, form: { template: `modules/${MODULE_ID}/templates/location/games-setup.hbs`, templates: [`modules/${MODULE_ID}/templates/lib/bucket.hbs`], scrollable: [".tab.active"] } };

  /** @type {GamesPlace} */
  #place;

  /** @param {GamesPlace} place */
  constructor(place) {
    super({ id: `acks-extras-games-setup-${place.id}` });
    this.#place = place;
  }

  /** @override */
  get title() {
    return loc("setupTitle", { place: this.#place.name });
  }

  /**
   * @override
   * @param {RenderOptions} options
   */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const games = storedGames(this.#place);
    return Object.assign(context, {
      games, tabs: this._prepareTabs("primary"), crowd: await crowdView(games.crowd),
      xpByChoices: { "": loc("xpByDice"), [BY_WORTH]: loc("xpByWorth") },
      endsChoices: Object.fromEntries(ENDS.map((one) => [one, loc(`endsIs.${one || "none"}`)])),
      sponsorFigures: SPONSOR_FIGURES.map((key) => ({ key, label: loc(`sponsorTerm.${key}`), hint: loc(`sponsorHint.${key}`), value: games.sponsoring[key] })),
      shift: socketView({ key: "shift", legend: loc("shiftTable"), icon: "fa-table-list", hint: loc("dropTable"), uuid: games.shiftUuid }), pictures: ["paper", "mark", "left", "right"].map((key) => ({ key, label: loc(`picture.${key}`), value: games[/** @type {"paper"} */ (key)] })),
      level: socketView({ key: "level", legend: loc("levelTable"), icon: "fa-table-list", hint: loc("dropTable"), uuid: games.levelUuid }),
      listChoices: { "": loc("anyContest"), ...Object.fromEntries(games.lists.map(({ id, name }) => [id, name])) },
      lists: await Promise.all(games.lists.map((list, i) => listView(games, list, i))) });
  }

  /**
   * @override
   * @param {RenderContext} context
   * @param {RenderOptions} options
   */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    /** @type {Record<string, unknown>} */ (this.#place.apps)[this.id] = this;
  }

  /**
   * @override
   * @param {string} partId
   * @param {HTMLElement} element
   * @param {RenderOptions} options
   */
  _attachPartListeners(partId, element, options) {
    super._attachPartListeners(partId, element, options);
    for (const picture of /** @type {NodeListOf<HTMLElement>} */ (element.querySelectorAll("img[data-at]"))) picture.style.setProperty("--acks-extras-games-at", `${picture.dataset["at"]}%`);
    const lists = Object.fromEntries(storedGames(this.#place).lists.map((list) => [`list-${list.id}`, { takes: isRollTable, refusal: loc("dropTable"), write: (/** @type {string} */ uuid) => this.#writeList(list.id, { tableUuid: uuid }) }]));
    bindSockets(element, { ...lists, shift: { takes: isRollTable, refusal: loc("dropTable"), write: (/** @type {string} */ uuid) => writeGames(this.#place, { shiftUuid: uuid }) },
      level: { takes: isRollTable, refusal: loc("dropTable"), write: (/** @type {string} */ uuid) => writeGames(this.#place, { levelUuid: uuid }) },
      crowd: { takes: isRollTable, refusal: loc("dropTable"), write: (/** @type {string} */ uuid) => writeGames(this.#place, { crowd: { ...storedGames(this.#place).crowd, tableUuid: uuid, map: [] } }) } });
  }

  /**
   * @override
   * @param {RenderOptions} options
   */
  _onClose(options) {
    void super._onClose(options);
    Reflect.deleteProperty(this.#place.apps, this.id);
  }

  /**
   * @param {string} id
   * @param {Partial<GameList>} patch
   */
  #writeList(id, patch) {
    return writeGames(this.#place, { lists: storedGames(this.#place).lists.map((list) => (list.id === id ? { ...list, ...patch } : list)) });
  }

  /**
   * @this {GamesSetup}
   * @param {Event} _event
   * @param {HTMLFormElement} _form
   * @param {{object: Record<string, unknown>}} typedIn
   */
  static async #onSubmit(_event, _form, typedIn) {
    const { object } = typedIn;
    if (!game.user.isGM) return;
    const { lists: typed = {}, meant = {}, pairs = {}, marks = {}, ...rest } = /** @type {Omit<Partial<Games>, "pairs" | "marks"> & {lists?: Record<string, Partial<GameList>>, meant?: Record<string, string>, pairs?: Record<string, Partial<Pair>>, marks?: Record<string, string>}} */ (foundry.utils.expandObject(object));
    const byIndex = /** @type {Record<string, Partial<GameList>>} */ (typed);
    const held = storedGames(this.#place);
    const map = Object.entries(meant).map(([at, verdict]) => ({ at: Number(at), verdict }));
    await writeGames(this.#place, { ...rest, marks: Object.values(marks), pairs: held.pairs.map((pair, i) => ({ ...pair, ...pairs[i] })), crowd: { ...held.crowd, ...rest.crowd, map: map.length > 0 ? map : held.crowd.map }, lists: storedGames(this.#place).lists.map((list, i) => ({ ...list, ...byIndex[i] })) });
  }

  /** @this {GamesSetup} */
  static async #addList() {
    const { lists } = storedGames(this.#place);
    await writeGames(this.#place, { lists: [...lists, { id: foundry.utils.randomID(), name: loc("newList", { n: lists.length + 1 }), share: 1, prize: null, tableUuid: "", fighters: false, fresh: false, ends: "" }] });
  }

  /**
   * @this {GamesSetup}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #removeList(_event, target) {
    const { lists, rows } = storedGames(this.#place);
    const list = lists.find((one) => one.id === listIn(target));
    if (list && (await confirmDelete({ text: loc("removeListAsk", { name: list.name }) }))) await writeGames(this.#place, { lists: lists.filter((one) => one.id !== list.id), rows: rows.filter((one) => one.list !== list.id) });
  }

  /** @this {GamesSetup} */
  static async #addPair() {
    await writeGames(this.#place, { pairs: [...storedGames(this.#place).pairs, { id: foundry.utils.randomID(), list: "", left: "", right: "", leftAt: MIDDLE, rightAt: MIDDLE }] });
  }

  /**
   * @this {GamesSetup}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #removePair(_event, target) {
    await writeGames(this.#place, { pairs: storedGames(this.#place).pairs.filter((pair) => pair.id !== target.dataset["pair"]) });
  }

  /** @this {GamesSetup} */
  static async #addMark() {
    await writeGames(this.#place, { marks: [...storedGames(this.#place).marks, ""] });
  }

  /**
   * @this {GamesSetup}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #removeMark(_event, target) {
    await writeGames(this.#place, { marks: storedGames(this.#place).marks.filter((_mark, i) => i !== Number(target.dataset["mark"])) });
  }

  /**
   * @this {GamesSetup}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #editRow(_event, target) {
    const games = storedGames(this.#place);
    const list = games.lists.find((one) => one.id === listIn(target));
    const at = Number(target.dataset["at"]);
    if (!list || !Number.isInteger(at)) return;
    const row = await askRow(games, list, games.rows.find((one) => one.list === list.id && one.at === at) ?? blankRow(list.id, at));
    if (row) await writeGames(this.#place, { rows: [...storedGames(this.#place).rows.filter((one) => !(one.list === list.id && one.at === at)), row] });
  }
}

/** @param {HTMLElement} target */
const listIn = (target) => /** @type {HTMLElement | null} */ (target.closest("[data-list]"))?.dataset["list"] ?? "";

/**
 * What one result stands for.
 * @param {Games} games
 * @param {GameList} list
 * @param {GameRow} row
 * @returns {Promise<GameRow | null>}
 */
function askRow(games, list, row) {
  const slots = /** @type {Record<"a" | "b", Member[]>} */ (Object.fromEntries(SIDES.map((side) => [side, [...row[side], ...Array.from({ length: SPARE }, () => ({ count: 1, name: "", tableUuid: "" }))]])));
  const number = (/** @type {string} */ key, /** @type {number | null} */ value, hint = "") => fieldHtml({ name: key, label: loc(`row.${key}`), value: value ?? "", hint });
  const tick = (/** @type {string} */ key, /** @type {boolean} */ value) => fieldHtml({ name: key, kind: "checkbox", label: loc(`row.${key}`), value, hint: loc(`row.${key}Hint`) });
  const member = (/** @type {"a" | "b"} */ side) => slots[side].map((one, i) => `<div class="acks-extras-games-member"><input type="number" min="1" step="1" name="${side}.${i}.count" value="${one.count}" aria-label="${esc(loc("row.count"))}"><input type="text" name="${side}.${i}.name" value="${esc(one.name)}" placeholder="${esc(loc("row.name"))}" aria-label="${esc(loc("row.name"))}"><div data-member="${side}.${i}"></div></div>`).join("");
  return askBoard({
    title: loc("rowTitle", { list: list.name, at: row.at }),
    content: [
      ...SIDES.map((side) => `<fieldset><legend>${esc(loc(side))}</legend>${member(side)}</fieldset>`),
      number("oddsA", row.oddsA), number("oddsB", row.oddsB, loc("oddsHint")), number("value", row.value, loc("bout.valueHint")),
      tick("house", row.house), tick("once", row.once),
      number("again", row.again, loc("row.againHint")),
      fieldHtml({ name: "on", kind: "select", label: loc("row.on"), value: row.on || list.id, options: games.lists.map(({ id, name }) => ({ value: id, label: name })) }),
      number("times", row.times),
    ].join(""),
    read: (valueOf) => {
      const whole = (/** @type {string} */ key, /** @type {number} */ blank) => Math.max(0, Math.round(numOrNull(valueOf(key)) ?? blank));
      const figure = (/** @type {string} */ key) => {
        const typed = numOrNull(valueOf(key));
        return typed === null ? null : Math.max(0, typed);
      };
      const side = (/** @type {"a" | "b"} */ key) => slots[key].map((one, i) => ({ count: Math.max(1, whole(`${key}.${i}.count`, 1)), name: (valueOf(`${key}.${i}.name`) ?? "").trim(), tableUuid: one.tableUuid })).filter((one) => one.name || one.tableUuid);
      return { ...row, a: side("a"), b: side("b"), oddsA: figure("oddsA"), oddsB: figure("oddsB"), value: figure("value"), house: Boolean(valueOf("house")), once: Boolean(valueOf("once")), again: whole("again", 0), on: valueOf("on") === list.id ? "" : (valueOf("on") ?? ""), times: whole("times", 1) };
    },
    once: { icon: "fa-solid fa-check", label: loc("keep") },
    cancel: true,
    render: (_event, { element }) => {
      for (const side of SIDES) for (const [i, one] of slots[side].entries()) drawMember(element, `${side}.${i}`, one).catch(console.error);
    },
  });
}

/**
 * The socket of a table one member of a side is drawn from.
 * @param {HTMLElement} root
 * @param {string} key
 * @param {Member} member
 */
async function drawMember(root, key, member) {
  const box = /** @type {HTMLElement | null} */ (root.querySelector(`[data-member="${key}"]`));
  if (!box) return;
  await drawSocket(box, socketView({ key: `member-${key}`, legend: loc("row.drawn"), icon: "fa-table-list", hint: loc("dropTable"), uuid: member.tableUuid }), {
    takes: isRollTable,
    refusal: loc("dropTable"),
    write: async (uuid) => {
      member.tableUuid = uuid;
      await drawMember(root, key, member);
    },
  });
}

/**
 * Open the setup form of a place's games, or bring it forward.
 * @param {GamesPlace} place
 */
export function openGamesSetup(place) {
  const open = foundry.applications.instances.get(`acks-extras-games-setup-${place.id}`);
  if (open?.rendered) open.bringToFront();
  else void new GamesSetup(place).render({ force: true });
}
