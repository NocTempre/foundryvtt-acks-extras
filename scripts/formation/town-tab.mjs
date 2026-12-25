// @ts-check
/* global game */
/**
 * The settlement's own block on the Buildings tab, which only the Judge is
 * shown: how large it is, who of note lives there and what it holds, with the
 * press that works it out (`town.mjs`). A click fills what is blank; a right
 * click opens what it is worked out from. A field writes by its own listener
 * and stops the event there, so the sheet's own form never sees it.
 */
import { notifyGuidance } from "../lib/notify.mjs";
import { askBoard, asksBoard, rollAction } from "../lib/throw-dialog.mjs";
import { landTyped } from "../lib/typing-kept.mjs";
import { escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";
import { TOWN_PREFIX, basisOf, canConstruct, constructTown, townSet, townTables, writeTown } from "./town.mjs";
import { TOWN_CLASSES, TOWN_FIGURES, TOWN_SHAPES, sizeOf, totalsOf } from "./town-logic.mjs";

/** @typedef {import("./town.mjs").TownPlace} TownPlace */
/** @typedef {import("./town.mjs").TownPlan} TownPlan */
/** @typedef {{actor: TownPlace, element: HTMLElement}} Sheet */
/** @typedef {HTMLInputElement | HTMLSelectElement} Box */

const loc = makeLoc(TOWN_PREFIX);

/** The plan's figures, a blank being the place's own market. */
const PLAN = Object.freeze(/** @type {const} */ (["families", "marketClass"]));

const shapes = (/** @type {string} */ chosen) => TOWN_SHAPES.map((value) => ({ value, label: loc(`shape.${value}`), selected: value === chosen }));

/**
 * The plan's fields: what each holds, and what a blank stands for.
 * @param {TownPlace} place
 */
function planFields(place) {
  const { town } = place.system;
  const own = basisOf(place, { ...town, families: null, marketClass: null });
  return PLAN.map((key) => ({ key, value: town[key] ?? "", placeholder: own[key] ?? "—", label: loc(`field.${key}`), tip: loc(`tip.${key}`) }));
}

/**
 * Fill the sheet's context for the block, once its tables have been asked for.
 * @param {Sheet} sheet
 * @param {Record<string, unknown>} context
 */
export async function prepareTown({ actor }, context) {
  if (!game.user.isGM) return;
  await townSet.load();
  const { town } = actor.system;
  const { families } = basisOf(actor, town);
  const size = families === null ? null : sizeOf(townTables().sizes, families);
  context["town"] = {
    blank: canConstruct() ? "" : loc("blank"),
    plan: planFields(actor),
    shapes: shapes(town.shape),
    reach: size ? [size.name, size[town.shape]].filter(Boolean).join(": ") : "",
    heads: TOWN_CLASSES.map((key) => loc(`class.${key}`)),
    levels: town.roster.map((row, at) => ({ at, level: row.level, cells: TOWN_CLASSES.map((key) => ({ key, count: row[key], label: loc("countOf", { name: loc(`class.${key}`), level: String(row.level) }) })) })),
    totals: totalsOf(town.roster).map(({ total }) => total),
    figures: TOWN_FIGURES.map((key) => ({ key, value: town.figures[key] ?? "", label: loc(`figure.${key}`), tip: loc(`tip.${key}`) })),
  };
}

/**
 * Write what a field of the block holds.
 * @param {TownPlace} place
 * @param {Box} box
 */
async function keep(place, box) {
  const { town: key = "", townFigure: figure, townAt: at } = box.dataset;
  const count = numOrNull(box.value);
  await writeTown(place, (held) => {
    if (figure) return { figures: { ...held.figures, [figure]: count } };
    if (at) return { roster: held.roster.map((row, i) => (i === Number(at) ? { ...row, [key]: count ?? 0 } : row)) };
    return { [key]: key === "shape" ? box.value : count };
  });
}

const BOXES = "[data-town], [data-town-figure]";

/**
 * Wire the block's fields.
 * @param {Sheet} sheet
 */
export function bindTown({ actor, element }) {
  for (const box of /** @type {NodeListOf<Box>} */ (element.querySelectorAll(BOXES))) {
    box.addEventListener("change", (event) => {
      event.stopPropagation();
      keep(actor, box).catch(console.error);
    });
  }
}

/**
 * The board: what the settlement is worked out from, and whether what is recorded gives way.
 * @param {TownPlace} place
 * @returns {Promise<(TownPlan & {anew: boolean}) | null>} null when nothing is to be worked out
 */
function askTown(place) {
  const fields = planFields(place).map(({ key, value, placeholder, label, tip }) => `<div class="form-group"><label for="town-${key}">${esc(label)}</label>
    <input type="number" id="town-${key}" name="${key}" min="1" step="1" value="${value}" placeholder="${placeholder}"><p class="hint">${esc(tip)}</p></div>`).join("");
  const options = shapes(place.system.town.shape).map(({ value, label, selected }) => `<option value="${value}"${selected ? " selected" : ""}>${esc(label)}</option>`).join("");
  return askBoard({
    title: loc("boardTitle", { name: place.name }),
    content: `${fields}<div class="form-group"><label for="town-shape">${esc(loc("field.shape"))}</label><select id="town-shape" name="shape">${options}</select></div>
      <div class="form-group"><label for="town-anew">${esc(loc("field.anew"))}</label><input type="checkbox" id="town-anew" name="anew"></div>`,
    read: (said) => ({ families: numOrNull(said("families")), marketClass: numOrNull(said("marketClass")), shape: /** @type {TownPlan["shape"]} */ (said("shape")), anew: said("anew") === "1" }),
    save: async ({ anew: _once, ...plan }) => {
      await writeTown(place, () => plan);
    },
  });
}

const pressTown = townSet.command(async (/** @type {TownPlace} */ place, /** @type {Event} */ event) => {
  const { families, marketClass, shape } = place.system.town;
  const said = asksBoard(event) ? await askTown(place) : { families, marketClass, shape };
  const why = said ? await constructTown(place, said) : "";
  if (why) notifyGuidance("warn", loc(why));
});

/** What is being typed is kept before a press reads the place. */
const settle = (/** @type {Sheet} */ sheet) => landTyped(sheet, BOXES, (/** @type {Box} */ box) => keep(sheet.actor, box));

/** The block's presses, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const TOWN_ACTIONS = {
  townWork: rollAction(/** @type {(this: Sheet, event: Event) => Promise<void>} */ (async function work(event) {
    if (!game.user.isGM) return;
    await settle(this);
    await pressTown(this.actor, event);
  })),
  /**
   * One more level of the roster, for a hand to fill.
   * @this {Sheet}
   */
  async townLevel() {
    if (!game.user.isGM) return;
    await settle(this);
    await writeTown(this.actor, ({ roster }) => ({ roster: [...roster, /** @type {import("./town-logic.mjs").RosterRow} */ ({ level: (roster.at(-1)?.level ?? 0) + 1, ...Object.fromEntries(TOWN_CLASSES.map((key) => [key, 0])) })] }));
  },
};
