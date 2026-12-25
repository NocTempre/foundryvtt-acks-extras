// @ts-check
/* global game, foundry */
/**
 * The Forays tab of a place, which only the Judge is shown: a row for each level
 * of its dungeon, with the presses that settle them (`foray.mjs`), and the fights
 * had in the wilds about it, each a window of its own (`fight-sheet.mjs`). A click runs a press on what the row shows; a right
 * click on a foray opens its figures first. A field writes by its own listener
 * and stops the event there, so the sheet's own form never sees it.
 */
import { gpText } from "../lib/figure-text.mjs";
import { signed } from "../lib/frame-model.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { ShownRows } from "../lib/shown-rows.mjs";
import { askBoard, asksBoard, rollAction } from "../lib/throw-dialog.mjs";
import { landTyped } from "../lib/typing-kept.mjs";
import { docOf, escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";
import { homeWith, totalOf } from "./foray-logic.mjs";
import { MASTERY_ACTIONS, bindMastery, masteryView } from "../magic/mastery.mjs";
import { ROOM_ACTIONS, bindRooms, roomsView } from "./rooms-tab.mjs";
import { fightsAt } from "./fight.mjs";
import { openFightAt } from "./fight-open.mjs";
import { FORAY_PREFIX, STARTS, basisText, companyOf, daysSince, foraySet, forayNow, goForay, partiesNow, partsText, restock, rollDungeon, tablesNow, takeHome, titleOf, writeForay, writeRows } from "./foray.mjs";

/** @typedef {import("./foray-logic.mjs").Foray} Foray */
/** @typedef {import("./foray.mjs").Place} Place */
/** @typedef {import("./foray.mjs").Said} Said */
/** @typedef {{actor: Place, element: HTMLElement, isEditable: boolean}} Sheet */

const loc = makeLoc(FORAY_PREFIX);

/**
 * The lines of a picker, the first standing for none picked.
 * @param {readonly {id: string, name: string}[]} rows
 * @param {string} chosen
 */
const options = (rows, chosen) => [{ value: "", label: "—", selected: chosen === "" }, ...rows.map(({ id, name }) => ({ value: id, label: name, selected: id === chosen }))];

/* ------------------------- what the tab draws ------------------------- */

/**
 * Which of a dungeon level's presses have anything to do.
 * @param {Foray} row
 * @param {boolean} ready
 */
function dungeonPresses(row, ready) {
  const days = daysSince(row);
  const blank = !row.size || row.level === null || row.total === null;
  return {
    ready, scouts: ready, days,
    fresh: !row.done && (blank || (row.from !== "" && row.travel === null)),
    owes: !row.done && days > 0 && (row.left ?? 0) < (row.total ?? 0),
  };
}

/**
 * @param {Place} place
 * @param {Foray} row
 */
function rowView(place, row) {
  const tables = tablesNow();
  const now = forayNow(place, row);
  const home = homeWith(tables, row);
  const ready = !row.done && now.modifier !== null && (row.left ?? 0) > 0 && now.members.length > 0;
  return {
    ...row,
    title: titleOf(row),
    kindName: loc("kind"),
    parties: options(partiesNow(), row.partyId),
    sizes: options(tables.sizes, row.size),
    starts: options(Object.keys(STARTS).map((id) => ({ id, name: game.i18n.localize(`ACKS-DOMAINS.incursion.territory.${id}`) })), row.from),
    company: companyOf(row),
    basis: ready ? loc("next", { count: String(now.count), strength: String(now.strength), modifier: signed(now.modifier ?? 0), basis: basisText(now) }) : loc(row.done ? "doneHint" : missingOf(row, now)),
    totals: loc("totals", { cleared: String(row.cleared), xp: String(row.xp), gp: gpText(row.gp) }),
    homeHint: loc(home.whole ? "homeWhole" : "homePart", { gp: gpText(home.gp) }),
    ...dungeonPresses(row, ready),
    ends: !row.done && row.cleared > 0,
  };
}

/**
 * The first thing a row still needs before anyone can go.
 * @param {Foray} row
 * @param {ReturnType<typeof forayNow>} now
 */
function missingOf(row, now) {
  if (now.members.length === 0) return "need.party";
  if (row.total === null || now.level === null) return "need.dungeon";
  return (row.left ?? 0) > 0 ? "need.tables" : "need.nothing";
}

/** @type {WeakMap<Sheet, ShownRows>} The foray each open sheet shows. */
const shownOn = new WeakMap();

/**
 * Fill the sheet's context for the tab, once its tables have been asked for.
 * @param {Sheet} sheet
 * @param {Record<string, unknown>} context
 */
export async function prepareForayTab(sheet, context) {
  if (!game.user.isGM) return;
  await foraySet.load();
  context["rooms"] = await roomsView(/** @type {import("./rooms.mjs").Place} */ (/** @type {unknown} */ (sheet.actor)));
  context["mastery"] = await masteryView(/** @type {import("../magic/mastery.mjs").Place} */ (/** @type {unknown} */ (sheet.actor)));
  const shown = shownOn.get(sheet) ?? new ShownRows();
  shownOn.set(sheet, shown);
  const rows = shown.mark("forays", sheet.actor.system.forays.map((row, index) => ({ ...rowView(sheet.actor, row), index })), ({ title }) => title);
  context["fights"] = fightsAt(sheet.actor.uuid).map(({ uuid, name, system }) => ({ uuid, name, state: loc(`fightState.${system.state}`) }));
  context["forays"] = { rows, many: rows.length > 1, blank: tablesNow().steps.length > 0 ? "" : loc("blank"), open: rows.filter(({ done }) => !done).length };
}

/** How long ago each open row was last entered, by which the sheet tells that the clock moved a press in or out. */
export const forayClock = (/** @type {Place} */ place) => place.system.forays.filter(({ done }) => !done).map((row) => `${row.id}:${daysSince(row)}`).join(",");

/**
 * How many rows are still open, for the tab's own label.
 * @param {Record<string, unknown>} context
 */
export const forayCount = (context) => /** @type {{open: number} | undefined} */ (context["forays"])?.open;

/* ------------------------- its fields ------------------------- */

/**
 * The id of the row a control sits in.
 * @param {HTMLElement} control
 */
const rowIdOf = (control) => /** @type {HTMLElement | null} */ (control.closest("[data-foray-id]"))?.dataset["forayId"] ?? "";

/**
 * @param {HTMLInputElement | HTMLSelectElement} box
 * @returns {string | number | boolean | null}
 */
function valueOf(box) {
  if ("checked" in box && box.type === "checkbox") return box.checked;
  return box.type === "number" ? numOrNull(box.value) : box.value.trim();
}

/** The fields a blank stands for nothing in, rather than for not known. */
const COUNTED = new Set(["situational", "bare", "cleared", "xp", "gp"]);

/**
 * A field's change as the row keeps it, the field read now and the row when it is written.
 * @param {HTMLInputElement | HTMLSelectElement} box
 * @returns {(row: Foray) => Partial<Foray>}
 */
function changeOf(box) {
  const { forayField: field = "" } = box.dataset;
  const value = valueOf(box) ?? (COUNTED.has(field) ? 0 : null);
  // A dungeon's encounters are all still there until someone goes in.
  if (field === "total") return ({ cleared }) => ({ total: /** @type {number | null} */ (value), ...(cleared === 0 ? { left: /** @type {number | null} */ (value) } : {}) });
  return () => ({ [field]: value });
}

/**
 * Wire the tab's fields.
 * @param {Sheet} sheet
 */
export function bindForayTab(sheet) {
  if (!game.user.isGM) return;
  bindMastery(/** @type {{actor: import("../magic/mastery.mjs").Place, element: HTMLElement}} */ (/** @type {unknown} */ (sheet)));
  bindRooms(/** @type {{actor: import("./rooms.mjs").Place, element: HTMLElement}} */ (/** @type {unknown} */ (sheet)));
  for (const box of /** @type {NodeListOf<HTMLInputElement | HTMLSelectElement>} */ (sheet.element.querySelectorAll("[data-foray-field]"))) {
    box.addEventListener("change", (event) => {
      event.stopPropagation();
      const change = changeOf(box);
      writeForay(sheet.actor, rowIdOf(box), change).catch(console.error);
    });
  }
}

/* ------------------------- the board ------------------------- */

/**
 * One labelled control of the board, with a line under it.
 * @param {string} name
 * @param {string} control
 * @param {string} [hint]
 */
const field = (name, control, hint = "") => `<div class="form-group"><label for="foray-${name}">${esc(loc(`board.${name}`))}</label>${control}${hint ? `<p class="hint">${esc(hint)}</p>` : ""}</div>`;
/**
 * @param {string} name
 * @param {number | null} value
 * @param {string | number | null} worked what a blank box stands for
 */
const box = (name, value, worked) => `<input type="number" id="foray-${name}" name="${name}" step="1" value="${value ?? ""}" placeholder="${esc(String(worked ?? "—"))}">`;

/**
 * The board of a foray: what it stands on, and what is to come of it where a hand says.
 * @param {Place} place
 * @param {Foray} row
 * @param {boolean} scouting
 * @returns {Promise<Said | null>} null when nothing is to be rolled
 */
async function askForay(place, row, scouting) {
  const worked = forayNow(place, row, { scouting, edits: {} });
  const { edits } = row;
  const rolled = loc("board.rolled");
  const outcomes = [`<option value="">${esc(rolled)}</option>`, ...tablesNow().outcomes.map(({ id, name }) => `<option value="${esc(id)}">${esc(name)}</option>`)].join("");
  const numbers = /** @type {const} */ (["strength", "steps", "modifier"]);
  const attempts = !scouting;
  return askBoard({
    title: loc("boardTitle", { name: titleOf(row) }),
    content: `<p class="hint">${esc(loc("board.hint"))}</p>
      ${field("strength", box("strength", edits.strength, worked.strength), loc("board.strengthHint", { count: String(worked.members.length) }))}
      ${attempts ? field("attempt", box("attempt", row.attempt, row.left)) : ""}
      ${field("steps", box("steps", edits.steps, signed(totalOf(worked.moved))), partsText(worked.moved))}
      ${field("modifier", box("modifier", edits.modifier, worked.modifier === null ? null : signed(worked.modifier)), partsText(worked.parts))}
      ${field("outcome", `<select id="foray-outcome" name="outcome">${outcomes}</select>`)}
      ${field("wounds", box("wounds", null, rolled))}
      ${scouting ? "" : field("share", box("share", null, rolled), loc("board.shareHint"))}`,
    read: (said) => {
      const outcome = said("outcome");
      return {
        ...Object.fromEntries(numbers.map((name) => [name, numOrNull(said(name))])),
        ...(attempts ? { attempt: numOrNull(said("attempt")) } : {}),
        outcome: typeof outcome === "string" ? outcome : "", wounds: numOrNull(said("wounds")), share: scouting ? null : numOrNull(said("share")),
      };
    },
    save: async (/** @type {Said} */ said) => {
      await writeForay(place, row.id, { edits: { strength: said.strength ?? null, steps: said.steps ?? null, modifier: said.modifier ?? null }, ...(attempts ? { attempt: said.attempt ?? null } : {}) });
    },
  });
}

/* ------------------------- the presses ------------------------- */

/**
 * A press that could not be made for want of a figure says so.
 * @param {boolean} made
 */
const sayUnmade = (made) => {
  if (!made) notifyGuidance("warn", loc("notMade"));
};

/**
 * @param {boolean} scouting
 */
const goPress = (scouting) => foraySet.command(
  /**
   * @param {Place} place
   * @param {Foray} row
   * @param {Event} event
   */
  async (place, row, event) => {
    // The board's figures are laid over none saved, so one cleared on it is worked out again.
    const said = asksBoard(event) ? await askForay(place, row, scouting) : {};
    if (said === null) return;
    const asked = asksBoard(event) ? { ...row, edits: { strength: null, steps: null, modifier: null } } : row;
    sayUnmade(await goForay(place, asked, said, { scouting }));
  },
);

const pressGo = goPress(false);
const pressScout = goPress(true);
const pressRoll = foraySet.command(async (/** @type {Place} */ place, /** @type {Foray} */ row) => {
  sayUnmade(await rollDungeon(place, row));
});
const pressRestock = foraySet.command(async (/** @type {Place} */ place, /** @type {Foray} */ row) => {
  sayUnmade(await restock(place, row));
});
const pressHome = foraySet.command(async (/** @type {Place} */ place, /** @type {Foray} */ row) => {
  await takeHome(place, row);
});

/** What is being typed is kept before a press reads the place. */
const settle = (/** @type {Sheet} */ sheet) => landTyped(sheet, "[data-foray-field]", (/** @type {HTMLInputElement} */ typing) => writeForay(sheet.actor, rowIdOf(typing), changeOf(typing)));

/**
 * A press on one row.
 * @param {(place: Place, row: Foray, event: Event, target: HTMLElement) => unknown} press
 * @returns {(this: Sheet, event: Event, target: HTMLElement) => Promise<void>}
 */
const onRow = (press) => async function pressed(event, target) {
  if (!game.user.isGM) return;
  const id = rowIdOf(target);
  await settle(this);
  const row = this.actor.system.forays.find((held) => held.id === id);
  if (row) await press(this.actor, row, event, target);
};

/** @type {(this: Sheet) => Promise<void>} */
async function addDungeon() {
  if (!game.user.isGM) return;
  await settle(this);
  await writeRows(this.actor, (rows) => [...rows, { id: foundry.utils.randomID(), partyId: rows.at(-1)?.partyId ?? partiesNow()[0]?.id ?? "" }]);
}

/** The tab's presses, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const FORAY_TAB_ACTIONS = {
  ...ROOM_ACTIONS,
  ...MASTERY_ACTIONS,
  /**
   * @this {Sheet}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  showRow(_event, target) {
    shownOn.get(this)?.show(this.element, target);
  },
  forayAddDungeon: addDungeon,
  /** @this {Sheet} */
  async forayAddWilds() {
    await settle(this);
    await openFightAt(this.actor);
  },
  /**
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  forayOpenFight(_event, target) {
    /** @type {{sheet?: {render: (options: object) => unknown}} | null} */ (docOf(target.dataset["uuid"] ?? ""))?.sheet?.render({ force: true });
  },
  forayGo: rollAction(onRow(pressGo)),
  forayScout: rollAction(onRow(pressScout)),
  forayRoll: onRow(pressRoll),
  forayRestock: onRow(pressRestock),
  forayHome: onRow(pressHome),
  forayGoes: onRow((place, row, _event, target) => {
    const uuid = target.dataset["uuid"] ?? "";
    return writeForay(place, row.id, ({ out }) => ({ out: out.includes(uuid) ? out.filter((held) => held !== uuid) : [...out, uuid] }));
  }),
  forayDelete: onRow((place, row) => writeRows(place, (rows) => rows.filter(({ id }) => id !== row.id))),
};
