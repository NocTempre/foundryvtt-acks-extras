// @ts-check
/* global game */
/**
 * The words of a wielded weapon's two figures on the Equipment tab: the attack
 * button's tooltip and the parts that follow the damage die's. Pure over the
 * rows it is given (`{label, value}`, a part and its signed figure); where those
 * rows come from is `attack-tips.mjs`.
 *
 * A tooltip here says where a figure came from, never what the rule says: each
 * part is named by its source and carries the actor's own figure. The parts the
 * roll carries are joined and counted; the ones that apply only in some case
 * (`heldBack`) follow apart, named with the case they wait on, and are never
 * part of what the first list adds up to.
 */

/**
 * A figure with an explicit sign; a string a model already signed is kept.
 * @param {*} value
 */
export function signedFigure(value) {
  if (typeof value === "number") return value < 0 ? `${value}` : `+${value}`;
  const text = String(value ?? "").trim();
  return text.startsWith("+") || text.startsWith("-") ? text : `+${text}`;
}

/** One part as the tooltip lists it: its source's name, then its figure. */
export const partText = (/** @type {*} */ { label, value }) => game.i18n.format("ACKS-CHARACTER.stats.part", { label, value: signedFigure(value) });

/** The parts joined as the Stats tab's tooltips join theirs. */
export const partsText = (/** @type {*} */ rows) => rows.map(partText).join(" · ");

/** The sentence naming the parts left out of the figure because they apply only in some case; "" with none. */
const heldBackSentence = (/** @type {*} */ heldBack) => (heldBack.length ? game.i18n.format("ACKS-CHARACTER.equipment.tip.heldBack", { parts: partsText(heldBack) }) : "");

/**
 * The attack button's tooltip: the word Attack, then each part the attack
 * carries, then (apart) the parts that apply only in some case, then the page
 * reference of the procedure the parts belong to.
 * @param {Array<{label: string, value: number|string}>} rows  the parts the attack carries
 * @param {Array<{label: string, value: number|string}>} [heldBack]  the parts it carries only in some case
 * @param {string} [cite]  the page reference that closes the tooltip
 */
export function attackTipText(rows, heldBack = [], cite = "") {
  const head = game.i18n.localize("ACKS-CHARACTER.equipment.tip.attack");
  const body = rows.length ? partsText(rows) : game.i18n.localize("ACKS-CHARACTER.equipment.tip.none");
  const sentence = heldBackSentence(heldBack);
  return `${head} · ${body}${sentence ? `. ${sentence}` : ""}${cite ? ` ${cite}` : ""}`;
}

/**
 * A loadout line replaced by the parts its ledger names, each the ability,
 * item or rule that wrote it with its own figure. The parts stand in for the
 * line only when there are some and they add up to it; otherwise the line
 * stays, named by its effect.
 * @param {{label: string, value: number}} line  the loadout effect's line on one field
 * @param {Array<{label: string, value: number}>|null} parts  the ledger's parts of that field
 */
export function partsOrLine(line, parts) {
  if (!parts?.length) return [line];
  return parts.reduce((sum, part) => sum + part.value, 0) === line.value ? parts : [line];
}

/**
 * What a weapon's damage line adds to the sentence about where its die came from:
 * the parts the damage roll carries, then the ones that apply only in some case.
 * "" when there are none of either, so the line's own tooltip stands unchanged.
 * @param {Array<{label: string, value: number|string}>} rows
 * @param {Array<{label: string, value: number|string}>} [heldBack]
 */
export function damagePartsText(rows, heldBack = []) {
  const own = rows.length ? game.i18n.format("ACKS-CHARACTER.equipment.tip.damageParts", { parts: partsText(rows) }) : "";
  return [own, heldBackSentence(heldBack)].filter(Boolean).join(" ");
}

/**
 * One part of the seam replaced by the lines that make it: the effects that
 * move a field the system folds into a single row (an actor's attack or damage
 * bonus). Each line is named by its effect, and what the lines do not account
 * for stays on the system's own row, so the rows still add up to the row. A row
 * with no lines, or whose figure is not a plain number, is returned as it was.
 *
 * @param {{label: string, value: number|string}} row  the row the seam returned
 * @param {Array<{label: string, value: number}>} lines  what each active effect does to the field the row reads
 * @returns {Array<{label: string, value: number|string}>}
 */
export function splitRow(row, lines) {
  const total = Number(row?.value);
  if (!Number.isFinite(total) || !lines?.length) return [row];
  const named = lines.map((line) => ({ label: line.label, value: signedFigure(line.value) }));
  const rest = total - lines.reduce((sum, line) => sum + line.value, 0);
  return rest ? [{ label: row.label, value: signedFigure(rest) }, ...named] : named;
}
