// @ts-check
/**
 * The parts of an invocation throw (BTA pp. 120-122): those past pace, Wisdom
 * and the typed one, each part's tooltip, and the list the dialog's band
 * shows. FOUNDRY-FREE and wordless: a tip is a lang fragment
 * (`cast-gnosis-words.mjs` words it).
 */

/** The lang root of everything the gnosis procedure words. */
export const PREFIX = "ACKS-MAGIC.gnosis";

/**
 * @typedef {{key: string, data: Record<string, unknown>}} Fragment
 * @typedef {{key: string, value: number | null, cite?: string | null, byHand?: boolean, label?: string}} ThrowPart  `label` names the ability or talisman a part comes from
 * @typedef {{key: string, label: string, value: number | null, cite: string, applies: boolean, gear?: boolean}} AbilityPart  one of `matchAbilities`' `ceremony` parts
 * @typedef {{extemporaneous?: unknown}} Answer
 * @typedef {{extemporaneous: number | null, cites: Record<string, string | null>, byHand: Record<string, boolean>}} Prose
 * @typedef {{cite?: string | null, byHand?: boolean, modifier?: number | null}} Source
 * @typedef {Source & {paces?: Record<string, Source | null>}} PaceTable
 * @typedef {{key: string, nameKey: string, value: number | null, tips: Fragment[], label?: string}} BandPart
 */

/** @type {(key: string, data?: Record<string, unknown>) => Fragment} A key under the procedure's root and the data it formats. */
export const frag = (key, data = {}) => ({ key: `${PREFIX}.${key}`, data });

/** @type {(cite: unknown, figure: string, byHand?: unknown) => Fragment} The page of a figure: "set by hand" where a Judge overrode its table, else the table's own page (null: the shipped reference). */
export const citeFrag = (cite, figure, byHand) => (byHand ? frag("tip.byHand") : frag("tip.cite", { cite: cite ?? null, figure }));

/** @type {(answer: Answer | null | undefined) => boolean} Whether the seat marked the invocation extemporaneous (BTA p. 122). */
const isExtemporaneous = (answer) => answer?.extemporaneous === true;

/** @type {(answer: Answer | null | undefined, may: boolean) => {checked: boolean} | null} The band's extemporaneous tick, for a caster who may and wherever it is already on. */
export const extemporaneousTick = (answer, may) => (may || isExtemporaneous(answer) ? { checked: isExtemporaneous(answer) } : null);

/**
 * The parts past pace, Wisdom and the typed one: the extemporaneous figure and
 * each ability that applies. A figure the world did not import keeps its part,
 * with a null value.
 *
 * @param {Answer | null | undefined} answer
 * @param {Prose | null} prose
 * @param {AbilityPart[]} abilities
 * @returns {ThrowPart[]}
 */
export function extraPartsOf(answer, prose, abilities) {
  const named = abilities.filter((p) => p.applies).map((p) => ({ key: `ability:${p.key}`, label: p.label, value: p.value, cite: p.cite || null }));
  if (!isExtemporaneous(answer)) return named;
  return [{ key: "extemporaneous", value: prose?.extemporaneous ?? null, cite: prose?.cites["extemporaneous"] ?? null, byHand: prose?.byHand["extemporaneous"] === true }, ...named];
}

/** The parts whose figure the rules state in a sentence, each with a shipped page of its own. */
const FIGURES = new Set(["extemporaneous", "storing", "substitute"]);

/** @type {(part: ThrowPart, score: number | null) => Fragment} Where one part came from; `score` is the caster's Wisdom. */
function partTip({ key, value, cite = null, byHand = false, label }, score) {
  if (label) return frag("tip.part.ability", { label, value, cite });
  return frag(`tip.part.${key}`, { value, cite, byHand, score: key === "wisdom" ? score : null, ...(FIGURES.has(key) ? { figure: key } : {}) });
}

/** @type {(result: {parts: ThrowPart[]}, input: {wisdomScore?: number | null}) => Fragment[]} The tips of a throw's total. */
export const partTips = (result, input) => result.parts.map((p) => partTip(p, input.wisdomScore ?? null));

/** @type {(result: {parts: ThrowPart[]}) => {key: string, value: number | null, label?: string}[]} A throw's parts as its card row lists them. */
export const listedParts = (result) => result.parts.map(({ key, value, label }) => ({ key, value, ...(label ? { label } : {}) }));

/**
 * The band's list: the target, every part, and what the die must reach.
 *
 * @param {{target: number | null, targetSource: Source, parts: ThrowPart[]}} result  a dry resolve
 * @param {{wisdomMod: number, wisdomScore?: number | null, situational: number | null, extraParts: ThrowPart[]}} input
 * @param {Source | null | undefined} pace  the picked pace's row
 * @param {Source | null | undefined} paceTable  the table it is read from
 * @returns {BandPart[]}
 */
export function bandParts({ target, targetSource, parts }, input, pace, paceTable) {
  /** @type {(key: string, value: number | null, tip: Fragment, label?: string) => BandPart} */
  const part = (key, value, tip, label) => ({ key, nameKey: `${PREFIX}.part.${key}`, value, tips: [tip], ...(label ? { label } : {}) });
  const grid = citeFrag(targetSource.cite, "grid", targetSource.byHand);
  const score = input.wisdomScore ?? null;
  return [
    part("target", target, grid),
    part("wisdom", input.wisdomMod, partTip({ key: "wisdom", value: input.wisdomMod }, score)),
    part("pace", pace?.modifier ?? null, citeFrag(pace?.cite ?? paceTable?.cite, "pace", pace?.byHand)),
    part("situational", input.situational, frag("tip.byHand")),
    ...input.extraParts.map((p) => part(p.key, p.value, partTip(p, score), p.label)),
    part("needs", target === null ? null : target - parts.reduce((sum, p) => sum + (p.value ?? 0), 0), grid),
  ];
}
