// @ts-check
/* global game, Hooks */
/**
 * Telling Polyglot about the languages a world imported from its own books.
 * The system's own Polyglot provider already answers what a character
 * speaks; this only adds the world's language documents to its list, so an
 * imported tongue is not known but unusable. See docs/lib/DECISIONS.md,
 * "The same day — telling Polyglot what the world imported".
 */
import { MODULE_ID } from "./constants.mjs";
import { worldLanguages } from "../classes/languages.mjs";

/** Polyglot fires this once its provider has finished its own setup. */
const PROVIDER_READY = "polyglot.languageProvider.ready";

/**
 * The part of Polyglot's language provider this reads and writes.
 * @typedef {object} PolyglotProvider
 * @property {Record<string, {label: string, font: string | undefined, rng: string}>} [languages]
 * @property {boolean} [replaceLanguages]
 * @property {string} [defaultFont]
 * @property {() => void} [loadLanguages]
 * @property {() => void} [reloadLanguages]
 */

/**
 * Polyglot's provider, or undefined where the module is not active.
 * @returns {PolyglotProvider | undefined}
 */
function polyglotProvider() {
  return /** @type {Game & {polyglot?: {languageProvider?: PolyglotProvider}}} */ (game).polyglot?.languageProvider;
}

/**
 * What the GM stored for each language under Polyglot's own setting.
 * @returns {Record<string, {font?: string, rng?: string} | undefined>}
 */
function chosenLanguages() {
  const settings = /** @type {{get: (scope: string, key: string) => unknown}} */ (game.settings);
  return /** @type {Record<string, {font?: string, rng?: string} | undefined> | null | undefined} */ (settings.get("polyglot", "Languages")) ?? {};
}

/**
 * Add every language document the world holds to Polyglot's list, keeping
 * any font and rng the GM already chose. An entry the provider already
 * knows is left as it is.
 * It waits for the library shelves' indexes, so a tongue on a shelf not read
 * yet is published too, and reads the provider after that wait.
 * @returns {Promise<number>} how many were added.
 */
export async function publishWorldLanguages() {
  if (!polyglotProvider()?.languages) return 0;
  const languages = await worldLanguages();
  const provider = polyglotProvider();
  if (!provider?.languages) return 0;
  // The GM asked for their own list and nothing else. Honour it.
  if (provider.replaceLanguages) return 0;

  const chosen = chosenLanguages();
  let added = 0;
  for (const item of languages) {
    const key = item.name;
    if (provider.languages[key]) continue;
    provider.languages[key] = {
      label: item.name,
      // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- an empty stored font means none chosen
      font: chosen[key]?.font || provider.defaultFont,
      rng: chosen[key]?.rng ?? "default",
    };
    added++;
  }
  if (added) {
    provider.loadLanguages?.();
    provider.reloadLanguages?.();
  }
  return added;
}

/**
 * Wire the bridge. Silent and inert in a world without Polyglot — the hook
 * simply never fires.
 */
export function installPolyglotBridge() {
  Hooks.on(PROVIDER_READY, () => {
    void publishWorldLanguages().then((added) => {
      if (added) console.info(`${MODULE_ID} | told Polyglot about ${added} imported language(s)`);
    });
  });

  // Reached without a reload for a mid-session import. Adding only — see
  // docs/lib/DECISIONS.md, "The same day — telling Polyglot what the world
  // imported".
  Hooks.on("createItem", (item) => {
    if (item.type === "language" && !item.parent) void publishWorldLanguages();
  });
}
