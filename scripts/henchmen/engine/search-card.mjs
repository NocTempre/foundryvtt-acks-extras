// @ts-check
/* global game, ChatMessage */
/** The card a press on a hiring board posts: the fee, what set it and who was found, to the Judge and the payer. */
import { postToJudges } from "../../lib/roll-audience.mjs";
import { renderRollCard } from "../../lib/roll-card.mjs";
import { auditLine } from "../../lib/roll-dialog.mjs";
import { judgesAndOwners, makeLoc } from "../../lib/util.mjs";
import { countHere, searchKey } from "../rules/searches.mjs";
import { byHandLine } from "../../lib/greyed.mjs";
import { classOffer } from "../rules/offers.mjs";
import { specLabel } from "../spec-label.mjs";

const LANG_PREFIX = "ACKS-HENCHMEN.board.card";
const loc = makeLoc(LANG_PREFIX);

/** @typedef {import("../rules/searches.mjs").Search & {network: boolean}} Posting */
/** @typedef {{uuid: string, name: string, system: {market: import("../spec-label.mjs").Market, candidates: Parameters<typeof countHere>[0], marketClass: number | null}}} Place */
/** @typedef {{gp: number, roll?: import("../../lib/roll-audience.mjs").CardRoll & {total?: number}, formula?: string}} Fee */

const ROMAN = Object.freeze(["", "I", "II", "III", "IV", "V", "VI"]);

/**
 * The result of a search just paid for.
 * @param {{location: Place, employer: Actor.Stored | null, posting: Posting, fee: Fee, waits?: boolean}} made
 */
export async function searchCard({ location, employer, posting, fee, waits = false }) {
  const { market, candidates, marketClass } = location.system;
  const { town, party } = countHere(candidates, searchKey(posting.spec), (uuid) => uuid === employer?.uuid);
  const found = waits ? { total: "–", detail: loc("waits") } : { total: String(party), detail: loc("inTown", { n: String(town) }) };
  const read = loc(posting.network ? "feeNetwork" : "feeFrom", { formula: fee.formula ?? "", class: ROMAN[marketClass ?? 0] ?? "" });
  const content = byHandLine(location.uuid) + renderRollCard({
    title: specLabel(posting.spec, market),
    subtitle: employer?.name ?? location.name,
    sections: [{ rows: [
      { name: loc("fee"), detail: read, trace: fee.roll ? auditLine(/** @type {never} */ (fee.roll)) : "", total: loc(employer ? "gp" : "gpShown", { gp: String(fee.gp) }) },
      { name: loc("found"), ...found },
    ], labels: { name: loc("search"), total: loc("result") } }],
    footnote: location.name,
  });
  await postToJudges({ content, rolls: fee.roll ? [fee.roll] : [], speaker: ChatMessage.getSpeaker({ actor: employer ?? /** @type {never} */ (location) }), alsoTo: employer ? judgesAndOwners(employer) : [] });
}

/**
 * Tell the Judge alone why a paid search could find nobody.
 * @param {{location: Place, posting: Posting}} made
 */
export async function hiddenCard({ location, posting }) {
  const { market } = location.system;
  const name = posting.spec.classKey ?? "";
  const { book, rarity, off } = classOffer(market, name, true);
  const tier = (/** @type {string | null} */ id) => (id ? game.i18n.localize(`ACKS-HENCHMEN.rarity.${id}`) : "–");
  const content = renderRollCard({
    title: specLabel(posting.spec, market), subtitle: loc("judgeOnly"), bare: true,
    note: off ? loc("hiddenOff", { name, place: location.name }) : loc("hiddenRarity", { name, place: location.name, here: tier(rarity), book: tier(book) }),
  });
  await postToJudges({ content, speaker: ChatMessage.getSpeaker({ alias: location.name }) });
}
