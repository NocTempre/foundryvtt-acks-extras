/* global game, ui, Item, foundry */
/**
 * Importing runtime: the classes of the hosted community posts, from the staging
 * records the press stored (`arb/press.mjs`) and the world's own holdings.
 * `post-classes.mjs` is the transform; this file is its Foundry side: it loads
 * what the transform reads (the builder tables, the race and class documents,
 * the library's powers, the stored siblings), writes the documents it makes into
 * its post's folder of the Classes shelf, and repairs them in place.
 */
import { MODULE_ID } from "../constants.mjs";
import { ARB_POSTS, ARB_PUBLICATION, ARB_SOURCE, postOf } from "../arb/posts.mjs";
import { printKey } from "../printed-name.mjs";
import { worldStagingStore } from "../staging.mjs";
import { REPAIR, repairWrite, countRepair } from "../refresh.mjs";
import { slug, ITEM_TYPE } from "../../lib/vocab.mjs";
import { cookbookId, libraryDocsWhere } from "../../lib/library.mjs";
import { FLAG_SPELL, SPELL_TYPE } from "../../magic/constants.mjs";
import { foldKey } from "../../magic/spell-logic.mjs";
import { creaturesNaming, spellWordsIndex } from "../../magic/spell-names.mjs";
import { CLASS_TYPE } from "../../classes/constants.mjs";
import { classNamed } from "../../classes/registry.mjs";
import { classTrainingEffect, trainingOf } from "../../classes/training-logic.mjs";
import { BUILDER_DOC_ID } from "../../classes/builder-logic.mjs";
import { ensure } from "../../lib/tables.mjs";
import { builderTables, chassisAttackMap, classRacesReady, fighterLadderMap, progenitorGrids, raceDocuments, skillLadderMap } from "../../classes/builder.mjs";
import { alternativesHeld } from "../character-binding.mjs";
import { convertName } from "../executor.mjs";
import { claimBook, cookbookPostRows, cookbookRegisters, creatureNames, lineOfClaim, readableHere, spellEntries, verifyClaims } from "./state.mjs";
import { claimImport, createDoc, ensureFolderPath, importedItem } from "./target.mjs";
import { abilitySurfaceIndex, editionName, trainingEffect } from "./classes.mjs";
import { abilityIcon } from "./abilities.mjs";
import { COMMUNITY_EDITION, communityClass } from "./post-classes.mjs";
import { clergyClass, mintedSpell } from "./post-clergy.mjs";
import { notifyFault, notifyGuidance } from "../../lib/notify.mjs";
import { sourceStamp } from "../../lib/source-stamp.mjs";
import { rowsSettled } from "../../equipment/weapon-rows.mjs";

/** The System Compatibility Guide's row for a spell's name, or null. */
const spellConversion = (name) => {
  const row = convertName(cookbookRegisters(), name);
  return row?.category === "spell" ? row : null;
};

