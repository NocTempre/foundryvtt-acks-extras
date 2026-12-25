// @ts-check
/* global game, foundry, CONST */
/**
 * The gladiator school's window: its fighters with their records, what each
 * rents for and how it stands, the staff and the money, a tab each. The keeper's player
 * presses what a Judge does, but the figures on a board are a Judge's. It draws
 * again with the place and with its fighters (core's `apps`). What it holds is
 * `system.school`, set up in `school-setup.mjs`.
 */
import { LANG_PREFIX, LOCATION_TYPE, MODULE_ID } from "../constants.mjs";
import { fighterAt, recordOf, writeRecord } from "../games/record.mjs";
import { askingPrice, ask, contestTerms, moneyRows, onPayroll, owing, purseLeft } from "../school/acts.mjs";
import { ROLES } from "../school/fields.mjs";
import { WAGES, failsAt, feeOf, hasEarnedOut, kept, shortOf, throwsFate } from "../school/logic.mjs";
import { SCHOOL_LEDGER, act, awaits, isVeteran, markSlain, movesCoin, nowTime, storedSchool, withFighter, writeSchool } from "../school/store.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { drawSocket, socketView } from "../../lib/document-socket.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { ledgerLink, onOpenLedger } from "../../lib/ledger.mjs";
import { spendableGp } from "../../lib/money.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { fieldHtml } from "../../lib/roll-dialog.mjs";
import { askBoard, asksBoard, rollAction } from "../../lib/throw-dialog.mjs";
import { makeLoc, numOrNull } from "../../lib/util.mjs";
import { dateLabel, daysPerWeek, daysUntil, monthsBetween, monthsPerYear, secondsPerDay } from "../../lib/world-time.mjs";
import { settleIn } from "../school/settle-in.mjs";
import { reputeOptions } from "./crowd-boards.mjs";
import { openSchoolSetup } from "./school-setup.mjs";

/** @typedef {import("../school/fields.mjs").School} School */
/** @typedef {import("../school/fields.mjs").SchoolPlace} SchoolPlace */
/** @typedef {import("../school/fields.mjs").Fighter} Fighter */
/** @typedef {import("../school/fields.mjs").Staff} Staff */
/** @typedef {import("../games/fields.mjs").GamesPlace} GamesPlace */
/** @typedef {foundry.applications.api.ApplicationV2.RenderContext} RenderContext */
/** @typedef {foundry.applications.api.ApplicationV2.RenderOptions} RenderOptions */
/** @typedef {(name: string) => string | null} ValueOf */
/** @typedef {{handler: (this: SchoolWindow, event: Event, target: HTMLElement) => Promise<void>, buttons: number[]}} RollPress */

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const SCHOOL_PREFIX = `${LANG_PREFIX}.school`;
const loc = makeLoc(SCHOOL_PREFIX);
const PARTS_FOLDER = `modules/${MODULE_ID}/templates/location`;
/** How many of the newest money rows the window shows; the ledger holds them all. */
const RECENT = 12;
const YEAR = 12;
const once = (/** @type {string} */ key, icon = "fa-check") => ({ icon: `fa-solid ${icon}`, label: loc(key) });

/**
 * Whether a place has a school to open.
 * @param {School} school
 */
const holds = ({ keeper, fighters, staff }) => Boolean(keeper || fighters.length || staff.length);

/**
 * Whether this seat runs a school: a Judge, or whoever holds its keeper.
 * @param {School} school
 */
const runs = ({ keeper }) => game.user.isGM || Boolean(fighterAt(keeper)?.isOwner);

/**
 * What the place's sheet draws of its school for this seat, or null where it draws none.
 * @param {SchoolPlace} place
 */
export function schoolView(place) {
  const school = storedSchool(place);
  return runs(school) ? { held: holds(school), fighters: kept(school.fighters).length } : null;
}

/** @param {number | null} gp */
const orDash = (gp) => (gp === null ? "–" : gpText(gp));

/**
 * How a fighter stands, in words.
 * @param {Fighter} fighter
 */
function standing(fighter) {
  if (awaits(fighter)) return loc("state.booked", { place: fighterAt(fighter.booked.place)?.name ?? "" });
  if (fighter.state !== "training" || fighter.ready === null) return loc(`state.${fighter.state}`);
  const days = daysUntil(fighter.ready);
  return days > 0 ? loc("state.weeksLeft", { n: Math.ceil(days / daysPerWeek()) }) : loc("state.over");
}

