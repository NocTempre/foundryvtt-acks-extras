/**
 * Importing runtime: binding a class entry: prose parsers, ladders, training, paths, provenance, class updates.
 * The facade ../importing.mjs re-exports what the rest of the module imports by name.
 */
import { finished, isUnfinished } from "../import-run.mjs";
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { classTrainingData, trainingIsBlank } from "../../classes/training-logic.mjs";
import { knownWeaponGrants, readTrainingReads } from "../training-terms.mjs";
import { noteBlank } from "../blank-reads.mjs";
import { BUILDER_DOC_ID, baseXpCost, xpSchedule } from "../../classes/builder-logic.mjs";
import { entryText } from "../prose.mjs";
import { REPAIR, repairWrite, countRepair } from "../refresh.mjs";
import { printedNameOf, printKey } from "../printed-name.mjs";
import { catClassRecipe } from "../transforms/cat-classes.mjs";
import { templateAbilities, withoutProfCells, setTemplateAbilities } from "../transforms/template-profs.mjs";
import { templateGear, withoutGearCells, setTemplateGear } from "../transforms/template-gear.mjs";
import { classFactsRecipe, serves as servesClassFacts } from "../transforms/class-facts.mjs";
import { gridLadders } from "../transforms/class-tables.mjs";
import { pressEntry } from "../entry-press.mjs";
import * as classMeta from "../transforms/class-meta-records.mjs";
import { ensure, getDoc, hasDoc } from "../../lib/tables.mjs";
import { slug } from "../../lib/vocab.mjs";
import { sourceStamp } from "../../lib/source-stamp.mjs";
import { fillTemplates, materializeTemplates } from "../../classes/template-packages.mjs";
import { RACE_TYPE } from "../../classes/constants.mjs";
import { spellNameKey, splitSpellNames, titleIndex } from "../../magic/spell-names.mjs";
import {
  lineOfData, data, cookbookEntry, bookOf, intFrom, NON_ABILITY_KINDS, CLASS_ITEM_TYPE,
  classEntries, spellEntries,
} from "./state.mjs";
import { readableHere, verifyClaims } from "../open-books.mjs";
import { readForImport, passedOver } from "./read.mjs";
import { inListOrder } from "./build-terms.mjs";
import { listed, pressedNode, wanted as wantedRows } from "./entry-import.mjs";
import { counted, countedDocs } from "../progress.mjs";
import * as classRecords from "../transforms/class-records.mjs";
import {
  packFor, stillHeld, createDoc, claimImport, importedDocs, importedItem, ensureFolderPath, ensureItemFolder,
} from "./target.mjs";
import { byCategory } from "../../lib/ability-names.mjs";
import { notifyFault, notifyGuidance } from "../../lib/notify.mjs";
import { rowsSettled } from "../../equipment/weapon-rows.mjs";
import { importNotice, notice, runNotice, said, tallied } from "../notice.mjs";

/* -------------------------------------------- */
/*  Classes (kind.class → acks-extras.class)    */
/* -------------------------------------------- */

/** Small-caps extraction lowercases a leading cap ("overlord") — restore it. */
const capFirst = (s) => {
  const t = String(s ?? "").trim();
  return t ? t[0].toUpperCase() + t.slice(1) : "";
};

/**
 * Can a printed name-list on a class spread award this entry? A class's
 * Proficiency List and a template's Proficiencies cell never name a LANGUAGE
 * (the taxonomy is its own tree), so languages stay out of both: a
 * short language name would answer a name that belongs to something else.
 */
const isAwardableByName = (entry) => !NON_ABILITY_KINDS.has(entry?.kind) && entry?.kind !== "kind.language";

/**
 * Every printed SURFACE a class list or template cell can name, resolved
 * once — a definition's own name plus any authored `aliases`. Both the list
 * path and the cell path read this one index. Collisions are arbitrated by
 * `byCategory`, the same ranking `preferredId` applies to an NPC's printed
 * names (`actor-import.mjs` `resolveAbilities`); the world's holdings
 * are not consulted. See docs/importer/DECISIONS.md, "A second printed name for
 * a shipped entry is authored on the entry".
 *
 * A definition that withholds its printed name (its name instruction a
 * `heading` read by `hash`) has no surface to spell. It answers to the key of
 * that name's letters instead: `byPrintKey` holds it by the hash, and `menu`
 * carries it as a row with `hash` and an empty surface, which no spelled name
 * answers to.
 *
 * @returns {{byKey: Map<string, {ref: string, name: string, ambiguous: boolean, ids: string[]}>,
 *           byPrintKey: Map<string, {ref: string, name: string, ambiguous: boolean, ids: string[]}>,
 *           menu: Array<{surface: string, name: string, ref: string, alias: boolean, hash?: string}>}}
 *   `byKey` is keyed by folded surface; `menu` is ordered longest SURFACE first
 *   (never longest name — a three-letter alias must not sort as if it were the
 *   sixteen-letter entry it belongs to).
 */
export function abilitySurfaceIndex(entries = null) {
  const candidates = new Map(); // folded surface -> {ids:Set, name, alias}
  const keyedCandidates = new Map(); // printKey -> {ids:Set, name}
  // Defaults to every content cookbook; takes an explicit [id, entry] list so
  // the invariant can be tested without a compiled cookbook behind it.
  const source = entries ?? (function* () {
    for (const cb of data.content.values()) yield* Object.entries(cb.entries ?? {});
  })();
  for (const [defId, e] of source) {
    if (!isAwardableByName(e)) continue;
    const hash = e.fields?.name?.op === "heading" ? e.fields.name.hash : null;
    if (hash) {
      const held = keyedCandidates.get(hash) ?? { ids: new Set(), name: e.name };
      held.ids.add(defId);
      keyedCandidates.set(hash, held);
      continue;
    }
    const surfaces = [e.name, ...(e.aliases ?? [])];
    surfaces.forEach((surface, i) => {
      const key = slug(surface);
      if (!key) return;
      const held = candidates.get(key) ?? { ids: new Set(), name: e.name, surface, alias: i > 0 };
      held.ids.add(defId);
      candidates.set(key, held);
    });
  }
  const byKey = new Map();
  const menu = [];
  for (const [key, held] of candidates) {
    const ids = [...held.ids];
    const ref = ids.length === 1 ? ids[0] : byCategory(ids);
    byKey.set(key, { ref, name: held.name, ambiguous: ids.length > 1, ids });
    menu.push({ surface: held.surface, name: held.name, ref, alias: held.alias });
  }
  const byPrintKey = new Map();
  for (const [hash, held] of keyedCandidates) {
    const ids = [...held.ids];
    const ref = ids.length === 1 ? ids[0] : byCategory(ids);
    byPrintKey.set(hash, { ref, name: held.name, ambiguous: ids.length > 1, ids });
    menu.push({ surface: "", hash, name: held.name, ref, alias: false });
  }
  menu.sort((a, b) => b.surface.length - a.surface.length);
  return { byKey, byPrintKey, menu };
}

