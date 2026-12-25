// @ts-check
/* global Roll, ChatMessage, game */
/**
 * What the screen does with a press itself: it throws a table by the bands the
 * page prints, throws a printed target, posts a line, or holds a modifier for
 * the next throw. Every throw has its board on a right click, and its card says
 * what went into it.
 */
import { askOne } from "../lib/ask.mjs";
import { sinkCoin } from "../lib/money.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { postInChatMode } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { traceLine } from "../lib/roll-dialog.mjs";
import { askThrow, asksBoard, editedThrow, savedChange } from "../lib/throw-dialog.mjs";
import { makeLoc } from "../lib/util.mjs";
import { blocksOn, folioOf, isHeading, pageOf, spotKey } from "./blocks.mjs";
import { linesOf } from "./pages.mjs";
import { cellThrow, crossOf, headOf, landOn, modifierOf, throwOf, wordsOf } from "./press.mjs";
import { LANG, screenHolder } from "./state.mjs";

/** @typedef {import("./blocks.mjs").Block} Block */
/** @typedef {import("./blocks.mjs").Spot} Spot */
/** @typedef {import("./press.mjs").Lines} Lines */
/** @typedef {import("../lib/roll-card.mjs").RollCardRow} RollCardRow */
/** @typedef {{key: string, name: string, figure: number}} Held A modifier picked on a page, kept for the next throw. */
/** @typedef {{roll: Roll, total: number, target: number | null, changed: string}} Thrown */

const loc = makeLoc(LANG);

/** Copper to the gold piece, the unit a purse is charged in (`lib/money.mjs`). */
const CP_PER_GP = 100;

/** @type {Map<string, Held>} */
const held = new Map();

/** @type {Set<() => void>} */
const listeners = new Set();

/** @param {() => void} listener told whenever the held modifiers change */
export const onHeld = (listener) => listeners.add(listener);

const tell = () => {
  for (const listener of listeners) listener();
};

/** @returns {Held[]} */
export const heldModifiers = () => [...held.values()];

/** @param {string} key */
export function dropHeld(key) {
  if (held.delete(key)) tell();
}

/** @returns {Held[]} the held modifiers, which are spent by being taken */
export function takeHeld() {
  const all = heldModifiers();
  held.clear();
  if (all.length > 0) tell();
  return all;
}

/**
 * @param {number} n
 * @returns {string}
 */
export const signed = (n) => (n < 0 ? `−${Math.abs(n)}` : `+${n}`);

/**
 * @param {Block} block
 * @returns {string} the module's own name for a block
 */
export const blockLabel = (block) => loc(`block.${block.id}`);

/**
 * @param {Held[]} all
 * @returns {string}
 */
const heldLine = (all) => (all.length > 0 ? loc("picked", { list: all.map(({ name, figure }) => `${name} ${signed(figure)}`).join(", ") }) : "");

/**
 * Post a card about a block in the chat's own mode, its page named beside the title.
 * @param {Block} block
 * @param {{rows?: RollCardRow[], lines?: string[], rolls?: Roll[], title?: string}} card
 */
async function post(block, { rows = [], lines = [], rolls = [], title = blockLabel(block) }) {
  const content = renderRollCard({ title, subtitle: loc("cite", { page: folioOf(pageOf(block)) }), sections: [{ rows }], lines, bare: true });
  await postInChatMode({ content, rolls, speaker: ChatMessage.getSpeaker() });
}

/**
 * The dice of a throw whose page does not name them, as the Judge types them.
 * @param {string} title
 * @returns {Promise<string | null>}
 */
async function askDice(title) {
  const said = await askOne({ title, label: loc("dice"), hint: loc("diceHint"), trim: true });
  if (!said) return null;
  if (Roll.validate(said)) return said;
  notifyGuidance("warn", loc("badDice", { dice: said }));
  return null;
}

/**
 * Throw dice with the modifiers held, a saved change and what the board says.
 * @param {{title: string, die: string | null, target?: number | null, id: string, event: unknown, picked: Held[]}} what
 * @returns {Promise<Thrown | null>} null when nothing was thrown
 */
async function throwDice({ title, die, target = null, id, event, picked }) {
  const dice = die ?? (await askDice(title));
  if (!dice) return null;
  const modifier = picked.reduce((sum, one) => sum + one.figure, 0);
  const edit = await askThrow({ title, name: dice, source: heldLine(picked), modifier, target, holder: screenHolder, id, event });
  if (!edit) return null;
  const thrown = editedThrow({ modifier, target }, edit, savedChange(screenHolder, id));
  const parts = [[modifier, loc("pickedTerm")], [thrown.by, thrown.asked?.label ?? ""]].filter(([value]) => value !== 0);
  const roll = await new Roll([dice, ...parts.map(([value, label]) => `${Number(value) < 0 ? "-" : "+"} ${Math.abs(Number(value))}[${label}]`)].join(" ")).evaluate();
  return { roll, total: roll.total, target: thrown.target, changed: thrown.changed };
}

