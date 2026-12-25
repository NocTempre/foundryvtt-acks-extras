// @ts-check
/**
 * The powers of a magic item as the compiler ships them: each an `effects` spec of
 * field `power`, read at import into the item's own record (`magic/item-power.mjs`).
 *
 * A row authors its `powers`: the spell each casts, how it is spent, and `from`
 * locators for its figures. What every item of a sort shares (a potion's longest
 * duration, an implement's caster level) is the kind row's `powerSorts`, by book
 * and by the row's category or the sort a power names (`as`), with the boxes its
 * locators read. `reads` names locators of the kind row's `powerReads`.
 */

/** @typedef {{into: string, pattern: string, [key: string]: unknown}} Locator */
/** @typedef {{key?: string, spell?: string, as?: string, reads?: string[], from?: Locator[], [key: string]: unknown}} PowerRow */
/** @typedef {{page?: number, x0: number, x1: number, y0: number, y1: number}} Frame */
/** @typedef {{frames?: Frame[], from?: Locator[], power?: Record<string, unknown>}} PowerSort */
/** @typedef {{powerReads?: Record<string, Locator[]>, powerSorts?: Record<string, Record<string, PowerSort>>}} KindRow */
/** @typedef {{id: string, book: string, kind?: string, meta?: {category?: string, revisedBy?: string}, powers?: PowerRow[]}} ItemRow */

/**
 * The powers a row stands for: its own, else those of the earlier printing that
 * names it, so an item two books print is authored once.
 * @param {unknown} of  the row
 * @param {ItemRow[]} rows  every register row
 * @returns {PowerRow[]}
 */
export function powersFor(of, rows) {
  const row = /** @type {ItemRow} */ (of);
  return row.powers ?? rows.find((r) => r.kind === "kind.magicItem" && r.meta?.revisedBy === row.id)?.powers ?? [];
}

/**
 * The compiled specs of a row's powers and the boxes they read beside its text.
 * @param {{row: unknown, rows: unknown, kindRow: unknown}} of  a register row, every row beside it and its kind's row
 * @returns {{specs: Record<string, unknown>[], frames: Frame[]}}
 */
export function powerSpecs(of) {
  const { row, rows, kindRow } = /** @type {{row: ItemRow, rows?: ItemRow[], kindRow: KindRow}} */ (of);
  /** @type {Set<Frame>} */
  const frames = new Set();
  const specs = powersFor(row, rows ?? []).map(({ as, reads = [], from = [], ...power }) => {
    const sort = kindRow.powerSorts?.[row.book]?.[as ?? row.meta?.category ?? ""] ?? {};
    for (const frame of sort.frames ?? []) frames.add(frame);
    /** @type {Map<string, Locator>} */
    const locators = new Map();
    for (const loc of [...(sort.from ?? []), ...reads.flatMap((name) => kindRow.powerReads?.[name] ?? []), ...from]) locators.set(loc.into, loc);
    return { field: "power", onMiss: "blank", ...sort.power, ...power, ...(locators.size ? { from: [...locators.values()] } : {}) };
  });
  return { specs, frames: [...frames] };
}

/**
 * What is wrong with every row's authored powers.
 * @param {Map<string, unknown>} rows  the register's rows by id
 * @param {Map<unknown, unknown>} kinds  the kind rows by id
 * @returns {string[]}
 */
export function powersProblems(rows, kinds) {
  const byId = /** @type {Map<string, ItemRow>} */ (rows);
  const isSpell = (/** @type {string} */ id) => byId.get(id)?.kind === "kind.spell";
  return [...byId.values()].flatMap((row) => powerProblems(row, /** @type {KindRow} */ (kinds.get(row.kind) ?? {}), isSpell));
}

/**
 * What is wrong with a row's authored powers.
 * @param {ItemRow} row
 * @param {KindRow} kindRow
 * @param {(id: string) => boolean} isSpell
 * @returns {string[]}
 */
function powerProblems(row, kindRow, isSpell) {
  const out = [];
  const keys = new Set();
  for (const power of row.powers ?? []) {
    const at = `${row.id}: power ${power.key ?? "?"}`;
    if (!/^[a-z][A-Za-z0-9]*$/u.test(power.key ?? "") || keys.has(power.key)) out.push(`${at}: a power's key is its own, in letters and digits`);
    keys.add(power.key);
    if (power.spell && !isSpell(power.spell)) out.push(`${at}: ${power.spell} is no spell of the register`);
    if (power.as && !kindRow.powerSorts?.[row.book]?.[power.as]) out.push(`${at}: ${power.as} is no sort of ${row.book}`);
    for (const name of power.reads ?? []) if (!kindRow.powerReads?.[name]) out.push(`${at}: ${name} is no shared locator`);
  }
  return out;
}
