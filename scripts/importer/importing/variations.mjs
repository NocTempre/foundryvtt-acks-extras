/**
 * Importing runtime: variations, traps, spells and merchandise.
 * The facade ../importing.mjs re-exports what the rest of the module imports by name.
 */
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { bookText, entryText } from "../prose.mjs";
import { REPAIR, repairWrite, countRepair, writeAsImport } from "../refresh.mjs";
import { noteBlank } from "../blank-reads.mjs";
import { readLeaves } from "../held-edits.mjs";
import { BOOKS } from "../books.mjs";
import { VARIATION_ITEM_TYPE } from "../../equipment/constants.mjs";
import { MERCHANDISE_TYPE } from "../../markets/constants.mjs";
import { DEMAND_AGE_HEADERS_SETTING } from "../../markets/merchandise-keys.mjs";
import { planMerchandise, bindMerchandiseRow, planDemand, describeUnmapped } from "../merchandise-binding.mjs";
import { TRAP_ITEM_TYPE } from "../../formation/constants.mjs";
// The spell DataModel is not imported: this file loads under plain Node, and the
// model needs `foundry`. The bind writes the plain shape `spellFromStat` returns.
import { SPELL_TYPE, FLAG_SPELL } from "../../magic/constants.mjs";
import { REGISTER_ORIGIN } from "../../lib/magic-vocab.mjs";
import { getPath } from "../../lib/dotted-path.mjs";
import { rowsOf } from "../../lib/sheet-rows.mjs";
import { parseStatBlock, parseDurationLine, spellFromStat, reversedNameFrom, coreFieldsFrom } from "../../magic/spell-logic.mjs";
import {
  stampForEntry, cookbookEntry, bookOf, merchandiseEntries, SIXTHS_PER_STONE, variationEntries, trapEntries,
  spellEntries,
} from "./state.mjs";
import { counted } from "../progress.mjs";
import { passedOver } from "./read.mjs";
import { importEntries, importEntry, repairFromPress, listed, pressedNode, wanted } from "./entry-import.mjs";
import * as variationRecords from "../transforms/variation-records.mjs";
import * as trapRecords from "../transforms/trap-records.mjs";
import { statedSpellOf } from "../transforms/listed-spells.mjs";
import { bindPrintedBuild, builtByHand } from "../transforms/printed-builds.mjs";
import * as spellRecords from "../transforms/spell-records.mjs";
import * as merchandiseRecords from "../transforms/merchandise-records.mjs";
import { createDoc, itemBatch, claimImport, importedItem, importedActor, importedDocs, ensureItemFolder } from "./target.mjs";
import { normalizeRef } from "../../lib/summons-logic.mjs";
import { variantByStamp } from "../../lib/template-variants.mjs";
import { notifyFault, notifyGuidance } from "../../lib/notify.mjs";
import { importNotice, notice, said, tallied } from "../notice.mjs";

/* -------------------------------------------- */
/*  Merchandise (kind.merchandise → acks-extras.merchandise) */
/* -------------------------------------------- */

/** The merchandise and demand tables' spec for `pressedNode`: the transform's list of ids and its fold of a press. */
const MERCHANDISE_SPEC = Object.freeze({
  label: "merchandise",
  noun: "merchandise",
  serves: merchandiseRecords.serves,
  node: merchandiseRecords.nodeOf,
});

/**
 * Import the printed merchandise, one item per good, then append the demand
 * layers onto them. The dedup claim is per good (`<entry id>.<key>`), since one
 * entry covers the whole table. A good the world already holds is passed over,
 * or with `repair` written over in place (`REPAIR.merchandise`). A table whose
 * book is not open on this seat, or whose page no longer matches, makes nothing
 * and is counted into the closing notice's passed-over clause, or with `repair`
 * into its tally. The demand
 * append runs whenever a merchandise table with no `meta.goods` was read (a
 * class page's own good leaves the demand layers alone) and rewrites the
 * environment and racial layers from the book each time; it is skipped, with a
 * notice, when the book that prints it is not open. A label or good that maps to no key is reported
 * once at the end, on the console and in one GM notification. The age-band
 * header text lands in the world setting `marketsDemandAgeHeaders`.
 */