/**
 * What a Judge should know of a fighter: too many contests in a year, or a contract fought out.
 * @param {School} school
 * @param {Fighter} fighter
 * @param {{won: number, lost: number}} record
 */
function warnings({ terms }, fighter, record) {
  if (fighter.state !== "ready") return [];
  const now = nowTime();
  const year = fighter.fights.filter((time) => monthsBetween(time, now) < (monthsPerYear() ?? YEAR)).length;
  return [
    ...(terms.fightsYear !== null && year > terms.fightsYear ? [{ text: loc("warn.often", { n: year, most: terms.fightsYear }), tip: loc("warn.oftenTip") }] : []),
    ...(hasEarnedOut(record, terms) ? [{ text: loc("warn.free"), tip: loc("warn.freeTip") }] : []),
  ];
}

/**
 * One fighter as the table draws it.
 * @param {School} school
 * @param {Fighter} fighter
 */
function fighterView(school, fighter) {
  const actor = fighterAt(fighter.uuid);
  const record = recordOf(actor);
  const name = actor?.name ?? (fighter.name || loc("gone"));
  const ready = fighter.state === "ready" && !awaits(fighter);
  return {
    id: fighter.id, uuid: fighter.uuid, img: actor?.img ?? "", held: Boolean(actor),
    name: record.nickname ? loc("nicknamed", { name, nickname: record.nickname }) : name,
    style: fighter.style,
    record: `${record.won} : ${record.lost}`,
    rent: fighter.state === "ready" ? orDash(feeOf(fighter, school.terms, { veteran: isVeteran(fighter.uuid), death: false })) : "",
    standing: standing(fighter),
    warnings: warnings(school, fighter, record),
    ready,
    due: fighter.state === "training" && (game.user.isGM || (fighter.ready ?? 0) <= nowTime()),
  };
}

/**
 * One staff row as the window draws it.
 * @param {School} school
 * @param {Staff} member
 */
function staffView(school, member) {
  const name = fighterAt(member.uuid)?.name ?? member.name;
  const role = member.role === "other" ? (member.note || loc("role.other")) : loc(`role.${member.role}`);
  return { id: member.id, role, count: member.count, name, wage: onPayroll(school)(member) ? loc("payroll") : orDash(member.wage) };
}

