// @ts-check
/* global foundry, game, Hooks */
/**
 * A commander's orders (SKS 6-7): the board that opens on their turn, with the
 * points they have left, their platoons and what an order to each costs, and
 * what the picked one is told to do. The cost and the doing are
 * `skirmish-run.mjs`'s.
 */
import { automated, unswitched } from "../lib/automations.mjs";
import { BUCKET_ROW_TEMPLATE, BUCKET_TEMPLATE } from "../lib/bucket.mjs";
import { bindSockets, socketView } from "../lib/document-socket.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { fieldHtml } from "../lib/roll-dialog.mjs";
import { askBoard, asksBoard, rollAction } from "../lib/throw-dialog.mjs";
import { makeLoc, numOrNull } from "../lib/util.mjs";
import { MODULE_ID, SKIRMISH_PREFIX } from "./constants.mjs";
import { fightOf } from "./fight-of.mjs";
import { SIDES, otherSide, personOf, sideNow, skirmishSet, writePlatoons } from "./skirmish.mjs";
import { workAttack } from "./skirmish-attack.mjs";
import { standing } from "./skirmish-ground.mjs";
import { ACTS, MOVES } from "./skirmish-logic.mjs";
import { pickMark } from "./skirmish-marks.mjs";
import { barredTo, combatOf, commands, costNow, feetOf, giveOrder, kindOf, leaderless, onTurn } from "./skirmish-run.mjs";

/** @typedef {import("./fight.mjs").FightItem} FightItem */
/** @typedef {import("./fight-logic.mjs").Platoon} Platoon */
/** @typedef {import("./skirmish.mjs").SideKey} SideKey */
/** @typedef {import("./skirmish-run.mjs").Order} Order */

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const say = makeLoc(SKIRMISH_PREFIX);
const AGAINST = "skirmish-against";
/** How long a burst of changes is let settle, in milliseconds. */
const SETTLE = 60;
/** The figures of an attack a Judge may put a hand to. */
const STRIKES = Object.freeze(/** @type {const} */ (["front", "second", "on", "bonus", "cleaves", "disorder", "morale"]));

const windowId = (/** @type {FightItem} */ item, /** @type {SideKey} */ side) => `${MODULE_ID}-orders-${item.id}-${side}`;