export async function importMerchandise({ only = null, repair = null } = {}) {
  if (!game.user.isGM) return notifyGuidance("warn", notice("gmItems"));
  if (!CONFIG.Item.dataModels?.[MERCHANDISE_TYPE]) {
    notifyFault("warn", notice("typeMissing", { kind: said("kind.merchandise") }));
    return [];
  }
  const made = [];
  const held = new Map(); // key -> the item a demand layer writes onto
  const unmapped = [];
  let skipped = 0;
  let ran = false;
  const passed = passedOver();
  // The demand layers belong to the goods the demand table prints; a table that holds only
  // another good (a class's own page) leaves them, and the book that prints them, alone.
  let tabled = false;
  for await (const [id, entry] of counted(MERCHANDISE_SPEC.label, wanted(MERCHANDISE_SPEC, merchandiseEntries("kind.merchandise"), only))) {
    ran = true;
    const { node, reason } = await pressedNode(id, MERCHANDISE_SPEC);
    if (!node) {
      if (repair) countRepair(repair, reason === "book-closed" ? "book-closed" : "no-match", id);
      else passed.count(reason);
      continue;
    }
    const plan = planMerchandise(node.fields?.grids);
    unmapped.push(...plan.unmapped);
    if (!entry.meta?.goods) tabled = true;
    for (const planned of plan.rows) {
      const rowId = `${id}.${planned.key}`;
      const built = bindMerchandiseRow(planned, entry, id);
      const have = await importedItem(rowId);
      if (have) {
        skipped++;
        held.set(planned.key, have);
        if (repair) countRepair(repair, await repairWrite(have, built, REPAIR.merchandise, repair), rowId);
        continue;
      }
      const doc = await claimImport(rowId, async () => {
        const folder = (await ensureItemFolder(id))?.id ?? null;
        return createDoc(Item, { ...built, folder });
      });
      if (doc) {
        made.push(doc);
        held.set(planned.key, doc);
      }
    }
  }

  if (ran && tabled && held.size) await appendDemand(held, unmapped);

  if (unmapped.length) {
    const lines = describeUnmapped(unmapped);
    noteBlank("merchandise", `${lines.length} printed name(s) map to no good and were left out:\n${lines.join("\n")}`);
    notifyFault("warn",
      `${MODULE_ID} | ${game.i18n.format(`${LANG_PREFIX}.ui.merchUnmapped`, { n: lines.length, list: lines.join("; ") })}`,
    );
  }
  ui.notifications?.info(
    importNotice("merchandise", made.length, skipped, [repair ? said("repaired") : "", ...passed.lines]),
  );
  return made;
}

/**
 * Write each demand entry's environment and racial layers onto the goods in
 * `held`, and remember the age-band header text. `unmapped` collects what the
 * plan could not place, plus any good the grid names that this world holds no
 * item for.
 */
async function appendDemand(held, unmapped) {
  for (const [id] of merchandiseEntries("kind.merchandiseDemand")) {
    if (!listed(MERCHANDISE_SPEC, id)) continue;
    const { node, reason } = await pressedNode(id, MERCHANDISE_SPEC);
    if (!node) {
      ui.notifications?.info(
        `${MODULE_ID} | ${game.i18n.format(`${LANG_PREFIX}.ui.${reason === "book-closed" ? "merchDemandClosed" : "merchDemandNoMatch"}`, {
          book: BOOKS[bookOf(cookbookEntry(id))]?.label ?? id,
        })}`,
      );
      continue;
    }
    const plan = planDemand(node.fields?.grids);
    unmapped.push(...plan.unmapped);
    if (Object.keys(plan.ageHeaders).length) {
      try {
        const stored = game.settings.get(MODULE_ID, DEMAND_AGE_HEADERS_SETTING) ?? {};
        await game.settings.set(MODULE_ID, DEMAND_AGE_HEADERS_SETTING, { ...stored, ...plan.ageHeaders });
      } catch (err) {
        console.warn(`${MODULE_ID} | merchandise: the age-band headers could not be stored`, err);
      }
    }
    for (const [key, layers] of plan.byKey) {
      const doc = held.get(key);
      if (!doc) {
        unmapped.push({ where: "demand", label: key, reason: "noItem" });
        continue;
      }
      const update = {};
      if (Object.keys(layers.environment).length) update["system.environment"] = layers.environment;
      // Replaced whole, not merged, so a race the book no longer names does not survive.
      if (Object.keys(layers.racial).length) update["system.racial"] = foundry.data.operators.ForcedReplacement.create(layers.racial);
      if (!Object.keys(update).length) continue;
      try {
        await doc.update(update);
      } catch (err) {
        console.error(`${MODULE_ID} | merchandise: the demand layers could not be written onto ${doc.name}`, err);
      }
    }
  }
}

