/**
 * Importing runtime: importing one actor or a batch, with the abilities and companions it resolves.
 * The facade ../importing.mjs re-exports what the rest of the module imports by name.
 */
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { entryText, sumsUpdate } from "../prose.mjs";
import { noteBlank, noteLost, noteUnfound } from "../blank-reads.mjs";
import { playStamp } from "../held-edits.mjs";
import { asMinted, stampPlay } from "../refresh.mjs";
import { setAsideMinted } from "../earlier-ids.mjs";
import { printedNameOf } from "../printed-name.mjs";
import { spellReplacementOf } from "../poi-binding.mjs";
import { recipeReadStamp } from "../ecology-recipe.mjs";
import { BOOKS } from "../books.mjs";
import { convertName } from "../executor.mjs";
import { storedForm } from "../../lib/stored-form.mjs";
import { progressBar } from "../progress.mjs";
import { stableDocId } from "../adventure-binding.mjs";
import { unreadRecord, unreadOfStatline } from "../unread-figures.mjs";
import { monsterSaveRow } from "../../monsters/save-progressions.mjs";
import { pressAbility } from "../ability-press.mjs";
import { serves, abilityDocument } from "../transforms/ability-effects.mjs";
import { weaponsOf } from "../transforms/ax3-weapons.mjs";
import { LINE, statedLine } from "../transforms/line-figures.mjs";
import { equipmentOf } from "../transforms/person-equipment.mjs";
import { personFactsOf } from "../transforms/person-facts.mjs";
import { sheetValuesFromStatline, asPrintedBlock, abilityLabel, classBehindQualifier, classBeforeOf, alternativesHeld, ownedChoice } from "../character-binding.mjs";
import { slug, ITEM_TYPE } from "../../lib/vocab.mjs";
import { lineOfData, data, ctx, cookbookEntry, bookOf, characterEntry, spellEntries, stampForEntry, bookLabel } from "./state.mjs";
import { coreSlotsPatch, spellPayload } from "../../magic/repertoire.mjs";
import { sourceStamp } from "../../lib/source-stamp.mjs";
import { importSpellEntry } from "./variations.mjs";
import { noticingOwed, oweEntry, pictureOwed } from "./read.mjs";
import { listed, pressedNode } from "./entry-import.mjs";
import { linkForms, otherFormOf } from "../creature-forms.mjs";
import { firstFormOf } from "../transforms/second-forms.mjs";
import {
  packOptsFor, isRewriting, keepsJudgeProse, createDoc, importedIndex, claimImport, claimActorImport, importedActor, importedIdSet,
  primaryTypeOf, actorFolderFor, prepareFolders, IMPORT_CONCURRENCY, ensureItemFolder, isDeferral,
} from "./target.mjs";
import { allAbilities, idForName, abilityNameIndex, loadedAbilityIndex, reportGuess } from "./abilities.mjs";
import {
  mintLeaderTemplate, importFamily, importTemplate, deferTarget,
  bindLegacyMonster, bindNpc, artWanted, MONSTER_SPEC, entryPicture, buildPicture, monsterBuild,
} from "./monster.mjs";
import { laddersForEntry, liftBookSpells, abilitySurfaceIndex } from "./classes.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { characterSheetSets, refuseThrow } from "../../character-sheet/rules.mjs";
import { notice, unreadBook } from "../notice.mjs";

/**
 * Run a list of entry ids through importOne with a progress bar, at most
 * IMPORT_CONCURRENCY at a time; returns how many produced an actor.
 *
 * Errors are per entry: a failed one is logged and the batch carries on. The
 * workers share one iterator, so a slow entry never holds up the next.
 */
export async function importMany(ids, label) {
  const total = ids.length;
  const bar = progressBar(label, total);
  let done = 0;
  try {
    // Every id names its own book and destination folder; the tree is built up
    // front so the workers only read the cache.
    await prepareFolders("Actor", ids);
    const it = ids[Symbol.iterator]();
    const worker = async () => {
      for (let n = it.next(); !n.done; n = it.next()) {
        const id = n.value;
        const found = cookbookEntry(id);
        const bookId = bookOf(found);
        const folder = await actorFolderFor(id, found);
        const actor = await importOne(bookId, id, folder?.id ?? null).catch(
          (/** @type {unknown} */ err) => {
            if (!isDeferral(err)) {
              noteLost(id);
              console.error(`${MODULE_ID} | import ${id}`, err);
            }
            return null;
          },
        );
        if (actor) done++;
        bar.step(found?.entry?.name ?? id);
      }
    };
    // What the batch could not read for want of the PDF is said once, when it ends.
    await noticingOwed(() => Promise.all(Array.from({ length: Math.min(IMPORT_CONCURRENCY, total || 1) }, worker)));
  } finally {
    bar.finish(label);
  }
  return done;
}

/** Tells the Judge an entry was skipped because its book cannot be read on this seat; `refusal` is the book's own message, where it gave one. */
function sayClosed(name, bookId, refusal) {
  notifyGuidance("warn", notice("entryClosed", { name, unread: unreadBook(bookLabel(bookId), refusal) }));
}

