// @ts-check
/* global game, foundry */
/**
 * The Forays tab of a place, which only the Judge is shown: a row for each level
 * of its dungeon and each group of monsters met about it, with the presses that
 * settle them (`foray.mjs`). A click runs a press on what the row shows; a right
 * click on a foray opens its figures first. A field writes by its own listener
 * and stops the event there, so the sheet's own form never sees it.
 */
import { askOne } from "../lib/ask.mjs";
import { bindHeld, bindSockets, heldView, socketView } from "../lib/document-socket.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { signed } from "../lib/frame-model.mjs";
import { creatureOrGroupChoices, isCreatureOrGroup } from "../lib/library-choices.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { ShownRows } from "../lib/shown-rows.mjs";
import { askBoard, asksBoard, rollAction } from "../lib/throw-dialog.mjs";
import { landTyped } from "../lib/typing-kept.mjs";
import { escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";
import { dangerOf, homeWith, mostParts, totalOf } from "./foray-logic.mjs";
import { MASTERY_ACTIONS, bindMastery, masteryView } from "../magic/mastery.mjs";
import { ROOM_ACTIONS, bindRooms, roomsView } from "./rooms-tab.mjs";
import { FORAY_PREFIX, STARTS, basisText, companyOf, daysSince, foraySet, forayNow, goForay, partiesNow, partsText, restock, rollDungeon, splitForay, tablesNow, takeHome, titleOf, writeForay, writeRows } from "./foray.mjs";
import { forayUnitsOf } from "./unit-source.mjs";

/** @typedef {import("./foray-logic.mjs").Foray} Foray */
/** @typedef {import("./foray-logic.mjs").Unit} Unit */
/** @typedef {import("./foray.mjs").Place} Place */
/** @typedef {import("./foray.mjs").Said} Said */
/** @typedef {{actor: Place, element: HTMLElement, isEditable: boolean}} Sheet */

const loc = makeLoc(FORAY_PREFIX);
/** Names the sockets of a unit brought and of the next a foray is given. */
const [UNIT_SOCKET, NEXT_SOCKET] = ["foray-unit-", "foray-next-"];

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
    ready, scouts: ready, days, splits: false,
    fresh: !row.done && (blank || (row.from !== "" && row.travel === null)),
    owes: !row.done && days > 0 && (row.left ?? 0) < (row.total ?? 0),
  };
}

/**
 * Which of a wilderness encounter's presses have anything to do.
 * @param {Foray} row
 * @param {boolean} ready
 * @param {number | null} challenge
 */
const wildPresses = (row, ready, challenge) => ({ ready, scouts: false, fresh: false, owes: false, splits: !row.done && row.split === null && mostParts(challenge, tablesNow().figures) > 1 });

/**
 * @param {Place} place
 * @param {Foray} row
 */
