// @ts-check
/**
 * The pure half of the market cards: reading an the module market receipt
 * to find the market it happened at and what kind of act it reports.
 * Foundry-free, so the node tests can reach it.
 */

/** The wrapper the module puts around every market receipt (and its GM-only notes). */
const RECEIPT_CLASS = "acks-extras-markets-receipt";

/** Whether chat content is an the module market card. */
export function isMarketCard(/** @type {any} */ content) {
  return String(content ?? "").includes(RECEIPT_CLASS);
}

/**
 * Whether a card may be shown to the whole table: a receipt for something a
 * character did. The module also whispers cards the table must not read: news
 * of the place itself (the market speaks them: a debtor hunted, a class shift),
 * and answers for the Judge or one owner (they carry no market's name).
 * @param {string} content
 * @param {{spokenByMarket: boolean}} o
 */
export function isTableReceipt(content, { spokenByMarket }) {
  return !spokenByMarket && isMarketCard(content) && String(content).includes(`${RECEIPT_CLASS}-place`);
}

/** Plain text of a card's HTML: tags dropped, the common entities decoded, spaces folded. */
export function htmlToText(/** @type {any} */ html) {
  return String(html ?? "")
    .replaceAll(/<br\s*\/?>/giu, " ")
    .replaceAll(/<[^>]*>/gu, " ")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll(/&#0?39;|&apos;/gu, "'")
    .replaceAll(/\s+/gu, " ")
    .trim();
}

/**
 * The fixed words a localized line ends with, after its last placeholder:
 * "{name} smuggles into {location}: {goods}. Resolving the attempt is the
 * Judge's call." → "Resolving the attempt is the Judge's call." A line that
 * ends in a placeholder has no tail ("").
 */
export function templateTail(/** @type {any} */ template) {
  const t = String(template ?? "");
  const cut = t.lastIndexOf("}");
  return (cut !== -1 ? t.slice(cut + 1) : t).replace(/^[\s.,:;]+/u, "").trim();
}

const escapeRegExp = (/** @type {any} */ s) => s.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

/**
 * The market a card's text names: the location whose name stands in the text
 * as whole words, the longest when names overlap ("Harbour" inside "Harbour Docks").
 * Two places of the same name are ambiguous: null.
 * @param {string} text
 * @param {Array<{uuid: string, name: string}>} locations
 * @returns {string|null} the location's uuid
 */
export function locationNamedIn(text, locations) {
  const found = (locations ?? []).filter((l) => l?.name && new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(l.name)}($|[^\\p{L}\\p{N}])`, "u").test(text));
  if (!found.length) return null;
  const longest = Math.max(...found.map((l) => l.name.length));
  const best = found.filter((l) => l.name.length === longest);
  return best.length === 1 ? best[0]?.uuid ?? null : null;
}

/**
 * The market a card came from when its text names none: the latest market
 * write within `windowMs` that mentions the trader, else the latest of all
 * within a tighter window. Writes are `{uuid, at, text}` (text: the update's JSON).
 * @returns {string|null}
 */
export function locationFromWrites(/** @type {any} */ writes, { traderUuid = null, now = Date.now(), windowMs = 10_000, anyMs = 3000 } = {}) {
  const recent = (writes ?? []).filter((/** @type {any} */ w) => now - w.at <= windowMs).sort((/** @type {any} */ a, /** @type {any} */ b) => b.at - a.at);
  if (traderUuid) {
    const mention = recent.find((/** @type {any} */ w) => w.text.includes(traderUuid));
    if (mention) return mention.uuid;
  }
  const latest = recent.find((/** @type {any} */ w) => now - w.at <= anyMs);
  return latest?.uuid ?? null;
}

/** The outcomes the Judge can rule on a smuggling attempt from its card. */
export const SMUGGLING_RULINGS = Object.freeze(["through", "caught"]);