/* -------------------------------------------- */
/*  Variations (kind.variation → acks-extras.*) */
/* -------------------------------------------- */

/**
 * Build one `acks-extras.variation` from an entry and its materialized
 * numbers. The register declares the kind, what it may go on and what it
 * supersedes; every number comes from `node.fields.variation`, and a locator
 * that did not match drops its whole spec. `deltas.stoneLighter` is negated and
 * scaled to the sixths the schema counts in.
 */
export function bindVariation(entry, node, id) {
  const meta = entry.meta ?? {};
  const cite = entry.cite ?? "";
  const deltas = {};
  const cost = {};
  const data = {};
  for (const found of node?.fields?.variation ?? []) {
    const amount = Number(found?.amount);
    if (!Number.isFinite(amount)) continue;
    switch (found.field) {
      case "deltas.bonus":
      case "deltas.damage":
      case "deltas.ac":
        deltas[found.field.split(".")[1]] = amount;
        break;
      case "deltas.stoneLighter":
        deltas.weight6 = -amount * SIXTHS_PER_STONE;
        break;
      case "cost.add":
      case "cost.mul":
      case "cost.baseMul":
        cost[found.field.split(".")[1]] = amount;
        break;
      default:
        // `data.<key>` is the open half of the schema: what a variation records
        // about itself, against the specs in `dataFields`. Figures that differ
        // by how the item is carried are keyed here rather than summed in `deltas`.
        if (found.field?.startsWith("data.")) data[found.field.slice(5)] = amount;
        break; // an unknown field is left out
    }
  }
  return {
    name: entry.name,
    type: VARIATION_ITEM_TYPE,
    ...(entry.icon ? { img: entry.icon } : {}),
    // The stamp Remove ALL Imports finds documents by; `read` is the figures the
    // page gave, to tell a Judge's later edit from the import's own.
    flags: { [MODULE_ID]: { cookbook: stampForEntry(entry, { id, cite, read: { deltas: { ...deltas }, cost: { ...cost } } }) } },
    system: {
      key: meta.key ?? "",
      kind: meta.variationKind ?? "",
      appliesTo: meta.appliesTo ?? [],
      supersedes: meta.supersedes ?? [],
      ...(Object.keys(deltas).length ? { deltas } : {}),
      ...(Object.keys(cost).length ? { cost } : {}),
      // `dataFields` is the shape and ships from the register; `data` is the page's numbers.
      ...(Object.keys(data).length ? { data } : {}),
      ...(meta.dataFields?.length ? { dataFields: meta.dataFields } : {}),
      ...(Object.keys(data).length ? { data } : {}),
      ...(meta.dataFields ? { dataFields: meta.dataFields } : {}),
      description: entryText(node, id, cite),
    },
  };
}

/**
 * Import the published variations, one document per purchasable difference.
 * GM only, and only where the variation sub-type is registered.
 * `repair`, a tally, writes each entry this world already holds over its
 * document in place (`REPAIR.variation`) instead of passing over it.
 */
export async function importVariations({ only = null, repair = null } = {}) {
  return importEntries(VARIATIONS, { only, repair });
}

/** The variation kind's spec for the shared loop (`entry-import.mjs`). */
const VARIATIONS = {
  label: "variations",
  noun: "variation",
  type: VARIATION_ITEM_TYPE,
  entries: variationEntries,
  serves: variationRecords.serves,
  node: variationRecords.nodeOf,
  build: bindVariation,
  policy: REPAIR.variation,
};

/**
 * Build one `acks-extras.trap` from a trap entry and its materialized text.
 * Its levels are the ones the transform cut (`transforms/trap-records.mjs`);
 * the throw type, the save and the effect's reach stay at their defaults beside
 * the printed sentence.
 */
