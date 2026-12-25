// @ts-check
/**
 * What `test-extraction-content.mjs` asks of the class builder's part tables,
 * each through the reader the builder uses: a figure is a whole number above
 * zero, a word one the page sets as a word, a trade opens nothing before what
 * it gives up, and every stronghold asks for a category value. Shape only; no
 * figure is named.
 */
import * as parts from "../../scripts/importer/importing/builder-parts.mjs";

/** @typedef {Record<string, unknown>} Read what a table read */
/** @typedef {(why: string) => void} Fail */

const WORD = /^[A-Z][A-Za-z ]*$/u;
const POWER_NAME = /^[A-Z][A-Za-z' -]*$/u;

/**
 * A list of run-in names, each read whole.
 * @param {Read} out
 * @param {Fail} fail
 */
function powerNames(out, fail) {
  const listed = /** @type {{label: string}[] | undefined} */ (out["powers"]) ?? [];
  if (!listed.length || listed.some((power) => !POWER_NAME.test(power.label))) fail("powers: a name is absent or runs on");
}

/**
 * Prose keys: the ones named are words, the rest whole numbers above zero.
 * @param {string[]} worded
 * @returns {(out: Read, fail: Fail) => void}
 */
const proseOf = (...worded) => (out, fail) => {
  for (const [key, value] of Object.entries(out)) {
    const right = worded.includes(key) ? typeof value === "string" && WORD.test(value) : Number.isInteger(value) && Number(value) > 0;
    if (!right) fail(`${key}: not what the page sets there`);
  }
};

/** @type {Record<string, (out: Read, fail: Fail) => void>} */
const CHECKS = {
  halflingPowers: powerNames,
  halflingPowersMore: powerNames,
  halflingLimits: proseOf("noPoints"),
  people1Limits: proseOf("standsFor"),
  categoryAccess: proseOf(),
  strongholdPower: proseOf("stronghold"),
  arcaneBoost: (out, fail) => {
    const shares = parts.arcanePastWhole({ arcaneBoost: out }).map((row) => row.fraction);
    if (shares.some((share, i) => share <= (shares[i - 1] ?? 1))) fail("the shares of the grid do not climb");
  },
  powerTradesRaw: (out, fail) => {
    const rows = parts.powerTrades({ powerTradesRaw: /** @type {Record<string, Read>} */ (out) });
    if (rows.length !== Object.keys(out).length) fail("the reader keeps fewer trades than the table read");
    for (const { key, spend, gain } of rows) if (gain.some((g) => g.atLevel <= spend.atLevel || g.count < 1)) fail(`${key}: opens a pick no later than the one it gives up`);
  },
  strongholdsRaw: (out, fail) => {
    for (const row of parts.strongholds({ strongholdsRaw: /** @type {Record<string, Read>} */ (out) })) {
      if (!row.needs.length || !row.minimum || !row.followers || !WORD.test(row.label.replaceAll(/[()]/gu, ""))) fail(`${row.key}: a cell is absent`);
    }
  },
};

/** The check of each part table, by its id: every declared key read, then its own. */
export const BUILDER_PART_CHECKS = Object.fromEntries(
  Object.entries(CHECKS).map(([id, check]) => [
    id,
    (/** @type {Read | null | undefined} */ out, /** @type {{values?: {key: string}[]}} */ extraction, /** @type {Fail} */ fail) => {
      if (!out || !Object.keys(out).length) {
        fail("nothing read");
        return;
      }
      for (const { key } of extraction.values ?? []) if (out[key] === undefined) fail(`${key}: absent`);
      check(out, fail);
    },
  ]),
);
