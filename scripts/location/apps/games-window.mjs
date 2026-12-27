// @ts-check
/* global game, foundry */
/**
 * The games window: a place's day of contests. The next one stands on a bill
 * between its two fighters, the rest are listed under it with the bets. A Judge
 * decides, changes and rolls them; another seat bets for its character and may
 * enter it. It draws again with the place (core's `apps`). What it holds is
 * `system.games`, set up in `games-setup.mjs`.
 */
import { LANG_PREFIX, MODULE_ID } from "../constants.mjs";
import { bet, callOff, decide, enter, rollDay, storedGames, takeOff, versus, writeGames } from "../games/acts.mjs";
import { fighter } from "../games/draw.mjs";
import { fighterAt, isFallen, recordLine, recordOf, writeRecord } from "../games/record.mjs";
import { isOpen } from "../games/crowd-logic.mjs";
import { judge, playerSponsor, sponsorSays } from "../games/crowd.mjs";
import { learnersOf, worthOfBeating } from "../games/ring-xp.mjs";
import { maySponsor } from "../games/sponsor.mjs";
import { ENDS, FIGURES, SIDES, billPictures, chanceOf, handedBack, openBets, otherSide, roomToBet, roundsToWin, unfought, workedOdds } from "../games/logic.mjs";
import { pickEmployer } from "../../henchmen/apps/recruit-dialog.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { drawSocket, socketView } from "../../lib/document-socket.mjs";
import { automationOn } from "../../lib/automations.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { spendableGp } from "../../lib/money.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { fieldHtml } from "../../lib/roll-dialog.mjs";
import { askBoard, asksBoard, rollAction } from "../../lib/throw-dialog.mjs";
import { escape as esc, makeLoc, numOrNull } from "../../lib/util.mjs";
import { askCrowd, askNickname, reputeOptions } from "./crowd-boards.mjs";
import { openGamesSetup } from "./games-setup.mjs";
import { openSponsor } from "./sponsor-window.mjs";

/** @typedef {import("../games/fields.mjs").Games} Games */
/** @typedef {import("../games/fields.mjs").GamesPlace} GamesPlace */
/** @typedef {import("../games/fields.mjs").Bout} Bout */
/** @typedef {import("../games/fields.mjs").Bet} Bet */
/** @typedef {import("../games/fields.mjs").Side} Side */
/** @typedef {foundry.applications.api.ApplicationV2.RenderContext} RenderContext */
/** @typedef {(valueOf: string) => string | null} ValueOf */
/** @typedef {{handler: (this: GamesWindow, event: Event, target: HTMLElement) => Promise<void>, buttons: number[]}} RollPress */

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const GAMES_PREFIX = `${LANG_PREFIX}.games`;
const loc = makeLoc(GAMES_PREFIX);
const PARTS_FOLDER = `modules/${MODULE_ID}/templates/location`;
/** What stands where a side has no picture. */
const GLYPHS = Object.freeze({ a: "fa-user", b: "fa-user-shield" });
const once = (/** @type {string} */ key, icon = "fa-check") => ({ icon: `fa-solid ${icon}`, label: loc(key) });

/**
 * Whether a place has games to open.
 * @param {Games} games
 */
const holds = ({ heading, lists, card }) => Boolean(heading || lists.length || card.length);

/**
 * What the place's sheet draws of its games for this seat, or null where it draws none.
 * @param {GamesPlace} place
 */
export function gamesView(place) {
  const games = storedGames(place);
  const held = holds(games);
  return held || game.user.isGM ? { held, contests: games.card.length } : null;
}

/**
 * The bets on a contest this seat may read: a Judge every one, another its own characters'.
 * @param {Bet[]} bets
 */
const readable = (bets) => (game.user.isGM ? bets : bets.filter((one) => game.actors.some((actor) => actor.uuid === one.who && actor.isOwner)));

/**
 * Whether anybody has put odds on a contest; without them it takes no bet, and its press asks.
 * @param {Bout} bout
 */
const hasOdds = ({ oddsA, oddsB }) => oddsA + oddsB > 0;