/**
 * Move a book's printed contents out of its NAME and into the template's spell
 * list. Mutates the matched item (its name is cut back to the book, and the
 * printed sentence is preserved on its note) and returns the spells.
 *
 * Reads both spellbook and prayer-book spellings, from an item whose name
 * carries the whole clause across its own list's commas. A choice clause ("one
 * spell of character's choice") rides as a nameless row whose `offer` is set,
 * with a stable `key`, rather than as a spell or a dropped sentence.
 * See docs/importer/DECISIONS.md, "A printed pick rides as an offer, not as a dropped sentence".
 *
 * A digit after "with" is a load, not a library: "quiver with N arrows".
 * The contents may also sit inside the piece's closing bracket, "<book>
 * (with …)"; a book bracket that does not open with "with" is a note and is
 * left alone.
 *
 * `known` is a predicate on a printed spell title (a `titleIndex`'s `has`):
 * with one, an "and" inside a title is the title's own word and does not
 * split it; without one every conjunction splits.
 */
export function liftBookSpells(items, { known = null } = {}) {
  const BOOK_CONTENTS = /^(.*?(?:spell\s*book|spellbook|prayer\s*book))\s+with\s+(.+)$/i;
  const BOOK_BRACKET = /^(.*?(?:spell\s*book|spellbook|prayer\s*book))\s*\(\s*with\s+(.+?)\s*\)$/i;
  const CHOICE_PHRASE = /\b(choice|choosing|chooses|any)\b/i;
  const spells = [];
  for (const it of items ?? []) {
    const m = BOOK_CONTENTS.exec(it.name ?? "") ?? BOOK_BRACKET.exec(it.name ?? "");
    if (!m || /\d/.test(m[2].split(/\s+/)[0] ?? "")) continue;
    it.name = m[1];
    it.note = it.note ? `${it.note}; holds ${m[2]}` : `holds ${m[2]}`;
    let offered = 0;
    for (const s of splitSpellNames(m[2], known)) {
      const name = capFirst(s.trim());
      if (!name) continue;
      if (!CHOICE_PHRASE.test(name)) {
        spells.push({ uuid: "", name });
        continue;
      }
      // The key (the book, and which offer on it) keeps the pick the same pick
      // across a re-import and a re-materialize, where position is not stable.
      offered += 1;
      spells.push({
        uuid: "",
        name: "",
        offer: true,
        choice: { from: "spellList", filter: "any", count: 1, refs: [], label: "", key: `${slug(m[1])}:spell:${offered}` },
      });
    }
  }
  return spells;
}

/**
 * The experience thresholds of a class built by the JJ class-creation
 * procedure, priced against the world's builder tables: the register's
 * allocation, the racial value's cost, and the saves chassis's flat increment
 * past the imported level the doubling stops at.
 * @param {object} build - the register's `build` block (allocation + race)
 * @param {number|null} raceCost - the racial value's cost the race's page prints, as the entry's span reads it
 * @param {object|null} tables - the assembled `acks.classBuilder` tables
 * @param {number} maximumLevel
 * @param {string} chassis - the class's saves chassis
 * @returns {{xp:number[], base:number, raceCost:number}|null} null where the
 *   tables, the race cost or a priced row is missing — a partial price is
 *   never written
 */
export function buildXp(build, raceCost, tables, maximumLevel, chassis) {
  if (!build || !tables?.budget || !Number.isInteger(maximumLevel) || !Number.isInteger(raceCost)) return null;
  const raceValue = build.race?.value ?? 0;
  const state = {
    hdValue: build.hdValue ?? 0,
    fighting: { value: build.fighting?.value ?? 0, sub: build.fighting?.sub ?? "" },
    thievery: { value: build.thievery?.value ?? 0 },
    magic: build.magic ?? [],
    race: { value: raceValue },
    tradeoffs: build.tradeoffs ?? [],
  };
  const issues = [];
  const base = baseXpCost(state, tables, { values: [{ value: raceValue, xpCost: raceCost }] }, issues);
  const post = tables.budget.postEight ?? {};
  const increment = chassis === "crusader" || chassis === "thief" ? post.crusaderThief : post[chassis];
  const { xpFlatAfter: flatAfter, xpGrowth: growth } = tables.budget;
  if (issues.length || !Number.isInteger(increment) || !Number.isInteger(flatAfter) || !Number.isInteger(growth)) return null;
  const xp = xpSchedule(base, maximumLevel, { smoothing: tables.budget.smoothing, flatIncrement: increment, flatAfter, growth });
  return { xp, base, raceCost };
}

/** The class-builder tables the world imported from the Judge's JJ, or null. */
const worldBuilderTables = () => (hasDoc(BUILDER_DOC_ID) ? (getDoc(BUILDER_DOC_ID).tables ?? null) : null);

/** @typedef {{hdValue?: number, fighting?: {value?: number, sub?: string}, thievery?: {value?: number}, magic?: {type: string, value: number}[], race?: {key?: string, value?: number}, tradeoffs?: string[]}} StatedBuild the register's allocation of a class's build */

/**
 * What a class's stated build sets in its class builder, with the race it is built on.
 * @param {unknown} build a `StatedBuild`, or nothing for a class that states none
 * @returns {{race?: string, builder?: object}} the class's `system` fields
 */
