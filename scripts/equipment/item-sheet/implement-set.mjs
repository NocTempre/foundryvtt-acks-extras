/* global game */
/**
 * The implement set on the item sheet's Durability tab: what the sheet reads of
 * an item's ceremony record (`magic/ceremony-state.mjs`) and whether the item
 * may become a set. An item carrying an implement level shows its group (level, damage,
 * effective level, the cost the world imported for that level, Reset damage); an
 * item with none that a character of a ceremonial class holds is offered Make an
 * implement set, which sets level 1 and shows the group. Every other item reads
 * as before. Plain data out, so the view model stays pure; each figure carries
 * the tooltip that says where it came from, assembled here with the live
 * language. A cost the world did not import is blank and its tooltip is the page
 * alone.
 */
import { effectiveLevel, readItemState } from "../../magic/ceremony-state.mjs";
import { ceremonyRowOf, implementCostAt, readCeremonyTables } from "../../magic/ceremony-tables.mjs";
import { ITEM_TYPE } from "../../lib/vocab.mjs";

/** The lang root of the group's words. */
const PREFIX = "ACKS-MAGIC.gnosis";

const liveLoc = (key, data = {}) => game.i18n.format(key, data);

/**
 * The group's data for one item, or null where the sheet shows nothing of it.
 * `holderClass` is the class item of the character that holds the item (null for
 * a world item or a holder with no class); `readTables` answers
 * `readCeremonyTables`.
 *
 * @param {object} item
 * @param {{holderClass?: object|null, readTables?: Function, loc?: Function}} [reads]
 */
export function implementSnapshot(item, { holderClass = null, readTables = (key) => readCeremonyTables(key), loc = liveLoc } = {}) {
  const state = readItemState(item);
  const set = state.implementLevel !== null;
  const offered = !set && item?.type !== ITEM_TYPE.money && ceremonyRowOf(holderClass) !== null;
  if (!set && !offered) return null;
  if (!set) return { set: false, offered: true };
  const costs = readTables("gnosis")?.costs ?? null;
  const found = implementCostAt(costs, state.implementLevel);
  return {
    set: true,
    offered: false,
    level: state.implementLevel,
    damage: state.damage,
    casts: state.log.length,
    effective: effectiveLevel(item),
    levelTip: loc(`${PREFIX}.implements.levelTip`),
    damageTip: loc(`${PREFIX}.implements.damageTip`, { damage: state.damage, casts: state.log.length }),
    effectiveTip: loc(`${PREFIX}.implements.effectiveTip`, { level: state.implementLevel, damage: state.damage }),
    cost: found.cost ?? "",
    costTip: found.byHand ? loc(`${PREFIX}.tip.byHand`) : loc(`${PREFIX}.tip.cite`, { cite: found.cite ?? loc(`${PREFIX}.cite.implementCosts`) }),
  };
}