/** @typedef {import("../creature-forms.mjs").FormActor} FormActor */

/**
 * Imports one actor entry from a book the seat has open; returns the created
 * actor, or null when the entry is passed over. A creature printed in two forms
 * brings the other form's sheet with it, each listed on the other's Variants;
 * two workers that reach the pair at once share the one build of each. A creature
 * is claimed, so one an adventure's reprint made earlier in the run is not made again.
 * @param {unknown} bookId
 * @param {unknown} id
 * @param {unknown} folderId
 * @returns {Promise<FormActor|null>}
 */
export async function importOne(bookId, id, folderId) {
  // The two forms of one page share its one read.
  const held = new Map();
  /** @type {(form: unknown) => Promise<FormActor|null>} */
  const build = (form) => importEntry(bookId, form, folderId, held);
  const found = /** @type {{entry?: {kind?: string}}|null} */ (cookbookEntry(id));
  const other = otherFormOf(found);
  /** @type {(form: unknown) => Promise<FormActor|null>} */
  const claimed = (form) => claimActorImport(form, () => build(form));
  if (!other) return found?.entry?.kind === "kind.monster" ? claimed(id) : build(id);
  const [actor, otherActor] = await Promise.all([claimed(id), claimed(other)]);
  if (actor && otherActor) await linkForms(actor, otherActor);
  return actor;
}

/** Imports one actor entry, routing each kind to its binder. */
async function importEntry(bookId, id, folderId, held) {
  const found = cookbookEntry(id);
  // Adventure kinds route to their own binders; journals/tables have their own
  // importers and are never built here.
  const kind = found?.entry?.kind;
  if (kind === "kind.npc" || kind === "kind.pregen" || kind === "kind.monsterLegacy") return importAdventureActor(bookId, id, folderId);
  if (kind === "kind.monsterTemplate") return importTemplate(bookId, id, folderId);
  if (kind === "kind.monsterFamily") return importFamily(bookId, id, folderId);
  if (kind && kind !== "kind.monster") return null;
  // Skip the `art` op outright when the file is already on disk — see
  // docs/importer/DECISIONS.md, "The art op is skipped when the picture is
  // already on disk".
  const artOnDisk = await ctx.cachedArt?.(firstFormOf(id) ?? id).catch(() => null);
  const built = await monsterBuild(id, { opts: artOnDisk ? { skipOps: ["art"] } : {}, held });
  const { node, reason, refusal, bound, extras, recipe, source } = built;
  if (!node) {
    if (reason === "needs-pdf") return void oweEntry(bookId, id);
    if (reason === "book-closed") {
      sayClosed(found.entry.name, bookId, refusal);
      return null;
    }
    ui.notifications.warn(notice("pageMismatch", { name: found.entry.name }));
    return null;
  }
  // Prose routes to the Full Monster Sheet's extras flag, never to
  // system.details.biography.
  const { system, items, flags, prototypeToken } = bound;

  // FILE IT NOW: the stat block's type decides the destination, and nothing
  // afterwards does.
  const typed = primaryTypeOf(node);
  const folder = (await actorFolderFor(id, found, { type: typed }))?.id ?? folderId;

  // One create carries the embedded items, the cookbook id and the extras. Art
  // follows separately: it needs the uploaded file path.
  const actor = await createDoc(Actor, {
    // A person's row ships a neutral label; the name is the page's own.
    name: printedNameOf(node, found.entry.name),
    type: "monster",
    folder,
    system,
    ...(prototypeToken ? { prototypeToken } : {}),
    // Merged, so an embedded shared ability keeps its cookbook id, which marks
    // it as the shared one.
    items: items.map((i) => ({
      ...i,
      flags: { ...(i.flags ?? {}), [MODULE_ID]: { ...(i.flags?.[MODULE_ID] ?? {}), minted: true } },
    })),
    flags: {
      ...(flags ?? {}),
      // The stat block's type also rides on this module's flag: monsters are
      // filed by it, and one with no extras has nothing else to group on.
      [MODULE_ID]: {
        ...((flags ?? {})[MODULE_ID] ?? {}),
        // The recipe as read is stored whole beside the parts a hand may change.
        cookbook: stampForEntry(found, { id, cite: found.entry.cite, ...(typed ? { type: typed } : {}), ...recipeReadStamp(recipe) }),
        extras,
      },
    },
  });
  // Foundry returns undefined on a schema-validation failure instead of throwing.
  if (!actor) {
    ui.notifications.warn(notice("statsRejected", { name: found.entry.name }));
    return null;
  }
  // Gated on the RECIPE asking for art, not on the op having run — see
  // docs/importer/DECISIONS.md, "The art op is skipped when the picture is
  // already on disk". An art read left unread (no PDF here) imports nothing and is counted as owed.
  const img = artWanted(actor, id) ? await buildPicture(built, bookId) : null;
  if (img) await actor.update({ img, "prototypeToken.texture.src": img });
  if (source === id) await mintLeaderTemplate({ id, found, node, bound, extras, recipe, folder, img: actor.img ?? "" });
  await stampPlay(actor);
  return actor;
}

