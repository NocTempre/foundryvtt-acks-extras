// @ts-check
/* global game, fromUuid */
/**
 * The lines of a place's roster on its sheet: what each shows, and what its icons do.
 * One line list is drawn on the People tab
 * (`templates/location/occupant-lines.hbs`). A line is found by the index it stands at in the
 * stored roster and the uuid read there, since one creature may hold two lines; a press on a
 * line that has moved since the sheet drew it writes nothing and redraws.
 */
import { askBoard, asksBoard, rollAction } from "../../lib/throw-dialog.mjs";
import { countCard, countDice, rollCount } from "../../lib/occupant-count.mjs";
import { defaultRollContext } from "../../lib/group-encounter.mjs";
import { fieldHtml } from "../../lib/roll-dialog.mjs";
import { rowInLair, setInLair } from "../../lib/in-lair.mjs";
import { lairPending, releaseLairGroup, rollLair } from "../../lib/lair.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { OCCUPANT_KIND } from "../../lib/place-logic.mjs";
import { addOccupant, removeOccupant, standsAgain } from "../../lib/place.mjs";
import { postToJudges } from "../../lib/roll-audience.mjs";
import { writeOnChange } from "../../lib/press-safe-change.mjs";
import { docOf, escape as esc, makeLoc } from "../../lib/util.mjs";
import { hpFigures, stackWords } from "../occupants.mjs";
import { LANG_PREFIX, MODULE_ID } from "../constants.mjs";

/** The template both tabs draw. */
export const OCCUPANT_LINES_TEMPLATE = `modules/${MODULE_ID}/templates/location/occupant-lines.hbs`;

/** @typedef {{uuid: string, name: string, img: string, kind: string, quantity: number, notes: string, hp: number[], formula: string, lair: boolean, hidden: boolean}} RosterRow */
/** @typedef {RosterRow & {index?: number, derived?: boolean}} DrawnRow a row as `rosterFor` lists it */
/** @typedef {{here: number, down: number, living: number, elsewhere: number, fallen: number, label: string}} StackView */
/** @typedef {{index: number, kind: string, onScene: string, stacks: StackView[]}} PlacedRow a row of `occupantsState` */
/** @typedef {{element: HTMLElement, actor: Actor, isEditable: boolean, render: () => unknown}} PlaceSheet */
/** @typedef {{index: number, row: RosterRow}} Line */

const LINE_PREFIX = `${LANG_PREFIX}.line`;
const OUT_PREFIX = `${LANG_PREFIX}.out`;
const loc = makeLoc(LINE_PREFIX);
const say = makeLoc(OUT_PREFIX);

/**
 * What the map in view adds to a line: its stacks, how many are out and down, and the scene a person's token stands on.
 * @param {PlacedRow | undefined} view
 */
function placedView(view) {
  const stacks = view?.stacks ?? [];
  const here = stacks.reduce((n, s) => n + s.here, 0);
  const down = stacks.reduce((n, s) => n + s.down, 0);
  return {
    stacks: stacks.map((s) => ({ label: s.label, words: stackWords(s, { short: true }) })),
    tagOut: here ? say("tagOut", { n: here }) : "",
    tagDown: down ? say("tagDown", { n: down }) : "",
    tagPerson: view?.onScene ? say("tagPerson") : "",
    tagPersonTip: view?.onScene ? say("onScene", { scene: view.onScene }) : "",
  };
}

/** A sheet's actor as the lair reads it: one the world holds. */
const stored = (/** @type {unknown} */ actor) => /** @type {Actor.Stored} */ (actor);

/** A creature's hit points as listed, or the words for none given. */
const hpWords = (/** @type {number[]} */ hp) => (hp.length ? hp.join(", ") : say("hpBlank"));

/**
 * The lines as the template draws them. A line whose actor is gone is struck through, not dropped.
 * @param {Actor} place
 * @param {DrawnRow[]} rows
 * @param {PlacedRow[]} placed
 */
export function occupantLines(place, rows, placed) {
  const byIndex = new Map(placed.map((r) => [r.index, r]));
  return rows.map((row) => {
    const view = row.derived ? undefined : byIndex.get(Number(row.index));
    const creature = !row.derived && view?.kind === "creature";
    return {
      ...row,
      ...placedView(view),
      kindLabel: game.i18n.localize(`${LANG_PREFIX}.occupant.kind.${row.kind}`),
      missing: !docOf(row.uuid),
      creature,
      isLair: rowInLair(place, row),
      showCount: row.kind === OCCUPANT_KIND.GROUP || row.quantity !== 1,
      hpText: creature ? hpWords(row.hp) : "",
    };
  });
}

/**
 * The line of a lair nobody has rolled yet, for the Judge; null where there is none.
 * @param {Actor} place
 */
