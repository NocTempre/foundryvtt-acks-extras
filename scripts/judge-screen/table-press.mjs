// @ts-check
/* global game */
/**
 * What a press on a drawn table does, wherever the table stands: on its page in
 * the drawer, or popped out in a window of its own (`table-window.mjs`).
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { asksBoard } from "../lib/throw-dialog.mjs";
import { makeLoc } from "../lib/util.mjs";
import { artOf } from "../lib/scene-art.mjs";
import { isHeading, isPicture, spotKey, spotOf } from "./blocks.mjs";
import { linesOf, readBlock } from "./pages.mjs";
import { blockLabel, heldModifiers, runSpot } from "./rolls.mjs";
import { changedIds, LANG } from "./state.mjs";
import { chosenPayer, runTool, takesPicks } from "./tools.mjs";

/** @typedef {import("./blocks.mjs").Spot} Spot */

const loc = makeLoc(LANG);

/**
 * What a press on a block's heading or on one of its lines does, in words.
 * @param {import("./blocks.mjs").Block} block
 * @param {boolean} heading
 * @param {boolean} [title] the block's own title, and not a column's heading
 * @returns {string}
 */
function pressTip(block, heading, title = false) {
  const { tool, press, mode } = block;
  if (isPicture(block)) return loc("magnify", { name: blockLabel(block) });
  if (tool === "saves" && title) return loc("tool.savesTitle");
  if (tool !== undefined && (press === true || heading)) return loc(`tool.${tool}`);
  return loc(heading && ["auto", "mod", "price"].includes(mode) ? "does.line" : `does.${mode}`);
}

/**
 * Work a press: the module's own tool for a heading and for a table whose lines
 * are its choices, else the screen's own throw of what the page prints. Picks a
 * tool cannot take keep the throw on the page.
 * @param {Spot} spot
 * @param {unknown} event
 */
async function pressSpot(spot, event) {
  const { block } = spot;
  const { tool } = block;
  const isTools = tool !== undefined && (block.press === true || isHeading(spot));
  const isBlocked = heldModifiers().length > 0 && !takesPicks(tool) && ["band", "cols"].includes(block.mode);
  if (tool !== undefined && isTools && !isBlocked && (await runTool(tool, { spot, lines: await linesOf(block), event }))) return;
  await runSpot(spot, event, { payer: chosenPayer });
}

/**
 * What a table is drawn from now (`page-view.mjs`): the lines read, the diagrams, the picks and the saved changes.
 * @returns {Parameters<typeof import("./page-view.mjs").blockView>[1]}
 */
export const drawnFrom = () => ({
  read: readBlock,
  artOf: ({ id }) => artOf(`diagram-${id}`),
  label: blockLabel,
  tip: pressTip,
  held: new Set(heldModifiers().map(({ key }) => key)),
  changed: new Set(changedIds()),
});

/**
 * The cell an arrow key leads to, within its table.
 * @param {HTMLElement} cell
 * @param {string} key
 * @returns {HTMLElement | null}
 */
function stepFrom(cell, key) {
  if (key === "ArrowLeft") return /** @type {HTMLElement | null} */ (cell.previousElementSibling);
  if (key === "ArrowRight") return /** @type {HTMLElement | null} */ (cell.nextElementSibling);
  const rows = [...(cell.closest("table")?.querySelectorAll("tr") ?? [])];
  const line = rows[rows.findIndex((row) => row.contains(cell)) + (key === "ArrowDown" ? 1 : -1)];
  const at = [...(cell.parentElement?.children ?? [])].indexOf(cell);
  return /** @type {HTMLElement | null} */ (line?.children[Math.min(at, line.children.length - 1)] ?? null);
}

/**
 * The spots being worked, so a second press on one waits for the first.
 * @type {Set<string>}
 */
const busy = new Set();

/**
 * @param {Spot} spot
 * @param {Event} event
 */
async function work(spot, event) {
  const key = spotKey(spot);
  if (busy.has(key)) return;
  busy.add(key);
  if (asksBoard(event)) game.tooltip.deactivate();
  try {
    await pressSpot(spot, event);
  } catch (error) {
    notifyGuidance("error", loc("failed", { name: blockLabel(spot.block) }));
    console.error(`${MODULE_ID} | a press on the Judge's screen failed (${key})`, error);
  } finally {
    busy.delete(key);
  }
}

/**
 * Hear the tables in an element once: a press works the line under it, and the arrow keys walk its cells.
 * @param {HTMLElement} root
 */
export function hearTables(root) {
  if (root.dataset["heard"]) return;
  root.dataset["heard"] = "1";
  // One cell of each table is in the tab order, and the arrow keys lead from it.
  for (const table of root.querySelectorAll("table")) table.querySelector("[data-spot]")?.setAttribute("tabindex", "0");
  /**
   * @param {Event} event
   * @returns {HTMLElement | null}
   */
  const at = (event) => /** @type {HTMLElement} */ (event.target).closest("[data-spot]");
  /** @param {Event} event */
  const press = (event) => {
    const spot = spotOf(at(event)?.dataset["spot"] ?? "");
    // A diagram with nothing to work pops out by its own action.
    if (!spot || isPicture(spot.block)) return;
    event.preventDefault();
    event.stopPropagation();
    void work(spot, event);
  };
  root.addEventListener("click", press);
  root.addEventListener("contextmenu", press);
  root.addEventListener("keydown", (event) => {
    const cell = at(event);
    if (!cell || cell.localName === "button") return;
    if (event.key === "Enter" || event.key === " ") press(event);
    else if (event.key.startsWith("Arrow")) {
      event.preventDefault();
      event.stopPropagation();
      stepFrom(cell, event.key)?.focus();
    }
  });
}
