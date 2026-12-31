// @ts-check
/* global game */
/**
 * One search's own terms, on a board opened by a right click or the pen: what
 * it costs, what it is thrown on and how the hirer presents themself. "Pay and
 * search" makes it on these terms for a week, or for as long as it stands;
 * "Save changes" keeps the terms for the board's next searches. A search that
 * stands already is changed in place.
 */
import { fieldHtml } from "../../lib/roll-dialog.mjs";
import { askBoard } from "../../lib/throw-dialog.mjs";
import { escape as esc, makeLoc, numOrNull } from "../../lib/util.mjs";
import { RARITY_TIERS } from "../config.mjs";
import { onBoard, reachOf } from "../engine/boards.mjs";
import { PRIVATE_KINDS } from "../engine/recruitment.mjs";
import { rarityExpr, shownSearchFee } from "../rules/availability.mjs";
import { parseAvailability } from "../rules/dice.mjs";
import { numberHere, rarityOf } from "../rules/board-reach.mjs";
import { awaitsThrow, countHere, searchKey } from "../rules/searches.mjs";
import { specLabel } from "../spec-label.mjs";
import { paidGp } from "./board-view.mjs";
import { refused } from "./refused.mjs";

/** @typedef {import("./board-view.mjs").BoardView} BoardView */
/** @typedef {import("../rules/searches.mjs").Spec & {rarityOverride?: string}} Spec */
/** @typedef {import("../engine/boards.mjs").Values} Values */

const LANG_PREFIX = "ACKS-HENCHMEN.board";
const SEARCH_PREFIX = `${LANG_PREFIX}.search`;
const loc = makeLoc(SEARCH_PREFIX);
const say = makeLoc(LANG_PREFIX);
const line = (/** @type {string} */ text) => `<p class="hint">${esc(text)}</p>`;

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
  ...(spec.general ? [] : [fieldHtml({ name: "number", kind: "text", label: loc("number"), value: either(held?.number, number), hint: loc(number === "" ? "numberNone" : "numberHint") })]),
];

/** @type {(printed: string | null, past: boolean) => string} The number a search starts from; past a rule, blank where the tables have none. */
const numberShown = (printed, past) => (printed === null || (past && !parseAvailability(printed)) ? "" : printed);

/** What a search made past a rule goes past, as the board's first line. */
const pastLine = (/** @type {ReturnType<BoardView["refusal"]>} */ rule) => (rule ? [line(loc("past", { why: say(`why.${rule.why}`, { cap: String(rule.cap ?? "") }) }))] : []);

/**
 * Open one search's terms.
 * @param {BoardView} view
 * @param {Spec} spec
 * @param {boolean} [passes] opened by the Judge's right click, so a search made from it goes past a rule against it
 */
export async function askSearch(view, spec, passes = false) {
  const { place, board, judge, may } = view;
  if (!may) return;
  const held = view.mine.get(searchKey(spec));
  const terms = held ?? board;
  const waits = held ? Boolean(held.commissioned) : board.waits;
  const reach = reachOf(place, board, { network: terms.network, commissioned: waits });
  const directed = PRIVATE_KINDS.includes(spec.kind);
  const tier = directed ? rarityOf(spec, { ...reach, judge }) : null;
  const fee = shownSearchFee(reach.marketClass);
  const rule = held || !passes ? null : view.refusal(spec);
  const number = numberShown(directed ? rarityExpr(tier, reach.marketClass) : numberHere(spec, place.system.market, reach.marketClass, judge), rule !== null);
  const check = (/** @type {string} */ name, /** @type {boolean | undefined} */ value) => fieldHtml({ name, kind: "checkbox", label: loc(name), value: Boolean(value), hint: loc(`${name}Hint`) });
  const content = [
    ...pastLine(rule),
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
    // A figure left as it was worked out is not kept, so it goes on following the tables; a kind the place has none of has none to follow.
    ...(judge ? { fee: changed(valueOf("fee"), fee), ...(directed ? { rarityOverride: valueOf("rarityOverride") ?? "" } : {}), ...(spec.general ? {} : { number: changed(valueOf("number"), rule && !directed ? "" : number) }) } : {}),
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
  refused(await onBoard(place, "press", board.id, { spec, values: { ...values, once: !stands } }, passes));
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
