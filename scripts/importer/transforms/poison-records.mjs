// @ts-check
/**
 * The poisons lists' rows as the poisons items carry, from the staging records
 * the grid press puts for them (`grid-press.mjs` `pressGrid`). It reads records
 * only.
 */
import { parseCost } from "../gear-prices.mjs";

/** @typedef {import("../../equipment/poison-logic.mjs").Span} Span */
/** @typedef {import("../../equipment/poison-logic.mjs").PoisonEffect} PoisonEffect */
/** @typedef {import("../books/rr/poison-grid.mjs").Onsets} Onsets */
/** @typedef {{name: string, cost: number|null, forage: number|null, saveMod: number|null, injury: Span|null, ingestion: Span|null, effects: PoisonEffect[]}} PoisonRow */

/**
 * Every poison the press found whole. A row with a cell that is not read is left out.
 * @param {{records: {entry: string, field: string, value: unknown}[], reason: string|null}} press
 * @returns {PoisonRow[]}
 */
export function poisonRows(press) {
  if (press.reason) return [];
  /** @type {Map<string, Record<string, unknown>>} */
  const found = new Map();
  for (const { entry, field, value } of press.records) found.set(entry, { ...found.get(entry), [field]: value });
  /** @type {PoisonRow[]} */
  const rows = [];
  for (const row of found.values()) {
    const { tidy, "cells.forage": forage = null, "cells.save": saveMod = null, "cells.onset": onset, "cells.effect": effect, "cells.cost": cost }
      = /** @type {{"tidy"?: string, "cells.forage"?: number|null, "cells.save"?: number|null, "cells.onset"?: Onsets|null, "cells.effect"?: PoisonEffect[]|null, "cells.cost"?: string}} */ (row);
    if (!tidy || !effect || !(onset?.injury || onset?.ingestion)) continue;
    const effects = effect.map((one, i) => (i === 1 ? { ...one, after: onset.second } : one));
    rows.push({ name: tidy, cost: parseCost(cost ?? ""), forage, saveMod, injury: onset.injury, ingestion: onset.ingestion, effects });
  }
  return rows;
}
