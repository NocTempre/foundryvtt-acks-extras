// @ts-check
/** The hiring feature's door to the market's one writer (`lib/market-acts.mjs`): its acts are asked for here, and answered in hiring's own words. */
import { perform } from "../../lib/market-acts.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { TABLES_UNLOADED } from "../rules.mjs";

const LANG_PREFIX = "ACKS-MARKETS.trade.error";
const writerSays = makeLoc(LANG_PREFIX);

/** @typedef {{error?: string, [detail: string]: unknown}} HiringAnswer */

/** @type {Readonly<Record<string, string>>} hiring's own code for a refusal of the writer's */
const CODES = Object.freeze({ notYours: "not-yours", noMarket: "no-market", tablesUnloaded: TABLES_UNLOADED });

/** What the market's writer answers for a press that was lost, repeated or stopped part-way. */
const WRITERS = new Set(["answerLost", "wentThrough", "duplicate", "halfDone", "cutShort", "receiptFailed", "writeFailed"]);

/** @type {(error: string) => string | null} the writer's own words for one of its answers, null for a refusal of hiring's */
export const writerWords = (error) => (WRITERS.has(error) ? writerSays(error) : null);

/**
 * The writer's answer in hiring's codes; none is `no-writer`, which the seat has been told.
 * @param {import("../../lib/market-acts.mjs").Answer | undefined} answer
 * @returns {HiringAnswer}
 */
export function inHiringWords(answer) {
  if (!answer) return { error: "no-writer" };
  return "error" in answer ? { ...answer, error: CODES[String(answer.error)] ?? String(answer.error) } : answer;
}

/**
 * Ask for one of the hiring acts, from any seat.
 * @param {string} act its name after `hiring.`
 * @param {unknown} place
 * @param {object} [request]
 * @returns {Promise<HiringAnswer>}
 */
export const pressHiring = async (act, place, request) => inHiringWords(await perform(`hiring.${act}`, place, request));