/**
 * What stands on each side of the bill. The place's pictures are scenery, drawn as a pair; once a fighter
 * brings a portrait each side is a fighter's own, and one with none is a figure.
 * @param {ReturnType<typeof billPictures>} pictures
 * @param {Bout | null} next
 */
function flanks({ left, right, leftAt, rightAt }, next) {
  if (!next?.a.img && !next?.b.img) return { left: { img: left, at: leftAt, figure: GLYPHS.a }, right: { img: right, at: rightAt, figure: GLYPHS.b } };
  return { left: { img: next.a.img, at: null, figure: GLYPHS.a }, right: { img: next.b.img, at: null, figure: GLYPHS.b } };
}

/**
 * The beaten fighters of a contest as this seat may act on them.
 * @param {Bout} bout
 */
function losersView(bout) {
  const says = playerSponsor(bout);
  return bout.losers.map(({ id, name, verdict }) => ({
    id, name: bout.losers.length > 1 ? name : "",
    verdict: verdict && verdict !== "open" ? loc(`verdict.${verdict}`) : "",
    waits: isOpen(verdict),
    undecided: verdict === "open" ? loc("undecided", { name }) : "",
    says: verdict === "open" && Boolean(says?.isOwner),
  }));
}

/**
 * One contest as the templates draw it.
 * @param {Games} games
 * @param {Bout} bout
 */
function boutView(games, bout) {
  const stakes = readable(openBets(games.bets, bout.id));
  const priced = hasOdds(bout);
  return {
    ...bout,
    /** @type {Record<string, {name: string, img: string, figure: string, record: string}>} */
    sides: Object.fromEntries(SIDES.map((side) => [side, { name: bout[side].name, img: bout[side].img, figure: GLYPHS[side], record: recordLine(bout[side].uuid) }])),
    priced,
    losers: losersView(bout),
    sponsorLine: fighterAt(bout.sponsor) ? loc("sponsoredBy", { name: fighterAt(bout.sponsor)?.name }) : "",
    odds: priced ? loc("odds", { a: bout.oddsA, b: bout.oddsB }) : loc("noOdds"),
    colon: priced ? `${bout.oddsA} : ${bout.oddsB}` : "–",
    won: bout.winner ? loc("wonBy", { name: bout[/** @type {"a" | "b"} */ (bout.winner)].name }) : "",
    stakes: stakes.length ? loc("stakes", { n: stakes.length, gp: gpText(stakes.reduce((sum, one) => sum + one.stake, 0)) }) : "",
    prizeText: bout.prize ? loc("prizeOf", { gp: gpText(bout.prize) }) : "",
  };
}

