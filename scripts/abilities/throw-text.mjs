// @ts-check
/**
 * What an ability's throw says of itself on its board, its card and its
 * tooltip: the parts its target was worked out from, the circumstances it may be
 * made under, and the modifiers that wait on a condition. Text and form fields
 * only; ability-rolls.mjs works the figures out.
 */
import { isMeasure } from "../lib/vocab.mjs";

/** @import { DialogField } from "../lib/roll-dialog.mjs" */

/** @typedef {{label: string, cite?: string, value?: number | null, set?: boolean, bar?: boolean, when?: string, kind?: string, yieldsTo?: string}} Part One part of a throw. */

/** @typedef {{auto?: Part | null, set?: Part | null, bar?: Part | null, added?: Part[], dropped: Part[], pending: Part[]}} RecordNote What the spell records told of a throw. */

/** @typedef {{record?: RecordNote | null, parts?: Part[]}} Verdict */

/** @typedef {{rollType?: string} | null | undefined} Throw */

/** @typedef {{name: string, amount: number, condition: string}} Offer A modifier that waits on a condition. */

/** @typedef {Offer & {key: string, replaces: boolean}} WaitingRow */

/**
 * A number with its sign always shown. Its text lands in roll formulas, so a
 * negative keeps the ASCII hyphen; lib's `signed` writes U+2212, which a formula
 * cannot parse.
 * @param {number} n
 * @returns {string}
 */
export const signed = (n) => `${n >= 0 ? "+" : ""}${n}`;

/**
 * A part's figure with its sign, empty where it has none.
 * @param {Part} part
 * @returns {string}
 */
const figure = ({ value }) => (typeof value === "number" && Number.isFinite(value) ? signed(value) : "");

/**
 * The throw's sign: "-" under, nothing on an exact match, "+" otherwise.
 * @param {Throw} roll
 * @returns {string}
 */
function suffixOf(roll) {
  if (roll?.rollType === "below") return "-";
  return roll?.rollType === "result" ? "" : "+";
}

/**
 * A spoken part with its page: "Spell (RR p.1)".
 * @param {Part} part
 * @returns {string}
 */
export const cited = (part) => (part.cite ? `${part.label} (${part.cite})` : part.label);

/**
 * One itemized part of a target: its source with its page, and its figure.
 * @param {Part} part
 * @returns {string}
 */
const partText = (part) => `${cited(part.kind === "conditions" ? { ...part, label: game.i18n.localize("ACKS-LIB.statusPalette.source.condition") } : part)} ${figure(part)}`.trim();

/**
 * A part that yielded to another, with what it would have done.
 * @param {Part} part
 * @param {Throw} roll
 * @returns {string}
 */
function yieldedText(part, roll) {
  const set = part.value == null ? "" : `${part.value}${suffixOf(roll)}`;
  const name = `${cited(part)} ${part.set ? set : figure(part)}`.trim();
  return game.i18n.format("ACKS-LIB.rollMods.yields", { name, to: part.yieldsTo ?? "" });
}

/**
 * The parts behind a throw a spell record touched, as one line for a tooltip:
 * what made it automatic, the target a part set, every bonus with its source
 * (abilities, spells, the score, conditions), what yielded to what and a part
 * that bars the throw. Empty where no record touched the throw.
 * @param {Throw} roll
 * @param {Verdict | null | undefined} verdict
 * @returns {string}
 */
export function provenance(roll, verdict) {
  const note = verdict?.record;
  if (!note) return "";
  const bits = [];
  if (note.auto) bits.push(`${cited(note.auto)} ${game.i18n.localize("ACKS-ABILITIES.roll.autoShort")}`);
  if (note.set) bits.push(note.set.value == null ? cited(note.set) : `${cited(note.set)} = ${note.set.value}${suffixOf(roll)}`);
  bits.push(...(verdict.parts ?? []).map(partText), ...note.dropped.map((part) => yieldedText(part, roll)));
  // A part the throw cannot tell applies is named and never added, so the Judge sees it beside the figure.
  for (const part of note.pending) bits.push(game.i18n.format("ACKS-ABILITIES.roll.pendingShort", { name: `${part.label} ${figure(part)}`.trim() }));
  // A part that bars the throw is named, so a tooltip read while a mask is worn says why a player cannot roll it.
  if (note.bar) bits.push(game.i18n.format("ACKS-ABILITIES.roll.circumstance.bars", { name: cited(note.bar) }));
  return bits.join(" · ");
}

/**
 * What a throw's target was worked out from, for its card and its board: the
 * spell records' line where one touched it, else each standing bonus with its
 * page. The score's term is on a line of its own (`scoreText`).
 * @param {Throw} roll
 * @param {Verdict | null | undefined} verdict
 * @returns {string}
 */
export function workedLine(roll, verdict) {
  if (!roll || isMeasure(roll.rollType) || !verdict) return "";
  if (verdict.record) return provenance(roll, verdict);
  return (verdict.parts ?? []).filter((part) => part.kind !== "score").map(partText).join(" · ");
}

/* -------------------------------------------- */
/*  Circumstances                                */
/* -------------------------------------------- */

/**
 * The form name of a circumstance's box.
 * @param {string} word
 * @returns {string}
 */
export const circumstanceName = (word) => `circumstance-${word}`;