/** Actor import for kind.npc / kind.monsterLegacy (with the defer rule). */
async function importAdventureActor(bookId, id, folderId) {
  const target = deferTarget(id);
  if (target) {
    // The deferred TARGET id gets its own already-present check — the caller
    // only filtered on the adventure id, and a world that imported the MM
    // entry directly must not get a twin.
    if ((await importedIdSet()).has(target)) {
      ui.notifications.info(notice("defersHeld", { id, target }));
      return null;
    }
    const tb = target.split(".")[0];
    ui.notifications.info(notice("reprinted", { id, book: BOOKS[tb]?.label ?? tb, target }));
    // File it under the book it actually came FROM, not the adventure that
    // pointed at it.
    const tFolder = await actorFolderFor(target);
    return importOne(tb, target, tFolder?.id ?? folderId);
  }
  const found = cookbookEntry(id);
  const { node, reason, refusal } = await pressedNode(String(id), MONSTER_SPEC);
  if (!node) {
    if (reason === "needs-pdf") return void oweEntry(bookId, id);
    if (reason === "book-closed") {
      sayClosed(found.entry.name, bookId, refusal);
      return null;
    }
    ui.notifications.warn(notice("pageMismatch", { name: found.entry.name }));
    return null;
  }
  const kind = found.entry.kind;
  if (characterEntry(found.entry)) {
    const character = await importCharacter(bookId, id, folderId, node, found);
    await adventureActorArt(character, id, found, node);
    return character;
  }
  const stated = kind === "kind.npc" ? statedLine(found.entry, LINE, /** @type {{statline?: import("../transforms/line-figures.mjs").Statline}} */ (node.fields).statline, id) : null;
  const bound = stated ? bindNpc({ fields: { statline: stated } }) : bindLegacyMonster(node);
  await giveSpells(bound, stated?.casts, { id, bookId });
  const sl = bound.statline;
  const classLine = sl?.class ? `<p><em>${sl.class.name} ${sl.class.level}${sl.class.note ? ` (${sl.class.note})` : ""}</em></p>` : "";
  bound.system.details = {
    ...(bound.system.details ?? {}),
    biography: classLine + entryText(node, id, found.entry.cite),
  };
  // Proficiency tokens resolve through the shared ability-provider tiers.
  if (sl?.proficiencies?.length) {
    const { items: profItems, missing } = await resolveAbilities(sl.proficiencies);
    bound.items = [...(bound.items ?? []), ...profItems];
    if (missing.length) noteUnfound(String(id), missing);
  }
  const actor = await createDoc(Actor, {
    // The entry ships an ordinal label; the name is the page's own.
    name: printedNameOf(node, found.entry.name),
    type: "monster",
    folder: folderId,
    system: bound.system,
    // Stamped as the import's own so a repair replaces them and keeps any a Judge added.
    items: (bound.items ?? []).map((i) => ({
      ...i,
      flags: { ...(i.flags ?? {}), [MODULE_ID]: { ...(i.flags?.[MODULE_ID] ?? {}), minted: true } },
    })),
    flags: {
      [MODULE_ID]: {
        cookbook: stampForEntry(found, { id, cite: found.entry.cite, book: bookId, kind }),
        ...(kind === "kind.npc" ? { extras: bound.extras } : {}),
        ...(sl
          ? {
              npc: {
                ...(sl.class ? { class: sl.class } : {}),
                ...(sl.abilities ? { abilities: sl.abilities } : {}),
                ...(sl.equipment ? { equipment: sl.equipment } : {}),
                ...(sl.classAbilities ? { classAbilities: sl.classAbilities } : {}),
                ...(sl.spells ? { spells: sl.spells } : {}),
                ...(sl.hpEach ? { hpEach: true } : {}),
              },
            }
          : {}),
      },
    },
  });
  // The value an unread figure holds is core's own at creation, so it is read back from the created actor;
  // a repair keeps the values an earlier import listed, and clears a list the row no longer needs.
  const earlier = actor?.flags?.[MODULE_ID]?.extras?.derived?.unread ?? [];
  const unread = actor && kind === "kind.npc" ? unreadRecord(unreadOfStatline(sl), (path) => foundry.utils.getProperty(actor, path), found.entry.cite, earlier) : [];
  if (unread.length || earlier.length) await actor.update({ [`flags.${MODULE_ID}.extras.derived.unread`]: unread });
  await adventureActorArt(actor, id, found, node);
  await stampPlay(actor);
  return actor;
}

/**
 * Extracts and uploads the illustration the compiled entry names, the same art
 * path as the monster import. A shipped placement box alone is enough to
 * proceed: the AX books' art never registers on page.objs. A repair in place writes
 * it only where the actor still holds default artwork, and a page left unread (no PDF
 * here) writes nothing and is counted as owed.
 */
async function adventureActorArt(actor, id, found, node) {
  const artInstr = found.entry.fields?.art ?? null;
  if (actor && artInstr && (artInstr.box || node.fields.art) && ctx.uploadPageArt && artWanted(actor, id) && !(await pictureOwed(bookOf(found), node, id))) {
    const img = await entryPicture(id, found.entry, node, bookOf(found));
    if (img) await actor.update({ img, "prototypeToken.texture.src": img });
  }
}

