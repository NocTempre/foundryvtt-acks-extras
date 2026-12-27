// @ts-check
/* global game, foundry, Hooks */
/**
 * The window over what stirs in a place, a tab for each tool: a noise and whom
 * it wakes, the encounter table that keeps itself, the one who may rise at
 * dawn, the rooms cleared a day at a time and who clears them, the altars and
 * pools, and the figures behind them. A tool's tab stands while its switch is
 * on. It is a Judge's, and draws again with the place, its table and the clock.
 */
import { MODULE_ID } from "../constants.mjs";
import { cadenceStated, getEncounterParams } from "../../formation/turn-engine.mjs";
import { doorTypeRows } from "../../formation/door-types.mjs";
import { automationOn, unswitched } from "../../lib/automations.mjs";
import { bindSockets, isRollTable, socketView } from "../../lib/document-socket.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { pickPoint } from "../../lib/point-pick.mjs";
import { SCALE_TEMPLATE, scaleOf } from "../../lib/scale.mjs";
import { rollAction } from "../../lib/throw-dialog.mjs";
import { ensure } from "../../lib/tables.mjs";
import { docOf, makeLoc } from "../../lib/util.mjs";
import { untilNextDawn } from "../../lib/world-time.mjs";
import { SECONDS_PER_HOUR } from "../../lib/time-unit.mjs";
import { noiseNow } from "../unrest/spot.mjs";
import { openDoors, partyIn, timeText } from "../unrest/acts.mjs";
import { LAIR } from "../unrest/fields.mjs";
import { mindsOf, mindsUp, sleepAgain, thinkersIn } from "../unrest/groups.mjs";
import { measureLairs, noiseScene, wayOf } from "../unrest/ground.mjs";
import { chanceAtDawn, heardAt, restsNext, thrownFor } from "../unrest/logic.mjs";
import { UNREST_PREFIX, act, addGroup, addRow, dayOf, keepTable, keptTable, nameOf, nowTime, patchLair, rowsOf, storedUnrest, takeOff, whoIn, writeRow, writeUnrest } from "../unrest/store.mjs";
import { askGroup, askLair, askRiser, askWay, editArt, pressDawn, pressEncounter, pressNoise, riserLine } from "./unrest-boards.mjs";
import { pointOnMap } from "../../battlemap/map-pane.mjs";
import { ALTAR_ACTIONS, altarField, altarSockets, altarsContext, noPicks } from "./unrest-altars.mjs";
import { CLEARING_ACTIONS, bindOrder, clearingContext, clearingField, clearingSockets, warbandContext } from "./unrest-clearing.mjs";
import { mapView, shortName } from "./unrest-map.mjs";
import { openMeeting } from "./unrest-meet.mjs";
import { blankLair, idAt, imgOf, isActor, isPlace, number, roomsIn } from "./unrest-parts.mjs";

/** @typedef {import("../unrest/fields.mjs").Unrest} Unrest */
/** @typedef {import("../unrest/fields.mjs").UnrestPlace} UnrestPlace */
/** @typedef {import("../unrest/fields.mjs").Lair} Lair */
/** @typedef {import("../unrest/fields.mjs").Riser} Riser */
/** @typedef {import("../unrest/logic.mjs").Heard} Heard */
/** @typedef {import("../unrest/logic.mjs").Group} Group */
/** @typedef {foundry.applications.api.ApplicationV2.RenderContext} RenderContext */
/** @typedef {foundry.applications.api.ApplicationV2.RenderOptions} RenderOptions */
/** @typedef {{handler: (this: UnrestWindow, event: Event, target: HTMLElement) => Promise<void>, buttons: number[]}} RollPress */
/** @typedef {import("./unrest-parts.mjs").Dropped} Dropped */
/** @typedef {import("./unrest-parts.mjs").FieldName} FieldName */
/** @typedef {"wakes" | "doors"} RiserList */

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const loc = makeLoc(UNREST_PREFIX);
const PARTS_FOLDER = `modules/${MODULE_ID}/templates/location`;
const BUCKET = `modules/${MODULE_ID}/templates/lib/bucket.hbs`;
const ART = `${PARTS_FOLDER}/unrest-art.hbs`;
const LIST = `${PARTS_FOLDER}/unrest-list.hbs`;
const MAP = `${PARTS_FOLDER}/unrest-map.hbs`;
const MAIN = [".acks-extras-unrest-main", ".acks-extras-unrest-long"];
/** How many distances a loudness has room for. */
const STEPS = 3;
/** The longest field name: the list, the row, its part, which of them, the figure. */
const NAME_PARTS = 5;
/** The switch each tool's tab stands by. */
const SWITCH_OF = /** @type {const} */ ({ noise: "automateNoise", encounters: "automateKeptEncounters", sleeper: "automateDawn", clearing: "automateClearing", warband: "automateClearing", altars: "automateAltars" });

