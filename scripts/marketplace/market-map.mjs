// @ts-check
/**
 * Market maps as items: one per market a character knows, carried in their
 * pack (weightless, worth nothing to a vendor). Only its bearer sees what it
 * holds; give it away, lose it or have it stolen and the knowledge goes with
 * it. A false reading is stored as such and shown only to the Judge.
 *
 * - An assessment's report (the module writes one on the Judge's sweep) is
 *   copied into the assessor's map on the primary Judge's client.
 * - A partial or false assessment leaves goods to choose: the bearer picks
 *   them on the Ventures tab's Demand view, and a false one reads decoys.
 * - The Judge sends one good's true reading to a character as a reward.
 */
import { automated } from "../lib/automations.mjs";
import { MODULE_ID, LANG } from "./constants.mjs";
import { dmText, emptyMap, mapAfterChoice, mapAfterReport, mapAfterReveal } from "./market-map-logic.mjs";

export const MAP_FLAG = "marketMap";
const MAP_IMG = "icons/sundries/documents/document-worn-brown.webp";
const REPORT_TYPE = "acks-extras.marketReport";

/** @type {(key: string, data?: any) => string} */
const loc = (key, data) => (data ? game.i18n.format(`${LANG}.marketMap.${key}`, data) : game.i18n.localize(`${LANG}.marketMap.${key}`));
const esc = (/** @type {any} */ s) => foundry.utils.escapeHTML(String(s ?? ""));

/** The map an actor carries for a market, if any. */
function mapItemOf(/** @type {any} */ actor, /** @type {any} */ marketUuid) {
  return actor?.items?.find((/** @type {any} */ i) => i.getFlag(MODULE_ID, MAP_FLAG)?.marketUuid === marketUuid) ?? null;
}

/** What an actor's map of a market holds (an empty map where they carry none). */
export function mapOf(/** @type {any} */ actor, /** @type {any} */ location) {
  const item = mapItemOf(actor, location.uuid);
  return item ? item.getFlag(MODULE_ID, MAP_FLAG) : emptyMap(location.uuid, location.name);
}

/** Write a map's data to the actor's item, making the item where they carry none. */
async function writeMap(/** @type {any} */ actor, /** @type {any} */ location, /** @type {any} */ data) {
  const item = mapItemOf(actor, location.uuid);
  const description = `<p>${esc(loc("description", { market: location.name }))}</p>`;
  if (item) {
    await item.update({ [`flags.${MODULE_ID}.${MAP_FLAG}`]: data, "system.description": description }, { diff: false, recursive: false });
    return item;
  }
  const [made] = await actor.createEmbeddedDocuments("Item", [
    {
      name: loc("name", { market: location.name }),
      type: "item",
      img: MAP_IMG,
      system: { quantity: 1, cost: 0, weight6: 0, description },
      flags: { [MODULE_ID]: { [MAP_FLAG]: data } },
    },
  ]);
  return made;
}

/**
 * Copy an assessment's report into the assessor's map (the primary Judge's
 * client, as the module's sweep writes the report).
 * @param {any} x  the module's files
 * @param {any} report  an `acks-extras.marketReport` on the trade house
 */
async function mirrorReport(x, report) {
  const sys = report.system ?? {};
  /** @type {any} */
  const location = sys.marketUuid ? fromUuidSync(sys.marketUuid) : null;
  /** @type {any} */
  const assessor = sys.assessorUuid ? fromUuidSync(sys.assessorUuid) : null;
  if (!location || !assessor) return null;
  const goods = location.system.market.goods;
  const trueDmOf = (/** @type {any} */ c) => x.merchandise.demandFor(goods, c);
  const plain = { id: report.id, outcome: sys.outcome, beliefs: (sys.beliefs ?? []).map((/** @type {any} */ b) => ({ category: b.category, dm: b.dm == null ? null : Number(b.dm) })), picks: Number(sys.picks) || 0, time: Number(sys.time) || 0 };
  // A report the trader has since answered (the module's own chooser) is copied as it stands; an empty one is nothing to carry.
  if (plain.beliefs.every((/** @type {any} */ b) => !(b.dm != null)) && !plain.picks) return null;
  const next = mapAfterReport(mapOf(assessor, location), plain, trueDmOf);
  return writeMap(assessor, location, next);
}

/** The bearer chooses the goods a partial (or false) assessment left them. */
export async function chooseFromMap(/** @type {any} */ x, /** @type {any} */ actor, /** @type {any} */ location, /** @type {any} */ categories) {
  const map = mapOf(actor, location);
  if (!map.picks) return false;
  const goods = location.system.market.goods;
  const trueDmOf = (/** @type {any} */ c) => x.merchandise.demandFor(goods, c);
  const others = x.merchandise.merchandiseCatalog().map((/** @type {any} */ m) => trueDmOf(m.key));
  const next = mapAfterChoice(map, categories, { trueDmOf, others, time: Math.floor(game.time.worldTime) });
  await writeMap(actor, location, next);
  return true;
}

/**
 * The Judge lets a character know what one or several goods stand at, on the
 * map they carry; only that character's players and the Judge are told.
 * @param {any} x
 * @param {any} location
 * @param {string[]} categories
 * @param {any} actor
 * @param {{source?: string}} options  `"judge"` for a gift, `"assessment"` where the character's own trade told them
 */
export async function revealDemand(x, location, categories, actor, { source = "judge" } = {}) {
  const goods = [...new Set(categories)];
  if (!game.user.isGM || !actor || !goods.length) return false;
  const readings = goods.map((c) => [c, x.merchandise.demandFor(location.system.market.goods, c)]);
  await writeMap(actor, location, mapAfterReveal(mapOf(actor, location), readings, Math.floor(game.time.worldTime), source));
  const owners = game.users.filter((u) => u.isGM || actor.testUserPermission(u, "OWNER")).map((u) => u.id);
  await ChatMessage.create({
    whisper: owners,
    speaker: { alias: location.name },
    content: `<div class="acks-marketplace-reading-card"><p>${esc(loc(source === "judge" ? "learned" : "learnedByTrade", { name: actor.name, market: location.name }))}</p><ul>${readings.map(([c, dm]) => `<li><span>${esc(x.merchandise.merchandiseFor(c)?.label ?? c)}</span> <strong class="${dm > 0 ? "is-up" : dm < 0 ? "is-down" : ""}">${esc(dmText(dm))}</strong></li>`).join("")}</ul></div>`,
  });
  return true;
}

/** Copy each new or changed assessment report into its assessor's map, on the one Judge's client that runs the automation. */
export function registerMarketMaps(/** @type {any} */ extras) {
  const mirror = async (/** @type {any} */ item) => {
    if (item?.type !== REPORT_TYPE) return;
    const x = await extras();
    if (!x.util.isPrimaryGM()) return;
    try {
      await mirrorReport(x, item);
    } catch (error) {
      console.error(`${MODULE_ID} | market map`, error);
    }
  };
  Hooks.on("createItem", automated("marketplaceFloor", (/** @type {any} */ item) => mirror(item)));
  Hooks.on("updateItem", automated("marketplaceFloor", (/** @type {any} */ item) => mirror(item)));
}
