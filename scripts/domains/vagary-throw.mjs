// @ts-check
/* global game, foundry, ChatMessage, Roll */
/**
 * The throw every kind of vagary shares (JJ 111-117): the board that sets it,
 * the die against the kind's table, the card, and the record of what is in
 * force, kept on the domain or the army it befell. What a result does is
 * `vagary-acts.mjs`; the arithmetic is `vagary-logic.mjs`.
 */
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { bandAt, effectsIn, inForce, joined, kept, over } from "./vagary-logic.mjs";
import DEFINITIONS from "./rule-sets.mjs";
import { inTurn } from "../lib/record-delete.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { ruleSets } from "../lib/rules/rule-set.mjs";
import { askBoard } from "../lib/throw-dialog.mjs";
import { optTable } from "../lib/tables.mjs";
import { escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";

/** @typedef {import("./vagary-logic.mjs").Vagary} Vagary */
/** @typedef {import("./vagary-logic.mjs").Force} Force */
/** @typedef {import("./vagary-logic.mjs").Figures} Figures */
/** @typedef {import("./vagary-logic.mjs").Where} Where */
/** @typedef {import("../lib/roll-card.mjs").RollCardRow} RollCardRow */
/** @typedef {import("../lib/roll-card.mjs").RollCardAction} RollCardAction */
/** @typedef {"recruitment" | "war" | "battle" | "peace"} Kind */
/** @typedef {{uuid: string, manned: boolean}} Engine A piece of artillery the army takes with it. */
/** @typedef {{at: number, gp: number}} Tribute Coin a vagary brought in. */
/** @typedef {{rows: Force[], where: Where, since: number | null, thrownTo: number | null, foe: string, engines: Engine[], modifier: number | null, tributes: Tribute[]}} VagaryRecord `thrownTo` is the latest week the clock threw for. */
/** @typedef {{entry?: string, natural?: number | null, modifier?: number | null, day?: number | null, saves?: number | null}} Said What a hand set for this roll; `saves` moves the saves its result asks for. */
/** @typedef {{label: string, value: number}} Part One thing that moves a roll. */
/** @typedef {Roll.Evaluated<Roll<Record<string, unknown>>>} Rolled */

export const VAGARY_PREFIX = `${LANG_PREFIX}.vagary`;
const loc = makeLoc(VAGARY_PREFIX);

/** The tables a vagary and its results are read from. */
export const vagarySet = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (ruleSets(DEFINITIONS)["vagaries"]);

/** The flag a domain, an army or a place keeps its vagaries under. */
export const VAGARIES_FLAG = "vagaries";

const DIE = "1d100";

/** @type {(kind: Kind) => Vagary[]} a kind's entries from the lowest roll up, none where its table is not imported */
export const entriesOf = (kind) => [.../** @type {{rows?: Vagary[]} | null} */ (optTable("vagaries", kind))?.rows ?? []].toSorted((a, b) => a.min - b.min);

/** The imported figures of the results. */
export const figuresNow = () => /** @type {Figures} */ (optTable("vagaries", "figures") ?? {});

/** @type {(value: number) => string} */
export const signedText = (value) => (value < 0 ? `−${Math.abs(value)}` : `+${value}`);

/* ------------------------- the record ------------------------- */

/** @type {VagaryRecord} */
const BLANK = Object.freeze({ rows: [], where: "garrison", since: null, thrownTo: null, foe: "", engines: [], modifier: null, tributes: [] });

/**
 * What an actor keeps of its vagaries.
 * @param {{getFlag: (scope: never, key: never) => unknown}} actor
 * @returns {VagaryRecord}
 */
export const recordOf = (actor) => ({ ...BLANK, ...foundry.utils.deepClone(/** @type {object} */ (actor.getFlag(/** @type {never} */ (MODULE_ID), /** @type {never} */ (VAGARIES_FLAG)) ?? {})) });

/**
 * Write an actor's vagaries in its turn, as a function of what they are then.
 * @param {Actor.Stored} actor
 * @param {(record: VagaryRecord) => Partial<VagaryRecord>} change
 */
export const writeRecord = (actor, change) => inTurn(actor, async () => {
  await actor.update(/** @type {never} */ ({ [`flags.${MODULE_ID}.${VAGARIES_FLAG}`]: change(recordOf(actor)) }));
});

/** @type {(actor: Actor.Stored, rows: Force[]) => Promise<void>} put vagaries in force */
export const addForces = async (actor, rows) => {
  if (rows.length > 0) await writeRecord(actor, (record) => ({ rows: joined(record.rows, rows) }));
};

/** @type {(actor: Actor.Stored) => {key: string, value: number, label: string}[]} The figures in force on an actor now: the `troop-effects` contract (docs/lib/API.md). */
export const effectsOn = (actor) => effectsIn(recordOf(actor).rows, game.time.worldTime);

/** @type {(actor: Actor.Stored) => {on: Force[], past: Force[]}} the vagaries that run and those whose time is up */
export function forcesOf(actor) {
  const { rows } = recordOf(actor);
  return { on: inForce(rows, game.time.worldTime), past: over(rows, game.time.worldTime) };
}

/* ------------------------- the throw ------------------------- */

/** Dice thrown one formula at a time, each kept for the card that shows them. */
export function diceBox() {
  /** @type {Rolled[]} */
  const rolls = [];
  return {
    rolls,
    /** @type {(formula: string) => Promise<number>} */
    async throwOne(formula) {
      const roll = await new Roll(formula).evaluate();
      rolls.push(/** @type {Rolled} */ (/** @type {unknown} */ (roll)));
      return roll.total;
    },
  };
}

/**
 * The board: the entry itself, or the die and its modifier, and what else the kind asks.
 * @param {Kind} kind
 * @param {import("../lib/table-swaps.mjs").TableSwap} swap
 * @param {{modifier: number, save?: (modifier: number | null) => Promise<unknown>, day?: boolean}} how `modifier` is what the module works out; a kind that keeps none has no `save`
 * @returns {Promise<Said | null>} null when nothing is to be rolled
 */
export function askVagary(kind, swap, { modifier, save, day = false }) {
  const rolled = loc("board.rolled");
  const field = (/** @type {string} */ name, /** @type {string} */ control) => `<div class="form-group"><label for="vagary-${name}">${esc(loc(`board.${name}`))}</label>${control}</div>`;
  const number = (/** @type {string} */ name, /** @type {string} */ value = "") => field(name, `<input type="number" id="vagary-${name}" name="${name}" step="1" value="${value}" placeholder="${esc(rolled)}">`);
  const picks = () => entriesOf(kind).map(({ id, min, max, name }) => `<option value="${esc(id)}">${min}-${max} ${esc(name)}</option>`).join("");
  return askBoard({
    title: loc(`title.${kind}`),
    tables: { keys: [`vagaries.${kind}`], swap },
    content: () => `<p class="hint">${esc(loc("board.hint"))}</p>${field("entry", `<select id="vagary-entry" name="entry"><option value="">${esc(rolled)}</option>${picks()}</select>`)}
      ${number("natural")}${number("modifier", String(modifier))}${number("saves", "0")}${day ? number("day") : ""}`,
    read: (valueOf) => {
      const entry = valueOf("entry");
      return { entry: typeof entry === "string" ? entry : "", natural: numOrNull(valueOf("natural")), modifier: numOrNull(valueOf("modifier")), day: numOrNull(valueOf("day")), saves: numOrNull(valueOf("saves")) };
    },
    ...(save ? { save: async (/** @type {Said} */ said) => {
      await save(said.modifier ?? null);
    } } : {}),
  });
}

/** @typedef {{entry: Vagary | null, total: number | null, how: string}} Drawn */

/**
 * What comes: the entry a hand picked, or the die's, thrown twice where one of two stands.
 * @param {Kind} kind
 * @param {Said} said
 * @param {{parts: Part[], keep: "better" | "worse" | null, throwOne: (formula: string) => Promise<number>}} how
 * @returns {Promise<Drawn>}
 */
export async function drawVagary(kind, said, { parts, keep, throwOne }) {
  const rows = entriesOf(kind);
  const picked = rows.find(({ id }) => id === said.entry);
  if (picked) return { entry: picked, total: null, how: loc("card.byHand") };
  if (rows.length === 0) return { entry: null, total: null, how: "" };
  const worked = parts.reduce((sum, { value }) => sum + value, 0);
  const modifier = said.modifier ?? worked;
  const typed = said.natural ?? null;
  const thrown = typed === null ? [await throwOne(DIE), ...(keep === null ? [] : [await throwOne(DIE)])] : [typed];
  const natural = kept(thrown, keep);
  const why = modifier === worked ? parts.filter(({ value }) => value !== 0).map(({ label, value }) => `${label} ${signedText(value)}`) : [loc("card.typed", { n: signedText(modifier) })];
  const dice = thrown.length > 1 ? loc(`card.${keep}`, { a: String(thrown[0]), b: String(thrown[1]) }) : loc("card.rolled", { natural: String(natural) });
  return { entry: bandAt(rows, natural + modifier), total: natural + modifier, how: [dice, ...why].join(", ") };
}

/**
 * Post a vagary to the Judge.
 * @param {Actor.Stored} speaker
 * @param {{title: string, rows: RollCardRow[], results?: RollCardRow[], lines: string[], buttons?: RollCardAction[]}} card
 * @param {Rolled[]} rolls
 */
export async function postVagary(speaker, { title, rows, results = [], lines, buttons = [] }, rolls) {
  const content = renderRollCard({
    title, subtitle: speaker.name, buttons,
    sections: [{ rows }, ...(results.length > 0 ? [{ title: loc("card.results"), rows: results }] : [])],
    lines: lines.filter(Boolean),
  });
  await postToJudges(/** @type {never} */ ({ content, speaker: ChatMessage.getSpeaker({ actor: speaker }), rolls }));
}

/** @type {(drawn: Drawn) => {row: RollCardRow, text: string}} The card's first row and lines for what was drawn. */
export const drawnRow = ({ entry, total, how }) => ({ row: { name: entry?.name ?? loc("card.none"), detail: how, total: total ?? "" }, text: entry?.text ?? loc("card.blank") });
