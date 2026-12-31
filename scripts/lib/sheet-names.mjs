// @ts-check
/**
 * What the character sheet is called: its words, its class and the flag of its wounds.
 */

/** The feature's lang root — every `ACKS-CHARACTER.*` key hangs off it. */
export const LANG = "ACKS-CHARACTER";

/** The sheet's own class on the application root; injectors gate on it via `ownsSheet`. */
export const SHEET_CLASS = "acks-extras-character-sheet";

/** The flag under `flags["acks-extras"]` that marks a wound effect and holds its record. */
export const WOUND_FLAG = "wound";
