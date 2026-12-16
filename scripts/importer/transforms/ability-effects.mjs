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
import { printedNameOf } from "../printed-name.mjs";
import { declarationsOf, declaresOnly, effectsOriginOf } from "../effects-origin.mjs";
import { ABILITY_CATEGORIES } from "../../lib/vocab.mjs";
import { limitRowsFor } from "../../equipment/armour-limits.mjs";
import { abilityIcon } from "../importing/abilities.mjs";
import { abilityEntries, stampForEntry, cookbookEntry, bookOf } from "../importing/state.mjs";
import { nodeOfRecords } from "./records.mjs";

/** The books whose abilities this transform stands for, by book id. */
export const BOOKS = Object.freeze({ ax2: true, axc: true, bta: true, cat: true, dtc: true, hfh: true, jj: true, rr: true });

/** Whether the entry `id` belongs to a book listed in `BOOKS`. */
export const serves = (id) => BOOKS[bookOf(cookbookEntry(id))] === true;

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
