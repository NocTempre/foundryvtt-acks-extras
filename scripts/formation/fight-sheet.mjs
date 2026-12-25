// @ts-check
/* global game, foundry */
/**
 * The window of a fight in the wilds (JJ 281-286): who goes and what they met,
 * the one roll, and what comes of it until Apply writes it to the sheets. A
 * field writes by its own listener and stops the event there, so the sheet's
 * form, which keeps the name, never sees it.
 */
import { automationOn } from "../lib/automations.mjs";
import { BUCKET_ROW_TEMPLATE, BUCKET_TEMPLATE } from "../lib/bucket.mjs";
import { openCoreWindow } from "../lib/core-windows.mjs";
import { bindHeld, bindSockets } from "../lib/document-socket.mjs";
import { creatureOrGroupChoices, isCreatureOrGroup, libraryChoices } from "../lib/library-choices.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { fieldHtml } from "../lib/roll-dialog.mjs";
import { abstractHead } from "../lib/scene-art.mjs";
import { askBoard, asksBoard, rollAction } from "../lib/throw-dialog.mjs";
import { landTyped } from "../lib/typing-kept.mjs";
import { docOf, escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";
import { FIGHT_TYPE, MODULE_ID } from "./constants.mjs";
import { encounterTerrainOf } from "./encounter-terrains.mjs";
import { pressEvasion } from "./evasion-card.mjs";
import { FIGHT_PREFIX, applyFight, diceOf, fightNow, foesFrom, isFight, partyNamed, rollFight, throwHoard, throwLoyalty, throwMagic, throwSplit, writeFight } from "./fight.mjs";
import { lossOf, spoilsOf } from "./fight-logic.mjs";
import { SOCKETS, afterView, footView, forcesView, rollView } from "./fight-view.mjs";
import { foraySet, partiesNow, tablesNow } from "./foray.mjs";
import { signed } from "../lib/frame-model.mjs";
import { travelOf } from "./travel.mjs";
import { platoonsFrom } from "./unit-source.mjs";

/** @typedef {import("./fight.mjs").FightItem} FightItem */
/** @typedef {import("./fight.mjs").FightSystem} FightSystem */
/** @typedef {import("./fight.mjs").Change} Change */
/** @typedef {import("./fight.mjs").Said} Said */
/** @typedef {HTMLInputElement | HTMLSelectElement} Box */
/** @typedef {FightSheet} Sheet */
/** @typedef {import("../lib/document-socket.mjs").Socket} Socket */

const { ItemSheetV2 } = foundry.applications.sheets;
const { HandlebarsApplicationMixin } = foundry.applications.api;
/**
 * What the window reads of its base.
 * @typedef {new (...args: unknown[]) => {
 *   item: FightItem, element: HTMLElement, isEditable: boolean, tabGroups: Record<string, string | null>, render(options?: object): Promise<unknown>, close(): Promise<unknown>,
 *   changeTab(tab: string, group: string, options?: object): void, _prepareContext(options: object): Promise<Record<string, unknown>>, _onRender(context: object, options: object): Promise<void>,
 * }} SheetClass
 */
const SheetBase = /** @type {SheetClass} */ (/** @type {unknown} */ (HandlebarsApplicationMixin(ItemSheetV2)));

const loc = makeLoc(FIGHT_PREFIX);
const FIELD = "[data-fight-field]";
const page = (/** @type {string} */ name) => `modules/${MODULE_ID}/templates/formation/fight-${name}.hbs`;
const FIGURE = page("figure");
const SCALE = `modules/${MODULE_ID}/templates/lib/scale.hbs`;

/* ------------------------- its fields ------------------------- */

/** The fields that hold words, and those a blank stands for a plain number in. */
const WORDS = new Set(["reason", "dice", "prepared"]);
const COUNTED = Object.freeze({ weary: 0, parts: 1, reasonSteps: 0, reasonAdd: 0, count: 0 });

/**
 * What a field says: a tick, words, or a number as it was typed, signed or not; the worked figure typed again is none.
 * @param {Box} box
 * @returns {string | number | boolean | null}
 */
function valueOf(box) {
  const { fightField: field = "", worked = "" } = box.dataset;
  if ("checked" in box && box.type === "checkbox") return box.checked;
  const typed = box.value.trim();
  if (WORDS.has(field)) return typed === worked ? "" : typed;
  if (typed === worked) return null;
  const number = numOrNull(typed.replace("−", "-").replaceAll(/[+,]/gu, ""));
  return number === null ? /** @type {Record<string, number | undefined>} */ (COUNTED)[field] ?? null : Math.trunc(number);
}

/**
 * The change that puts a value on a path of a fight.
 * @param {string} path
 * @param {unknown} value
 * @returns {Change}
 */
const at = (path, value) => /** @type {Change} */ (foundry.utils.expandObject({ [path]: value }));

/**
 * One row of a list with some of its figures changed.
 * @template {{id: string}} Row
 * @param {Row[]} rows
 * @param {string} id
 * @param {object} change
 * @returns {Row[]}
 */
const withRow = (rows, id, change) => rows.map((row) => (row.id === id ? { ...row, ...change } : row));

/**
 * A row's list and its id, from what its control names.
 * @param {string} named `units.<id>`, `foes.<id>` or `result.units.<id>`
 */
function rowOf(named) {
  const parts = named.split(".");
  return { id: parts.pop() ?? "", list: parts.join(".") };
}

/**
 * A change to one row of a fight; `null` takes the row off.
 * @param {string} named
 * @param {object | null} change
 * @returns {(now: FightSystem) => Change}
 */
const rowChange = (named, change) => (now) => {
  const { id, list } = rowOf(named);
  const laid = (/** @type {{id: string}[]} */ rows) => (change ? withRow(rows, id, change) : rows.filter((row) => row.id !== id));
  if (list === "foes") return { foes: /** @type {FightSystem["foes"]} */ (laid(now.foes)) };
  if (list === "units") return { units: /** @type {FightSystem["units"]} */ (laid(now.units)) };
  return { result: { units: /** @type {FightSystem["result"]["units"]} */ (laid(now.result.units)) } };
};

/** The experience a hand gives some of those who fought, null to take the worked figure again. */
const gainsChange = (/** @type {string} */ uuids, /** @type {number | null} */ xp) => (/** @type {FightSystem} */ now) => {
  const said = uuids.split(" ").filter(Boolean);
  return { result: { gains: [...now.result.gains.filter(({ uuid }) => !said.includes(uuid)), ...(xp === null ? [] : said.map((uuid) => ({ uuid, xp })))] } };
};

/** The coin a hand puts on a treasure, and the magic that goes with as much. */
const coinChange = (/** @type {number | null} */ coin) => (/** @type {FightSystem} */ now) => {
  const { result } = now;
  const outcome = { id: result.lost ? "" : result.outcome, name: "", min: null, max: null, share: result.share };
  const { rolls } = spoilsOf(tablesNow(), { outcome, worth: result.worth, level: result.level, lair: now.lair, coin: coin ?? 0 });
  return { result: { coin: coin ?? 0, ...(result.thrown || result.hoard ? {} : { magic: rolls }) } };
};

/**
 * What a field's change writes.
 * @param {Box} box
 * @returns {Change | ((now: FightSystem) => Change)}
 */
function changeOf(box) {
  const { fightField: field = "", row = "", uuids = "" } = box.dataset;
  const value = valueOf(box);
  if (field === "gains") return gainsChange(uuids, /** @type {number | null} */ (value));
  if (field === "result.coin") return coinChange(/** @type {number | null} */ (value));
  return row ? rowChange(row, { [field]: value }) : at(field, value);
}

/* ------------------------- its sockets ------------------------- */

/** Whether a dropped actor is a party that is still in the world. */
const partyOf = (/** @type {object} */ doc) => /** @type {{id: string, name: string, actorId?: string}[]} */ (partiesNow()).find(({ actorId }) => actorId && "id" in doc && actorId === doc.id) ?? null;
const without = (/** @type {string[]} */ list, /** @type {string} */ uuid) => list.filter((held) => held !== uuid);
const having = (/** @type {string[]} */ list, /** @type {string} */ uuid) => [...without(list, uuid), uuid];

/**
 * Take a character along: back from those who stay, or beside the parties.
 * @param {FightSystem} now
 * @param {string} uuid
 * @param {{rear: boolean, known: boolean}} how
 * @returns {Change}
 */
const bring = ({ heroes, out, rear }, uuid, { rear: toRear, known }) => ({ out: without(out, uuid), rear: toRear ? having(rear, uuid) : without(rear, uuid), ...(known ? {} : { heroes: having(heroes, uuid) }) });

/**
 * The sockets of the Forces page and the treasure's.
 * @param {Sheet} sheet
 * @returns {Record<string, Socket>}
 */
function socketsOf(sheet) {
  const { item } = sheet;
  const goers = fightNow(item).goers;
  const people = (/** @type {boolean} */ rear) => ({
    takes: (/** @type {import("../lib/document-socket.mjs").Linked} */ doc) => /** @type {{type?: string}} */ (/** @type {unknown} */ (doc)).type === "character",
    refusal: loc("heroesRefused"),
    choices: () => (rear
      ? goers.filter((goer) => goer.going && !goer.rear).map(({ uuid, name, img }) => ({ uuid, name, img }))
      : libraryChoices("Actor", ({ type, pack }) => type === "character" && pack === null)),
    write: (/** @type {string} */ uuid) => writeFight(item, (now) => bring(now, uuid, { rear, known: goers.some((goer) => goer.uuid === uuid) })),
    remove: (/** @type {number} */ index) => {
      const row = goers.filter((goer) => goer.going && (rear ? goer.rear : !sheet.splits || !goer.rear))[index];
      if (row && rear) return writeFight(item, (now) => ({ rear: without(now.rear, row.uuid) }));
      return row ? writeFight(item, ({ heroes, out }) => ({ heroes: without(heroes, row.uuid), out: row.partyId ? having(out, row.uuid) : out })) : undefined;
    },
  });
  return {
    [SOCKETS.parties]: {
      takes: (doc) => partyOf(doc) !== null,
      refusal: loc("partiesRefused"),
      choices: () => /** @type {{id: string, name: string, actorId?: string}[]} */ (partiesNow()).filter(({ actorId }) => actorId).map(({ name, actorId }) => ({ uuid: `Actor.${actorId}`, name, img: game.actors.get(actorId ?? "")?.img ?? "" })),
      write: (_uuid, doc) => {
        const party = doc ? partyOf(doc) : null;
        return party ? writeFight(item, ({ parties }) => ({ parties: having(parties, party.id) })) : undefined;
      },
      remove: (/** @type {number} */ index) => writeFight(item, ({ parties }) => ({ parties: parties.toSpliced(index, 1) })),
    },
    [SOCKETS.heroes]: people(false),
    [SOCKETS.rear]: people(true),
    [SOCKETS.units]: {
      takes: isCreatureOrGroup, refusal: loc("unitsRefused"), choices: creatureOrGroupChoices,
      write: async (/** @type {string} */ uuid) => {
        const more = await platoonsFrom(uuid);
        await writeFight(item, ({ units }) => ({ units: [...units, ...more] }));
      },
    },
    [SOCKETS.foes]: {
      takes: isCreatureOrGroup, refusal: loc("unitsRefused"), choices: creatureOrGroupChoices,
      write: async (/** @type {string} */ uuid) => {
        const more = await foesFrom(uuid);
        await writeFight(item, ({ foes }) => ({ foes: [...foes, ...more] }));
      },
    },
    [SOCKETS.items]: {
      takes: (/** @type {{documentName?: string, type?: string}} */ doc) => doc.documentName === "Item" && !isFight(doc),
      refusal: loc("itemsRefused"),
      write: (/** @type {string} */ uuid) => writeFight(item, ({ result }) => ({ result: { items: [...result.items, uuid] } })),
      remove: (/** @type {number} */ index) => writeFight(item, ({ result }) => ({ result: { items: result.items.toSpliced(index, 1) } })),
    },
  };
}

/* ------------------------- its boards ------------------------- */

const orBlank = (/** @type {string | null} */ said) => numOrNull((said ?? "").replace("−", "-"));
const outcomesFor = (/** @type {string} */ none) => [{ value: "", label: none }, ...tablesNow().outcomes.map(({ id, name }) => ({ value: id, label: name }))];

/**
 * The board of the roll: its dice and what is added, and what is to come of it where a hand says.
 * @param {FightItem} item
 * @returns {Promise<Said | null>} null when nothing is to be rolled
 */
function askRoll(item) {
  const { modifier } = fightNow(item);
  const rolled = loc("board.rolled");
  return askBoard({
    title: loc("board.title", { name: item.name }),
    content: `<p class="hint">${esc(loc("board.hint", { dice: diceOf(item) }))}</p>${[
      fieldHtml({ name: "modifier", label: loc("modifier"), kind: "text", value: modifier === null ? "" : signed(modifier) }),
      fieldHtml({ name: "outcome", label: loc("result"), kind: "select", value: "", options: outcomesFor(rolled) }),
      fieldHtml({ name: "wounds", label: loc("wounds"), kind: "number", value: "", hint: loc("board.blank") }),
      fieldHtml({ name: "share", label: loc("board.share"), kind: "number", value: "", hint: loc("board.blank") }),
    ].join("")}`,
    read: (said) => ({ modifier: orBlank(said("modifier")), outcome: said("outcome") ?? "", wounds: orBlank(said("wounds")), share: orBlank(said("share")) }),
    save: (/** @type {Said} */ { modifier: kept }) => writeFight(item, { hand: { modifier: kept ?? null } }),
  });
}

/**
 * The board of a result played out or decided another way: with the table imported, one of its results; without it, what it did.
 * @param {FightItem} item
 * @returns {Promise<Said | null>}
 */
function askResult(item) {
  const { result } = item.system;
  const { outcomes } = tablesNow();
  const own = outcomes.length === 0;
  const tick = (/** @type {string} */ name) => fieldHtml({ name, label: loc(`board.${name}`), kind: "checkbox", value: false });
  const fields = own
    ? [fieldHtml({ name: "name", label: loc("result"), kind: "text", value: result.name }), tick("lost"), tick("recovers")]
    : [fieldHtml({ name: "outcome", label: loc("result"), kind: "select", value: result.outcome || (outcomes[0]?.id ?? ""), options: outcomesFor("—").slice(1) })];
  return askBoard({
    title: loc("board.byHandTitle", { name: item.name }),
    content: `<p class="hint">${esc(loc("board.byHandHint"))}</p>${[
      ...fields,
      fieldHtml({ name: "wounds", label: loc("wounds"), kind: "number", value: own ? "0" : "", hint: own ? "" : loc("board.blank") }),
      fieldHtml({ name: "share", label: loc("board.share"), kind: "number", value: "", hint: own ? loc("board.whole") : loc("board.blank") }),
    ].join("")}`,
    read: (said) => ({ byHand: true, outcome: said("outcome") ?? "", name: (said("name") ?? "").trim() || loc("byHand"), lost: said("lost") === "1", recovers: said("recovers") === "1", wounds: orBlank(said("wounds")) ?? (own ? 0 : null), share: orBlank(said("share")) }),
    once: { icon: "fa-solid fa-check", label: loc("board.set") },
    cancel: true,
  });
}

/* ------------------------- its presses ------------------------- */

/**
 * A press of the Judge's, with what is being typed written before it.
 * @param {(sheet: Sheet, event: Event, target: HTMLElement) => unknown} press
 * @returns {(this: Sheet, event: Event, target: HTMLElement) => Promise<void>}
 */
const judge = (press) => async function pressed(event, target) {
  if (!game.user.isGM) return;
  await landTyped({ actor: this.item, element: this.element }, FIELD, (/** @type {Box} */ box) => writeFight(this.item, changeOf(box)));
  await press(this, event, target);
};

const uuidOf = (/** @type {HTMLElement} */ target) => target.dataset["uuid"] ?? "";

/**
 * Settle the fight as said and turn to what came of it.
 * @param {Sheet} sheet
 * @param {Said | null} said
 */
async function settleOn(sheet, said) {
  if (said === null) return;
  if (await rollFight(sheet.item, said)) sheet.changeTab("after", "primary", { force: true });
  else notifyGuidance("warn", loc("notMade"));
}

/** What the evasion of one party reads: the card's own facts where it met them, else where the party stands. */
function evasionFacts(/** @type {FightItem} */ { system: { messageId, foes } }, /** @type {string} */ partyId) {
  const message = /** @type {{flags?: Record<string, {encounter?: {formationId?: string}}>} | undefined} */ (/** @type {unknown} */ (game.messages.get(messageId)));
  const told = message?.flags?.[MODULE_ID]?.encounter;
  if (told?.formationId === partyId) return told;
  return { formationId: partyId, terrain: String(encounterTerrainOf(travelOf(/** @type {never} */ (partyNamed(partyId))))), creature: foes[0]?.name ?? "", creatureUuid: foes[0]?.uuid ?? "" };
}

/**
 * Throw each party's evasion; those who get away leave the fight, and with nobody left it is over.
 * @param {Sheet} sheet
 * @param {Event} event
 */
async function evade({ item }, event) {
  for (const id of item.system.parties.filter(partyNamed)) {
    const away = /** @type {{success?: boolean} | null} */ (await pressEvasion(/** @type {never} */ (evasionFacts(item, id)), event));
    if (!away?.success) continue;
    await writeFight(item, ({ parties, heroes }) => (parties.length === 1 && heroes.length === 0 ? { state: "evaded" } : { parties: without(parties, id) }));
  }
}

/** Mark a wound as thrown for, once the window that throws it is open. */
async function throwWound(/** @type {Sheet} */ { item }, /** @type {string} */ uuid) {
  const actor = /** @type {{isOwner?: boolean} | null} */ (docOf(uuid));
  if (actor && openCoreWindow("mortalWounds", actor)) await writeFight(item, ({ result }) => ({ result: { done: having(result.done, uuid) } }));
}

/** A platoon whose save was thrown by hand and failed wears down as one the module threw for. */
const wearChange = (/** @type {string} */ named) => (/** @type {FightSystem} */ now) => {
  const { id } = rowOf(named);
  const unit = now.units.find((held) => held.id === id);
  if (!unit) return {};
  const { fell, back } = lossOf(unit, now.result.outcome, false, tablesNow().figures);
  return { result: { units: withRow(now.result.units, id, { happened: "worn", fell, back: now.result.recovers ? back : 0 }) } };
};

/** The window. */
export default class FightSheet extends SheetBase {
  /** Whether those in the rear are listed apart, as last drawn. */
  splits = false;
  /** @type {Record<string, Socket>} the results' table as last drawn */
  #table = {};
  /** Draw it again, for a table that was set or taken out. */
  #redraw = () => {
    this.render().catch(console.error);
  };

  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-fight", "acks-extras-win--wide", "acks-extras-win--tall", "acks-extras-least--wide"],
    tag: "form",
    window: { resizable: true, icon: "fa-solid fa-swords" },
    form: { submitOnChange: true, closeOnSubmit: false },
    actions: {
      fightReturn: judge(({ item }, _event, target) => writeFight(item, ({ out }) => ({ out: without(out, uuidOf(target)) }))),
      fightDrop: judge(({ item }, _event, target) => writeFight(item, rowChange(target.dataset["row"] ?? "", null))),
      fightShow: judge(({ item }, _event, target) => writeFight(item, ({ foes }) => {
        const { id } = rowOf(target.dataset["row"] ?? "");
        return { foes: foes.map((foe) => (foe.id === id ? { ...foe, shown: !foe.shown } : foe)) };
      })),
      fightPutBack: judge(({ item }, _event, { dataset: { path = "", uuids = "" } }) => writeFight(item, path === "gains" ? gainsChange(uuids, null) : at(path, WORDS.has(path) ? "" : null))),
      fightShows: judge(({ item }, _event, target) => writeFight(item, { shows: /** @type {FightSystem["shows"]} */ (target.dataset["shows"] ?? "nothing") })),
      fightSplit: judge(async ({ item }) => {
        if (!(await throwSplit(item))) notifyGuidance("warn", loc("notMade"));
      }),
      fightNext: judge((sheet) => {
        sheet.changeTab(automationOn("automateWildernessRoll") ? "roll" : "after", "primary");
      }),
      fightRoll: rollAction(judge(async (sheet, event) => settleOn(sheet, asksBoard(event) ? await askRoll(sheet.item) : {}))),
      fightByHand: judge(async (sheet) => settleOn(sheet, await askResult(sheet.item))),
      fightEvade: rollAction(judge(evade)),
      fightWear: judge(({ item }, _event, target) => writeFight(item, wearChange(target.dataset["row"] ?? ""))),
      fightWound: judge((sheet, _event, target) => throwWound(sheet, uuidOf(target))),
      fightLoyalty: rollAction(judge(({ item }, event, target) => throwLoyalty(item, uuidOf(target), event))),
      fightHoard: judge(async ({ item }) => {
        if (!(await throwHoard(item))) notifyGuidance("warn", loc("noHoard"));
      }),
      fightMagic: judge(async ({ item }) => {
        if (!(await throwMagic(item))) notifyGuidance("warn", loc("noHoard"));
      }),
      fightLater: judge((sheet) => sheet.close()),
      fightApply: judge(({ item }) => applyFight(item)),
    },
  };

  static PARTS = {
    head: { template: `modules/${MODULE_ID}/templates/lib/window-head.hbs` },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    forces: { template: page("forces"), templates: [FIGURE, BUCKET_TEMPLATE, BUCKET_ROW_TEMPLATE], scrollable: [".acks-extras-fight__rows", ".acks-extras-fight__who"] },
    roll: { template: page("roll"), templates: [SCALE], scrollable: [""] },
    after: { template: page("after"), scrollable: [".acks-extras-fight__rows", ".acks-extras-fight__still"] },
    foot: { template: page("foot") },
  };

  static TABS = {
    primary: { tabs: [{ id: "forces", icon: "fa-solid fa-users" }, { id: "roll", icon: "fa-solid fa-dice" }, { id: "after", icon: "fa-solid fa-flag-checkered" }], initial: "forces", labelPrefix: `${FIGHT_PREFIX}.tab` },
  };

  /**
   * @override
   * @param {object} options
   */
  async _prepareContext(options) {
    await foraySet.load();
    const context = await super._prepareContext(options);
    const { item } = this;
    const { isGM } = game.user;
    const judged = isGM && this.isEditable;
    const editable = judged && item.system.state !== "applied";
    const now = fightNow(item);
    const hidden = new Set([...(isGM ? [] : ["roll", "after"]), ...(automationOn("automateWildernessRoll") ? [] : ["roll"])]);
    const roll = isGM ? rollView(item, now, { editable, redraw: this.#redraw }) : null;
    this.#table = roll?.socket ? { [SOCKETS.results]: roll.socket } : {};
    const forces = forcesView(item, now, { editable, judge: isGM });
    this.splits = forces.rear !== null;
    return Object.assign(context, abstractHead(/** @type {never} */ (item)), {
      item, editable, judge: isGM, forces, roll,
      tabs: Object.fromEntries(Object.entries(/** @type {Record<string, object>} */ (context["tabs"])).filter(([id]) => !hidden.has(id))),
      after: isGM ? await afterView(item, editable) : null,
      foot: footView(item, now, { editable: judged, page: this.tabGroups["primary"] ?? "forces" }),
    });
  }

  /**
   * The foot belongs to the open page.
   * @override
   * @param {string} tab
   * @param {string} group
   * @param {object} [options]
   */
  changeTab(tab, group, options) {
    super.changeTab(tab, group, options);
    if (group === "primary") this.render({ parts: ["foot"] }).catch(console.error);
  }

  /**
   * @override
   * @param {object} context
   * @param {object} options
   */
  async _onRender(context, options) {
    await super._onRender(context, options);
    const { units, foes, state } = this.item.system;
    const editable = game.user.isGM && this.isEditable && state !== "applied";
    bindSockets(this.element, socketsOf(this), { editable });
    bindSockets(this.element, this.#table, { editable });
    bindHeld(this.element, [...units.map(({ id }) => `${SOCKETS.unit}${id}`), ...foes.map(({ id }) => `${SOCKETS.foe}${id}`)]);
    if (!editable) return;
    for (const box of /** @type {NodeListOf<Box>} */ (this.element.querySelectorAll(FIELD))) {
      if (box.dataset["wired"]) continue;
      box.dataset["wired"] = "1";
      box.addEventListener("change", (event) => {
        event.stopPropagation();
        writeFight(this.item, changeOf(box)).catch(console.error);
      });
    }
  }
}

/** Register the window as the default for a fight. */
export function registerFightSheet() {
  foundry.documents.collections.Items.registerSheet(MODULE_ID, /** @type {foundry.applications.sheets.ItemSheetV2.AnyConstructor} */ (/** @type {unknown} */ (FightSheet)), {
    types: /** @type {foundry.abstract.Document.ModuleSubType[]} */ (/** @type {unknown} */ ([FIGHT_TYPE])),
    makeDefault: true,
    label: `${FIGHT_PREFIX}.sheetName`,
  });
}

/** How long a burst of changes is let settle, in milliseconds. */
const SETTLE = 50;

/** Redraw the open windows of fights: another fight counts among today's, and the parties and people they list change on their own. */
export const redrawFights = foundry.utils.debounce(() => {
  for (const app of foundry.applications.instances.values()) if (app instanceof FightSheet) app.render().catch(console.error);
}, SETTLE);
