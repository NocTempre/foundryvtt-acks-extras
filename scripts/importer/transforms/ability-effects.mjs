/**
 * Stage 2 transform: every ability's item data, from the staging records the
 * ability press puts for each (`ability-press.mjs` `pressAbility`, or
 * `unreadAbility` where no page is read). It reads records only: it opens no
 * book and reads no page.
 *
 * `abilityDocument` builds the ability item's data from the entry's metadata and
 * the records' effects, defenses, rolls, values and prose. An entry that carries
 * only reader rows (`reads.<feature>.<what>`, `docs/lib/API.md`) extracts
 * nothing, so the press reads its page with the vocabulary scan and the
 * transform lays the entry's reader rows after the scanned ones; any other
 * entry's rows are the records' alone.
 */
import { MODULE_ID } from "../constants.mjs";
import { entryText } from "../prose.mjs";
import { noteBlank } from "../blank-reads.mjs";
import { printedNameOf } from "../printed-name.mjs";
import { declarationsOf, declaresOnly, effectsOriginOf } from "../effects-origin.mjs";
import { ABILITY_CATEGORIES } from "../../lib/vocab.mjs";
import { cookbookId } from "../../lib/library.mjs";
import { limitRowsFor, withImportedLimit } from "../../equipment/armour-limits.mjs";
import { REGISTER_ORIGIN } from "../../lib/magic-vocab.mjs";
import { asRead } from "../held-edits.mjs";
import { mergeRowsByOrigin } from "../refresh.mjs";
import { abilityIcon } from "../importing/abilities.mjs";
import { abilityEntries, stampForEntry, cookbookEntry, bookOf } from "../importing/state.mjs";
import { namesakeAbility } from "../../lib/namesake-ability.mjs";
import { nodeOfRecords } from "./records.mjs";

/** The books whose abilities this transform stands for, by book id. */
export const BOOKS = Object.freeze({ ax2: true, axc: true, bta: true, cat: true, dtc: true, hfh: true, jj: true, rr: true });

/** Whether the entry `id` belongs to a book listed in `BOOKS`. */
export const serves = (id) => BOOKS[bookOf(cookbookEntry(id))] === true;

/** The abilities whose whole content is their page's text (AX2 pp. 164-167, 173; RR pp. 73-74): one built without it is noted. */
const WRITE_UPS = new Set([
  "def.power.ax2PartialCorruption", "def.power.ax2ModerateCorruption", "def.power.ax2DeepCorruption", "def.power.ax2TotalCorruption",
  "def.power.ax2Cult1", "def.power.ax2Cult2", "def.power.ax2Cult3", "def.power.ax2Cult4", "def.power.ax2Cult5",
  "def.power.ax2CollegeArtifice",
  "def.power.conjureHellion", "def.power.speakWithDead", "def.power.skinchange",
]);

/** A warlock's corrupting weaknesses (RR pp. 74-75): every cost is read from the page, so one built without its text costs its bearer nothing, and is noted. */
const WEAKNESSES = new Set([
  "def.drawback.disfigured", "def.drawback.distrusted", "def.drawback.enervated", "def.drawback.frighteningToBeasts", "def.drawback.haunted",
  "def.drawback.mad", "def.drawback.mutated", "def.drawback.nocturnal", "def.drawback.obsessed", "def.drawback.sleepless",
]);

/** The flag an ability carries when it buys tongues: how many (read by `classes/languages.mjs`). */
const LANGUAGE_GRANT_FLAG = "languageGrant";

/** A capability token ("kw:<name>") → the name of the ability it stands for, else the bare token; for the system's requirements field. */
const capabilityLabel = (token) => {
  const bare = String(token).startsWith("kw:") ? String(token).slice(3) : String(token);
  for (const [id, e] of abilityEntries()) {
    if (id.split(".").slice(2).join("").toLowerCase() === bare) return e.name;
  }
  return bare;
};