export function bindTrap(entry, node, id) {
  const cite = entry.cite ?? "";
  const { description, levels } = trapRecords.tiersOf(node);
  return {
    name: entry.name,
    type: TRAP_ITEM_TYPE,
    ...(entry.icon ? { img: entry.icon } : {}),
    // The stamp Remove ALL Imports finds documents by.
    flags: { [MODULE_ID]: { cookbook: stampForEntry(entry, { id, cite }) } },
    system: {
      // The passage before the first tier is the description; the split fills the rows.
      description: bookText([description], cite, { id, book: entry.book, page: entry.pages?.[0] }),
      level: 1,
      levels: levels.map((row) => ({ text: row.text, damageFormula: row.damageFormula })),
    },
  };
}

/**
 * Import the printed traps, one document per trap, all six levels on it. GM
 * only, and only where the trap sub-type is registered.
 * `repair`, a tally, writes each entry this world already holds over its
 * document in place (`REPAIR.trap`) instead of passing over it.
 */
export async function importTraps({ only = null, repair = null } = {}) {
  trapRecords.takeUnread(); // a trap read outside a run is not this run's
  return importEntries(TRAPS, { only, repair });
}

/** The closing notice's clause for the traps whose levels did not read, named on the console by what stood in their places. */
function trapsUnread() {
  const unread = trapRecords.takeUnread();
  if (unread.length) console.warn(`${MODULE_ID} | traps whose levels did not read, with the shape of what stands where each was expected:\n${unread.map(([id, shapes]) => `${id}: ${shapes}`).join("\n")}`);
  return tallied("trapLevelsUnread", unread.length);
}

/** The trap kind's spec for the shared loop (`entry-import.mjs`). */
const TRAPS = {
  label: "traps",
  noun: "trap",
  type: TRAP_ITEM_TYPE,
  entries: trapEntries,
  serves: trapRecords.serves,
  node: trapRecords.nodeOf,
  build: bindTrap,
  policy: REPAIR.trap,
  left: trapsUnread,
};

/** Fold `from` into `into`: plain objects merge key by key, every other value (an array included) replaces. */
function mergeInto(into, from) {
  for (const [key, value] of Object.entries(from ?? {})) {
    const plain = value && typeof value === "object" && !Array.isArray(value);
    into[key] = plain ? mergeInto({ ...(into[key] && typeof into[key] === "object" && !Array.isArray(into[key]) ? into[key] : {}) }, value) : value;
  }
  return into;
}

/**
 * The duration shape a duration's own note states in parentheses, as
 * `parseDurationLine` reads a printed line (the `duration` shape); null when
 * the note holds no parenthetical or its text reads as no duration.
 */
export function reversedDurationOf(duration) {
  const inner = /^\s*\(([\s\S]*)\)\s*$/.exec(String(duration?.note ?? ""))?.[1];
  if (!inner?.trim()) return null;
  const read = parseDurationLine(inner);
  return read.shape ? read : null;
}

/**
 * The Actor a summon row's `ref` names, or null: a uuid first, else a cookbook
 * id on the importer's shelves (the library's own document before a world
 * copy, then a family template's variant). A lookup that throws counts as no answer.
 */
async function creatureOf(ref) {
  const key = normalizeRef(ref);
  if (!key) return null;
  let doc = null;
  try {
    doc = typeof fromUuid === "function" ? await fromUuid(key) : null;
  } catch {
    doc = null;
  }
  if (doc && (doc.documentName ?? "Actor") === "Actor") return doc;
  try {
    return (await importedActor(key, { copies: false })) ?? (await importedActor(key)) ?? (await variantByStamp(key));
  } catch {
    return null;
  }
}

/**
 * The materialized name of each creature the summon rows reference, as a map
 * from the row's `ref` (verbatim) to the name of the Actor it resolves to. A
 * ref that resolves to nothing, or to an Actor with no name, has no entry.
 * `actorOf` resolves one ref to an Actor (default: a uuid, else the importer's
 * shelves).
 *
 * @param {object[]} rows  materialized effect rows
 * @param {{actorOf?: (ref: string) => Promise<object|null>}} [lookups]
 * @returns {Promise<Map<string, string>>}
 */
