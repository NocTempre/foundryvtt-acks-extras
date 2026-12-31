// @ts-check
/**
 * The socket on a market's sheet (Settings tab) for the class rarity table it
 * hires by. `system.market.classRarityTableId` keeps the table's key, so every
 * reader of the market is unchanged; an emptied socket falls back to the
 * default table.
 */
import { bindSockets, rulesTableUuid, socketView } from "../lib/document-socket.mjs";
import { optTable } from "../lib/tables.mjs";
import { makeLoc } from "../lib/util.mjs";

/** @typedef {{actor: {system: {market?: {classRarityTableId?: string}}, update: (changes: Record<string, unknown>) => Promise<unknown>}, element: HTMLElement, isEditable: boolean}} MarketSheet */

const LANG_PREFIX = "ACKS-HENCHMEN.location";
const loc = makeLoc(LANG_PREFIX);
const KEY = "rarityTable";
const DEFAULT = "default";
const FIELD = "system.market.classRarityTableId";

/** @param {string} id */
const uuidOf = (id) => rulesTableUuid("rarity", "classRarityTables", id);

/** The imported class rarity tables, as the socket's list offers them. */
function choices() {
  const { variants = {} } = /** @type {{variants?: Record<string, {label?: string}>}} */ (optTable("rarity", "classRarityTables") ?? {});
  return Object.entries(variants).map(([id, { label }]) => ({ id, uuid: uuidOf(id), name: label ? game.i18n.localize(label) : id, img: "icons/svg/d20-grey.svg" }));
}

/**
 * What the sheet draws. With nothing imported the socket stands empty.
 * @param {MarketSheet} sheet
 */
export function raritySocketView({ actor, isEditable }) {
  const id = actor.system.market?.classRarityTableId ?? DEFAULT;
  const shown = choices().find((c) => c.id === id);
  const uuid = shown || id !== DEFAULT ? uuidOf(id) : "";
  return socketView({
    key: KEY, legend: loc("rarityTable"), icon: "fa-table-list", uuid, name: shown?.name ?? "", img: shown?.img ?? "", hint: loc("rarityTableDrop"),
    editable: isEditable, removable: id !== DEFAULT, listed: true,
  });
}

/** @param {MarketSheet} sheet */
export function bindRaritySocket({ actor, element, isEditable }) {
  const idOf = (/** @type {string} */ uuid) => choices().find((c) => c.uuid === uuid)?.id;
  bindSockets(element, {
    [KEY]: {
      takes: (doc) => Boolean(idOf(doc.uuid)),
      refusal: loc("rarityTableRefused"),
      choices,
      write: (uuid) => actor.update({ [FIELD]: idOf(uuid) ?? DEFAULT }),
    },
  }, { editable: isEditable });
}
