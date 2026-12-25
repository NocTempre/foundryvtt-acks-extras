// @ts-check
/* global game, foundry */
/**
 * The charters of monopoly of the world's domains (RR 346): each lives on the
 * favor that grants it, so ending the favor ends all it does. What a charter
 * gives a trader is asked by the markets through the `trade-charters` contract
 * and worked out at each asking; nothing is stored in a market.
 */
import { bestTerms, blankCharter, clashesOf, isCharter, termsOf } from "./charter-logic.mjs";
import { allDomains, domainOf, liegeOf, vassalsOf } from "./domains.mjs";
import { entriesOf } from "./favors-logic.mjs";
import { automationOn } from "../lib/automations.mjs";
import { rowListUpdate, rowsOf } from "../lib/sheet-rows.mjs";
import { optTable } from "../lib/tables.mjs";

/** @typedef {import("./month.mjs").DomainActor} DomainActor */
/** @typedef {import("./favors-logic.mjs").Bond} Bond */
/** @typedef {import("./charter-logic.mjs").Charter} Charter */
/** @typedef {import("./charter-logic.mjs").Clash} Clash */
/** @typedef {Bond & {charter: Charter}} Granted a favor that is a charter */

const entries = () => entriesOf(optTable("domain", "favorsDuties"));

/** The page's two figures, or the Judge's own over them; empty where neither is there. */
export const printedCharter = () => /** @type {import("./charter-logic.mjs").Printed} */ (optTable("domain", "monopolyCharter") ?? {});

/**
 * The charters a domain holds.
 * @param {DomainActor} domain
 * @returns {Granted[]}
 */
export function chartersOf(domain) {
  const known = entries();
  return /** @type {Granted[]} */ (/** @type {Bond[]} */ (rowsOf(domain.system.favors)).filter((favor) => isCharter(favor, known)));
}

/** @type {(domain: DomainActor) => string[]} */
const goodsHeld = (domain) => chartersOf(domain).flatMap(({ charter }) => charter.goods);

/**
 * Who trades under a charter: the one named, else the domain's ruler.
 * @param {DomainActor} domain
 * @param {Charter} charter
 */
export const holderOf = ({ system: { rulerUuid } }, { holderUuid }) => holderUuid || rulerUuid;

/**
 * A domain and every lord above it, nearest first.
 * @param {DomainActor | null} domain
 * @returns {DomainActor[]}
 */
function realmsOver(domain) {
  /** @type {DomainActor[]} */
  const over = [];
  for (let at = domain; at && !over.includes(at); at = /** @type {DomainActor | null} */ (/** @type {unknown} */ (liegeOf(at)))) over.push(at);
  return over;
}

/**
 * What a trader's charters give them in one good at a market inside the realm they were granted over.
 * @param {{uuid: string}} place
 * @param {{uuid?: string}} trader
 * @param {string} good its catalogue key
 * @returns {ReturnType<typeof bestTerms>} null with none, or with the switch off
 */
export function charterTerms(place, trader, good) {
  if (!trader.uuid || !automationOn("marketsMonopolies") || allDomains().every((domain) => chartersOf(/** @type {never} */ (domain)).length === 0)) return null;
  const printed = printedCharter();
  const over = realmsOver(/** @type {DomainActor | null} */ (/** @type {unknown} */ (domainOf(place))));
  return bestTerms(over.flatMap((domain) => chartersOf(domain)
    .filter(({ charter }) => charter.goods.includes(good) && holderOf(domain, charter) === trader.uuid)
    .map(({ charter }) => ({ name: domain.name, ...termsOf(charter, printed) }))));
}

/**
 * Whether a place stands in a domain's realm: its own land, or a vassal's below it.
 * @param {DomainActor} domain
 * @param {{uuid: string}} place
 */
export const inRealm = (domain, place) => realmsOver(/** @type {DomainActor | null} */ (/** @type {unknown} */ (domainOf(place)))).some(({ uuid }) => uuid === domain.uuid);

/**
 * What stands against a domain being granted a good by its lord.
 * @param {DomainActor} domain
 * @param {string} good
 * @returns {Clash[]}
 */
export function clashesFor(domain, good) {
  const lord = /** @type {DomainActor | null} */ (/** @type {unknown} */ (liegeOf(domain)));
  const above = lord && /** @type {DomainActor | null} */ (/** @type {unknown} */ (liegeOf(lord)));
  const granted = (/** @type {DomainActor | null} */ from, /** @type {DomainActor | null} */ but) => (from ? /** @type {DomainActor[]} */ (/** @type {unknown} */ (vassalsOf(from))).filter(({ uuid }) => uuid !== but?.uuid).flatMap(goodsHeld) : []);
  return clashesOf(good, { given: granted(lord, domain), above: granted(above, lord), held: lord ? goodsHeld(lord) : [], clanhold: domain.system.land.kind === "clanhold" });
}

/**
 * Write a domain's favors as `change` leaves them.
 * @param {DomainActor} domain
 * @param {(rows: Bond[]) => Bond[]} change
 */
async function writeFavors(domain, change) {
  const update = rowListUpdate(/** @type {Record<string, unknown>} */ (/** @type {unknown} */ (/** @type {{toObject: () => object}} */ (/** @type {unknown} */ (domain.system)).toObject())), "favors", (rows) => {
    rows.splice(0, rows.length, ...change([.../** @type {Bond[]} */ (rows)]));
  });
  if (update) await domain.update(/** @type {never} */ (update));
}

/**
 * Grant a domain a charter, with no goods yet, as an ongoing favor.
 * @param {DomainActor} domain
 * @param {string} named what to call it where the table names no charter
 */
export const grantCharter = (domain, named) => writeFavors(domain, (rows) => [...rows, {
  id: foundry.utils.randomID(), label: entries().find((entry) => entry.charter)?.name ?? named, note: "", gp: null, pays: "none", garrison: false, arrives: "", lasts: true, capGp: null, paidGp: 0, at: game.time.worldTime, charter: blankCharter(),
}]);

/**
 * Change what one charter says.
 * @param {DomainActor} domain
 * @param {string} id the favor's
 * @param {(charter: Charter) => Partial<Charter>} change
 */
export const changeCharter = (domain, id, change) => writeFavors(domain, (rows) => rows.map((row) => (row.id === id ? { ...row, charter: { ...blankCharter(), ...row.charter, ...change(row.charter ?? blankCharter()), on: true } } : row)));

/**
 * End a charter, and with it all it did.
 * @param {DomainActor} domain
 * @param {string} id the favor's
 */
export const revokeCharter = (domain, id) => writeFavors(domain, (rows) => rows.filter((row) => row.id !== id));