/**
 * A thrown total as a card's row.
 * @param {Thrown} thrown
 * @param {Partial<RollCardRow>} [more]
 * @returns {RollCardRow}
 */
const rowOf = ({ roll, total, changed }, more = {}) => ({ name: roll.formula.replaceAll(/\[[^\]]*\]/gu, ""), total, trace: traceLine(roll), changed, ...more });

/**
 * Throw a table and post the line it lands on.
 * @param {Spot} spot
 * @param {Lines} lines
 * @param {unknown} event
 */
async function throwTable(spot, lines, event) {
  const { block, col } = spot;
  const picked = heldModifiers();
  const { die, bands } = throwOf(spot, lines);
  const anyLine = block.mode === "any" ? 0 : 1;
  const byColumn = block.mode === "cols" ? Math.max(1, col) : null;
  const title = byColumn === null ? blockLabel(block) : [blockLabel(block), headOf(block, lines, byColumn)].filter(Boolean).join(": ");
  const thrown = await throwDice({ title, die, id: byColumn === null ? block.id : `${block.id}-${byColumn}`, event, picked });
  if (!thrown) return;
  takeHeld();
  const row = landOn(bands, thrown.total);
  const only = block.multi === true || block.mode === "any" ? Math.max(anyLine, col) : null;
  /** @type {string[]} */
  let words = [loc("noLine")];
  if (row !== null) words = byColumn === null ? wordsOf(block, lines, row, only) : [lines[row]?.[0]?.text ?? ""];
  await post(block, { title, rows: [rowOf(thrown)], lines: [...words, heldLine(picked)].filter(Boolean), rolls: [thrown.roll] });
}

/**
 * Throw for a line and for a column, and post the cell they meet at.
 * @param {Block} block
 * @param {Lines} lines
 * @param {unknown} event
 */
async function throwCross(block, lines, event) {
  const { down, across } = crossOf(block, lines);
  const title = blockLabel(block);
  const first = await throwDice({ title: `${title}: ${loc("line")}`, die: down.die, id: `${block.id}-line`, event, picked: [] });
  const second = first && (await throwDice({ title: `${title}: ${loc("column")}`, die: across.die, id: `${block.id}-column`, event, picked: [] }));
  if (!first || !second) return;
  const row = landOn(down.bands, first.total);
  const col = landOn(across.bands, second.total);
  const found = row === null || col === null ? "" : lines[row]?.[col]?.text ?? "";
  await post(block, { rows: [rowOf(first, { detail: loc("line") }), rowOf(second, { detail: loc("column") })], lines: [found === "" ? loc("noLine") : found], rolls: [first.roll, second.roll] });
}

/**
 * Throw what the pressed cell holds: a target, or the dice printed in it.
 * @param {Spot} spot
 * @param {Lines} lines
 * @param {unknown} event
 */
async function throwCell(spot, lines, event) {
  const { block, row, col } = spot;
  const cells = lines[row] ?? [];
  const throwing = cells.flatMap((cell, at) => (cellThrow(cell) ? [at] : []));
  // A press on the name of a line that prints one throw makes that throw.
  const only = throwing.length === 1 ? Number(throwing[0]) : null;
  const at = cellThrow(cells[col]) ? col : only;
  const printed = at === null ? null : cellThrow(cells[at]);
  if (at === null || !printed) return postLine(spot, lines);
  const title = [blockLabel(block), headOf(block, lines, at)].filter(Boolean).join(": ");
  const named = at === 0 ? "" : cells[0]?.text ?? "";
  const id = spotKey({ block, row, col: at }).replaceAll(".", "-");
  if ("dice" in printed) {
    const rolls = await Promise.all(printed.dice.map((dice, i) => throwDice({ title, die: dice, id: `${id}-${i}`, event, picked: [] })));
    const made = rolls.filter((one) => one !== null);
    if (made.length > 0) await post(block, { title, rows: made.map((one) => rowOf(one)), lines: [named, cells[at]?.text ?? ""].filter(Boolean), rolls: made.map(({ roll }) => roll) });
    return undefined;
  }
  const picked = heldModifiers();
  const thrown = await throwDice({ title, die: printed.die, target: printed.target, id, event, picked });
  if (!thrown) return undefined;
  takeHeld();
  const made = thrown.target !== null && thrown.total >= thrown.target;
  await post(block, {
    title,
    rows: [rowOf(thrown, { ...(thrown.target === null ? {} : { target: thrown.target }), outcome: loc(made ? "success" : "failure"), emphasis: made ? "success" : "failure" })],
    lines: [named, heldLine(picked)].filter(Boolean),
    rolls: [thrown.roll],
  });
  return undefined;
}

