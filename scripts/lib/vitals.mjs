/**
 * A character's vitals: where they are from, what size they are, what they
 * weigh, how tall they stand and what race they state (RR ch. 1, Homeland and
 * Size & Weight), stored on the actor under `flags["acks-extras"].vitals` as
 * `{homeland: {culture, place}, size, stone, height, race}`. `culture` is the id
 * of a row of the imported `people.cultures` table and `place` is free text;
 * `size` is a size category key, `stone` the body's weight in stone, `height`
 * free text and `race` a race key. Every field is optional and blank when
 * unstated.
 *
 * Pure reads of the plain flag object and, for a homeland's language, of the
 * people tables through `tables.mjs`, Foundry-free. Nothing here supplies a
 * default: a blank vital is blank, and the caller keeps its own fallback.
 */
import { MODULE_ID } from "./constants.mjs";
import { optTable } from "./tables.mjs";

/** The key under the module's flags where a character's vitals are stored. */
export const VITALS_FLAG = "vitals";

/**
 * The key a hireling's record sits under, and where its identity states the
 * culture the hireling was rolled in. The henchmen feature owns the record;
 * lib reads the stored object as `actor-read.mjs` reads the monster stat block.
 */
const HIRELING_RECORD = "record";

/** The people document, its culture rows and the Judge's table of homeland languages. */
const PEOPLE_DOC = "people";
const CULTURES_TABLE = "cultures";
const HOMELAND_LANGUAGES_TABLE = "homelandLanguages";

const text = (value) => (typeof value === "string" ? value.trim() : "");

/**
 * An actor's stored vitals, cleaned: `{homeland: {culture, place}, size, stone,
 * height, race}`. A blank text is the empty string, `stone` is a number above
 * nothing or null, and `race` is a lowercase key. An actor with no vitals reads
 * all blank.
 */
export function vitalsOf(actor) {
  const stored = actor?.flags?.[MODULE_ID]?.[VITALS_FLAG];
  const raw = stored && typeof stored === "object" ? stored : {};
  const stone = raw.stone === null || raw.stone === undefined || raw.stone === "" ? NaN : Number(raw.stone);
  return {
    homeland: { culture: text(raw.homeland?.culture), place: text(raw.homeland?.place) },
    size: text(raw.size),
    stone: Number.isFinite(stone) && stone > 0 ? stone : null,
    height: text(raw.height),
    race: text(raw.race).toLowerCase(),
  };
}

/**
 * Where an actor is from, `{culture, place}`, each the empty string where
 * unstated. The vitals' own culture wins; a hireling with none stated reads the
 * culture its hiring rolled (its record's identity), so no stored data moves.
 */
export function homelandOf(actor) {
  const { homeland } = vitalsOf(actor);
  const rolled = text(actor?.flags?.[MODULE_ID]?.[HIRELING_RECORD]?.identity?.culture);
  return { culture: homeland.culture || rolled, place: homeland.place };
}

/**
 * The language a character's homeland people speaks, as the reference that
 * names it, or null where none is stated: `{culture, entry, key, from}`.
 * `culture` is the homeland's id (`homelandOf`). A Judge's entry in the
 * `people.homelandLanguages` table (culture id to a `uuid:` reference, `""`
 * for "this people has none") wins and comes back as `entry` with
 * `from: "judge"`; otherwise the imported culture row's `languageKey` comes
 * back as `key`, the `printKey` of the language-tree row it is paired with,
 * with `from: "import"`. Never a name: a caller resolves the reference to a
 * document and writes nothing where it resolves to none. A blank homeland, an
 * unpaired people, a Judge's `""` and a world with nothing imported all read
 * null.
 * @param {Actor} actor
 * @returns {{culture: string, entry: string, key: string, from: "judge"|"import"}|null}
 */
export function homelandLanguageRef(actor) {
  const { culture } = homelandOf(actor);
  if (!culture) return null;
  const judged = optTable(PEOPLE_DOC, HOMELAND_LANGUAGES_TABLE);
  if (judged && typeof judged === "object" && Object.hasOwn(judged, culture) && typeof judged[culture] === "string") {
    const entry = judged[culture].trim();
    return entry ? { culture, entry, key: "", from: "judge" } : null;
  }
  const key = text(optTable(PEOPLE_DOC, CULTURES_TABLE)?.list?.[culture]?.languageKey);
  return key ? { culture, entry: "", key, from: "import" } : null;
}