const builtOn = (build) => {
  if (!build) return {};
  const { hdValue = 0, fighting = {}, thievery = {}, magic = [], race = {}, tradeoffs = [] } = /** @type {StatedBuild} */ (build);
  return {
    ...(race.key ? { race: `def.race.${race.key}` } : {}),
    builder: { enabled: true, hdValue, fighting: { value: fighting.value ?? 0, sub: fighting.sub ?? "" }, thievery: { value: thievery.value ?? 0 }, magic, race: { value: race.value ?? -1 }, tradeoffs: inListOrder(tradeoffs, worldBuilderTables()?.tradeoffs) },
  };
};

/**
 * The ladders a `fromLadders` spec expands over, read from the class entry
 * that publishes them. Resolved from the cookbook, not a world document, so
 * the class need not be imported yet.
 *
 * `pageCache` is a run's `(bookId) => Map`, asked for the class entry's own
 * book; with none, the class is read without a cache.
 *
 * @returns {Promise<Object<string, Array<{key: string, label: string}>>|null>} one
 *   ladder list per spec key (each empty when the class entry, its book, or the
 *   grid is unreachable), or null when the entry names no ladders
 */
export async function laddersForEntry(entry, { pageCache = null } = {}) {
  const specs = (entry?.fields?.rolls?.specs ?? []).filter((sp) => sp?.fromLadders);
  if (!specs.length) return null;
  const out = {};
  for (const sp of specs) out[sp.key ?? "ladders"] = await laddersFromSpec(sp.fromLadders, { pageCache });
  return out;
}

/**
 * Reads the keys and labels of the ladders a spec's class entry prints in its
 * named grid; empty when the class or its book is unavailable. `pageCache` is a
 * run's `(bookId) => Map`; the class entry is read with the cache of its own
 * book, which need not be the book of the ability that names it.
 */
export async function laddersFromSpec(spec, { pageCache = null } = {}) {
  const classId = `def.class.${spec?.as ?? ""}`;
  const found = spec?.as ? cookbookEntry(classId) : null;
  if (!found) return [];
  const { node } = await readForImport(classId, { ...(pageCache ? { pageCache: pageCache(bookOf(found)) } : {}) }).catch(() => ({ node: null }));
  if (!node) return [];
  const grid = node.fields?.[spec.grid ?? "rebuking"];
  return gridLadders(grid, spec.prefix ?? "").map(({ key, label }) => ({ key, label }));
}

/**
 * A class name carrying the edition it is printed in ("Name (ACKS I)"), so a
 * class printed in two editions holds two documents a name can tell apart. A
 * class with no edition keeps its name.
 */
export function editionName(name, edition) {
  if (!edition) return name;
  const i18n = globalThis.game?.i18n;
  return i18n?.format ? i18n.format(`${LANG_PREFIX}.ui.classEditionName.${edition}`, { name }) : `${name} (${edition})`;
}

/** A class key carrying its edition (`-acks1`), the id its tables and a sibling document are told apart by. */
export const editionKey = (key, edition) => (edition ? `${key}-${edition}` : key);

/**
 * What a class that states no facts takes: every field a recipe may carry, empty. A class built without a recipe
 * (a bookless stub, a test's invented class) is the human default with nothing read.
 */
const NO_FACTS = Object.freeze({
  levels: [], ladders: [], gridLadders: [], slotRows: [], saves: [], attack: [], keyAttributes: [], requirements: [],
  cleaves: {}, gains: null, skills: [], classProfs: [], unresolvedProfs: [], awardAt: [], abilities: [], templateNames: [],
  paths: [], bonus: 0, templateInt: 0, languages: null, priced: null,
});

/**
 * Bind one executed class entry to `acks-extras.class` item data. The class's facts
 * (its levels, ladders, slot rows, saves, attack throws, key attributes, requirements,
 * cleave rule, proficiency gains, skills, proficiency list, awards' levels, tongues, the
 * count of open language picks, template names and path groups) are the `recipe`'s: a stage 2
 * transform stated them by position (`classFactsRecipe`, `catClassRecipe`), and this binder
 * reads no table cell, sentence or list of the class itself. It takes from the node only
 * what it carries whole: the class's name, description, hit die, maximum level, the template
 * rows' bands and castes, and the training box's text. `opts.recipe` null is a class that
 * states nothing. An import never calls this with a null node (`readForImport` passes the
 * entry over).
 * `listsOf` holds the printed lists of the classes a tradition's `listOf` names.
 * A template's `items`, `spells`, coin and encumbrance leave blank: a class's
 * Starting Equipment is written by `setTemplateGear`.
 */