export async function lairLine(place) {
  if (!game.user.isGM) return null;
  const pending = await lairPending(stored(place));
  if (!pending) return null;
  const page = [pending.monster?.cite, pending.monsterCite].find(Boolean);
  return {
    ...pending,
    pageCite: page ?? "",
    pageTip: page ? loc("lairPage", { cite: page }) : loc("lairNoPage"),
    rollTip: [pending.why, loc("lairRoll")].find(Boolean),
  };
}

/**
 * The stored roster as plain rows.
 * @param {PlaceSheet} sheet
 * @returns {RosterRow[]}
 */
function rosterRows(sheet) {
  const system = /** @type {{roster?: (RosterRow & {toObject?: () => RosterRow})[]}} */ (/** @type {unknown} */ (sheet.actor.system));
  return (system.roster ?? []).map((r) => r.toObject?.() ?? r);
}

/**
 * The stored line a control stands on, or null where the roster has moved since.
 * @param {PlaceSheet} sheet
 * @param {HTMLElement} target
 * @returns {Line | null}
 */
function lineOf(sheet, target) {
  const { occupantIndex, occupantUuid } = target.closest(/** @type {"tr"} */ ("[data-occupant-uuid]"))?.dataset ?? {};
  const index = Number.parseInt(occupantIndex ?? "", 10);
  const row = rosterRows(sheet)[index];
  if (row && Object.is(row.uuid, occupantUuid)) return { index, row };
  sheet.render();
  return null;
}

/**
 * Write fields of one line, read again at the write: a dialog may have stood open meanwhile.
 * @param {PlaceSheet} sheet
 * @param {Line} line
 * @param {Partial<RosterRow>} change
 */
async function writeLine(sheet, { index, row }, change) {
  const rows = rosterRows(sheet);
  const now = rows[index];
  if (now?.uuid !== row.uuid) {
    sheet.render();
    return;
  }
  Object.assign(now, change);
  /** @type {Record<string, unknown>} */
  const update = { "system.roster": rows };
  await sheet.actor.update(update);
}

/**
 * A count as typed: a whole number of one or more, or null.
 * @param {string | null} text
 * @returns {number | null}
 */
function countOf(text) {
  const n = Math.floor(Number(text));
  return text?.trim() && n >= 1 ? n : null;
}

/**
 * Take a line off the roster.
 * @this {PlaceSheet}
 * @param {Event} _event
 * @param {HTMLElement} target
 */
async function onRemove(_event, target) {
  const line = lineOf(this, target);
  if (line) await removeOccupant(this.actor, line.row.uuid, { index: line.index });
}

/**
 * Promote a DERIVED row (someone standing on the linked scene) into a stored one. Only on
 * request: a party crossing a map does not take up residence in it.
 * @this {PlaceSheet}
 * @param {Event} _event
 * @param {HTMLElement} target
 */
async function onKeep(_event, target) {
  const uuid = target.closest(/** @type {"tr"} */ ("[data-occupant-uuid]"))?.dataset["occupantUuid"];
  const actor = uuid ? await fromUuid(uuid).catch(() => null) : null;
  if (actor) await addOccupant(this.actor, actor);
  this.render();
}

/**
 * Show or hide a line from players.
 * @this {PlaceSheet}
 * @param {Event} _event
 * @param {HTMLElement} target
 */
async function onToggleHidden(_event, target) {
  const line = game.user.isGM ? lineOf(this, target) : null;
  if (line) await writeLine(this, line, { hidden: !line.row.hidden });
}

/**
 * Mark who a line names as in their lair, or not; a group's stacks take the mark too.
 * @this {PlaceSheet}
 * @param {Event} _event
 * @param {HTMLElement} target
 */
async function onToggleLair(_event, target) {
  const line = this.isEditable ? lineOf(this, target) : null;
  if (!line) return;
  const lair = target.getAttribute("aria-pressed") !== "true";
  await writeLine(this, line, { lair });
  await releaseLairGroup(stored(this.actor), line.row.uuid);
  // A kind of creature's row speaks for its own bodies alone; anyone else's mark is theirs.
  const doc = docOf(line.row.uuid);
  if (doc && !(/** @type {{pack?: unknown}} */ (doc).pack) && !standsAgain(doc)) await setInLair(doc, lair);
}

/**
 * Edit everything a line holds: a creature's count, dice, hit points and note, any other's note.
 * @this {PlaceSheet}
 * @param {Event} _event
 * @param {HTMLElement} target
 */
