/**
 * An offer made to some of a bulk market row — the mercenaries and specialists
 * a market counts by the score, kept as one row with a quantity — answered by
 * each head offered for itself (RR 162: the reaction is each potential
 * hireling's). Foundry-free: the dice are rolled by the caller and passed in.
 * A Hire as Group press is the same offer over several rows and an officer
 * (`pressHeads`, `pressOffsets`, `answersByLine`).
 *
 * The row splits by the answers. The heads not offered stay on the row under
 * its own id; every group that answered alike becomes a row of its own, a copy
 * of the original (segment, arrival time, wage, earlier refusals) with its own
 * quantity.
 */

/** Outcome effects in table order, worst first; the split writes them in this order. */
export const HIRING_OUTCOMES = ["refuseSlander", "refuse", "tryAgain", "accept", "acceptElan"];

/** The answers that refuse and are recorded on the row as a refusal. */
const REFUSALS = new Set(["refuseSlander", "refuse", "tryAgain"]);

const edge = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

/**
 * The outcome table (`outcomeFromTable`'s shape) an imported result column
 * makes: band i, worst first, gives `effects[i]`. Null unless the column holds
 * one band per effect and every band has an edge.
 * @param {Array<{min?: number|null, max?: number|null}>} bands
 * @param {string[]} effects the result effects, worst first
 * @returns {{outcomes: {min?: number, max?: number, effect: string}[]}|null}
 */
export function outcomeTableFromBands(bands, effects) {
  if (!Array.isArray(bands) || !Array.isArray(effects) || bands.length !== effects.length) return null;
  const outcomes = bands.map((band, i) => {
    const min = edge(band?.min);
    const max = edge(band?.max);
    return { ...(min === null ? {} : { min }), ...(max === null ? {} : { max }), effect: effects[i] };
  });
  return outcomes.every((o) => o.min !== undefined || o.max !== undefined) ? { outcomes } : null;
}

/**
 * The outcome effect an outcome table gives a roll. Rows run worst → best and
 * bracket the ADJUSTED total; a total past either end takes that end's row.
 * `naturalClamps.natural2.noBetterThan` / `natural12.noWorseThan` cap a
 * natural 2 or 12 at a named effect.
 * @param {{outcomes: {min?: number, max?: number, effect: string}[], naturalClamps?: object}} table
 * @param {number} natural - the dice alone
 * @param {number} adjusted - the dice with every modifier
 * @returns {string|null}
 */
export function outcomeFromTable(table, natural, adjusted) {
  const rows = table?.outcomes ?? [];
  if (!rows.length) return null;
  const rowIndex = (lookup) => rows.findIndex((o) => (o.min === undefined || lookup >= o.min) && (o.max === undefined || lookup <= o.max));
  let idx = rowIndex(adjusted);
  if (idx < 0) idx = adjusted < (rows[0].min ?? -Infinity) ? 0 : rows.length - 1;
  const clamps = table.naturalClamps;
  if (clamps) {
    if (natural === 2 && clamps.natural2?.noBetterThan) {
      const cap = rows.findIndex((o) => o.effect === clamps.natural2.noBetterThan);
      if (cap !== -1 && idx > cap) idx = cap;
    }
    if (natural === 12 && clamps.natural12?.noWorseThan) {
      const floor = rows.findIndex((o) => o.effect === clamps.natural12.noWorseThan);
      if (floor !== -1 && idx < floor) idx = floor;
    }
  }
  return rows[idx]?.effect ?? null;
}

/** How many heads an offer reaches: a whole number from 1 to the row's quantity; anything unreadable is the whole row. */
export function headsOffered(requested, quantity) {
  const max = Math.max(1, Math.floor(Number(quantity) || 1));
  const n = Math.floor(Number(requested));
  if (!Number.isFinite(n)) return max;
  return Math.min(max, Math.max(1, n));
}

/**
 * The answers of every head offered. The first head's roll is the one already
 * made on the hiring page; each further head throws the same dice with the same
 * modifiers, so only its natural differs, and a head of another market row
 * differs by what that row's own earlier refusals add (`offsets`).
 * @param {{natural: number, total: number, outcome: string}} first
 * @param {number[]} moreNaturals - one natural per further head
 * @param {object} table - the hiring outcome table (`outcomeFromTable`)
 * @param {number[]} [offsets] - what each further head's modifier differs from the first head's by, in head order
 * @returns {{natural: number, total: number, outcome: string}[]}
 */
export function headAnswers(first, moreNaturals, table, offsets = []) {
  const modifier = (Number(first.total) || 0) - (Number(first.natural) || 0);
  const answers = [{ natural: first.natural, total: first.total, outcome: first.outcome }];
  moreNaturals.forEach((natural, i) => {
    const total = natural + modifier + (Number(offsets[i]) || 0);
    answers.push({ natural, total, outcome: outcomeFromTable(table, natural, total) });
  });
  return answers;
}

/** Whether an answer hires the head: accepted, with or without élan. */
export const isHired = (outcome) => outcome === "accept" || outcome === "acceptElan";

/**
 * The heads a press offers to, in the order they answer: each troop line's
 * heads in line order, then the officer's head. A head names its market row and
 * its line (`-1` for the officer).
 * @param {{row: string, count: number}[]} lines
 * @param {string|null} [officerRow]
 * @returns {{row: string, line: number}[]}
 */
