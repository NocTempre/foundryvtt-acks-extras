// @ts-check
/**
 * Leaving stated stretches out of a passage as it is read. A book written for one game and restated for another prints
 * the first game's figures inside its own story: the register row states where they stand (`assists.cuts`), the
 * description ships the positions, and the text that reaches the world is the page without them.
 */

/** @typedef {[number]|[number, number, number]} Cut a whole paragraph by its ordinal, or `[paragraph, from, to]` in it */
/** @typedef {{text?: string, empty?: boolean, [key: string]: unknown}} Para */

/**
 * What is wrong with a row's cuts against the paragraphs the page reads as, by position and never by a word.
 * @param {Cut[]} cuts
 * @param {Para[]} paras the paragraphs as printed
 * @returns {string[]}
 */
export function cutProblems(cuts, paras) {
  return cuts.flatMap((cut, i) => {
    const [at, from, to] = cut;
    const text = paras[at]?.text;
    if (!text) return [`cut ${i} names paragraph ${at}, which the page does not print`];
    if (from === undefined || to === undefined) return [];
    const [last, , end] = cuts[i - 1] ?? [];
    if (!(from >= 0 && from < to && to <= text.length)) return [`cut ${i} is no stretch of paragraph ${at}`];
    if (last === at && !(end !== undefined && end <= from)) return [`cut ${i} runs into the one before it`];
    // A stretch that opens or closes inside a word has drifted off what it was drawn round.
    const splits = [from, to].some((edge) => /[\p{L}\p{N}]{2}/u.test(text.slice(Math.max(0, edge - 1), edge + 1)) && edge > 0 && edge < text.length);
    return splits ? [`cut ${i} splits a word of paragraph ${at}`] : [];
  });
}

/**
 * The paragraphs without their cuts; one left with no text goes.
 * @param {Para[]} paras the paragraphs as printed
 * @param {Cut[]} [cuts] in printed order
 * @returns {Para[]}
 */
export function withoutCuts(paras, cuts) {
  if (!cuts?.length) return paras;
  return paras.flatMap((para, i) => {
    let text = para.text ?? "";
    for (const [, from = 0, to = text.length] of cuts.filter(([at]) => at === i).toReversed()) text = text.slice(0, from) + text.slice(to);
    text = text.trim();
    return text || para.empty ? [{ ...para, text }] : [];
  });
}