/**
 * One lair as the noise tab draws it.
 * @param {Unrest["noise"]} noise
 * @param {Scene | null} scene
 * @param {Heard} heard
 */
function lairView(noise, scene, { lair, feet, needs, worked, far }) {
  const asleep = lair.state === LAIR.asleep;
  const way = wayOf(lair, noise, scene);
  return {
    id: lair.id, uuid: lair.uuid, name: lair.name ? lair.name : loc("aLair"), who: whoIn(lair), feet, needs, far, asleep,
    typedFeet: lair.feet !== null, typedNeeds: needs !== null && needs !== worked.needs,
    ways: noise.ways.map(({ id, name }) => ({ value: id, label: name, on: id === way?.id })),
    throws: asleep && needs !== null, state: asleep ? "" : loc(`state.${lair.state}`),
  };
}

/**
 * A lair as the noise's map marks it: one that may wake with the number it wakes on.
 * @param {Heard} heard
 */
function markOf({ lair: { uuid, name, state }, needs }) {
  const asleep = state === LAIR.asleep;
  const hears = asleep && needs !== null;
  return { uuid, hears, up: !asleep, label: hears ? loc("mapNeeds", { name: shortName(name), needs }) : shortName(name) };
}

/**
 * The rows of the encounter table as the window draws them.
 * @param {UnrestPlace} place
 * @param {Unrest} unrest
 */
function tableView(place, unrest) {
  return rowsOf(keptTable(place)).map(({ from, to, groups }) => ({
    at: from, range: from === to ? String(from) : `${from}-${to}`,
    groups: groups.map((group) => ({ ...group, from: group.from ? group.from : loc("ownTable"), day: loc("day", { n: dayOf(unrest, group.since) }), woken: Boolean(group.lair) })),
  }));
}

/**
 * The turn the party is in and how far off its next encounter throw is.
 * @param {UnrestPlace} place
 */
function turnView(place) {
  const party = partyIn(place);
  if (!party) return { big: loc("noParty"), small: loc("noPartyHint") };
  const { clock } = /** @type {{clock: {turnsTotal: number, encounterCounter?: number}}} */ (/** @type {unknown} */ (party));
  const params = getEncounterParams(party);
  const every = cadenceStated(params) ? params.every ?? 0 : 0;
  return { big: loc("turn", { n: clock.turnsTotal + 1 }), small: every ? loc("nextThrow", { time: timeText(Math.max(1, every - (clock.encounterCounter ?? 0)), "turn") }) : loc("noThrow") };
}

/** How far off the next dawn is, in words. */
function dawnText() {
  const seconds = untilNextDawn();
  return seconds === null ? "" : loc("dawnIn", { n: Math.max(1, Math.round(seconds / SECONDS_PER_HOUR)) });
}

/**
 * A list of those who stir, as `unrest-list.hbs` draws it.
 * @param {RiserList} key
 * @param {Riser[]} risers
 */
const riserList = (key, risers) => ({
  key, icon: key === "wakes" ? "fa-sun" : "fa-door-open", legend: loc(`list.${key}`), hint: loc("dropRiser"), adds: "addRiser", edits: "editRiser",
  rows: risers.map((riser) => ({ id: riser.id, uuid: riser.uuid, name: riser.name || nameOf(riser.uuid) || loc("somebody"), line: riserLine(riser), img: imgOf(riser.uuid) })),
});

