/**
 * Walking the imported item-generation lists: one roll on a list, and, where a
 * band names another list, one roll on that, until a band names an item. Pure:
 * no Foundry, no registry; the tables and the roller are passed in, so Node
 * tests drive it with invented ones.
 *
 * A list is an array of bands `{min, max, ...fields}`, optionally with `sub`,
 * inner bands under an outer face (a tail of the die rolled again on a die of
 * its own). The die of a list, and of a tail, is read off its own bands
 * (`bandDie`): nothing here knows how many faces any list has. A list is a
 * HOP list when a band or an inner band carries a `hop` key of its own: the
 * importer writes `hop` (a list id, or null) on every band of a list whose
 * rows name other lists, and nowhere else. A band of a hop list without a
 * string hop ends the walk flagged `unresolved-hop` rather than read as an item.
 *
 * Nothing throws on content: a table that cannot be rolled ends the walk with an
 * `error` and the steps so far, and a chain that cannot be followed to its end
 * keeps the item it reached with a `flag`.
 *
 * The roller is `roll(expr) -> {total, sides}`, sync or async, `expr` a die
 * such as `1d20` and `sides` the faces actually thrown; a walk checks the die it
 * got is the die it asked for.
 */
import { bandDie, bracketRow } from "../lib/tables.mjs";
import { facesAny, facing } from "../lib/open-foe.mjs";

/** The most hops one walk follows; a chain longer than this ends flagged `too-deep`. */
export const MAX_HOPS = 8;

/**
 * Keys of a band that are not the item's fields (`ref` names the cookbook entry
 * the importer linked the row to, `arms` the grid or list that types an arm,
 * `holds` what a scroll or a map holds).
 */
const STRUCTURE = new Set(["min", "max", "sub", "hop", "ref", "arms", "holds"]);

/**
 * The bands of a list id `"<table>.<column>"` in a document's tables, or null
 * when the list is not there (or is not a list of bands).
 */
export function listAt(tables, id) {
  const [table, column, ...rest] = String(id ?? "").split(".");
  if (!table || !column || rest.length || !tables) return null;
  if (!Object.hasOwn(tables, table) || !Object.hasOwn(tables[table] ?? {}, column)) return null;
  const bands = tables[table][column];
  return Array.isArray(bands) && bands.length ? bands : null;
}

/** Whether bands run from 1 with no gap or overlap, every edge a whole number. */
function tilesFromOne(bands) {
  return (
    bands.length > 0
    && bands.every((b, i) => {
      if (!b || !Number.isInteger(b.min) || !Number.isInteger(b.max) || b.min > b.max) return false;
      return i === 0 ? b.min === 1 : b.min === bands[i - 1].max + 1;
    })
  );
}

/**
 * Roll the die one set of bands is read from and find the band it lands on.
 * Resolves `{band, die, total}` or `{error: code}`.
 */
async function rollBands(bands, roll) {
  if (!tilesFromOne(bands)) return { error: "bands-untiled" };
  const die = bandDie(bands);
  const top = bands.at(-1).max;
  let rolled;
  try {
    rolled = await roll(die);
  } catch {
    return { error: "roll-failed" };
  }
  if (!rolled || typeof rolled !== "object") return { error: "roll-failed" };
  if (rolled.sides !== top) return { error: "die-mismatch" };
  const total = rolled.total;
  if (!Number.isInteger(total) || total < 1 || total > top) return { error: "roll-out-of-range" };
  return { band: bracketRow(bands, total), die, total };
}

/** A band's item fields: every key but the structure. */
function fieldsOf(band) {
  return Object.fromEntries(Object.entries(band ?? {}).filter(([k]) => !STRUCTURE.has(k)));
}

/** The item's name: its `item` field, else the first text field. */
export function textOf(fields) {
  return fields.item ?? Object.values(fields).find((v) => typeof v === "string") ?? null;
}

/** Whether a list's bands name other lists: any band, or inner band, holds a `hop` key. */
function hopsList(bands) {
  return bands.some((b) => Object.hasOwn(b, "hop") || (b.sub ?? []).some((s) => Object.hasOwn(s, "hop")));
}

/** @typedef {{kind: "scroll" | "map", name: string, count?: string, levels?: number, ritual?: number | null, types?: string[], times?: number}} Holds what a scroll or a map row holds */

/**
 * @typedef {{list: string, text: string, fields: Record<string, unknown>, flag: string | null, hop?: string, uuid: string | null, ref?: string | null, arms?: object,
 *   holds?: Holds, foe?: {name: string, kind: string}}} ChainItem
 */

/**
 * Roll a start list and follow its hops to an item.
 *
 * @param {object} args
 * @param {object} args.tables the document's tables (`{classic: {potions: [bands]}}`)
 * @param {string} args.from the start list id, `"<table>.<column>"`
 * @param {function} args.roll `roll(expr) -> {total, sides}`, sync or async
 * @param {number} [args.maxHops] hops followed before `too-deep`
 * @returns {Promise<{steps: object[], item: ChainItem | null, error: {code: string, list?: string} | null}>}
 *   Each step is `{list, die, total, band: {min, max}, inner?: {die, total,
 *   band}, fields}`; `item` is `{list, text, fields, flag, hop?, uuid}` with
 *   `flag` null or one of `unresolved-hop`, `missing-list`, `cycle`, `too-deep`;
 *   `error` is `{code, list}` with `code` one of `not-imported`, `bands-untiled`,
 *   `roll-failed`, `die-mismatch`, `roll-out-of-range`, and `steps` holds what
 *   was rolled before it. `ref` is the deepest band's `ref` (the id of the
 *   cookbook entry the importer linked the row to, else null); `uuid` is null
 *   here and is filled by the caller from `ref`. `arms` is the deepest band's
 *   `arms` link (`{grid}`, `{kind}` or `{name}`) where it has one, and the key
 *   is absent otherwise; `holds`, what a scroll or a map holds, likewise.
 */