async function onEdit(_event, target) {
  const line = this.isEditable ? lineOf(this, target) : null;
  if (!line) return;
  const { row } = line;
  const creature = target.dataset["creature"] === "true";
  const fields = creature
    ? [
        fieldHtml({ name: "quantity", label: loc("count"), value: row.quantity }),
        fieldHtml({ name: "formula", label: loc("dice"), kind: "text", value: row.formula, hint: loc("diceHint") }),
        fieldHtml({ name: "hp", label: say("hp"), kind: "text", value: row.hp.join(", "), hint: loc("hpHint") }),
      ]
    : [];
  const change = /** @type {Partial<RosterRow> | null} */ (await askBoard({
    title: row.name,
    content: `${fields.join("")}<div class="form-group"><label>${esc(loc("note"))}</label><div class="form-fields"><textarea name="notes" rows="3">${esc(row.notes)}</textarea></div></div>`,
    once: { icon: "fa-solid fa-floppy-disk", label: loc("save") },
    read: (valueOf) => {
      const notes = (valueOf("notes") ?? "").trim();
      if (!creature) return { notes };
      return { notes, quantity: countOf(valueOf("quantity")) ?? row.quantity, formula: (valueOf("formula") ?? "").trim(), hp: hpFigures(valueOf("hp") ?? "") };
    },
  }));
  if (change) await writeLine(this, line, change);
}

/**
 * Roll a line's count and write it, with a card for the Judges. A right click, or a line
 * nothing gives dice for, opens the board first.
 * @this {PlaceSheet}
 * @param {Event} event
 * @param {HTMLElement} target
 */
async function onRoll(event, target) {
  const line = this.isEditable ? lineOf(this, target) : null;
  if (!line) return;
  const { row } = line;
  const actor = /** @type {import("../../lib/library.mjs").LibraryDoc | null} */ (await fromUuid(row.uuid).catch(() => null));
  const dice = countDice(actor, { formula: row.formula, context: defaultRollContext(), state: rowInLair(this.actor, row) ? "lair" : "wandering" });
  let { formula, source } = dice;
  if (asksBoard(event) || !formula) {
    const own = (/** @type {string} */ typed) => (typed === dice.formula ? row.formula : typed);
    const said = /** @type {{formula: string, quantity: number} | null} */ (await askBoard({
      title: loc("boardTitle", { name: row.name }),
      content: `<p class="hint">${esc(source || loc("noDice"))}</p>${fieldHtml({ name: "formula", label: loc("dice"), kind: "text", value: formula, hint: loc("diceHint") })}${fieldHtml({ name: "quantity", label: loc("count"), value: row.quantity, hint: loc("countHint") })}`,
      once: { icon: "fa-solid fa-dice", label: loc("once"), class: "acks-btn--roll" },
      read: (valueOf) => ({ formula: (valueOf("formula") ?? "").trim(), quantity: countOf(valueOf("quantity")) ?? row.quantity }),
      save: (/** @type {{formula: string, quantity: number}} */ typed) => writeLine(this, line, { formula: own(typed.formula), quantity: typed.quantity }),
    }));
    if (!said) return;
    if (said.formula !== formula) ({ formula, source } = countDice(null, { formula: said.formula }));
  }
  const roll = await rollCount(formula);
  if (!roll) {
    notifyGuidance("warn", say("rollFail"));
    return;
  }
  await writeLine(this, line, { quantity: roll.total });
  await postToJudges({
    content: countCard({ title: loc("cardTitle"), subtitle: this.actor.name, lines: [{ name: row.name, count: roll.total, source, roll }] }),
    speaker: { alias: this.actor.name },
    rolls: [roll.die],
  });
}

/**
 * Roll a lair nobody has rolled yet; a refusal that has words is said.
 * @this {PlaceSheet}
 */
async function onRollLair() {
  const result = await rollLair(stored(this.actor));
  if (!result.ok && result.text) notifyGuidance("warn", result.text);
  this.render();
}

/** The sheet's actions for its lines. */
export const OCCUPANT_LINE_ACTIONS = {
  removeOccupant: onRemove,
  keepOccupant: onKeep,
  toggleOccupantHidden: onToggleHidden,
  toggleOccupantLair: onToggleLair,
  editOccupant: onEdit,
  rollOccupant: rollAction(onRoll),
  rollLair: onRollLair,
};

/**
 * Write a count typed on a line; one that is no number of bodies is drawn back.
 * @param {PlaceSheet} sheet
 */
export function bindOccupantLines(sheet) {
  for (const table of sheet.element.querySelectorAll(".acks-extras-occupant-table[data-lines]")) {
    // The count is this list's own write, so the sheet's form never sees the change.
    table.addEventListener("change", (event) => {
      event.stopPropagation();
    });
    writeOnChange(table, (field) => {
      const line = field.dataset["field"] === "occupantCount" ? lineOf(sheet, field) : null;
      const quantity = countOf(field.value);
      if (line && quantity) void writeLine(sheet, line, { quantity });
      else sheet.render();
    });
  }
}