export function bindClass(
  entry,
  node,
  id,
  { commonName = null, spellTitles = null, printedRepertoire = null, listsOf = {}, recipe = null } = {},
) {
  const cite = entry.cite ?? "";
  const f = node?.fields ?? {};
  const edition = entry.meta?.edition ?? "";
  const facts = { ...NO_FACTS, ...(recipe ?? {}) };
  // Body fields arrive one per page (`body61`) or one per page-column
  // (`body61c0`, `body61c1`); a class with none is bookless.
  const hasBody = Object.entries(f).some(([k, v]) => /^body\d+(?:c\d+)?$/.test(k) && typeof v === "string" && v !== "");

  const levels = [...facts.levels];
  const slotRowsBy = {}; // s: single tradition; a/d: a two-tradition class's pair
  // Slot columns: s1..s6 (single tradition) or a1..a6 / d1..d6 (a
  // two-tradition class's arcane and divine groups).
  const pushSlots = (level, cells) => {
    const perPrefix = { s: {}, a: {}, d: {} };
    const any = { s: false, a: false, d: false };
    for (const [key, cell] of Object.entries(cells)) {
      const slotMatch = /^([sad])([1-6])$/.exec(key);
      const n = slotMatch ? intFrom(cell) : null;
      if (n == null) continue;
      perPrefix[slotMatch[1]][`s${slotMatch[2]}`] = n;
      any[slotMatch[1]] = true;
    }
    for (const p of ["s", "a", "d"]) {
      if (any[p]) (slotRowsBy[p] ??= []).push({ atLevel: level, ...perPrefix[p] });
    }
  };
  // The slot rows stated at the levels the class has.
  for (const row of facts.slotRows) {
    const level = intFrom(row.label);
    if (level != null && levels.some((r) => r.level === level)) pushSlots(level, row.cells);
  }
  levels.sort((a, b) => a.level - b.level);
  const ladders = facts.ladders.map(({ key, values }) => ({
    key,
    label: key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase()),
    values,
  }));
  // A grid keyed on a name rather than a level keeps its printed labels (`gridLadders`).
  ladders.push(...facts.gridLadders);

  // Casting traditions: the chef classifies (key/kind/repertoire — structure);
  // every slot count comes from the stated slot rows. With one tradition the
  // plain columns serve it; a two-tradition pair each take their own prefixed group.
  const casting = (entry.casting ?? []).map((t) => {
    const key = t.key ?? "arcane";
    const slots =
      (key === "arcane" && slotRowsBy.a) || (key === "divine" && slotRowsBy.d) || slotRowsBy.s || [];
    return {
      key,
      label: t.label ?? "",
      kind: t.kind ?? "vancian",
      repertoire: t.repertoire ?? "",
      // `listOf` names the class whose printed list this tradition casts from, where its own pages print none.
      spellList: repertoireRefs(t.listOf ? listsOf[t.listOf] : printedRepertoire, spellTitles, { key, label: t.label ?? "" }, (entry.casting ?? []).length === 1, id),
      slots,
      pool: [],
      casterLevel: t.casterLevel ?? "",
      ...(t.levelCap ? { levelCap: t.levelCap } : {}),
    };
  });

  // Each award's level and copy count are the spans' (`awardAt`); a span that did not read parks the
  // award at level 0, visible and never auto-granted.
  const awards = (entry.awards ?? []).flatMap((a, i) => {
    const atLevel = a.starting ? 1 : (facts.awardAt[i]?.atLevel ?? null);
    // A chef CHOICE award: a pick among named refs — the chooser offers
    // exactly the listed options and grants the one taken.
    if (a.choice?.refs?.length) {
      /** @type {{from?: string, count?: number, refs: string[], label?: string, repeats?: boolean}} */
      const offer = a.choice;
      return {
        atLevel: atLevel ?? 0,
        kind: "choice",
        ref: "",
        name: "",
        choice: {
          from: offer.from ?? "custom",
          filter: "",
          count: offer.count ?? 1,
          repeats: offer.repeats === true,
          refs: offer.refs,
          label: offer.label ?? "",
        },
        note: atLevel == null ? "level unresolved" : (a.note ?? ""),
      };
    }
    // An award that stands for several copies of its ability lists one rung per
    // copy (its `copies` span); the grant path counts same-ref rungs.
    const copies = facts.awardAt[i]?.copies ?? null;
    const count = copies ?? 1;
    const printed = copies !== null;
    const note =
      atLevel == null ? "level unresolved" : a.copies && !printed ? "rank count not read; one is granted" : (a.note ?? "");
    return Array.from({ length: count }, () => ({
      atLevel: atLevel ?? 0,
      kind: "fixed",
      ref: a.ref,
      ...(a.needs ? { needs: a.needs } : {}),
      name: "",
      note,
    }));
  });
  // What each level grants, where the page prints it as a column of the progression.
  awards.push(...facts.abilities);

  // The proficiency picks the class gains, each a ChoiceSpec award: a class pick or a general one.
  if (facts.gains) {
    for (const { atLevel, kind } of facts.gains) {
      awards.push({
        atLevel, kind: "choice", ref: "", name: "",
        choice: kind === "class"
          ? { from: "classInventory", filter: "proficiencies", count: 1, refs: [], label: "Class proficiency" }
          : { from: "generalList", filter: "any", count: 1, refs: [], label: "General proficiency" },
        note: "",
      });
    }
    awards.sort((a, b) => a.atLevel - b.atLevel);
  }

  // Languages: the tongues the page states with the open picks beside them, else the human
  // default — one open homeland pick beside the common tongue — and the open picks the page
  // states on top. Bookless (no body), both stay empty.
  // See docs/importer/DECISIONS.md, "2026-08-16 — who speaks which: read off the spread, defaulted off the chapter".
  const languages = facts.languages ?? { granted: hasBody && commonName ? [commonName] : [], count: (hasBody ? 1 : 0) + facts.bonus };
  // The race this class is an expression of, declared in the register; the race's own page does not decide it.
  const raceKey = entry.meta?.race ?? null;

  // What the class is trained to fight with, carried as an effect the actor
  // reads through the class item it holds. A cookbook entry states it by the
  // positions of its words in the bounded training box and is read through them
  // alone (`readTrainingReads`); an entry with no `reads` states none.
  const training = entry.training?.reads ? readsTraining(entry.training, f.trainingProse, id) : null;

  // The printed starting templates: the roll bands and castes are the cells'; each row's name and
  // annotation are stated (`templateNames`), its abilities are `setTemplateAbilities`'s and its
  // gear `setTemplateGear`'s, so the rows leave here with none.
  const templates = (f.templates?.rows ?? []).map((row, i) => {
    const band = row.cells.band ?? {};
    const named = facts.templateNames[i];
    return {
      rollMin: band.min ?? 1,
      rollMax: band.max ?? band.min ?? 1,
      name: named?.name ?? "",
      annotation: named?.annotation ?? "",
      caste: String(row.cells.caste ?? "").trim(),
      abilities: [],
      items: [],
      spells: [],
      gp: 0,
      sp: 0,
      enc: "",
      alt: "",
    };
  });

  // The class heading's read name, else the entry's label; a class printed in
  // an earlier edition carries that edition in its name.
  const name = editionName(printedNameOf(node, entry.name), edition);
  return {
    name,
    type: CLASS_ITEM_TYPE,
    ...(entry.icon ? { img: entry.icon } : {}),
    system: {
      key: editionKey(entry.meta?.key ?? slug(entry.name), edition),
      description: entryText(node, id, cite),
      requirements: [...facts.requirements],
      keyAttributes: [...facts.keyAttributes],
      ...(typeof f.maximumLevel === "number" ? { maximumLevel: f.maximumLevel } : {}),
      hitDie: String(f.hitDie ?? "").trim(),
      levels,
      ...builtOn(entry.build),
      ladders,
      saveChassis: entry.meta?.chassis?.saves ?? "",
      attackChassis: entry.meta?.chassis?.attack ?? "",
      factored: !!entry.meta?.factored,
      core: !!entry.meta?.core,
      // How much Intellect bonus this class's printed templates already spend,
      // so chargen does not offer it a second time and withholds what a lower
      // Intellect cannot hold (RR 23).
      templatesAssumeIntBonus: facts.templateInt,
      saves: [...facts.saves],
      attack: [...facts.attack],
      cleaves: facts.cleaves,
      casting,
      inventory: {
        classProfs: [...facts.classProfs],
        powers: [...new Set(awards.map((a) => a.ref).filter((ref) => ref.startsWith("def.power.")))],
        skills: facts.skills,
      },
      unresolvedProfs: [...facts.unresolvedProfs],
      awards,
      languages,
      templates,
      // The class's mutually exclusive options: its printed variant table where
      // the spread prints one.
      paths: facts.paths,
    },
    ...(training ? { effects: [trainingEffect({ name }, training)] } : {}),
    flags: {
      [MODULE_ID]: {
        cookbook: sourceStamp({
          id, cite, book: String(entry.book ?? "") || undefined,
          // The edition a class is printed in and the cookbook id of its
          // sibling in the other edition, which the class sheet links to.
          ...(edition ? { edition, ...(entry.meta?.convertedBy ? { sibling: entry.meta.convertedBy } : {}) } : {}),
        }, { run: false, require: ["id", "cite"] }),
        // Which race these tongues belong to, so the race document is brought in step.
        ...(raceKey ? { tongues: { race: raceKey } } : {}),
        minted: true,
      },
    },
  };
}

