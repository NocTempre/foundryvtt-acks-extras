// @ts-check
/* global game */
/**
 * The presses of the resource board (`board.mjs`) on a character's or a creature's sheet. A press opens the page a cell
 * is about; a right click writes its figure by hand and keeps it on the folded bar; in edit mode a press takes a counted
 * thing off, and the empty socket offers what may be put there.
 */
import { asksBoard, askBoard, rollAction } from "../lib/throw-dialog.mjs";
import { sheetFlag, togglePin } from "../lib/frame-model.mjs";
import { escape, makeLoc } from "../lib/util.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { ACTOR_TYPE, ITEM_TYPE } from "../lib/vocab.mjs";
import { HYDRATION, NOURISHMENT } from "../lib/survival.mjs";
import { setBodyRung, survivalStateOf } from "../formation/provision-day.mjs";
import { boardOf, cellOf, countable, setLeft, setOnBoard } from "./board.mjs";
import { LANG } from "./constants.mjs";

const BOARD_PREFIX = `${LANG}.board`;
const loc = makeLoc(BOARD_PREFIX);

/** @typedef {import("./board.mjs").BoardCell} BoardCell */
/** @typedef {import("./board.mjs").Thing & {img: string}} Thing */
/** @typedef {import("./board.mjs").Holder & {isOwner: boolean, items: Iterable<Thing>}} Holder */
/** @typedef {{item?: Thing, img?: string, label: string, disabled?: boolean}} Offer */
/**
 * @typedef {object} Sheet  a character's or a creature's
 * @property {Holder} actor
 * @property {boolean} [editing]
 * @property {HTMLElement} element
 * @property {(cell: BoardCell) => boolean} _openBoardCell  opens the page a cell is about, false where it has none
 * @property {(anchor: HTMLElement, items: Offer[], onPick: (pick: Offer) => unknown, options: object) => void} _frameMenu
 */

/** The kinds a hand puts on the board and takes off it. */
const CHOSEN = new Set(["item", "power", "fate"]);

/** The ladder a body goes down without food or water. */
/** @type {Record<string, {key: "nourishment" | "hydration", rungs: Record<string, {label: string}>}>} */
const LADDERS = { food: { key: "nourishment", rungs: NOURISHMENT }, water: { key: "hydration", rungs: HYDRATION } };

const field = (/** @type {string} */ name, /** @type {string} */ label, /** @type {string} */ input) => `<div class="form-group"><label for="acks-extras-board-${name}">${escape(label)}</label><div class="form-fields">${input}</div></div>`;

/**
 * The field a cell's figure is written in: its rung for food and water, a number for what is counted, "" where
 * nothing says how much there is.
 * @param {Holder} actor
 * @param {BoardCell} cell
 */
function figureField(actor, cell) {
  const ladder = LADDERS[cell.kind];
  if (ladder) {
    const at = survivalStateOf(actor)[ladder.key];
    const options = Object.entries(ladder.rungs).map(([key, rung]) => `<option value="${key}"${key === at ? " selected" : ""}>${escape(game.i18n.localize(rung.label))}</option>`);
    return field("left", loc("standing"), `<select id="acks-extras-board-left" name="left">${options.join("")}</select>`);
  }
  const value = cell.kind === "stored" ? cell.most : cell.left;
  if (value === null) return "";
  const most = cell.kind === "stored" || cell.most === null ? "" : ` max="${cell.most}"`;
  return field("left", loc(cell.kind === "stored" ? "slotsAt" : "left"), `<input type="number" id="acks-extras-board-left" name="left" min="0"${most} step="any" value="${value}">`);
}

/**
 * Write what the board answered for a cell's figure; an empty or unchanged one writes nothing.
 * @param {Holder} actor
 * @param {BoardCell} cell
 * @param {string} said
 */
async function writeFigure(actor, cell, said) {
  const ladder = LADDERS[cell.kind];
  if (ladder) {
    if (said !== "" && said !== survivalStateOf(actor)[ladder.key]) await setBodyRung(actor, ladder.key, said);
    return;
  }
  const stored = cell.kind === "stored";
  // Days may be parts of one; everything else is counted whole.
  const left = cell.figure?.unit ? Number(said) : Math.floor(Number(said));
  const was = stored ? cell.most : cell.left;
  if (said === "" || was === null || !Number.isFinite(left) || left < 0 || left === was) return;
  await setLeft(actor, cell, stored ? left : Math.min(left, cell.most ?? left));
}

/**
 * The cell's board: its figure, and whether the folded sheet keeps it.
 * @param {Holder} actor
 * @param {BoardCell} cell
 */
