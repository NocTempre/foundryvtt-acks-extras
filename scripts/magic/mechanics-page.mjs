// @ts-check
/**
 * The spell sheet's Mechanics tab: its effect rows as the list shows them, the
 * preview beside them, and what the page listens to that no action carries.
 */
import { castPreview } from "./cast-preview.mjs";
import { effectHeading, joined } from "./effect-heading.mjs";
import { effectRowView } from "./describe.mjs";
import { effectRow } from "./apps/cast-dialog-model.mjs";
import { damageTypeIcon } from "../lib/damage-type.mjs";
import { moveEffectRow, rowScopeText } from "../lib/apps/effect-row-editor.mjs";

/** @typedef {import("./effect-heading.mjs").Say} Say */
/** @typedef {import("./effect-heading.mjs").HeadedRow & {damage?: Iterable<string>, anyOf?: Record<string, unknown>[]}} PageRow */
/** @typedef {Parameters<typeof castPreview>[0] & {effects?: PageRow[], cite?: string}} PageSpell */

/** Whether a row holds to evil, as the books word a protection: enemies not of the source's alignment, or the chaotic among some kinds. */
function againstEvil(/** @type {PageRow} */ { anyOf = [] }) {
  const [enemies, chaotic] = anyOf;
  return anyOf.length === 2 && enemies?.["vsEnemy"] === true && enemies["vsAlignmentOf"] === "source" && enemies["vsAlignmentMode"] === "except" && chaotic?.["vsAlignment"] === "chaotic";
}

/** The image of a status by its id, or null where the world names none. */
const statusImage = (/** @type {string} */ id) => CONFIG.statusEffects.find((status) => status.id === id)?.img ?? null;

/**
 * What the Mechanics tab shows of a spell at a caster level.
 * @param {PageSpell} spell the spell's own data
 * @param {number} level
 * @param {{say: Say, nameOf: (ref: string) => string | null, fieldLabel: (name: string) => string, areaText: (area: object) => string}} words
 */
export function mechanicsPage(spell, level, { say, nameOf, fieldLabel, areaText }) {
  const scopeText = (/** @type {object} */ row) => {
    if (againstEvil(/** @type {PageRow} */ (row))) return say("mech.evil");
    const whom = rowScopeText(row);
    return whom && say("mech.against", { whom });
  };
  const preview = castPreview(spell, level, { say, nameOf, scopeText, areaText, statusImg: statusImage });
  const byHand = say("mech.byHand");
  const effectRows = (spell.effects ?? []).map((row, index) => {
    const { name, line } = effectHeading(row, { say, nameOf, scopeText });
    const { icon, img } = effectRow(row, statusImage);
    const [kind] = [...(row.damage ?? [])];
    return {
      ...effectRowView(row, index, { nameOf, cite: spell.cite ?? "", fieldLabel, say }),
      icon: row.type === "damage" && kind ? damageTypeIcon(kind) : icon,
      img,
      name,
      line: preview.loose.includes(index) && line !== byHand ? joined([line, byHand]) : line,
    };
  });
  return { effectRows, preview };
}

/** The level a spell's owner casts at, first level where nobody owns it. */
export const ownerLevel = (/** @type {{parent?: {system?: {details?: {level?: unknown}}} | null}} */ spell) => Number(spell.parent?.system?.details?.level ?? 1) || 1;

/** @typedef {Parameters<typeof moveEffectRow>[0]} Store */

/**
 * Hear the page: its preview's level, which is its own, so the sheet's form never hears of it; and, on a sheet that may be edited, its rows as they are
 * dragged to another place or moved with Alt and an arrow key.
 * @param {{previewLevel: number | null, render: (options: object) => Promise<unknown>}} sheet
 * @param {HTMLElement} element
 * @param {Store | null} store null on a sheet that may only be read
 */
export function wireMechanics(sheet, element, store) {
  const input = /** @type {HTMLInputElement | null} */ (element.querySelector("[data-preview-level]"));
  input?.addEventListener("change", (event) => {
    event.stopPropagation();
    sheet.previewLevel = Math.max(1, Math.floor(Number(input.value))) || 1;
    void sheet.render({ parts: ["mechanics"] });
  });
  if (!store) return;
  /** @type {{from: number | null}} */
  const held = { from: null };
  for (const row of /** @type {NodeListOf<HTMLElement>} */ (element.querySelectorAll("[data-effect-row]"))) wireRow(row, held, store);
}

/** One row's part in moving the list's rows. */
function wireRow(/** @type {HTMLElement} */ row, /** @type {{from: number | null}} */ held, /** @type {Store} */ store) {
  const index = Number(row.dataset["effectRow"]);
  row.addEventListener("dragstart", () => {
    held.from = index;
  });
  row.addEventListener("dragend", () => {
    held.from = null;
  });
  row.addEventListener("dragover", (event) => {
    if (held.from !== null) event.preventDefault();
  });
  row.addEventListener("drop", (event) => {
    if (held.from === null) return;
    event.preventDefault();
    event.stopPropagation();
    void moveEffectRow(store, held.from, index);
  });
  row.addEventListener("keydown", (event) => {
    if (!event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    void moveEffectRow(store, index, index + (event.key === "ArrowUp" ? -1 : 1));
  });
}