/**
 * The library's name for a printed one, by kind: a class or spell the library
 * answers keeps its name, else the conversion table's rename; a class neither
 * answers is then read behind its qualifier, and pushed to `read` as
 * `{printed, as}`; a proficiency resolves through the ability index, whose
 * aliases carry the older names. A spell renamed to two alternatives the
 * library holds both of is placed as neither: the name stands as written and
 * `oneOf` gains `{printed, target, names}`, once per printed name, unless `owns` says
 * the character already has exactly one of them, which is then the answer.
 * @param {object} matchers the sheet import's `matchClass` and `matchSpell`
 * @param {Array<{printed: string, as: string}>} [read] receives the class reads
 * @param {object} [options]
 * @param {Map<string, {printed: string, target: string, names: string[]}>} [options.oneOf] receives the two-candidate findings
 * @param {(name: string) => boolean} [options.owns] whether the character already holds a spell by that name
 */
function libraryNameFor({ matchClass, matchSpell }, read = [], { oneOf = new Map(), owns = () => false } = {}) {
  const nameIndex = abilityNameIndex();
  const present = new Set(loadedAbilityIndex().keys());
  const renamed = (name, category) => {
    const conv = convertName(data.registers, name);
    return conv?.status === "renamed" && conv.category === category && conv.to ? conv.to : name;
  };
  return (kind, name) => {
    if (kind === "class") {
      if (matchClass(name)) return name;
      const to = renamed(name, "class");
      if (to !== name) return to;
      // The words ahead of an " of " answer by the conversion table as well as by the library.
      const heldAhead = (n) => matchClass(n) ?? ((to) => (to !== n ? { name: to } : null))(renamed(n, "class"));
      const base = classBeforeOf(name, heldAhead) ?? classBehindQualifier(name, matchClass);
      if (base) read.push({ printed: name, as: base });
      return base ?? name;
    }
    if (kind === "spell") {
      if (matchSpell(name)) return name;
      const to = renamed(name, "spell");
      // A conversion that names two spells ("X or Y") resolves to the one the
      // library holds; with none held the target stands as written, and with
      // more than one held it is a finding for the Judge to settle.
      if (to === name) return to;
      const held = alternativesHeld(to, matchSpell);
      if (held.length === 1) return held[0];
      if (held.length > 1) {
        const names = held.map((n) => matchSpell(n)?.name ?? n);
        const chosen = ownedChoice(names, owns);
        if (chosen) return chosen;
        oneOf.set(slug(name), { printed: name, target: to, names });
      }
      return to;
    }
    const guess = idForName(nameIndex, name, present);
    return (guess && cookbookEntry(guess.id)?.entry?.name) || name;
  };
}

/**
 * The library's spell for each name a book prints, an older edition's name read as ACKS II's, and imported from its own
 * book first where the library lacks it; null for a name nothing answers.
 * @param {string[]} printed
 * @param {unknown} bookId
 */
export async function spellDocsNamed(printed, bookId) {
  // Loaded on use, as `importCharacter` loads it.
  const matchers = await import("../../character-sheet/pdf/match.mjs");
  const rename = withPairs(bookId, libraryNameFor(matchers));
  const names = printed.map((name) => rename("spell", name));
  await importSpellsNamed(names, matchers.matchSpell);
  return names.map((name) => matchers.matchSpell(name));
}

/**
 * Give a creature the spells its line states (`statedLine`'s `casts`): the system's slot block and a copy of each named
 * spell, imported from its book first where the library lacks it. A name nothing answers is noted against `id`.
 * @param {{items: object[], system: object}} bound
 * @param {import("../transforms/line-figures.mjs").Spells|undefined} casts
 * @param {object} from
 * @param {unknown} from.id the creature's cookbook id
 * @param {unknown} from.bookId
 */
export async function giveSpells(bound, casts, { id, bookId }) {
  if (!casts) return;
  const docs = await spellDocsNamed(casts.repertoire.flatMap((group) => group.names), bookId);
  // Two printed spells may be one of ACKS II's.
  for (const doc of new Set(docs)) if (doc) bound.items.push(asMinted(spellPayload(doc)));
  const lacking = docs.filter((doc) => !doc).length;
  if (lacking) noteBlank(String(id), `${lacking} of its spells answer to nothing in the library, left to its text`);
  Object.assign(bound.system, coreSlotsPatch(casts.perDay));
}

/**
 * A library naming (`libraryNameFor`) that first answers a spell its book is registered to replace (`spellReplacementOf`).
 * @param {unknown} bookId
 * @param {(kind: string, name: unknown) => string} rename
 * @returns {(kind: string, name: unknown) => string}
 */
function withPairs(bookId, rename) {
  return (kind, name) => {
    const registers = /** @type {{tables?: {spellReplacement?: Parameters<typeof spellReplacementOf>[1]}}|undefined} */ (data.registers);
    const ref = kind === "spell" ? spellReplacementOf(String(name), registers?.tables?.spellReplacement, String(bookId)) : null;
    const paired = ref ? /** @type {{entry?: {name?: string}}|null} */ (cookbookEntry(ref)) : null;
    return paired?.entry?.name ?? rename(kind, name);
  };
}

