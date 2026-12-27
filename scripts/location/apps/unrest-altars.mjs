// @ts-check
/* global foundry, game */
/**
 * The page of a place's altars and pools in the unrest window: the list, then
 * what may be done to the one picked. What a hand picks for an act stays in
 * the window and is written nowhere.
 */
import { TRAP_ITEM_TYPE } from "../../formation/constants.mjs";
import { STATES } from "../../formation/trap-rules.mjs";
import { socketListView, socketView } from "../../lib/document-socket.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { scaleOf } from "../../lib/scale.mjs";
import { THING_KINDS } from "../../lib/place-things-logic.mjs";
import { addThingTo, removeThingFrom } from "../../lib/place-things.mjs";
import { rollAction } from "../../lib/throw-dialog.mjs";
import { docOf, makeLoc } from "../../lib/util.mjs";
import { secondsPerDay } from "../../lib/world-time.mjs";
import { DEEDS, altarsIn, isQuiet, mayDo, pleasure, standing } from "../unrest/altar-logic.mjs";
import { membersOf, partiesIn, placeOfPool, patchAltar, pleasedBy, quieten, trapsOf, treatAltar } from "../unrest/altars.mjs";
import { ALTAR } from "../unrest/fields.mjs";
import { UNREST_PREFIX, act, nameOf, nowTime, storedUnrest, whoIn, writeUnrest } from "../unrest/store.mjs";
import { askAltar, askBrought, askPleaser, askReaders, pressBlood, pressRunes } from "./unrest-boards.mjs";
import { blankLair, idAt, imgOf, isActor, isPlace, number, placesIn } from "./unrest-parts.mjs";

/** @typedef {import("../unrest/fields.mjs").Unrest} Unrest */
/** @typedef {import("../unrest/fields.mjs").UnrestPlace} UnrestPlace */
/** @typedef {import("../unrest/fields.mjs").Altar} Altar */
/** @typedef {import("../unrest/fields.mjs").Altars} Altars */
/** @typedef {import("../unrest/altar-logic.mjs").Deed} Deed */
/** @typedef {import("./unrest-parts.mjs").FieldName} FieldName */
/** @typedef {import("../../lib/document-socket.mjs").Socket} Socket */
/** @typedef {{altar: string, deed: Deed | "", givers: string[], pleased: Map<string, boolean>}} Picks which altar is open, the act picked for it, who gives blood by actor id, and the reasons a hand turned on or off */
/** @typedef {{handler: (this: Paged, event: Event, target: HTMLElement) => Promise<void>, buttons: number[]}} RollPress */
/** @typedef {{place: UnrestPlace, picks: Picks, render: () => Promise<unknown>}} Paged the window, as this page reads it */

const loc = makeLoc(UNREST_PREFIX);
const QUIET = "quiet";

/** @returns {Picks} */
export const noPicks = () => ({ altar: "", deed: "", givers: [], pleased: new Map() });
/**
 * An altar nothing is stated of.
 * @param {Partial<Altar>} [stated]
 * @returns {Altar}
 */
const blankAltar = (stated = {}) => ({ id: foundry.utils.randomID(), pool: false, uuid: "", name: "", state: ALTAR.dark, until: null, stilled: [], ...stated });

/** The altar or pool the page is open on: the one picked, else the first. */
const openOn = (/** @type {Altar[]} */ list, /** @type {Picks} */ { altar }) => list.find(({ id }) => id === altar) ?? list[0] ?? null;

/** How one stands, in a word. */
function stateOf(/** @type {Altar} */ one) {
  if (!one.pool) return loc(`altar.${one.state || "dark"}`);
  return isQuiet(one, nowTime()) ? loc("poolQuiet", { n: Math.ceil(((one.until ?? 0) - nowTime()) / secondsPerDay()) }) : loc("poolHungry");
}

/** The act picked where it still can be done, else the first that can. */
const deedOn = (/** @type {Altar} */ { state }, /** @type {Picks} */ { deed }) => (deed && mayDo(state, deed) ? deed : /** @type {Deed[]} */ (Object.keys(DEEDS)).find((one) => mayDo(state, one)) ?? "");

/** The reasons that please a pool now: those a hand turned on, else those that stand by themselves. */
function pleasedNow(/** @type {UnrestPlace} */ place, /** @type {Picks} */ { givers, pleased }) {
  const own = pleasedBy(place, givers);
  return new Set(storedUnrest(place).altars.pleasers.filter(({ id }) => pleased.get(id) ?? own.includes(id)).map(({ id }) => id));
}

