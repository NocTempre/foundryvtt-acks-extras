// @ts-check
/**
 * The features that act on an actor holding an ability, and how each knows the
 * ability: the marker row it reads (`{type: "capability", key: "reads.<feature>.<what>"}`,
 * `docs/lib/API.md`), the capability it asks for, and the names a hand-made
 * ability carries. An imported ability has its rows from its book.
 */
import { answersTo } from "./capabilities.mjs";
import { MODULE_ID } from "./constants.mjs";
import { isRecord, rowsOf } from "./sheet-rows.mjs";
import { makeLoc } from "./util.mjs";

const READER_PREFIX = "ACKS-LIB.reader";
const loc = makeLoc(READER_PREFIX);

/** What a marker row's key opens with. */
const KEY_HEAD = "reads.";

/** @typedef {import("./capabilities.mjs").AbilityItem} AbilityItem */
/** @typedef {{token: string | null, name: RegExp}} Known a capability a reader asks for, or null where it goes by name alone, and the names that stand for it */
/** @typedef {{key: string, tokens: string[]}} Missing a marker row an ability lacks, and the capabilities its name stands for that it does not provide */

/**
 * The names a reader takes for one ability: the name alone, "Name (…)" or "Name: …".
 * @param {string} name
 * @param {string} token
 * @returns {Known}
 */
const called = (name, token) => ({ token, name: new RegExp(`^\\s*${name.replaceAll(/[\s-]+/gu, "[\\s-]+")}\\s*(?:$|[(:])`, "iu") });

const RIDING = called("Riding", "kw:riding");
const MOUNTED = called("Mounted Combat", "kw:mountedcombat");
const NAVIGATION = Object.freeze({ token: "kw:navigation", name: /navigation/iu });
const PATHFINDING = Object.freeze({ token: "kw:pathfinding", name: /pathfinding/iu });
const BRIBERY = called("Bribery", "kw:bribery");
const CRAFT = Object.freeze({ token: "kw:artcraft", name: /^(?:art\s*\/\s*craft|art|craft)\s*(?:$|[(:])/iu });
const BEASTS = Object.freeze({ token: "kw:beastfriendship", name: /^beast\s*friendship/iu });

/** Each marker's key without its opening, and what its reader goes by. */
const READERS = /** @type {Readonly<Record<string, readonly Known[]>>} */ (Object.freeze({
  "equipment.craftExamine": [CRAFT],
  "equipment.doors": [{ token: null, name: /^dungeon\s*-?bash|^bashing/iu }],
  "equipment.mounted": [RIDING, MOUNTED],
  "formation.endurance": [{ token: "kw:endurance", name: /^endurance\b/iu }],
  "formation.labor": [{ token: "kw:labor", name: /\blabou?r\b/iu }],
  "formation.landSurveying": [{ token: "kw:landsurveying", name: /land\s*surveying/iu }],
  "formation.mapping": [{ token: "kw:mapping", name: /mapping/iu }],
  "formation.navigation": [NAVIGATION, PATHFINDING],
  "formation.survival": [{ token: "kw:survival", name: /survival/iu }],
  "formation.tracking": [{ token: "kw:tracking", name: /tracking/iu }],
  "formation.wakefulness": [{ token: "kw:wakefulness", name: /^wakefulness$/iu }],
  "formation.weatherToll": [{ token: "kw:savageresilience", name: /savage resilience/iu }],
  "henchmen.bribery": [BRIBERY],
  "henchmen.recruitKinds": [
    { token: null, name: /^beast friendship|^close friend of birds|^friends? of birds? and beasts?/iu },
    { token: null, name: /^fungal friendship/iu },
  ],
  "henchmen.troopTraining": [called("Manual of Arms", "kw:manualofarms"), RIDING, MOUNTED],
  "influence.reaction": [
    { token: "kw:diplomacy", name: /^diplomacy$/iu },
    { token: "kw:intimidation", name: /^intimidat/iu },
    { token: "kw:seduction", name: /^seduction$/iu },
    { token: "kw:mysticaura", name: /^mystic\s*aura$/iu },
    { token: "kw:performance", name: /^performance\b/iu },
    { token: "kw:art", name: /^art\b/iu },
    BEASTS,
    { token: "kw:animalhusbandry", name: /^animal\s*husbandry/iu },
    { token: "kw:folkways", name: /^folkways/iu },
    BRIBERY,
  ],
  "lib.ambush": [{ token: "kw:sniping", name: /^sniping$/iu }],
  "lib.perception": [{ token: "kw:hiding", name: /^hid(?:e|ing)\b/iu }],
  "lib.senses": [
    { token: "kw:shadowysenses", name: /shadowy\s*sense/iu },
    { token: "kw:lightlessvision", name: /lightless\s*vision|infravision|darkvision|dark\s*sight/iu },
  ],
  "magic.declaration": [{ token: "kw:unflappablecasting", name: /^unflappable casting$/iu }],
  "markets.bargaining": [called("Bargaining", "kw:bargaining"), called("Expert Bargaining", "kw:bargaining"), called("Expert Bargainer", "kw:bargaining")],
  "markets.identify": [
    called("Alchemy", "kw:alchemy"),
    called("Arcane Dabbling", "kw:arcanedabbling"),
    called("Loremastery", "kw:loremastery"),
    called("Magical Engineering", "kw:magicalengineering"),
  ],
  "markets.ventures": [CRAFT, called("Profession", "kw:profession")],
  "sceneSearch.sensingPower": [{ token: "kw:sensingpower", name: /^sensing power/iu }],
  "vehicles.crew": [called("Driving", "kw:driving"), called("Seafaring", "kw:seafaring"), NAVIGATION, PATHFINDING],
}));

/**
 * What reads a marker, as the note an imported marker row carries.
 * @param {string} key a marker's whole key
 * @returns {string}
 */
export const readerNote = (key) => loc(key.slice(KEY_HEAD.length));

/** @returns {Record<string, string>} every marker's key with its reader in words, for a list to pick from */
export const readerChoices = () => Object.fromEntries(Object.keys(READERS).map((what) => [`${KEY_HEAD}${what}`, loc(what)]));

/**
 * The markers an ability's capability or name calls for and its rows do not hold.
 * @param {AbilityItem} item
 * @returns {Missing[]}
 */
export function missingReaders(item) {
  const extras = item.getFlag?.(MODULE_ID, "extras");
  const rows = isRecord(extras) ? rowsOf(extras["effects"]).filter(isRecord) : [];
  const held = new Set(rows.filter((row) => row["type"] === "capability").map((row) => row["key"]));
  /** @type {Missing[]} */
  const out = [];
  for (const [what, known] of Object.entries(READERS)) {
    const key = `${KEY_HEAD}${what}`;
    const met = held.has(key) ? [] : known.filter(({ token, name }) => answersTo(item, token, name));
    if (met.length === 0) continue;
    out.push({ key, tokens: met.flatMap(({ token }) => (token === null || answersTo(item, token) ? [] : [token])) });
  }
  return out;
}