/** What the world holds that the transform reads, loaded once for a run. */
async function loadWorld(rows) {
  await classRacesReady();
  await ensure(BUILDER_DOC_ID);
  const index = abilitySurfaceIndex();
  const races = (await raceDocuments()).map((doc) => ({
    ref: doc.flags?.[MODULE_ID]?.cookbook?.id ?? `uuid:${doc.uuid}`,
    key: doc.system.key,
    name: doc.name,
    system: doc.toObject().system,
  }));
  const siblings = new Map();
  for (const id of new Set(rows.flatMap((r) => [r.sibling, r.base]).filter(Boolean))) {
    const doc = await importedItem(id);
    if (!doc) continue;
    const tail = editionName("", doc.flags?.[MODULE_ID]?.cookbook?.edition ?? "").trimEnd();
    const printed = tail && doc.name.endsWith(tail) ? doc.name.slice(0, -tail.length).trimEnd() : doc.name;
    siblings.set(id, { name: doc.name, printed, system: doc.toObject().system, flags: doc.toObject().flags, training: trainingOf(classTrainingEffect(doc)?.changes ?? []) });
  }
  // The library's spells by the printKey of their printed name: an entry's own name, or the hash it is located by.
  const spells = new Map();
  for (const [ref, entry] of spellEntries()) {
    const key = entry.fields?.name?.op === "heading" ? entry.fields.name.hash : printKey(entry.name);
    if (key && !spells.has(key)) spells.set(key, ref);
  }
  await verifyClaims([...spells.values()]);
  // A list's own book is the base class's, so its entries stand for spells not imported yet; another book's stand only once held or readable.
  const baseBooks = new Set(rows.map((r) => r.base).filter(Boolean).map(claimBook));
  const stands = (ref) => byId.has(ref) || baseBooks.has(claimBook(ref)) || readableHere(ref);
  // The spells a library holds by their names, for a list that prints a name's words in another order.
  // A spell the importer made for a name no book printed is left out: once a book prints the name, the list must find the book's.
  // One document per cookbook id, a shelf's before a world copy's.
  const byId = new Map();
  for (const doc of await libraryDocsWhere("Item", (row) => row.type === SPELL_TYPE)) {
    const ref = cookbookId(doc);
    if (ref && !doc.flags?.[MODULE_ID]?.minted && (!byId.has(ref) || (doc.pack && !byId.get(ref).pack))) byId.set(ref, doc);
  }
  const held = [...byId.values()];
  const byWords = spellWordsIndex(held.map((doc) => [cookbookId(doc), doc.name]));
  const levelOf = (doc) => {
    const row = (doc.flags?.[MODULE_ID]?.[FLAG_SPELL]?.lists ?? []).find((l) => foldKey(l?.source) === "divine");
    const level = Number(row?.level ?? doc.system?.lvl);
    return Number.isFinite(level) ? level : null;
  };
  const stored = held.map((doc) => ({ ref: cookbookId(doc), name: doc.name, level: levelOf(doc), reversedName: doc.flags?.[MODULE_ID]?.[FLAG_SPELL]?.reversedName ?? "" }));
  const docOf = new Map(held.map((doc) => [cookbookId(doc), doc]));
  return {
    stored,
    // The data of the stored spell a made spell follows: what a copy of it is made from.
    baseDoc: (ref) => {
      const doc = docOf.get(ref);
      return doc ? { ref, name: doc.name, uuid: doc.uuid, img: doc.img, system: doc.toObject().system, flags: doc.toObject().flags } : null;
    },
    tables: builderTables(),
    races,
    // A class power is the power entry of its name; where several share it, the one the base class awards; where none does, the proficiency or skill of that name.
    power: (name, awarded = []) => {
      const hit = index.byKey.get(slug(name)) ?? index.byPrintKey.get(printKey(name));
      if (!hit) return null;
      const powers = hit.ids.filter((x) => x.startsWith("def.power."));
      const own = powers.filter((x) => awarded.includes(x));
      return { ref: powers.length === 1 ? powers[0] : own.length === 1 ? own[0] : powers.length ? (powers.includes(hit.ref) ? hit.ref : powers[0]) : hit.ref };
    },
    // A name an older edition prints is the one the System Compatibility Guide gives for it, where the guide leaves one held.
    spell: (name) => {
      const at = (n) => {
        const entry = spells.get(printKey(n));
        return (entry && stands(entry) ? entry : null) ?? byWords.find(n);
      };
      let ref = at(name);
      if (!ref) {
        const conv = spellConversion(name);
        const renamed = conv?.status === "renamed" ? alternativesHeld(conv.to, at) : [];
        if (renamed.length === 1) ref = at(renamed[0]);
      }
      return ref ? { ref } : null;
    },
    // A name the guide lists as a spell ACKS II does not print.
    unprinted: (name) => ["absent", "deleted"].includes(spellConversion(name)?.status),
    // The one creature a word names, or null for none and for several.
    creature: (word) => {
      const ids = creaturesNaming(creatureNames(), word);
      return ids.length === 1 ? ids[0] : null;
    },
    // A name some book prints, whether or not this seat holds that book.
    printed: (name) => spells.has(printKey(name)),
    proficiency: (name) => {
      const hit = index.byKey.get(slug(name)) ?? index.byPrintKey.get(printKey(name));
      return hit ? { ref: hit.ref } : null;
    },
    classNamed: (name) => classNamed(name)?.toObject().system ?? null,
    base: (name) => {
      const doc = classNamed(name);
      return doc && !doc.flags?.[MODULE_ID]?.cookbook?.edition ? doc.toObject().system : null;
    },
    sibling: (id) => siblings.get(id) ?? null,
    deriveInputs: (builder) => ({
      progenitors: progenitorGrids(builder, builderTables()),
      chassisAttack: chassisAttackMap(),
      fighterLadders: fighterLadderMap(),
      skillLadders: skillLadderMap(builder),
    }),
    label: (name) => editionName(name, COMMUNITY_EDITION),
    trainingEffect: (name, training) => trainingEffect({ name }, training),
  };
}