/**
 * What the page draws of an altar.
 * @param {Unrest} unrest
 * @param {Altar} altar
 * @param {Picks} picks
 */
function altarView({ altars, noise }, altar, picks) {
  const n = standing(altars.list);
  const on = deedOn(altar, picks);
  const figure = (/** @type {number | null} */ each, /** @type {string} */ key) => (each === null ? "" : loc(key, { n: each * n }));
  return {
    scale: scaleOf({ label: altar.name, steps: Object.values(ALTAR).map((value) => ({ value: value || "dark", label: loc(`altar.${value || "dark"}`) })), on: altar.state || "dark", action: "setAltar" }),
    deeds: /** @type {Deed[]} */ (Object.keys(DEEDS)).map((deed) => ({ deed, name: loc(`deed.${deed}`), to: loc(`altar.${DEEDS[deed].to}`), on: deed === on, off: !mayDo(altar.state, deed) })),
    mayDeed: on !== "",
    readers: altars.readers.map(({ uuid, name }) => ({ uuid, name: nameOf(uuid) || name })),
    brings: { key: "brings", icon: "fa-hammer", legend: loc("smashBrings"), hint: loc("dropMind"), edits: "editBrought", rows: altars.brings.map(({ id, uuid, name, roll }) => ({ id, uuid, name: nameOf(uuid) || name, line: roll || "1", img: imgOf(uuid) })) },
    levels: noise.levels.map(({ id, name }) => ({ value: id, label: name, on: id === altars.level })),
    gains: socketView({ key: "gains", legend: loc("whileStand"), icon: "fa-crown", hint: loc("dropGains"), uuid: altars.gains, caption: [figure(altars.heals, "healsAt"), figure(altars.resists, "resistsAt")].filter(Boolean).join(", ") }),
  };
}

/**
 * What the page draws of a pool.
 * @param {UnrestPlace} place
 * @param {Unrest} unrest
 * @param {Altar} pool
 * @param {Picks} picks
 */
function poolView(place, { altars }, pool, picks) {
  const on = pleasedNow(place, picks);
  const traps = trapsOf(pool).map((thing) => {
    const { name = "" } = /** @type {{name?: string}} */ (thing.params);
    return { uuid: pool.uuid, name: name || loc("aTrap"), caption: loc(/** @type {{state?: string}} */ (thing.state).state === STATES.disarmed ? "heldBack" : "readyTrap"), glyph: "fa-burst" };
  });
  const who = pool.uuid ? whoIn(blankLair(pool.uuid)) : "";
  const holds = socketListView({ key: "holds", legend: loc("holdsBack"), icon: "fa-skull", hint: loc(pool.uuid ? "dropTrap" : "dropRoom"), editable: true, listed: !pool.uuid, rows: [...traps, ...(who ? [{ uuid: pool.uuid, name: who, caption: nameOf(pool.uuid) }] : [])] });
  return {
    scale: scaleOf({ label: pool.name, steps: ["hungry", QUIET].map((value) => ({ value, label: loc(`pool.${value}`) })), on: isQuiet(pool, nowTime()) ? QUIET : "hungry", action: "setPool" }),
    givers: socketListView({ key: "givers", legend: loc("whoGives"), icon: "fa-droplet", hint: loc("dropGiver"), editable: true, listed: true, rows: picks.givers.map((id) => ({ uuid: `Actor.${id}`, name: game.actors.get(id)?.name ?? "", caption: altars.harm ? loc("takesHarm", { harm: altars.harm }) : "" })) }),
    // Whoever is in the room is taken off on its own sheet.
    holds: { ...holds, rows: holds.rows.map((row, i) => ({ ...row, locked: i >= traps.length })) },
    pleasers: altars.pleasers.map(({ id, name, bonus }) => ({ id, name, worth: signed(bonus), on: on.has(id) })),
    worth: loc("inAll", { n: signed(pleasure(altars.pleasers, on)) }),
    mayGive: picks.givers.length > 0,
  };
}

/** @type {(place: UnrestPlace, unrest: Unrest, one: Altar | null, picks: Picks) => object} */
function viewOf(place, unrest, one, picks) {
  if (!one) return {};
  return one.pool ? poolView(place, unrest, one, picks) : altarView(unrest, one, picks);
}

/**
 * What the page draws.
 * @param {UnrestPlace} place
 * @param {Unrest} unrest
 * @param {Picks} picks
 */