/** `meta.category` as the ability model's constrained choice: the model's own default for a value it does not know. */
function abilityCategory(value) {
  if (!value) return "proficiency";
  if (!(value in ABILITY_CATEGORIES)) {
    console.warn(`${MODULE_ID} | "${value}" is not an ability category; storing "proficiency".`);
    return "proficiency";
  }
  return value;
}

/** The tongues the ability's own page says it buys, from the located `values`; null when none located. */
function languageGrantOf(node) {
  const found = (node?.fields?.values ?? []).find((v) => v?.field === LANGUAGE_GRANT_FLAG);
  const amount = Number(found?.amount);
  return Number.isInteger(amount) && amount > 0 ? amount : null;
}

/**
 * The update that carries a rebuilt ability's language grant onto a document
 * the world already holds: written only where the document holds none, and
 * never over a figure a Judge set, so a re-import neither unsets nor replaces one.
 *
 * @param {Item} doc   the document being refreshed
 * @param {object} built `abilityDocument`'s result
 * @returns {object} update keys to spread into the write; empty when nothing is to be filled
 */
export function languageGrantPatch(doc, built) {
  const read = built?.flags?.[MODULE_ID]?.[LANGUAGE_GRANT_FLAG];
  if (read == null || doc?.flags?.[MODULE_ID]?.[LANGUAGE_GRANT_FLAG] != null) return {};
  return { [`flags.${MODULE_ID}.${LANGUAGE_GRANT_FLAG}`]: read };
}

/**
 * The extras subkeys `abilityDocument` emits only when the definition carries
 * them, and `requires`, which it never emits and an update retracts from a
 * stored copy. An update must retract them explicitly (`unset()`): update()
 * merges nested objects and never deletes an absent key.
 */
export const ABILITY_EXTRAS_OPTIONAL = [
  "replacedBy",
  "powerValue",
  "requires",
  "aliasOf",
  "provides",
  "conversionStatus",
  "conversionFrom",
  "defenses",
];

/** @typedef {Record<string, unknown>} Row */
/** @typedef {Partial<Record<"effects" | "rolls" | "defenses" | "provides", Row[]>>} AbilityRows */

/** The extras that only file an ability or say which take of it this is: any path that adds one by name writes them. */
const FILING = new Set(["category", "general", "selections", "qty"]);

/** The core fields `holdsWork` passes over. */
const APART = new Set(["description", "favorite", "proficiencytype"]);

/** @type {(value: unknown) => boolean} */
const says = (value) => (value && typeof value === "object" ? Object.values(value).some(says) : Boolean(value));

/**
 * Whether anyone set more on an ability than its name and where it is filed: an active effect, a picture, a core field away from `namesakeAbility`'s, or an extra.
 * Its description and its star are not counted here.
 * @param {unknown} item
 * @param {unknown} extras its extras flag
 * @returns {boolean}
 */
export function holdsWork(item, extras) {
  const doc = /** @type {{img?: string, system?: object, effects?: {size: number}, constructor?: {getDefaultArtwork?: (data: object) => {img?: string}}}} */ (item);
  const blank = namesakeAbility("");
  /** @type {Record<string, unknown>} */
  const system = { ...doc.system };
  return (doc.effects?.size ?? 0) > 0
    || (says(doc.img) && ![blank.img, doc.constructor?.getDefaultArtwork?.({ type: blank.type }).img].includes(doc.img))
    || Object.entries(blank.system).some(([key, value]) => !APART.has(key) && says(system[key]) && system[key] !== value)
    || Object.entries(/** @type {object} */ (extras)).some(([key, value]) => !FILING.has(key) && says(value));
}

/**
 * What a row is about: its key, or its type and subject where it has none.
 * @param {Row} row
 * @returns {string}
 */
const subjectOf = (row) => JSON.stringify("key" in row && row["key"] !== "" ? [row["key"]] : [row["type"], row["target"], row["roll"]]);

