// @ts-check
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
 * Pure reads of the plain flag object and of the people tables through
 * `tables.mjs`, Foundry-free. Nothing here supplies a default: a blank vital is
 * blank, and the caller keeps its own fallback.
 *
 * A reader that draws never reads the people tables: it reads the homeland as
 * the actor stores it (`homelandFigureOf`), which an entry of the character
 * sheet's `homeland` set computes from them (`character-sheet/homeland-figure.mjs`).
 * `peopleRows`, `homelandLanguageRef`, `judgedHomelandLanguages`,
 * `importedLanguageKey` and `peopleOrigin` are the table reads, for that entry
 * and for a window that loaded the set as it opened.
 */
import { MODULE_ID } from "./constants.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { optOrigin, optTable } from "./tables.mjs";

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
 * the Homeland languages form (`character-sheet/homeland-languages.mjs`) writes it
 * into the rules compendium (`setTable`), and no import produces it. It is declared beside its
 * reader because the form's module needs Foundry to load. Its rows are keyed by
 * the world's culture ids, so no static list can name them.
 * @public
 */
export const PRODUCES = Object.freeze({ [PEOPLE_DOC]: { [HOMELAND_LANGUAGES_TABLE]: null } });

/**
 * The key under the module's flags where a character's homeland is stored as
 * the sheet draws it (`homelandFigureOf`). The same key on a language ITEM
 * (`classes/languages.mjs` `HOMELAND_FLAG`) is the id of the people the item was
 * filled for; the two live on different document types.
 */
export const HOMELAND_FIGURE_FLAG = "homeland";

/** @type {Readonly<Record<"override"|"imported"|"missing", "judge"|"import"|"">>} */
const ORIGIN_OF_STATE = Object.freeze({ override: "judge", imported: "import", missing: "" });

/**
 * What these reads need of an actor: its flags, which a plain object or no actor at all may lack.
 * @typedef {{flags?: object} | null | undefined} FlagBearer
 */

/**
 * @param {unknown} value
 * @returns {string}
 */
const text = (value) => (typeof value === "string" ? value.trim() : "");

/**
 * @param {unknown} value
 * @returns {Record<string, unknown>} the value where it is a plain object, else an empty one
 */
const recordOf = (value) => (isRecord(value) ? value : {});

/**
 * One of the module's flags on an actor, as stored.
 * @param {FlagBearer} actor
 * @param {string} key
 * @returns {unknown}
 */
function moduleFlag(actor, key) {
  return recordOf(recordOf(actor?.flags)[MODULE_ID])[key];
}

/**
 * An actor's stored vitals, cleaned: `{homeland: {culture, place}, size, stone,
 * height, race}`. A blank text is the empty string, `stone` is a number above
 * nothing or null, and `race` is a lowercase key. An actor with no vitals reads
 * all blank.
 * @param {FlagBearer} actor
 * @returns {{homeland: {culture: string, place: string}, size: string, stone: number | null, height: string, race: string}}
 */
export function vitalsOf(actor) {
  const raw = recordOf(moduleFlag(actor, VITALS_FLAG));
  const rawStone = raw["stone"];
  const stone = rawStone === null || rawStone === undefined || rawStone === "" ? NaN : Number(rawStone);
  const homeland = recordOf(raw["homeland"]);
  return {
    homeland: { culture: text(homeland["culture"]), place: text(homeland["place"]) },
    size: text(raw["size"]),
    stone: Number.isFinite(stone) && stone > 0 ? stone : null,
    height: text(raw["height"]),
    race: text(raw["race"]).toLowerCase(),
  };
}

/**
 * Where an actor is from, `{culture, place}`, each the empty string where
 * unstated. The vitals' own culture wins; a hireling with none stated reads the
 * culture its hiring rolled (its record's identity), so no stored data moves.
 * @param {FlagBearer} actor
 * @returns {{culture: string, place: string}}
 */
export function homelandOf(actor) {
  const { homeland } = vitalsOf(actor);
  const rolled = text(recordOf(recordOf(moduleFlag(actor, HIRELING_RECORD))["identity"])["culture"]);
  return { culture: homeland.culture || rolled, place: homeland.place };
}

/**
 * A character's homeland as the actor stores it, which every drawing reads in
 * place of the people tables: `{culture, label, language, origin, cite}`.
 * `label` is the people's name as the import wrote it ("" where it was not read),
 * `language` the paired language's reference `{entry, key, from}` of
 * `homelandLanguageRef` or null, `origin` whether the cultures table is the
 * Judge's (`"judge"`), the import's (`"import"`) or not read (`""`), and `cite`
 * the page it was read from (null for a Judge's). Null where the actor stores
 * none or the stored figure is for another people than the vitals state now (a
 * write that did not reach the figure's entries), so a stale label is never drawn.
 * @param {FlagBearer} actor
 * @returns {{culture: string, label: string, language: {entry: string, key: string, from: "judge"|"import"}|null, origin: "judge"|"import"|"", cite: string|null}|null}
 */