/**
 * The record parts a throw told and left unapplied because they wait on a
 * circumstance a throw can name, grouped by that word. Empty where the throw has none.
 * @param {Verdict | null | undefined} verdict
 * @returns {Map<string, Part[]>}
 */
export function waitingOn(verdict) {
  /** @type {Map<string, Part[]>} */
  const waiting = new Map();
  for (const entry of verdict?.record?.pending ?? []) {
    if (entry.when) waiting.set(entry.when, [...(waiting.get(entry.when) ?? []), entry]);
  }
  return waiting;
}

/**
 * The word's name on a control: the lang key where the module words it, else
 * the label of the first record part that waits on it.
 * @param {string} word
 * @param {Part[] | undefined} entries
 * @returns {string}
 */
function circumstanceLabel(word, entries) {
  const key = `ACKS-ABILITIES.roll.circumstance.${word}`;
  return game.i18n.has(key) ? game.i18n.localize(key) : (entries?.[0]?.label ?? word);
}

/**
 * One box a throw's board offers for a circumstance record parts wait on,
 * unticked unless `worn` (the thrower's mask names it) and drawn locked when
 * `locked`. Its hint names each part with its figure, or as a bar.
 * @param {string} word
 * @param {Part[]} entries
 * @param {{worn?: boolean, locked?: boolean}} [state]
 * @returns {DialogField}
 */
export function circumstanceField(word, entries, { worn = false, locked = false } = {}) {
  const hint = entries.map((part) => (part.bar ? game.i18n.format("ACKS-ABILITIES.roll.circumstance.bars", { name: part.label }) : `${part.label} ${figure(part)}`.trim())).join(" · ");
  return { name: circumstanceName(word), label: circumstanceLabel(word, entries), kind: "checkbox", value: worn, locked, hint };
}

/**
 * The card's lines for the circumstances a throw was made under: each ticked
 * word with the parts it added, a warning for each word the worn mask names that
 * a Judge left unticked (`unworn`), a warning for each word the worn mask rules
 * out that a Judge ticked (`against`), and a warning where a part bars the throw
 * (a Judge's, which posts).
 * @param {{ticked: string[], unworn: string[], against: string[], barring: string}} said
 * @param {Map<string, Part[]>} waiting
 * @param {Verdict} verdict
 * @returns {string[]}
 */
export function circumstanceLines({ ticked, unworn, against, barring }, waiting, verdict) {
  /** @param {string} word */
  const named = (word) => ({ word: circumstanceLabel(word, waiting.get(word)) });
  const lines = [];
  for (const word of ticked) {
    const parts = (verdict.record?.added ?? []).filter((part) => part.when === word);
    if (parts.length > 0) lines.push(game.i18n.format("ACKS-ABILITIES.roll.circumstance.line", { ...named(word), parts: parts.map(partText).join(" · ") }));
  }
  for (const word of unworn) lines.push(game.i18n.format("ACKS-ABILITIES.roll.circumstance.unticked", named(word)));
  for (const word of against) lines.push(game.i18n.format("ACKS-ABILITIES.roll.circumstance.against", named(word)));
  if (barring) lines.push(game.i18n.format("ACKS-ABILITIES.roll.circumstance.warned", { name: barring }));
  return lines;
}

/* -------------------------------------------- */
/*  Modifiers that wait on a condition           */
/* -------------------------------------------- */

/**
 * The conditioned rows as they are offered: a row that replaces stands in place
 * of the waiting row of its key, and one that comes to nothing is left out.
 * @param {WaitingRow[]} rows
 * @returns {Offer[]}
 */
export function offersOf(rows) {
  const replacing = new Map(rows.filter((row) => row.replaces).map((row) => [row.key, row]));
  return rows
    .filter((row) => !row.replaces)
    .map((row) => {
      const { name, amount } = replacing.get(row.key) ?? row;
      return { name, amount, condition: row.condition };
    })
    .filter((row) => row.amount !== 0);
}

/**
 * The form name of the box of the offer at `index`.
 * @param {number} index
 * @returns {string}
 */
const offerName = (index) => `offer-${index}`;

/**
 * An offer by the ability that states it, with its figure.
 * @param {Offer} offer
 * @returns {string}
 */
const offerLabel = (offer) => `${offer.name} ${signed(offer.amount)}`;

/**
 * The box a throw's board draws for each offer, with the condition as its hint.
 * @param {Offer[]} offers
 * @returns {DialogField[]}
 */
export const offerFields = (offers) => offers.map((offer, index) => ({ name: offerName(index), label: offerLabel(offer), kind: "checkbox", value: false, hint: offer.condition }));

/**
 * What the ticked offers bring: each one's part of the roll, and the card's line
 * for it. A bonus helps a throw made under its target by lowering the die.
 * @param {Offer[]} offers
 * @param {string[]} ticked the ticked boxes' names
 * @param {string} type the throw's roll type
 * @returns {{parts: {value: number, label: string}[], lines: string[]}}
 */
export function takenOffers(offers, ticked, type) {
  const taken = offers.filter((_offer, index) => ticked.includes(offerName(index)));
  return {
    parts: taken.map(({ name, amount }) => ({ value: type === "below" ? -amount : amount, label: name })),
    lines: taken.map((offer) => `${offerLabel(offer)}: ${offer.condition}`),
  };
}
