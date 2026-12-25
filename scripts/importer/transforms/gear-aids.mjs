// @ts-check
/**
 * What a piece of gear adds to a throw made with it (RR pp. 143-145) and what
 * aiming by a mirror (RR p. 144) and wearing garlic (MM p. 322) do to an attack, and the save wolfsbane asks for (RR p. 143) with how long the flight lasts (RR p. 37), from the staging records the
 * `equipment` extraction keeps to the engine tables `gearAids`, one editable row
 * for each piece, `mirrorAim`, `garlicWard` and `wolfsbaneStrike`. It reads no source. A piece whose figure was
 * not read has no row.
 */
/** The document the tables join. */
export const GEAR_AIDS_DOC_ID = "equipment";

/**
 * Each piece by the words an item's name holds, the throws it helps and the raw figure it is worth. A saw whose
 * name gives no size is the smaller one.
 */
const PIECES = Object.freeze([
  { gear: "Holy Book", helps: "theology", raw: "holyBookFigure", key: "holyBook" },
  { gear: "Superior Instrument", helps: "performance", raw: "handGearFigures", key: "superior" },
  { gear: "Masterpiece Instrument", helps: "performance", raw: "handGearFigures", key: "masterpiece" },
  { gear: "Surgical Saw", helps: "injury", raw: "sawFigures", key: "small" },
  { gear: "Large Surgical Saw", helps: "injury", raw: "sawFigures", key: "large" },
]);

/**
 * The engine tables and the raw tables each is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({
  [GEAR_AIDS_DOC_ID]: { gearAids: ["holyBookFigure", "handGearFigures", "sawFigures"], mirrorAim: "handGearFigures", garlicWard: "garlicFigure", wolfsbaneStrike: ["wolfsbaneSave", "rebukedLength"] },
});

/** @typedef {{gear: string, helps: string, bonus: number}} GearAidRow */

/**
 * The engine tables from the raw ones, each left out where nothing was read.
 * @param {Record<string, unknown>} [raw]
 * @returns {{gearAids?: {rows: GearAidRow[]}, mirrorAim?: {attack: number}, garlicWard?: {attack: number}, wolfsbaneStrike?: {save: string, rounds: number | null}}}
 */
export function assembleGearAids(raw = {}) {
  const said = /** @type {Record<string, Record<string, unknown> | undefined>} */ (raw);
  const rows = PIECES.flatMap(({ gear, helps, raw: table, key }) => {
    const bonus = said[table]?.[key];
    return typeof bonus === "number" ? [{ gear, helps, bonus }] : [];
  });
  const attack = said["handGearFigures"]?.["mirror"];
  const ward = said["garlicFigure"]?.["attack"];
  const save = said["wolfsbaneSave"]?.["save"];
  const rounds = said["rebukedLength"]?.["rounds"];
  return { ...(rows.length > 0 ? { gearAids: { rows } } : {}), ...(typeof attack === "number" ? { mirrorAim: { attack } } : {}), ...(typeof ward === "number" ? { garlicWard: { attack: ward } } : {}), ...(typeof save === "string" ? { wolfsbaneStrike: { save, rounds: typeof rounds === "number" ? rounds : null } } : {}) };
}
