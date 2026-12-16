// @ts-check
/**
 * The Follower Card's decisions on plain data: how a
 * Hit Dice rating and a damage line read, what the rank under the name says,
 * which save targets a body has, and how a power's text shortens to a line.
 * `follower-card.mjs` reads an actor through these.
 */
import { signed, SAVE_KEYS } from "./frame-model.mjs";
import { toNum as num } from "./util.mjs";
import { htmlText } from "./secrets.mjs";

/**
 * Hit Dice as the printed card writes them: an integer, or the fraction glyph.
 * @param {unknown} hd
 * @returns {string}
 */
export function hdText(hd) {
  const n = num(hd);
  /** @type {Record<number, string>} */
  const glyphs = { 0.5: "½", 0.25: "¼", 0.125: "⅛" };
  return glyphs[n] ?? String(n);
}

/**
 * A damage die with a modifier appended; a blank die stays blank, a zero modifier adds nothing.
 * @param {string | null | undefined} dice
 * @param {unknown} mod
 * @returns {string}
 */
export function withMod(dice, mod) {
  if (!dice) return "";
  const m = num(mod);
  return m ? `${dice}${signed(m)}` : dice;
}

/**
 * The damage bonus the card shows for a kind of attack: the Tweaks adjustment
 * for its side, and the damage bonus of the weapon the row rolls (`item`),
 * which the system adds to the same roll.
 * @param {{system?: {damage?: {mod?: {melee?: unknown, missile?: unknown}}}} | null | undefined} actor
 * @param {string} type
 * @param {{system?: {bonus?: {damage?: unknown}}} | null} [item]
 * @returns {number}
 */
export function shownDamageBonus(actor, type, item = null) {
  return num(actor?.system?.damage?.mod?.[type === "missile" ? "missile" : "melee"]) + num(item?.system?.bonus?.damage);
}

/**
 * An attack throw as its target figure, `9+`; blank where the throw is not a number.
 * @param {unknown} target
 * @returns {string}
 */
export function throwFigure(target) {
  return typeof target === "number" && Number.isFinite(target) ? `${target}+` : "";
}

/**
 * The line under the name: the class and its level for a body with a class,
 * the Hit Dice and the type's own name for one without, the type's name alone
 * for a body that rates neither.
 * @param {{klass?: string, level?: string | number | null, hd?: string | number | null, hdWord?: string, typeLabel?: string}} [rank]
 * @returns {string}
 */
export function rankLine({ klass = "", level = "", hd = "", hdWord = "HD", typeLabel = "" } = {}) {
  if (klass && level !== "" && level != null) return `${klass} ${level}`;
  if (hd !== "" && hd != null) return [`${hd} ${hdWord}`, typeLabel].filter(Boolean).join(" · ");
  return klass || typeLabel || "";
}

/**
 * The five save targets in the frame's order; null where the body stores
 * none of them.
 * @param {Record<string, unknown> | null | undefined} saves
 * @returns {number[] | null}
 */
export function saveTargets(saves) {
  if (!saves || typeof saves !== "object") return null;
  const targets = SAVE_KEYS.map((key) => {
    const slot = saves[key];
    if (slot == null) return null;
    const stored = /** @type {{value?: unknown}} */ (slot).value;
    return num(stored ?? slot);
  });
  return targets.some((t) => t != null) ? targets.map((t) => t ?? 0) : null;
}

/**
 * Five targets as one line, dot-separated.
 * @param {number[] | null | undefined} targets
 * @returns {string}
 */
export function savesLine(targets) {
  return (targets ?? []).map(String).join(" · ");
}

/**
 * The number-appearing formulas a body stores, as `{check, formula}` in the
 * order dungeon (`d`), wilderness (`w`); a side with no formula is left out.
 * @param {{d?: string | number | null, w?: string | number | null} | null | undefined} appearing
 * @returns {{check: string, formula: string}[]}
 */
export function appearingSides(appearing) {
  /** @type {["d" | "w", string][]} */
  const sides = [["d", "dungeon"], ["w", "wilderness"]];
  return sides
    .map(([key, check]) => ({ check, formula: String(appearing?.[key] ?? "").trim() }))
    .filter((side) => side.formula);
}

/**
 * Prose shortened to one line (`htmlText`), cut at the first sentence end past the floor or at the ceiling with an
 * ellipsis.
 * @param {string | null | undefined} text
 * @param {{max?: number, min?: number}} [limits]
 * @returns {string}
 */
export function oneLine(text, { max = 72, min = 24 } = {}) {
  const plain = htmlText(text);
  if (plain.length <= max) return plain;
  const stop = plain.slice(0, max).search(/[.;!?](?=\s)/u);
  const cut = stop >= min ? plain.slice(0, stop + 1) : plain.slice(0, max).replace(/\s+\S*$/u, "");
  return cut.length < plain.length ? `${cut.trimEnd()}…` : cut;
}

/**
 * The caster strip's slots, one per spell level that has a slot or a cast:
 * the system's `spells[n].max` beside the sum of `system.cast` over the
 * spells of that level, as the system's own sheet counts them. Levels come as
 * strings, lowest first.
 * @param {Record<string, {max?: unknown} | undefined> | null | undefined} coreSpells
 * @param {{system?: {lvl?: unknown, cast?: unknown}}[] | null | undefined} spells
 * @returns {{lvl: string, used: number, max: number}[]}
 */
export function casterSlots(coreSpells, spells) {
  /** @type {Map<string, number>} */
  const used = new Map();
  for (const s of spells ?? []) {
    const lvl = String(num(s.system?.lvl, 1));
    used.set(lvl, (used.get(lvl) ?? 0) + Math.max(0, num(s.system?.cast)));
  }
  const levels = new Set([...Object.keys(coreSpells ?? {}).filter((k) => /^\d+$/u.test(k)), ...used.keys()]);
  return [...levels]
    .sort((a, b) => Number(a) - Number(b))
    .map((lvl) => ({ lvl, used: used.get(lvl) ?? 0, max: num(coreSpells?.[lvl]?.max) }))
    .filter((slot) => slot.max > 0 || slot.used > 0);
}
