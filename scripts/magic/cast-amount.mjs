// @ts-check
/**
 * An amount a hand changed: the figure the cast window adds to what a cast rolls,
 * and the one typed over a damage or healing row on its card. The typed amount is
 * final: no save or defense is taken from it again, and the card keeps the figure
 * it stands in place of (`set.from`).
 */
import { HP_MODE } from "../lib/hp-logic.mjs";
import { signed } from "../lib/frame-model.mjs";
import { askBoard, changeLines } from "../lib/throw-dialog.mjs";
import { escape as esc } from "../lib/util.mjs";

/** The card press that types an amount over. */
export const AMOUNT_ACTION = "magicCastAmount";

/** The most a typed amount may be. */
const MOST_AMOUNT = 999;

/** @typedef {(key: string, data?: Record<string, unknown>) => string} Loc */

/** @typedef {{from: number | null}} Typed */

/** @typedef {{state?: string, applied?: number, rolled?: number, before?: number | null | undefined, after?: number | null | undefined, instances?: Array<{state: string}>, recordIds?: string[], set?: Typed, nonlethal?: {before: number, after: number}, temporary?: import("../lib/hp.mjs").TemporaryChange, [key: string]: unknown}} CardEntry */

/** @typedef {{type?: string, blank?: boolean, total?: number | null, formula?: string, detail?: string, by?: number, set?: Typed}} CardRow A card's rolled row: `by` is what the window added, `set` what was typed over. */

/** @typedef {{spellName?: string, targets?: Record<string, {name?: string}>, rows?: Record<string, CardRow>, entries?: Record<string, CardEntry>}} AmountCard */

/** @typedef {{key: string, hp?: {value?: number}}} HpTarget */

/** The states a typed amount may stand over: every one whose dice are rolled and whose target the spell reaches. */
const SET_STATES = Object.freeze(["pending", "applied", "undone", "judge", "refused"]);

/**
 * A typed amount: a whole number from zero to the most, else null.
 * @param {unknown} value
 * @returns {number | null}
 */
function amountSaid(value) {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= MOST_AMOUNT ? n : null;
}

/**
 * Whether a row deals or heals an amount.
 * @param {{type?: string} | null | undefined} row
 * @returns {boolean}
 */
const dealsAmount = (row) => row?.type === "damage" || row?.type === "heal";

/**
 * Why a typed amount is refused, null where it may be applied.
 * @param {{set?: unknown}} request
 * @param {{type?: string}} row
 * @param {CardEntry | undefined} entry
 * @returns {"badAmount" | "applied" | null}
 */
export function setRefusal({ set }, row, entry) {
  if (!dealsAmount(row) || amountSaid(set) === null) return "badAmount";
  return SET_STATES.includes(entry?.state ?? "pending") ? null : "applied";
}

/**
 * What a request types over an entry: the amount, and whether an earlier apply
 * was answered already, so what a first apply does beside the hit points is not
 * done twice. Null for a request that types none.
 * @param {{set?: unknown}} request
 * @param {{type?: string} | undefined} row
 * @param {CardEntry | undefined} entry
 * @returns {{amount: number, again: boolean} | null}
 */
export function setClaim(request, row, entry) {
  const amount = row && setRefusal(request, row, entry) === null ? amountSaid(request.set) : null;
  return amount === null ? null : { amount, again: (entry?.state ?? "pending") !== "pending" };
}

/**
 * The figure a hand gave a card's row, which stands in place of the dice's own bounds; null for a row as it was rolled.
 * @param {AmountCard | undefined} card
 * @param {string} rowKey
 * @returns {number | null}
 */
export function handTotal(card, rowKey) {
  const row = card?.rows?.[rowKey];
  return row?.by || row?.set ? amountSaid(row.total) : null;
}

/**
 * Whether a request's rolled figure may stand: the figure a hand gave its row, else one within the dice's bounds.
 * @param {{rolled?: unknown}} request
 * @param {number | null} hand  `handTotal`
 * @param {() => {min: number, max: number} | null} boundsOf
 * @returns {boolean}
 */