/** The window over one place's games. */
class GamesWindow extends HandlebarsApplicationMixin(ApplicationV2) {
  /** @override */
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-holder", "acks-extras-scroll", "acks-extras-flush", "acks-extras-games", "acks-extras-win--sheet", "acks-extras-least--page"],
    window: { icon: "fa-solid fa-scroll", resizable: true, controls: [{ icon: "fa-solid fa-gear", label: `${GAMES_PREFIX}.setUp`, action: "setUpGames", visible: () => game.user.isGM }] },
    actions: {
      setUpGames: GamesWindow.#setUp,
      decideBout: /** @type {RollPress} */ (rollAction(GamesWindow.#decide)),
      rollGames: GamesWindow.#rollDay,
      addBout: GamesWindow.#addBout,
      editBout: GamesWindow.#editBout,
      dropBout: GamesWindow.#dropBout,
      betOn: GamesWindow.#betOn,
      dropBet: GamesWindow.#dropBet,
      enterRing: GamesWindow.#enterRing,
      askCrowd: /** @type {RollPress} */ (rollAction(GamesWindow.#askCrowd)),
      sponsorSays: GamesWindow.#sponsorSays,
      sponsorGames: GamesWindow.#sponsorGames,
    },
  };

  /** @override */
  static PARTS = {
    bill: { template: `${PARTS_FOLDER}/games-bill.hbs` },
    card: { template: `${PARTS_FOLDER}/games-card.hbs`, scrollable: [".acks-extras-games-list"] },
    foot: { template: `${PARTS_FOLDER}/games-foot.hbs` },
  };

  /** @type {GamesPlace} */
  #place;

  /** @type {Set<{apps: object}>} the place and the fighters whose changes draw the window again */
  #watched = new Set();

  /** @param {GamesPlace} place */
  constructor(place) {
    super({ id: `acks-extras-games-${place.id}` });
    this.#place = place;
  }

  /**
   * @override
   * @param {string} partId
   * @param {HTMLElement} element
   * @param {unknown} options
   */
  _attachPartListeners(partId, element, options) {
    super._attachPartListeners(partId, element, /** @type {never} */ (options));
    for (const picture of /** @type {NodeListOf<HTMLElement>} */ (element.querySelectorAll("img[data-at]"))) picture.style.setProperty("--acks-extras-games-at", `${picture.dataset["at"]}%`);
  }

  /** The place this window is for. */
  get place() {
    return this.#place;
  }

  /** @override */
  get title() {
    return this.#place.name;
  }

  /**
   * @override
   * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
   */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const games = storedGames(this.#place);
    // A beaten fighter waiting on the crowd holds the bill until its fate is said.
    const next = games.card.find((bout) => bout.losers.some(({ verdict }) => isOpen(verdict))) ?? games.card.find((bout) => !bout.winner) ?? games.card.at(-1) ?? null;
    const pictures = billPictures(games, next, games.card.findIndex((bout) => bout === next));
    const purse = game.user.character;
    const isJudge = game.user.isGM;
    return Object.assign(context, {
      judge: isJudge,
      games,
      heading: games.heading || this.#place.name,
      next: next && boutView(games, next),
      mark: pictures.mark,
      onPaper: Boolean(games.paper || pictures.mark),
      ...flanks(pictures, next),
      rest: games.card.filter((bout) => bout !== next).map((bout) => boutView(games, bout)),
      bets: readable(games.bets).filter((one) => !one.done).flatMap((one) => {
        const bout = games.card.find((row) => row.id === one.bout);
        return bout ? [{ ...one, on: bout[/** @type {"a" | "b"} */ (one.side)].name, stakeText: gpText(one.stake), backText: gpText(one.win) }] : [];
      }),
      purse: !isJudge && purse ? loc("purse", { name: purse.name, gp: gpText(spendableGp(/** @type {never} */ (purse))) }) : "",
      canRoll: isJudge && automationOn("automateBouts") && games.lists.some((list) => list.tableUuid),
      canSponsor: maySponsor(this.#place, /** @type {User.Stored} */ (game.user)),
      canEnter: !isJudge && games.volunteers && games.lists.length > 0,
    });
  }

  /**
   * @override
   * @param {RenderContext} context
   * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
   */
  async _onRender(context, options) {
    await super._onRender(context, options);
    // A fighter's record is written once its contest is, and the bill shows it.
    const fighters = storedGames(this.#place).card.flatMap((bout) => SIDES.map((side) => fighterAt(bout[side].uuid)));
    this.#watch([this.#place, ...fighters.filter((actor) => actor !== null)]);
  }

  /**
   * @override
   * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
   */
  _onClose(options) {
    void super._onClose(options);
    this.#watch([]);
  }

  /**
   * Draw again with these documents and no others.
   * @param {{apps: object}[]} docs
   */
  #watch(docs) {
    for (const doc of this.#watched) Reflect.deleteProperty(doc.apps, this.id);
    this.#watched = new Set(docs);
    for (const { apps } of docs) /** @type {Record<string, unknown>} */ (apps)[this.id] = this;
  }

  /**
   * The contest a control stands in.
   * @param {HTMLElement} target
   */
  #boutOf(target) {
    const id = /** @type {HTMLElement | null} */ (target.closest("[data-bout]"))?.dataset["bout"];
    return storedGames(this.#place).card.find((bout) => bout.id === id) ?? null;
  }

  /** @this {GamesWindow} */
  static #setUp() {
    if (game.user.isGM) openGamesSetup(this.#place);
  }

  /**
   * @this {GamesWindow}
   * @param {Event} event
   * @param {HTMLElement} target
   */
  static async #decide(event, target) {
    const bout = this.#boutOf(target);
    if (!bout || !game.user.isGM) return;
    // Dice could name the dead the winner.
    const fallen = SIDES.some((side) => isFallen(bout[side].uuid));
    const auto = automationOn("automateBouts") && !fallen;
    const ruling = asksBoard(event) || !auto || !hasOdds(bout) ? await askRuling(this.#place, bout, auto) : {};
    if (ruling) await askNickname(await decide(this.#place, bout.id, ruling));
  }

  /**
   * @this {GamesWindow}
   * @param {Event} event
   * @param {HTMLElement} target
   */
  static async #askCrowd(event, target) {
    const bout = this.#boutOf(target);
    const loser = bout?.losers.find(({ id }) => id === target.dataset["loser"]);
    if (!bout || !loser || !game.user.isGM) return;
    const auto = automationOn("automateCrowd") && Boolean(storedGames(this.#place).crowd.tableUuid);
    /**
     * @param {boolean} dice
     * @returns {Promise<{ok: boolean, renown?: import("../games/acts.mjs").Renown}>}
     */
    const ask = async (dice) => {
      const ruling = await askCrowd(this.#place, bout, loser, dice);
      return ruling ? judge(this.#place, bout.id, loser.id, ruling) : { ok: true };
    };
    const first = asksBoard(event) || !auto ? await ask(auto) : await judge(this.#place, bout.id, loser.id);
    if (!first.ok) notifyGuidance("warn", loc("crowdUnmapped"));
    const settled = first.ok ? first : await ask(false);
    await askNickname(settled.renown);
  }

  /**
   * @this {GamesWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #sponsorSays(_event, target) {
    const bout = this.#boutOf(target);
    if (bout) await sponsorSays({ placeUuid: this.#place.uuid, boutId: bout.id, loserId: target.dataset["loser"] ?? "", say: target.dataset["say"] ?? "" });
  }

  /** @this {GamesWindow} */
  static #sponsorGames() {
    openSponsor(this.#place);
  }

  /** @this {GamesWindow} */
  static async #rollDay() {
    if (!game.user.isGM) return;
    const { card, bets } = storedGames(this.#place);
    const open = bets.filter((one) => !one.done).length;
    if (card.some((bout) => !bout.winner) && !(await confirmDelete({ text: loc(open ? "clearBets" : "clear", { n: open }) }))) return;
    await rollDay(this.#place);
  }

  /** @this {GamesWindow} */
  static async #addBout() {
    if (!game.user.isGM) return;
    const games = storedGames(this.#place);
    const { lists } = games;
    const side = { name: "", img: "", uuid: "" };
    const made = await askBout(games, { ...unfought(lists[0]?.ends), id: foundry.utils.randomID(), kind: lists[0]?.name ?? "", a: { ...side }, b: { ...side }, oddsA: 1, oddsB: 1, value: null, prize: lists[0]?.prize ?? null, fix: 0, winner: "" });
    if (made) await writeGames(this.#place, { card: [...storedGames(this.#place).card, made] });
  }

  /**
   * @this {GamesWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #editBout(_event, target) {
    const bout = this.#boutOf(target);
    const made = bout && game.user.isGM ? await askBout(storedGames(this.#place), bout) : null;
    if (made) await writeGames(this.#place, { card: storedGames(this.#place).card.map((one) => (one.id === made.id ? made : one)) });
  }

  /**
   * @this {GamesWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #dropBout(_event, target) {
    const bout = this.#boutOf(target);
    if (!bout || !game.user.isGM) return;
    const open = openBets(storedGames(this.#place).bets, bout.id).length;
    if (await confirmDelete({ text: loc(open ? "dropBoutBets" : "dropBout", { name: versus(bout), n: open }) })) await takeOff(this.#place, (one) => one.id === bout.id);
  }

  /**
   * @this {GamesWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #betOn(_event, target) {
    const bout = this.#boutOf(target);
    const actor = bout && await who();
    if (!bout || !actor) return;
    const said = await askBet(this.#place, bout, actor);
    if (said) await bet({ placeUuid: this.#place.uuid, boutId: bout.id, actorUuid: actor.uuid, ...said });
  }

  /**
   * @this {GamesWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #dropBet(_event, target) {
    const id = /** @type {HTMLElement | null} */ (target.closest("[data-bet]"))?.dataset["bet"];
    const held = storedGames(this.#place).bets.find((one) => one.id === id);
    if (held && game.user.isGM && (await confirmDelete({ text: loc("dropBet", { name: held.name, gp: gpText(held.stake) }) }))) await callOff(this.#place, held.id);
  }

  /** @this {GamesWindow} */
  static async #enterRing() {
    const { lists } = storedGames(this.#place);
    const actor = await who();
    if (!actor) return;
    const listId = lists.length > 1 ? await /** @type {Promise<string | null>} */ (askBoard({
      title: loc("enterTitle", { name: actor.name }),
      content: fieldHtml({ name: "list", kind: "select", label: loc("ending"), value: lists[0]?.id ?? "", options: lists.map((list) => ({ value: list.id, label: list.prize ? `${list.name} (${gpText(list.prize)} gp)` : list.name })) }),
      read: (valueOf) => valueOf("list") ?? "",
      once: once("enter", "fa-hand-fist"),
      cancel: true,
    })) : lists[0]?.id;
    if (listId) await enter({ placeUuid: this.#place.uuid, listId, actorUuid: actor.uuid });
  }
}

/**
 * The character this seat acts for, asked where it has several.
 * @returns {Promise<Actor.Stored | null>}
 */
async function who() {
  /** @type {unknown} */
  const picked = await pickEmployer(null, { title: loc("who"), label: loc("whoLabel") });
  if (!picked) notifyGuidance("warn", loc("noCharacter"));
  return /** @type {Actor.Stored | null} */ (picked);
}

/**
 * The board of one contest's decision: its odds, the chance it is fixed, and a winner named by hand.
 * @param {GamesPlace} place
 * @param {Bout} bout
 * @param {boolean} auto whether the dice may decide
 */
function askRuling(place, bout, auto) {
  const winners = [...(auto ? [{ value: "", label: storedGames(place).shiftUuid && roundsToWin(bout, null) ? loc("byFigures") : loc("byDie", { die: chanceOf(bout).die }) }] : []), ...SIDES.map((side) => ({ value: side, label: bout[side].name || loc(side) }))];
  const { xpBy } = storedGames(place);
  const fallen = SIDES.some((side) => isFallen(bout[side].uuid));
  const standing = SIDES.find((side) => !isFallen(bout[side].uuid)) ?? "a";
  const taught = SIDES.filter((side) => learnersOf(bout[side]).length > 0);
  const worked = (/** @type {"a" | "b"} */ side) => (automationOn("automateBoutXp") ? worthOfBeating(bout[/** @type {"a" | "b"} */ (otherSide(side))], xpBy) : null);
  const typedXp = (/** @type {ValueOf} */ valueOf, /** @type {"a" | "b"} */ side) => (taught.includes(side) ? Math.max(0, Math.round(numOrNull(valueOf(`xp.${side}`)) ?? 0)) : 0);
  const read = (/** @type {ValueOf} */ valueOf) => ({ xp: { a: typedXp(valueOf, "a"), b: typedXp(valueOf, "b") }, famed: Boolean(valueOf("famed")), winner: valueOf("winner") ?? "", oddsA: numOrNull(valueOf("oddsA")) ?? bout.oddsA, oddsB: numOrNull(valueOf("oddsB")) ?? bout.oddsB, fix: Math.min(100, Math.max(0, Math.round(numOrNull(valueOf("fix")) ?? bout.fix))) });
  return askBoard({
    title: loc("decideTitle", { names: versus(bout) }),
    content: [
      fieldHtml({ name: "oddsA", label: loc("chancesFor", { name: bout.a.name }), value: bout.oddsA || "" }),
      fieldHtml({ name: "oddsB", label: loc("chancesFor", { name: bout.b.name }), value: bout.oddsB || "", hint: loc("chancesHint") }),
      fieldHtml({ name: "fix", label: loc("fixLabel"), value: bout.fix, hint: loc("fixHint") }),
      fieldHtml({ name: "winner", kind: "select", label: loc("winner"), value: auto ? "" : standing, options: winners, hint: loc(fallen ? "winnerFallen" : "winnerHint") }),
      ...taught.map((side) => fieldHtml({ name: `xp.${side}`, label: loc("xpFor", { name: bout[side].name }), value: worked(side) ?? "", hint: loc("xpForHint") })),
      fieldHtml({ name: "famed", kind: "checkbox", label: loc("famed"), value: false, hint: loc("famedHint") }),
    ].join(""),
    read,
    ...(auto ? {} : { once: once("decide") }),
    save: async ({ oddsA, oddsB, fix }) => {
      await writeGames(place, { card: storedGames(place).card.map((one) => (one.id === bout.id ? { ...one, oddsA, oddsB, fix } : one)) });
    },
  });
}

/**
 * What a character stakes on which side; the line under the stake says what a win hands back.
 * @param {GamesPlace} place
 * @param {Bout} bout
 * @param {Actor.Stored} actor
 */
function askBet(place, bout, actor) {
  const { bets, fee } = storedGames(place);
  const room = roomToBet(bout, bets, actor.uuid);
  const purse = spendableGp(/** @type {never} */ (actor));
  const priced = SIDES.filter((side) => bout[side].name && handedBack(bout, side, 1) !== null);
  const read = (/** @type {ValueOf} */ valueOf) => ({ side: valueOf("side") ?? "a", stake: Math.max(0, numOrNull(valueOf("stake")) ?? 0) });
  return askBoard({
    title: loc("betBoard", { name: actor.name }),
    content: [
      `<p>${esc(versus(bout))}, ${esc(loc("odds", { a: bout.oddsA, b: bout.oddsB }))}</p>`,
      fieldHtml({ name: "side", kind: "select", label: loc("betSide"), value: priced[0] ?? "", options: priced.map((side) => ({ value: side, label: loc("betChoice", { name: bout[side].name, back: gpText(handedBack(bout, side, 1, fee) ?? 0) }) })) }),
      fieldHtml({ name: "stake", label: loc("stake"), value: "", hint: [loc("purse", { name: actor.name, gp: gpText(purse) }), ...(room === null ? [] : [loc("limit", { gp: gpText(room) })])].join(" ") }),
      `<p data-back aria-live="polite">${esc(loc("backNone"))}</p>`,
    ].join(""),
    read,
    once: once("bet", "fa-coins"),
    cancel: true,
    render: (_event, { element }) => {
      const show = () => {
        const { side, stake } = read(fieldOf(element));
        const line = element.querySelector("[data-back]");
        if (line) line.textContent = stake ? loc("backLine", { back: gpText(handedBack(bout, side, stake, fee) ?? 0), stake: gpText(stake) }) : loc("backNone");
      };
      element.addEventListener("input", show);
      element.addEventListener("change", show);
    },
  });
}

/**
 * What a drawn board's fields hold now, by name.
 * @param {HTMLElement} root
 * @returns {ValueOf}
 */
const fieldOf = (root) => (name) => /** @type {HTMLInputElement | HTMLSelectElement | null} */ (root.querySelector(`[name="${name}"]`))?.value ?? null;

/**
 * Put a value in a drawn board's field.
 * @param {HTMLElement} root
 * @param {string} name
 * @param {string | number | null | undefined} value
 */
function put(root, name, value) {
  const field = /** @type {HTMLInputElement | HTMLSelectElement | null} */ (root.querySelector(`:is(input, select)[name="${name}"]`));
  if (field) field.value = String(value ?? "");
}

/**
 * The five figures a side's odds are worked out from, as one row of fields.
 * @param {"a" | "b"} side
 * @param {Side} from
 */
const figureFields = (side, from) => `<div class="acks-extras-games-figures">${FIGURES.map((key) => `<label>${esc(loc(`figure.${key}`))}<input type="number" step="any" name="${side}.${key}" value="${from[key] ?? ""}"></label>`).join("")}</div>`;

/**
 * @param {ValueOf} valueOf
 * @param {"a" | "b"} side
 */
const typedFigures = (valueOf, side) => /** @type {import("../games/fields.mjs").Figures} */ (Object.fromEntries(FIGURES.map((key) => {
  const typed = numOrNull(valueOf(`${side}.${key}`));
  return [key, typed !== null && (key === "hp" || key === "damage") ? Math.max(0, typed) : typed];
})));

/** What may become of a contest's loser, to pick from. */
const endsOptions = () => ENDS.map((value) => ({ value, label: loc(`endsIs.${value || "none"}`) }));

/** The parts of a fighter's record the board holds, with their labels. */
const RECORD = Object.freeze({ nickname: "nickname", repute: "repute", won: "recordWon", lost: "recordLost" });

/**
 * A side's record, kept on its actor, as one row of fields that stand shut while the side has none, and what the side is worth.
 * @param {"a" | "b"} side
 * @param {Side} from
 */
function recordFields(side, { uuid, worth }) {
  const [actor, shut] = [fighterAt(uuid), fighterAt(uuid) ? "" : " disabled"];
  const record = recordOf(actor);
  const control = (/** @type {string} */ key) => {
    const value = record[/** @type {"nickname"} */ (key)];
    if (key === "repute") return `<select name="${side}.${key}"${shut}>${reputeOptions().map((one) => `<option value="${one.value}"${one.value === value ? " selected" : ""}>${esc(one.label)}</option>`).join("")}</select>`;
    return `<input type="${key === "nickname" ? "text" : "number"}" name="${side}.${key}" value="${esc(value)}"${shut}>`;
  };
  return `<div class="acks-extras-games-figures is-record">${Object.entries(RECORD).map(([key, label]) => `<label>${esc(loc(label))}${control(key)}</label>`).join("")}<label>${esc(loc("bout.worth"))}<input type="number" min="0" step="any" name="${side}.worth" value="${worth ?? ""}"></label></div>`;
}

/**
 * Keep the record typed for a side on its actor.
 * @param {ValueOf} valueOf
 * @param {"a" | "b"} side
 * @param {string} uuid
 */
async function keepRecord(valueOf, side, uuid) {
  const actor = fighterAt(uuid);
  if (!actor) return;
  const count = (/** @type {string} */ key) => Math.max(0, Math.round(numOrNull(valueOf(`${side}.${key}`)) ?? 0));
  const typed = { nickname: (valueOf(`${side}.nickname`) ?? "").trim(), repute: valueOf(`${side}.repute`) ?? "", won: count("won"), lost: count("lost") };
  const held = recordOf(actor);
  if (typed.nickname !== held.nickname || typed.repute !== held.repute || typed.won !== held.won || typed.lost !== held.lost) await writeRecord(actor, typed);
}

/**
 * Whether a dropped document may fight.
 * @param {{documentName?: string}} doc
 */
const isActor = (doc) => doc.documentName === "Actor";

/**
 * The numbers and names of one contest. An actor dropped on a side lends its
 * name, portrait and figures, and both sides' figures work out the odds.
 * @param {Games} games
 * @param {Bout} bout
 * @returns {Promise<Bout | null>}
 */
function askBout({ initStep }, bout) {
  /** @type {{a: Side, b: Side}} */
  const sides = { a: { ...bout.a }, b: { ...bout.b } };
  const number = (/** @type {string} */ key, /** @type {number | null} */ value, hint = "") => fieldHtml({ name: key, label: loc(`bout.${key}`), value: value ?? "", hint });
  return askBoard({
    title: loc("boutTitle"),
    content: [
      ...SIDES.map((side) => `<fieldset><legend>${esc(loc(side))}</legend>${fieldHtml({ name: side, kind: "text", label: loc("bout.name"), value: bout[side].name })}<div data-side="${side}"></div>${figureFields(side, bout[side])}${recordFields(side, bout[side])}</fieldset>`),
      `<p class="acks-extras-games-worked"><span data-worked aria-live="polite"></span> <button type="button" class="acks-btn--sm" data-use-odds>${esc(loc("useOdds"))}</button></p>`,
      fieldHtml({ name: "kind", kind: "text", label: loc("ending"), value: bout.kind }),
      fieldHtml({ name: "ends", kind: "select", label: loc("ends"), value: bout.ends, options: endsOptions(), hint: loc("endsHint") }),
      number("oddsA", bout.oddsA || null), number("oddsB", bout.oddsB || null, loc("oddsHint")),
      number("value", bout.value, loc("bout.valueHint")), number("prize", bout.prize, loc("bout.prizeHint")), number("fix", bout.fix, loc("fixHint")),
    ].join(""),
    read: (valueOf) => {
      const figure = (/** @type {string} */ key) => {
        const typed = numOrNull(valueOf(key));
        return typed === null ? null : Math.max(0, typed);
      };
      for (const side of SIDES) void keepRecord(valueOf, side, sides[side].uuid);
      const named = (/** @type {"a" | "b"} */ side) => ({ ...sides[side], ...typedFigures(valueOf, side), worth: figure(`${side}.worth`), name: (valueOf(side) ?? "").trim() || sides[side].name });
      return { ...bout, a: named("a"), b: named("b"), kind: (valueOf("kind") ?? "").trim(), ends: valueOf("ends") ?? "", ...(figure("oddsA") === null || figure("oddsB") === null ? { oddsA: 0, oddsB: 0 } : { oddsA: figure("oddsA") ?? 0, oddsB: figure("oddsB") ?? 0 }), value: figure("value"), prize: figure("prize"), fix: Math.min(100, Math.round(figure("fix") ?? 0)) };
    },
    once: once("keep"),
    cancel: true,
    render: (_event, { element }) => {
      const work = () => {
        const field = fieldOf(element);
        const odds = workedOdds({ a: { ...sides.a, ...typedFigures(field, "a") }, b: { ...sides.b, ...typedFigures(field, "b") } }, initStep);
        const line = element.querySelector("[data-worked]");
        if (line) line.textContent = odds ? loc("worked", odds) : loc("workedNone");
        element.querySelector("[data-use-odds]")?.toggleAttribute("disabled", !odds);
        return odds;
      };
      element.addEventListener("input", work);
      element.querySelector("[data-use-odds]")?.addEventListener("click", () => {
        const odds = work();
        if (odds) for (const side of SIDES) put(element, side === "a" ? "oddsA" : "oddsB", odds[side]);
      });
      work();
      for (const side of SIDES) drawSide(element, side, sides, work).catch(console.error);
    },
  });
}

/**
 * The socket of one side's actor.
 * @param {HTMLElement} root
 * @param {"a" | "b"} side
 * @param {{a: Side, b: Side}} sides
 * @param {() => unknown} work works the odds out again
 */
async function drawSide(root, side, sides, work) {
  const box = /** @type {HTMLElement | null} */ (root.querySelector(`[data-side="${side}"]`));
  if (!box) return;
  await drawSocket(box, socketView({ key: `side-${side}`, legend: loc("bout.actor"), icon: "fa-user", hint: loc("bout.dropActor"), uuid: sides[side].uuid, listed: true }), {
    takes: isActor,
    refusal: loc("bout.dropActor"),
    choices: () => game.actors.filter((actor) => ["character", "monster"].includes(actor.type)).map((actor) => ({ uuid: actor.uuid, name: actor.name, img: actor.img })),
    write: async (uuid, doc) => {
      const actor = /** @type {Actor.Stored | null} */ (/** @type {unknown} */ (doc ?? null));
      sides[side] = actor ? fighter(actor) : { uuid, name: "", img: "" };
      if (actor) put(root, side, actor.name);
      if (actor) for (const key of FIGURES) put(root, `${side}.${key}`, sides[side][key]);
      const record = recordOf(actor);
      for (const key of Object.keys(RECORD)) {
        put(root, `${side}.${key}`, record[/** @type {"won"} */ (key)]);
        root.querySelector(`:is(input, select)[name="${side}.${key}"]`)?.toggleAttribute("disabled", !actor);
      }
      work();
      await drawSide(root, side, sides, work);
    },
  });
}

/**
 * Open a place's games, or bring them forward.
 * @param {GamesPlace} place
 */
function openGames(place) {
  const open = foundry.applications.instances.get(`acks-extras-games-${place.id}`);
  if (open?.rendered) open.bringToFront();
  else void new GamesWindow(place).render({ force: true });
}

/** The place sheet's two presses; AppV2 calls each with the sheet as `this`. */
export const GAMES_ACTIONS = {
  /** @this {{actor: GamesPlace}} */
  openGames() {
    openGames(this.actor);
  },
  /** @this {{actor: GamesPlace}} */
  setUpGames() {
    if (game.user.isGM) openGamesSetup(this.actor);
  },
};