async function askCell(actor, cell) {
  const pins = /** @type {string[]} */ (sheetFlag(actor).pins ?? []);
  const kept = pins.includes(cell.pin);
  const pin = cell.pin ? field("pin", loc("keep"), `<input type="checkbox" id="acks-extras-board-pin" name="pin"${kept ? " checked" : ""}>`) : "";
  const figure = figureField(actor, cell);
  if (!figure && !pin) return;
  const said = /** @type {{left: string, pin: boolean} | null} */ (
    await askBoard({
      title: cell.word === "" ? cell.tip : cell.word,
      content: `<p class="hint">${escape(cell.tip)}</p>${figure}${pin}`,
      once: { icon: "fa-solid fa-check", label: loc("set") },
      read: (/** @type {(name: string) => string | null} */ valueOf) => ({ left: valueOf("left") ?? "", pin: valueOf("pin") === "1" }),
      cancel: true,
    })
  );
  if (!said) return;
  if (cell.pin && said.pin !== kept) await actor.update({ "flags.acks-extras.sheet.pins": togglePin(pins, cell.pin) });
  if (figure) await writeFigure(actor, cell, said.left);
}

/** Whether the board has an empty socket left. */
const hasRoom = (/** @type {Holder} */ actor) => boardOf(actor, { editing: true, light: actor.type === ACTOR_TYPE.character ? { sub: "", icon: "", pct: null, title: "" } : null }).rows.some((row) => row.cells.some((cell) => cell.kind === "socket"));

/**
 * Put a thing or a power on the board, or say why it can't stand there.
 * @param {Holder} actor
 * @param {Thing} item
 */
export async function socketItem(actor, item) {
  if (!countable(actor, item)) notifyGuidance("warn", loc("nothingToCount", { name: item.name }));
  else if (hasRoom(actor)) await setOnBoard(actor, item.id, true);
  else notifyGuidance("warn", loc("full"));
}

/**
 * The empty socket's list: what the actor holds that counts and is not on the board.
 * @param {Sheet} sheet
 * @param {HTMLElement} target
 */
function offerItems(sheet, target) {
  const { actor } = sheet;
  const on = new Set(boardOf(actor).rows.flatMap((row) => row.cells.map((cell) => cell.id)));
  const held = [...actor.items].filter((item) => item.type !== ITEM_TYPE.spell && !on.has(item.id) && countable(actor, item));
  /** @type {Offer[]} */
  const items = held.map((item) => ({ item, img: item.img, label: item.name }));
  sheet._frameMenu(target, items.length ? items : [{ label: loc("nothingHeld"), disabled: true }], (pick) => (pick.item ? socketItem(actor, pick.item) : null), { placement: "under", host: sheet.element });
}

/**
 * One press on a cell.
 * @this {Sheet}
 * @param {Event} event
 * @param {HTMLElement} target
 */
async function pressCell(event, target) {
  const { actor } = this;
  const editing = Boolean(this.editing);
  if (target.dataset["cell"] === "socket") {
    offerItems(this, target);
    return;
  }
  const cell = cellOf(actor, target.dataset["cell"], { editing });
  if (!cell) return;
  const board = asksBoard(event);
  if (!board && editing && CHOSEN.has(cell.kind)) await setOnBoard(actor, cell.id, false);
  else if (!board && !(editing && cell.kind === "stored") && this._openBoardCell(cell)) this.element.querySelector(`.tab.active [data-item-id="${CSS.escape(cell.id)}"]`)?.scrollIntoView({ block: "nearest" });
  else if (actor.isOwner) await askCell(actor, cell);
}

/** The board's one action, for a sheet's `actions`. */
export const BOARD_ACTIONS = Object.freeze({ boardCell: rollAction(pressCell) });

/**
 * The board as the art row draws it: each cell named, with its press.
 * @param {Holder} actor
 * @param {import("./board.mjs").From} from
 */
export function boardContext(actor, from) {
  const board = boardOf(actor, from);
  const tail = game.i18n.localize("ACKS-LIB.throwDialog.boardTip");
  const rows = board.rows.map((row) => ({
    ...row,
    magic: row.source !== undefined,
    cells: row.cells.map((cell) => {
      const socket = cell.kind === "socket";
      const tip = cell.off ? loc("takeOff", { name: cell.word }) : cell.tip;
      const written = actor.isOwner && !cell.action && !socket && (cell.pin !== "" || cell.left !== null);
      const label = written ? `${tip} · ${tail}` : tip;
      return { ...cell, action: cell.action ?? "boardCell", attrs: cell.attrs ?? `data-cell="${escape(cell.key)}"`, sub: cell.word, icon: socket ? "fa-solid fa-plus" : "", tipText: label, label };
    }),
  }));
  return { board: { heads: board.heads, rows }, boardLabel: loc("label"), slotsLabel: loc("slotsLeft") };
}
