// @ts-check
/** The Books tab's localized strings, and the error whose message is one of them. */
import { LANG_PREFIX } from "./constants.mjs";
import { makeLoc } from "../lib/util.mjs";

/** The lang root of the Books tab's strings. */
export const TEXT_PREFIX = `${LANG_PREFIX}.ui`;

/** A localized Books-tab string. */
export const uiText = makeLoc(TEXT_PREFIX);

/**
 * An error whose message is already a localized sentence of this module's, with
 * no prefix: a catch shows it as it stands and a notice adds the module id once.
 * @param {string} key
 * @param {Record<string, unknown>} [data]
 * @returns {Error & {said: true, wrongBook?: string}}
 */
export const saidError = (key, data) => Object.assign(new Error(uiText(key, data)), { said: /** @type {true} */ (true) });