export function withinReach({ rolled }, hand, boundsOf) {
  if (hand !== null) return amountSaid(rolled) === hand;
  const bounds = boundsOf();
  const figure = Number(rolled);
  return bounds !== null && Number.isFinite(figure) && figure >= bounds.min && figure <= bounds.max;
}

/**
 * A rolled amount with the window's figure joined to it, never under zero.
 * @template {{total: number | null}} Rolled
 * @param {Rolled} rolled
 * @param {number} by
 * @returns {Rolled & {by?: number}}
 */
export function withAdded(rolled, by) {
  return rolled.total === null || by === 0 ? rolled : { ...rolled, total: Math.max(0, rolled.total + by), by };
}

/**
 * The entry a typed amount leaves, before its hit points are written.
 * @param {CardEntry} existing
 * @param {{amount: number, rolled: number | null | undefined, by: string | null}} typed
 * @returns {CardEntry}
 */
export function typedEntry(existing, { amount, rolled, by }) {
  const { instances, recordIds, defense: _defense, why: _why, nonlethal: _nonlethal, temporary: _temporary, ...kept } = existing;
  return {
    ...kept,
    by,
    state: "applied",
    applied: amount,
    steps: [],
    set: { from: existing.set ? existing.set.from : (existing.applied ?? existing.rolled ?? rolled ?? null) },
    ...(instances ? { instances: instances.map((i) => (i.state === "pending" ? { ...i, state: "applied" } : i)) } : {}),
    ...(recordIds ? { recordIds: existing.state === "applied" ? recordIds : [] } : {}),
  };
}

/**
 * What a write changed of the nonlethal damage and the temporary hit points a target carries, for an entry to keep and an Undo to hand back.
 * @param {{nonlethal?: CardEntry["nonlethal"] | undefined, temporary?: CardEntry["temporary"] | undefined}} result
 * @returns {Pick<CardEntry, "nonlethal" | "temporary">}
 */
export const carriedChange = ({ nonlethal, temporary }) => ({ ...(nonlethal ? { nonlethal } : {}), ...(temporary ? { temporary } : {}) });

/**
 * What an applied entry's target carried before it, as `adjustHp` takes it back.
 * @param {CardEntry} entry
 * @returns {{held?: number, shares?: import("../lib/temporary-hp.mjs").TemporaryRow[]}}
 */
const carriedBack = ({ state, nonlethal, temporary }) => (state === "applied" ? { ...(nonlethal ? { held: nonlethal.before } : {}), ...(temporary ? { shares: temporary.rows } : {}) } : {});

/**
 * The hit points an applied entry took off its target, under zero for a healing.
 * @param {CardEntry} entry
 * @returns {number}
 */
const takenBy = ({ state, before, after }) => (state === "applied" ? (before ?? 0) - (after ?? 0) : 0);

/**
 * An amount typed over one entry: the hit points stand as if it had been applied
 * in place of the figure before it, so what that one changed is taken back first.
 * @param {{row: {type?: string}, set: number, existing: CardEntry, rolled: number | null | undefined, target: HpTarget | null, by: string | null, adjustHp: (entries: object[], opts: object) => Promise<Array<{ok: boolean, before?: number, after?: number, nonlethal?: CardEntry["nonlethal"], temporary?: CardEntry["temporary"], why?: string}>>}} ctx
 * @returns {Promise<CardEntry>}
 */