/**
 * Every class the held posts' records build, with its report: `{slug, row, data,
 * report}` for each class row of each post whose records this world holds. A
 * post with a map and no held records is `{slug, error}`.
 */
async function planAll() {
  await rowsSettled();
  const store = worldStagingStore();
  const plans = [];
  // The notes the held posts print: a spell with no text anywhere carries what its author wrote of it.
  const notes = [];
  for (const { slug: post, title } of ARB_POSTS) {
    if (!cookbookPostRows(ARB_SOURCE, post).length) continue;
    const held = await store.records(post).catch(() => []);
    for (const r of held) if (r.field === "note" && typeof r.value === "string") notes.push({ title, text: r.value });
  }
  const notesOn = (name) => notes.filter((n) => foldKey(n.text).includes(foldKey(name)));
  for (const { slug: post } of ARB_POSTS) {
    const rows = cookbookPostRows(ARB_SOURCE, post);
    if (!rows.length) continue;
    let records;
    try {
      records = await store.records(post);
    } catch (error) {
      plans.push({ slug: post, error: error.message });
      continue;
    }
    const world = await loadWorld(rows);
    const classRows = rows.filter((r) => records.some((x) => x.entry === (r.sameAs ?? r.id) && x.field === "name"));
    for (const row of classRows) {
      const built = row.base ? clergyClass({ row, records, slug: post, world }) : communityClass({ row, rows, records, slug: post, world });
      const minted = (built.spells ?? []).map((mint) => ({ mint, data: mintedSpell({ mint, base: world.baseDoc(mint.base?.ref), slug: post, creature: world.creature, notes: mint.base ? [] : notesOn(mint.name) }) }));
      plans.push({ slug: post, row, ...built, minted });
    }
  }
  return plans;
}

/**
 * The spell made for a name a list prints and no library holds, filed under the
 * publication's folder of the Spells shelf. One already in the world is stepped
 * over, or, with `repair`, written over through `REPAIR.spell`, which keeps a
 * Judge's description and the cast marks.
 */
async function ensureMintedSpell({ mint, data }, repair = undefined) {
  const have = await importedItem(mint.ref);
  if (have) {
    if (repair !== undefined) countRepair(repair, await repairWrite(have, data, REPAIR.spell, repair));
    return null;
  }
  return claimImport(mint.ref, async () => {
    const folder = (await ensureFolderPath("Item", ["Spells", ARB_PUBLICATION], lineOfClaim(mint.ref)))?.id ?? null;
    return createDoc(Item, { ...data, folder });
  });
}

/** The one-line figure a report names as missing, in the module's words. */
const figureLine = (m) => [m.figure, m.type ?? m.letters ?? "", m.value ?? ""].filter((x) => x !== "").join(" ");

/**
 * GM: build the classes of the community posts the world holds records of,
 * each once. A class already in the world is stepped over (its id is the one
 * flag it is found by), so a second run makes none; a class whose allocation
 * needs a table row this world lacks is not written and is named. The new
 * powers a section states are written first, as ability documents in the
 * post's folder of the Class Powers shelf, so the class's awards find them.
 *
 * @param {object} [opts]
 * @param {boolean} [opts.quiet] say nothing when no post is held (inside the import chain)
 * @returns {Promise<object[]>} the documents made
 */
