import { MODULE_ID } from "../lib/constants.mjs";

export { FLAG_MARKET_CLASS, SCENE_LINK_FLAG, SCENE_PART_FLAG } from "../lib/place-kind.mjs";

export { LOCATION_TYPE } from "../lib/place-kind.mjs";
export { MODULE_ID };
/** The root of this feature's lang keys. */
export const LANG_PREFIX = "ACKS-LOCATION";

/** The id Foundry gives the rule-table sheet (`<scope>.<class name>`), as a table's `flags.core.sheetClass` names it. */
export const RULE_TABLE_SHEET = `${MODULE_ID}.AcksRuleTableSheet`;

/**
 * The roles a place can carry: what a place IS to a city procedure, never what
 * it sells. A `gate` is the point of entry to the market it stands inside
 * (`gate.mjs`, RR 372). Each entry names its lang label and the Font Awesome
 * icon the sheet shows beside it.
 */
export const PLACE_ROLES = Object.freeze({
  gate: { label: `${LANG_PREFIX}.place.role.gate`, icon: "fa-archway" },
});

/** Is `value` one of the keys of {@link PLACE_ROLES}? */
export function isPlaceRole(value) {
  return typeof value === "string" && Object.hasOwn(PLACE_ROLES, value);
}

/** The storage tab injected into the core character sheet. */
export const STORAGE_TAB_ID = "acks-location-storage";

/**
 * The vault sweep's crash ledger: written to a character in the same update
 * that zeroes its banked coin, cleared once the coin has landed in the vault.
 */
export const FLAG_PENDING_DEPOSIT = "pendingVaultDeposit";

/** The option an import's own writes to a rules table carry, so the table's validation hooks let them through. */
export const IMPORT_WRITE = "acksExtrasTableImport";
