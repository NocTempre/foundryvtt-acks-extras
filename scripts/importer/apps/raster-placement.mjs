/* global foundry, game */
/**
 * The Placement… dialog of a held map file (Manage imports → Books tab → Map
 * files): where the picture lies on the region map, as four numbers in the
 * file's own pixels (the hex's width and height, and the pixel the anchor hex's
 * centre is at), with a move by a hex in each direction and a Save, a Clear and
 * a Cancel. It opens on the values in use: the saved placement when there is one,
 * else the one the picture's own grid gives. Save keeps the numbers as the
 * Judge's own placement (`RasterShelf#setPlacement`); Clear drops it. Nothing
 * is written until one of them is pressed.
 *
 * The anchor is a hex the register names; a move by a hex shifts the pixel the
 * anchor hex's centre is at by a lattice vector of the hex box in the fields:
 * across by `A` and down by `B`. A picture with no grid found has no lattice to
 * read them from, so they come from the box, as `registration` models the
 * drawn grid (columns straight, neighbours `(3/4 w, h/2)` and `(0, h)`).
 *
 * The pure half (`placementView`, `hexMove`, `handOf`, `usable`) runs without
 * Foundry. The dialog knows nothing of the band that opens it: it takes the
 * shelf, the register's entry and a function that reports a failed write.
 */
import { LANG_PREFIX } from "../constants.mjs";
import { escape as esc } from "../../lib/util.mjs";

const loc = (key, data) => (data ? game.i18n.format(`${LANG_PREFIX}.rasters.${key}`, data) : game.i18n.localize(`${LANG_PREFIX}.rasters.${key}`));

/** A figure to a thousandth of a pixel, what the fields show and a saved placement keeps. */
const milli = (v) => Math.round(v * 1000) / 1000;

/** The four fields in the order the dialog shows them: the hex's width and height, then the anchor hex's centre across and down. */
const FIELDS = Object.freeze(["w", "h", "x", "y"]);

/**
 * The four moves by a hex and the lattice vector each shifts the anchor by:
 * left and right by `A`, up and down by `B`, the first of each pair backwards.
 */
export const HEX_MOVES = Object.freeze({
  left: { vector: "A", sign: -1 },
  right: { vector: "A", sign: 1 },
  up: { vector: "B", sign: -1 },
  down: { vector: "B", sign: 1 },
});

/**
 * What the dialog opens on, read from the shelf: the values in use, the anchor
 * hex to save against, whether a placement is saved (what Clear acts on) and the
 * placement the picture would have without a saved one (what the source line
 * says). Null where the register has no entry to place this file by, since a
 * placement is saved against the anchor hex the register names.
 *
 * @param {import("../raster-shelf.mjs").RasterShelf} shelf
 * @param {string} source
 * @param {string} file
 * @param {object|null} expected the register's raster entry of the file (`regionRasterEntry`)
 * @returns {{values: {w: number, h: number, x: number, y: number}, on: number[], saved: boolean, byHand: boolean,
 *   base: {state: string, why: ?string}}|null}
 */
export function placementView(shelf, source, file, expected) {
  if (!expected?.anchor?.on) return null;
  const used = shelf.placement(source, file, expected);
  const base = shelf.placement(source, file, expected, { byHand: false });
  if (!used.grid || !used.anchor) return null;
  return {
    values: { w: used.grid.box.w, h: used.grid.box.h, x: used.anchor.at[0], y: used.anchor.at[1] },
    on: [...expected.anchor.on],
    saved: !!shelf.entry(source, file)?.hand,
    byHand: used.state === "hand",
    base: { state: base.state, why: base.why },
  };
}

/** Whether the four values make a placement: finite, and a hex of positive size. */
export function usable(values) {
  return FIELDS.every((k) => Number.isFinite(values?.[k])) && values.w > 0 && values.h > 0;
}

/**
 * The values moved by one hex: the anchor's pixel shifts by `±A` for left and
 * right and `±B` for up and down, where the box in `values` gives
 * `A = (3/4 w, h/2)` and `B = (0, h)`. The box does not change.
 *
 * @param {{w: number, h: number, x: number, y: number}} values
 * @param {"left"|"right"|"up"|"down"} direction
 * @returns {{w: number, h: number, x: number, y: number}}
 */
export function hexMove(values, direction) {
  const { vector, sign } = HEX_MOVES[direction];
  const step = vector === "A" ? [0.75 * values.w, values.h / 2] : [0, values.h];
  return { ...values, x: values.x + sign * step[0], y: values.y + sign * step[1] };
}

/**
 * The placement `RasterShelf#setPlacement` saves from the values and the anchor
 * hex the register names.
 * @returns {{box: {w: number, h: number}, at: number[], on: number[]}}
 */
export function handOf(values, on) {
  return { box: { w: values.w, h: values.h }, at: [values.x, values.y], on: [...on] };
}

/** A clause made a sentence: capital first, full stop last. */
const sentence = (clause) => `${clause.charAt(0).toUpperCase()}${clause.slice(1)}.`;

/** How a placement was reached, as a clause: found in the picture's grid, or why it is not aligned. */
const clauseOf = ({ state, why }) => (state === "found" ? loc("dialog.foundClause") : loc(`unaligned.${why}`));

