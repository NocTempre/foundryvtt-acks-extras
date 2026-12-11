/**
 * The loads of the markets' rules tables (`availability`, `mercantile`,
 * `construction`): one ensure helper per document, and the two sets the market's
 * deciders and writers ask for. A decider awaits its set at its entry, so the
 * figure it reads is the held one and not the blank a pending table reads; the
 * hiring market's own `availability` tables load through
 * `henchmen/rules/tables.mjs`. Every helper never rejects (`lib/tables.mjs`
 * `ensure`).
 */
import { ensure } from "../../lib/tables.mjs";
import { inHand } from "../../henchmen/rules/tables.mjs";
import { CONSTRUCTION_TABLE_IDS, MERCANTILE_TABLE_IDS } from "../../lib/markets-codecs.mjs";

/** The `availability` tables the goods market reads: the market rules, the Bargaining swing and the equipment availability grid. */
export const MARKET_AVAILABILITY_TABLES = Object.freeze(["marketRulesProse", "bargainingProse", "equipmentAvailability"]);

/** The `mercantile` table a price reads: the catalogue row's price and step, which a pending table leaves out and reads as no demand step. */
export const PRICE_TABLES = Object.freeze(["merchandiseTypes"]);

/** Loads the `availability` tables the goods market reads (`tableIds` narrows it). */
export const ensureMarketAvailabilityTables = (tableIds = MARKET_AVAILABILITY_TABLES) => ensure("availability", tableIds);

/** Loads the `mercantile` tables (`tableIds` narrows it; the venture limits, the price shifts, the negotiation, the gate's characteristics, tariff and moorage, the merchandise grid). */
export const ensureMercantileTables = (tableIds = MERCANTILE_TABLE_IDS) => ensure("mercantile", tableIds);

/** Loads the `construction` worker rates a commission is planned from. */
export const ensureConstructionTables = () => ensure("construction", CONSTRUCTION_TABLE_IDS);

/** Loads what a purchase, a sale, an import order or a monthly availability reads: the market rules and the catalogue's prices. */
export const ensureTradeTables = () => Promise.all([ensureMarketAvailabilityTables(), ensureMercantileTables(PRICE_TABLES)]);

/** Loads what a venture's dedicated day reads: every `mercantile` table, and the market rules and Bargaining swing a city charge prices through. */
export const ensureVentureTables = () => Promise.all([ensureMercantileTables(), ensureMarketAvailabilityTables()]);

/**
 * Whether the tables a purchase, a sale, an import order or a monthly
 * availability reads are in hand after `ensureTradeTables`: each held, or never
 * imported. One that is in the compendium and did not load is not, and the
 * writer refuses (`tablesMissing`) and writes nothing, where it would price
 * the good from a blank.
 */
export const tradeTablesInHand = () => inHand("availability", MARKET_AVAILABILITY_TABLES) && inHand("mercantile", PRICE_TABLES);

/** Whether the tables a venture day reads are in hand after `ensureVentureTables` (`tradeTablesInHand`'s rule). */
export const ventureTablesInHand = () => inHand("mercantile", MERCANTILE_TABLE_IDS) && inHand("availability", MARKET_AVAILABILITY_TABLES);

/** Whether the worker rates a commission is planned from are in hand after `ensureConstructionTables` (`tradeTablesInHand`'s rule). */
export const constructionTablesInHand = () => inHand("construction", CONSTRUCTION_TABLE_IDS);
