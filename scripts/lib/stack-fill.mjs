// @ts-check
/* global game */
/**
 * One reader of how full a stack is, over the stores that already hold it.
 *
 * A bundle of arrows, a week's rations and a waterskin each keep "what is left
 * of a stack" in their own fields and spend it through their own write. This
 * holds no store of its own: a feature that owns one registers it
 * (`registerFillSource`, the `registerApparentDerivation` shape), and the
 * readers below ask the first source that claims the item. Lib imports no
 * feature, so what a source reads and writes stays with the feature that owns
 * the field.
 *
 * Fill is what is left against what the row's bundles hold, never against an
 * invented ceiling: every size a source reports comes from the item itself.
 */

/**
 * What a source reads off an item, or null where the item holds nothing to
 * read.
 * @typedef {object} Fill
 * @property {number} left what is left, in `unit`
 * @property {number} of what the row's bundles hold, in `unit`; `left` never exceeds it
 * @property {"count"|"days"|"charges"} unit what `left` counts
 * @property {number} per the size of one bundle or unit, in `unit`
 * @property {number} bundles how many bundles the row holds
 * @property {string} from where `per` came from as far as the source can tell
 *   (`name`, `import`, `hand`, `foraged`), for a tooltip naming it
 * @property {string} [cite] the page reference a size read from the import is
 *   printed on, in the source's own words; blank or absent where there is none
 * @property {boolean} [blind] a seat other than the Judge's is told neither `left` nor `of`
 *   (a property of the item, not the viewer; `blindTo` answers for a seat)
 * @property {boolean} [unseen] a seat other than the Judge's is not told the item counts
 *   anything, so it is offered no control on it either; an unseen fill is also `blind`
 */

/**
 * A registered store of partial stacks.
 * @typedef {object} FillSource
 * @property {string} id the source's name; registering it again replaces it
 * @property {(item: object) => boolean} claims whether this store holds the item's fill
 * @property {(item: object) => Fill|null} read
 * @property {(item: object, n: number, opts: {moved: boolean}) => Promise<number>} spend lowers it by
 *   `n` through the store's own write and returns what is left; the caller has already held `n` to
 *   what is left. `moved` says the amount goes to another row and is not used, so a store that
 *   counts use (a hand-eaten day) does not count it
 * @property {((item: object, n: number) => Promise<number>)|null} [pool] raises it by `n`
 *   through the store's own fields, the inverse of `spend`, and returns what is
 *   left; null or absent for a store that never consolidates
 * @property {((item: object) => {cite?: string}|null)|null} [unsized] answers for an item this store
 *   would count if it stated a size, with the page reference that size is printed on, and null for
 *   any other item; `fillOf` answers null for such an item, so this is how a list row says why
 */

/**
 * A source as held: `pool` and `unsized` are functions or null.
 * @typedef {Required<FillSource>} HeldSource
 */

/**
 * The registered sources, in the order they were registered.
 * @type {HeldSource[]}
 */
const sources = [];

/**
 * Register a store of partial stacks, or replace the one registered under the
 * same id. The first source to claim an item answers for it, so a store whose
 * claim another's could also meet registers after the narrower one.
 * @param {FillSource} source
 */
export function registerFillSource({ id, claims, read, spend, pool = null, unsized = null }) {
  if (typeof id !== "string" || !id || typeof claims !== "function" || typeof read !== "function" || typeof spend !== "function") {
    throw new TypeError("registerFillSource needs an id, claims, read and spend");
  }
  const entry = { id, claims, read, spend, pool: typeof pool === "function" ? pool : null, unsized: typeof unsized === "function" ? unsized : null };
  const at = sources.findIndex((s) => s.id === id);
  if (at !== -1) sources[at] = entry;
  else sources.push(entry);
}

/**
 * The first registered source that claims the item, or null.
 * @param {object} item
 * @returns {HeldSource | null}
 */
function sourceOf(item) {
  return sources.find((s) => s.claims(item)) ?? null;
}

/**
 * How full an item's stack is: the claiming source's reading, with `source`
 * naming that source. Null where no source claims the item or its reading is
 * null.
 * @param {object | null | undefined} item
 * @returns {(Fill & {source: string})|null}
 */
export function fillOf(item) {
  if (!item) return null;
  const source = sourceOf(item);
  if (!source) return null;
  const fill = source.read(item);
  return fill ? { ...fill, source: source.id } : null;
}

/**
 * Whether the current seat is the Judge's; false before the game loads.
 * @returns {boolean}
 */
function seatIsGM() {
  return Boolean(seatUser()?.isGM);
}

/**
 * The current user, null while the game is not loaded.
 * @returns {typeof game.user | null}
 */
function seatUser() {
  return typeof game === "undefined" ? null : game.user;
}

/**
 * Whether a fill is hidden from a seat: it is `blind` and the seat is not the
 * Judge's. A surface that draws or asks with such a fill draws and asks as if
 * no source counted the item.
 * @param {Fill|null} fill
 * @param {{isGM?: boolean}} [seat] the viewing seat, the current user's by default
 * @returns {boolean}
 */
export function blindTo(fill, { isGM = seatIsGM() } = {}) {
  return Boolean(fill?.blind) && !isGM;
}

/**
 * Whether a source would count the item if it stated a size, and the page
 * reference that size is printed on. Null for an item a source counts
 * (`fillOf` answers) and for one no source knows.
 * @param {object | null | undefined} item
 * @returns {{source: string, cite: string}|null}
 */
export function unsizedOf(item) {
  if (!item || sourceOf(item)) return null;
  for (const source of sources) {
    const unsized = source.unsized?.(item);
    if (unsized) return { source: source.id, cite: unsized.cite ?? "" };
  }
  return null;
}

/**
 * Does the item's source consolidate, answered without writing anything. False
 * where no source claims the item.
 * @param {object | null | undefined} item
 * @returns {boolean}
 */
export function canPool(item) {
  return Boolean(item && sourceOf(item)?.pool);
}

/**
 * Spend `n` from the item's stack through its source, `n` held to between none
 * and what is left. Nothing is written for a spend of none.
 * @param {object | null | undefined} item
 * @param {number} n
 * @param {{moved?: boolean}} [opts] `moved` where the amount goes to another row
 *   and is not used (consolidation), so a store that counts use does not
 * @returns {Promise<{spent: number, left: number}|null>} null where no source claims the item
 */
export async function spendFrom(item, n, { moved = false } = {}) {
  if (!item) return null;
  const source = sourceOf(item);
  if (!source) return null;
  const fill = source.read(item);
  if (!fill) return null;
  const spent = Math.min(Math.max(0, n || 0), fill.left);
  if (!(spent > 0)) return { spent: 0, left: fill.left };
  return { spent, left: await source.spend(item, spent, { moved }) };
}

/**
 * Raise the item's stack by `n` through its source, the inverse of `spendFrom`.
 * Nothing is written for a raise of none.
 * @param {object | null | undefined} item
 * @param {number} n
 * @returns {Promise<{pooled: number, left: number}|null>} null where no source
 *   claims the item or its source never consolidates (`canPool` asks first)
 */
export async function poolInto(item, n) {
  if (!item) return null;
  const source = sourceOf(item);
  if (!source?.pool) return null;
  const fill = source.read(item);
  if (!fill) return null;
  const pooled = Math.max(0, n || 0);
  if (!(pooled > 0)) return { pooled: 0, left: fill.left };
  return { pooled, left: await source.pool(item, pooled) };
}
