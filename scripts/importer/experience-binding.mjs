/**
 * Experience assembly: the raw RR ch. 1 Key Attribute read, the RR ch. 6
 * worth of a defeated monster, the reserve, funeral and bank percentages, what 0th level takes to leave (RR
 * ch. 6, JJ ch. 9) and the implicit general slots (RR ch. 3) → the
 * engine-shaped `experience` ruledata tables acks-extras declares.
 *
 * The band edges and percentages are read from the reader's own book. Which
 * attribute governs a class with two lives in `classes/xp-bonus.mjs`; how the
 * reserve, a funeral and a will use their percentages lives in
 * `classes/legacy-logic.mjs`. No value ships.
 */

import { HOURS_PER_DAY } from "../lib/time-unit.mjs";

/** The engine doc both halves agree on (acks-extras `expectTables`). */
export const EXPERIENCE_DOC_ID = "experience";

/**
 * The engine tables this binding assembles, each with the raw table it is read
 * from: the producer list `tools/validate-producers.mjs` checks readers
 * against, and the map `assembledDoc` cites the assembled tables by.
 */
export const PRODUCES = Object.freeze({
  [EXPERIENCE_DOC_ID]: {
    keyAttributeXp: "keyAttributeRaw",
    monsterXp: "monsterXpRaw",
    monsterXpBeyond: "monsterXpProse",
    treasureXp: "treasureXpProse",
    reserveRate: "reserveProse",
    reserveWait: "reserveWaitProse",
    funeralRate: "funeralProse",
    bankFee: "bankProse",
    zeroLevelXp: ["zeroLevelProse", "zeroLevelAdvance"],
    implicitSlots: "implicitSlotsProse",
    campaignThreshold: "campaignThresholdRaw",
    campaignXp: ["constructionXpProse", "hijinkXpProse", "ventureXpProse", "researchXpProse"],
  },
});

/** A signed percentage cell (`+n%`, `-n%`, `0`) → its number; null when the cell holds no figure. */
export function parseAdjustment(text) {
  const m = /([+\-–−]?)\s*(\d+(?:\.\d+)?)/.exec(String(text ?? ""));
  if (!m) return null;
  const n = Number(m[2]);
  return m[1] && m[1] !== "+" ? -n : n;
}

/**
 * The worth of a defeated monster by its Hit Dice. An unread row stays marked:
 * a reader must not take the row beside it for it. Pure.
 * @param {{monsterXpRaw?: Record<string, {__missing?: boolean, base?: number, perAbility?: number} | null>, monsterXpProse?: {beyond?: number}}} raw
 * @returns {{monsterXp?: Record<string, {base: number, perAbility: number} | {__missing: true}>, monsterXpBeyond?: number}}
 */
function assembleMonsterXp({ monsterXpRaw = {}, monsterXpProse }) {
  const read = Object.entries(monsterXpRaw).map(([key, row]) => {
    const { base, perAbility } = row ?? {};
    return /** @type {const} */ ([key, typeof base === "number" && typeof perAbility === "number" ? { base, perAbility } : { __missing: true }]);
  });
  const beyond = monsterXpProse?.beyond;
  return {
    ...(read.some(([, row]) => "base" in row) ? { monsterXp: Object.fromEntries(read) } : {}),
    ...(typeof beyond === "number" ? { monsterXpBeyond: beyond } : {}),
  };
}

/**
 * What recovered treasure earns, kept without the least worth where only the rate was read. Pure.
 * @param {{treasureXpProse?: {rate?: number, leastSpPerStone?: number}}} raw
 * @returns {{treasureXp?: {rate: number, leastSpPerStone?: number}}}
 */
function assembleTreasureXp({ treasureXpProse: { rate, leastSpPerStone } = {} }) {
  if (typeof rate !== "number") return {};
  return { treasureXp: { rate, ...(typeof leastSpPerStone === "number" ? { leastSpPerStone } : {}) } };
}

/**
 * The reserve's wait in hours; nothing where the page's span was not read. Pure.
 * @param {{reserveWaitProse?: {unit?: string}}} raw
 * @returns {{reserveWait?: number}}
 */
const assembleWait = ({ reserveWaitProse }) => (reserveWaitProse?.unit === "day" ? { reserveWait: HOURS_PER_DAY } : {});

