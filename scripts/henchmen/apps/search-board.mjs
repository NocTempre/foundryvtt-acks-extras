// @ts-check
/* global game */
/**
 * One search's own terms, on a board opened by a right click or the pen: what
 * it costs, what it is thrown on and how the hirer presents themself. "Pay and
 * search" makes it on these terms for a week, or for as long as it stands;
 * "Save changes" keeps the terms for the board's next searches. A search that
 * stands already is changed in place.
 */
import { notifyGuidance } from "../../lib/notify.mjs";
import { fieldHtml } from "../../lib/roll-dialog.mjs";
import { askBoard } from "../../lib/throw-dialog.mjs";
import { escape as esc, makeLoc, numOrNull } from "../../lib/util.mjs";
import { RARITY_TIERS } from "../config.mjs";
import { onBoard, reachOf } from "../engine/boards.mjs";
import { PRIVATE_KINDS } from "../engine/recruitment.mjs";
import { rarityExpr, searchFeeFormula } from "../rules/availability.mjs";
import { numberHere, rarityOf } from "../rules/board-reach.mjs";
import { awaitsThrow, countHere, searchKey } from "../rules/searches.mjs";
import { specLabel } from "../spec-label.mjs";
import { paidGp } from "./board-view.mjs";

/** @typedef {import("./board-view.mjs").BoardView} BoardView */
/** @typedef {import("../rules/searches.mjs").Spec & {rarityOverride?: string}} Spec */
/** @typedef {import("../engine/boards.mjs").Values} Values */
/** @typedef {import("../engine/boards.mjs").Answer} Answer */

const LANG_PREFIX = "ACKS-HENCHMEN.board";
const SEARCH_PREFIX = `${LANG_PREFIX}.search`;
const loc = makeLoc(SEARCH_PREFIX);
const say = makeLoc(LANG_PREFIX);
const line = (/** @type {string} */ text) => `<p class="hint">${esc(text)}</p>`;

/** The refusals that only name a missing import: the page's own line says it. */
const SILENT = new Set(["arrivals-missing", "tables-missing", "no-market-class"]);

/**
 * Say why a press did nothing.
 * @param {Answer} answer
 * @returns {boolean} whether it was refused
 */
export function refused({ error, why }) {
  if (!error) return false;
  if (why) notifyGuidance("warn", say(`why.${why.why}`, { cap: String(why.cap ?? "") }));
  else if (!SILENT.has(error)) notifyGuidance("warn", say(`error.${error}`));
  return true;
}

const rarityName = (/** @type {string | null} */ tier) => (tier ? game.i18n.localize(`ACKS-HENCHMEN.rarity.${tier}`) : "–");
/** The first of two texts that says something. */
const either = (/** @type {string | undefined} */ own, /** @type {string} */ worked) => [own, worked].find(Boolean) ?? "";

/**
 * The figures of a search the Judge alone sets: the fee, the rarity and the number.
 * @param {{spec: Spec, held: import("../engine/boards.mjs").Posting | undefined, directed: boolean, tier: string | null, fee: string, number: string}} search
 */
const judged = ({ spec, held, directed, tier, fee, number }) => [
  fieldHtml({ name: "fee", kind: "text", label: loc("fee"), value: either(held?.fee, fee), hint: loc("feeHint") }),
  ...(directed ? [fieldHtml({ name: "rarityOverride", kind: "select", label: loc("rarity"), value: /** @type {Spec | undefined} */ (held?.spec)?.rarityOverride ?? "", hint: loc("rarityHint"), options: [{ value: "", label: loc("asWorked", { rarity: rarityName(tier) }) }, ...RARITY_TIERS.map((id) => ({ value: id, label: rarityName(id) }))] })] : []),
  ...(spec.general ? [] : [fieldHtml({ name: "number", kind: "text", label: loc("number"), value: either(held?.number, number), hint: loc("numberHint") })]),
];

/**
 * Open one search's terms.
 * @param {BoardView} view
 * @param {Spec} spec
 */
