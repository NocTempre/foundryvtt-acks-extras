/* global game, ui, Item, foundry */
/**
 * Importing runtime: the classes of the hosted community posts, from the staging
 * records the press stored (`arb/press.mjs`) and the world's own holdings.
 * `post-classes.mjs` is the transform; this file is its Foundry side: it loads
 * what the transform reads (the builder tables, the race and class documents,
 * the library's powers, the stored siblings), writes the documents it makes into
 * its post's folder of the Classes shelf, and repairs them in place.
 */
import { ITEM_TYPE, MODULE_ID } from "../constants.mjs";
import { ARB_CREDIT, ARB_POSTS, ARB_SOURCE, postOf } from "../arb/posts.mjs";
import { printKey } from "../printed-name.mjs";
import { worldStagingStore } from "../staging.mjs";
import { REPAIR, repairWrite, countRepair } from "../refresh.mjs";
import { slug } from "../../lib/vocab.mjs";
import { CLASS_TYPE } from "../../classes/constants.mjs";
import { classNamed } from "../../classes/registry.mjs";
import { classTrainingEffect, trainingOf } from "../../classes/training-logic.mjs";
import { builderTables, chassisAttackMap, classRacesReady, fighterLadderMap, progenitorGrids, raceDocuments, skillLadderMap } from "../../classes/builder.mjs";
import { cookbookPostRows, lineOfClaim, spellEntries } from "./state.mjs";
import { claimImport, createDoc, ensureFolderPath, importedItem } from "./target.mjs";
import { abilitySurfaceIndex, editionName, trainingEffect } from "./classes.mjs";
import { abilityIcon } from "./abilities.mjs";
import { COMMUNITY_EDITION, communityClass } from "./post-classes.mjs";
import { clergyClass } from "./post-clergy.mjs";

/** What the world holds that the transform reads, loaded once for a run. */
async function loadWorld(rows) {
  await classRacesReady();
  const index = abilitySurfaceIndex();
  const races = (await raceDocuments()).map((doc) => ({
    ref: doc.flags?.[MODULE_ID]?.cookbook?.id ?? `uuid:${doc.uuid}`,
    key: doc.system.key,
    name: doc.name,
    system: doc.toObject().system,
  }));
  const siblings = new Map();
  for (const id of new Set(rows.flatMap((r) => [r.sibling, r.base, r.listFrom]).filter(Boolean))) {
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
  return {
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
    spell: (name) => {
      const ref = spells.get(printKey(name));
      return ref ? { ref } : null;
    },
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
  const store = worldStagingStore();
  const plans = [];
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
    for (const row of classRows) plans.push({ slug: post, row, ...(row.base ? clergyClass({ row, records, slug: post, world }) : communityClass({ row, rows, records, slug: post, world })) });
  }
  return plans;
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
  if (!game.user.isGM) return ui.notifications.warn(`${MODULE_ID} | GM only (creates items).`);
  if (!globalThis.CONFIG?.Item?.dataModels?.[CLASS_TYPE]) {
    ui.notifications?.warn(`${MODULE_ID} | the class item type is not registered in this world.`);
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
          type: ITEM_TYPE.ABILITY,
          img: abilityIcon({}),
          folder,
          system: { description: power.description, proficiencytype: "class" },
          flags: {
            [MODULE_ID]: {
              cookbook: { id: power.ref, cite: power.cite, credit: ARB_CREDIT, url: power.url, source: ARB_SOURCE },
              minted: true,
              extras: { category: "classPower", general: false, repeatable: false, deprecated: false, unaudited: true, effectsFrom: "scan", effects: [], rolls: [] },
            },
          },
        });
      });
    }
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
  const spellsLost = built.reduce((n, p) => n + (p.report.spells?.unresolved ?? 0), 0);
  console.info(`${MODULE_ID} | community classes`, built.map((p) => ({ id: p.report.id, ...p.report.compare, adjusted: p.report.adjusted, unresolved: p.report.unresolved, dropped: p.report.dropped.join(",") })));
  ui.notifications?.info(
    `${MODULE_ID} | community classes: ${made.length} imported, ${present} already present` +
      (priced ? `; ${priced} priced from the page's stated experience, which differs from the builder's tables` : "") +
      (spellsLost ? `; ${spellsLost} spell name(s) on a printed list are in no library and stay in the class's notes` : "") +
      (held.length ? `; ${held.length} not built, what they are built from is missing (${held.join(" | ")})` : "") +
      (unheld.length ? `; ${unheld.length} post(s) not fetched` : "") +
      ".",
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
  if (!game.user.isGM) return ui.notifications.warn(`${MODULE_ID} | GM only (rewrites items).`);
  const targets = [];
  for (const plan of (await planAll()).filter((p) => p.data)) {
    const item = await importedItem(plan.report.id);
    if (item?.type === CLASS_TYPE) targets.push({ item, plan });
  }
  if (!targets.length) {
    if (!repair) ui.notifications?.info(`${MODULE_ID} | no community class documents to update.`);
    return 0;
  }
  const ok =
    !confirm ||
    (await foundry.applications.api.DialogV2.confirm({
      classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
      window: { title: "Update Community Classes" },
      content: `<p>Rewrite ${targets.length} community class document(s) from the stored post records? Hand edits on them are replaced, except a description you wrote, training you edited, and a level's experience or title you typed where the build could not read one.</p>`,
      modal: true,
    }));
  if (!ok) return 0;
  let written = 0;
  for (const { item, plan } of targets) {
    const result = await repairWrite(item, plan.data, REPAIR.class, repair);
    countRepair(repair, result);
    if (!result.refused) written++;
  }
  ui.notifications?.info(`${MODULE_ID} | community classes updated: ${written}.`);
  return written;
}