/**
 * `held` merged with a fresh build's rows as `mergeRowsByOrigin` merges them.
 * An ability's rows carry no origin, so the import's are found: each row of
 * `known` answers for one held row, one that reads the same before one about
 * the same subject.
 * @param {Row[]} held
 * @param {Row[]} known the rows the import wrote
 * @param {Row[]} fresh
 * @returns {Row[]}
 */
function mergedRows(held, known, fresh) {
  const open = new Set(held);
  /** @type {(page: Row, same: (row: Row) => boolean) => boolean} */
  const answers = (page, same) => {
    const row = [...open].find(same);
    return row !== undefined && open.delete(row);
  };
  known.filter((page) => !answers(page, (row) => asRead(row, page) || asRead(page, row)))
    .forEach((page) => answers(page, (row) => subjectOf(row) === subjectOf(page)));
  const marked = held.map((row) => (open.has(row) ? row : { ...row, origin: REGISTER_ORIGIN }));
  return /** @type {Row[]} */ (mergeRowsByOrigin(marked, fresh).rows);
}

/**
 * The extras each library ability holds, by cookbook id, as copies a later write does not change.
 * @param {unknown} abilities `allAbilities`' rows
 * @returns {Map<string, AbilityRows>}
 */
export function libraryRows(abilities) {
  const rows = /** @type {{doc: Parameters<typeof cookbookId>[0], extras: AbilityRows, on: unknown}[]} */ (abilities);
  return new Map(rows.filter((row) => !row.on).map(({ doc, extras }) => [cookbookId(doc), foundry.utils.deepClone(extras)]));
}

/**
 * What an ability holds that a fresh build leaves as it is where the page does not state it, its pick among it: all but the optional extras, which the build itself writes or clears.
 * @param {unknown} extras
 * @returns {{flags: Record<string, {extras: Record<string, unknown>}>}}
 */
export const statedOver = (extras) => ({ flags: { [MODULE_ID]: { extras: Object.fromEntries(Object.entries(/** @type {object} */ (extras)).filter(([key]) => !ABILITY_EXTRAS_OPTIONAL.includes(key))) } } });

/**
 * Put the effects and throws a person added to an actor's copy among the ones a
 * fresh build of the ability carries.
 * @param {unknown} built `abilityDocument`'s item data, changed in place
 * @param {unknown} copy the copy's extras
 * @param {unknown} library the library item's extras before this update; the build's own where it held none
 * @returns {void}
 */
export function keepAddedRows(built, copy, library) {
  const fresh = /** @type {Record<string, {extras: {effects: Row[], rolls: Row[]}}>} */ (/** @type {{flags: unknown}} */ (built).flags)[MODULE_ID]?.extras;
  if (!fresh) return;
  const held = /** @type {AbilityRows} */ (copy);
  const known = /** @type {AbilityRows} */ (library ?? fresh);
  const effects = /** @type {Row[]} */ (withImportedLimit(held.effects ?? [], false));
  fresh.effects = mergedRows(effects, known.effects ?? [], fresh.effects);
  fresh.rolls = mergedRows(held.rolls ?? [], known.rolls ?? [], fresh.rolls);
}

/**
 * One ability's item data: the effects the page scan read first, and after them
 * the entry's declarations where its specs are all declarations (a mixed entry
 * carries its declarations in the effects it read).
 *
 * @param {object} entry the cookbook entry
 * @param {{entry: string, field: string, value: *, in: object}[]} records the press's records for `id`
 * @param {string} id
 * @param {{conversionStatus?: string, conversionFrom?: string, ladders?: object}} [opts] the status and name the reference arrived under, and the class ladders a borrowed throw reads
 * @returns {object} the item's creation data
 */