/**
 * The training a cookbook entry's `reads` point at, read from its bounded
 * box's text (`training-terms.mjs`). A read whose word is not in the
 * vocabulary for its group leaves that whole group blank, noted
 * (`noteBlank`); null where nothing was read.
 */
function readsTraining(training, text, id) {
  const { training: read, missing } = readTrainingReads(training, text);
  if (missing.length) {
    noteBlank(
      id,
      `training word(s) did not read at the stated positions, their groups left blank: ${missing.map((m) => `${m.group} word ${m.at} "${m.words}"`).join("; ")}`,
    );
  }
  const known = knownWeaponGrants(read.weapons);
  if (known.dropped.length) noteBlank(id, `weapon grant(s) the weapon table does not hold, left out: ${known.dropped.join(", ")}`);
  const kept = { ...read, weapons: known.weapons };
  return trainingIsBlank(kept) ? null : kept;
}

/**
 * A class's path groups with each option's weapon grants as the world's weapon
 * table can hold them (`knownWeaponGrants`); a grant it does not hold is left
 * out and noted (`noteBlank`).
 */
function guardPaths(paths, id) {
  return (paths ?? []).map((group) => ({
    ...group,
    options: (group.options ?? []).map((option) => {
      if (!option.training) return option;
      const known = knownWeaponGrants(option.training.weapons);
      if (known.dropped.length) noteBlank(id, `path option ${option.key}'s weapon grant(s) the weapon table does not hold, left out: ${known.dropped.join(", ")}`);
      return { ...option, training: { ...option.training, weapons: known.weapons } };
    }),
  }));
}

/**
 * The class's training as one embedded, transferring Active Effect carrying
 * weapon, armour and style proficiency together; `training-logic.mjs` builds
 * the changes, so what the importer writes is what the class sheet edits.
 */
export function trainingEffect({ name: called }, training) {
  const name = game.i18n?.format ? game.i18n.format("ACKS-CLASSES.training.classEffect", { class: called }) : `${called} Combat Training`;
  return { ...classTrainingData(name, training), flags: { [MODULE_ID]: { minted: true } } };
}

/**
 * One class-meta entry's node, pressed once per run (`class-meta-records.mjs`
 * names the entries); null without its book, for an entry the transform does
 * not list, or where the read failed (a partial read is taken only with
 * `partial`). A read that throws is the caller's.
 */
async function classMetaNode(id, { partial = false } = {}) {
  if (!classMeta.serves(id)) return null;
  return classMeta.nodeOf(await pressEntry(id, { partial }), id, { partial });
}

/**
 * A per-class list entry's node (the spell-repertoire and invocation pages), or
 * null when it read no field beyond the `name` and `description` every press
 * puts. A band or title that did not read is noted, as `what` counts them, and
 * the rest still bind: one class's list is not the price of another's.
 */
function classMetaListNode(node, id, what) {
  if (!node || !Object.keys(node.fields).some((field) => field !== "name" && field !== "description")) return null;
  if (!node.ok) noteBlank(id, `${node.misses} ${what} did not read; the rest bind.`);
  return node;
}

/**
 * A title resolver over `pairs` (`[key, name]`, a `titleIndex`'s input) that
 * also answers a printed name by the `printKey` of its letters, for the entries
 * `keyed` (`[key, printKey]`) ships without its words: the name arrives only
 * at import, so the register holds a neutral label and a locator, and a class's
 * printed list can still name it. The whole name and its plural-dropped form
 * are tried first, exactly as `titleIndex` does.
 */
export function keyedTitleIndex(pairs, keyed = []) {
  const base = titleIndex(pairs);
  const byKey = new Map();
  for (const [key, hash] of keyed) if (hash && !byKey.has(hash)) byKey.set(hash, key);
  const resolve = (name) => {
    const hit = base.resolve(name);
    if (hit) return hit;
    const k = printKey(name);
    return (k && byKey.get(k)) || null;
  };
  return { has: (name) => resolve(name) != null, resolve, size: base.size + byKey.size };
}

/**
 * The register's spell titles as a resolver, so a class binds its printed
 * names to entry ids; an entry located by a hash answers to the key of its
 * printed title.
 */
const spellTitleIndex = () => {
  const entries = [...spellEntries()];
  return keyedTitleIndex(
    entries.map(([sid, e]) => [sid, e.name]),
    entries.map(([sid, e]) => [sid, e.fields?.name?.op === "heading" ? e.fields.name.hash : null]),
  );
};

/**
 * One class's printed repertoire off the executed repertoire pages:
 * `[{tradition, level, names}]`, one row per list the pages print for it.
 * A grid `<class>.<tradition>L<levels>` holds the printed numbers as row
 * labels and a name column `L<level>` per level the table prints abreast;
 * the executor nests the class's grids under its key. Empty for a class the
 * pages do not print, or with no pages read.
 */