export function altarsContext(place, unrest, picks) {
  const { list } = unrest.altars;
  const one = openOn(list, picks);
  const { pool = false } = one ?? {};
  return {
    altars: {
      one, pool, all: unrest.altars, img: unrest.pictures.altars, cite: unrest.cites[pool ? "pools" : "altars"],
      stand: altarsIn(list).length ? { big: loc("standBig", { n: standing(list), all: altarsIn(list).length }), small: loc("standSmall") } : null,
      rows: list.toSorted((a, b) => Number(b.pool) - Number(a.pool)).map((row) => ({ ...row, on: row.id === one?.id, stand: stateOf(row) })),
      add: socketView({ key: "altar", legend: loc("addLairHead"), icon: "fa-mound acks-extras-gi--cave-entrance", hint: loc("dropRoom"), listed: true }),
      ...viewOf(place, unrest, one, picks),
    },
  };
}

/**
 * The sockets of the page.
 * @param {Paged} page
 * @returns {Record<string, Socket>}
 */
export function altarSockets(page) {
  const { place, picks } = page;
  const now = () => storedUnrest(place).altars;
  const write = (/** @type {Partial<Altars>} */ altars) => writeUnrest(place, { altars });
  const isBody = (/** @type {object} */ doc) => isActor(doc) && !isPlace(doc);
  const giving = (/** @type {string[]} */ givers) => {
    picks.givers = givers;
    return page.render();
  };
  const idOf = (/** @type {string} */ uuid) => /** @type {{id?: string} | null} */ (docOf(uuid))?.id ?? "";
  return {
    altar: { takes: isPlace, refusal: loc("dropRoom"), choices: () => placesIn(place), write: (uuid) => write({ list: [...now().list, blankAltar({ uuid, name: loc("altarIn", { name: nameOf(uuid) }) })] }) },
    brings: { takes: isBody, refusal: loc("dropMind"), write: (uuid) => write({ brings: [...now().brings, { id: foundry.utils.randomID(), uuid, name: nameOf(uuid), roll: "" }] }), remove: (at) => write({ brings: now().brings.toSpliced(at, 1) }) },
    gains: { takes: isBody, refusal: loc("dropMind"), write: (uuid) => write({ gains: uuid }) },
    givers: {
      takes: isBody, refusal: loc("dropGiver"),
      choices: () => partiesIn(place).flatMap(membersOf).filter(({ id }) => !picks.givers.includes(id ?? "")).map(({ uuid, name, img }) => ({ uuid: uuid ?? "", name, img })),
      write: (uuid) => giving([...new Set([...picks.givers, idOf(uuid)])].filter(Boolean)), remove: (at) => giving(picks.givers.toSpliced(at, 1)),
    },
    holds: poolSocket(page),
  };
}

/**
 * What a pool holds back: the traps of its room, or the room itself where none is linked yet.
 * @param {Paged} page
 * @returns {Socket}
 */
function poolSocket(page) {
  const { place, picks } = page;
  const pool = openOn(storedUnrest(place).altars.list, picks);
  const room = placeOfPool(pool);
  if (!pool || !room) return { takes: isPlace, refusal: loc("dropRoom"), choices: () => placesIn(place), write: (uuid) => (pool ? patchAltar(place, pool.id, { uuid }) : undefined) };
  return {
    takes: (doc) => /** @type {{type?: string}} */ (doc).type === TRAP_ITEM_TYPE, refusal: loc("dropTrap"),
    write: async (uuid) => {
      await addThingTo(room, { kind: THING_KINDS.TRAP, ref: uuid });
      await page.render();
    },
    remove: async (at) => {
      const trap = trapsOf(pool)[at];
      if (trap) await removeThingFrom(room, trap.id);
      await page.render();
    },
  };
}

/** The figures of the page a hand types, and those that are words. */
const FIGURES = new Set(["needs", "heals", "resists", "pleasedAt", QUIET]);
const WORDS = new Set(["harm", "level"]);

/**
 * What a change to a field of this page keeps, null for another page's.
 * @param {FieldName} name
 * @param {unknown} value
 * @returns {import("../unrest/store.mjs").Patch | null}
 */
export function altarField({ part, at }, value) {
  if (part !== "altars") return null;
  if (WORDS.has(at)) return { altars: { [at]: String(value).trim() } };
  return FIGURES.has(at) ? { altars: { [at]: number(value) } } : null;
}

