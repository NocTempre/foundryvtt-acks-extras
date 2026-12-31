// @ts-check
/* global game, foundry */
/**
 * The window of a fight in the wilds (JJ 281-286): who goes and what they met,
 * the one roll or the skirmish (SKS 2-8), and what comes of it until Apply writes it to the sheets. A
 * field writes by its own listener and stops the event there, so the sheet's
 * form, which keeps the name, never sees it.
 */
import { automationOn } from "../lib/automations.mjs";
import { BUCKET_ROW_TEMPLATE, BUCKET_TEMPLATE } from "../lib/bucket.mjs";
import { openCoreWindow } from "../lib/core-windows.mjs";
import { throwsAsDamage } from "../lib/dice-parts.mjs";
import { bindHeld, bindSockets } from "../lib/document-socket.mjs";
import { creatureOrGroupChoices, isCreatureOrGroup, libraryChoices } from "../lib/library-choices.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { isLocation } from "../lib/place-kind.mjs";
import { abstractHead } from "../lib/scene-art.mjs";
import { asksBoard, rollAction } from "../lib/throw-dialog.mjs";
import { landTyped } from "../lib/typing-kept.mjs";
import { docOf, makeLoc, numOrNull } from "../lib/util.mjs";
import { FIGHT_TYPE, MODULE_ID } from "./constants.mjs";
import { chasedHeads } from "./encounter-card.mjs";
import { encounterTerrainOf } from "../lib/encounter-terrains.mjs";
import { pressEvasion } from "./evasion-card.mjs";
import { FIGHT_PREFIX, applyFight, fightNow, foesFrom, isFight, partyNamed, rollFight, throwHoard, throwLoyalty, throwMagic, throwSplit, writeFight } from "./fight.mjs";
import { lossOf, spoilsOf } from "./fight-logic.mjs";
import { askFormation, askResult, askRoll, bandsAt, metBy } from "./fight-boards.mjs";
import { figuresView, forcesView, goersShown, setFree, sideSockets } from "./fight-forces.mjs";
import { SOCKETS, afterView, footView, rollView } from "./fight-view.mjs";
import { foraySet, partiesNow, tablesNow } from "./foray.mjs";
import { travelOf } from "./travel-state.mjs";
import { formationSets } from "./rules.mjs";
import { skirmishSet } from "./skirmish.mjs";
import { openOrders } from "./skirmish-orders.mjs";
import { clearSkirmish, finishSkirmish, keepBands, lossesOf, startSkirmish, underWay } from "./skirmish-run.mjs";
import { bandsFrom, platoonsFrom } from "./unit-source.mjs";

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
 *   changeTab(tab: string, group: string, options?: object): void, _prepareContext(options: object): Promise<Record<string, unknown>>, _onRender(context: object, options: object): Promise<void>, _configureRenderParts(options: object): Record<string, object>, _onFirstRender(context: object, options: object): Promise<void>,
 * }} SheetClass
 */
const SheetBase = /** @type {SheetClass} */ (/** @type {unknown} */ (HandlebarsApplicationMixin(ItemSheetV2)));

const loc = makeLoc(FIGHT_PREFIX);
const FIELD = "[data-fight-field]";
const page = (/** @type {string} */ name) => `modules/${MODULE_ID}/templates/formation/fight-${name}.hbs`;
const FIGURE = page("figure");
const SCALE = `modules/${MODULE_ID}/templates/lib/scale.hbs`;

/** The pages only a Judge is sent. */
const JUDGES = ["figures", "roll", "after"];

/* ------------------------- its fields ------------------------- */

/** The fields that hold words, and those a blank stands for a plain number in. */
const WORDS = new Set(["reason", "dice", "prepared"]);
const COUNTED = Object.freeze({ weary: 0, parts: 1, reasonSteps: 0, reasonAdd: 0, count: 0 });
/** The fields that may hold part of a whole: a battle rating comes in halves (JJ 284). */
const BROKEN = new Set(["br"]);
/** The fields that may hold less than nothing. */
const SIGNED = /^(?:reason|skirmish\.\w+\.strategic|hand\.(?!strength|level|xpTotal))/u;

/**
 * What a field says: a tick, words, or a number as it was typed, signed or not; the worked figure typed again is none.
 * Undefined for what the field cannot hold.
 * @param {Box} box
 * @returns {string | number | boolean | null | undefined}
 */