export async function walkChain({ tables, from, roll, maxHops = MAX_HOPS }) {
  const steps = [];
  const seen = new Set();
  let list = from;
  let hops = 0;
  for (;;) {
    const bands = listAt(tables, list);
    if (!bands) return { steps, item: null, error: { code: "not-imported", list } };
    seen.add(list);

    const outer = await rollBands(bands, roll);
    if (outer.error) return { steps, item: null, error: { code: outer.error, list } };
    const step = { list, die: outer.die, total: outer.total, band: { min: outer.band.min, max: outer.band.max } };
    let deepest = outer.band;
    if (Array.isArray(outer.band.sub)) {
      const inner = await rollBands(outer.band.sub, roll);
      if (inner.error) return { steps, item: null, error: { code: inner.error, list } };
      step.inner = { die: inner.die, total: inner.total, band: { min: inner.band.min, max: inner.band.max } };
      deepest = inner.band;
    }
    step.fields = fieldsOf(deepest);
    steps.push(step);

    const item = { list, text: textOf(step.fields), fields: step.fields, flag: null, ref: typeof deepest.ref === "string" ? deepest.ref : null, uuid: null };
    if (deepest.arms && typeof deepest.arms === "object") item.arms = deepest.arms;
    if (deepest.holds && typeof deepest.holds === "object") item.holds = deepest.holds;
    if (!hopsList(bands)) return { steps, item, error: null };

    const target = deepest.hop;
    if (typeof target !== "string" || !target) return { steps, item: { ...item, flag: "unresolved-hop" }, error: null };
    if (seen.has(target)) return { steps, item: { ...item, flag: "cycle", hop: target }, error: null };
    if (hops >= maxHops) return { steps, item: { ...item, flag: "too-deep", hop: target }, error: null };
    if (!listAt(tables, target)) return { steps, item: { ...item, flag: "missing-list", hop: target }, error: null };
    hops++;
    list = target;
  }
}

/**
 * The type of arm a roll on an arms link names, one column of the setting grid
 * rolled on: the grid the link names, or, for a `{kind}` link, the grid the
 * kind list's roll lands on. Null when the link names none to roll (a `{name}`
 * link, an absent link), when no setting is given, or when a list is not
 * imported or cannot be rolled (nothing here throws on content). Nothing is
 * rolled without a setting.
 *
 * @param {object} args
 * @param {object} args.tables the document's tables
 * @param {object|undefined} args.arms the walked item's `arms`
 * @param {string} args.setting the setting column's key in the grids (`s1` and on)
 * @param {function} args.roll `roll(expr) -> {total, sides}`, sync or async
 * @returns {Promise<string|null>} the type as the grid prints it
 */
export async function armsTypeOf({ tables, arms, setting, roll }) {
  if (!arms || typeof setting !== "string" || !setting) return null;
  let grid = typeof arms.grid === "string" ? arms.grid : null;
  if (!grid && typeof arms.kind === "string") {
    const kind = await walkChain({ tables, from: arms.kind, roll });
    const landed = kind.error || kind.item?.flag ? null : kind.item?.arms?.grid;
    grid = typeof landed === "string" ? landed : null;
  }
  if (!grid) return null;
  const typed = await walkChain({ tables, from: `${grid}.${setting}`, roll });
  const type = typed.error || typed.item?.flag ? null : typed.item?.fields["type"];
  return typeof type === "string" && type ? type : null;
}

/** The list of the kinds of creature an arm's second bonus can count against. */
const CREATURES = "creatureType.bands";

/** A result of that list that means two more throws. */
const TWICE = /^roll\s+twice$/iu;

/** The most throws for one arm. */
const MAX_THROWS = 8;

/**
 * `walkChain`, and where the arm it reaches leaves open the kind of creature its
 * bonus counts against, that kind rolled on the imported list: the item names it
 * (`foe`) and its throws follow the walk's own. A result that means two more
 * throws gives two kinds; a list that is not imported leaves the walk as it was.
 *
 * @param {Parameters<typeof walkChain>[0]} args
 * @returns {ReturnType<typeof walkChain>}
 */
export async function walkFaced({ tables, from, roll }) {
  const walked = await walkChain({ tables, from, roll });
  const { item } = walked;
  if (!item?.arms || typeof item.text !== "string" || !facesAny(item.text)) return walked;
  /** @type {object[]} */
  const steps = [];
  /** @type {Set<string>} */
  const kinds = new Set();
  for (let owed = 1; owed > 0 && steps.length < MAX_THROWS;) {
    const thrown = await walkChain({ tables, from: CREATURES, roll });
    const kind = thrown.error ? "" : (thrown.item?.text ?? "").trim();
    if (!kind) return walked;
    steps.push(...thrown.steps);
    if (TWICE.test(kind)) owed += 1;
    else {
      kinds.add(kind);
      owed -= 1;
    }
  }
  if (kinds.size === 0) return walked;
  const name = [...kinds].join(" / ");
  return { ...walked, steps: [...walked.steps, ...steps], item: { ...item, text: facing(item.text, name), foe: { name, kind: "" } } };
}