/**
 * What a month of campaign income must pass, by class level, and the figures it is taught at. A breakthrough
 * is kept as its multiple of the research cost. An unread row stays marked. Pure.
 * @param {{campaignThresholdRaw?: Record<string, {gp?: number} | null>, constructionXpProse?: Record<string, number>, hijinkXpProse?: Record<string, number>, ventureXpProse?: Record<string, number>, researchXpProse?: Record<string, number>}} raw
 * @returns {{campaignThreshold?: Record<string, {gp: number} | {__missing: true}>, campaignXp?: Record<string, number>}}
 */
function assembleCampaign({ campaignThresholdRaw = {}, constructionXpProse = {}, hijinkXpProse = {}, ventureXpProse = {}, researchXpProse = {} }) {
  const rows = Object.entries(campaignThresholdRaw).map(([key, row]) => /** @type {const} */ ([key, typeof row?.gp === "number" ? { gp: row.gp } : { __missing: true }]));
  const { assistant, minorPart, minorWhole, furthest } = researchXpProse;
  const figures = {
    gpPerXp: constructionXpProse["gpPerXp"],
    henchmanGpPerXp: constructionXpProse["henchmanGpPerXp"],
    hijinkPercent: hijinkXpProse["percent"],
    ownersPercent: ventureXpProse["owners"],
    operatorsPercent: ventureXpProse["operators"],
    assistantPercent: assistant,
    minorTimes: minorPart && minorWhole ? minorPart / minorWhole : undefined,
    furthestTimes: furthest,
  };
  const read = Object.entries(figures).flatMap(([key, value]) => (typeof value === "number" && value > 0 ? [/** @type {const} */ ([key, value])] : []));
  return {
    ...(rows.some(([, row]) => "gp" in row) ? { campaignThreshold: Object.fromEntries(rows) } : {}),
    ...(read.length > 0 ? { campaignXp: Object.fromEntries(read) } : {}),
  };
}

/**
 * The engine tables from the raw ones: `keyAttributeXp` as `[{min, max,
 * bonus}]`; `monsterXp` as `{hd3: {base, perAbility}}`, `monsterXpBeyond` the
 * figure each Hit Die past its last row adds; `treasureXp` as `{rate, leastSpPerStone?}`; `reserveRate`, `funeralRate`, `bankFee` as percentages; `reserveWait` in hours;
 * `campaignThreshold` as `{level3: {gp}}` and `campaignXp` as the month's figures; `zeroLevelXp` as `{assumed?, base?, perProficiency?}`; `implicitSlots` as a
 * count. A row or figure the extractor could not read is left out. Pure.
 */
export function assembleExperienceTables(raw = {}) {
  const rows = Object.values(raw.keyAttributeRaw ?? {})
    .filter((r) => r && !r.__missing && Number.isFinite(r.min))
    .map((r) => ({ min: r.min, max: Number.isFinite(r.max) ? r.max : null, bonus: parseAdjustment(r.adjustment) }))
    .filter((r) => r.bonus != null)
    .sort((a, b) => a.min - b.min);
  const out = rows.length ? { keyAttributeXp: rows } : {};
  Object.assign(out, assembleMonsterXp(raw), assembleTreasureXp(raw), assembleWait(raw), assembleCampaign(raw));
  // Each percentage stands alone: an unparsed page costs only its own table.
  const pct = (v) => (Number.isFinite(v) && v >= 0 && v <= 100 ? v : null);
  const reserve = pct(raw.reserveProse?.rate);
  if (reserve != null) out.reserveRate = reserve;
  const funeral = pct(raw.funeralProse?.rate);
  if (funeral != null) out.funeralRate = funeral;
  const fee = pct(raw.bankProse?.fee);
  if (fee != null) out.bankFee = fee;
  // The Judges Journal's figures where read; otherwise the Rulebook's flat
  // figure stands in for the count. The formula is kept only whole.
  const count = (v) => (Number.isFinite(v) && v >= 0 ? v : null);
  const advance = raw.zeroLevelAdvance ?? {};
  const assumed = count(advance.assumed) ?? count(raw.zeroLevelProse?.xp);
  const base = count(advance.base);
  const perProficiency = count(advance.perProficiency);
  const formula = base != null && perProficiency != null ? { base, perProficiency } : {};
  if (assumed != null || formula.base != null) out.zeroLevelXp = { ...(assumed != null ? { assumed } : {}), ...formula };
  const slots = count(raw.implicitSlotsProse?.slots);
  if (slots != null) out.implicitSlots = slots;
  return out;
}