export async function summonNamesOf(rows, { actorOf = creatureOf } = {}) {
  const names = new Map();
  for (const row of rows ?? []) {
    if (row?.type !== "summon" || typeof row.ref !== "string" || !row.ref.trim() || names.has(row.ref)) continue;
    const doc = await actorOf(row.ref).catch(() => null);
    const name = String(doc?.name ?? "").trim();
    if (name) names.set(row.ref, name);
  }
  return names;
}

/**
 * Name the creature on each summon row that has none, on the library's spells and on the copies a ready-made character
 * was granted: both are imported before the creature the spell calls.
 * @returns {Promise<void>}
 */
export async function nameSummonRows() {
  /** @typedef {{_id: string, type: string, flags: Record<string, {minted?: boolean, spell?: {effects?: {name?: string, ref: string}[]}}|undefined>}} Spell */
  /** @type {(spell: Spell) => Promise<Record<string, unknown>|null>} */
  const naming = async (spell) => {
    const rows = spell.flags[MODULE_ID]?.[FLAG_SPELL]?.effects ?? [];
    const names = /** @type {Map<string, string>} */ (await summonNamesOf(rows.filter((row) => !row.name)));
    const named = rows.map((row) => (row.name ? row : { ...row, name: names.get(row.ref) ?? "" }));
    return names.size ? { _id: spell._id, [`flags.${MODULE_ID}.${FLAG_SPELL}.effects`]: named } : null;
  };
  for (const spell of /** @type {(Spell & {update: (patch: object) => Promise<unknown>})[]} */ (await importedDocs("Item", { type: SPELL_TYPE }))) {
    const patch = await naming(spell);
    if (patch) await spell.update(patch);
  }
  for (const person of /** @type {(foundry.abstract.Document & {items: Iterable<Spell>})[]} */ (await importedDocs("Actor", { type: "character" }))) {
    const granted = Array.from(person.items).filter((item) => item.type === SPELL_TYPE && item.flags[MODULE_ID]?.minted);
    const patches = (await Promise.all(granted.map(naming))).filter((patch) => patch !== null);
    if (patches.length) await writeAsImport(person, () => person.updateEmbeddedDocuments("Item", patches));
  }
}

/**
 * `bindSpell` with the summon rows' creature names read from the world and the library first (`summonNamesOf`).
 * @returns {Promise<import("../transforms/printed-builds.mjs").SpellItem>}
 */
export async function bindSpellRead(entry, node, id, lookups) {
  const rows = entry.fields?.effects?.specs?.length ? node?.fields?.effects : null;
  return bindSpell(entry, node, id, await summonNamesOf(rows, lookups));
}

/**
 * The one build an import and a repair share, so a creature imported after its
 * spell is named by the spell's next repair (`bindSpellRead`).
 * A spell a book prints a build for takes it here (`transforms/printed-builds.mjs`), unless
 * `held`, the document a repair writes, was built by hand.
 * @param {unknown} entry
 * @param {unknown} node
 * @param {unknown} id
 * @param {{held?: unknown, open?: Set<string>|null}} [lookups] `held`, `summonNamesOf`'s, and `open`, which gains the name of a spell whose build leaves a choice
 */
export async function bindSpellNamed(entry, node, id, { held = null, open = null, ...lookups } = {}) {
  const plain = await bindSpellRead(entry, node, id, lookups);
  if (builtByHand(held)) return plain;
  const { item, unsettled } = await bindPrintedBuild(id, plain);
  if (unsettled) open?.add(entry.name);
  return item;
}

/**
 * Build one core `spell` Item from a spell entry and its materialized text.
 * The stat block the seat read is parsed into the primitive (`spell-logic.mjs`
 * `spellFromStat`), core's own strings are written from it, and the prose
 * becomes the description; a spell whose row states its list brings the fields
 * read (`transforms/listed-spells.mjs`). A heading that ends in the reversal marker makes
 * the spell reversible, and the reverse's name is read off the prose where it
 * states one. A row anchored by hash names the document from the heading the
 * seat read; with the book closed it keeps the row's numbered label.
 *
 * A spell entry that carries authored extractions (`fields.effects.specs`,
 * `fields.values.specs`) gets what they materialized. Its effect rows are
 * written to `effects`, each stamped `origin: "register"` so a repair can tell
 * them from a Judge's. Its `values` are fragments of the primitive, deep-merged
 * in order over the stat block's: objects merge, anything else replaces, and a
 * fragment's `unread` list stays behind (the primitive has no such field). The
 * leaves they wrote are recorded in `cookbook.read.spell` (`readLeaves`).
 * The test is the entry's extraction, never the node's rows: `executeEntry` runs
 * `effectScan` over every spell's prose, and those guesses never reach a spell.
 *
 * `names` maps a summon row's `ref` to its creature's materialized name
 * (`summonNamesOf`); a row whose ref has no entry carries no `name`, never a
 * stand-in.
 *
 * @param {Map<string, string>} [names]
 */
