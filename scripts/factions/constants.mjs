/**
 * The factions feature's vocabulary: the actor sub-type, the kinds an
 * organisation can be, the sources a standing row can come from, and the hook
 * a standing change fires. Every number a faction carries is the Judge's own.
 *
 * See docs/factions/DECISIONS.md, "Standing is a ledger of the Judge's values; RAW has no score (2026-09-16)".
 */
import { MODULE_ID } from "../lib/constants.mjs";
export { MODULE_ID };

/** Lang root for this feature's own keys. */
export const LANG_PREFIX = "ACKS-FACTIONS";

/** The faction actor sub-type this feature adds to the system. */
export const FACTION_TYPE = `${MODULE_ID}.faction`;

/**
 * What sort of organisation a faction is. Only `AUTHORITY_KINDS` branches on
 * it.
 */
export const FACTION_KINDS = Object.freeze(["guild", "temple", "deity", "syndicate", "noble", "watch", "merchant", "senate", "school", "other"]);

/**
 * The inks a faction's colour is imported as, by the word a register row gives:
 * the module's own shades, never a printed value. Each keeps its distance from
 * the colours that carry a meaning, and lifted for the canvas, from one another
 * and from core's wall colours. A Judge picks any colour at all.
 */
export const FACTION_INKS = Object.freeze({
  blue: "#0c2e43",
  green: "#485a4e",
  grey: "#505356",
  purple: "#5b4a6a",
  rose: "#97396a",
  scarlet: "#93003e",
  teal: "#003f40",
  white: "#e9e3df",
});

/**
 * The flag on a place naming which of several factions that hold it is the one
 * in its socket. Read only while that faction still holds the place.
 */
export const GROUND_FLAG = "groundOf";

/** What `GROUND_FLAG` holds on a place that is nobody's ground, whatever it is inside of. */
export const NOBODY = "nobody";

/**
 * The kinds whose control of a quarter is legal authority there. The reaction
 * dialog is told so by a label row; the authority modifier itself stays the
 * Judge's tick.
 */
export const AUTHORITY_KINDS = new Set(["watch", "noble"]);

/** The kinds whose sheet always shows the Hijinks tab; any other shows it once it holds a hijink or an arrest. */
export const HIJINK_KINDS = new Set(["syndicate", "guild"]);

/**
 * Where a standing row came from. `wanted` is the one with a consequence of
 * its own: a faction holding a wanted row for the party marks the settlement
 * board hunted in every quarter that faction controls. `crime` rows are the
 * party's prior record, listed as such; `deed` rows are what a side did, and a
 * `turned` row turns the sum of its deeds over; the rest are the Judge's ledger.
 */
export const STANDING_SOURCES = Object.freeze(["favour", "offence", "crime", "wanted", "deed", "turned", "manual"]);

/** The sources a turning over reads and turns. */
export const TURNING_SOURCES = Object.freeze(["deed", "turned"]);

/**
 * Who a standing row is about: everyone, one party, one character, or one
 * other organisation. A `faction` row counts for every member of the
 * organisation it names, the way a `party` row counts for every member of the
 * party.
 */
export const SUBJECT_SCOPES = Object.freeze(["all", "party", "character", "faction"]);

/**
 * How one organisation regards another. A label the Judge picks: nothing
 * derives a number from it. The numeric side of a rivalry is a ledger row of
 * `faction` scope.
 *
 * See docs/factions/DECISIONS.md, "A relation is a stance and a note (2026-09-17)".
 */
export const RELATION_STANCES = Object.freeze(["allied", "friendly", "neutral", "rival", "hostile"]);

/**
 * World setting: how much standing moves a market class one step. Zero, the
 * default, turns the availability shift off.
 */
export const SETTING_STANDING_STEP = "standingPerClassStep";

/** Custom hooks fired by this feature (camelCase module namespace). */
export const HOOKS = Object.freeze({
  /** `{faction: uuid, row}` after a standing row is added, or `{faction, removed}` after one is taken off. */
  STANDING_CHANGED: "acksExtras.factionStandingChanged",
  /** `{faction: uuid}` after a relation row is written or removed. */
  RELATIONS_CHANGED: "acksExtras.factionRelationsChanged",
});
