// @ts-check
/* global game */
/**
 * What a scene's search turned up, by who found it and where: the list the
 * scene screen draws, and the card the table is told with when the search ends.
 * Both show what a player's own seat shows of a card, so a lot face down reads
 * as what its back says.
 */
import { postToTable } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { docOf } from "../lib/util.mjs";
import { cardView, seatCards } from "../treasure/pot-logic.mjs";
import { isPot, viewOf } from "../treasure/pot.mjs";

/** @typedef {import("../treasure/pot-logic.mjs").PotView} PotView */

const ROOT = "ACKS-LOCATION.sceneSearch.found.";

/** @type {(key: string, data?: Record<string, string>) => string} */
const say = (key, data = {}) => game.i18n.format(`${ROOT}${key}`, data);

/**
 * Who found a card and where, as one heading.
 * @param {import("./constants.mjs").Finder|null} finder
 */
function headingOf(finder) {
  if (!finder?.at) return say("nobody");
  return finder.name ? say("by", { name: finder.name, at: finder.at }) : say("at", { at: finder.at });
}

/**
 * The found cards of a pot grouped by who found them and where, in the order they lie.
 * @param {PotView|null} view
 * @param {{isGM?: boolean}} [seat]
 * @returns {Array<{title: string, rows: Array<{name: string, taken: string}>}>}
 */
export function findsByFinder(view, { isGM = false } = {}) {
  /** @type {Map<string, Array<{name: string, taken: string}>>} */
  const groups = new Map();
  for (const card of view ? seatCards(view) : []) {
    const shown = cardView(card, { isGM });
    const title = headingOf(shown.finder);
    const known = String(shown.name);
    const name = known === "" ? game.i18n.localize(`ACKS-TREASURE.pool.${shown.poolKey}`) : known;
    groups.set(title, [...(groups.get(title) ?? []), { name, taken: /** @type {string} */ (shown.claimedByName) }]);
  }
  return [...groups].map(([title, rows]) => ({ title, rows }));
}

/**
 * How many items each entry gave up and to whom, by entry key.
 * @param {PotView|null} view
 */
export function haulByEntry(view) {
  /** @type {Map<string, {n: number, who: string[]}>} */
  const out = new Map();
  for (const card of view ? seatCards(view) : []) {
    const { finder } = card.truth;
    if (!finder?.key) continue;
    const row = out.get(finder.key) ?? { n: 0, who: [] };
    out.set(finder.key, { n: row.n + 1, who: finder.name && !row.who.includes(finder.name) ? [...row.who, finder.name] : row.who });
  }
  return out;
}

/**
 * Tell the table what a search turned up and who found it. A search that found nothing posts nothing.
 * @param {import("./constants.mjs").SceneParty} formation
 * @param {{session: import("./constants.mjs").SceneSession, place: {name: string}}} read
 */
export async function postTurnedUp(formation, { session, place }) {
  const pile = docOf(session.potUuid);
  const groups = isPot(pile) ? findsByFinder(viewOf(pile)) : [];
  if (!groups.length) return;
  const lines = groups.map(({ title, rows }) => say("line", { title, items: rows.map((row) => row.name).join(", ") }));
  await postToTable({ content: renderRollCard({ title: say("card"), subtitle: place.name, bare: true, lines }), speaker: { alias: formation.name } });
}