export function bindSpell(entry, node, id, names = new Map()) {
  const cite = entry.cite ?? "";
  const heading = node?.fields?.name ?? {};
  const printed = (typeof heading.title === "string" && heading.title) || entry.name || "";
  const marker = /\*\s*$/.test(entry.anchor?.subheading ?? "") || /\*\s*$/.test(heading.found ?? "");
  const paras = (node?.fields?.description ?? []).map((p) => (typeof p === "string" ? p : (p?.text ?? ""))).filter(Boolean);
  const built = spellFromStat(parseStatBlock(typeof node?.fields?.stat === "string" ? node.fields.stat : ""));
  const extras = {
    ...built,
    ...statedSpellOf(node),
    reversible: marker,
    reversedName: marker ? reversedNameFrom(paras.join(" ")) : "",
    cite,
  };
  // The leaves the values fragments wrote are recorded in the stamp
  // (`cookbook.read.spell`), so a repair can tell a leaf a Judge edited from one
  // still as the import wrote it.
  let read = {};
  if (entry.fields?.values?.specs?.length) {
    const fragments = (node?.fields?.values ?? []).map(({ unread, reversedDurationFromNote, ...fragment }) => fragment);
    for (const fragment of fragments) mergeInto(extras, fragment);
    // A values spec that asks (`reversedDurationFromNote`) has its reverse last for
    // the duration the printed line's parenthetical gives (`reversedDurationOf`).
    if (entry.fields.values.specs.some((spec) => spec?.reversedDurationFromNote === true)) {
      const reversedDuration = reversedDurationOf(extras.duration);
      if (reversedDuration) {
        extras.reversedDuration = reversedDuration;
        fragments.push({ reversedDuration });
      }
    }
    read = readLeaves(fragments);
  }
  if (entry.fields?.effects?.specs?.length) {
    extras.effects = (node?.fields?.effects ?? []).map((row) => {
      const name = row.type === "summon" ? names.get(row.ref) : null;
      return { ...row, ...(name ? { name } : {}), origin: REGISTER_ORIGIN };
    });
  }
  return {
    name: printed.replace(/\*\s*$/, "").trim(),
    type: SPELL_TYPE,
    ...(entry.icon ? { img: entry.icon } : {}),
    // The stamp Remove ALL Imports finds documents by.
    flags: {
      [MODULE_ID]: {
        // A spell printed in an earlier edition carries it (`meta.edition`), as a class does; its name stays as printed.
        cookbook: stampForEntry(entry, { id, cite, ...(entry.meta?.edition ? { edition: entry.meta.edition } : {}), ...(Object.keys(read).length ? { read: { spell: read } } : {}) }),
        [FLAG_SPELL]: extras,
      },
    },
    system: {
      ...coreFieldsFrom(extras),
      description: bookText(paras, cite, { id, book: entry.book, page: entry.pages?.[0] }),
    },
  };
}

/**
 * The spell Item for one spell entry: the one already imported, the one another
 * caller is building, or a fresh one read off the seat's own book and filed on
 * the library shelf. A book that is not open on this seat, or a page that no
 * longer matches, builds nothing and is counted into `passed` where a tally is
 * given. The seat is not asked: a write the seat may not make throws.
 * @param {string} id the cookbook id
 * @param {object} entry the spell entry
 * @param {{count: (reason: string) => null}} [passed] the run's tally of what it passed over
 * @param {Set<string>|null} [open] as `bindSpellNamed`'s
 */
export async function importSpellEntry(id, entry, passed = null, open = null) {
  return importEntry(id, entry, { ...SPELLS, build: (of, node, as) => bindSpellNamed(of, node, as, { open }) }, { passed });
}