export async function askSearch(view, spec) {
  const { place, board, judge, may } = view;
  if (!may) return;
  const held = view.mine.get(searchKey(spec));
  const terms = held ?? board;
  const waits = held ? Boolean(held.commissioned) : board.waits;
  const reach = reachOf(place, board, { network: terms.network, commissioned: waits });
  const directed = PRIVATE_KINDS.includes(spec.kind);
  const tier = directed ? rarityOf(spec, { ...reach, judge }) : null;
  const fee = searchFeeFormula(reach.marketClass) ?? "";
  const number = (directed ? rarityExpr(tier, reach.marketClass) : numberHere(spec, place.system.market, reach.marketClass, judge)) ?? "";
  const check = (/** @type {string} */ name, /** @type {boolean | undefined} */ value) => fieldHtml({ name, kind: "checkbox", label: loc(name), value: Boolean(value), hint: loc(`${name}Hint`) });
  const content = [
    ...(judge ? judged({ spec, held, directed, tier, fee, number }) : [line(loc("figures", { fee, number: number === "" ? "–" : number, rarity: rarityName(tier) }))]),
    fieldHtml({ name: "presentedLevel", label: loc("presentedLevel"), value: terms.presentedLevel ?? "", hint: loc("presentedLevelHint") }),
    check("domainRuler", terms.domainRuler), check("network", terms.network), check("playersSeeDetails", terms.playersSeeDetails),
    ...(held ? [line(standing(view, spec, held))] : [...(directed ? [check("commissioned", waits)] : []), check("stands", false)]),
  ].join("");
  /**
   * @param {(name: string) => string | null} valueOf
   * @returns {Values & {stands: boolean}}
   */
  const read = (valueOf) => ({
    presentedLevel: numOrNull(valueOf("presentedLevel")), domainRuler: Boolean(valueOf("domainRuler")), network: Boolean(valueOf("network")), playersSeeDetails: Boolean(valueOf("playersSeeDetails")),
    ...(held ? {} : { commissioned: directed && Boolean(valueOf("commissioned")) }),
    // A figure left as it was worked out is not kept, so it goes on following the tables.
    ...(judge ? { fee: changed(valueOf("fee"), fee), ...(directed ? { rarityOverride: valueOf("rarityOverride") ?? "" } : {}), ...(spec.general ? {} : { number: changed(valueOf("number"), number) }) } : {}),
    stands: Boolean(valueOf("stands")),
  });
  const title = specLabel(spec, place.system.market);
  if (held) {
    const said = await askBoard({ title, content, read, once: { icon: "fa-solid fa-floppy-disk", label: loc("save") }, cancel: true });
    if (said) refused(await onBoard(place, "keep", board.id, { postingId: held.id, values: said }));
    return;
  }
  const said = await askBoard({
    title, content, read, once: { icon: "fa-solid fa-dice", label: loc("once"), class: "acks-btn--roll" },
    save: async ({ presentedLevel, domainRuler, network, playersSeeDetails, commissioned }) => {
      refused(await onBoard(place, "set", board.id, { patch: { presentedLevel, domainRuler, network, playersSeeDetails, ...(directed ? { waits: commissioned } : {}) } }));
    },
  });
  if (!said) return;
  const { stands, ...values } = said;
  refused(await onBoard(place, "press", board.id, { spec, values: { ...values, once: !stands } }));
}

/** What a hand typed, "" where it is the worked-out figure. */
const changed = (/** @type {string | null} */ typed, /** @type {string} */ worked) => ((typed ?? "").trim() === worked ? "" : (typed ?? "").trim());

/**
 * What a standing search has done so far; what it was thrown on is the Judge's to read.
 * @param {BoardView} view
 * @param {Spec} spec
 * @param {import("../engine/boards.mjs").Posting} held
 */
function standing({ place, board, judge }, spec, held) {
  const { town, party } = countHere(place.system.candidates, searchKey(spec), (uuid) => uuid === board.hirerUuid, !awaitsThrow(held));
  const said = loc("standing", { gp: String(paidGp(held)), party: String(party), town: String(town) });
  return judge && held.rollDetail ? `${said} ${loc("thrown", { detail: held.rollDetail })}` : said;
}
