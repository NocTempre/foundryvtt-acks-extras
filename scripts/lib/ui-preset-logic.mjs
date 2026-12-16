// @ts-check
/**
 * The default-sheet ladder — pure, so the harness can assert it.
 *
 * A world's UI preset names the RUNG it prefers: this module's sheets, the
 * system's, or Foundry's. Every registered sheet belongs to one rung by the
 * scope its id was registered under, and a document type the preferred rung
 * has no sheet for falls through the remaining rungs in one fixed order —
 * extras, then the system, then Foundry — so a type is never left without a
 * sheet. Foundry registers no Actor or Item sheet of its own, so on those the
 * `foundry` rung is empty and the ladder lands on this module's.
 *
 * One kind of type is outside the preset's reach: a sub-type this module
 * DEFINES. The preset moves the look, never the ability to open the window.
 */
import { MODULE_ID } from "./constants.mjs";

/** The three presets, as the world setting stores them. */
export const UI_PRESET = Object.freeze({ foundry: "foundry", core: "acksCore", extras: "acksExtras" });

/** The three rungs a registered sheet can belong to, by the scope of its id. */
export const RUNG = Object.freeze({ extras: "extras", core: "core", foundry: "foundry" });

/** The fall-through order, richest first. */
export const LADDER = Object.freeze([RUNG.extras, RUNG.core, RUNG.foundry]);

/** @type {Readonly<Record<string, string | undefined>>} The rung each preset names, by the preset's stored value. */
const PRESET_RUNG = Object.freeze({
  [UI_PRESET.foundry]: RUNG.foundry,
  [UI_PRESET.core]: RUNG.core,
  [UI_PRESET.extras]: RUNG.extras,
});

/**
 * The look a preset carries: `foundry` hands the tokens back; the other two keep the ACKS look.
 * @param {string} preset
 * @returns {"core" | "book"}
 */
export function presetLook(preset) {
  return preset === UI_PRESET.foundry ? "core" : "book";
}

/**
 * The rungs a preset tries, preferred first, then the ladder's own order.
 * @param {string} preset
 * @returns {string[]}
 */
export function rungOrder(preset) {
  const first = PRESET_RUNG[preset] ?? RUNG.extras;
  return [first, ...LADDER.filter((r) => r !== first)];
}

/**
 * Which registered sheet a type should default to under `preset`.
 *
 * @param {Array<{id: string, rung: string|null, default?: boolean, canBeDefault?: boolean, breadth?: number}>} sheets
 *   the type's registry entries in registration order, each tagged with its
 *   rung — null for a scope outside the ladder — and its breadth, the number of
 *   types it is registered for. A rung whose declared default another rung's
 *   registration cleared (Foundry clears every other default on a
 *   `makeDefault`) falls to its narrowest sheet: the one made for this type
 *   over one registered for every type, as the system's weapon sheet is.
 * @param {string} preset one of `UI_PRESET`.
 * @param {Record<string, string>} [declared] each rung's own declared default —
 *   the id that carried the flag when the rung registered — so a rung holding
 *   several sheets keeps its own choice after the flag has moved elsewhere.
 * @param {string} [type] the document sub-type being flagged. A sub-type this
 *   module defines tries this module's rung ONLY: the system's item sheet
 *   builds its details partial from the document's type, so it throws on a type
 *   it does not define, and no preset may choose a sheet that cannot open.
 * @returns {string|null} the id to flag, or null when the ladder has no say: no
 *   ladder sheet is registered, or the current default belongs to a scope
 *   outside the ladder (a third-party sheet that made itself default stands).
 */
export function chooseDefault(sheets, preset, declared = {}, type = "") {
  const current = sheets.find((s) => s.default);
  if (current && !current.rung) return null;
  const owned = typeof type === "string" && type.startsWith(`${MODULE_ID}.`);
  for (const rung of owned ? [RUNG.extras] : rungOrder(preset)) {
    const candidates = sheets.filter((s) => s.rung === rung && s.canBeDefault !== false);
    if (!candidates.length) continue;
    const own = candidates.find((s) => s.id === declared[rung]) ?? candidates.find((s) => s.default);
    return (own ?? candidates.reduce((a, s) => ((s.breadth ?? 1) < (a.breadth ?? 1) ? s : a))).id;
  }
  return null;
}

/**
 * The `core.sheetClasses` value with every pin naming a ladder sheet removed,
 * as a copy, and whether anything was removed. `rungOf` maps a sheet id to
 * its rung (null outside the ladder); `documents` names the document types
 * the ladder governs. A pin naming a third-party sheet stays.
 * @param {Record<string, Record<string, unknown>> | null | undefined} stored
 * @param {(id: string) => string | null} rungOf
 * @param {Iterable<string>} documents
 * @returns {{stored: Record<string, Record<string, unknown>>, unpinned: boolean}}
 */
export function withoutLadderPins(stored, rungOf, documents) {
  const out = structuredClone(stored ?? {});
  let unpinned = false;
  for (const doc of documents) {
    const pins = out[doc];
    if (!pins) continue;
    for (const [type, id] of Object.entries(pins)) {
      if (typeof id === "string" && rungOf(id)) {
        // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- plain stored data; the key is each pinned type
        delete pins[type];
        unpinned = true;
      }
    }
  }
  return { stored: out, unpinned };
}

/**
 * Each rung's own declared default, read from the flags as the registry stands.
 * @param {Array<{id: string, rung?: string | null, default?: boolean}>} sheets
 * @returns {Record<string, string>}
 */
export function declaredDefaults(sheets) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const s of sheets) if (s.default && s.rung) out[s.rung] = s.id;
  return out;
}
