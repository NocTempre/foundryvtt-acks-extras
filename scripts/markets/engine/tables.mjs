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
