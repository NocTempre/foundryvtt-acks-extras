/**
 * The domains feature's vocabulary: the actor sub-type, the classifications a
 * domain can hold, the roles a held place plays, and the revenue and expense
 * lines a domain's month is reckoned in. Every key is the module's own; what
 * each line is worth is printed, and arrives through the importer or the
 * Judge's word.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { TERRITORY_KEYS } from "../formation/country-keys.mjs";
export { MODULE_ID };

/** Lang root for this feature's own keys. */
export const LANG_PREFIX = "ACKS-DOMAINS";

/** The domain actor sub-type this feature adds to the system. */
export const DOMAIN_TYPE = `${MODULE_ID}.domain`;

/** The item sub-type of a stronghold's structures, and the picture one is made with. */
export const STRUCTURE_TYPE = `${MODULE_ID}.structure`;
export const STRUCTURE_IMG = "icons/svg/tower.svg";

/**
 * What a domain can be classified as: the country keys a journey reads, less
 * the one no domain stands in. Blank on a domain means not yet classified.
 */
export const CLASSIFICATIONS = Object.freeze(TERRITORY_KEYS.filter((k) => k !== "unsettled"));

/** What a held place is to the domain. */
export const HOLDING_ROLES = Object.freeze(["settlement", "stronghold", "other"]);

/** The revenue lines a domain reckons by family. Tribute in is summed from the vassals and is not one. */
export const REVENUE_LINES = Object.freeze(["land", "service", "tax", "trade"]);

/** The expense lines a domain reckons by family. Tribute out is its own figure and is not one. */
export const EXPENSE_LINES = Object.freeze(["garrison", "liturgy", "upkeep", "tithe"]);

/** The four figures and the note every revenue and expense line carries. */
export const LINE_FIELDS = Object.freeze(["peasantPer", "urbanPer", "peasantGp", "urbanGp"]);

/** How a favor or a duty is paid: not in coin, its gold each month, as much as the tribute each month, or lent until it is repaid. */
export const BOND_PAYS = Object.freeze(["none", "month", "tribute", "loan"]);

/** Where a vassal's domain lies to its lord's trade: within the range of the lord's largest settlement, or outside it. */
export const TRADE_RANGES = Object.freeze(["near", "far"]);

/** The kinds of domain that keep rules of their own; blank is an ordinary one. */
export const DOMAIN_KINDS = Object.freeze(["clanhold", "transitional", "vault", "fastness"]);

/** The peoples whose domains grow by rules of their own; blank is any other. */
export const PEOPLES = Object.freeze(["dwarf", "elf"]);

/** What a vassal sends its lord in parts. */
export const ARRIVALS = Object.freeze(["coin", "troops"]);

/** What a ruler can have on the way to join: the domain's own people by kind, and mercenaries found across the realm (RR 427-433). */
export const LEVIES = Object.freeze(["conscript", "militia", "clanhold", "mercenary"]);

/** What a ruler did about the domain's worship this month; blank is nothing. */
export const MONTH_RELIGIONS = Object.freeze(["", "introduced", "maintained"]);