export async function applySet({ row, set, existing, rolled, target, by, adjustHp }) {
  const entry = typedEntry(existing, { amount: set, rolled, by });
  let now = target?.hp?.value ?? null;
  if (!target || now === null) return { ...entry, before: null, after: null, targetUuid: target?.key ?? null };
  const moved = takenBy(existing);
  if (moved !== 0 || carriedBack(existing).shares) {
    const [back] = await adjustHp([{ target, amount: now + moved, multiplier: 1, ...carriedBack(existing) }], { mode: HP_MODE.set });
    if (!back?.ok) return existing;
    now = back.after ?? now + moved;
  }
  if (set === 0) return { ...entry, before: now, after: now, targetUuid: target.key };
  const [result] = await adjustHp([{ target, amount: set, multiplier: 1 }], row.type === "heal" ? { mode: HP_MODE.heal, nonlethal: true } : { mode: HP_MODE.damage });
  if (!result?.ok) return { ...entry, state: "refused", applied: 0, before: now, after: now, why: result?.why ?? "failed" };
  return { ...entry, before: result.before, after: result.after, ...carriedChange(result), targetUuid: target.key };
}

/**
 * The press that types an amount over, where the seat may: on an entry whose dice
 * are rolled, and on a rolled row that has no target.
 * @param {{row: CardRow, state: string | undefined, data: Record<string, string>, may: boolean}} at
 * @param {Loc} loc
 * @returns {Array<import("../lib/roll-card.mjs").RollCardAction>}
 */
export function amountActions({ row, state, data, may }, loc) {
  if (!may || !dealsAmount(row) || !SET_STATES.includes(state ?? "")) return [];
  return [{ action: AMOUNT_ACTION, label: loc("button.amount"), icon: "fa-solid fa-pen", data, tooltip: loc("tip.amountPress") }];
}

/**
 * The line of a figure typed over: what it was and what it is.
 * @param {{set?: Typed, applied?: number, total?: number | null} | null | undefined} held  an entry, or a card's row
 * @param {Loc} loc
 * @returns {string}
 */
export const typedLine = (held, loc) => (held?.set ? changeLines({ kept: [], hand: [loc("changed.typed", { from: held.set.from ?? "—", to: held.applied ?? held.total })] }).join("") : "");

/**
 * The chips under a rolled row: its dice with what they came to, and a figure a hand gave it.
 * @param {CardRow} row
 * @param {Loc} loc
 * @returns {Array<{label: string}>}
 */
export function rollChips(row, loc) {
  if (typeof row.total !== "number" || !row.formula) return [];
  const chips = [{ label: loc("chip.rolled", { formula: row.formula, detail: row.detail === "" || row.detail === undefined ? (row.set?.from ?? row.total) - (row.by ?? 0) : row.detail }) }];
  if (row.by) chips.push({ label: loc("changed.amount", { value: signed(row.by) }) });
  if (row.set) chips.push({ label: typedLine(row, loc) });
  return chips;
}

/**
 * A card's row with its rolled figure typed over.
 * @param {CardRow} row
 * @param {number} total
 * @returns {CardRow}
 */
export const typedRow = (row, total) => ({ ...row, total, set: { from: row.set ? row.set.from : (row.total ?? null) } });

/**
 * Ask the amount of one entry, or of a row with no target; null where the seat closes the window or leaves the figure as it is.
 * @param {AmountCard} card
 * @param {{target?: string, row: string, entry: string | null}} press  `entry` is the entry's id, null for a row alone
 * @param {Loc} loc
 * @returns {Promise<number | null>}
 */
export async function askAmount(card, { target, row, entry }, loc) {
  const stored = entry ? card.entries?.[entry] : null;
  const opened = stored?.applied ?? stored?.rolled ?? card.rows?.[row]?.total ?? null;
  const name = (target ? card.targets?.[target]?.name : card.spellName) ?? "";
  const said = /** @type {number | null} */ (await askBoard({
    title: loc("amount.title", { name }),
    content: `<div class="form-group"><label>${esc(loc(target ? "amount.applied" : "amount.rolled"))}</label><div class="form-fields"><input type="number" name="amount" min="0" max="${MOST_AMOUNT}" step="1" value="${opened ?? ""}" autofocus /></div></div>`,
    read: (valueOf) => amountSaid(valueOf("amount")),
    once: { icon: "fa-solid fa-check", label: loc("amount.use") },
  }));
  return said === opened ? null : said;
}