/** The spell names a derived sheet holds: those in its spell rows and those it found no row for. */
function spellNamesOf({ values, unplaced }) {
  return [
    ...Object.entries(values).filter(([key]) => /^spell\.\d+\.\d+$/.test(key)).map(([, name]) => String(name)),
    ...unplaced.filter((u) => u.kind === "spell").map((u) => u.name),
  ];
}

/**
 * Imports the spells a character names that the library does not hold, each from
 * the book that prints it where that book is open on this seat. A name is looked
 * up among the cookbook's spell entries by the match's own rule, the slug of the
 * entry's name or of an alias authored on it, and a name of two spells ("X or Y")
 * by each alternative (`alternativesHeld`). A closed book, a page that no longer
 * matches and a write that throws leave that spell unimported and the rest
 * unaffected, as `resolveAbilities` treats a proficiency; what stays missing is
 * the report's to list.
 * @param {string[]} names the spell names a derived sheet carries
 * @param {(name: string) => unknown} held the sheet import's `matchSpell`
 * @returns {Promise<number>} how many spells the library now holds that it did not answer for
 */
export async function importSpellsNamed(names, held) {
  const byName = new Map();
  for (const [id, entry] of spellEntries()) {
    for (const printed of [entry.name, ...(entry.aliases ?? [])]) {
      const key = slug(printed);
      if (key && !byName.has(key)) byName.set(key, [id, entry]);
    }
  }
  const wanted = new Map();
  for (const name of names) {
    if (held(name)) continue;
    for (const alt of alternativesHeld(name, (n) => byName.has(slug(n)))) {
      const [id, entry] = byName.get(slug(alt));
      if (!held(alt)) wanted.set(id, entry);
    }
  }
  let imported = 0;
  for (const [id, entry] of wanted) {
    if (await importSpellEntry(id, entry).catch(() => null)) imported++;
  }
  return imported;
}

/**
 * Imports a person the page prints in full as a core character. The shell takes
 * the entry's stable id, so a rebuild keeps every reference to it; the sheet
 * import binds the class at the printed level and writes the scores, hit points
 * and alignment (and the weapons, which a book that states them by position
 * gives through `transforms/ax3-weapons.mjs`); morale is written here, clamped to the system's bounds; the
 * biography carries the page's prose, then the stamped "as printed" block of
 * every figure the class works out differently and every name the library could
 * not answer. Owned by the Judges alone. See docs/importer/DECISIONS.md, "A
 * person the page prints in full becomes a character, and the derivation wins".
 */