export function abilityDocument(entry, records, id, opts = {}) {
  const node = nodeOfRecords(records, id);
  const meta = entry.meta ?? {};
  const cite = entry.cite ?? "";
  if (WRITE_UPS.has(id) && !node.fields.description) noteBlank(id, "its text is not read, and it holds nothing else");
  if (WEAKNESSES.has(id) && !node.fields.description) noteBlank(id, "its text is not read, so what the weakness costs is blank");
  const aliasEffects = meta.notStacksWith?.length
    ? [{ type: "capability", ref: entry.aliasOf ?? meta.notStacksWith[0], notStacksWith: meta.notStacksWith }]
    : [];
  const extras = {
    category: abilityCategory(meta.category),
    general: Boolean(meta.general),
    repeatable: Boolean(meta.repeatable),
    deprecated: Boolean(meta.deprecated),
    ...(meta.replacedBy ? { replacedBy: meta.replacedBy } : {}),
    ...(node.fields.powerValue != null
      ? { powerValue: node.fields.powerValue }
      : meta.powerValue != null
        ? { powerValue: meta.powerValue }
        : {}),
    ...(entry.aliasOf ? { aliasOf: entry.aliasOf } : {}),
    ...(meta.provides?.length ? { provides: meta.provides } : {}),
    unaudited: !entry.audited,
    effectsFrom: effectsOriginOf(entry),
    ...(opts.conversionStatus ? { conversionStatus: opts.conversionStatus } : {}),
    ...(opts.conversionFrom ? { conversionFrom: opts.conversionFrom } : {}),
    effects: [...aliasEffects, ...(node.fields.effects ?? []), ...(declaresOnly(entry) ? declarationsOf(entry) : []), ...limitRowsFor(entry.name, id)],
    ...(node.fields.defenses ? { defenses: node.fields.defenses } : {}),
  };
  const fromLadders = (entry.fields?.rolls?.specs ?? []).filter((sp) => sp?.fromLadders);
  const borrowed = [];
  for (const sp of fromLadders) {
    for (const ladder of opts.ladders?.[sp.key ?? "ladders"] ?? []) {
      borrowed.push({
        key: `${sp.key ?? "t"}${ladder.key.replaceAll(/[^A-Z0-9]/gi, "")}`,
        label: ladder.label,
        formula: sp.formula ?? "1d20",
        rollType: sp.rollType ?? "above",
        scale: "level",
        target: {
          kind: "progression",
          as: sp.fromLadders.as,
          table: ladder.key,
          ...(sp.fromLadders.atLevelNum ? { atLevelNum: sp.fromLadders.atLevelNum } : {}),
          ...(sp.fromLadders.atLevelDen ? { atLevelDen: sp.fromLadders.atLevelDen } : {}),
          ...(sp.fromLadders.round ? { round: sp.fromLadders.round } : {}),
        },
      });
    }
  }
  const gate = extras.effects.filter((e) => e.type === "requires").flatMap((e) => e.refs ?? []);
  const thrown = extras.effects.filter((e) => e.type === "throw");
  extras.rolls = [
    ...borrowed,
    ...(node.fields.rolls?.length
      ? node.fields.rolls
      : thrown.map((t, i) => ({
          key: t.key || `throw${i + 1}`,
          label: t.forWhat || "",
          formula: t.roll || "1d20",
          rollType: t.rollType || "above",
          target: t.value ?? { kind: "flat", flat: 0 },
          scale: t.value?.on || "level",
          condition: t.condition || "",
        }))),
  ];
  const languageGrant = languageGrantOf(node);
  return {
    name: printedNameOf(node, entry.name),
    type: "ability",
    img: abilityIcon(entry),
    system: {
      description: entryText(node, id, cite),
      proficiencytype: meta.general ? "general" : "class",
      ...(gate.length ? { requirements: gate.map(capabilityLabel).join(", ").slice(0, 120) } : {}),
    },
    flags: {
      [MODULE_ID]: {
        cookbook: stampForEntry(entry, { id, cite }),
        minted: true,
        extras,
        ...(languageGrant ? { [LANGUAGE_GRANT_FLAG]: languageGrant } : {}),
      },
    },
  };
}
