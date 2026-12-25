// @ts-check
/* global foundry, game */
/**
 * The Sieges tab of a place, which only the Judge is shown: a card for each
 * siege with the stronghold, both armies' engines and the mines, and the presses
 * that close it off, let its days pass and begin the assault (`siege.mjs`). A
 * click does it as it stands; a right click opens its figures first. A field
 * writes by its own listener and stops the event there, so the sheet's own form
 * never sees it.
 */
import { confirmDelete } from "../lib/confirm-delete.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { askBoard, asksBoard, rollAction } from "../lib/throw-dialog.mjs";
import { landTyped } from "../lib/typing-kept.mjs";
import { escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";
import { SIDES } from "./battle-logic.mjs";
import { BRUTES, ENGINES, HIJINKS, MATERIALS, SITES, blockadeNeeds, hijinkParts, isDug, mineDays } from "./siege-logic.mjs";
import { SIEGE_PREFIX, attemptHijink, beginAssault, canBesiege, closeOff, fireMine, passDays, reckonLength, siegeSet, siegeTables, siegeTitle, sizeUp, stateLine, strikeWalls, writeSiege, writeSieges } from "./siege.mjs";

/** @typedef {import("./siege-logic.mjs").Siege} Siege */
/** @typedef {import("./siege-logic.mjs").EngineRow} EngineRow */
/** @typedef {import("./siege-logic.mjs").Mine} Mine */
/** @typedef {import("./siege.mjs").Place} Place */
/** @typedef {{actor: Place, element: HTMLElement}} Sheet */

const loc = makeLoc(SIEGE_PREFIX);

/* ------------------------- what the tab draws ------------------------- */

/**
 * @param {string} group where the choices' names are kept
 * @param {readonly string[]} values
 * @param {string} chosen
 */
const options = (group, values, chosen) => values.map((value) => ({ value, label: value === "" ? "—" : loc(`${group}.${value}`), selected: value === chosen }));

/**
 * Fill the sheet's context for the tab, once its tables have been asked for.
 * @param {Sheet} sheet
 * @param {Record<string, unknown>} context
 */
export async function prepareSieges(sheet, context) {
  if (!game.user.isGM) return;
  await siegeSet.load();
  const ready = canBesiege();
  const { figures } = siegeTables();
  context["sieges"] = {
    ready,
    blank: ready ? "" : loc("blank"),
    rows: sheet.actor.system.sieges.map((siege) => {
      const needs = blockadeNeeds(siege, figures);
      return {
        ...siege,
        title: siegeTitle(siege),
        materials: options("material", MATERIALS, siege.material),
        sites: options("site", ["", ...SITES], siege.site),
        state: ready ? stateLine(siege) : "",
        needs: ready && siege.capacity ? loc("needs", { units: String(needs.units), ships: String(needs.ships), feet: String(needs.round), gp: gpText(needs.cost) }) : "",
        engines: siege.engines.map((row) => ({ ...row, sides: options("side", SIDES, row.side), kinds: options("engine", ENGINES, row.engine) })),
        mines: siege.mines.map((mine) => {
          const days = mineDays(mine, figures);
          return { ...mine, dug: isDug(mine, figures), left: days === null ? "—" : loc("daysLeft", { n: String(days) }) };
        }),
      };
    }),
  };
}

/**
 * How many sieges are listed, for the tab's own label.
 * @param {Record<string, unknown>} context
 */
export const siegeCount = (context) => /** @type {{rows: unknown[]} | undefined} */ (context["sieges"])?.rows.length;

/* ------------------------- its fields ------------------------- */

const idIn = (/** @type {HTMLElement} */ control, /** @type {"siegeId" | "engineId" | "mineId"} */ key) => {
  const attribute = { siegeId: "[data-siege-id]", engineId: "[data-engine-id]", mineId: "[data-mine-id]" }[key];
  return /** @type {HTMLElement | null} */ (control.closest(attribute))?.dataset[key] ?? "";
};

/** Figures a blank leaves unsaid; any other number a blank makes nothing. */
const BLANKABLE = new Set(["value", "shp", "capacity", "weekly", "length"]);

/** @typedef {HTMLInputElement | HTMLSelectElement} Box */

/**
 * What a box holds, typed as its field is.
 * @returns {string | number | boolean | null}
 */
function valueIn(/** @type {Box} */ box, /** @type {string} */ field) {
  if (box.type === "checkbox") return /** @type {HTMLInputElement} */ (box).checked;
  if (box.type === "number") return numOrNull(box.value) ?? (BLANKABLE.has(field) ? null : 0);
  return box.value.trim();
}

/**
 * Change one row of a siege's engines or mines.
 * @template {{id: string}} T
 * @param {T[]} rows
 * @param {string} id
 * @param {(row: T) => Partial<T>} change
 */
const changed = (rows, id, change) => rows.map((row) => (row.id === id ? { ...row, ...change(row) } : row));

/**
 * Write what a field of a siege, one of its engines or one of its mines holds.
 * @param {Place} actor
 * @param {Box} box
 */
async function keep(actor, box) {
  const field = box.dataset["siegeField"] ?? "";
  const change = { [field]: valueIn(box, field) };
  const [engineId, mineId] = [idIn(box, "engineId"), idIn(box, "mineId")];
  await writeSiege(actor, idIn(box, "siegeId"), (siege) => {
    if (engineId) return { engines: changed(siege.engines, engineId, () => change) };
    return mineId ? { mines: changed(siege.mines, mineId, () => change) } : change;
  });
}

/**
 * Wire the tab's fields.
 * @param {Sheet} sheet
 */
export function bindSieges({ actor, element }) {
  for (const box of /** @type {NodeListOf<Box>} */ (element.querySelectorAll("[data-siege-field]"))) {
    box.addEventListener("change", (event) => {
      event.stopPropagation();
      keep(actor, box).catch(console.error);
    });
  }
}

/* ------------------------- its windows ------------------------- */

/**
 * @param {string} name
 * @param {{value?: string | number | null, type?: "number" | "text", min?: number}} [how]
 */
const inputRow = (name, { value = "", type = "number", min } = {}) => `<div class="form-group"><label for="siege-${name}">${esc(loc(`board.${name}`))}</label><input type="${type}" id="siege-${name}" name="${name}"${type === "number" ? ' step="1"' : ""}${min === undefined ? "" : ` min="${min}"`} value="${esc(String(value ?? ""))}" placeholder="—"></div>`;
/**
 * @param {string} name
 * @param {{value: string, label: string, selected?: boolean}[]} choices
 */
const pickRow = (name, choices) => `<div class="form-group"><label for="siege-${name}">${esc(loc(`board.${name}`))}</label><select id="siege-${name}" name="${name}">${choices.map(({ value, label, selected }) => `<option value="${esc(value)}"${selected ? " selected" : ""}>${esc(label)}</option>`).join("")}</select></div>`;
const hint = (/** @type {string} */ text) => `<p class="hint">${esc(text)}</p>`;
const titled = (/** @type {Siege} */ siege, /** @type {string} */ step) => loc("boardTitle", { step, name: siegeTitle(siege) });

/** @returns {Promise<{days: number, ammunition: number} | null>} */
const askDays = (/** @type {Place} */ place, /** @type {Siege} */ siege) => askBoard({
  title: titled(siege, loc("day")),
  content: `${hint(loc("board.dayHint"))}${inputRow("days", { value: 1, min: 1 })}${inputRow("ammunition", { value: siege.ammunition, min: 0 })}`,
  read: (said) => ({ days: Math.max(1, numOrNull(said("days")) ?? 1), ammunition: numOrNull(said("ammunition")) ?? siege.ammunition }),
  save: ({ ammunition }) => writeSiege(place, siege.id, () => ({ ammunition })),
});

/** @returns {Promise<{dice: string, petard: string, more: number} | null>} */
const askMine = (/** @type {Place} */ place, /** @type {Siege} */ siege, /** @type {Mine} */ mine) => askBoard({
  title: titled(siege, loc("fire")),
  content: `${hint(loc("board.fireHint"))}${inputRow("dice", { value: siegeTables().dice.mine ?? "", type: "text" })}${inputRow("petard", { value: mine.petard, type: "text" })}${inputRow("more", { value: 0 })}`,
  read: (said) => ({ dice: /** @type {string} */ (said("dice")).trim(), petard: /** @type {string} */ (said("petard")).trim(), more: numOrNull(said("more")) ?? 0 }),
  save: ({ petard }) => writeSiege(place, siege.id, ({ mines }) => ({ mines: changed(mines, mine.id, () => ({ petard })) })),
});

/** @returns {Promise<{source: string, dealt: number, feet: number | null, shp: number | null} | null>} */
function askStrike(/** @type {Siege} */ siege) {
  const sources = [...siegeTables().spells.map(({ id, name }) => ({ value: id, label: name })), ...["spell", ...BRUTES].map((id) => ({ value: id, label: loc(`source.${id}`) }))];
  return askBoard({
    title: titled(siege, loc("strike")),
    content: `${hint(loc("board.strikeHint"))}${pickRow("source", sources)}${inputRow("dealt", { value: 0, min: 0 })}${inputRow("feet", { min: 0 })}${inputRow("shp", { min: 0 })}`,
    read: (said) => ({ source: String(said("source")), dealt: numOrNull(said("dealt")) ?? 0, feet: numOrNull(said("feet")), shp: numOrNull(said("shp")) }),
  });
}

/** @returns {Promise<import("./siege.mjs").Attempt | null>} */
function askHijink(/** @type {Siege} */ siege) {
  const against = HIJINKS.map((kind) => `${loc(`hijink.${kind}`)} ${hijinkParts(kind, { siege, extra: 0, figures: siegeTables().figures }).reduce((sum, { value }) => sum + value, 0)}`).join(", ");
  return askBoard({
    title: titled(siege, loc("hijink.title")),
    content: `${hint(loc("board.hijinkHint", { against }))}${pickRow("kind", options("hijink", HIJINKS, "sabotage"))}${inputRow("target", { min: 1 })}${inputRow("level", { value: 1, min: 0 })}${inputRow("extra", { value: 0, min: 0 })}${inputRow("modifier", { value: 0 })}`,
    read: (said) => ({ kind: String(said("kind")), ...{ target: numOrNull(said("target")) ?? 0, level: numOrNull(said("level")) ?? 0, extra: numOrNull(said("extra")) ?? 0, modifier: numOrNull(said("modifier")) ?? 0 } }),
  });
}

/* ------------------------- the presses ------------------------- */

/** What is being typed is kept before a press reads the place. */
const settle = (/** @type {Sheet} */ sheet) => landTyped(sheet, "[data-siege-field]", (/** @type {Box} */ box) => keep(sheet.actor, box));

/** @typedef {(place: Place, siege: Siege, how: {event: Event, target: HTMLElement}) => unknown} Press */

/**
 * A press on one siege, its tables read first; one that needs the pages says so without them.
 * @param {Press} press
 * @param {{reads?: boolean}} [how]
 * @returns {(this: Sheet, event: Event, target: HTMLElement) => Promise<void>}
 */
const onSiege = (press, { reads = false } = {}) => {
  const ready = siegeSet.command(press);
  return async function pressed(event, target) {
    if (!game.user.isGM) return;
    const id = idIn(target, "siegeId");
    await settle(this);
    const siege = this.actor.system.sieges.find((held) => held.id === id);
    if (!siege) return;
    if (reads && !canBesiege()) notifyGuidance("warn", loc("blank"));
    else await ready(this.actor, siege, { event, target });
  };
};

const mineAt = (/** @type {Siege} */ siege, /** @type {HTMLElement} */ target) => siege.mines.find(({ id }) => id === idIn(target, "mineId"));
/** @type {() => EngineRow} */
const freshEngine = () => ({ id: foundry.utils.randomID(), side: "a", engine: "lightCatapult", count: 1, firing: true });
/** @type {() => Mine} */
const freshMine = () => ({ id: foundry.utils.randomID(), name: "", rate: 0, counter: 0, done: 0, petard: "" });

/** The tab's presses, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const SIEGE_ACTIONS = {
  /** @this {Sheet} */
  async siegeAdd() {
    if (!game.user.isGM) return;
    await settle(this);
    await writeSieges(this.actor, (all) => [{ id: foundry.utils.randomID() }, ...all]);
  },
  siegeDelete: onSiege(async (place, siege) => {
    if (await confirmDelete({ text: loc("remove", { name: siegeTitle(siege) }) })) await writeSieges(place, (all) => all.filter(({ id }) => id !== siege.id));
  }),
  siegeAddEngine: onSiege((place, siege) => writeSiege(place, siege.id, ({ engines }) => ({ engines: [...engines, freshEngine()] }))),
  siegeDropEngine: onSiege((place, siege, { target }) => writeSiege(place, siege.id, ({ engines }) => ({ engines: engines.filter(({ id }) => id !== idIn(target, "engineId")) }))),
  siegeFiring: onSiege((place, siege, { target }) => writeSiege(place, siege.id, ({ engines }) => ({ engines: changed(engines, idIn(target, "engineId"), ({ firing }) => ({ firing: !firing })) }))),
  siegeAddMine: onSiege((place, siege) => writeSiege(place, siege.id, ({ mines }) => ({ mines: [...mines, freshMine()] }))),
  siegeDropMine: onSiege((place, siege, { target }) => writeSiege(place, siege.id, ({ mines }) => ({ mines: mines.filter(({ id }) => id !== idIn(target, "mineId")) }))),
  siegeSize: onSiege(async (place, siege) => {
    if (!(await sizeUp(place, siege))) notifyGuidance("warn", loc("noValue"));
  }, { reads: true }),
  siegeClose: onSiege((place, siege) => closeOff(place, siege), { reads: true }),
  siegeLong: onSiege((place, siege) => reckonLength(place, siege), { reads: true }),
  siegeAssault: onSiege(async (place, siege) => {
    await beginAssault(place, siege);
    notifyGuidance("info", loc("assaultReady"));
  }, { reads: true }),
  siegeDay: rollAction(onSiege(async (place, siege, { event }) => {
    const said = asksBoard(event) ? await askDays(place, siege) : {};
    if (said) await passDays(place, siege, said);
  }, { reads: true })),
  siegeFire: rollAction(onSiege(async (place, siege, { event, target }) => {
    const mine = mineAt(siege, target);
    if (!mine) return;
    const said = asksBoard(event) ? await askMine(place, siege, mine) : {};
    if (said && !(await fireMine(place, siege, { mine, ...said }))) notifyGuidance("warn", loc("noDice"));
  }, { reads: true })),
  siegeStrike: rollAction(onSiege(async (place, siege) => {
    const said = await askStrike(siege);
    if (said) await strikeWalls(place, siege, said);
  }, { reads: true })),
  siegeHijink: rollAction(onSiege(async (place, siege) => {
    const said = await askHijink(siege);
    if (said) await attemptHijink(place, siege, said);
  }, { reads: true })),
};