/** The window over one place's unrest. */
class UnrestWindow extends HandlebarsApplicationMixin(ApplicationV2) {
  /** @override */
  static DEFAULT_OPTIONS = {
    tag: "form",
    classes: ["acks-ui", "acks-extras", "acks-extras-holder", "acks-extras-scroll", "acks-extras-panes", "acks-extras-flush", "acks-extras-unrest", "acks-extras-win--wide", "acks-extras-least--wide"],
    window: { icon: "fa-solid fa-bell", resizable: true },
    form: { handler: UnrestWindow.#onSubmit, submitOnChange: true, closeOnSubmit: false },
    actions: {
      pickLevel: UnrestWindow.#pickLevel,
      pickCause: UnrestWindow.#pickCause,
      moveSpot: UnrestWindow.#moveSpot,
      spotOnMap: UnrestWindow.#spotOnMap,
      makeNoise: /** @type {RollPress} */ (rollAction(UnrestWindow.#makeNoise)),
      oneLair: /** @type {RollPress} */ (rollAction(UnrestWindow.#oneLair)),
      openLair: UnrestWindow.#openLair,
      addLair: UnrestWindow.#addLair,
      editLair: UnrestWindow.#editLair,
      dropLair: UnrestWindow.#dropLair,
      lieDown: UnrestWindow.#lieDown,
      encounterThrow: /** @type {RollPress} */ (rollAction(UnrestWindow.#encounterThrow)),
      addRow: UnrestWindow.#addRow,
      addGroup: UnrestWindow.#addGroup,
      editGroup: UnrestWindow.#editGroup,
      beatGroup: UnrestWindow.#beatGroup,
      restGroup: UnrestWindow.#restGroup,
      meetGroup: UnrestWindow.#meetGroup,
      rollDawn: /** @type {RollPress} */ (rollAction(UnrestWindow.#rollDawn)),
      doorsOpen: UnrestWindow.#doorsOpen,
      backToSleep: UnrestWindow.#backToSleep,
      addRiser: UnrestWindow.#editRiser,
      editRiser: UnrestWindow.#editRiser,
      addSetup: UnrestWindow.#addSetup,
      dropSetup: UnrestWindow.#dropSetup,
      editWay: UnrestWindow.#editWay,
      editArt: UnrestWindow.#editArt,
      ...CLEARING_ACTIONS,
      ...ALTAR_ACTIONS,
    },
  };

  /** @override */
  static PARTS = {
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    noise: { template: `${PARTS_FOLDER}/unrest-noise.hbs`, templates: [SCALE_TEMPLATE, BUCKET, MAP], scrollable: MAIN },
    encounters: { template: `${PARTS_FOLDER}/unrest-encounters.hbs`, templates: [BUCKET, ART], scrollable: MAIN },
    sleeper: { template: `${PARTS_FOLDER}/unrest-sleeper.hbs`, templates: [BUCKET, ART, LIST], scrollable: MAIN },
    clearing: { template: `${PARTS_FOLDER}/unrest-clearing.hbs`, templates: [BUCKET, MAP], scrollable: MAIN },
    warband: { template: `${PARTS_FOLDER}/unrest-warband.hbs`, templates: [BUCKET], scrollable: MAIN },
    altars: { template: `${PARTS_FOLDER}/unrest-altars.hbs`, templates: [SCALE_TEMPLATE, BUCKET, ART, LIST], scrollable: MAIN },
    setup: { template: `${PARTS_FOLDER}/unrest-setup.hbs`, templates: [BUCKET, ART, LIST], scrollable: MAIN },
  };

  /** @override */
  static TABS = {
    primary: {
      tabs: [{ id: "noise", icon: "fa-solid fa-ear-listen" }, { id: "encounters", icon: "fa-solid fa-list-ol" }, { id: "sleeper", icon: "fa-solid fa-bed" }, { id: "clearing", icon: "fa-solid fa-broom" }, { id: "warband", icon: "fa-solid fa-people-group" }, { id: "altars", icon: "fa-solid fa-monument" }, { id: "setup", icon: "fa-solid fa-gear" }],
      initial: "noise",
      labelPrefix: `${UNREST_PREFIX}.tab`,
    },
  };

  /** @type {UnrestPlace} */
  #place;
  /** @type {Set<{apps: object}>} the documents this window draws again with */
  #watched = new Set();
  /** @type {number | null} */
  #clock = null;
  /** @type {Heard[]} the lairs as last drawn */
  #heard = [];
  /** What a hand picked on the page of the altars. */
  picks = noPicks();

  /** @param {UnrestPlace} place */
  constructor(place) {
    super({ id: `acks-extras-unrest-${place.id}` });
    this.#place = place;
  }

  /** The place this window is over. */
  get place() {
    return this.#place;
  }

  /** @override */
  get title() {
    return this.#place.name;
  }

  /**
   * @override
   * @param {string} group
   */
  _prepareTabs(group) {
    const tabs = super._prepareTabs(group);
    const standing = Object.entries(tabs).filter(([id]) => stands(id));
    if (standing.every(([, { active }]) => !active) && standing[0]) {
      const [id, first] = standing[0];
      this.tabGroups[group] = id;
      Object.assign(first, { active: true, cssClass: "active" });
    }
    return Object.fromEntries(standing);
  }

  /**
   * @override
   * @param {foundry.applications.api.HandlebarsApplicationMixin.RenderOptions} options
   */
  _configureRenderParts(options) {
    return Object.fromEntries(Object.entries(super._configureRenderParts(options)).filter(([id]) => stands(id)));
  }

  /**
   * @override
   * @param {RenderOptions} options
   */
  async _prepareContext(options) {
    const [context] = await Promise.all([super._prepareContext(options), ensure("delveEncounters")]);
    const place = this.#place;
    const unrest = storedUnrest(place);
    return Object.assign(context, { tabs: this._prepareTabs("primary"), unrest, cites: unrest.cites, pictures: unrest.pictures, ...this.#noiseContext(unrest), ...encounterContext(place, unrest), ...sleeperContext(place, unrest), ...clearingContext(place, unrest), ...warbandContext(place, unrest), ...altarsContext(place, unrest, this.picks), ...setupContext(unrest) });
  }

  /**
   * @param {Unrest} unrest
   */
  #noiseContext(unrest) {
    const place = this.#place;
    const noise = noiseNow(place, unrest);
    const heard = heardAt(noise, measureLairs(place, noise));
    this.#heard = heard;
    const scene = noiseScene(place);
    const rows = heard.map((one) => lairView(noise, scene, one));
    const held = new Set(noise.lairs.map(({ uuid }) => uuid));
    this.#rooms = roomsIn(place).filter(({ uuid }) => !held.has(uuid));
    return {
      noise,
      scale: noise.levels.length ? scaleOf({ label: loc("loudness"), steps: noise.levels.map(({ id, name }) => ({ value: id, label: name })), on: noise.level || null, action: "pickLevel" }) : null,
      causes: noise.causes.length ? noise.levels.map(({ id, name }) => ({ name, causes: noise.causes.filter(({ level }) => level === id).map((cause) => ({ ...cause, on: cause.id === noise.cause })) })) : [],
      near: rows.filter(({ far }) => !far), far: rows.filter(({ far }) => far),
      thrown: thrownFor(heard, noise.nearest).length,
      map: mapView(place, heard.map(markOf), noise.spot),
      hasMap: Boolean(scene),
      addLair: socketView({ key: "lair", legend: loc("addLairHead"), icon: "fa-plus", hint: loc("dropRoom"), listed: true }),
    };
  }

  /** @type {{uuid: string, name: string, img: string, caption: string}[]} the rooms offered for the noise's list */
  #rooms = [];

  /**
   * @override
   * @param {RenderContext} context
   * @param {RenderOptions} options
   */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this.#clock = Hooks.on("updateWorldTime", unswitched(() => {
      this.render().catch(console.error);
    }));
  }

  /**
   * @override
   * @param {RenderContext} context
   * @param {RenderOptions} options
   */
  async _onRender(context, options) {
    await super._onRender(context, options);
    const table = keptTable(this.#place);
    this.#watch([this.#place, ...(table ? [table] : [])]);
    this.element.querySelector(".acks-extras-unrest-altars > .is-on")?.scrollIntoView({ block: "nearest" });
  }

  /**
   * @override
   * @param {RenderOptions} options
   */
  _onClose(options) {
    void super._onClose(options);
    this.#watch([]);
    if (this.#clock !== null) Hooks.off("updateWorldTime", this.#clock);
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
   * @override
   * @param {string} partId
   * @param {HTMLElement} element
   * @param {RenderOptions} options
   */
  _attachPartListeners(partId, element, options) {
    super._attachPartListeners(partId, element, options);
    const place = this.#place;
    const table = { takes: isRollTable, refusal: loc("dropTable") };
    const riser = (/** @type {RiserList} */ list) => ({ takes: isActor, refusal: loc("dropRiser"), write: (/** @type {string} */ uuid) => writeRisers(place, list, (rows) => [...rows, { id: foundry.utils.randomID(), uuid, name: "", note: "", roll: "", unit: "round", after: false }]), remove: (/** @type {number} */ at) => writeRisers(place, list, (rows) => rows.toSpliced(at, 1)) });
    const groups = () => rowsOf(keptTable(place)).flatMap((row) => row.groups);
    bindSockets(element, {
      lair: { takes: isPlace, refusal: loc("dropRoom"), choices: () => this.#rooms, write: (/** @type {string} */ uuid) => addPlace(place, uuid) },
      table: { ...table, write: (/** @type {string} */ uuid) => keepTable(place, uuid) },
      waking: { ...table, write: (/** @type {string} */ uuid) => writeUnrest(place, { waking: { uuid } }) },
      sleeper: { takes: isActor, refusal: loc("dropSleeper"), write: (/** @type {string} */ uuid) => writeUnrest(place, { sleeper: { uuid } }) },
      wakes: riser("wakes"),
      doors: riser("doors"),
      rests: {
        takes: () => false, refusal: "",
        choices: () => groups().filter(({ id }) => restsNow(place).every((one) => one.id !== id)).map(({ id, text, from }) => ({ uuid: id, name: text, img: "", caption: from })),
        write: (/** @type {string} */ id) => writeUnrest(place, { sleeper: { picked: true, rests: [...restsNow(place).map((one) => one.id), id] } }),
        remove: (/** @type {number} */ at) => writeUnrest(place, { sleeper: { picked: true, rests: restsNow(place).map(({ id }) => id).toSpliced(at, 1) } }),
      },
      minds: { takes: isActor, refusal: loc("dropMind"), write: (/** @type {string} */ uuid, /** @type {{name?: string} | null} */ doc) => writeUnrest(place, { waking: { minds: [...storedUnrest(place).waking.minds, { uuid, name: doc?.name ?? "" }] } }), remove: (/** @type {number} */ at) => writeUnrest(place, { waking: { minds: storedUnrest(place).waking.minds.toSpliced(at, 1) } }) },
      ...clearingSockets(place),
      ...altarSockets(this),
    });
    if (partId === "clearing") bindOrder(element, place);
    if (partId === "encounters") for (const row of /** @type {NodeListOf<HTMLElement>} */ (element.querySelectorAll("[data-row]"))) this.#takeDrops(row);
  }

  /**
   * Let a row of the encounter table take a creature or a place dropped on it.
   * @param {HTMLElement} row
   */
  #takeDrops(row) {
    row.addEventListener("dragover", (event) => {
      event.preventDefault();
    });
    row.addEventListener("drop", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.#dropGroup(event, Number(row.dataset["row"])).catch(console.error);
    });
  }

  /**
   * @param {DragEvent} event
   * @param {number} at
   */
  async #dropGroup(event, at) {
    const { uuid = "" } = /** @type {{uuid?: string}} */ (foundry.applications.ux.TextEditor.implementation.getDragEventData(event));
    const doc = /** @type {(Dropped & {name: string}) | null} */ (/** @type {unknown} */ (docOf(uuid)));
    const { noise, waking } = storedUnrest(this.#place);
    const lair = noise.lairs.find((one) => one.uuid === uuid);
    const text = lair || (doc && isPlace(doc)) ? whoIn(lair ?? blankLair(uuid)) : `${doc?.name ?? ""} (1)`;
    if (!doc || !isActor(doc) || !text) {
      notifyGuidance("warn", loc("dropGroup"));
      return;
    }
    await act(this.#place, async () => {
      await addGroup(this.#place, { text, from: isPlace(doc) ? doc.name : "", lair: lair?.id ?? "", minds: lair ? mindsOf(lair, waking.minds) : thinkersIn(text, waking.minds) }, at);
      if (lair) await patchLair(this.#place, lair.id, { state: LAIR.walking });
    });
  }

  /**
   * Keep the one field a hand changed.
   * @this {UnrestWindow}
   * @param {Event | SubmitEvent} event
   * @param {HTMLFormElement} _form
   * @param {{object: Record<string, unknown>}} said
   */
  static async #onSubmit(event, _form, said) {
    const { object } = said;
    const { name = "" } = /** @type {{name?: string}} */ (/** @type {unknown} */ (event.target) ?? {});
    if (!game.user.isGM || !name || !(name in object)) return;
    const [part = "", at = "", key = "", index = "", sub = ""] = name.split(".", NAME_PARTS);
    const value = object[name];
    const place = this.#place;
    await act(place, async (unrest) => {
      const patch = part === "lair" ? this.#lairPatch(unrest, at, key, value) : pagePatch(unrest, { part, at, key, index, sub }, value);
      if (patch) await writeUnrest(place, patch);
    });
  }

  /**
   * What a figure typed over a lair's keeps: a blank, or the figure worked out, goes back to working it out.
   * @param {Unrest} unrest
   * @param {string} id
   * @param {string} key
   * @param {unknown} value
   */
  #lairPatch({ noise }, id, key, value) {
    const worked = this.#heard.find(({ lair }) => lair.id === id)?.worked;
    const typed = number(value);
    /** @type {Record<string, Partial<Lair>>} */
    const patches = { way: { way: String(value) }, feet: { feet: typed === worked?.feet ? null : typed }, needs: { needs: typed === worked?.needs ? null : typed, needsFor: noise.level } };
    return { noise: { lairs: noise.lairs.map((lair) => (lair.id === id ? { ...lair, ...patches[key] } : lair)) } };
  }

  /**
   * @this {UnrestWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #pickLevel(_event, target) {
    const level = target.dataset["step"] ?? "";
    await writeUnrest(this.#place, { noise: levelPatch(storedUnrest(this.#place), level, "") });
  }

  /**
   * @this {UnrestWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #pickCause(_event, target) {
    const unrest = storedUnrest(this.#place);
    const cause = unrest.noise.causes.find(({ id }) => id === target.dataset["cause"]);
    if (cause) await writeUnrest(this.#place, { noise: levelPatch(unrest, cause.level, cause.id) });
  }

  /** @this {UnrestWindow} */
  static async #moveSpot() {
    await this.minimize();
    const picked = await pickPoint({ text: { banner: loc("pickSpot") } });
    await this.maximize();
    if (picked?.sceneId) await writeUnrest(this.#place, { noise: { spot: { scene: picked.sceneId, x: picked.x, y: picked.y } } });
  }

  /**
   * @this {UnrestWindow}
   * @param {Event} event
   */
  static async #spotOnMap(event) {
    const point = pointOnMap(/** @type {MouseEvent} */ (event));
    const scene = noiseScene(this.#place);
    if (point && scene?.id) await writeUnrest(this.#place, { noise: { spot: { scene: scene.id, ...point } } });
  }

  /**
   * Make the noise; the spot a hand picked is let go where a party is there to follow.
   * @this {UnrestWindow}
   * @param {Event} event
   */
  static async #makeNoise(event) {
    const { noise } = storedUnrest(this.#place);
    if (!noise.levels.length) {
      notifyGuidance("warn", loc("noLevels"));
      return;
    }
    if (!(await pressNoise(this.#place, thrownFor(this.#heard, noise.nearest), event))) return;
    if (noise.then) await pressEncounter(this.#place, null, loc("afterNoise", { level: noise.levels.find(({ id }) => id === noise.level)?.name ?? "" }));
    if (noise.spot.scene && partyIn(this.#place)) await writeUnrest(this.#place, { noise: { spot: { scene: "", x: 0, y: 0 } } });
  }

  /**
   * @this {UnrestWindow}
   * @param {Event} event
   * @param {HTMLElement} target
   */
  static async #oneLair(event, target) {
    await pressNoise(this.#place, this.#heard.filter(({ lair, needs }) => lair.id === idAt(target) && needs !== null), event);
  }

  /**
   * @this {UnrestWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static #openLair(_event, target) {
    const { sheet } = /** @type {{sheet?: {render: (options: {force: boolean}) => unknown}}} */ (docOf(target.dataset["uuid"] ?? "") ?? {});
    sheet?.render({ force: true });
  }

  /** @this {UnrestWindow} */
  static async #addLair() {
    const said = await askLair(blankLair(""));
    if (said) await writeUnrest(this.#place, { noise: { lairs: [...storedUnrest(this.#place).noise.lairs, { ...blankLair(""), ...said }] } });
  }

  /**
   * @this {UnrestWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #editLair(_event, target) {
    const lair = storedUnrest(this.#place).noise.lairs.find(({ id }) => id === idAt(target));
    const said = lair ? await askLair(lair) : null;
    if (lair && said) await patchLair(this.#place, lair.id, said);
  }

  /**
   * @this {UnrestWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #dropLair(_event, target) {
    await writeUnrest(this.#place, { noise: { lairs: storedUnrest(this.#place).noise.lairs.filter(({ id }) => id !== idAt(target)) } });
  }

  /**
   * @this {UnrestWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #lieDown(_event, target) {
    await sleepAgain(this.#place, idAt(target));
  }

  /**
   * @this {UnrestWindow}
   * @param {Event} event
   */
  static async #encounterThrow(event) {
    await pressEncounter(this.#place, event);
  }

  /** @this {UnrestWindow} */
  static async #addRow() {
    const table = keptTable(this.#place);
    if (table) await addRow(table);
    else notifyGuidance("warn", loc("noTable"));
  }

  /**
   * @this {UnrestWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #addGroup(_event, target) {
    const said = await askGroup({ text: "", from: "", minds: 0 });
    if (said?.text) await act(this.#place, () => addGroup(this.#place, { ...said, lair: "" }, rowAt(target)));
  }

  /**
   * @this {UnrestWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #editGroup(_event, target) {
    const table = keptTable(this.#place);
    const at = rowAt(target);
    const group = groupsAt(table, at).find(({ id }) => id === idAt(target));
    const said = group ? await askGroup(group) : null;
    if (!table || !group || !said) return;
    await act(this.#place, () => writeRow(table, at, groupsAt(table, at).map((one) => (one.id === group.id ? { ...one, ...said } : one)).filter(({ text }) => text)));
  }

  /**
   * @this {UnrestWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #beatGroup(_event, target) {
    await act(this.#place, () => takeOff(this.#place, [idAt(target)]));
  }

  /**
   * @this {UnrestWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #restGroup(_event, target) {
    await act(this.#place, () => takeOff(this.#place, [idAt(target)], true));
  }

  /**
   * @this {UnrestWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static #meetGroup(_event, target) {
    openMeeting(this.#place, { group: idAt(target) });
  }

  /**
   * @this {UnrestWindow}
   * @param {Event} event
   */
  static async #rollDawn(event) {
    await pressDawn(this.#place, event);
  }

  /** @this {UnrestWindow} */
  static async #doorsOpen() {
    await openDoors(this.#place);
  }

  /** @this {UnrestWindow} */
  static async #backToSleep() {
    await writeUnrest(this.#place, { sleeper: { up: false } });
  }

  /**
   * @this {UnrestWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #editRiser(_event, target) {
    const list = /** @type {RiserList} */ (/** @type {HTMLElement | null} */ (target.closest("[data-bucket]"))?.dataset["bucket"] ?? "wakes");
    const id = idAt(target);
    const held = storedUnrest(this.#place).sleeper[list].find((one) => one.id === id);
    const said = await askRiser(held ?? {});
    if (!said) return;
    await writeRisers(this.#place, list, (rows) => (held ? rows.map((one) => (one.id === id ? { ...one, ...said } : one)) : [...rows, { id: foundry.utils.randomID(), uuid: "", ...said }]));
  }

  /**
   * @this {UnrestWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #addSetup(_event, target) {
    const { noise } = storedUnrest(this.#place);
    const id = foundry.utils.randomID();
    const kind = target.dataset["kind"];
    if (kind === "levels") await writeUnrest(this.#place, { noise: { levels: [...noise.levels, { id, name: loc("newLevel"), draws: false, steps: [] }], ...(noise.levels.length ? {} : { level: id }) } });
    else if (kind === "causes") await writeUnrest(this.#place, { noise: { causes: [...noise.causes, { id, name: loc("newCause"), level: noise.levels[0]?.id ?? "" }] } });
    else {
      const said = await askWay({ name: "", time: "", unit: "round", door: "" }, doorTypeRows);
      if (said) await writeUnrest(this.#place, { noise: { ways: [...storedUnrest(this.#place).noise.ways, { id, ...said }] } });
    }
  }

  /**
   * @this {UnrestWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #dropSetup(_event, target) {
    const { noise } = storedUnrest(this.#place);
    const kind = /** @type {"levels" | "causes" | "ways"} */ (target.dataset["kind"]);
    await writeUnrest(this.#place, { noise: { [kind]: noise[kind].filter(({ id }) => id !== idAt(target)) } });
  }

  /**
   * @this {UnrestWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #editWay(_event, target) {
    const way = storedUnrest(this.#place).noise.ways.find(({ id }) => id === idAt(target));
    const said = way ? await askWay(way, doorTypeRows) : null;
    if (way && said) await writeUnrest(this.#place, { noise: { ways: storedUnrest(this.#place).noise.ways.map((one) => (one.id === way.id ? { ...one, ...said } : one)) } });
  }

  /**
   * @this {UnrestWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #editArt(_event, target) {
    await editArt(this.#place, target.dataset["art"] ?? "");
  }
}

/** Whether a tab stands: a tool's does while its switch is on. */
const stands = (/** @type {string} */ id) => !(id in SWITCH_OF) || automationOn(SWITCH_OF[/** @type {"noise"} */ (id)]);

/** The table's row a control stands in. */
const rowAt = (/** @type {HTMLElement} */ target) => Number(/** @type {HTMLElement | null} */ (target.closest("[data-row]"))?.dataset["row"]);
/** @type {(table: import("../unrest/store.mjs").TableLike | null, at: number) => Group[]} */
const groupsAt = (table, at) => rowsOf(table).find(({ from }) => from === at)?.groups ?? [];

/** @param {UnrestPlace} place */
const restsNow = (place) => restsNext(rowsOf(keptTable(place)), storedUnrest(place).sleeper);

/**
 * @param {UnrestPlace} place
 * @param {RiserList} list
 * @param {(rows: Riser[]) => Riser[]} change
 */
const writeRisers = (place, list, change) => writeUnrest(place, { sleeper: { [list]: change(storedUnrest(place).sleeper[list]) } });

/**
 * List a room as a lair.
 * @param {UnrestPlace} place
 * @param {string} uuid
 */
async function addPlace(place, uuid) {
  const { lairs } = storedUnrest(place).noise;
  if (lairs.some((one) => one.uuid === uuid)) return;
  await writeUnrest(place, { noise: { lairs: [...lairs, { ...blankLair(uuid), name: nameOf(uuid) }] } });
}

/**
 * What a loudness picked sets: itself, the cause it came by, and whether an encounter throw follows.
 * @param {Unrest} unrest
 * @param {string} level
 * @param {string} cause
 */
const levelPatch = ({ noise }, level, cause) => ({ level, cause, then: Boolean(noise.levels.find(({ id }) => id === level)?.draws) });

/**
 * What a change to a field keeps, whichever page it stands on.
 * @type {(unrest: Unrest, name: FieldName, value: unknown) => import("../unrest/store.mjs").Patch | null}
 */
const pagePatch = (unrest, name, value) => clearingField(unrest, name, value) ?? altarField(name, value) ?? fieldPatch(unrest, name, value);

/**
 * What a change to one of the other fields keeps, by the parts of its name.
 * @param {Unrest} unrest
 * @param {FieldName} name
 * @param {unknown} value
 * @returns {import("../unrest/store.mjs").Patch | null}
 */
function fieldPatch({ noise, waking }, { part, at, key, index, sub }, value) {
  if (part === "level") return { noise: { levels: noise.levels.map((one) => (one.id === at ? { ...one, ...(key === "steps" ? { steps: stepsWith(one.steps, Number(index), sub, value) } : { [key]: value }) } : one)) } };
  if (part === "cause") return { noise: { causes: noise.causes.map((one) => (one.id === at ? { ...one, [key]: value } : one)) } };
  const [group, field] = [part, at];
  const typed = typeof value === "boolean" || field === "arrive" ? value : number(value);
  const held = /** @type {Record<string, unknown>} */ ({ noise, waking, kept: { every: 0, arrive: "" }, sleeper: { perMind: 0, awake: 0, chance: 0 } }[group] ?? {});
  return field in held ? { [group]: { [field]: typed } } : null;
}

/**
 * A loudness's distances with one figure changed.
 * @param {import("../unrest/fields.mjs").Step[]} steps
 * @param {number} at
 * @param {string} key
 * @param {unknown} value
 */
const stepsWith = (steps, at, key, value) => Array.from({ length: STEPS }, (_, i) => ({ feet: null, needs: null, ...steps[i], ...(i === at ? { [key]: number(value) } : {}) }));

/**
 * @param {UnrestPlace} place
 * @param {Unrest} unrest
 */
function encounterContext(place, unrest) {
  const table = keptTable(place);
  const rows = tableView(place, unrest);
  return {
    table: socketView({ key: "table", legend: loc("whoWalks"), icon: "fa-table-list", hint: loc("dropTable"), uuid: unrest.kept.uuid, caption: table ? loc("filled", { die: table.formula, n: rows.filter(({ groups }) => groups.length).length, all: rows.length }) : "" }),
    die: table?.formula ?? "",
    rows,
    turn: turnView(place),
  };
}

/**
 * @param {UnrestPlace} place
 * @param {Unrest} unrest
 */
function sleeperContext(place, unrest) {
  const { sleeper } = unrest;
  const rows = rowsOf(keptTable(place));
  const counted = mindsUp(place);
  return {
    sleeper,
    who: socketView({ key: "sleeper", legend: loc("whoSleepsHere"), icon: "fa-bed", hint: loc("dropSleeper"), uuid: sleeper.uuid, caption: loc(sleeper.up ? "up" : "stillAsleep") }),
    counted,
    chance: chanceAtDawn(sleeper, counted),
    worked: chanceAtDawn({ ...sleeper, chance: null }, counted),
    wakes: riserList("wakes", sleeper.wakes),
    doors: riserList("doors", sleeper.doors),
    rests: { ...riserList("wakes", []), key: "rests", icon: "fa-moon", legend: loc("list.rests"), hint: "", adds: "", edits: "", listLabel: loc("pickRests"), none: loc("nobodyRests"), rows: restsNext(rows, sleeper).map(({ id, text, from }) => ({ id, uuid: "", name: text, line: from ? loc("from", { from }) : loc("onTable"), img: "" })) },
    day: { big: loc("day", { n: dayOf(unrest, nowTime()) }), small: dawnText() },
  };
}

/** @param {Unrest} unrest */
function setupContext({ noise, waking }) {
  return {
    levels: noise.levels.map((level) => ({ ...level, steps: stepsWith(level.steps, -1, "", null) })),
    setCauses: noise.causes.map((cause) => ({ ...cause, levels: noise.levels.map(({ id, name }) => ({ value: id, label: name, on: id === cause.level })) })),
    ways: noise.ways.map((way) => ({ ...way, takes: way.time ? timeText(way.time, way.unit) : loc("atOnce"), type: docOf(way.door)?.name ?? "" })),
    minds: { ...riserList("wakes", []), key: "minds", icon: "fa-brain", legend: loc("list.minds"), hint: loc("dropMind"), adds: "", edits: "", rows: waking.minds.map(({ uuid, name }) => ({ id: "", uuid, name: docOf(uuid)?.name ?? name, line: "", img: imgOf(uuid) })) },
  };
}

/**
 * What the place's sheet draws of its unrest, null for a seat that runs none.
 * @param {UnrestPlace} place
 */
export function unrestView(place) {
  if (!game.user.isGM) return null;
  const { noise, kept, sleeper, clearing, altars } = storedUnrest(place);
  return { held: Boolean(noise.lairs.length || kept.uuid || sleeper.uuid || clearing.rooms.length || altars.list.length), lairs: noise.lairs.length };
}

/**
 * Open a place's unrest, or bring it forward.
 * @param {UnrestPlace} place
 */
export function openUnrest(place) {
  const open = foundry.applications.instances.get(`acks-extras-unrest-${place.id}`);
  if (open?.rendered) open.bringToFront();
  else void new UnrestWindow(place).render({ force: true });
}

/** The place sheet's own actions. */
export const UNREST_ACTIONS = {
  /** @this {{actor: UnrestPlace}} */
  openUnrest() {
    if (game.user.isGM) openUnrest(this.actor);
  },
};