function rowView(place, row) {
  const tables = tablesNow();
  const now = forayNow(place, row);
  const home = homeWith(tables, row);
  const danger = dangerOf(tables, { ...row, level: null, challenge: null });
  const wild = row.kind === "wilderness";
  const ready = !row.done && now.modifier !== null && (row.left ?? 0) > 0 && now.members.length > 0;
  return {
    ...row,
    title: titleOf(row),
    kindName: loc(`kind.${row.kind}`),
    wild,
    units: row.units.map((unit) => ({ ...unit, held: heldView({ key: `${UNIT_SOCKET}${unit.id}`, legend: loc("unit"), uuid: unit.uuid ?? "", name: unit.name || loc("unit") }) })),
    next: socketView({ key: `${NEXT_SOCKET}${row.id}`, legend: loc("nextUnit"), hint: loc("dropUnitHere"), listed: true }),
    parties: options(partiesNow(), row.partyId),
    sizes: options(tables.sizes, row.size),
    starts: options(Object.keys(STARTS).map((id) => ({ id, name: game.i18n.localize(`ACKS-DOMAINS.incursion.territory.${id}`) })), row.from),
    company: companyOf(row).map((member) => ({ ...member, mayRear: wild && member.going, standsRear: member.rear && member.going })),
    workedLevel: danger.level ?? "",
    workedChallenge: dangerOf(tables, { ...row, challenge: null }).challenge ?? "",
    basis: ready ? loc(wild ? "nextWild" : "next", { count: String(now.count), strength: String(now.strength), modifier: signed(now.modifier ?? 0), basis: basisText(now) }) : loc(row.done ? "doneHint" : missingOf(row, now)),
    totals: loc("totals", { cleared: String(row.cleared), xp: String(row.xp), gp: gpText(row.gp) }),
    homeHint: loc(home.whole ? "homeWhole" : "homePart", { gp: gpText(home.gp) }),
    ...(row.kind === "dungeon" ? dungeonPresses(row, ready) : wildPresses(row, ready, now.challenge)),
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
  if (row.kind === "dungeon" && row.total === null) return "need.dungeon";
  if (now.level === null) return row.kind === "dungeon" ? "need.dungeon" : "need.monsters";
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
const COUNTED = new Set(["weary", "situational", "bare", "cleared", "xp", "gp", "strength"]);

/**
 * A field's change as the row keeps it, the field read now and the row when it is written.
 * @param {HTMLInputElement | HTMLSelectElement} box
 * @returns {(row: Foray) => Partial<Foray>}
 */
function changeOf(box) {
  const { forayField: field = "", forayUnit: unit } = box.dataset;
  const value = valueOf(box) ?? (COUNTED.has(field) ? 0 : null);
  if (unit) return (row) => ({ units: row.units.map((held) => (held.id === unit ? { ...held, [field]: value } : held)) });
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
  const { forays } = sheet.actor.system;
  bindHeld(sheet.element, forays.flatMap(({ units }) => units.map(({ id }) => `${UNIT_SOCKET}${id}`)));
  bindSockets(sheet.element, Object.fromEntries(forays.map((row) => [`${NEXT_SOCKET}${row.id}`, {
    takes: isCreatureOrGroup, refusal: loc("dropUnitHere"), choices: creatureOrGroupChoices, write: async (/** @type {string} */ uuid) => {
      const brought = await forayUnitsOf(uuid);
      await writeForay(sheet.actor, row.id, ({ units }) => ({ units: [...units, ...brought] }));
    },
  }])));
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
  const attempts = row.kind === "dungeon" && !scouting;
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
const pressSplit = foraySet.command(async (/** @type {Place} */ place, /** @type {Foray} */ row) => {
  sayUnmade(await splitForay(place, row));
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

/**
 * A press that turns a member's name on or off one of the row's lists.
 * @param {"out" | "rear"} list
 */
const toggles = (list) => onRow((place, row, _event, target) => {
  const uuid = target.dataset["uuid"] ?? "";
  return writeForay(place, row.id, (now) => ({ [list]: now[list].includes(uuid) ? now[list].filter((held) => held !== uuid) : [...now[list], uuid] }));
});

/**
 * @param {Foray["kind"]} kind
 * @returns {(this: Sheet) => Promise<void>}
 */
const adds = (kind) => async function added() {
  if (!game.user.isGM) return;
  await settle(this);
  const met = kind === "wilderness" ? { total: 1, left: 1 } : {};
  await writeRows(this.actor, (rows) => [...rows, { id: foundry.utils.randomID(), kind, partyId: rows.at(-1)?.partyId ?? partiesNow()[0]?.id ?? "", ...met }]);
};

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
  forayAddDungeon: adds("dungeon"),
  forayAddWilds: adds("wilderness"),
  forayGo: rollAction(onRow(pressGo)),
  forayScout: rollAction(onRow(pressScout)),
  forayRoll: onRow(pressRoll),
  forayRestock: onRow(pressRestock),
  foraySplit: onRow(pressSplit),
  forayHome: onRow(pressHome),
  forayGoes: toggles("out"),
  forayRear: toggles("rear"),
  forayDelete: onRow((place, row) => writeRows(place, (rows) => rows.filter(({ id }) => id !== row.id))),
  forayAddUnit: onRow((place, row) => writeForay(place, row.id, ({ units }) => ({ units: [...units, { id: foundry.utils.randomID(), name: "", br: null, level: null, strength: 100, save: null }] }))),
  forayNameUnit: onRow(async (place, row, _event, target) => {
    const id = target.dataset["unit"];
    const said = await askOne({ title: loc("nameUnit"), label: loc("unitLabel"), value: row.units.find((unit) => unit.id === id)?.name ?? "", trim: true });
    if (said !== null) await writeForay(place, row.id, ({ units }) => ({ units: units.map((unit) => (unit.id === id ? { ...unit, name: said } : unit)) }));
  }),
  forayDropUnit: onRow((place, row, _event, target) => writeForay(place, row.id, ({ units }) => ({ units: units.filter(({ id }) => id !== target.dataset["unit"]) }))),
};