export function homelandFigureOf(actor) {
  const stored = moduleFlag(actor, HOMELAND_FIGURE_FLAG);
  if (!isRecord(stored)) return null;
  const culture = text(stored["culture"]);
  if (!culture || culture !== homelandOf(actor).culture) return null;
  const tongue = recordOf(stored["language"]);
  const entry = text(tongue["entry"]);
  const key = text(tongue["key"]);
  const origin = stored["origin"];
  return {
    culture,
    label: text(stored["label"]),
    language: entry || key ? { entry, key, from: tongue["from"] === "judge" ? "judge" : "import" } : null,
    origin: origin === "judge" || origin === "import" ? origin : "",
    cite: text(stored["cite"]) || null,
  };
}

/**
 * The peoples the world imported as `[{id, label}]`, each labelled with its
 * imported row's name; empty where nothing is imported. A table read: inside an
 * entry or a window that loaded the `homeland` set.
 */
export function peopleRows() {
  const list = recordOf(optTable(PEOPLE_DOC, CULTURES_TABLE))["list"];
  if (!isRecord(list)) return [];
  return Object.entries(list).flatMap(([id, row]) => {
    if (!isRecord(row)) return [];
    const label = row["label"];
    return [{ id, label: typeof label === "string" || typeof label === "number" ? String(label) : id }];
  });
}

/**
 * Where the culture rows come from: `{origin, cite}`, `origin` `"judge"` where
 * a Judge's layer holds them, `"import"` with the page they were read from, and
 * `""` with nothing read. A table read, as `peopleRows` is.
 * @returns {{origin: "judge"|"import"|"", cite: string|null}}
 */
export function peopleOrigin() {
  const { state, cite } = optOrigin(PEOPLE_DOC, CULTURES_TABLE);
  return { origin: ORIGIN_OF_STATE[state], cite };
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
 * null. A table read, as `peopleRows` is; what a sheet draws is the stored
 * `homelandFigureOf(actor).language`.
 * @param {Actor} actor
 * @returns {{culture: string, entry: string, key: string, from: "judge"|"import"}|null}
 */
export function homelandLanguageRef(actor) {
  const { culture } = homelandOf(actor);
  if (!culture) return null;
  const judged = judgedHomelandLanguages();
  if (Object.hasOwn(judged, culture)) {
    const entry = (judged[culture] ?? "").trim();
    return entry ? { culture, entry, key: "", from: "judge" } : null;
  }
  const key = importedLanguageKey(culture);
  return key ? { culture, entry: "", key, from: "import" } : null;
}

/**
 * The Judge's own entries of the `people.homelandLanguages` table, `{cultureId:
 * "uuid:…" | ""}`, with every entry that is neither text nor a row left out. A
 * row is `{language, none}`: `none` true answers `""`, a text `language` answers
 * itself. An empty object where the Judge has set none.
 * @returns {Record<string, string>}
 */
export function judgedHomelandLanguages() {
  const table = optTable(PEOPLE_DOC, HOMELAND_LANGUAGES_TABLE);
  if (!isRecord(table)) return {};
  /** @type {Record<string, string>} */
  const judged = {};
  for (const [culture, entry] of Object.entries(table)) {
    if (typeof entry === "string") judged[culture] = entry;
    else if (isRecord(entry) && entry["none"] === true) judged[culture] = "";
    else if (isRecord(entry) && typeof entry["language"] === "string") judged[culture] = entry["language"];
  }
  return judged;
}

/**
 * The table JSON of the Judge's entries as the `people.homelandLanguages` codec stores it: a text entry is a row's `language`, and `""` ("this people has none") is the row's `none`, since a blank cell reads as absent.
 * @param {Record<string, string>} entries `{cultureId: "uuid:…" | ""}`
 * @returns {Record<string, {language: string | null, none: boolean}>}
 */
export const homelandLanguageTable = (entries) =>
  Object.fromEntries(Object.entries(entries).map(([culture, entry]) => [culture, entry === "" ? { language: null, none: true } : { language: entry, none: false }]));

/**
 * The key of the language-tree row the import pairs a people with: the
 * `languageKey` of that culture row of `people.cultures`, or the empty string
 * where the people is unpaired or nothing is imported. Read apart from the
 * Judge's entries, so a form can show what the import says under an override.
 * @param {string} culture a culture row's id
 * @returns {string}
 */
export function importedLanguageKey(culture) {
  const list = recordOf(recordOf(optTable(PEOPLE_DOC, CULTURES_TABLE))["list"]);
  return text(recordOf(list[culture])["languageKey"]);
}