/** The board of one side's orders. */
class OrdersBoard extends HandlebarsApplicationMixin(ApplicationV2) {
  /** @override */
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-holder", "acks-extras-skirmish-orders", "acks-extras-win--board", "acks-extras-least--page"],
    window: { icon: "fa-solid fa-flag" },
    actions: {
      pickPlatoon: OrdersBoard.#pick("platoon"),
      pickMove: /** @type {never} */ (rollAction(OrdersBoard.#pick("move"))),
      pickAct: /** @type {never} */ (rollAction(OrdersBoard.#pick("act"))),
      giveOrder: /** @type {never} */ (rollAction(/** @type {(this: OrdersBoard, event: Event) => Promise<void>} */ (async function give(event) {
        await this.give(asksBoard(event) && game.user.isGM);
      }))),
    },
  };

  /** @override */
  static PARTS = { orders: { template: `modules/${MODULE_ID}/templates/formation/skirmish-orders.hbs`, templates: [BUCKET_TEMPLATE, BUCKET_ROW_TEMPLATE] } };

  /** @type {FightItem} */
  #item;
  /** @type {SideKey} */
  #side;
  /** What the next order says so far. */
  #said = { platoon: "", move: "march", act: "attack", against: "" };
  /** What a Judge picked over what the rules bar, for the next order only. */
  #over = new Set();
  /** @type {Promise<unknown> | null} the order being carried out, one at a time */
  #giving = null;

  /**
   * @param {FightItem} item
   * @param {SideKey} side
   */
  constructor(item, side) {
    super({ id: windowId(item, side), window: { title: say("ordersOf", { name: sideNow(item.system, side).commander?.name ?? say(`side.${side}`) }) } });
    this.#item = item;
    this.#side = side;
  }

  get fightId() {
    return this.#item.id;
  }

  /**
   * A press that picks one of a set. One the rules bar as the platoon stands is told why, and a Judge's right click picks it all the same.
   * @param {"platoon" | "move" | "act"} what
   * @returns {(this: OrdersBoard, event: Event, target: HTMLElement) => void}
   */
  static #pick(what) {
    return function picked(event, target) {
      const id = target.dataset["id"] ?? "";
      if (target.getAttribute("aria-disabled") === "true") {
        if (!asksBoard(event) || !game.user.isGM) {
          notifyGuidance("info", target.dataset["tooltipText"] ?? "");
          return;
        }
        this.#over.add(id);
      }
      this.#said = { ...this.#said, [what]: id };
      void this.render();
    };
  }

  /** The platoons that may still stand on the map, and the one picked: as it was, or the first with an order to come. */
  #now() {
    const now = sideNow(this.#item.system, this.#side);
    const platoons = now.platoons.filter((unit) => standing(this.#item, unit) > 0);
    const foes = sideNow(this.#item.system, otherSide(this.#side)).platoons.filter((unit) => standing(this.#item, unit) > 0);
    const picked = platoons.find(({ id }) => id === this.#said.platoon) ?? platoons.find(({ ordered }) => !ordered) ?? platoons[0] ?? null;
    const against = [this.#said.against, now.against].find((id) => foes.some((foe) => foe.id === id)) ?? foes[0]?.id ?? "";
    return { now, platoons, foes, picked, against };
  }

  /**
   * The move and the act the next order holds, each as picked where the rules allow it to the platoon, and why the others are barred.
   * @param {Platoon | null} unit
   */
  #told(unit) {
    const over = (/** @type {Record<string, string>} */ barred) => Object.fromEntries(Object.entries(barred).filter(([id]) => !this.#over.has(id)));
    const at = (/** @type {string} */ to) => (unit ? barredTo(this.#item, this.#side, unit, to) : { moves: {}, acts: {} });
    const moves = over(at(this.#said.move).moves);
    const move = moves[this.#said.move] ? "hold" : this.#said.move;
    const acts = over(at(move).acts);
    const act = [this.#said.act, "attack"].find((id) => !acts[id]) ?? "";
    return { moves, acts, move, act };
  }

  /**
   * Why an order cannot be given now, "" where it can.
   * @param {Platoon | null} unit
   * @param {number | null} left
   * @param {string} act
   */
  #lockOf(unit, left, act) {
    if (!unit) return say("lock.none");
    if (leaderless(this.#item, this.#side)) return say("lock.down");
    if (!onTurn(this.#item, this.#side)) return say("lock.turn");
    if (unit.ordered) return say("lock.ordered", { name: unit.name });
    const { cost } = costNow(this.#item, this.#side, unit, act === "cast");
    return left !== null && cost !== null && cost > left ? say("lock.points", { cost: String(cost), left: String(left) }) : "";
  }

  /**
   * @override
   * @returns {Promise<never>}
   */
  async _prepareContext() {
    await skirmishSet.load();
    const { now, platoons, picked, against, foes } = this.#now();
    const told = this.#told(picked);
    const casting = told.act === "cast";
    const feet = picked ? feetOf(this.#item, picked) : {};
    const foe = foes.find(({ id }) => id === against);
    const lock = this.#lockOf(picked, now.left, told.act);
    const all = now.points.value ?? 0;
    return /** @type {never} */ ({
      points: Array.from({ length: all }, (_, at) => ({ on: at < (now.left ?? 0) })),
      left: now.left === null ? say("pointsUnread") : say("pointsLeft", { left: String(now.left), all: String(all) }),
      against: socketView({ key: AGAINST, legend: say("against"), uuid: "", word: foe?.name ?? "", img: personOf(foe?.uuid ?? "")?.img ?? "", hint: say("againstDrop"), listed: true, fillable: false, removable: false }),
      platoons: platoons.map((unit) => {
        const { cost, base, why } = costNow(this.#item, this.#side, unit, casting && unit === picked);
        const lieutenant = personOf(unit.lieutenant)?.name ?? "";
        const reasons = why.map(({ key, value }) => `${key === "lieutenant" ? lieutenant : say(`why.${key}`)}\u{A0}${value < 0 ? "−" : "+"}${Math.abs(value)}`);
        return {
          id: unit.id, name: unit.name, img: personOf(unit.uuid)?.img ?? "icons/svg/mystery-man.svg", on: unit === picked, ordered: unit.ordered, cost: cost ?? "—",
          strength: say("standsOf", { n: String(standing(this.#item, unit)), men: String(unit.men ?? 0) }), why: reasons.length > 0 ? say("why.sum", { base: String(base ?? "—"), parts: reasons.join(", ") }) : say("why.near"),
          point: say(cost === 1 ? "point" : "points_n"),
        };
      }),
      moves: MOVES.map((id) => ({ id, label: say(`move.${id}`), on: told.move === id, barred: Boolean(told.moves[id]), tip: told.moves[id] ? say(`bar.${told.moves[id]}`) : [say(`moveTip.${id}`), typeof feet[id] === "number" && id !== "hold" ? say("upTo", { feet: String(feet[id]) }) : ""].filter(Boolean).join(" ") })),
      acts: ACTS.map((id) => ({ id, label: say(`act.${id}`), on: told.act === id, barred: Boolean(told.acts[id]), tip: say(told.acts[id] ? `bar.${told.acts[id]}` : `actTip.${id}`) })),
      lock, giveTip: lock || say("giveTip"),
    });
  }

  /**
   * @override
   * @param {object} context
   * @param {object} options
   */
  async _onRender(context, options) {
    await super._onRender(/** @type {never} */ (context), /** @type {never} */ (options));
    const { foes, picked } = this.#now();
    pickMark({ fight: this.#item.id, side: this.#side, platoon: picked?.id ?? "" });
    const turnOn = (/** @type {string} */ id) => {
      this.#said = { ...this.#said, against: id };
      return this.render();
    };
    bindSockets(this.element, { [AGAINST]: {
      takes: ({ uuid }) => foes.some((foe) => foe.uuid === uuid), refusal: say("againstRefused"),
      choices: () => foes.map(({ id, name, uuid }) => ({ uuid: id, name, img: personOf(uuid)?.img ?? "" })),
      write: (uuid) => turnOn(foes.find((foe) => foe.id === uuid || foe.uuid === uuid)?.id ?? ""),
    } });
  }

  /** @override */
  _onClose(/** @type {object} */ options) {
    pickMark(null);
    return super._onClose(/** @type {never} */ (options));
  }

  /**
   * Give the order as picked, or with the figures a Judge's board puts over it.
   * @param {boolean} board
   */
  async give(board) {
    if (this.#giving) return;
    const { now, picked, against } = this.#now();
    const { move, act } = this.#told(picked);
    const lock = this.#lockOf(picked, now.left, act);
    if (lock && !board) {
      notifyGuidance("info", lock);
      return;
    }
    if (!picked) return;
    const order = { move, act, platoon: picked.id, against };
    const over = board ? await askOrder(this.#item, this.#side, picked, order) : {};
    if (over === null) return;
    this.#giving = Promise.resolve(giveOrder(this.#item, { ...order, ...over })).then((/** @type {unknown} */ done) => {
      const { ok = true, reason = "" } = /** @type {{ok?: boolean, reason?: string}} */ (done ?? {});
      if (!ok) notifyGuidance("warn", say(`refused.${reason}`));
      this.#said = { ...this.#said, platoon: "", against };
      this.#over.clear();
    }).finally(() => {
      this.#giving = null;
    });
    await this.#giving;
    void this.render();
  }
}

/**
 * The Judge's board over one order: how far it goes and what it costs, and where it attacks the figures it attacks by, which can be kept on the platoon.
 * @param {FightItem} item
 * @param {SideKey} side
 * @param {Platoon} unit
 * @param {Order} order
 * @returns {Promise<Pick<Order, "feet" | "cost" | "strike"> | null>}
 */
function askOrder(item, side, unit, { move, act, against }) {
  const field = (/** @type {string} */ name, /** @type {number | null | undefined} */ value) => fieldHtml({ name, label: say(`board.${name}`), kind: "number", value: String(value ?? "") });
  const attacks = act === "attack" && against !== "";
  const work = attacks ? workAttack(item, { id: unit.id, against, kind: kindOf(item, { id: unit.id, against }) }) : null;
  const strikeOf = (/** @type {(name: string) => string | null} */ said) => Object.fromEntries(STRIKES.map((name) => {
    const typed = numOrNull(said(name) ?? "");
    return [name, typed === (work?.worked[name] ?? null) ? null : typed];
  }));
  return askBoard({
    title: say("board.title", { name: unit.name }),
    content: [
      move === "hold" ? "" : field("feet", feetOf(item, unit)[move]),
      field("cost", costNow(item, side, unit, act === "cast").cost),
      ...(attacks ? [`<p class="hint">${say("board.attack")}</p>`, ...STRIKES.map((name) => field(name, unit.strike[name] ?? work?.worked[name]))] : []),
    ].join(""),
    read: (said) => ({ feet: numOrNull(said("feet") ?? ""), cost: numOrNull(said("cost") ?? ""), ...(attacks ? { strike: strikeOf(said) } : {}) }),
    save: attacks ? async ({ strike }) => {
      await writePlatoons(item, { [unit.id]: { strike: { ...unit.strike, ...strike } } });
    } : null,
  });
}

/* ------------------------- opening it ------------------------- */

/** @returns {OrdersBoard[]} */
const openBoards = () => /** @type {OrdersBoard[]} */ ([...foundry.applications.instances.values()].filter((app) => app instanceof OrdersBoard));

/** The side whose commander has the turn, else the first this seat may order. */
function sideFor(/** @type {FightItem} */ item) {
  const mine = SIDES.filter((side) => commands(item, side));
  return mine.find((side) => onTurn(item, side)) ?? mine[0] ?? null;
}

/**
 * Open the orders of a fight for the side that has the turn, or raise them.
 * @param {FightItem} item
 * @param {SideKey | null} [side]
 */
export async function openOrders(item, side = sideFor(item)) {
  if (!side) return;
  const open = openBoards().find((app) => app.id === windowId(item, side));
  await (open ?? new OrdersBoard(item, side)).render({ force: true });
}

/** Whether a turn is this seat's to order: the commander's own player's, or the Judge's where nobody plays them. */
const seats = (/** @type {FightItem} */ item, /** @type {SideKey} */ side) => {
  const actor = personOf(item.system.skirmish[side].commander);
  if (!actor) return false;
  const players = game.users.filter((user) => user.active && !user.isGM && /** @type {{testUserPermission: (user: unknown, level: string) => boolean}} */ (/** @type {unknown} */ (actor)).testUserPermission(user, "OWNER"));
  return game.user.isGM ? game.user.isActiveGM && players.length === 0 : actor.isOwner;
};

/** Register what opens, redraws and closes the board. */
export function installOrders() {
  const turned = (/** @type {unknown} */ combat) => {
    const item = fightOf(combat);
    if (!item) return;
    for (const side of SIDES) {
      const board = openBoards().find((app) => app.id === windowId(item, side));
      if (onTurn(item, side) && seats(item, side)) openOrders(item, side).catch(console.error);
      else if (board && !game.user.isGM) board.close().catch(console.error);
      else void board?.render();
    }
  };
  Hooks.on("combatTurnChange", automated("automateSkirmishOrders", turned));
  const redraw = foundry.utils.debounce(() => {
    for (const board of openBoards()) void board.render();
  }, SETTLE);
  Hooks.on("updateItem", unswitched((item) => {
    if (openBoards().some((app) => app.fightId === item.id)) redraw();
  }));
  Hooks.on("deleteCombat", unswitched(() => {
    for (const board of openBoards()) {
      const item = /** @type {FightItem | undefined} */ (/** @type {unknown} */ (game.items.get(board.fightId)));
      if (!item || !combatOf(item)) board.close().catch(console.error);
    }
  }));
}
