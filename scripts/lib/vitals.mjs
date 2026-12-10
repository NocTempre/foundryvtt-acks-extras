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
import { ensure, optTable } from "./tables.mjs";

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

/**
 * What `tools/validate-producers.mjs` reads as the writer of the Judge's table:
 * the Homeland languages form (`character-sheet/homeland-languages.mjs`) sets it
 * at override priority, and no import produces it. It is declared beside its
 * reader because the form's module needs Foundry to load. Its rows are keyed by
 * the world's culture ids, so no static list can name them.
 */
export const PRODUCES = Object.freeze({ [PEOPLE_DOC]: { [HOMELAND_LANGUAGES_TABLE]: null } });

/**
 * Loads the two tables a homeland reference reads (the culture rows and the
 * Judge's homeland languages), so `homelandLanguageRef` and its helpers answer
 * from them and not from a table still loading. A surface or a writer awaits it
 * before it reads a reference. Never rejects.
 * @returns {Promise<void>}
 */
export const ensureHomelandTables = () => ensure(PEOPLE_DOC, [CULTURES_TABLE, HOMELAND_LANGUAGES_TABLE]);

const text =(value) => (typeof value === "string" ? value.trim() : "");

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
  const judged = judgedHomelandLanguages();
  if (Object.hasOwn(judged, culture)) {
    const entry = judged[culture].trim();
    return entry ? { culture, entry, key: "", from: "judge" } : null;
  }
  const key = importedLanguageKey(culture);
  return key ? { culture, entry: "", key, from: "import" } : null;
}

/**
 * The Judge's own entries of the `people.homelandLanguages` table, `{cultureId:
 * "uuid:…" | ""}`, with every entry that is not text left out. An empty object
 * where the Judge has set none.
 * @returns {Object<string, string>}
 */
export function judgedHomelandLanguages() {
  const table = optTable(PEOPLE_DOC, HOMELAND_LANGUAGES_TABLE);
  if (!table || typeof table !== "object") return {};
  return Object.fromEntries(Object.entries(table).filter(([, entry]) => typeof entry === "string"));
}

/**
 * The key of the language-tree row the import pairs a people with: the
 * `languageKey` of that culture row of `people.cultures`, or the empty string
 * where the people is unpaired or nothing is imported. Read apart from the
 * Judge's entries, so a form can show what the import says under an override.
 * @param {string} culture a culture row's id
 * @returns {string}
 */
export function importedLanguageKey(culture) {
  return text(optTable(PEOPLE_DOC, CULTURES_TABLE)?.list?.[culture]?.languageKey);
}