export function classRepertoireFor(node, className) {
  const cls = spellNameKey(className);
  if (!cls) return [];
  const out = [];
  const read = (key, grid) => {
    const m = /^([a-z]+)L(\d+)$/i.exec(key);
    if (!m) return;
    const byLevel = new Map();
    for (const row of grid?.rows ?? []) {
      for (const [ck, v] of Object.entries(row.cells ?? {})) {
        const lm = /^L(\d)$/i.exec(ck);
        const name = String(v ?? "").trim();
        if (!lm || !name) continue;
        const level = parseInt(lm[1], 10);
        (byLevel.get(level) ?? byLevel.set(level, []).get(level)).push(name);
      }
    }
    for (const [level, names] of byLevel) out.push({ tradition: m[1].toLowerCase(), level, names });
  };
  for (const [field, value] of Object.entries(node?.fields ?? {})) {
    const dot = field.indexOf(".");
    if (dot < 0) {
      if (spellNameKey(field) !== cls) continue;
      for (const [key, grid] of Object.entries(value ?? {})) read(key, grid);
    } else if (spellNameKey(field.slice(0, dot)) === cls) {
      read(field.slice(dot + 1), value);
    }
  }
  return out.sort((a, b) => a.level - b.level);
}

/**
 * One class's printed invocations off the executed invocation pages, in the
 * shape `classRepertoireFor` returns: `[{tradition, level, names}]`. The
 * executor nests, per class key, `title<n>` (the printed title) and `tag<n>`
 * (the level tag set under it, a tradition word then the level); a title with
 * no readable tag is left out, and titles sharing a tradition and level are one
 * list, in printed order. Empty for a class the pages do not print.
 */
export function classInvocationsFor(node, className) {
  const cls = spellNameKey(className);
  if (!cls) return [];
  const lists = new Map();
  for (const [field, parts] of Object.entries(node?.fields ?? {})) {
    if (spellNameKey(field) !== cls) continue;
    for (const [key, title] of Object.entries(parts ?? {})) {
      const m = /^title(\d+)$/.exec(key);
      const name = String(title ?? "").trim();
      const tag = m ? /^\s*([a-z]+)\s*(\d+)/i.exec(String(parts[`tag${m[1]}`] ?? "")) : null;
      if (!name || !tag) continue;
      const tradition = tag[1].toLowerCase();
      const level = parseInt(tag[2], 10);
      const held = lists.get(`${tradition}:${level}`) ?? lists.set(`${tradition}:${level}`, { tradition, level, names: [] }).get(`${tradition}:${level}`);
      held.names.push(name);
    }
  }
  return [...lists.values()].sort((a, b) => a.level - b.level);
}

/**
 * The spell-list references one casting row takes from a class's printed
 * repertoire: the entry ids `titles` resolves each printed name to, for the
 * lists whose tradition the row is — every list when the class casts one
 * tradition (`only`). A name no title answers is noted and left out; a row
 * that resolves nothing keeps an empty list, and the picker offers the
 * tradition whole.
 */
function repertoireRefs(repertoire, titles, row, only, who) {
  if (!repertoire?.length || !titles) return [];
  const keys = new Set([spellNameKey(row.key), spellNameKey(row.label)].filter(Boolean));
  const refs = [];
  const seen = new Set();
  const missing = [];
  for (const list of repertoire) {
    if (!only && !keys.has(spellNameKey(list.tradition))) continue;
    for (const name of list.names) {
      const sid = titles.resolve(name);
      if (!sid) {
        missing.push(name);
        continue;
      }
      if (seen.has(sid)) continue;
      seen.add(sid);
      refs.push(sid);
    }
  }
  if (missing.length) noteBlank(who, `${missing.length} repertoire name(s) match no spell entry: ${missing.join("; ")}`);
  return refs;
}

/** Every imported class the library holds, whichever run wrote it. */
async function heldImportedClasses() {
  return importedDocs("Item", { type: CLASS_ITEM_TYPE });
}

/**
 * Bring the race documents' tongues in step with what the class spreads read,
 * so a custom class built on a race document gets the same tongues the race's
 * imported classes do. Only a race whose list is still empty is written; a
 * Judge's edit is never replaced. Races and classes arrive in either order,
 * so `syncHeldRaceTongues` reads every held class.
 */
async function syncRaceTongues(classDocs) {
  const items = await importedDocs("Item", { type: RACE_TYPE });
  const raceOf = (label) => {
    const key = slug(label);
    return items.find((i) => slug(i.system?.key) === key || slug(i.name) === key);
  };
  for (const doc of classDocs ?? []) {
    const label = doc?.flags?.[MODULE_ID]?.tongues?.race;
    const granted = doc?.system?.languages?.granted ?? [];
    if (!label || !granted.length) continue;
    const race = raceOf(label);
    if (!race || (race.system?.languages?.granted ?? []).length) continue;
    await race.update({ "system.languages": { granted, count: 0 } });
  }
}

/**
 * Fill every race whose list is empty from the held imported classes that
 * name it. Idempotent, since it writes only an empty list, so a class run
 * calls it whether or not the run made a class.
 */
export async function syncHeldRaceTongues() {
  return syncRaceTongues(await heldImportedClasses());
}

/**
 * Load what every class build shares for one run and return the build step both
 * the import and the repair take: `(id, entry, node)` resolves to `{built, templates}` (the class, and its
 * printed template rows, which are bundles of their own), or
 * to `{reason}` where a class whose progression is a set of stored tables
 * (`entry.classTables`) has a table that did not read (`readForImport`'s
 * reasons). Nothing is built from a partial read: the caller passes the class
 * over. A class with no tables is `bindClass` as it always was. The
 * weapon rows are read first: a class's grants name weapons the rows place.
 * @returns {Promise<(id: string, entry: object, node: object | null) => Promise<{built?: {system: object}, templates?: object[], reason?: string}>>}
 */
