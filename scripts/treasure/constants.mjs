/**
 * The treasure feature's names: the flag keys a pot and its cards carry, the
 * phases and modes a pot moves through, the pools a card belongs to, the one
 * relay handler, and the reasons a request is refused. Foundry-free.
 */
import { MODULE_ID } from "../lib/constants.mjs";

export { MODULE_ID };

/** The lang root every treasure string lives under. */
export const LANG = "ACKS-TREASURE";

/** Flag key, under the module's scope, of the pile that is a pot (`pot-logic.mjs` `normalizePot`). */
export const POT_FLAG = "treasure";

/** Flag key, under the module's scope, of a Card's truth (`pot-logic.mjs` `normalizeTruth`). */
export const CARD_FLAG = "card";

/** Flag key, under the module's scope on the Judge's user, of the arms column last chosen on a pot: the default a new pot opens with. */
export const ARMS_LAST_FLAG = "treasureArms";

/** The shared deal-options partial (Table style, Arms and armor column, Special treasure, Met in their lair, the Treasure tables button), drawn by the pot's rail and by any card that asks for the same choices. */
export const DEAL_OPTIONS_TEMPLATE = `modules/${MODULE_ID}/templates/treasure/deal-options.hbs`;

/** The Deal block of the fight-over card: its caption, then the shared options partial or the reason the card offers none. */
export const DEAL_BLOCK_TEMPLATE = `modules/${MODULE_ID}/templates/treasure/search-deal.hbs`;

/** The registry documents the Treasure tables button opens the rules compendium on (`treasure` and `magicItemTables`; `tools/test-treasure-deal.mjs` pins them to the importer's ids). */
export const TREASURE_TABLE_DOCS = Object.freeze(["treasure", "magicItemTables"]);

/** The id a pot's sheet is registered and chosen under (`flags.core.sheetClass`). */
export const POT_SHEET_KEY = `${MODULE_ID}.PotSheet`;

/** The one socket handler every player act on a pot reaches the Judge's client through. */
export const POT_HANDLER = "treasurePot";

/** Where a pot is in its life: built by the Judge, turned by the table, then closed. */
export const PHASE = Object.freeze({ staging: "staging", open: "open", closed: "closed" });

/** Who rolls: the Judge deals and the table turns the cards, or the table rolls too. In Table mode opening a pot whose list is undealt offers it (`deal-logic.mjs` `planTableOpen`) and a seat deals it. */
export const MODE = Object.freeze({ judge: "judge", table: "table" });

/** The pools a card belongs to. A seat is shown `shownPool`, which hides `magic` behind `item`. */
export const POOL = Object.freeze({
  coins: "coins",
  gems: "gems",
  jewelry: "jewelry",
  special: "special",
  item: "item",
  magic: "magic",
});

/** The two seed buckets beneath the pot. */
export const BUCKET = Object.freeze({ add: "add", replace: "replace" });

/** The number of value bands a card's face-down colour can take. A design constant. */
export const BAND_COUNT = 4;

/**
 * The icon on a card's back, from Foundry's own image library, by the pool a
 * seat is shown. A magic card is never listed: its back is its displayed
 * pool's, which is what keeps a seed from being told apart.
 */
export const POOL_BACK_ICON = Object.freeze({
  coins: "icons/svg/coins.svg",
  gems: "icons/commodities/gems/gem-faceted-asscher-blue.webp",
  jewelry: "icons/commodities/treasure/crown-gold-laurel-wreath.webp",
  special: "icons/svg/statue.svg",
  item: "icons/svg/item-bag.svg",
});

/** The `services` contract the magic-items feature rolls an item under (docs/lib/API.md); the name is repeated here so treasure imports nothing of that feature. */
export const MAGIC_ITEM_ROLL_CONTRACT = "magic-item-roll";

/** Why a request was refused. Each is a lang key under the `refuse` group of the feature's root. */
export const REFUSAL = Object.freeze({
  noUser: "noUser",
  bad: "bad",
  busy: "busy",
  failed: "failed",
  noPot: "noPot",
  phase: "phase",
  notAllowed: "notAllowed",
  notInPot: "notInPot",
  faceDown: "faceDown",
  alreadyUp: "alreadyUp",
  claimed: "claimed",
  noTarget: "noTarget",
  notOwner: "notOwner",
  keepsNoGoods: "keepsNoGoods",
  noCoin: "noCoin",
  empty: "empty",
  dealEmpty: "dealEmpty",
  noParty: "noParty",
  nothingToGrab: "nothingToGrab",
  notYours: "notYours",
  notAuthorized: "notAuthorized",
  noGm: "noGm",
  lairUnmet: "lairUnmet",
  notFiled: "notFiled",
});

/** The lang key of the world's name for each coin column's denomination. */
export const COIN_NAME_KEY = Object.freeze({
  cp: "ACKS-TREASURE.hoard.coin.cp",
  sp: "ACKS-TREASURE.hoard.coin.sp",
  ep: "ACKS-TREASURE.hoard.coin.ep",
  gp: "ACKS-TREASURE.hoard.coin.gp",
  pp: "ACKS-TREASURE.hoard.coin.pp",
});