async function importCharacter(bookId, id, folderId, node, found) {
  const sl = node.fields.statline ?? {};
  const kind = found.entry.kind;
  const _id = stableDocId(id);
  const shell = {
    _id,
    name: printedNameOf(node, found.entry.name),
    type: "character",
    folder: folderId,
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE },
    flags: { [MODULE_ID]: { cookbook: sourceStamp({ id, book: bookId, kind }, { run: false, require: ["id", "book", "kind"] }) } },
  };
  // A document already under the stable id is this entry's; a second create
  // under it throws a duplicate id. A character answered by a rewrite is held:
  // the create returns it, and the writes below land on it; a biography a Judge
  // wrote in is kept under a decision (`keepsJudgeProse`). A held creature of
  // an entry that is now a character is held the same way, and the create
  // changes it to a character where it stands (`retypeInPlace`). An import
  // outside a rewrite never replaces one: removing a creature a Judge may have
  // edited is the repair's, which asks first, so it is passed over here.
  const { pack } = await packOptsFor("Actor", lineOfData(shell));
  const standingDoc = pack ? game.packs.get(pack)?.index.get(_id) : game.actors.get(_id);
  if (!isRewriting(id) && standingDoc) {
    console.warn(`${MODULE_ID} | ${id}: ${standingDoc.type === "character" ? "a character already stands under its id — skipped." : `a ${standingDoc.type} stands under its id and only a repair makes it a character — skipped.`}`);
    return null;
  }
  const actor = await createDoc(Actor, shell, { keepId: true });
  if (!actor) return null;
  // A character a rewrite holds carries the items an earlier import stamped
  // `minted`; they are removed so the sheet import below grants them afresh
  // and none stands twice, and come back under the ids they had. An item with
  // no stamp is a Judge's and stays, in the container it was put in.
  const underEarlierIds = isRewriting(id) ? await setAsideMinted(actor) : null;
  const standing = new Set(actor.items.map((i) => i.id));
  // Loaded on use: the sheet import's tree registers hooks as it loads, and
  // this module is also loaded where no Foundry runs.
  const [{ importSheet }, matchers, { refreshLoadout }] = await Promise.all([import("../../character-sheet/pdf/apply.mjs"), import("../../character-sheet/pdf/match.mjs"), import("../../equipment/enforce.mjs")]);
  const read = [];
  const oneOf = new Map();
  const rename = withPairs(bookId, libraryNameFor(matchers, read, { oneOf, owns: (n) => !!matchers.ownedNamed(actor, n, [ITEM_TYPE.spell]) }));
  // A pregen's bracketed spellbook fills its repertoire: the piece is read
  // for the spells it holds, each placed at the level the library gives it.
  const bookSpells = (piece) =>
    liftBookSpells([{ name: piece }], { known: (n) => !!matchers.matchSpell(rename("spell", n)) })
      .filter((s) => !s.offer)
      .map((s) => s.name);
  const spellLevel = (n) => matchers.matchSpell(n)?.system?.lvl ?? null;
  // A specialty that lost its opening bracket in the text layer is read as the token it stands for.
  const nameIndex = abilityNameIndex();
  const known = (/** @type {string} */ name) => nameIndex.has(slug(name));
  const rebracketed = (tokens) => tokens?.map((token) => rebracket(String(token).trim(), known));
  const printedLine = {
    ...sl,
    ...(sl.proficiencies ? { proficiencies: rebracketed(sl.proficiencies) } : {}),
    ...(sl.classProficiencies ? { classProficiencies: rebracketed(sl.classProficiencies) } : {}),
  };
  // A book that states its people's weapons by position answers here; null leaves the reading of the line's words.
  const weapons = weaponsOf({ entry: { ...found.entry, book: bookOf(found) }, sl, id });
  // A row that states its equipment by position answers here; null leaves the reading of the line's words.
  const equipment = equipmentOf({ entry: found.entry, sl, id });
  // A person whose class, level, save, proficiencies and spells a row states by position answers here; null leaves the reading of the line's words.
  // A proficiency the library does not answer for stays as printed, so the sheet import reports it as it does any other.
  let surfaces = null;
  const index = () => (surfaces ??= abilitySurfaceIndex());
  const facts = personFactsOf({
    id,
    sl,
    own: found.entry.facts,
    lookup: {
      resolve: (name) => index().byKey.get(slug(name)) ?? { ref: "", name },
      nameOf: (ref) => index().menu.find((m) => m.ref === ref && !m.alias && !m.hash)?.name,
    },
  });
  // A class the library does not answer by its printed words is the library class the row's ref names, and the difference is a read of the name.
  if (facts?.class?.ref && !matchers.matchClass(facts.class.name)) {
    const { findByRef } = await import("../../classes/registry.mjs");
    const named = findByRef(facts.class.ref)?.name ?? cookbookEntry(facts.class.ref)?.entry?.name;
    if (named) facts.class = { ...facts.class, name: named };
  }
  // A class the row states by a part of the printed name (the words before an "of", behind a qualifier), or by a ref, is a read of that name, as `rename` records one.
  const derive = () => {
    if (facts?.class && sl.class?.name && sl.class.name !== facts.class.name) read.push({ printed: sl.class.name, as: facts.class.name });
    return sheetValuesFromStatline(printedLine, { rename, bookSpells, spellLevel, normalSaves: () => monsterSaveRow({ class: "fighter", level: 0 }) ?? {}, weapons, equipment, facts });
  };
  let derived = derive();
  // A spell the library lacks is imported from its book where one is open, and
  // the boxes are derived again so the name is read against the library as it
  // now stands; the class reads and two-spell findings are collected afresh.
  if (await importSpellsNamed(spellNamesOf(derived), matchers.matchSpell)) {
    read.length = 0;
    oneOf.clear();
    derived = derive();
  }
  const { values, morale, unplaced } = derived;
  // The sheet import grants what the library holds, so a proficiency the
  // cookbook supplies is imported first; what nothing supplies is reported
  // below as unmatched.
  await resolveAbilities(facts ? facts.proficiencies.map(abilityLabel) : [...(sl.proficiencies ?? []), ...(sl.classProficiencies ?? [])]);
  await characterSheetSets.aging.load();
  if (!characterSheetSets.aging.inHand()) refuseThrow({ docIds: characterSheetSets.aging.missing() });
  const report = await importSheet({ actor, values, writeDomain: false, unattended: true, record: false, fixedAwards: true });
  // What the sheet import granted is the import's own, stamped so a repair can
  // tell it from an item a Judge gave the character.
  const granted = actor.items.filter((i) => !standing.has(i.id) && !i.flags?.[MODULE_ID]?.minted);
  if (granted.length) await actor.updateEmbeddedDocuments("Item", granted.map((i) => ({ _id: i.id, [`flags.${MODULE_ID}.minted`]: true })));
  await underEarlierIds?.();
  // An equip brings the loadout effect whenever its hook lands, and a repair takes it off and brings it back, so it is
  // settled behind the others on both.
  await refreshLoadout(actor, { last: true });
  const moraleField = actor.system.schema?.getField?.("details.morale");
  // A two-spell rename with both spells held reaches the boxes as its unsplit
  // target, which the sheet import cannot match; its row is the finding's.
  const settling = new Set([...oneOf.values()].map((f) => slug(f.target)));
  const missing = [
    ...[...report.unmatched, ...unplaced].filter((u) => !(u.kind === "spell" && settling.has(slug(u.name)))),
    ...[...oneOf.values()].map((f) => ({ kind: "spell", name: f.printed, oneOf: f.names })),
  ];
  const words = {
    heading: game.i18n.localize(`${LANG_PREFIX}.character.asPrinted`),
    differs: (d) => game.i18n.format(`${LANG_PREFIX}.character.differs`, { printed: d.sheet, inForce: d.inForce }),
  };
  const rows = [
    ...read.map((r) => ({ label: game.i18n.localize(`${LANG_PREFIX}.character.readAs`), text: r.as })),
    ...missing.map((u) => ({
      label: u.oneOf ? game.i18n.format(`${LANG_PREFIX}.character.oneOf`, { names: u.oneOf.join(", ") }) : game.i18n.localize(`${LANG_PREFIX}.character.missing`),
      text: u.name,
    })),
    ...report.noted,
  ];
  const biography = entryText(node, id, found.entry.cite) + asPrintedBlock({ id, statline: sl.text, differences: report.checks, rows }, words);
  const keepBiography = isRewriting(id) && keepsJudgeProse(actor, "system.details.biography", actor.system?.details?.biography, biography, found.entry.cite ?? "");
  await actor.update({
    ...(keepBiography ? {} : { "system.details.biography": biography, ...sumsUpdate(biography, "system.details.biography") }),
    ...(Number.isInteger(morale) && moraleField ? { "system.details.morale": Math.clamp(morale, moraleField.min, moraleField.max) } : {}),
    [`flags.${MODULE_ID}.printed`]: { differences: report.checks.length, missing: missing.length },
  });
  // Recorded after the last write, so a repair tells a character played since from one as imported (`playStamp`).
  await actor.update({ [`flags.${MODULE_ID}.playStamp`]: playStamp(actor.toObject()) });
  return actor;
}

