// @ts-check
/**
 * The Sell window's part for treasure found under a city that taxes it: the
 * two ways to sell it, each with its price, and what the party sold here in
 * the last month. Drawn only at a market that taxes treasure.
 */
import { LANG } from "../constants.mjs";
import { actorAlignment } from "../../lib/actor-read.mjs";
import { gpLabel } from "../../lib/figure-text.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { partyOf } from "../engine/parties.mjs";
import { fenceTerms, soldHere, taxTerms } from "../engine/treasure-terms.mjs";
import { TREASURE_ROUTES, shareOf } from "../rules/treasure-tax.mjs";

/** @typedef {{key: string, label: string, note: string, unitGp: number | null, price: string, on: boolean}} Route */
/** @typedef {{found: boolean, picture: string, market: string, sold: string, routes: Route[]}} TreasureView */

const TREASURE_PREFIX = `${LANG}.treasure`;
const loc = makeLoc(TREASURE_PREFIX);

/**
 * What the form draws, or null at a market that taxes no treasure.
 * @param {unknown} location
 * @param {unknown} seller
 * @param {{item: unknown, unitGp: number | null, valueGp: number}} sale the item, the market's price and its value
 * @returns {TreasureView | null}
 */
export function treasureContext(location, seller, { item, unitGp, valueGp }) {
  const terms = taxTerms(location);
  if (!terms.on) return null;
  /** @type {unknown} */
  const party = partyOf(seller);
  const partyId = /** @type {{id: string}} */ (party).id;
  const fence = fenceTerms(location, partyId);
  const priced = (/** @type {number | null} */ gp) => (gp === null ? "" : loc("each", { gp: gpLabel(gp) }));
  const fenced = shareOf(valueGp, fence.pays);
  const lawful = fence.refusesLawful && actorAlignment(/** @type {never} */ (seller)) === "lawful";
  /** @type {Route[]} */
  const routes = [{ key: TREASURE_ROUTES.open, label: loc("open"), note: loc("openNote"), unitGp, price: priced(unitGp), on: true }];
  if (fenced !== null) routes.push({ key: TREASURE_ROUTES.fence, label: loc("fenceRoute"), note: loc(lawful ? "fenceLawful" : "fenceNote"), unitGp: fenced, price: priced(fenced), on: false });
  return { found: /** @type {{system?: {treasure?: unknown}}} */ (item).system?.treasure === true, picture: terms.picture, market: /** @type {{name: string}} */ (location).name, sold: loc("soldLately", { gp: gpLabel(soldHere(location, partyId)) }), routes };
}

/**
 * The route a form's fields name.
 * @param {TreasureView} view
 * @param {string} key
 */
const routeIn = ({ routes }, key) => routes.find((route) => route.key === key) ?? routes[0];

/**
 * What the answered form says of the treasure: the request's part, and the price its field opened on.
 * @param {{found?: unknown, route?: unknown}} data
 * @param {TreasureView | null} view
 * @returns {{payload: {found?: boolean, route?: string}, unitGp?: number | null | undefined}}
 */
export function treasureTyped({ found, route }, view) {
  if (!view || !found) return { payload: {} };
  const picked = routeIn(view, String(route));
  return { payload: { found: true, route: picked?.key ?? TREASURE_ROUTES.open }, unitGp: picked?.unitGp };
}

/**
 * Keep the drawn form's price beside the route picked, and mark that route.
 * @param {HTMLElement} root
 * @param {TreasureView | null} view
 */
export function bindTreasure(root, view) {
  const found = /** @type {HTMLInputElement | null} */ (root.querySelector('input[name="found"]'));
  if (!view || !found) return;
  const routes = /** @type {HTMLInputElement[]} */ ([...root.querySelectorAll('input[name="route"]')]);
  const show = () => {
    const picked = routes.find(({ checked }) => checked)?.value ?? "";
    for (const input of routes) {
      input.disabled = !found.checked;
      input.closest("label")?.classList.toggle("is-on", found.checked && input.checked);
    }
    const unit = /** @type {HTMLInputElement | null} */ (root.querySelector('input[name="unitGp"]'));
    const gp = (found.checked ? routeIn(view, picked) : view.routes[0])?.unitGp;
    if (unit) unit.value = String(gp ?? "");
  };
  for (const input of [found, ...routes]) input.addEventListener("change", show);
  show();
}