/** The window over one place's school. */
export class SchoolWindow extends HandlebarsApplicationMixin(ApplicationV2) {
  /** @override */
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-school", "acks-extras-win--board"],
    window: { icon: "fa-solid fa-hand-fist", resizable: true, controls: [{ icon: "fa-solid fa-gear", label: `${SCHOOL_PREFIX}.setUp`, action: "setUpSchool", visible: () => game.user.isGM }] },
    actions: {
      setUpSchool: SchoolWindow.#setUp,
      takeTrainee: SchoolWindow.#take,
      finishTraining: /** @type {RollPress} */ (rollAction(SchoolWindow.#finish)),
      rentOut: /** @type {RollPress} */ (rollAction(SchoolWindow.#rent)),
      sendToGames: SchoolWindow.#send,
      editFighter: SchoolWindow.#editFighter,
      letGo: SchoolWindow.#letGo,
      addStaff: SchoolWindow.#addStaff,
      editStaff: SchoolWindow.#editStaff,
      dropStaff: SchoolWindow.#dropStaff,
      payMonth: /** @type {RollPress} */ (rollAction(SchoolWindow.#pay)),
      openFighter: SchoolWindow.#openFighter,
      openLedger: onOpenLedger,
    },
  };

  /** @override */
  static PARTS = {
    head: { template: `modules/${MODULE_ID}/templates/lib/window-head.hbs` },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    fighters: { template: `${PARTS_FOLDER}/school-fighters.hbs`, scrollable: [""] },
    staff: { template: `${PARTS_FOLDER}/school-staff.hbs`, scrollable: [""] },
    money: { template: `${PARTS_FOLDER}/school-money.hbs`, templates: [`modules/${MODULE_ID}/templates/lib/ledger-link.hbs`], scrollable: [""] },
    foot: { template: `${PARTS_FOLDER}/school-foot.hbs` },
  };

  /** @override */
  static TABS = {
    primary: {
      tabs: [{ id: "fighters", icon: "fa-solid fa-hand-fist" }, { id: "staff", icon: "fa-solid fa-user-group" }, { id: "money", icon: "fa-solid fa-coins" }],
      initial: "fighters",
      labelPrefix: `${SCHOOL_PREFIX}.tab`,
    },
  };

  /** @type {SchoolPlace} */
  #place;
  /** @type {Set<Actor.Stored>} the fighters this window draws again with */
  #watched = new Set();

  /** @param {SchoolPlace} place */
  constructor(place) {
    super({ id: `acks-extras-school-${place.id}` });
    this.#place = place;
  }

  /** @override */
  get title() {
    return loc("title", { place: this.#place.name });
  }

  /**
   * @override
   * @param {RenderOptions} options
   */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const school = storedSchool(this.#place);
    const master = fighterAt(school.keeper);
    const due = owing(school);
    const owed = due.upkeep + due.wages + due.healer;
    const left = purseLeft(this.#place, school);
    const short = shortOf(school);
    const tabs = this._prepareTabs("primary");
    return Object.assign(context, {
      tabs: short.length > 0 && tabs["staff"] ? { ...tabs, staff: { ...tabs["staff"], icon: "fa-solid fa-triangle-exclamation" } } : tabs,
      judge: game.user.isGM,
      abstract: true,
      headScene: school.art,
      headed: { name: this.title, icon: "fa-solid fa-hand-fist" },
      keeper: master ? loc(movesCoin() ? "keptBy" : "keptByPlain", { name: master.name, gp: gpText(spendableGp(/** @type {never} */ (master))) }) : loc("noKeeper"),
      fighters: school.fighters.map((one) => fighterView(school, one)),
      staff: school.staff.map((one) => staffView(school, one)),
      short: short.map(({ role, have, needed }) => loc("warn.short", { role: loc(`role.${role}`), have, needed })),
      monthly: loc("monthly", { gp: gpText(due.monthly) }),
      noUpkeep: school.terms.upkeep === null,
      left: left === null ? "" : loc("purseLeft", { gp: gpText(left) }),
      money: moneyRows(this.#place, school).slice(-RECENT).toReversed().map(({ time, what, who, gp }) => ({ when: dateLabel(time), what: loc(`money.${what}`), who, gp: gpText(gp) })),
      ledger: ledgerLink(SCHOOL_LEDGER, this.#place.uuid),
      owed: due.months ? loc("payMonths", { n: due.months, gp: gpText(owed) }) : "",
      canSend: school.fighters.some((one) => one.state === "ready" && !awaits(one)),
    });
  }

  /**
   * @override
   * @param {RenderContext} context
   * @param {RenderOptions} options
   */
  async _onRender(context, options) {
    await super._onRender(context, options);
    this.#watch([/** @type {Actor.Stored} */ (/** @type {unknown} */ (this.#place)), ...storedSchool(this.#place).fighters.flatMap(({ uuid }) => fighterAt(uuid) ?? [])]);
  }

  /**
   * @override
   * @param {RenderOptions} options
   */
  _onClose(options) {
    void super._onClose(options);
    this.#watch([]);
  }

  /**
   * Draw again with these documents and no others.
   * @param {Actor.Stored[]} actors
   */
  #watch(actors) {
    for (const actor of this.#watched) Reflect.deleteProperty(actor.apps, this.id);
    this.#watched = new Set(actors);
    for (const actor of actors) /** @type {Record<string, unknown>} */ (actor.apps)[this.id] = this;
  }

  /**
   * The fighter a control stands in.
   * @param {HTMLElement} target
   */
  #fighterOf(target) {
    const id = /** @type {HTMLElement | null} */ (target.closest("[data-fighter]"))?.dataset["fighter"];
    return storedSchool(this.#place).fighters.find((one) => one.id === id) ?? null;
  }

  /**
   * The staff row a control stands in.
   * @param {HTMLElement} target
   */
  #staffOf(target) {
    const id = /** @type {HTMLElement | null} */ (target.closest("[data-staff]"))?.dataset["staff"];
    return storedSchool(this.#place).staff.find((one) => one.id === id) ?? null;
  }

  /** @this {SchoolWindow} */
  static #setUp() {
    if (game.user.isGM) openSchoolSetup(this.#place);
  }

  /**
   * @this {SchoolWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static #openFighter(_event, target) {
    const sheet = /** @type {{render: (options: {force: boolean}) => unknown} | null | undefined} */ (/** @type {unknown} */ (fighterAt(this.#fighterOf(target)?.uuid ?? "")?.sheet));
    sheet?.render({ force: true });
  }

  /** @this {SchoolWindow} */
  static async #take() {
    const said = await askTake(storedSchool(this.#place));
    if (said) await ask(this.#place, "take", said);
  }

  /**
   * @this {SchoolWindow}
   * @param {Event} event
   * @param {HTMLElement} target
   */
  static async #finish(event, target) {
    const fighter = this.#fighterOf(target);
    if (!fighter) return;
    const { terms } = storedSchool(this.#place);
    const throws = movesCoin() && failsAt(terms, fighter.unfit) !== null;
    const asks = game.user.isGM && (asksBoard(event) || !throws);
    const said = asks ? await askPassed(fighter, throws) : {};
    if (said) await ask(this.#place, "finish", { id: fighter.id, ...said });
  }

  /**
   * @this {SchoolWindow}
   * @param {Event} event
   * @param {HTMLElement} target
   */
  static async #rent(event, target) {
    const fighter = this.#fighterOf(target);
    if (!fighter) return;
    const school = storedSchool(this.#place);
    const throws = movesCoin() && throwsFate(school.terms, false);
    const plain = contestTerms(school, fighter, false);
    const asks = asksBoard(event) || (game.user.isGM && (!throws || plain.rent === null));
    const said = asks ? await askRent(this.#place, school, fighter) : {};
    if (said) await ask(this.#place, "rent", { id: fighter.id, seen: fighter.fights.length, ...said });
  }

  /** @this {SchoolWindow} */
  static async #send() {
    const said = await askSend(storedSchool(this.#place));
    if (said) await ask(this.#place, "send", said);
  }

  /**
   * @this {SchoolWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #editFighter(_event, target) {
    const fighter = this.#fighterOf(target);
    const said = fighter && game.user.isGM ? await askFighter(fighter) : null;
    if (!fighter || !said) return;
    const actor = fighterAt(fighter.uuid);
    if (actor) await writeRecord(actor, said.record);
    if (actor && fighter.state === "dead" && said.row.state !== "dead") await markSlain(actor, false);
    await act(this.#place, (school) => writeSchool(this.#place, { fighters: withFighter(school, fighter.id, said.row) }));
  }

  /**
   * @this {SchoolWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #letGo(_event, target) {
    const fighter = this.#fighterOf(target);
    if (!fighter) return;
    const name = fighterAt(fighter.uuid)?.name ?? loc("gone");
    const gp = game.user.isGM && fighter.state !== "dead" ? await askSale(name) : Number(await confirmDelete({ text: loc("letGoAsk", { name }) })) - 1;
    if (gp !== null && gp >= 0) await ask(this.#place, "letGo", { id: fighter.id, gp });
  }

  /** @this {SchoolWindow} */
  static async #addStaff() {
    const school = storedSchool(this.#place);
    const said = await askStaff(school, { id: "", role: "trainer", uuid: "", name: "", count: 1, wage: school.terms.wageTrainer, note: "" });
    if (said) await ask(this.#place, "hire", said);
  }

  /**
   * @this {SchoolWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #editStaff(_event, target) {
    const member = this.#staffOf(target);
    const said = member && game.user.isGM ? await askStaff(storedSchool(this.#place), member) : null;
    if (said) await ask(this.#place, "hire", said);
  }

  /**
   * @this {SchoolWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #dropStaff(_event, target) {
    const member = this.#staffOf(target);
    if (!member) return;
    const { role, name } = staffView(storedSchool(this.#place), member);
    if (await confirmDelete({ text: loc("dismissAsk", { name: name || role }) })) await ask(this.#place, "dismiss", { id: member.id });
  }

  /**
   * @this {SchoolWindow}
   * @param {Event} event
   */
  static async #pay(event) {
    const said = game.user.isGM && (asksBoard(event) || !movesCoin()) ? await askMonth(storedSchool(this.#place)) : {};
    if (said) await ask(this.#place, "pay", said);
  }
}

/**
 * A sum typed on a board, never below zero; null where it is blank.
 * @param {ValueOf} valueOf
 * @param {string} name
 */
function sum(valueOf, name) {
  const typed = numOrNull(valueOf(name));
  return typed === null ? null : Math.max(0, typed);
}

/**
 * What a fighter is let go for.
 * @param {string} name
 * @returns {Promise<number | null>}
 */
const askSale = (name) => askBoard({ title: loc("letGoTitle", { name }), content: fieldHtml({ name: "gp", label: loc("soldFor"), value: "", hint: loc("soldHint") }), read: (valueOf) => sum(valueOf, "gp") ?? 0, once: once("letGo", "fa-person-walking-arrow-right"), cancel: true });

/**
 * @param {HTMLElement} root
 * @param {string} name
 */
const inputOf = (root, name) => /** @type {HTMLInputElement | null} */ (root.querySelector(`[name="${name}"]`));

/**
 * Fill figures again whenever one of the choices they follow changes.
 * @param {HTMLElement} root
 * @param {string[]} choices
 * @param {() => Record<string, number | null>} figures
 */
function follow(root, choices, figures) {
  for (const name of choices) {
    inputOf(root, name)?.addEventListener("change", () => {
      for (const [key, value] of Object.entries(figures())) {
        const input = inputOf(root, key);
        if (input) input.value = String(value ?? "");
      }
    });
  }
}

/** @param {Actor.Stored} actor */
const listed = (actor) => ({ uuid: actor.uuid, name: actor.name, img: actor.img });

/**
 * A socket on a board that takes one actor.
 * @param {HTMLElement} root
 * @param {{legend: string, held: {uuid: string}, choices: () => Actor.Stored[], took?: (actor: Actor.Stored | null) => void}} how
 * @returns {Promise<void>}
 */
async function actorSocket(root, how) {
  const box = /** @type {HTMLElement | null} */ (root.querySelector("[data-actor]"));
  if (!box) return;
  const { legend, held, choices, took } = how;
  await drawSocket(box, socketView({ key: "school-actor", legend, icon: "fa-user", hint: loc("dropActor"), uuid: held.uuid, listed: true }), {
    takes: (/** @type {{documentName?: string, type?: string}} */ doc) => doc.documentName === "Actor" && ["character", "monster"].includes(doc.type ?? ""),
    refusal: loc("dropActor"),
    choices: () => choices().map(listed),
    write: async (uuid) => {
      held.uuid = uuid;
      took?.(fighterAt(uuid));
      await actorSocket(root, how);
    },
  });
}

/** The world's actors who may fight, that this seat holds. */
const people = () => game.actors.filter((actor) => ["character", "monster"].includes(actor.type) && actor.isOwner);

/**
 * Who is taken in, and for how much.
 * @param {School} school
 * @returns {Promise<import("../school/acts.mjs").Taking | null>}
 */
function askTake(school) {
  const judge = game.user.isGM;
  const held = { uuid: "" };
  const price = (/** @type {boolean} */ trained) => askingPrice(school, trained);
  return askBoard({
    title: loc("takeTitle"),
    content: [
      fieldHtml({ name: "name", kind: "text", label: loc("name"), value: "", hint: loc("nameHint") }),
      "<div data-actor></div>",
      fieldHtml({ name: "style", kind: "text", label: loc("style"), value: "", hint: loc("styleHint") }),
      fieldHtml({ name: "trained", kind: "checkbox", label: loc("trained"), value: false }),
      ...(judge ? [
        fieldHtml({ name: "unfit", kind: "checkbox", label: loc("unfit"), value: false, hint: loc("unfitHint") }),
        fieldHtml({ name: "months", label: loc("months"), value: school.terms.months ?? "" }),
        fieldHtml({ name: "gp", label: loc("price"), value: price(false) ?? "" }),
      ] : [`<p>${loc("priceIs", { untrained: orDash(price(false)), trained: orDash(price(true)) })}</p>`]),
    ].join(""),
    read: (valueOf) => ({ actorUuid: held.uuid, name: valueOf("name") ?? "", style: valueOf("style") ?? "", trained: Boolean(valueOf("trained")), unfit: Boolean(valueOf("unfit")), months: sum(valueOf, "months"), ...(judge ? { gp: sum(valueOf, "gp") ?? 0 } : {}) }),
    once: once("takeIn", "fa-plus"),
    cancel: true,
    render: (_event, { element }) => {
      follow(element, ["trained"], () => ({ gp: price(Boolean(inputOf(element, "trained")?.checked)) }));
      void actorSocket(element, { legend: loc("actor"), held, choices: people, took: (actor) => {
        const input = inputOf(element, "name");
        if (input && actor) input.value = actor.name;
      } });
    },
  });
}

/**
 * How a training ended.
 * @param {Fighter} fighter
 * @param {boolean} throws whether the dice may say
 * @returns {Promise<{passed?: boolean} | null>}
 */
function askPassed(fighter, throws) {
  const name = fighterAt(fighter.uuid)?.name ?? "";
  const options = [...(throws ? [{ value: "", label: loc("byDice") }] : []), { value: "yes", label: loc("passed") }, { value: "no", label: loc("failed") }];
  return askBoard({
    title: loc("finishTitle", { name }),
    content: fieldHtml({ name: "passed", kind: "select", label: loc("result"), value: options[0]?.value ?? "", options }),
    read: (valueOf) => (valueOf("passed") ? { passed: valueOf("passed") === "yes" } : {}),
    ...(throws ? {} : { once: once("keep") }),
  });
}

/**
 * The fields of a contest's coin, for a Judge; a line that says it, for another seat.
 * @param {{rent: number | null, prize: number | null}} terms
 */
const coinFields = ({ rent, prize }) => (game.user.isGM
  ? [fieldHtml({ name: "rent", label: loc("rent"), value: rent ?? "" }), fieldHtml({ name: "prize", label: loc("prize"), value: prize ?? "", hint: loc("prizeHint") })]
  : [`<p>${loc("coinIs", { rent: orDash(rent), prize: orDash(prize) })}</p>`]);

/**
 * What one contest is rented at, and how it went where a Judge says so.
 * @param {SchoolPlace} place
 * @param {School} school
 * @param {Fighter} fighter
 * @returns {Promise<Omit<import("../school/acts.mjs").Renting, "id"> | null>}
 */
function askRent(place, school, fighter) {
  const judge = game.user.isGM;
  const throws = (/** @type {boolean} */ death) => movesCoin() && throwsFate(school.terms, death);
  const fates = [...(throws(false) || throws(true) ? [{ value: "", label: loc("byDice") }] : []), ...["won", "lost", "slain"].map((fate) => ({ value: fate, label: loc(`fateWord.${fate}`) }))];
  return askBoard({
    title: loc("rentTitle", { name: fighterAt(fighter.uuid)?.name ?? "" }),
    content: [
      fieldHtml({ name: "death", kind: "checkbox", label: loc("toTheDeath"), value: false }),
      ...coinFields(contestTerms(school, fighter, false)),
      ...(judge ? [fieldHtml({ name: "fate", kind: "select", label: loc("result"), value: fates[0]?.value ?? "", options: fates })] : []),
    ].join(""),
    read: (valueOf) => ({ death: Boolean(valueOf("death")), ...(judge ? { rent: sum(valueOf, "rent"), prize: sum(valueOf, "prize"), fate: valueOf("fate") ?? "" } : {}) }),
    render: (_event, { element }) => {
      follow(element, ["death"], () => contestTerms(school, fighter, Boolean(inputOf(element, "death")?.checked)));
    },
    // What is kept is the fighter's own price for a contest that is not to the death.
    save: judge ? async ({ death, rent, prize }) => {
      if (death) notifyGuidance("info", loc("saveNotDeath"));
      else await act(place, (now) => writeSchool(place, { fighters: withFighter(now, fighter.id, { rent: rent ?? null, prize: prize ?? null }) }));
    } : null,
  });
}

/** The places whose games this seat may see, one choice for each way a contest there ends. */
const rings = () => game.actors.filter((actor) => String(actor.type) === LOCATION_TYPE && actor.testUserPermission(/** @type {never} */ (game.user), CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER)).flatMap((actor) => {
  const place = /** @type {GamesPlace} */ (/** @type {unknown} */ (actor));
  const { heading, lists, card } = place.system.games;
  if (!heading && lists.length === 0 && card.length === 0) return [];
  return lists.length > 0 ? lists.map((list) => ({ at: place.uuid, listId: list.id, label: loc("ring", { place: place.name, list: list.name }) })) : [{ at: place.uuid, listId: "", label: place.name }];
});

/**
 * Who is sent to whose games.
 * @param {School} school
 * @returns {Promise<import("../school/acts.mjs").Sending | null>}
 */
async function askSend(school) {
  const ready = school.fighters.filter((one) => one.state === "ready" && !awaits(one));
  const [first] = ready;
  const open = rings();
  if (!first) return null;
  if (open.length === 0) {
    notifyGuidance("warn", loc("noGames"));
    return null;
  }
  const terms = (/** @type {string | null | undefined} */ id, /** @type {boolean} */ death) => contestTerms(school, ready.find((one) => one.id === id) ?? first, death);
  return askBoard({
    title: loc("sendTitle"),
    content: [
      fieldHtml({ name: "id", kind: "select", label: loc("fighter"), value: first.id, options: ready.map((one) => ({ value: one.id, uuid: one.uuid, label: fighterAt(one.uuid)?.name ?? "" })) }),
      fieldHtml({ name: "ring", kind: "select", label: loc("games"), value: "0", options: open.map(({ label }, i) => ({ value: String(i), label })) }),
      fieldHtml({ name: "foe", kind: "text", label: loc("foe"), value: "", hint: loc("foeHint") }),
      fieldHtml({ name: "death", kind: "checkbox", label: loc("toTheDeath"), value: false, hint: loc("deathHint") }),
      ...coinFields(terms(first.id, false)),
    ].join(""),
    read: (valueOf) => {
      const { at = "", listId = "" } = open[Number(valueOf("ring"))] ?? {};
      return { id: valueOf("id") ?? "", at, listId, foe: valueOf("foe") ?? "", death: Boolean(valueOf("death")), ...(game.user.isGM ? { rent: sum(valueOf, "rent"), prize: sum(valueOf, "prize") } : {}) };
    },
    once: once("send", "fa-hand-fist"),
    cancel: true,
    render: (_event, { element }) => {
      follow(element, ["id", "death"], () => terms(inputOf(element, "id")?.value, Boolean(inputOf(element, "death")?.checked)));
    },
  });
}

/**
 * The world time so many days from now, or null for none said.
 * @param {number | null} days
 */
const endIn = (days) => (days === null ? null : nowTime() + days * secondsPerDay());

/**
 * A fighter's row and record, by hand.
 * @param {Fighter} fighter
 * @returns {Promise<{record: import("../games/record.mjs").RingRecord, row: Partial<Fighter>} | null>}
 */
function askFighter(fighter) {
  const actor = fighterAt(fighter.uuid);
  const record = recordOf(actor);
  const days = fighter.ready === null ? null : Math.max(0, daysUntil(fighter.ready));
  const count = (/** @type {ValueOf} */ valueOf, /** @type {string} */ name) => Math.round(sum(valueOf, name) ?? 0);
  return askBoard({
    title: actor?.name ?? loc("gone"),
    content: [
      fieldHtml({ name: "nickname", kind: "text", label: loc("nickname"), value: record.nickname }),
      fieldHtml({ name: "repute", kind: "select", label: game.i18n.localize(`${LANG_PREFIX}.games.repute`), value: record.repute, options: reputeOptions() }),
      fieldHtml({ name: "won", label: loc("won"), value: record.won }),
      fieldHtml({ name: "lost", label: loc("lost"), value: record.lost }),
      fieldHtml({ name: "style", kind: "text", label: loc("style"), value: fighter.style }),
      fieldHtml({ name: "state", kind: "select", label: loc("col.state"), value: fighter.state, options: ["training", "ready", "out", "dead"].map((state) => ({ value: state, label: loc(`state.${state}`) })) }),
      fieldHtml({ name: "days", label: loc("daysLeft"), value: days ?? "", hint: loc("daysLeftHint") }),
      fieldHtml({ name: "unfit", kind: "checkbox", label: loc("unfit"), value: fighter.unfit, hint: loc("unfitHint") }),
      fieldHtml({ name: "worth", label: loc("worth"), value: fighter.worth ?? "", hint: loc("ownHint") }),
      fieldHtml({ name: "rent", label: loc("rent"), value: fighter.rent ?? "", hint: loc("ownHint") }),
      fieldHtml({ name: "prize", label: loc("prize"), value: fighter.prize ?? "", hint: loc("ownHint") }),
    ].join(""),
    read: (valueOf) => {
      const left = sum(valueOf, "days");
      return {
        record: { nickname: (valueOf("nickname") ?? "").trim(), repute: valueOf("repute") ?? "", won: count(valueOf, "won"), lost: count(valueOf, "lost") },
        row: /** @type {Partial<Fighter>} */ ({
          style: (valueOf("style") ?? "").trim(), state: valueOf("state") ?? fighter.state, unfit: Boolean(valueOf("unfit")),
          // Days nobody changed keep the hour the training ends at.
          ready: left === days ? fighter.ready : endIn(left),
          worth: sum(valueOf, "worth"), rent: sum(valueOf, "rent"), prize: sum(valueOf, "prize"),
        }),
      };
    },
    once: once("keep"),
    cancel: true,
  });
}

/**
 * Somebody of the staff.
 * @param {School} school
 * @param {Staff} member
 * @returns {Promise<Staff | null>}
 */
function askStaff(school, member) {
  const judge = game.user.isGM;
  const held = { uuid: member.uuid };
  const wageOf = (/** @type {string | null | undefined} */ role) => school.terms[/** @type {"wageTrainer"} */ (WAGES[/** @type {"trainer"} */ (role)])] ?? null;
  return askBoard({
    title: loc("staffTitle"),
    content: [
      fieldHtml({ name: "role", kind: "select", label: loc("roleLabel"), value: member.role, options: ROLES.map((role) => ({ value: role, label: loc(`role.${role}`) })) }),
      fieldHtml({ name: "name", kind: "text", label: loc("name"), value: member.name }),
      "<div data-actor></div>",
      `<p class="hint">${loc("hirelingHint")}</p>`,
      fieldHtml({ name: "count", label: loc("count"), value: member.count }),
      ...(judge ? [fieldHtml({ name: "wage", label: loc("wage"), value: member.wage ?? "", hint: loc("wageHint") })] : []),
      fieldHtml({ name: "note", kind: "text", label: loc("note"), value: member.note }),
    ].join(""),
    read: (valueOf) => ({ id: member.id, role: valueOf("role") ?? "trainer", uuid: held.uuid, name: (valueOf("name") ?? "").trim(), count: Math.max(1, Math.round(sum(valueOf, "count") ?? 1)), wage: sum(valueOf, "wage"), note: (valueOf("note") ?? "").trim() }),
    once: once("keep"),
    cancel: true,
    render: (_event, { element }) => {
      follow(element, ["role"], () => ({ wage: wageOf(inputOf(element, "role")?.value) }));
      void actorSocket(element, { legend: loc("hireling"), held, choices: people });
    },
  });
}

/**
 * What the months owed cost, part by part.
 * @param {School} school
 * @returns {Promise<import("../school/acts.mjs").Month | null>}
 */
function askMonth(school) {
  const due = owing(school);
  const parts = /** @type {const} */ (["upkeep", "wages", "healer"]);
  return askBoard({
    title: loc("payTitle", { n: due.months }),
    content: `<p>${loc("payFrom", { fighters: kept(school.fighters).length, gp: gpText(due.monthly) })}</p>${parts.map((key) => fieldHtml({ name: key, label: loc(`money.${key}`), value: due[key] })).join("")}`,
    read: (valueOf) => Object.fromEntries(parts.map((key) => [key, sum(valueOf, key) ?? 0])),
    once: once("pay", "fa-coins"),
    cancel: true,
  });
}

/**
 * Open a place's school, or bring it forward.
 * @param {SchoolPlace} place
 */
export function openSchool(place) {
  const open = foundry.applications.instances.get(`acks-extras-school-${place.id}`);
  if (open?.rendered) open.bringToFront();
  else {
    void new SchoolWindow(place).render({ force: true });
    settleIn(place).catch(console.error);
  }
}

/** The place sheet's two presses; AppV2 calls each with the sheet as `this`. */
export const SCHOOL_ACTIONS = {
  /** @this {{actor: SchoolPlace}} */
  openSchool() {
    openSchool(this.actor);
  },
  /** @this {{actor: SchoolPlace}} */
  setUpSchool() {
    if (game.user.isGM) openSchoolSetup(this.actor);
  },
};
