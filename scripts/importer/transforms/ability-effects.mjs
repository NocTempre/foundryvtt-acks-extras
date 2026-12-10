/**
 * Stage 2 transform: the abilities whose effect specs are all declarations
 * (`effects-origin.mjs` `declaresOnly`), from the staging records the ability
 * press puts for each (`ability-press.mjs` `pressAbility`). It reads records
 * only: it opens no book and matches no word.
 *
 * An entry that carries only reader rows (`reads.<feature>.<what>`,
 * `docs/lib/API.md`) extracts nothing, so the press reads its page with the
 * vocabulary scan and this transform lays the entry's reader rows after the
 * scanned ones. `abilityDocument` builds the ability item's data as
 * `importing/abilities.mjs` `bindAbility` does for any other entry; its `effects`
 * and its origin are the only differences. `ENTRIES` is the one list that keeps a
 * reader-only entry from losing its scan: an entry that declares only and is not
 * listed is refused by `tools/importer/test-cookbook-coherence.mjs`.
 */
import { MODULE_ID } from "../constants.mjs";
import { entryText } from "../prose.mjs";
import { printedNameOf } from "../printed-name.mjs";
import { declarationsOf, effectsOriginOf } from "../effects-origin.mjs";
import { ABILITY_CATEGORIES } from "../../lib/vocab.mjs";
import { limitRowsFor } from "../../equipment/armour-limits.mjs";
import { abilityIcon } from "../importing/abilities.mjs";
import { abilityEntries, stampForEntry } from "../importing/state.mjs";

/** The cookbook ids this transform stands for: the abilities whose effect specs are all declarations. */
export const ENTRIES = new Set([
  "def.prof.alchemy",
  "def.prof.animalHusbandry",
  "def.prof.arcaneDabbling",
  "def.prof.artCraft",
  "def.prof.driving",
  "def.prof.dungeonbashingExpertise",
  "def.prof.labor",
  "def.prof.landSurveying",
  "def.prof.loremastery",
  "def.prof.magicalEngineering",
  "def.prof.manualOfArms",
  "def.prof.mapping",
  "def.prof.mountedCombat",
  "def.prof.navigation",
  "def.prof.performance",
  "def.prof.profession",
  "def.prof.riding",
  "def.prof.seafaring",
  "def.prof.sensingPower",
  "def.prof.survival",
  "def.prof.tracking",
  "def.power.friendsOfBirdsAndBeasts",
  "def.power.avoidGettingLost",
  "def.power.closeFriendOfBirdsAndBeasts",
  "def.power.friendOfBirdsAndBeasts",
  "def.power.fungalFriendship",
  "def.power.hardToKill",
  "def.power.infravision",
  "def.power.lightlessVision",
  "def.power.supernaturalResilience",
  "def.power.pathfinding",
  "def.power.bribery",
  "def.power.savageResilience",
  "def.power.arcaneDabbling",
  "def.power.loremastery",
]);

/** The flag an ability carries when it buys tongues: how many (read by `classes/languages.mjs`). */
const LANGUAGE_GRANT_FLAG = "languageGrant";

/**
 * The executed node a row's records stand for, in the shape the binders read
 * (`{book, page, fields}`).
 * @param {{entry: string, field: string, value: *, in: {book: string|null, page: number|null}}[]} records
 * @param {string} id
 * @returns {{book: string|null, page: number|null, fields: object}}
 */
function abilityNode(records, id) {
  const mine = (records ?? []).filter((r) => r.entry === id);
  return { book: mine[0]?.in?.book ?? null, page: mine[0]?.in?.page ?? null, fields: Object.fromEntries(mine.map((r) => [r.field, r.value])) };
}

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
 * One listed ability's item data: what `bindAbility` builds, with the effects
 * the page scan read first and the entry's declarations after them.
 *
 * @param {object} entry the cookbook entry
 * @param {{entry: string, field: string, value: *, in: object}[]} records the press's records for `id`
 * @param {string} id
 * @param {{conversionStatus?: string, conversionFrom?: string, ladders?: object}} [opts] as `bindAbility`'s
 * @returns {object} the item's creation data
 */
export function abilityDocument(entry, records, id, opts = {}) {
  const node = abilityNode(records, id);
  const meta = entry.meta ?? {};
  const cite = entry.cite ?? "";
  const aliasEffects = meta.notStacksWith?.length
    ? [{ type: "capability", ref: entry.aliasOf ?? meta.notStacksWith[0], notStacksWith: meta.notStacksWith }]
    : [];
  const extras = {
    category: abilityCategory(meta.category),
    general: !!meta.general,
    repeatable: !!meta.repeatable,
    deprecated: !!meta.deprecated,
    ...(meta.replacedBy ? { replacedBy: meta.replacedBy } : {}),
    ...(node.fields.powerValue != null
      ? { powerValue: node.fields.powerValue }
      : meta.powerValue != null
        ? { powerValue: meta.powerValue }
        : {}),
    ...(meta.requires ? { requires: meta.requires } : {}),
    ...(entry.aliasOf ? { aliasOf: entry.aliasOf } : {}),
    ...(meta.provides?.length ? { provides: meta.provides } : {}),
    unaudited: !entry.audited,
    effectsFrom: effectsOriginOf(entry),
    ...(opts.conversionStatus ? { conversionStatus: opts.conversionStatus } : {}),
    ...(opts.conversionFrom ? { conversionFrom: opts.conversionFrom } : {}),
    effects: [...aliasEffects, ...(node.fields.effects ?? []), ...declarationsOf(entry), ...limitRowsFor(entry.name, id)],
    ...(node.fields.defenses ? { defenses: node.fields.defenses } : {}),
  };
  const fromLadders = (entry.fields?.rolls?.specs ?? []).filter((sp) => sp?.fromLadders);
  const borrowed = [];
  for (const sp of fromLadders) {
    for (const ladder of opts.ladders?.[sp.key ?? "ladders"] ?? []) {
      borrowed.push({
        key: `${sp.key ?? "t"}${ladder.key.replace(/[^A-Za-z0-9]/g, "")}`,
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