async function classBuilder() {
  await Promise.all([ensure(BUILDER_DOC_ID), rowsSettled()]);
  const commonName = classMeta.commonTongue(await classMetaNode("def.classmeta.startingTongues"), cookbookEntry("def.classmeta.startingTongues")?.entry);
  const repertoires = classMetaListNode(await classMetaNode("def.classmeta.spellRepertoires", { partial: true }), "def.classmeta.spellRepertoires", "repertoire band(s)");
  const invocations = classMetaListNode(await classMetaNode("def.classmeta.invocationLists", { partial: true }), "def.classmeta.invocationLists", "invocation title(s)");
  const spellTitles = spellTitleIndex();
  const helpers = { buildXp, intFrom, capFirst };
  const listsFor = (name) => [...classRepertoireFor(repertoires, name), ...classInvocationsFor(invocations, name)];
  return async (id, entry, node) => {
    let recipe = null;
    if (entry.classTables && node) {
      const tables = {};
      for (const [role, tableId] of Object.entries(entry.classTables)) {
        const read = await readForImport(tableId);
        if (!read.node) return { reason: read.reason };
        tables[role] = read.node;
      }
      recipe = catClassRecipe({ entry, node, tables, helpers, surfaces: abilitySurfaceIndex(), builderTables: worldBuilderTables(), id });
      if (!recipe) return { reason: "no-match" };
    } else if (node && servesClassFacts(entry)) {
      // A class of a book that states every fact by position takes them all from its transform.
      recipe = classFactsRecipe({ entry, node, surfaces: abilitySurfaceIndex(), helpers, id });
    }
    // A class whose templates state their Proficiencies cells by position
    // (`templateProfs`) takes those abilities from the transform; the binder is
    // handed the node with the cells blank, so no reader runs on them.
    const profRows = entry.templateProfs && node ? templateAbilities({ entry, node, surfaces: abilitySurfaceIndex(), id }) : null;
    // A class whose templates state their Starting Equipment cells by position
    // (`templateGear`) takes that gear from the transform the same way; the
    // binder is handed the cells blank and writes no gear.
    const gearRows = entry.templateGear && node ? templateGear({ entry, node, id }) : null;
    const forBinder = profRows ? withoutProfCells(node) : node;
    const built = bindClass(entry, gearRows ? withoutGearCells(forBinder) : forBinder, id, {
      commonName,
      spellTitles,
      printedRepertoire: listsFor(entry.name),
      listsOf: Object.fromEntries((entry.casting ?? []).flatMap((t) => (t.listOf ? [[t.listOf, listsFor(cookbookEntry(t.listOf)?.entry?.name)]] : []))),
      recipe,
    });
    if (profRows) setTemplateAbilities(built, profRows);
    if (gearRows) setTemplateGear(built, gearRows);
    built.system.paths = guardPaths(built.system.paths, id);
    if (recipe) built.system.awards = [...built.system.awards, ...recipe.awards];
    const { templates, ...system } = built.system;
    return { built: { ...built, system }, templates };
  };
}

/** The class entries' spec for `pressedNode`: the transform's list of books and its fold of a press. */
const CLASS_SPEC = Object.freeze({
  label: "classes",
  noun: "class",
  serves: classRecords.serves,
  node: classRecords.nodeOf,
});

/**
 * GM: import every class the cookbook holds that this world does not.
 *
 * `only`, a Set of cookbook ids, narrows the pass to those entries: the entry
 * picker rebuilds exactly what it deleted. The same option narrows the other
 * entry-driven importers.
 */
export async function importClasses({ only = null } = {}) {
  // The macro that runs this is executable by every seat; the guard stops a
  // player with item-creation rights importing every class by pressing it.
  if (!game.user.isGM) return notifyGuidance("warn", notice("gmItems"));
  if (!CONFIG.Item.dataModels?.[CLASS_ITEM_TYPE]) {
    notifyFault("warn", notice("typeMissing", { kind: said("kind.classes") }));
    return [];
  }
  const made = [];
  const owing = [];
  /** @type {Map<string, object[]>} */
  const printed = new Map();
  const keep = (/** @type {unknown} */ id, /** @type {unknown} */ templates) => printed.set(String(id), /** @type {object[]} */ (templates ?? []));
  let skipped = 0;
  const passed = passedOver();
  const build = /** @type {ClassBuild} */ (await classBuilder());
  for await (const [id, entry] of counted("classes", wantedRows(CLASS_SPEC, classEntries(), only))) {
    const have = await importedItem(id);
    if (have) {
      skipped++;
      // A class whose templates an import never came to is read again for them alone.
      if (isUnfinished(have) === TEMPLATES_OWED) {
        const { node } = await pressedNode(id, CLASS_SPEC);
        if (node) {
          const { templates } = await build(id, entry, node);
          keep(id, templates);
          owing.push(have);
        }
      }
      continue;
    }
    const doc = await claimImport(id, async () => {
      const { node, reason } = await pressedNode(id, CLASS_SPEC);
      if (!node) return passed.count(reason);
      const { built, templates, reason: unread } = await build(id, entry, node);
      if (!built) return passed.count(unread);
      keep(id, templates);
      const folder = (await ensureItemFolder(id))?.id ?? null;
      return createDoc(Item, { ...built, folder }, { unfinished: templates?.length ? TEMPLATES_OWED : false });
    });
    if (doc) made.push(doc);
  }
  await syncHeldRaceTongues();
  await materializeClassTemplates([...owing, ...made], printed);
  ui.notifications?.info(
    importNotice("classes", made.length, skipped, passed.lines),
  );
  return made;
}

/** The mark of a class whose starting templates are still to be made. */
const TEMPLATES_OWED = "templates";

/**
 * Write the starting templates of a set of class documents: each printed
 * row becomes a core `bundle` Item of repairable documents on the
 * class's own shelf, and the class gains a RollTable linking them. With no
 * printed rows the bundles there are have the names they still wait for looked
 * up again, and nothing else. The classes feature owns both; this side only
 * names the shelves and the folders on them, so a package lands beside the
 * library it was built from: its bundles filed `Class Templates / <Class>`, the
 * descriptions and copies it shares with other classes `Class Templates / Shared`.
 * @param {Item.Stored[] | null} docs
 * @param {Map<string, object[]> | null} [printed] each class's printed rows, by cookbook id
 */