/**
 * Post a line, or every line of the block for a press on its heading.
 * @param {Spot} spot
 * @param {Lines} lines
 */
async function postLine(spot, lines) {
  const { block, row } = spot;
  const rows = isHeading(spot) ? lines.flatMap((_, at) => (at < block.head ? [] : [at])) : [row];
  const said = rows.map((at) => wordsOf(block, lines, at).join(". ")).filter(Boolean);
  if (said.length > 0) await post(block, { lines: said });
}

/**
 * Pick a modifier for the next throw, or drop it; one printed both ways goes
 * from bonus to penalty to off. Its board changes the figure and may keep it.
 * @param {Spot} spot
 * @param {Lines} lines
 * @param {unknown} event
 */
async function holdModifier(spot, lines, event) {
  const found = modifierOf(spot, lines);
  if (!found) return postLine(spot, lines);
  const key = spotKey(spot.block.figures === "head" ? spot : { ...spot, col: 0 });
  const id = key.replaceAll(".", "-");
  const before = held.get(key);
  const edit = await askThrow({ title: blockLabel(spot.block), name: found.name, modifier: found.figure, holder: screenHolder, id, event });
  if (!edit) return undefined;
  const { modifier } = editedThrow({ modifier: found.figure, target: null }, edit, savedChange(screenHolder, id));
  if (!before || edit.modifier !== undefined) held.set(key, { key, name: found.name, figure: modifier });
  else if (found.either && before.figure === modifier) held.set(key, { ...before, figure: -modifier });
  else held.delete(key);
  tell();
  return undefined;
}

/**
 * Pay a line's price from the chosen character's purse; the board, or a line
 * whose price the page leaves open, asks what is paid.
 * @param {Spot} spot
 * @param {Lines} lines
 * @param {unknown} event
 * @param {Actor.Stored | null} payer
 */
async function payPrice(spot, lines, event, payer) {
  const cells = lines[spot.row] ?? [];
  const printed = cells.find((cell) => typeof cell.cp === "number")?.cp ?? null;
  const name = cells[0]?.text ?? "";
  if (!payer) {
    notifyGuidance("info", loc("choosePayer"));
    return postLine(spot, lines);
  }
  let gp = printed === null ? null : printed / CP_PER_GP;
  if (gp === null || asksBoard(event)) {
    const said = await askOne({ title: name, label: loc("price"), hint: loc("priceHint", { name: payer.name, printed: cells.at(-1)?.text ?? "" }), type: "number", value: gp === null ? "" : String(gp), attrs: { min: 0, step: "any" } });
    if (said === null || said === "") return undefined;
    gp = Number(said);
  }
  const paid = await sinkCoin(/** @type {never} */ (payer), gp);
  if (!paid.ok) notifyGuidance("warn", loc("cannotPay", { name: payer.name }));
  else await post(spot.block, { lines: [loc("paid", { name: payer.name, what: name, gp })] });
  return undefined;
}

/**
 * Throw every table of a page, one card each: the whole menu in one press.
 * @param {Block} block
 * @param {unknown} event
 */
async function throwPage(block, event) {
  for (const other of blocksOn(pageOf(block))) {
    if (other.mode === "band") await throwTable({ block: other, row: 0, col: 0 }, await linesOf(other), event);
  }
}

/**
 * Run a press the module's own tools leave to the screen.
 * @param {Spot} spot
 * @param {unknown} event
 * @param {{payer: Actor.Stored | null}} who
 * @returns {Promise<void>}
 */
export async function runSpot(spot, event, { payer }) {
  if (!game.user.isGM) return;
  const { block } = spot;
  const lines = await linesOf(block);
  if (lines.length === 0) {
    notifyGuidance("warn", loc("noLines"));
    return;
  }
  if (block.mode === "menu") await throwPage(block, event);
  else if (block.mode === "pair") await throwCross(block, lines, event);
  else if (["band", "cols", "any"].includes(block.mode)) await throwTable(spot, lines, event);
  else if (isHeading(spot) || block.mode === "line") await postLine(spot, lines);
  else if (block.mode === "mod") await holdModifier(spot, lines, event);
  else if (block.mode === "price") await payPrice(spot, lines, event, payer);
  else await throwCell(spot, lines, event);
}