/**
 * Builds, or reuses, the shared ability item for a definition id. Deduped by
 * cookbook id, so every actor referencing a proficiency links to one item.
 * Nothing is imported without the citing book: the entry is passed over
 * (`pressAbility`) and counted into `passed` where a tally is given.
 */
export async function importAbility(id, folderId, { pageCache = null, passed = null } = {}) {
  const found = cookbookEntry(id);
  if (!found) return null;
  // An alias gets its own item: a distinct ability sharing a passage, not a
  // synonym to redirect. It extracts normally and does not stack with the
  // entry it points at.
  return claimImport(id, async () => {
    const { data: built, reason } = await abilityData(id, { folderId, pageCache });
    if (!built) return passed?.count(reason) ?? null;
    return createDoc(Item, built);
  });
}

/**
 * Everything an ability import does except the write, so a bulk run can build
 * every document first and write them in chunks (`createDocs`). Resolves to
 * `{data}`, the creation data with its folder resolved, or to `{data: null, reason}` —
 * `no-entry` when the cookbook does not know the id, `unlisted` when its book is
 * not one the ability transform lists, else `pressAbility`'s reason. See
 * docs/importer/DECISIONS.md, "Writes are batched, because a
 * write costs what the shelf already holds".
 */
export async function abilityData(id, { folderId = null, pageCache = null } = {}) {
  const found = cookbookEntry(id);
  if (!found) return { data: null, reason: "no-entry" };
  const bookId = bookOf(found);
  if (!listed({ label: "ability", serves }, id)) return { data: null, reason: "unlisted" };
  const readOpts = pageCache ? { pageCache: pageCache(bookId) } : {};
  const { records, reason } = await pressAbility(id, readOpts);
  if (reason === "no-match") noteLost(id);
  if (reason) return { data: null, reason };
  const folder = folderId ?? (await ensureItemFolder(id))?.id ?? null;
  const ladders = await laddersForEntry(found.entry, { pageCache });
  const bound = ladders ? { ladders } : {};
  const doc = abilityDocument(found.entry, records, id, bound);
  const extras = doc.flags[MODULE_ID].extras;
  extras.effects = await resolveCompanions(extras.effects);
  return { data: storedForm({ ...doc, folder }), reason: null };
}


/* -------------------------------------------- */
/*  Companions                                  */
/* -------------------------------------------- */

/**
 * Fills a companion effect's actor slot. `ref` names the monster entry the
 * ability confers. When that book is connected the creature is imported and
 * linked; when it is not, the slot stays empty for a GM to fill, or for
 * `cookbookFillCompanions()` once the book loads.
 *
 * Abilities whose creature is built or chosen rather than named carry no `ref`
 * and keep an empty slot: there is no single entry to point at.
 */
async function resolveCompanion(effect) {
  if (effect?.type !== "companion" || effect.actorUuid || !effect.ref) return effect;
  const found = cookbookEntry(effect.ref);
  if (!found) return effect;
  // The library's own creature, never a copy: the slot is a link that must
  // outlive one.
  const existing = await importedActor(effect.ref, { copies: false });
  if (existing) return { ...effect, actorUuid: existing.uuid };
  const bookId = bookOf(found);
  if (!ctx.sessionDocs.has(bookId)) return effect; // bookless: leave the bucket
  // No fallback folder: importOne files the creature by its extracted type.
  const actor = await importOne(bookId, effect.ref, null).catch((/** @type {unknown} */ err) => {
    console.error(`${MODULE_ID} | companion ${effect.ref}`, err);
    return null;
  });
  return actor ? { ...effect, actorUuid: actor.uuid } : effect;
}

