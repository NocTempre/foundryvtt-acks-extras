// @ts-check
/**
 * The favors and duties between a lord and a vassal (RR 345-347): which entry a
 * roll gives, what a bond costs in a month, and how many duties a vassal bears
 * before loyalty is tested. Pure module: every printed figure is read from the
 * `favorsDuties` table handed in.
 */
import { isCharter } from "./charter-logic.mjs";

/** @typedef {{name: string, min: number, max: number, side: "duty" | "favor" | "revoke", pays: string, gpPerFamily: number | null, capPerHexGp: number | null, garrison: boolean, arrives?: string, lasts: boolean, single: boolean, charter?: boolean, favorUpTo: number | null, sides: number | null}} FavorEntry  One row of the table. */
/** @typedef {{id: string, label: string, note: string, gp: number | null, pays: string, garrison: boolean, arrives: string, lasts: boolean, capGp: number | null, paidGp: number, at: number | null, charter?: import("./charter-logic.mjs").Charter}} Bond  A favor held or a duty owed. */
/** @typedef {{id: string, label: string, gp: number}} Due  What one duty costs this month. */

/**
 * The entries of the table, none where it is not imported.
 * @param {unknown} table
 * @returns {FavorEntry[]}
 */
export function entriesOf(table) {
  const rows = /** @type {{rows?: unknown} | null | undefined} */ (table)?.rows;
  return Array.isArray(rows) ? /** @type {FavorEntry[]} */ (rows) : [];
}

/**
 * The entry a roll gives.
 * @param {FavorEntry[]} entries
 * @param {number} natural
 * @returns {FavorEntry | null}
 */
export const entryAt = (entries, natural) => entries.find(({ min, max }) => natural >= min && natural <= max) ?? null;

/**
 * An entry as the bond it lays on a realm: its gold is by the family, its limit by the hex.
 * @param {FavorEntry} entry
 * @param {{families: number, hexes: number}} realm
 * @returns {Pick<Bond, "label" | "gp" | "pays" | "garrison" | "arrives" | "lasts" | "capGp">}
 */
export function bondFrom({ name, pays, gpPerFamily, capPerHexGp, garrison, arrives = "", lasts }, { families, hexes }) {
  return { label: name, pays, garrison, arrives, lasts, gp: gpPerFamily === null ? null : gpPerFamily * families, capGp: capPerHexGp === null ? null : capPerHexGp * hexes };
}

/**
 * What a lord called for as it comes to it (RR 346): a part after each of the first two periods, the first
 * rounded up and the second down but never to nothing, and the rest after the third. Whole at once with no table.
 * @param {number} gp
 * @param {unknown} shares
 * @returns {number[]}
 */
export function partsOf(gp, shares) {
  const { first, second } = /** @type {{first?: number, second?: number}} */ (shares ?? {});
  if (typeof first !== "number" || typeof second !== "number") return [gp];
  const one = Math.min(gp, Math.ceil(gp * first));
  const two = Math.min(gp - one, Math.max(1, Math.floor(gp * second)));
  return [one, two, gp - one - two];
}

/**
 * How long each part takes, by the title a realm of this many families gives its ruler; "" with no table.
 * @param {number} families
 * @param {Record<string, unknown> | null | undefined} titles the imported rows, highest first, by `rank`
 * @param {Record<string, unknown> | null | undefined} periods the imported periods under the same keys
 * @returns {string}
 */
export function periodFor(families, titles, periods) {
  const ranks = /** @type {[string, {realmFamilies?: {min?: number | null}}][]} */ (Object.entries(titles ?? {}));
  const lows = ranks.flatMap(([key, { realmFamilies }]) => (key.startsWith("rank") ? [{ key, least: realmFamilies?.min ?? 0 }] : []));
  const rank = lows.toSorted((a, b) => b.least - a.least).find(({ least }) => families >= least)?.key ?? "";
  const { period = "" } = /** @type {{period?: string}} */ (periods?.[rank] ?? {});
  return period.toLowerCase();
}

/**
 * What the duties cost this month: a monthly one its gold, one paid as the tribute is up to what is left of its limit.
 * @param {Bond[]} duties
 * @param {number | null} tribute
 * @returns {Due[]}
 */
export function duesOf(duties, tribute) {
  return duties.flatMap(({ id, label, gp, pays, capGp, paidGp }) => {
    if (pays !== "month" && pays !== "tribute") return [];
    const due = pays === "month" ? gp ?? 0 : gp ?? tribute ?? 0;
    return [{ id, label, gp: Math.max(0, capGp === null ? due : Math.min(due, capGp - paidGp)) }];
  });
}

/**
 * The gold the bonds add to the garrison: the duties that count as one, and the troops a lord lends.
 * @param {Bond[]} bonds
 * @returns {number}
 */
export const garrisonOf = (bonds) => bonds.reduce((n, bond) => n + (bond.garrison ? bond.gp ?? 0 : 0), 0);

/**
 * The loyalty rolls the duties call for, by the modifier of each: the first duty
 * past what may be asked is rolled at nothing, and each after it at `each` worse.
 * @param {{favors: Bond[], duties: Bond[], entries: FavorEntry[], henchman: boolean, granted: boolean, each: number}} vassal `granted` is a senate's consent, which lets one more go untested
 * @returns {{allowed: number, rolls: number[]}}
 */
export function loyaltyRolls({ favors, duties, entries, henchman, granted, each }) {
  const single = new Set(entries.filter((entry) => entry.single).map((entry) => entry.name));
  // Every charter of monopoly is one favor together, whatever a Judge calls each.
  const kinds = favors.map((favor) => (isCharter(favor, entries) ? null : favor.label));
  const counted = kinds.filter((kind, i) => !(kind === null || single.has(kind)) || kinds.indexOf(kind) === i);
  const allowed = counted.length + (henchman ? 1 : 0) + (granted ? 1 : 0);
  return { allowed, rolls: Array.from({ length: Math.max(0, duties.length - allowed) }, (_, i) => 0 - i * each) };
}

/**
 * The bond given last, by its time and then by its place in the list.
 * @param {Bond[]} bonds
 * @returns {Bond | null}
 */
export const latest = (bonds) => bonds.reduce((/** @type {Bond | null} */ last, bond) => (last === null || (bond.at ?? 0) >= (last.at ?? 0) ? bond : last), null);

/**
 * The bonds as a month leaves them: what was paid is counted, and a duty that
 * reached its limit, a loan repaid and a favor given once are gone.
 * @param {{favors: Bond[], duties: Bond[]}} bonds
 * @param {{dues: Due[], paid: number, repaid: Set<string>}} month `paid` is the whole of the duties' cost, as a hand may have changed it
 * @returns {{favors: Bond[], duties: Bond[], ended: string[]}}
 */
export function settled({ favors, duties }, { dues, paid, repaid }) {
  const owed = dues.reduce((n, due) => n + due.gp, 0);
  const share = owed > 0 ? paid / owed : 0;
  const counted = duties.map((duty) => ({ ...duty, paidGp: duty.paidGp + Math.round((dues.find((due) => due.id === duty.id)?.gp ?? 0) * share) }));
  const over = (/** @type {Bond} */ duty) => repaid.has(duty.id) || !duty.lasts || (duty.capGp !== null && duty.paidGp >= duty.capGp);
  return { favors: favors.filter((favor) => favor.lasts), duties: counted.filter((duty) => !over(duty)), ended: counted.filter((duty) => over(duty)).map((duty) => duty.label) };
}