function valueOf(box) {
  const { fightField: field = "", worked = "" } = box.dataset;
  if ("checked" in box && box.type === "checkbox") return box.checked;
  const typed = box.value.trim();
  if (field === "dice" && typed && !throwsAsDamage(typed)) return undefined;
  if (WORDS.has(field)) return typed === worked ? "" : typed;
  if (typed === worked) return null;
  const number = numOrNull(typed.replace("−", "-").replaceAll(/[+,]/gu, ""));
  if (typed && (number === null || (number < 0 && !SIGNED.test(field)))) return undefined;
  if (number === null) return /** @type {Record<string, number | undefined>} */ (COUNTED)[field] ?? null;
  return BROKEN.has(field) ? number : Math.trunc(number);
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
 * @param {string} named `units.<id>`, `bands.<id>`, `foes.<id>` or `result.units.<id>`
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
  if (list === "bands") return metBy(now, /** @type {FightSystem["bands"]} */ (laid(now.bands)));
  if (list === "foes") {
    const foes = /** @type {FightSystem["foes"]} */ (laid(now.foes));
    const count = foes.find((foe) => foe.id === id)?.count;
    if (count === undefined) return { foes, bands: now.bands.filter(({ foeId }) => foeId !== id) };
    return change && "count" in change ? { foes, bands: bandsAt(now, id, count) } : { foes };
  }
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
 * What a field's change writes, null for one it cannot hold.
 * @param {Box} box
 * @returns {Change | ((now: FightSystem) => Change) | null}
 */
function changeOf(box) {
  const { fightField: field = "", row = "", uuids = "" } = box.dataset;
  const value = valueOf(box);
  if (value === undefined) return null;
  if (field === "gains") return gainsChange(uuids, /** @type {number | null} */ (value));
  if (field === "result.coin") return coinChange(/** @type {number | null} */ (value));
  return row ? rowChange(row, { [field]: value }) : at(field, value);
}

/**
 * Write what a field says; one that says nothing it can hold shows the figure that stands again.
 * @param {FightItem} item
 * @param {Box} box
 */
async function keepField(item, box) {
  const change = changeOf(box);
  if (change) await writeFight(item, change);
  else if ("defaultValue" in box) box.value = box.defaultValue;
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
  const stands = fightNow(item);
  const { goers } = stands;
  const shown = goersShown(item.system, stands);
  const people = (/** @type {boolean} */ rear) => ({
    takes: (/** @type {import("../lib/document-socket.mjs").Linked} */ doc) => /** @type {{type?: string}} */ (/** @type {unknown} */ (doc)).type === "character",
    refusal: loc("heroesRefused"),
    choices: () => (rear
      ? goers.filter((goer) => goer.going && !goer.rear).map(({ uuid, name, img }) => ({ uuid, name, img }))
      : libraryChoices("Actor", ({ type, pack }) => type === "character" && pack === null)),
    write: (/** @type {string} */ uuid) => writeFight(item, (now) => ({ ...setFree(now, uuid), ...bring(now, uuid, { rear, known: goers.some((goer) => goer.uuid === uuid) }) })),
    remove: (/** @type {number} */ index) => {
      const row = shown[rear ? "rear" : "heroes"][index];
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
    [SOCKETS.place]: {
      takes: (doc) => isLocation(/** @type {never} */ (doc)), refusal: loc("placeRefused"), choices: () => libraryChoices("Actor", ({ type, pack }) => type === `${MODULE_ID}.location` && pack === null),
      write: (/** @type {string} */ uuid) => writeFight(item, { placeUuid: uuid }),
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
        const platoons = await bandsFrom(more);
        await writeFight(item, ({ foes, bands }) => ({ foes: [...foes, ...more], bands: [...bands, ...platoons] }));
      },
    },
    [SOCKETS.items]: {
      takes: (/** @type {{documentName?: string, type?: string}} */ doc) => doc.documentName === "Item" && !isFight(doc),
      refusal: loc("itemsRefused"),
      write: (/** @type {string} */ uuid) => writeFight(item, ({ result }) => ({ result: { items: [...result.items, uuid] } })),
      remove: (/** @type {number} */ index) => writeFight(item, ({ result }) => ({ result: { items: result.items.toSpliced(index, 1) } })),
    },
    ...sideSockets(item),
  };
}

/* ------------------------- its presses ------------------------- */

/**
 * A press of the Judge's, with what is being typed written before it.
 * @param {(sheet: Sheet, event: Event, target: HTMLElement) => unknown} press
 * @returns {(this: Sheet, event: Event, target: HTMLElement) => Promise<void>}
 */
const judge = (press) => async function pressed(event, target) {
  if (!game.user.isGM) return;
  await landTyped({ actor: this.item, element: this.element }, FIELD, (/** @type {Box} */ box) => keepField(this.item, box));
  await press(this, event, target);
};

/** The presses under way, by the fight and what they do. */
const busy = new Set();

/**
 * A press that throws, makes or pays something: while the first is under way, a second does nothing.
 * @param {string} name
 * @param {(sheet: Sheet, event: Event, target: HTMLElement) => unknown} press
 */
const once = (name, press) => judge(async (sheet, event, target) => {
  const key = `${sheet.item.uuid}.${name}`;
  if (busy.has(key)) return;
  busy.add(key);
  try {
    await press(sheet, event, target);
  } finally {
    busy.delete(key);
  }
});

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
function evasionFacts(/** @type {FightItem} */ { system: { messageId, foes, parties, heroes, out, units } }, /** @type {string} */ partyId) {
  // The platoons run with a party that is the whole expedition; with others there, they stay with those who stand.
  const partySize = chasedHeads(/** @type {never} */ (partyNamed(partyId)), { behind: out, troops: parties.length === 1 && heroes.length === 0 ? units : [] });
  const message = /** @type {{flags?: Record<string, {encounter?: {formationId?: string}}>} | undefined} */ (/** @type {unknown} */ (game.messages.get(messageId)));
  const told = message?.flags?.[MODULE_ID]?.encounter;
  if (told?.formationId === partyId) return { ...told, partySize };
  return { formationId: partyId, partySize, terrain: String(encounterTerrainOf(travelOf(/** @type {never} */ (partyNamed(partyId))))), creature: foes[0]?.name ?? "", creatureUuid: foes[0]?.uuid ?? "" };
}

/**
 * Throw each party's evasion; those who get away leave the fight, and with nobody left it is over.
 * @param {Sheet} sheet
 * @param {Event} event
 */
async function evade({ item }, event) {
  await formationSets["evasion"]?.load();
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
      fightSplit: once("split", async ({ item }) => {
        if (!(await throwSplit(item))) notifyGuidance("warn", loc("notMade"));
      }),
      fightNext: judge((sheet) => {
        sheet.changeTab(automationOn("automateWildernessRoll") ? "roll" : "after", "primary");
      }),
      fightScale: judge(({ item }, _event, { dataset: { step = "" } }) => writeFight(item, ({ skirmish }) => ({ skirmish: { ...skirmish, scale: /** @type {FightSystem["skirmish"]["scale"]} */ (skirmish.scale === step ? "" : step) } }))),
      fightFormation: judge(({ item }, _event, target) => askFormation(item, target.dataset["row"] ?? "")),
      fightSkirmish: once("skirmish", ({ item }) => startSkirmish(item)),
      fightOrders: judge(({ item }) => openOrders(item)),
      fightClear: judge(({ item }) => clearSkirmish(item)),
      fightFinish: once("finish", async (sheet) => {
        const said = await askResult(sheet.item, lossesOf(sheet.item));
        if (said && (await finishSkirmish(sheet.item, said))) sheet.changeTab("after", "primary", { force: true });
      }),
      fightRoll: rollAction(once("roll", async (sheet, event) => settleOn(sheet, asksBoard(event) ? await askRoll(sheet.item) : {}))),
      fightByHand: judge(async (sheet) => settleOn(sheet, await askResult(sheet.item))),
      fightEvade: rollAction(once("evade", evade)),
      fightWear: judge(({ item }, _event, target) => writeFight(item, wearChange(target.dataset["row"] ?? ""))),
      fightWound: judge((sheet, _event, target) => throwWound(sheet, uuidOf(target))),
      fightLoyalty: rollAction(once("loyalty", ({ item }, event, target) => throwLoyalty(item, uuidOf(target), event))),
      fightHoard: once("hoard", async ({ item }) => {
        if (!(await throwHoard(item))) notifyGuidance("warn", loc("noHoard"));
      }),
      fightMagic: once("magic", async ({ item }) => {
        if (!(await throwMagic(item))) notifyGuidance("warn", loc("noHoard"));
      }),
      fightLater: judge((sheet) => sheet.close()),
      fightApply: once("apply", ({ item }) => applyFight(item)),
    },
  };

  static PARTS = {
    head: { template: `modules/${MODULE_ID}/templates/lib/window-head.hbs` },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    forces: { template: page("forces"), templates: [FIGURE, SCALE, page("side"), BUCKET_TEMPLATE, BUCKET_ROW_TEMPLATE], scrollable: [".acks-extras-fight__rows"] },
    heroes: { template: page("heroes"), templates: [BUCKET_TEMPLATE, BUCKET_ROW_TEMPLATE], scrollable: [".acks-extras-fight__who"] },
    figures: { template: page("figures"), templates: [FIGURE, page("rated"), BUCKET_TEMPLATE, BUCKET_ROW_TEMPLATE], scrollable: [".acks-extras-fight__rows"] },
    roll: { template: page("roll"), templates: [SCALE], scrollable: [""] },
    after: { template: page("after"), scrollable: [".acks-extras-fight__rows", ".acks-extras-fight__still"] },
    foot: { template: page("foot") },
  };

  static TABS = {
    primary: { tabs: [{ id: "forces", icon: "fa-solid fa-users" }, { id: "heroes", icon: "fa-solid fa-user" }, { id: "figures", icon: "fa-solid fa-chart-simple" }, { id: "roll", icon: "fa-solid fa-dice" }, { id: "after", icon: "fa-solid fa-flag-checkered" }], initial: "forces", labelPrefix: `${FIGHT_PREFIX}.tab` },
  };

  /**
   * @override
   * @param {object} options
   */
  _configureRenderParts(options) {
    const parts = super._configureRenderParts(options);
    if (!game.user.isGM) for (const id of JUDGES) Reflect.deleteProperty(parts, id);
    return parts;
  }

  /**
   * @override
   * @param {object} options
   */
  async _prepareContext(options) {
    await Promise.all([foraySet.load(), skirmishSet.load()]);
    const context = await super._prepareContext(options);
    const { item } = this;
    const { isGM } = game.user;
    const judged = isGM && this.isEditable;
    const editable = judged && item.system.state !== "applied";
    const now = fightNow(item);
    const hidden = new Set([...(isGM ? [] : JUDGES), ...(automationOn("automateWildernessRoll") ? [] : ["roll"])]);
    const roll = isGM ? rollView(item, now, { editable, redraw: this.#redraw }) : null;
    this.#table = roll?.socket ? { [SOCKETS.results]: roll.socket } : {};
    const forces = forcesView(item, now, { editable, judge: isGM });
    return Object.assign(context, abstractHead(/** @type {never} */ (item)), {
      item, editable, judge: isGM, forces, roll, figures: isGM ? figuresView(item, now) : null,
      tabs: Object.fromEntries(Object.entries(/** @type {Record<string, object>} */ (context["tabs"])).filter(([id]) => !hidden.has(id))),
      after: isGM ? await afterView(item, editable) : null,
      foot: footView(item, now, { editable: judged, page: this.tabGroups["primary"] ?? "forces", fought: underWay(item), scale: forces.scale?.at ?? null }),
    });
  }

  /**
   * @override
   * @param {object} context
   * @param {object} options
   */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    if (game.user.isActiveGM && this.item.system.state === "open") await keepBands(this.item);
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
    const { units, bands, foes, state } = this.item.system;
    const editable = game.user.isGM && this.isEditable && state !== "applied";
    bindSockets(this.element, socketsOf(this), { editable });
    bindSockets(this.element, this.#table, { editable });
    bindHeld(this.element, [...[...units, ...bands].flatMap(({ id }) => [`${SOCKETS.unit}${id}`, `${SOCKETS.rated}${id}`]), ...foes.map(({ id }) => `${SOCKETS.foe}${id}`)]);
    if (!editable) return;
    for (const box of /** @type {NodeListOf<Box>} */ (this.element.querySelectorAll(FIELD))) {
      if (box.dataset["wired"]) continue;
      box.dataset["wired"] = "1";
      box.addEventListener("change", (event) => {
        event.stopPropagation();
        keepField(this.item, box).catch(console.error);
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