export function pressHeads(lines, officerRow = null) {
  const heads = [];
  lines.forEach((line, i) => {
    for (let n = 0; n < line.count; n++) heads.push({ row: line.row, line: i });
  });
  if (officerRow) heads.push({ row: officerRow, line: -1 });
  return heads;
}

/**
 * What each head's modifier differs from the first head's by: the figure each
 * earlier refusal adds, owed once for every refusal its own row holds beyond
 * the first head's row. A bulk offer's heads share one row and so one modifier;
 * a press reaches several rows, each with its own count. An unread figure
 * shifts nothing.
 * @param {{row: string}[]} heads
 * @param {Record<string, number>} earlier - each market row's earlier refusals
 * @param {number|null} penalty - the figure one earlier refusal adds
 * @returns {number[]} one per head, the first 0
 */
export function pressOffsets(heads, earlier, penalty) {
  const per = Number(penalty);
  if (penalty === null || penalty === undefined || !Number.isFinite(per) || !heads.length) return heads.map(() => 0);
  const base = Number(earlier?.[heads[0].row]) || 0;
  return heads.map((head) => per * ((Number(earlier?.[head.row]) || 0) - base) || 0);
}

/**
 * A press's answers split back onto its lines: each line's outcomes in head
 * order, and the officer's. An answer with no outcome is null.
 * @param {{row: string, line: number}[]} heads
 * @param {{outcome: string|null}[]} answers - one per head
 * @param {number} lineCount
 * @returns {{lines: (string|null)[][], officer: string|null}}
 */
export function answersByLine(heads, answers, lineCount) {
  const lines = Array.from({ length: lineCount }, () => []);
  let officer = null;
  heads.forEach((head, i) => {
    const outcome = answers[i]?.outcome ?? null;
    if (head.line < 0) officer = outcome;
    else lines[head.line].push(outcome);
  });
  return { lines, officer };
}

/** Count each outcome among the answers. Unknown outcomes are dropped. */
export function tallyOutcomes(answers) {
  const tally = {};
  for (const a of answers ?? []) {
    const outcome = typeof a === "string" ? a : a?.outcome;
    if (!HIRING_OUTCOMES.includes(outcome)) continue;
    tally[outcome] = (tally[outcome] ?? 0) + 1;
  }
  return tally;
}

/**
 * Split a bulk row by a tally of answers.
 * @param {object} row - the plain candidate record
 * @param {Record<string, number>} tally - outcome → heads that gave it
 * @param {{employerUuid: string, time: number, newId: () => string}} who
 * @returns {{rows: object[], hires: {id: string, elan: boolean, quantity: number}[], slandered: number, offered: number}}
 *   `rows` replaces the original in the candidate list (the remainder first,
 *   under the original id, when any head was not offered); `hires` names the
 *   rows to hire, accepted before élan; `slandered` counts the heads that
 *   refused and slandered.
 */
export function splitBulkRow(row, tally, { employerUuid, time, newId }) {
  const quantity = Math.max(1, Math.floor(Number(row.quantity) || 1));
  const counts = HIRING_OUTCOMES.map((outcome) => [outcome, Math.max(0, Math.floor(Number(tally?.[outcome]) || 0))]);
  const offered = counts.reduce((sum, [, n]) => sum + n, 0);
  if (offered > quantity) throw new RangeError(`an offer to ${offered} heads exceeds a row of ${quantity}`);
  const refusals = (row.refusals ?? []).map((r) => ({ ...r }));
  const rows = [];
  const hires = [];
  if (quantity - offered > 0) rows.push({ ...row, refusals, quantity: quantity - offered });
  let slandered = 0;
  for (const [outcome, n] of counts) {
    if (!n) continue;
    const part = { ...row, id: newId(), quantity: n, refusals: refusals.map((r) => ({ ...r })) };
    if (REFUSALS.has(outcome)) part.refusals.push({ employerUuid, time, result: outcome });
    if (outcome === "refuseSlander") {
      part.status = "slandered";
      slandered += n;
    }
    rows.push(part);
    if (outcome === "accept" || outcome === "acceptElan") hires.push({ id: part.id, elan: outcome === "acceptElan", quantity: n });
  }
  return { rows, hires, slandered, offered };
}

/**
 * Take part of a bulk row without an answer to record — a unit assembled from
 * the market. The taken heads become a row of their own, marked `status`
 * (hired, or reserved for a hire queued until a GM connects); the rest stay
 * available under the original id. Taking every head marks the row itself.
 * @returns {{rows: object[], takenId: string|null}}
 */
export function takeFromRow(row, count, newId, status = "hired") {
  const quantity = Math.max(1, Math.floor(Number(row.quantity) || 1));
  const n = Math.min(quantity, Math.max(0, Math.floor(Number(count) || 0)));
  if (!n) return { rows: [row], takenId: null };
  if (n === quantity) return { rows: [{ ...row, status }], takenId: row.id };
  const taken = { ...row, id: newId(), quantity: n, status };
  return { rows: [{ ...row, quantity: quantity - n }, taken], takenId: taken.id };
}