/**
 * The source line of the dialog, and the line beside it when a placement is
 * saved: what the numbers were reached by, and what the picture is placed by
 * without them.
 * @returns {string[]}
 */
function sourceLines(view) {
  if (view.byHand) return [loc("dialog.hand"), loc("dialog.without", { then: clauseOf(view.base) })];
  return [sentence(clauseOf(view.base))];
}

const ARROWS = Object.freeze({ left: "←", right: "→", up: "↑", down: "↓" });

/** The dialog's content: the source lines, the four numbers, the moves and the standing note. */
function contentHtml(view) {
  const field = (k, label, tip) =>
    `<div class="form-group acks-extras-importer-placement-field"><label for="acks-extras-placement-${k}">${esc(loc(label))}</label>
      <div class="form-fields"><input type="number" step="any" id="acks-extras-placement-${k}" name="${k}" value="${milli(view.values[k])}"${tip ? ` data-tooltip="${esc(`${LANG_PREFIX}.rasters.${tip}`)}"` : ""}></div></div>`;
  const moves = Object.keys(HEX_MOVES)
    .map((d) => `<button type="button" class="acks-btn acks-btn--secondary acks-btn--sm acks-extras-importer-placement-move--${d}" data-move="${d}" aria-label="${esc(loc(`dialog.move.${d}`))}" data-tooltip="${esc(`${LANG_PREFIX}.rasters.dialog.move.${d}`)}">${ARROWS[d]}</button>`)
    .join("");
  return `${sourceLines(view).map((text) => `<p class="notes" data-placement-source>${esc(text)}</p>`).join("")}
    ${field("w", "dialog.hexWidth")}${field("h", "dialog.hexHeight")}${field("x", "dialog.across", "dialog.anchorTip")}${field("y", "dialog.down", "dialog.anchorTip")}
    <p class="notes">${esc(loc("dialog.units"))}</p>
    <div class="form-group acks-extras-importer-placement-field"><label>${esc(loc("dialog.move.label"))}</label>
      <div class="acks-extras-importer-placement-moves" role="group" aria-label="${esc(loc("dialog.move.label"))}">${moves}</div></div>
    <p class="notes">${esc(loc("dialog.sceneNote"))}</p>`;
}

/**
 * Open the Placement… dialog of a held file and resolve with what was done:
 * `"save"`, `"clear"` or null (cancelled, closed, or the numbers were not a
 * placement). Save is available only while the four numbers make a placement,
 * and Clear only while a placement is saved.
 *
 * @param {object} o
 * @param {import("../raster-shelf.mjs").RasterShelf} o.shelf
 * @param {string} o.source
 * @param {string} o.file
 * @param {object} o.expected the register's raster entry of the file
 * @param {string} o.copy the copy's name, for the title
 * @param {(error: Error) => void} o.fail reports a write that failed
 * @returns {Promise<"save"|"clear"|null>}
 */
export async function openPlacementDialog({ shelf, source, file, expected, copy, fail }) {
  const view = placementView(shelf, source, file, expected);
  if (!view) return null;
  // The working numbers are held as numbers and the fields only show them rounded, so a move is exactly a lattice vector.
  let values = { ...view.values };
  const write = async (hand) => {
    try {
      await shelf.setPlacement(source, file, hand);
      return true;
    } catch (error) {
      console.error(`acks-extras | map files: placement of ${source}.${file}`, error);
      fail(error);
      return false;
    }
  };
  const answer = await foundry.applications.api.DialogV2.wait({
    window: { title: loc("dialog.title", { copy }) },
    classes: ["acks-ui", "acks-extras-importer-dialog"],
    position: { width: 420 },
    content: contentHtml(view),
    buttons: [
      { action: "save", label: loc("dialog.save"), icon: "fa-solid fa-check", default: true, callback: async () => (usable(values) && (await write(handOf(values, view.on))) ? "save" : false) },
      { action: "clear", label: loc("dialog.clear"), icon: "fa-solid fa-eraser", callback: async () => ((await write(null)) ? "clear" : false) },
      { action: "cancel", label: loc("dialog.cancel"), icon: "fa-solid fa-xmark", callback: () => false },
    ],
    render: (_event, dialog) => {
      const root = dialog.element ?? dialog;
      const input = (k) => root.querySelector(`[name="${k}"]`);
      const save = root.querySelector('[data-action="save"]');
      const clear = root.querySelector('[data-action="clear"]');
      const moves = [...root.querySelectorAll("[data-move]")];
      const refresh = () => {
        const ok = usable(values);
        if (save) save.disabled = !ok;
        for (const button of moves) button.disabled = !ok;
      };
      if (clear) clear.disabled = !view.saved;
      for (const k of FIELDS) {
        input(k)?.addEventListener("input", (event) => {
          values = { ...values, [k]: event.currentTarget.valueAsNumber };
          refresh();
        });
      }
      for (const button of moves) {
        button.addEventListener("click", () => {
          if (!usable(values)) return;
          values = hexMove(values, button.dataset.move);
          for (const k of FIELDS) input(k).value = String(milli(values[k]));
        });
      }
      refresh();
    },
    rejectClose: false,
  }).catch(() => null);
  return answer === "save" || answer === "clear" ? answer : null;
}