/** Resolve every companion slot in an effects array, in order (creates actors). */
export async function resolveCompanions(effects) {
  if (!effects?.some((e) => e?.type === "companion" && !e.actorUuid && e.ref)) return effects;
  const out = [];
  for (const e of effects) out.push(await resolveCompanion(e));
  return out;
}

/**
 * Fill companion slots left empty because the citing book was not connected.
 * Safe to re-run: a slot already holding an actor is never touched.
 */
export async function cookbookFillCompanions() {
  if (!game.user.isGM) return notifyGuidance("warn", notice("gmOnly"));
  let filled = 0;
  // A slot that resolves imports the creature from the seat's book: an actor
  // import under another name.
  const all = await allAbilities();
  const bar = progressBar(game.i18n.localize(`${LANG_PREFIX}.ui.progressCompanions`), all.length);
  try {
    for (const { doc, extras } of all) {
      bar.step(doc.name);
      const effects = await resolveCompanions(extras.effects);
      if (effects === extras.effects) continue;
      await doc.update({ [`flags.${MODULE_ID}.extras.effects`]: effects });
      filled += effects.filter((e, i) => e.actorUuid && !extras.effects[i]?.actorUuid).length;
    }
  } finally {
    bar.finish();
  }
  ui.notifications.info(notice("companionsLinked", { n: filled }));
  return filled;
}

/**
 * `ability-provider` (the lib service contract, v1): resolve proficiency name
 * tokens into embeddable ability ItemData. Tier 1 reuses the world's own
 * imported items (the same name index the monster import uses, including its
 * proficiency-vs-class-power disambiguation); tier 2 imports the definition
 * from the cookbook, where its book is open on this seat; an unresolvable
 * token, a definition whose book is closed included, is reported, never fatal. A
 * "(specialty)" suffix survives onto the embedded copy's name only, and a
 * gloss bracketed after it is dropped (`specialtyIn`).
 */
export async function resolveAbilities(tokens) {
  const items = [];
  const missing = [];
  const nameIndex = abilityNameIndex();
  const loadedById = await importedIndex();
  const present = new Set(loadedById.keys());
  for (const raw of tokens ?? []) {
    const printed = String(raw).trim();
    if (!printed) continue;
    const token = rebracket(printed, (name) => nameIndex.has(slug(name)));
    const { base, specialty } = specialtyIn(token, (name) => Boolean(idForName(nameIndex, name, present)));
    // A printed short form reaches the index through an alias authored on the
    // entry; nothing here knows which words a printing merged.
    const guess = idForName(nameIndex, base, present);
    reportGuess(base, guess);
    const id = guess?.id ?? null;
    let item = id ? loadedById.get(id) : null;
    if (!item && id) item = await importAbility(id).catch(() => null);
    if (!item) {
      missing.push(printed);
      continue;
    }
    const data = item.toObject();
    delete data._id;
    if (specialty) data.name = `${data.name} (${specialty})`;
    items.push(data);
  }
  return { items, missing };
}

/** A name and the last bracket after it, with the times it was taken. */
// ratchet-ok: the letters are group names; the shape is brackets and a figure
const LAST_BRACKET = /^(?<base>.*?)\s*\((?<specialty>[^)]+)\)\s*\d*$/u;

/**
 * A proficiency token's name and its bracketed specialty, null where it has none. A bracket that follows another is a
 * gloss on what the first says ("Name (spec) (what it does)"), unless `known` answers for the name with its bracket on.
 * @param {string} token
 * @param {(name: string) => boolean} known whether a name is a defined ability
 * @returns {{base: string, specialty: string | null}}
 */
export function specialtyIn(token, known) {
  let read = LAST_BRACKET.exec(token)?.groups;
  if (!read) return { base: token.replace(/\s*\d+$/u, "").trim(), specialty: null };
  while (!known(read["base"] ?? "")) {
    /** @type {Record<string, string> | undefined} */
    const inner = LAST_BRACKET.exec(read["base"] ?? "")?.groups;
    if (!inner) break;
    read = inner;
  }
  return { base: (read["base"] ?? "").trim(), specialty: read["specialty"] ?? null };
}

/**
 * A statline token whose specialty lost its opening bracket in the book's own
 * text layer ("Name spec) 2"), read as the token it stands for ("Name (spec)
 * 2"). The name is the longest run of leading words `known` accepts; a token
 * with both brackets or none, or whose words name nothing, comes back as it
 * was.
 * @param {string} token
 * @param {(name: string) => boolean} known  whether a name is a defined ability
 * @returns {string}
 */
export function rebracket(token, known) {
  if (!token.includes(")") || token.includes("(")) return token;
  const m = /^(.*?)\s*\)\s*(\d*)\s*$/.exec(token);
  if (!m) return token;
  const words = m[1].split(/\s+/).filter(Boolean);
  for (let k = words.length - 1; k >= 1; k--) {
    const name = words.slice(0, k).join(" ");
    if (known(name)) return `${name} (${words.slice(k).join(" ")})${m[2] ? ` ${m[2]}` : ""}`;
  }
  return token;
}