/** The spell kind's spec for the shared loop (`entry-import.mjs`); its type is core's, so it is not asked for. */
const SPELLS = {
  label: "spells",
  noun: "spell",
  type: null,
  entries: spellEntries,
  serves: spellRecords.serves,
  node: spellRecords.nodeOf,
  build: (entry, node, id) => bindSpellNamed(entry, node, id),
  policy: REPAIR.spell,
};

/** @returns {Item[]} the spells the world's actors carry */
const carriedSpells = () => Array.from(/** @type {Iterable<Actor>} */ (game.actors ?? [])).flatMap((actor) => [...actor.items].filter((item) => item.type === SPELL_TYPE));

/**
 * Write a fresh read over every copy of an imported spell a world actor carries,
 * under the same policy as the library's document (`REPAIR.spell`: the cast
 * counter, memorized mark and favourite stay play's). A copy is found by its
 * cookbook stamp; one whose entry `only` leaves out, or that this build has no
 * entry for, is left as it is. A copy taken from a library document is a
 * snapshot, so repairing the library alone leaves every character holding what
 * the import wrote then.
 * @param {{only?: Set<string>|null, repair: object}} options
 */
export async function repairCarriedSpells({ only = null, repair }) {
  const entries = new Map(spellEntries());
  for (const item of carriedSpells()) {
    const id = /** @type {string} */ (getPath(item.flags, `${MODULE_ID}.cookbook.id`));
    const entry = entries.get(id);
    if (!entry || (only && !only.has(id))) continue;
    if (!listed(SPELLS, id)) continue;
    countRepair(repair, await repairFromPress(item, id, (node) => bindSpellNamed(entry, node, id, { held: item }), REPAIR.spell, repair, spellRecords.nodeOf));
  }
}

/**
 * How many imported spells, in the library and on actors, hold none of the effects their entry gives and none a Judge took off.
 * @param {Iterable<Item>} library the library's held spells
 * @returns {number}
 */
function spellsWithoutEffects(library) {
  const giving = new Set([...spellEntries()].filter(([, entry]) => rowsOf(getPath(entry, "fields.effects.specs")).length).map(([id]) => String(id)));
  return [...library, ...carriedSpells()].filter(({ flags }) => {
    const id = /** @type {string} */ (getPath(flags, `${MODULE_ID}.cookbook.id`));
    return giving.has(id) && ["effects", "retired"].every((list) => rowsOf(getPath(flags, `${MODULE_ID}.${FLAG_SPELL}.${list}`)).length === 0);
  }).length;
}

/**
 * Import the printed spells, one core spell Item per printed entry, its stat
 * block on the primitive and its prose as the description. GM only.
 *
 * `repair`, a tally, writes each entry this world already holds over its
 * document in place (`REPAIR.spell`) instead of passing over it.
 */
export async function importSpells({ only = null, repair = null } = {}) {
  if (!game.user.isGM) return notifyGuidance("warn", notice("gmItems"));
  /** @type {Item[]} */
  const made = [];
  /** @type {Item[]} */
  const held = [];
  const passed = passedOver();
  /** @type {Set<string>} */
  const open = new Set();
  const batch = itemBatch();
  for await (const [id, entry] of counted("spells", wanted(SPELLS, spellEntries(), only), batch.drain)) {
    await batch.clear([id]);
    const have = await importedItem(id);
    if (have) {
      held.push(/** @type {Item} */ (/** @type {unknown} */ (have)));
      if (repair) countRepair(repair, await repairFromPress(have, id, (node) => bindSpellNamed(entry, node, id, { held: have, open }), REPAIR.spell, repair, spellRecords.nodeOf));
      continue;
    }
    await batch.step([id], async () => {
      const doc = /** @type {Item | null} */ (await importSpellEntry(id, entry, passed, open));
      if (doc) made.push(doc);
    });
  }
  await batch.drain();
  if (repair) await repairCarriedSpells({ only, repair });
  ui.notifications?.info(
    importNotice("spells", made.length, held.length, [repair ? said("repaired") : tallied("spellsWithoutEffects", spellsWithoutEffects(held)), open.size > 0 ? said("spellBuildsOpen", { names: [...open].join(", ") }) : "", ...passed.lines]),
  );
  return made;
}