export async function importCommunityClasses({ quiet = false } = {}) {
  if (!game.user.isGM) return notifyGuidance("warn", `${MODULE_ID} | GM only (creates items).`);
  if (!globalThis.CONFIG?.Item?.dataModels?.[CLASS_TYPE]) {
    notifyFault("warn", `${MODULE_ID} | the class item type is not registered in this world.`);
    return [];
  }
  const plans = await planAll();
  const unheld = plans.filter((p) => p.error);
  const built = plans.filter((p) => p.data);
  if (!plans.length || (unheld.length === plans.length && quiet)) return [];
  const made = [];
  let present = 0;
  for (const plan of built) {
    for (const power of plan.powers ?? []) {
      if (await importedItem(power.ref)) continue;
      await claimImport(power.ref, async () => {
        const folder = (await ensureFolderPath("Item", ["Class Powers", postOf(plan.slug).folder], lineOfClaim(power.ref)))?.id ?? null;
        return createDoc(Item, {
          name: power.name,
          type: ITEM_TYPE.ability,
          img: abilityIcon({}),
          folder,
          system: { description: power.description, proficiencytype: "class" },
          flags: {
            [MODULE_ID]: {
              cookbook: sourceStamp({ id: power.ref, book: ARB_SOURCE, cite: power.cite, url: power.url }, { run: false, require: ["id", "book", "cite"] }),
              minted: true,
              extras: { category: "classPower", general: false, repeatable: false, deprecated: false, unaudited: true, effectsFrom: "scan", effects: [], rolls: [] },
            },
          },
        });
      });
    }
    for (const spell of plan.minted ?? []) await ensureMintedSpell(spell);
    const id = plan.report.id;
    if (await importedItem(id)) {
      present++;
      continue;
    }
    const doc = await claimImport(id, async () => {
      const folder = (await ensureFolderPath("Item", ["Classes", postOf(plan.slug).folder], lineOfClaim(id)))?.id ?? null;
      return createDoc(Item, { ...plan.data, folder });
    });
    if (doc) made.push(doc);
  }
  const held = plans.filter((p) => p.row && !p.data).map((p) => `${p.row.id}: ${p.report.missing.map(figureLine).join("; ")}`);
  const priced = built.filter((p) => p.report.adjusted != null).length;
  const spellsMinted = new Set(built.flatMap((p) => (p.minted ?? []).map((m) => m.mint.ref))).size;
  console.info(`${MODULE_ID} | community classes`, built.map((p) => ({ id: p.report.id, ...p.report.compare, adjusted: p.report.adjusted, unresolved: p.report.unresolved, dropped: p.report.dropped.join(",") })));
  ui.notifications?.info(
    `${MODULE_ID} | community classes: ${made.length} imported, ${present} already present${
      priced ? `; ${priced} priced from the page's stated experience, which differs from the builder's tables` : ""
    }${spellsMinted ? `; ${spellsMinted} spell name(s) on a printed list are in no library, so a spell was made for each` : ""
    }${held.length ? `; ${held.length} not built, what they are built from is missing (${held.join(" | ")})` : ""
    }${unheld.length ? `; ${unheld.length} post(s) not fetched` : ""
    }.`,
  );
  return made;
}

/**
 * GM: rebuild every community class this world holds from the stored records
 * and write it over the held document through `REPAIR.class`: what the build
 * names is rewritten, and a description a Judge wrote, training a Judge edited
 * and a level's experience or title the build could not read stay.
 *
 * @param {object} [opts]
 * @param {boolean} [opts.confirm] ask before writing
 * @param {object|null} [opts.repair] a `repairTally` to count into
 * @returns {Promise<number>} how many documents were rewritten
 */
export async function cookbookUpdateCommunityClasses({ confirm = true, repair = null } = {}) {
  if (!game.user.isGM) return notifyGuidance("warn", `${MODULE_ID} | GM only (rewrites items).`);
  const targets = [];
  for (const plan of (await planAll()).filter((p) => p.data)) {
    const item = await importedItem(plan.report.id);
    if (item?.type === CLASS_TYPE) targets.push({ item, plan });
  }
  if (!targets.length) {
    if (!repair) ui.notifications?.info(`${MODULE_ID} | no community class documents to update.`);
    return 0;
  }
  const ok
    = !confirm
      || (await foundry.applications.api.DialogV2.confirm({
        classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
        window: { title: "Update Community Classes" },
        content: `<p>Rewrite ${targets.length} community class document(s) from the stored post records? Hand edits on them are replaced, except a description you wrote, training you edited, and a level's experience or title you typed where the build could not read one.</p>`,
        modal: true,
      }));
  if (!ok) return 0;
  let written = 0;
  for (const { item, plan } of targets) {
    // A class power is written once and never rebuilt: a held one whose stamp names no book takes the post's.
    for (const power of plan.powers ?? []) {
      const held = await importedItem(power.ref);
      if (held && !held.flags?.[MODULE_ID]?.cookbook?.book) await held.update({ [`flags.${MODULE_ID}.cookbook.book`]: ARB_SOURCE });
    }
    for (const spell of plan.minted ?? []) await ensureMintedSpell(spell, repair);
    const result = await repairWrite(item, plan.data, REPAIR.class, repair);
    countRepair(repair, result);
    if (!result.refused) written++;
  }
  ui.notifications?.info(`${MODULE_ID} | community classes updated: ${written}.`);
  return written;
}
