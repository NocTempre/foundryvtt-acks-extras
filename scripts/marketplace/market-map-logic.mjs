// @ts-check
/**
 * Market maps: what a character knows of one market's demand, carried as an
 * item. Foundry-free.
 *
 * A map's entries are `{dm, falsified, source, time}` by merchandise key:
 * - `dm` is what the bearer believes, true or not;
 * - `falsified` marks a false reading (a false assessment): stored, shown to
 *   the Judge, never told apart for the player;
 * - `source` is `"assessment"` or `"judge"` (a reward the Judge sent).
 * `picks` are goods a partial (or false) assessment still lets the bearer
 * choose to learn; `picksFalse` whether those choices read false.
 */

/** A fresh map's data. */
export const emptyMap = (/** @type {any} */ marketUuid, /** @type {any} */ marketName) => ({ marketUuid, marketName, entries: {}, picks: 0, picksFalse: false, reports: [] });

/**
 * A false reading of a good: what some other good of the market stands at, so
 * it looks like any true one. One step off where every good stands alike.
 * @param {number} trueDm
 * @param {number[]} others  the demand of the market's goods
 * @param {(sides: number) => number} roller
 */
export function decoyDm(trueDm, others, roller = (s) => Math.ceil(Math.random() * s)) {
  const unlike = others.filter((dm) => dm !== trueDm);
  return unlike.length ? unlike[roller(unlike.length) - 1] : trueDm + (trueDm > 0 ? -1 : 1);
}

/**
 * A map after an assessment's report: the goods it learned (true), and the
 * goods it leaves to choose.
 * @param {any} map
 * A report already copied adds no picks again.
 * @param {{id: string, outcome: string, beliefs: {category: string, dm: number|null}[], picks: number, time: number}} report
 * @param {(category: string) => number} trueDmOf
 */
export function mapAfterReport(map, report, trueDmOf) {
  const entries = { ...map.entries };
  for (const b of report.beliefs ?? []) {
    if (b.dm == null || entries[b.category]?.time > report.time) continue;
    entries[b.category] = { dm: Number(b.dm), falsified: Number(b.dm) !== trueDmOf(b.category), source: "assessment", time: report.time };
  }
  const seen = map.reports ?? [];
  const fresh = !seen.includes(report.id);
  const picks = fresh ? Math.max(0, Number(report.picks) || 0) : 0;
  return {
    ...map,
    entries,
    picks: picks ? picks : map.picks,
    picksFalse: picks ? report.outcome === "false" : map.picksFalse,
    reports: fresh ? [...seen, report.id] : seen,
  };
}

/**
 * A map after its bearer chooses goods to learn: each a true reading, or a
 * decoy where the picks are a false assessment's. At most `map.picks` goods.
 */
export function mapAfterChoice(/** @type {any} */ map, /** @type {any} */ categories, /** @type {any} */ { trueDmOf, time, others = [], roller }) {
  const chosen = [...new Set(categories)].slice(0, Math.max(0, map.picks));
  const entries = { ...map.entries };
  for (const c of chosen) {
    const truth = trueDmOf(c);
    const dm = map.picksFalse ? decoyDm(truth, others, roller) : truth;
    entries[c] = { dm, falsified: dm !== truth, source: "assessment", time };
  }
  return { ...map, entries, picks: map.picks - chosen.length };
}

/** A map after several goods are made known at once, each a true reading. `readings` are `[key, dm]`. */
export const mapAfterReveal = (/** @type {any} */ map, /** @type {any} */ readings, /** @type {any} */ time, source = "judge") => ({
  ...map,
  entries: { ...map.entries, ...Object.fromEntries(readings.map((/** @type {any} */ [key, dm]) => [key, { dm: Number(dm), falsified: false, source, time }])) },
});

/** "+2", "0", "−1". */
export const dmText = (/** @type {any} */ dm) => (dm == null ? "" : dm > 0 ? `+${dm}` : dm < 0 ? `−${Math.abs(dm)}` : "0");