async function materializeClassTemplates(docs, printed = null) {
  const totals = { created: 0, relinked: 0, skippedEdited: 0, unresolved: 0 };
  let touched = 0;
  const rowsOf = (/** @type {{flags?: Record<string, {cookbook?: {id?: string}} | undefined>}} */ doc) => printed?.get(doc.flags?.[MODULE_ID]?.cookbook?.id ?? "") ?? [];
  const tableOf = (/** @type {{system?: {templateTable?: string}}} */ doc) => doc.system?.templateTable;
  const rows = (docs ?? []).filter((doc) => doc.type === CLASS_ITEM_TYPE && Boolean(printed ? rowsOf(doc).length : tableOf(doc)));
  for await (const doc of countedDocs("class templates", rows)) {
    if (!stillHeld(doc)) continue;
    const line = lineOfData(doc);
    const pack = await packFor("Item", line);
    const tablePack = await packFor("RollTable", line);
    const folder = printed ? ((await ensureFolderPath("Item", ["Class Templates", doc.name], line))?.id ?? null) : null;
    const sharedFolder = (await ensureFolderPath("Item", ["Class Templates", "Shared"], line))?.id ?? null;
    const tableFolder = printed ? ((await ensureFolderPath("RollTable", ["Class Templates"], line))?.id ?? null) : null;
    const options = { folder, sharedFolder, tableFolder, pack, tablePack };
    const report = printed ? await materializeTemplates(doc, rowsOf(doc), options) : await fillTemplates(doc, options);
    for (const key of Object.keys(totals)) totals[key] += report?.[key]?.length ?? 0;
    if (printed) await finished(doc);
    touched++;
  }
  return touched ? totals : null;
}

/**
 * GM: put a document behind every name the classes' starting templates still
 * wait for. Runs after the imports that bring gear and spells in, off the
 * documents already in the world, with no book connected.
 */
export async function importTemplatePackages() {
  if (!game.user.isGM) return notifyGuidance("warn", notice("gmItems"));
  const targets = (await importedDocs("Item", { type: CLASS_ITEM_TYPE })).filter((i) => Boolean(i.system?.templateTable));
  if (!targets.length) {
    ui.notifications?.info(notice("noTemplateRows"));
    return null;
  }
  const totals = await materializeClassTemplates(targets);
  ui.notifications?.info(
    notice("templatePackages", { created: totals.created, relinked: totals.relinked, edited: totals.skippedEdited }),
  );
  return totals;
}

/**
 * What the class update's confirm asks.
 *
 * @param {number} readable the classes to rewrite
 * @param {number} closed the classes whose book is not open here
 * @returns {string}
 */
function updateClassesText(readable, closed) {
  const say = (/** @type {string} */ part, /** @type {number} */ n) => `<p>${game.i18n.format(`${LANG_PREFIX}.ui.updateClasses${part}`, { n })}</p>`;
  return `${say("Text", readable)}${closed ? say("Closed", closed) : ""}`;
}

/**
 * Re-execute and REWRITE every imported class document's generated surface
 * (name, img, the `system` fields the build names, its minted effects) through
 * `refreshImported` under `REPAIR.class`. The update merges: an array the
 * build names is written whole, and a field it does not name stays, the
 * class's builder fields and race link among them. Hand edits to what the
 * build names are replaced, and the confirm says so. Three things stay: a
 * description a Judge wrote in, an effect a Judge took over (the training
 * editor unmints what it writes), which also stops the build's twin of it
 * being added, and a level's experience or title the build could not read.
 *
 * A class whose book is not open on this seat, or whose entry read nothing, is
 * left as it is: this write takes the build's rows whole.
 *
 * @param {object} [opts]
 * @param {Set<string>|null} [opts.only] cookbook ids to consider; every class when null
 * @param {boolean} [opts.confirm] ask before writing
 * @param {object|null} [opts.repair] a `repairTally` to count into
 * @returns {Promise<number>} how many classes were rewritten
 */
export async function cookbookUpdateClasses({ only = null, confirm = true, repair = null } = {}) {
  if (!game.user.isGM) return notifyGuidance("warn", notice("gmRewrites"));
  const byId = new Map(classEntries());
  /** @type {{flags: Record<string, {cookbook: {id: string}}|undefined>}[]} */
  const targets = (await importedDocs("Item", { type: CLASS_ITEM_TYPE })).filter((i) => {
    const cid = i.flags?.[MODULE_ID]?.cookbook?.id;
    return cid && byId.has(cid) && (!only || only.has(cid));
  });
  if (!targets.length) {
    if (!repair) ui.notifications?.info(notice("noClasses"));
    return 0;
  }
  await verifyClaims(targets.map((i) => i.flags[MODULE_ID].cookbook.id));
  const readable = targets.filter((i) => {
    if (readableHere(i.flags[MODULE_ID].cookbook.id)) return true;
    countRepair(repair, "book-closed", i);
    return false;
  });
  const closed = targets.length - readable.length;
  if (!readable.length) {
    ui.notifications?.info(notice("classesClosed", { n: closed }));
    return 0;
  }
  const ok =
    !confirm ||
    (await foundry.applications.api.DialogV2.confirm({
      classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
      window: { title: `${LANG_PREFIX}.ui.updateClassesTitle` },
      content: updateClassesText(readable.length, closed),
      modal: true,
    }));
  if (!ok) return 0;
  // The follow-up passes below take only what this loop rewrote: lending a
  // race's tongues gives back a slot each run, so a class passed over stays out.
  const written = [];
  /** @type {Map<string, object[]>} */
  const printed = new Map();
  let unread = closed;
  const build = await classBuilder();
  for await (const item of countedDocs("classes", readable)) {
    const id = item.flags[MODULE_ID].cookbook.id;
    const entry = byId.get(id);
    const found = cookbookEntry(id);
    const bookId = found ? bookOf(found) : null;
    if (bookId && !listed(CLASS_SPEC, id)) continue;
    const node = bookId ? (await pressedNode(id, CLASS_SPEC)).node : null;
    if (bookId && !node) {
      unread++;
      countRepair(repair, "no-match", item);
      continue;
    }
    const { built: doc, templates, reason } = await build(id, entry, node);
    if (!doc) {
      unread++;
      countRepair(repair, reason, item);
      continue;
    }
    const plan = await repairWrite(item, doc, REPAIR.class, repair);
    countRepair(repair, plan, item);
    if (plan.refused) continue;
    written.push(plan.recreated ?? item);
    printed.set(id, templates ?? []);
  }
  await syncHeldRaceTongues();
  // A template nobody edited is written again from the page; an edited one stays.
  await materializeClassTemplates(written, printed);
  ui.notifications?.info(
    runNotice(said("classesUpdated", { n: written.length }), [tallied("classesUnread", unread)]),
  );
  return written.length;
}
