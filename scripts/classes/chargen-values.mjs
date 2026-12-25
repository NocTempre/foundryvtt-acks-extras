/**
 * The printed figures chargen runs on, read from the imported `chargen`
 * document: the attribute-generation rule and the starting-template die.
 *
 * Nothing here holds a figure. A world that has imported nothing, or a read
 * that is short of what a rule needs, answers null, and every caller treats null
 * as "no rule": core's own rolls stand, no floor is applied and no allowance is
 * counted. How a pool is spelt for Foundry is structure; which variants the
 * page offers, what each is called, how many dice, how many attributes and
 * which floor are the page's (RR ch. 1, Attributes; JJ ch. 16, Generating
 * Attributes; RR ch. 1, Starting templates).
 */
import { optTable, expectTables, inHand } from "../lib/tables.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";

/** The registered ruledata document these readers answer from. */
export const CHARGEN_DOC = "chargen";

/** Declare what is read, so import UX can name the gap. */
export function registerChargenExpectations() {
  expectTables(CHARGEN_DOC, ["standard", "variants", "scoreChanges", "templateDie", "startingAge"]);
}

/** The key of the printed method, always offered; it is this module's word for core's own rolls. */
export const STANDARD_KEY = "standard";

/** The key of the variant on row `n` of the imported `variants` table: an ordinal, never a printed name. */
export const variantKey = (n) => `variant${n}`;

/** The dice term a formula opens with ("5d6kh3" is "5d6"), or "" for none. */
export const poolOf = (formula) => /^\d+d\d+/.exec(String(formula ?? ""))?.[0] ?? "";

/** @type {(id: string) => Record<string, unknown>|null|undefined} */
const table = (id) => optTable(CHARGEN_DOC, id);
/** @type {(v: unknown) => string|null} */
const pool = (v) => (typeof v === "string" && /^\d+d\d+$/.test(v) ? v : null);
/** @type {(v: unknown) => number|null} */
const whole = (v) => (Number.isInteger(v) && Number(v) > 0 ? Number(v) : null);

/**
 * The one-pool options the imported `variants` table holds, in the page's
 * order: each a row `nameN` + `poolN` (the page's own name and the pool it
 * rolls for every attribute). A row missing either half is not offered.
 * @returns {{key: string, name: string, pool: string}[]}
 */
export function variantList() {
  const t = table("variants");
  if (!t) return [];
  return Object.keys(t)
    .map((k) => /^pool(\d+)$/.exec(k)?.[1])
    .filter(Boolean)
    .map(Number)
    .sort((a, b) => a - b)
    .flatMap((n) => {
      const name = typeof t[`name${n}`] === "string" ? t[`name${n}`].trim() : "";
      const p = pool(t[`pool${n}`]);
      return name && p ? [{ key: variantKey(n), name, pool: p }] : [];
    });
}

/**
 * The variants as the method choices list them, `{key, label}` each: the page's own name is the label. Reads the table, so it is for a caller with it in hand.
 * @returns {{key: string, label: string}[]}
 */
export const variantChoices = () => variantList().map((v) => ({ key: v.key, label: v.name }));

/**
 * The variants the table offers where it is in hand (`inHand`, which starts no load), else none. The Scores Generator and the settings window load the `chargen` set at their entry.
 * @returns {{key: string, label: string}[]}
 */
export function offeredVariants() {
  return inHand(CHARGEN_DOC, ["variants"]) ? variantChoices() : [];
}

/** The keys a campaign may choose: the printed method, then every offered variant. */
export const methodKeys = () => [STANDARD_KEY, ...offeredVariants().map((v) => v.key)];

/**
 * The rule the campaign rolls attributes under, or null where the world holds
 * none for `key`.
 *
 * `{only}` is one pool for every attribute. `{groups}` is the printed method's
 * allowance, in the page's order: each group a `pool`, the number of attributes
 * it claims (`count`, null on the last group, which is every attribute the
 * others leave) and the `floor` a short roll is raised to (null where the page
 * prints none). The allowance is null unless every group but the last has a
 * pool and a count, since a partial allowance would leave attributes with no
 * pool to roll.
 * @returns {{only: string}|{groups: {pool: string, count: number|null, floor: number|null}[]}|null}
 */
export function attributeRule(key) {
  if (key === STANDARD_KEY) {
    const t = table("standard");
    if (!t) return null;
    const first = { pool: pool(t.pool1), count: whole(t.count1), floor: whole(t.floor1) };
    // The second group's count is the position of its last attribute less those before it.
    const upTo = whole(t.lastSlot2);
    const second = { pool: pool(t.pool2), count: upTo && first.count ? whole(upTo - first.count) : null, floor: whole(t.floor2) };
    const rest = { pool: pool(t.pool3), count: null, floor: null };
    const groups = [first, second, rest];
    if (groups.some((g, i) => !g.pool || (i < 2 && !g.count))) return null;
    if (new Set(groups.map((g) => g.pool)).size !== groups.length) return null;
    return { groups };
  }
  const only = variantList().find((v) => v.key === key)?.pool;
  return only ? { only } : null;
}

/**
 * The attributes each group may claim, given how many attributes the page rolls:
 * the stated counts, and the rest of the attributes for the last group.
 * @returns {Map<string, number>} pool → attributes
 */
export function allowanceOf(rule, rows) {
  const out = new Map();
  let left = rows;
  for (const g of rule.groups) {
    const n = g.count ?? Math.max(0, left);
    out.set(g.pool, n);
    left -= n;
  }
  return out;
}

/**
 * What a player may do to rolled scores (JJ 387), null for each figure the world holds none of.
 * @returns {{pool: string|null, cap: number|null, give: number|null, gain: number|null, floor: number|null}}
 */
export function scoreFigures() {
  const t = table("scoreChanges") ?? {};
  return { pool: pool(t.bonusPool), cap: whole(t.cap), give: whole(t.give), gain: whole(t.gain), floor: whole(t.floor) };
}

/** The imported die a starting-template table is rolled with, or null where the world holds none. */
export function templateDie() {
  return pool(table("templateDie")?.die);
}

/**
 * The lowest and highest a die can total (`NdS` is N to N*S), or null for a
 * formula that is not a bare pool. Arithmetic on the term, not a printed range.
 * @returns {{min: number, max: number}|null}
 */
export function dieSpan(formula) {
  const m = /^(\d+)d(\d+)$/.exec(String(formula ?? ""));
  return m ? { min: Number(m[1]), max: Number(m[1]) * Number(m[2]) } : null;
}

/**
 * The bonus general picks an Intellect score earns (RR Ch. 2 sidebar): the
 * system's own Intellect modifier, never below zero, so the system and this
 * count cannot disagree.
 *
 * With an `actor` the figure is its prepared Intellect modifier; without one
 * (a score still being generated) it is the system's modifier for `intScore`,
 * `CONFIG.Actor.dataModels.character.getAttributeModifier`.
 *
 * @param {number} intScore the Intellect score
 * @param {{system?: {scores?: {int?: {mod?: unknown}}}} | null} [actor] a character whose own score the figure is for
 * @returns {number}
 */
export function intBonusPicks(intScore, actor = null) {
  const held = actor?.system?.scores?.int?.mod;
  if (typeof held === "number") return Math.max(0, held);
  const models = /** @type {Record<string, {getAttributeModifier?: (score: number) => number} | undefined> | undefined} */ (/** @type {unknown} */ (CONFIG.Actor.dataModels));
  return Math.max(0, models?.[ACTOR_TYPE.character]?.getAttributeModifier?.(intScore || 0) ?? 0);
}