/** @param {Paged} page */
const opened = ({ place, picks }) => openOn(storedUnrest(place).altars.list, picks);

/** The presses of the page. */
export const ALTAR_ACTIONS = {
  /** @this {Paged} */
  async pickAltar(/** @type {Event} */ _event, /** @type {HTMLElement} */ target) {
    Object.assign(this.picks, noPicks(), { altar: idAt(target), givers: this.picks.givers });
    await this.render();
  },
  /** @this {Paged} */
  async addAltar() {
    const said = await askAltar(blankAltar(), placesIn(this.place));
    if (!said?.name) return;
    const altar = blankAltar(said);
    this.picks.altar = altar.id;
    await writeUnrest(this.place, { altars: { list: [...storedUnrest(this.place).altars.list, altar] } });
  },
  /** @this {Paged} */
  async editAltar() {
    const one = opened(this);
    const said = one ? await askAltar(one, placesIn(this.place)) : null;
    if (one && said) await patchAltar(this.place, one.id, { ...said, name: said.name || one.name });
  },
  /** @this {Paged} */
  async dropAltar() {
    const one = opened(this);
    if (one) await writeUnrest(this.place, { altars: { list: storedUnrest(this.place).altars.list.filter(({ id }) => id !== one.id) } });
  },
  /** @this {Paged} */
  async setAltar(/** @type {Event} */ _event, /** @type {HTMLElement} */ target) {
    const one = opened(this);
    const step = target.dataset["step"] ?? "";
    if (one) await patchAltar(this.place, one.id, { state: step === "dark" ? ALTAR.dark : step });
  },
  /** @this {Paged} */
  async setPool(/** @type {Event} */ _event, /** @type {HTMLElement} */ target) {
    const one = opened(this);
    if (one) await act(this.place, ({ altars }) => quieten(this.place, one, target.dataset["step"] === QUIET ? altars.quiet ?? 1 : 0));
  },
  /** @this {Paged} */
  async pickDeed(/** @type {Event} */ _event, /** @type {HTMLElement} */ target) {
    this.picks.deed = /** @type {Deed} */ (target.dataset["deed"] ?? "");
    await this.render();
  },
  /** @this {Paged} */
  async doDeed() {
    const one = opened(this);
    const deed = one ? deedOn(one, this.picks) : "";
    if (one && deed) await treatAltar(this.place, one.id, deed);
  },
  readRunes: /** @type {RollPress} */ (rollAction(/** @this {Paged} */ async function readRunes(/** @type {Event} */ event) {
    const one = opened(this);
    if (one) await pressRunes(this.place, one, event);
  })),
  /** @this {Paged} */
  async editReaders() {
    const { readers } = storedUnrest(this.place).altars;
    const said = await askReaders(readers);
    if (said) await writeUnrest(this.place, { altars: { readers: said } });
  },
  /** @this {Paged} */
  async editBrought(/** @type {Event} */ _event, /** @type {HTMLElement} */ target) {
    const { brings } = storedUnrest(this.place).altars;
    const row = brings.find(({ id }) => id === idAt(target));
    const said = row ? await askBrought(row) : null;
    if (row && said) await writeUnrest(this.place, { altars: { brings: brings.map((one) => (one.id === row.id ? { ...one, ...said } : one)) } });
  },
  /** @this {Paged} */
  async pickPleaser(/** @type {Event} */ _event, /** @type {HTMLElement} */ target) {
    const id = idAt(target);
    this.picks.pleased.set(id, !pleasedNow(this.place, this.picks).has(id));
    await this.render();
  },
  /** @this {Paged} */
  async editPleaser(/** @type {Event} */ _event, /** @type {HTMLElement} */ target) {
    const { pleasers } = storedUnrest(this.place).altars;
    const held = pleasers.find(({ id }) => id === idAt(target));
    const said = await askPleaser(held);
    if (!said) return;
    const rest = held ? pleasers.map((one) => (one.id === said.id ? said : one)) : [...pleasers, said];
    await writeUnrest(this.place, { altars: { pleasers: rest.filter(({ name }) => name) } });
  },
  giveBlood: /** @type {RollPress} */ (rollAction(/** @this {Paged} */ async function giveBlood(/** @type {Event} */ event) {
    const one = opened(this);
    if (one) await pressBlood(this.place, one.id, { givers: this.picks.givers, picked: pleasedNow(this.place, this.picks) }, event);
  })),
};
