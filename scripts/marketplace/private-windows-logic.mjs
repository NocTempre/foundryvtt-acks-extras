// @ts-check
/** What a character's market maps say, for the windows that show it. Foundry-free. */

/**
 * The markets a character knows anything of: each map that holds a reading,
 * by market name.
 * @param {{marketUuid: string, marketName: string, entries: Record<string, {dm: number, time: number}>}[]} maps
 * @param {(uuid: string) => string|undefined} nameOf  the market's name now
 */
export function knownMarkets(maps, nameOf = () => undefined) {
  return maps
    .map((map) => {
      const beliefs = Object.entries(map.entries ?? {}).filter(([, e]) => e?.dm != null).map(([category, e]) => ({ category, dm: Number(e.dm), time: Number(e.time) || 0 }));
      return { marketUuid: map.marketUuid, marketName: nameOf(map.marketUuid) ?? map.marketName, beliefs, latest: Math.max(0, ...beliefs.map((b) => b.time)) };
    })
    .filter((map) => map.beliefs.length)
    .sort((a, b) => a.marketName.localeCompare(b.marketName));
}

/**
 * A trade route's goods as its trader knows them. `own`, the demand before any
 * route moved it, is on the trader's reports alone, so it shows only where one
 * of theirs agrees with the map's reading.
 * @param {object} o
 * @param {{key: string, label: string}[]} o.goods  what the trader may trade
 * @param {{category: string, dm: number}[]} o.subject  their readings of the market shown
 * @param {{category: string, dm: number}[]} o.mate  and of the market it trades with
 * @param {{time: number, beliefs: {category: string, dm: number|null, own: number|null}[]}[]} o.reports  their own reports on the market shown
 * @param {(key: string) => string} o.sharesOf  the good whose demand a good follows
 */
export function routeKnowledge({ goods, subject, mate, reports = [], sharesOf = (key) => key }) {
  const byGood = (/** @type {any} */ rows) => new Map(rows.map((/** @type {any} */ b) => [b.category, b]));
  const [here, there] = [byGood(subject), byGood(mate)];
  const newest = [...reports].sort((a, b) => b.time - a.time).flatMap((r) => r.beliefs);
  const rows = goods.map(({ key, label }) => {
    const read = (/** @type {any} */ held) => held.get(key) ?? held.get(sharesOf(key)) ?? null;
    const [mine, theirs] = [read(here), read(there)];
    const own = mine ? (newest.find((b) => b.category === mine.category && b.own != null && b.dm === mine.dm)?.own ?? null) : null;
    return { key, label, mate: theirs?.dm ?? null, own, shift: own === null ? null : mine.dm - own, now: mine?.dm ?? null };
  });
  const known = rows.filter((r) => r.now !== null || r.mate !== null).sort((a, b) => a.label.localeCompare(b.label));
  return { rows: known, unknown: rows.length - known.length };
}
