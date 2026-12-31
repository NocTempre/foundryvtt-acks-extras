/**
 * Importing runtime: equipment, vehicles, and the weapon and armour tables.
 * The facade ../importing.mjs re-exports what the rest of the module imports by name.
 */
import { finished, pausePoint } from "../import-run.mjs";
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { bookText, entryText } from "../prose.mjs";
import { REPAIR, repairWrite, refreshImported, countRepair, unrepaired } from "../refresh.mjs";
import { REGISTRY as BOOKS, citeFor, keptBook } from "../books.mjs";
import { slugLabel } from "../table-extract.mjs";
import { WEAPON_TABLE, bindWeaponRow, bindAmmoRow, unitCost, unitWeight6 } from "../weapon-tables.mjs";
import { pressGrid } from "../grid-press.mjs";
import { ARMOR_TABLE, bindArmorRow } from "../armor-tables.mjs";
import { BOOK_CODE } from "../books/index.mjs";
import { poisonRows } from "../transforms/poison-records.mjs";
import { priceMapOf, priceKey, fullKey, rowExtends, capacityFor, daysFor, labelDays } from "../gear-prices.mjs";
import { counted } from "../progress.mjs";
import { progressBar } from "../../lib/progress.mjs";
import { nameKeys, slug, ITEM_TYPE } from "../../lib/vocab.mjs";
import { VEHICLE_TYPE } from "../../vehicles/constants.mjs";
import { ENGINE_KIND } from "../../vehicles/engine.mjs";
import { printedDrafts } from "../../markets/engine/way-figures.mjs";
import { equipmentClass } from "../../equipment/profiles.mjs";
import { gearProfileFor } from "../../equipment/config.mjs";
import { annotateItem } from "../../equipment/api.mjs";
import { declaresSlots } from "../../lib/item-model.mjs";
import { ANIMAL_TYPE, FLAG_GEAR, FLAG_TEMPLATE_PART } from "../../lib/constants.mjs";
import { SURVIVAL_DOC } from "../../lib/survival.mjs";
import { ensure, optTable, peeking } from "../../lib/tables.mjs";
import { numOrNull } from "../../lib/util.mjs";
import {
  lineOfClaim, stampForEntry, ctx, claimedId, cookbookEntry, bookOf, vehicleEntries, SIXTHS_PER_STONE,
  isActorEntry, isEngineEntry, cookbookEquipmentIds,
} from "./state.mjs";
import { passedOver } from "./read.mjs";
import {
  createDoc, itemBatch, rememberImported, claimImport, claimActorImport, importedDocs, importedItem, importedActor, importedActorsOfType, actorFolderFor,
  ensureItemFolder, prepareItemShelves, libraryNameIndex, printedName, reidentifyImported,
} from "./target.mjs";
import { abilityIcon } from "./abilities.mjs";
import { weaponBaseDamage } from "../../lib/damage-type.mjs";
import { answersFor, sourceStamp } from "../../lib/source-stamp.mjs";
import { listed, pressedNode, repairFromPress, wanted } from "./entry-import.mjs";
import * as vehicleRecords from "../transforms/vehicle-records.mjs";
import * as equipmentRecords from "../transforms/equipment-records.mjs";
import * as weaponRecords from "../transforms/weapon-grid-records.mjs";
import * as armorRecords from "../transforms/armor-grid-records.mjs";
import * as priceRecords from "../transforms/price-grid-records.mjs";
import * as warGear from "../transforms/war-gear.mjs";
import { notifyFault, notifyGuidance } from "../../lib/notify.mjs";
import { importNotice, notice, runNotice, said } from "../notice.mjs";

/** @typedef {import("../transforms/war-gear.mjs").PriceRow} PriceRow */

/**
 * Does the document the library holds already say everything this import
 * would? Directional: only the keys the incoming data sets are checked, since
 * a live document's `system` carries every schema field. See
 * docs/importer/DECISIONS.md, "Same name, two books: merge unless they differ
 * beyond their source".
 */
function sameMaterial(existing, data) {
  if ((existing?.type ?? null) !== (data?.type ?? null)) return false;
  for (const [key, value] of Object.entries(data?.system ?? {})) {
    if (key === "description") continue;
    const held = foundry.utils.getProperty(existing.system ?? {}, key);
    if (JSON.stringify(held ?? null) !== JSON.stringify(value ?? null)) return false;
  }
  return true;
}

/** Cross-book overlaps settled by name since the last report. */
const overlaps = { merged: 0, tagged: 0 };

/** Log what a run settled across books by name, once, and start the count again. */
function reportOverlaps() {
  const { merged, tagged } = overlaps;
  overlaps.merged = 0;
  overlaps.tagged = 0;
  if (merged || tagged) {
    console.info(`${MODULE_ID} | across books: ${merged} item(s) merged into the copy another book printed, ${tagged} tagged with their book.`);
  }
}

/**
 * Reconcile a document about to be imported against one the library already
 * holds under the same printed name. See docs/importer/DECISIONS.md, "Same
 * name, two books: merge unless they differ beyond their source". Merging
 * records the loser's id on the kept document rather than skipping silently,
 * so a merged-away id still resolves on a later run.
 *
 * @returns {Promise<{skip: true, doc: object} | {skip: false, name?: string}>}
 *   `skip` when the library already answers for this entry; otherwise the name
 *   to create it under, which is the printed one unless a tag was needed.
 */
async function reconcileByName(data, id, bookId) {
  if (!data?.name) return { skip: false };
  const keys = nameKeys(data.name);
  if (!keys.size) return { skip: false };

  // Reads an index, not the library.
  const index = await libraryNameIndex();
  const candidates = new Set();
  for (const k of keys) for (const doc of index.get(k) ?? []) candidates.add(doc);

  for (const other of candidates) {
    const otherId = other.getFlag(MODULE_ID, "cookbook")?.id;
    if (!otherId || otherId === id) continue;

    const otherBook = other.getFlag(MODULE_ID, "cookbook")?.book ?? bookOf(cookbookEntry(otherId));
    // Never across lines. See docs/importer/DECISIONS.md, "Reconciling is a claim about one game's library".
    if (lineOfClaim(otherId, otherBook) !== lineOfClaim(id, bookId)) continue;
    if (sameMaterial(other, data)) {
      // The same item, printed twice: keep the printing `keptBook` names and
      // teach it this id; if that is this book's, the kept document takes this
      // entry's name and content.
      const incomingWins = bookId !== otherBook && keptBook(bookId, otherBook) === bookId;
      const merged = new Set([...(other.getFlag(MODULE_ID, "cookbook")?.merged ?? []), incomingWins ? otherId : id]);
      await other.update({
        ...(incomingWins ? { name: data.name, system: data.system } : {}),
        [`flags.${MODULE_ID}.cookbook.merged`]: [...merged],
        ...(incomingWins ? { [`flags.${MODULE_ID}.cookbook.id`]: id, [`flags.${MODULE_ID}.cookbook.book`]: bookId } : {}),
      });
      rememberImported(id, other);
      overlaps.merged++;
      return { skip: true, doc: other };
    }

    // Different things that share a name: both are kept and both are tagged.
    const tag = (b) => BOOKS[b]?.short ?? b;
    if (otherBook && bookId && otherBook !== bookId) {
      const otherPrinted = printedName(other);
      if (!other.name.endsWith(`(${tag(otherBook)})`)) {
        await other.update({
          name: `${otherPrinted} (${tag(otherBook)})`,
          [`flags.${MODULE_ID}.cookbook.printed`]: otherPrinted,
        });
      }
      overlaps.tagged++;
      return { skip: false, name: `${data.name} (${tag(bookId)})`, printed: data.name };
    }
    return { skip: false }; // same book, same name: distinct entries the book itself separates
  }
  return { skip: false };
}

/* -------------------------------------------- */
/*  Vehicles (kind.vehicle → the vehicle actor) */
/* -------------------------------------------- */

/** The vehicle ACTOR sub-type — the vehicles feature's own constant, not an item. */
const VEHICLE_ACTOR_TYPE = VEHICLE_TYPE;

/**
 * One printed row of the vehicle table as an `acks-extras.vehicle`, built from
 * the row's `facts` (`transforms/vehicle-records.mjs`). A movement/cargo pair
 * becomes speed TIERS (normal encumbrance, then heavy); a cargo figure in
 * parentheses fills `cargo.passengers` instead (the howdahs, whose pace is the
 * creature's and so get no speed tiers). The draft team is not read from this table.
 * See docs/importer/DECISIONS.md, "The vehicle table's pairs are speed tiers, and a howdah's cargo is a passenger count".
 */
export function bindVehicleRow(row, entry, id) {
  /** @type {ReturnType<typeof vehicleRecords.landFacts> & {built?: import("../vehicle-build.mjs").VehicleBuild} | {kind: "sea"}} */
  const facts = row.facts;
  if (facts.kind === "sea") return bindSeaVesselRow(row, entry, id);
  const { cargo, speeds, trades, crew, built } = facts;

  const roles = [];
  if (crew?.passengers === undefined && crew?.driver !== undefined) {
    roles.push({ key: "driver", label: "Driver", required: crew.driver, aboard: 0, motive: true });
    if (crew.warriors !== undefined) roles.push({ key: "warriors", label: "Warriors", required: crew.warriors, aboard: 0, motive: false });
  }
  const passengers = crew?.passengers ?? 0;

  const tiers = cargo
    .map((maxLoadStone, i) => ({ maxLoadStone, feetPerTurn: speeds[i] ?? speeds[0] ?? 0, team: 0 }))
    .filter((t) => t.maxLoadStone > 0);

  return {
    name: facts.name,
    type: VEHICLE_ACTOR_TYPE,
    ...(entry.icon ? { img: entry.icon } : {}),
    // The stamp Remove All Imports finds documents by; a row claims its own id.
    flags: { [MODULE_ID]: { cookbook: stampForEntry(entry, { id: `${id}.${rowClaimKey(row)}`, cite: entry.cite ?? "" }) } },
    system: {
      kind: "land",
      ...built,
      description: bookText([], entry.cite ?? "", { id, book: entry.book, page: entry.pages?.[0] }),
      ...(cargo.length ? { cargo: { capacityStone: cargo[0], ...(passengers ? { passengers } : {}) } } : {}),
      ...(roles.length ? { crew: { roles } } : {}),
      ...(tiers.length && !trades ? { speeds: { tiers } } : {}),
      ...(facts.ac !== null ? { ac: facts.ac } : {}),
      ...(facts.shp !== null ? { shp: { value: facts.shp, max: facts.shp } } : {}),
    },
  };
}

/**
 * One printed row of the Sea Vessels table as a sea `acks-extras.vehicle`.
 * Its conventions differ from the land table's: three crew columns are three
 * role complements (sailors and rowers motive, marines not); combat and voyage
 * speeds land on the schema's named sea fields rather than tiers; cargo is a
 * single figure. A dash is an absent cell. A parenthesised marines figure
 * binds as a bench (the schema's `required` on a non-motive role). Cost is not
 * read.
 * See docs/importer/DECISIONS.md, "The vehicle table's pairs are speed tiers, and a howdah's cargo is a passenger count".
 */
function bindSeaVesselRow(row, entry, id) {
  const { name, sailors, rowers, marines, speeds, cargo, ac, shp } = row.facts;

  const roles = [];
  const complement = (key, label, n, motive) => {
    if (n != null && n > 0) roles.push({ key, label, required: n, aboard: 0, motive });
  };
  complement("sailors", "Sailors", sailors, true);
  complement("rowers", "Rowers", rowers, true);
  complement("marines", "Marines", marines, false);

  const key = rowClaimKey(row);
  const draft = printedDrafts().find((one) => rowClaimKey({ label: one.name }) === key)?.draft ?? null;

  return {
    name,
    type: VEHICLE_ACTOR_TYPE,
    ...(entry.icon ? { img: entry.icon } : {}),
    flags: { [MODULE_ID]: { cookbook: stampForEntry(entry, { id: `${id}.${key}`, cite: entry.cite ?? "" }) } },
    system: {
      kind: "sea",
      description: bookText([], entry.cite ?? "", { id, book: entry.book, page: entry.pages?.[0] }),
      ...(cargo != null ? { cargo: { capacityStone: cargo } } : {}),
      ...(roles.length ? { crew: { roles } } : {}),
      ...(Object.keys(speeds).length ? { speeds } : {}),
      ...(draft !== null ? { draft } : {}),
      ...(ac !== null ? { ac } : {}),
      ...(shp != null ? { shp: { value: shp, max: shp } } : {}),
    },
  };
}

/**
 * What makes one table ROW distinct from its neighbours, for the dedup claim:
 * the whole printed label, folded. Never the grid's own row key (`slugLabel`),
 * which drops the parenthetical, so two rows differing only in it (RR pp. 134,
 * 151, 161) would share a claim and the second be skipped.
 */
export const rowClaimKey = (row) =>
  String(row?.label ?? row?.key ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || String(row?.key ?? "row");

/** The vehicle tables' spec for `pressedNode`: the transform's list of ids and its fold of a press. */
const VEHICLE_SPEC = Object.freeze({
  label: "vehicles",
  noun: "vehicle",
  serves: vehicleRecords.serves,
  node: vehicleRecords.nodeOf,
});

/**
 * Import the printed vehicles, one ACTOR per table row.
 *
 * A vehicle is an actor. The dedup claim is per row, not per entry: one register
 * entry covers the whole table (`rowClaimKey`).
 *
 * `repair`, a tally (`repairTally`), writes each row this world already holds
 * over its vehicle in place (`REPAIR.vehicle`) instead of passing over it, and
 * counts into the tally; an entry whose book is not open here counts refused.
 */
export async function importVehicles({ only = null, repair = null } = {}) {
  if (!game.user.isGM) return notifyGuidance("warn", notice("gmActors"));
  if (!CONFIG.Actor.dataModels?.[VEHICLE_ACTOR_TYPE]) {
    notifyFault("warn", notice("typeMissing", { kind: said("kind.vehicles") }));
    return [];
  }
  // A vessel's draft is printed in a table of its own (RR 331).
  await ensure("seaTables");
  const made = [];
  let skipped = 0;
  for await (const [id, entry] of counted("vehicles", wanted(VEHICLE_SPEC, vehicleEntries(), only))) {
    const { node, reason } = await pressedNode(id, VEHICLE_SPEC);
    // Nothing to read: the book is not connected or its file cannot be opened, or its page no longer matches.
    if (!node) {
      if (repair) countRepair(repair, reason === "book-closed" ? "book-closed" : "no-match", id);
      continue;
    }
    for (const grid of Object.values(node.fields?.grids ?? {})) {
      for (const row of grid?.rows ?? []) {
        const rowId = `${id}.${rowClaimKey(row)}`;
        const have = await importedActor(rowId, { copies: false });
        if (have) {
          skipped++;
          if (repair) countRepair(repair, await repairWrite(have, bindVehicleRow(row, entry, id), REPAIR.vehicle, repair), rowId);
          continue;
        }
        const doc = await claimActorImport(rowId, async () => {
          // An Actor folder (`actorFolderFor`), never an Item one.
          const folder = (await actorFolderFor(id))?.id ?? null;
          return createDoc(Actor, { ...bindVehicleRow(row, entry, id), folder });
        });
        if (doc) made.push(doc);
      }
    }
  }
  ui.notifications?.info(
    importNotice("vehicles", made.length, skipped, [repair ? said("repaired") : ""]),
  );
  return made;
}


/* -------------------------------------------- */
/*  Equipment                                   */
/* -------------------------------------------- */

/**
 * The core item type an equipment entry becomes, from the register's own
 * group rather than a name scan. `animal` is not here: a mount imports as an
 * actor (see importEquipment).
 */
const EQUIPMENT_TYPE = Object.freeze({
  weapon: "weapon",
  armor: "armor",
  shield: "armor", // the system models a shield as armour with type "shield"
});

/** The core item type for an entry, defaulting to plain inventory. */
export const equipmentTypeOf = (entry) => EQUIPMENT_TYPE[entry?.meta?.group] ?? "item";

/**
 * The numbers a `values` extraction located in the seat's own prose, as the flat
 * fields the binding reads (`aac`, `cost`, `weight6`). The extraction names the
 * field and the unit the page states it in (`weight6` counts sixths of a
 * stone), so this only converts units, never values. An unknown field is skipped.
 */
export function locatedValues(node) {
  const out = {};
  for (const found of node?.fields?.values ?? []) {
    const amount = Number(found?.amount);
    if (!Number.isFinite(amount)) continue;
    switch (found.field) {
      case "aac":
      case "cost":
      case "weight6":
        out[found.field] = amount;
        break;
      case "weight6.stone":
        out.weight6 = amount * SIXTHS_PER_STONE;
        break;
      case "weight6.item":
        // An "item" is the sixth-stone unit: the page's count is the schema's number.
        out.weight6 = amount;
        break;
      default:
        break;
    }
  }
  return out;
}

/**
 * Bind an equipment entry to the core item it should become. The cookbook
 * pre-declares nothing the page says: name and citation always, the
 * descriptor text from the page, and cost, weight, a weapon's damage and an
 * armour's AC only when a locator read them from the seat's own book; absent
 * one, the item takes the system's defaults and carries its `unaudited` marker.
 * The type still buys the behaviour (a weapon attacks, armour is worn).
 */
export function bindEquipment(entry, node, id) {
  const cite = entry.cite ?? "";
  const meta = entry.meta ?? {};
  const f = { ...(node?.fields ?? {}), ...locatedValues(node) };
  let type = equipmentTypeOf(entry);

  // The equipment feature owns the rule mapping a gear name to its item type
  // and stats; with no class for the name, the register's own type stands.
  // See docs/equipment/DECISIONS.md, "The equipment root".
  const klass = equipmentClass(entry.name) ?? null;
  if (klass?.type) type = klass.type;

  // Fields that exist only on the chosen type. `item` takes subtype and an
  // explicit quantity; weapon and armor have no subtype and take the schema's
  // initial quantity.
  const typed = {};
  if (type === "item") {
    typed.subtype = meta.subtype === "clothing" ? "clothing" : "item";
    typed.quantity = 1;
  } else if (type === "weapon") {
    // A page-extracted value wins; gear the weapons table never listed falls
    // back to the equipment root's stat. melee/missile likewise.
    const damage = f.damage ?? (klass?.damage || undefined);
    if (damage) typed.damage = weaponBaseDamage(damage);
    if (Number.isFinite(f.bonus)) typed.bonus = { attack: f.bonus, damage: 0 };
    const melee = typeof f.melee === "boolean" ? f.melee : klass?.melee;
    const missile = typeof f.missile === "boolean" ? f.missile : klass?.missile;
    if (typeof melee === "boolean") typed.melee = melee;
    if (typeof missile === "boolean") typed.missile = missile;
    if (f.range) typed.range = f.range;
    // A weapon-torch is a single wielded torch and takes the schema's initial
    // quantity. A supply of torches is a stackable `item`.
  } else if (type === "armor") {
    // The extraction's field is still spelled `aac`; the system's is `ac`.
    if (Number.isFinite(f.aac)) typed.ac = { value: f.aac };
    // A shield entry is the `shield` type; any other type waits for the page.
    if (meta.group === "shield") typed.type = "shield";
    else if (f.armorType) typed.type = f.armorType;
  }

  // What the extras layer is told about the document, in its scope (see the
  // flags block below). The register names a shield's form; the overlay owns
  // what the form does.
  const extras = {
    ...(klass?.light ? { light: true } : {}),
    ...(meta.shieldVariant ? { shieldVariant: meta.shieldVariant } : {}),
  };

  return {
    name: entry.name,
    type,
    img: abilityIcon(entry),
    system: {
      description: entryText(node, id, cite),
      ...typed,
      // Page values: present only when a locator read them from the seat's own book.
      ...(Number.isFinite(f.cost) ? { cost: f.cost } : {}),
      ...(Number.isFinite(f.weight6) ? { weight6: f.weight6 } : {}),
    },
    flags: {
      [MODULE_ID]: {
        // Provenance: bookkeeping for re-import, update and prune.
        cookbook: stampForEntry(entry, { id, cite }),
        minted: true,
        // The markers the equipment feature also writes in this scope (the light
        // and the shield form) and its sheets, overlays and formation layers read.
        ...extras,
      },
    },
  };
}

/**
 * The loads an animal's own description states, in sixths of a stone: its
 * normal and maximum load, read out of the prose imported as its description.
 * An animal whose book says nothing arrives unstated.
 */
export function loadsFromText(text) {
  const t = String(text ?? "").toLowerCase().replace(/\s+/g, " ");
  const grab = (re) => {
    const m = re.exec(t);
    return m ? Number(m[1].replace(/,/g, "")) : null;
  };
  const normal = grab(/normal load of ([\d,]+) stones?/);
  const max = grab(/maximum load of ([\d,]+) stones?/);
  const six = (st) => (st == null ? null : Math.round(st * 6));
  return { unencumbered6: six(normal), capacity6: six(max) };
}

/**
 * The land speed an animal's description states, in feet per turn: the first
 * of the printed pair, the exploration figure the other speeds derive from.
 */
export function speedFromText(text) {
  const m = /speed of ([\d,]+)\s*[’']/.exec(String(text ?? "").replace(/\s+/g, " "));
  return m ? Number(m[1].replace(/,/g, "")) : null;
}

/**
 * Bind an `animal` equipment entry to an ACTOR instead of an item. Needs the
 * `acks-extras.animal` sub-type; where the world cannot hold it the entry
 * stays an item, which the caller decides.
 */
export function bindAnimal(entry, node, id) {
  const cite = entry.cite ?? "";
  const f = node?.fields ?? {};
  // The description states what it carries and how fast it goes; a field supplied directly wins.
  const prose = entryText(node, id, cite);
  const told = warGear.isFigured(String(id)) ? "" : prose;
  const loads = loadsFromText(told);
  const six = (v) => (Number.isFinite(v) ? v / 6 : null);
  const normalSt = Number.isFinite(f.unencumbered6) ? six(f.unencumbered6) : six(loads.unencumbered6);
  const capacitySt = Number.isFinite(f.capacity6) ? six(f.capacity6) : six(loads.capacity6);
  const loadFlags = normalSt == null && capacitySt == null
    ? null
    : {
        ...(normalSt != null ? { normal: normalSt } : {}),
        ...(capacitySt != null ? { capacity: capacitySt } : {}),
      };
  const movement = Number.isFinite(f.movement) ? f.movement : speedFromText(told);
  return {
    name: entry.name,
    type: ANIMAL_TYPE,
    img: abilityIcon(entry),
    system: {
      // One details object: a second `details` spread would replace it wholesale.
      details: {
        biography: prose,
        ...(Number.isFinite(f.morale) ? { morale: f.morale } : {}),
      },
      animal: {
        species: entry.name,
        // Page values: present only if the seat's book supplied them.
        ...(Number.isFinite(f.cost) ? { cost: f.cost } : {}),
        ...(typeof f.mountable === "boolean" ? { mountable: f.mountable } : {}),
      },
      ...(Number.isFinite(movement) ? { movement: { base: movement } } : {}),
    },
    flags: {
      [MODULE_ID]: {
        cookbook: stampForEntry(entry, { id, cite }),
        minted: true,
        // A creature's carrying capacity has one live store, the one `capacity6()`
        // reads and the monster sheet edits; the loads are written there, not to
        // the animal sub-type's like-named fields.
        ...(loadFlags ? { extras: { load: loadFlags } } : {}),
      },
    },
  };
}

/** @typedef {{name: string, cite?: string, meta?: {group?: string, engine?: string}}} EquipmentEntry an equipment entry of the cookbook */
/** @typedef {{fields?: Record<string, unknown>}} ExecutedEntry an entry as its page filled it */

/**
 * Bind a piece of artillery's entry to a vehicle of the kind `engine`
 * (`vehicles/engine.mjs`). Its figures stay blank, so each shows the imported
 * figure of the type it is built as; a price its own book states is its own.
 * @param {EquipmentEntry} entry
 * @param {ExecutedEntry} node
 * @param {string} id
 */
function bindEngine(entry, node, id) {
  const cite = entry.cite ?? "";
  const { cost } = equipmentRecords.ownFigures(entry, node, id);
  return {
    name: entry.name,
    type: VEHICLE_ACTOR_TYPE,
    img: String(abilityIcon(entry)),
    system: {
      kind: ENGINE_KIND,
      engine: { type: entry.meta?.engine, ...(cost === undefined ? {} : { costGp: cost }) },
      description: entryText(node, id, cite),
    },
    flags: { [MODULE_ID]: { cookbook: /** @type {object} */ (stampForEntry(entry, { id, cite })), minted: true } },
  };
}

/**
 * The actor an equipment entry makes (`isActorEntry`): artillery's vehicle, or an animal at the price its own book states.
 * @param {unknown} found the cookbook's entry
 * @param {unknown} executed
 * @param {unknown} claim its id
 */
function bindEquipmentActor(found, executed, claim) {
  const [entry, node, id] = [/** @type {EquipmentEntry} */ (found), /** @type {ExecutedEntry} */ (executed), String(claim)];
  if (isEngineEntry(entry)) return bindEngine(entry, node, id);
  const { cost } = equipmentRecords.ownFigures(entry, node, id);
  return bindAnimal(entry, cost === undefined ? node : { ...node, fields: { ...node.fields, cost } }, id);
}

/**
 * The piece of artillery another entry made of the type this one names, or
 * null: two books print one engine under two names.
 * @param {unknown} entry the cookbook's entry
 * @param {unknown} id
 * @returns {Promise<Actor.Implementation | null>}
 */
async function sameEngine(entry, id) {
  if (!isEngineEntry(entry)) return null;
  const type = /** @type {EquipmentEntry} */ (entry).meta?.engine;
  const held = /** @type {Actor.Implementation[]} */ (await importedActorsOfType(VEHICLE_ACTOR_TYPE));
  const built = (/** @type {string | null} */ claim) => /** @type {{entry?: {meta?: {engine?: string}}} | null} */ (cookbookEntry(claim))?.entry?.meta?.engine;
  return held.find((doc) => {
    const claim = /** @type {string | null} */ (claimedId(doc));
    return claim !== id && built(claim) === type;
  }) ?? null;
}

/** The equipment entries' spec for `listed` and `pressedNode`: the transform's list of books and its fold of a press. */
const EQUIPMENT_SPEC = Object.freeze({
  label: "equipment",
  noun: "equipment",
  serves: equipmentRecords.serves,
  node: equipmentRecords.nodeOf,
});

/**
 * Import one equipment entry, deduped by cookbook id.
 *
 * Most entries become world ITEMS. An animal and a piece of artillery become
 * ACTORS when the world can hold them (`isActorEntry`), else items.
 *
 * An entry whose book is not open on this seat, or whose page no longer
 * matches, is passed over (`pressedNode`) and counted into `passed`, a
 * `passedOver` tally, where one is given; nothing is created from the entry's
 * shape alone. An entry whose book the transform does not list builds nothing.
 *
 * `repair`, a tally, writes the entry over a document this world already
 * holds for it, in place (`repairEquipment`), instead of returning it as is.
 */
export async function importEquipment(id, folderId, { repair = null, passed = null } = {}) {
  const found = cookbookEntry(id);
  if (!found) return null;
  if (!listed(EQUIPMENT_SPEC, id)) return null;

  const asActor = isActorEntry(found.entry);
  // Ask the compendium imports land in, never `game.items`/`game.actors`; an animal is asked of the actor side.
  const existing = asActor ? await importedActor(id, { copies: false }) : await importedItem(id);
  if (existing) {
    if (unrepaired(repair, existing)) countRepair(repair, await repairEquipment(existing, id, asActor, repair));
    return existing;
  }

  const build = async () => {
    const { node, reason } = await pressedNode(id, EQUIPMENT_SPEC);
    if (!node) passed?.count(reason);
    return node;
  };

  if (asActor) {
    const node = await build();
    if (!node) return null;
    const twin = await sameEngine(found.entry, id);
    if (twin) {
      const merged = /** @type {string[] | undefined} */ (/** @type {{merged?: string[]} | undefined} */ (twin.getFlag(MODULE_ID, "cookbook"))?.merged);
      return twin.update({ [`flags.${MODULE_ID}.cookbook.merged`]: [...(merged ?? []), id] });
    }
    // The one actor destination rule (`actorFolderFor`).
    const folder = (await actorFolderFor(id, found))?.id ?? null;
    return createDoc(Actor, { ...bindEquipmentActor(found.entry, node, id), folder });
  }

  return claimImport(id, async () => {
    const node = await build();
    return node ? importEquipmentItem(found, id, folderId, node) : null;
  });
}

/**
 * Write one equipment entry over the document this world holds for it. A
 * document another book's printing was merged into answers for its OWN entry
 * (`cookbook.id`), so it is rebuilt from that one, never from the id it
 * absorbed. Resolves to `refreshImported`'s plan, or to why nothing was written.
 */
async function repairEquipment(doc, id, asActor, tally = null) {
  const own = doc.getFlag(MODULE_ID, "cookbook")?.id ?? id;
  const found = cookbookEntry(own);
  if (!found) return "no-match";
  if (asActor) return repairFromPress(doc, own, (node) => bindEquipmentActor(found.entry, node, own), isEngineEntry(found.entry) ? REPAIR.vehicle : REPAIR.animal, tally, equipmentRecords.nodeOf);
  const result = await repairFromPress(doc, own, (node) => buildEquipmentItem(found, own, node), REPAIR.equipment, tally, equipmentRecords.nodeOf);
  // The entry's book is closed here; the price grid, in a book that is open, still states the item's figures.
  return result === "book-closed" ? repairPriced(doc, found, tally) : result;
}

/**
 * Is what another book's entry prices at `own` a different thing from the grid
 * row priced at `grid`, however alike the two are named? An entry of the grid's
 * own book never is, and one that states no price takes the grid's.
 */
const pricedApart = (found, own, grid) => !!found && bookOf(found) !== WEAPON_TABLE.book && own > 0 && own !== grid;

/**
 * Write the price grid's figures over an item whose entry cannot be read on this
 * seat: its cost and weight, and the capacity and days the row's label states.
 * Nothing else is written, so the item keeps the entry's description, name,
 * picture and stamp. Resolves to the written plan, or `book-closed` where the
 * grid prices nothing for the entry.
 */
async function repairPriced(doc, found, tally) {
  const figures = { system: {}, flags: { [MODULE_ID]: {} } };
  if (!(await withGridFigures(figures, found.entry))) return "book-closed";
  if (pricedApart(found, doc.system?.cost, figures.system.cost)) return "book-closed";
  return repairWrite(doc, figures, REPAIR.equipment, tally);
}

/**
 * The item a price row made that this entry's price resolves to and no entry has
 * claimed yet, or null: the row `gridRowFor` gives the entry's name where the grid
 * is open, else the one price-row item whose printed name is the entry's.
 */
async function heldPriceRow(entry) {
  if (!["gear", "clothing"].includes(entry.meta?.group)) return null;
  const isRow = (doc) => String(doc?.getFlag(MODULE_ID, "cookbook")?.id ?? "").startsWith("def.priced.");
  const priced = await gridRowFor(entry);
  if (priced) {
    const held = await importedItem(pricedId(priced.name));
    return held && held.getFlag(MODULE_ID, "cookbook")?.id === pricedId(priced.name) ? held : null;
  }
  const rows = new Set();
  const index = await libraryNameIndex();
  for (const k of nameKeys(entry.name)) for (const doc of index.get(k) ?? []) if (isRow(doc)) rows.add(doc);
  return rows.size === 1 ? [...rows][0] : null;
}

/**
 * Take over the item a price row made, as the entry's own: the entry's build is
 * written over it under the equipment repair policy, so a Judge's prose, quantity
 * and subtype stay, and a cost or weight the row holds stays too; then the item
 * answers to the entry's id and book, and for the row's id still. Resolves to the item, or null where the
 * build is another document type.
 */
async function claimPriceRow(held, built, id, bookId) {
  const { id: stamped, merged = [] } = /** @type {{ id: string, merged?: string[] }} */ (held.getFlag(MODULE_ID, "cookbook"));
  const kept = ["cost", "weight6"].filter((key) => held.system?.[key]);
  const plan = await refreshImported(held, built, { ...REPAIR.equipment, keep: [...REPAIR.equipment.keep, ...kept] });
  if (plan?.refused) return null;
  await held.update({
    [`flags.${MODULE_ID}.cookbook.id`]: id,
    [`flags.${MODULE_ID}.cookbook.merged`]: [...new Set([...merged, stamped])],
    ...(bookId ? { [`flags.${MODULE_ID}.cookbook.book`]: bookId } : {}),
  });
  overlaps.merged++;
  return rememberImported(stamped, reidentifyImported(stamped, id, held));
}

/** Build and create the ITEM half of an equipment import (the claimed body). */
async function importEquipmentItem(found, id, folderId, node) {
  const doc = await buildEquipmentItem(found, id, node);
  // An item a price row made while this entry's book was closed is this entry's.
  const row = await heldPriceRow(found.entry);
  if (row && !pricedApart(found, doc.system?.cost, row.system?.cost)) {
    const taken = await claimPriceRow(row, doc, id, bookOf(found));
    if (taken) return taken;
  }
  const folder = folderId ?? (await ensureItemFolder(id))?.id ?? null;
  // Two books printing one thing is one document (`reconcileByName`).
  const verdict = warGear.isFigured(String(id)) ? { skip: false } : await reconcileByName(doc, id, bookOf(found));
  if (verdict.skip) {
    // The kept document took this entry's name and figures: the rest, its page reference included, is written as a repair writes it.
    const kept = /** @type {{getFlag: (scope: string, key: string) => {id?: string}|undefined}} */ (verdict.doc);
    if (kept.getFlag(MODULE_ID, "cookbook")?.id === id) await refreshImported(/** @type {object} */ (kept), doc, REPAIR.equipment);
    return verdict.doc;
  }
  const item = await createDoc(Item, {
    ...doc,
    folder,
    ...(verdict.name
      ? {
          name: verdict.name,
          flags: foundry.utils.mergeObject(doc.flags ?? {}, { [MODULE_ID]: { cookbook: { printed: verdict.printed } } }, { inplace: false }),
        }
      : {}),
  }, { unfinished: true });
  // The equipment feature owns the annotation layer (container capacities and
  // the like); its profiles key off the printed name.
  try {
    await annotateItem(item);
  } catch (err) {
    console.warn(`${MODULE_ID} | equipment annotation skipped for ${item?.name}`, err);
  }
  await finished(item);
  return item;
}

/**
 * Enrich a gear or clothing document with the cost and weight from the RR price
 * grids (p131/p132), materialized per-seat, and the capacity and days the row's
 * label states. A row sold by the count makes a stack of that many, each with its
 * share of the row's figures. A category with several priced variants stays unpriced.
 * Resolves to whether the grid priced the entry.
 */
async function withGridFigures(doc, entry) {
  if (!["gear", "clothing"].includes(entry.meta?.group)) return false;
  const priced = await gridRowFor(entry);
  const count = priced?.count ?? 1;
  if (priced?.cost != null) doc.system.cost = unitCost(priced.cost, count);
  if (priced?.weight6 != null) doc.system.weight6 = unitWeight6(priced.weight6, count);
  if (count > 1) doc.system.quantity = count;
  const held = capacityFor(priced, entry.name);
  if (held != null) withCapacity(doc, held);
  const days = daysFor(priced, entry.name);
  if (days != null) withDays(doc, days);
  return priced?.cost != null || priced?.weight6 != null || held != null || days != null;
}

/**
 * The creation data for one equipment ITEM: the binding, then the page values
 * the price grids and the entry's own paragraphs supply. Everything an import
 * does except deciding where the document goes and writing it, so a repair
 * builds exactly what an import would.
 */
async function buildEquipmentItem(found, id, node) {
  const doc = bindEquipment(found.entry, node, id);
  // What the entry's own paragraphs state (a cost run-in, a stone weight, a damage die, a vessel's figures), read by position.
  const own = equipmentRecords.ownFigures(found.entry, node, id);
  // Another book's entry that prices its own thing is not the grid's, however alike the two are named.
  if (bookOf(found) === WEAPON_TABLE.book || own.cost == null) await withGridFigures(doc, found.entry);
  if (!doc.system.cost && own.cost != null) doc.system.cost = own.cost;
  if (!doc.system.weight6 && own.weight6 != null) doc.system.weight6 = own.weight6;
  if (doc.type === ITEM_TYPE.weapon && !doc.system.damage && own.damage) doc.system.damage = own.damage;
  if (own.vessel) withVessel(doc, own.vessel.daily === undefined ? { ...own.vessel, daily: await dayWaterIn(own.vessel.holds.unit) } : own.vessel);
  return doc;
}

/**
 * Bulk import: every equipment entry, shared folder, dedup via importEquipment.
 * `repair`, a tally, writes each entry this world already holds over its
 * document in place instead of passing over it (`importEquipment`), and
 * `repair.tables`, a set of `weapons`, `armor` and `priced`, names the printed
 * tables it writes over as well.
 */
export async function importAllEquipment({ only = null, repair = null } = {}) {
  if (!game.user.isGM) return notifyGuidance("warn", notice("gmItems"));
  const ids = cookbookEquipmentIds().filter((id) => !only || only.has(id));
  const bar = progressBar(game.i18n.localize(`${LANG_PREFIX}.ui.progressEquipment`), ids.length);
  /** @type {string[]} */
  const created = [];
  /** @type {string[]} */
  const animals = [];
  const passed = passedOver();
  try {
    await prepareItemShelves();
    const folder = null; // per-id shelf
    const batch = itemBatch();
    for (const id of ids) {
      await pausePoint(batch.drain);
      const entry = cookbookEntry(id)?.entry;
      // A name is a key too: two books' printings of one thing are told by it (`reconcileByName`).
      const keys = [id, ...nameKeys(/** @type {{name?: string} | undefined} */ (entry)?.name)];
      await batch.clear(keys);
      // "Already here?" is asked of the collection the document goes to: actors
      // for an animal or an engine, and the compendium imports land in, not the world.
      const asActor = isActorEntry(entry);
      const before = asActor ? await importedActor(id, { copies: false }) : await importedItem(id);

      await batch.step(keys, async () => {
        const doc = await importEquipment(id, folder, { repair, passed });
        // An engine another entry's actor answers for made nothing.
        if (doc && !before && (!asActor || claimedId(doc) === id)) {
          created.push(id);
          if (asActor && !isEngineEntry(entry)) animals.push(id);
        }
      });
      bar.step(entry?.name ?? id);
    }
    await batch.drain();
  } finally {
    bar.finish();
  }
  if (passed.lines.length) ui.notifications?.info(runNotice(said("equipment", { list: passed.lines.join("; ") }), []));
  const over = { closed: passed.closed, unmatched: passed.unmatched };
  // The tables are no entry's: a pass narrowed to entries reaches only the tables
  // its repair tally names (`tally.tables`); a whole import reaches all three.
  const tables = repair ? (repair.tables ?? new Set()) : only ? new Set() : new Set(["weapons", "armor", "priced"]);
  const weapons = tables.has("weapons") ? await importWeapons(undefined, { repair }) : null;
  const armor = tables.has("armor") ? await importArmor(undefined, { repair }) : null;
  // Last: it asks which price rows the entries above already claim.
  const priced = tables.has("priced") ? await importPricedGear(undefined, { repair }) : null;
  const poisons = tables.has("priced") ? await importPoisons(undefined, { repair }) : null;
  reportOverlaps();
  return { total: ids.length, created: created.length, animals: animals.length, passed: over, weapons, armor, priced, poisons };
}


/* -------------------------------------------- */
/*  Weapon / armour TABLES → items (per-seat)   */
/* -------------------------------------------- */

/** camelCase cookbook id for a table-materialized weapon. */
const weaponId = (name) => `def.weapon.${slugLabel(name).replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase())}`;

/**
 * Materialize the RR weapons TABLE into `weapon` items from the reader's own
 * book (see weapon-tables.mjs). A grid has no prose of its own, so a bookless
 * seat gets nothing here. Deduped by cookbook id; each item carries its full
 * set of attack/damage modes (weapon-tables `damageModes`).
 * `repair`, a tally (`repairTally`), writes each row this world already holds
 * over its document in place (`rewriteRow`) instead of passing over it.
 * @param {string} [folderId]
 * @param {{repair?: object|null}} [opts]
 * @returns {Promise<{table:number, created:number}>}
 */
export async function importWeapons(folderId, { repair = null } = {}) {
  let press;
  let raw;
  let rows;
  try {
    press = await pressGrid(WEAPON_TABLE);
    if (press.reason === "book-closed") return { table: 0, created: 0, reason: "book not connected" };
    raw = weaponRecords.rowsOf(press);
    rows = weaponRecords.weaponRows(raw, WEAPON_TABLE);
  } catch (err) {
    console.error(`${MODULE_ID} | weapon-table extraction failed`, err);
    return { table: 0, created: 0, reason: "extraction error" };
  }
  if (!rows.length) return { table: 0, created: 0, reason: "table not found in book" };
  // A lone label the press took at a page break may be a line printed at the break rather than a sub-header, and the rows under it carry its text as their group.
  const seamLabels = new Set(raw.filter((r) => r.seam).map((r) => r.label));
  const seamed = rows.filter((r) => r.block != null && seamLabels.has(r.block)).map((r) => r.name);
  if (seamed.length) notifyGuidance("warn", `${MODULE_ID} | ${game.i18n.format(`${LANG_PREFIX}.ui.weaponSeam`, { names: seamed.join(", ") })}`);
  const folder = folderId ?? (await ensureItemFolder("def.weapon."))?.id ?? null;
  /** @type {string[]} */
  const created = [];
  // Which kind each row is cannot be asked here: the weapon rows are published
  // from the documents this loop makes.
  const batch = itemBatch();
  for (const row of rows) {
    await pausePoint(batch.drain);
    const id = weaponId(row.name);
    await batch.clear([id]);
    // Each row cites the page it was read from.
    const cite = citeFor(WEAPON_TABLE.book, row.page);
    // Whether an ammunition row names a carrying device is the equipment root's
    // question; a row it names none for is a bare stack.
    const build = () =>
      row.ammunition
        ? bindAmmoRow(row, id, cite, { device: !!gearProfileFor(row.name) })
        : bindWeaponRow(row, id, cite);
    const held = await importedItem(id);
    if (held) {
      await rewriteRow(held, build, row.ammunition ? REPAIR.ammunition : REPAIR.weapon, repair);
      continue;
    }
    const doc = build();
    await batch.step([id], async () => {
      const item = rememberImported(id, await createDoc(Item, { ...doc, folder }, { unfinished: row.ammunition }));
      if (!item) return;
      // The annotation layer belongs to the equipment feature.
      if (row.ammunition) {
        try {
          await annotateItem(item);
        } catch (err) {
          console.warn(`${MODULE_ID} | equipment annotation skipped for ${item.name}`, err);
        }
        await finished(item);
      }
      created.push(id);
    });
  }
  await batch.drain();
  return { table: rows.length, created: created.length };
}

/** camelCase cookbook id for a table-materialized armour item. */
const armorId = (name) => `def.armor.${slugLabel(name).replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase())}`;

/**
 * Cookbook id for an item materialized from a printed price row. Folds the
 * whole printed name, parenthetical included (`slugLabel` drops it), which is
 * what tells two rows of one thing apart (RR p. 129); `rowClaimKey` keeps the
 * same distinction for vehicles.
 */
const pricedId = (name) =>
  `def.priced.${String(name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "row"}`;

/**
 * The core item subtype a printed price section corresponds to, defaulting to
 * plain inventory. A grid row has no register entry, so its section heading
 * answers, matched against the system's subtype vocabulary by key and by
 * localized label.
 * See docs/importer/DECISIONS.md, "A grid row is what the SECTION above it says, not what its name looks like".
 */
function subtypeForSection(section) {
  const want = slug(section);
  if (!want) return "item";
  for (const [key, label] of Object.entries(CONFIG.ACKS?.item_subtypes ?? {})) {
    if (slug(key) === want || slug(game.i18n?.localize?.(label) ?? label) === want) return key;
  }
  return "item";
}

/**
 * Write a table row's fresh build over the document this world holds for it,
 * under `policy`, and count it into `repair`. Nothing without a tally: an
 * import passes a held row over. `build` is called only when it writes.
 */
async function rewriteRow(held, build, policy, repair) {
  if (!repair || !unrepaired(repair, held)) return;
  countRepair(repair, await repairWrite(held, build(), policy, repair));
}

/**
 * The item a printed price row makes: the type the equipment root maps its
 * name to (plain inventory without it), the subtype its section heading names,
 * and its price and weight from the page. A row sold by the count makes a stack
 * of that many, each with its share of the two.
 */
export function pricedDoc(row, id, cite) {
  // The equipment root maps a name to its item type; a row it has no class for is plain inventory.
  const klass = equipmentClass(row.name) ?? null;
  const type = klass?.type ?? "item";
  const subtype = subtypeForSection(row.section);
  const count = row.count ?? 1;
  const doc = {
    name: row.name,
    type,
    img: "icons/containers/bags/pouch-simple-brown.webp",
    system: {
      ...(type === "item" ? { subtype } : {}),
      ...(type === "item" || count > 1 ? { quantity: count } : {}),
      ...(row.cost != null ? { cost: unitCost(row.cost, count) } : {}),
      ...(row.weight6 != null ? { weight6: unitWeight6(row.weight6, count) } : {}),
    },
    flags: { [MODULE_ID]: { cookbook: sourceStamp({ id, cite }, { run: false, require: ["id", "cite"] }), minted: true } },
  };
  if (row.capacity != null) withCapacity(doc, row.capacity);
  // Its own label is the page's statement of how long a unit lasts, whether or not the row carries it read.
  const days = row.days ?? labelDays(row.name);
  if (days != null) withDays(doc, days);
  return doc;
}

/**
 * Stamp how many days one unit of the item lasts, where the page stated it:
 * `cookbook.read.days`, which the provision reader takes as the item's size.
 * Nothing is written for an item whose page states none.
 */
export function withDays(doc, days) {
  const flags = (doc.flags[MODULE_ID] ??= {});
  const cookbook = (flags.cookbook ??= {});
  cookbook.read = { ...cookbook.read, days };
}

/** A person's water for a day (RR p. 276) in the unit a vessel is measured in, from the imported ration; null in another unit or with no table. */
async function dayWaterIn(unit) {
  if (unit !== "gallon") return null;
  await ensure(SURVIVAL_DOC, ["ration"]);
  return peeking(() => numOrNull(optTable(SURVIVAL_DOC, "ration")?.waterGallons));
}

/**
 * Stamp what a vessel holds and what a person drinks in a day, from
 * `readStatedFigures`' `vessel` (`text-spans.mjs`): `cookbook.read.holds`
 * (`{amount, unit}`) and `cookbook.read.daily` (the same unit), and `perDay`
 * where the page counts the day in vessels. A vessel with no day's need known keeps its holding alone. Nothing is written for a null reading.
 */
export function withVessel(doc, figures) {
  if (!figures) return;
  const flags = (doc.flags[MODULE_ID] ??= {});
  const cookbook = (flags.cookbook ??= {});
  cookbook.read = { ...cookbook.read, holds: { ...figures.holds }, ...(figures.daily ? { daily: figures.daily } : {}), ...(figures.perDay ? { perDay: figures.perDay } : {}) };
}

/**
 * Declare how much an item holds, in stone, where the page stated it: the
 * gear flag's `capacity`, the same field the item sheet's Construction tab
 * edits. Nothing is written for an item whose page states none.
 */
export function withCapacity(doc, stone) {
  const flags = (doc.flags[MODULE_ID] ??= {});
  flags[FLAG_GEAR] = { ...flags[FLAG_GEAR], capacity: stone };
  // The page's figure, beside the import's stamp, so a surface can tell it from a Judge's (`printed-layers.mjs` `capacitySource`).
  const cookbook = (flags.cookbook ??= {});
  cookbook.read = { ...cookbook.read, capacity: stone };
}

/**
 * Materialize the printed price rows that no cookbook entry of its own
 * claims. A row an entry of an open book resolves, or whose entry the library
 * already holds an item for, is left alone (that item carries the book's own
 * description); everything else becomes an item priced from the reader's own
 * page, and the entry's import takes it over once its book is open
 * (`claimPriceRow`).
 *
 * `repair`, a tally (`repairTally`), first writes each row this world already
 * made an item of over that item in place (`rewriteRow`).
 * @param {string} [folderId]
 * @param {{repair?: object|null}} [opts]
 */
export async function importPricedGear(folderId, { repair = null } = {}) {
  let rows;
  let seams;
  try {
    const priced = await pricedRows();
    if (!priced) return { rows: 0, created: 0, reason: "book not connected" };
    ({ rows, seams } = priced);
  } catch (err) {
    console.error(`${MODULE_ID} | price-row extraction failed`, err);
    return { rows: 0, created: 0, reason: "extraction error" };
  }
  if (!rows.length) return { rows: 0, created: 0, reason: "grid not found in book" };
  // A lone label the press took at a page break may be a line printed at the break, and the rows under it carry its text as their section.
  const seamed = rows.filter((r) => r.section && seams.has(r.section)).map((r) => r.name);
  if (seamed.length) notifyGuidance("warn", `${MODULE_ID} | ${game.i18n.format(`${LANG_PREFIX}.ui.priceSeam`, { names: seamed.join(", ") })}`);

  // A repair writes the rows this world already made items of; the loop below
  // then passes those over as claimed.
  // Each row cites the recipe page of its own grid (`row.table`), never another grid's.
  const citeOf = (row) => citeFor(WEAPON_TABLE.book, warGear.GRIDS[row.table].page);
  if (repair) {
    for (const row of rows) {
      const id = pricedId(row.name);
      const held = await importedItem(id);
      // An entry's item that answers for the row is the entry's to rewrite.
      if (held?.getFlag(MODULE_ID, "cookbook")?.id !== id) continue;
      await rewriteRow(held, () => pricedDoc(row, id, citeOf(row)), REPAIR.priced, repair);
      // A row that declares no place to be worn is annotated; one that declares any — a Judge's, or Annotate's — keeps it.
      if (!declaresSlots(held)) await annotatePriced(held);
    }
  }

  // What `rowFor` resolves, asked once for the whole grid: a row is claimed by
  // an entry with its key, or by an entry whose key it alone extends. A key
  // several rows extend claims none of them, nor does a key several rows
  // share by folding their qualifiers. An entry whose book is not open on this
  // seat is passed over by its import and makes no item, so it claims nothing
  // unless the library already holds its item: the row then makes its item from
  // the price page, and a later import of the entry takes that item over
  // (`claimPriceRow`).
  const rowKeys = rows.map((r) => priceKey(r.name));
  const gpOf = (/** @type {PriceRow} */ row) => Number(unitCost(row.cost, row.count ?? 1));
  /** @type {Map<string, Item.Implementation | null>} Each claimed row key with the item that claims it, null where its entry has made none yet. */
  const claimed = new Map();
  for (const id of cookbookEquipmentIds()) {
    const found = cookbookEntry(id);
    const made = /** @type {Item.Implementation | null} */ (await importedItem(id));
    if (!found || (!ctx.sessionDocs.has(bookOf(found)) && !made)) continue;
    const key = priceKey(found.entry?.name);
    if (!key) continue;
    const exact = new Set(rows.filter((r, i) => rowKeys[i] === key).map((r) => fullKey(r.name))).size;
    // Another book's thing of the same name at another price is not this row's.
    if (exact === 1 && made && pricedApart(found, /** @type {{cost?: number}} */ (made.system).cost, gpOf(rows[rowKeys.indexOf(key)]))) continue;
    if (exact === 1) claimed.set(key, made ?? claimed.get(key) ?? null);
    else if (exact > 1) continue;
    else {
      const ext = new Set(rowKeys.filter((rk, i) => rowExtends(rows[i].name, key)));
      if (ext.size === 1) claimed.set([...ext][0], claimed.get([...ext][0]) ?? made ?? null);
    }
  }

  // And whatever the library already holds, under either spelling: the loop
  // above knows only the declared entries, not what the tables mint at run time.
  // See docs/importer/DECISIONS.md, "One name has many printed forms, and the rule lives in lib".
  /** @type {Map<string, Item.Implementation[]>} */
  const library = new Map();
  for (const doc of /** @type {Item.Implementation[]} */ (await importedDocs("Item"))) {
    if (doc.flags[MODULE_ID]?.[FLAG_TEMPLATE_PART]) continue; // a place's own find or a class's copy, which answers for no row
    for (const k of nameKeys(doc.name)) library.set(k, [...(library.get(k) ?? []), doc]);
  }
  // A row printed at another price than the row a document already answers for is
  // another thing, however alike the names: a flask of oil and a barrel of it.
  const answers = (/** @type {Item.Implementation} */ doc, /** @type {PriceRow} */ row) => /** @type {boolean} */ (answersFor(doc.getFlag(MODULE_ID, "cookbook"), pricedId(row.name)));
  const otherThing = (/** @type {Item.Implementation} */ doc, /** @type {PriceRow} */ row) => {
    const other = answers(doc, row) ? null : /** @type {PriceRow[]} */ (rows).find((r, i) => r !== row && (claimed.get(String(rowKeys[i])) === doc || answers(doc, r)));
    if (other && gpOf(other) !== gpOf(row)) return true;
    return pricedApart(cookbookEntry(claimedId(doc)), /** @type {{cost?: number}} */ (doc.system).cost, gpOf(row));
  };
  rows.forEach((row, i) => {
    const held = [...nameKeys(row.name)].flatMap((k) => library.get(k) ?? []).find((doc) => !otherThing(doc, row));
    if (held) claimed.set(rowKeys[i], claimed.get(rowKeys[i]) ?? held);
  });

  // Their own shelf under Equipment: a row's group is a register fact about a
  // described entry, and these rows have no entry.
  const folder =
    folderId ?? (await ensureItemFolder("def.priced."))?.id ?? null;
  /** @type {string[]} */
  const created = [];
  const seen = new Set();
  const batch = itemBatch();
  for (const row of rows) {
    await pausePoint(batch.drain);
    const key = priceKey(row.name);
    const id = pricedId(row.name);
    // Claiming asks the lookup key, which drops the parenthetical; deduping asks
    // the id, which keeps it.
    if (!key || seen.has(id)) continue;
    await batch.clear([id]);
    if (claimed.has(key)) {
      await answerForRow(claimed.get(key), id);
      continue;
    }
    seen.add(id);
    if (await importedItem(id)) continue;
    await batch.step([id], async () => {
      const item = rememberImported(id, await createDoc(Item, { ...pricedDoc(row, id, citeOf(row)), folder }, { unfinished: true }));
      if (!item) return;
      await annotatePriced(item);
      await finished(item);
      created.push(id);
    });
  }
  await batch.drain();
  return { rows: rows.length, created: created.length };
}

/**
 * The item one printed poison becomes: a dose with its price, and the poison's
 * figures under the module's `poison` flag, which the item sheet edits.
 * @param {import("../transforms/poison-records.mjs").PoisonRow} row
 * @param {string} id
 * @param {string} cite
 */
export function poisonDoc(row, id, cite) {
  const name = game.i18n.format(`${LANG_PREFIX}.poison.${row.forage === null ? "venom" : "toxin"}`, { name: row.name });
  const doc = pricedDoc({ name, cost: row.cost, weight6: null, section: "", capacity: null }, id, cite);
  const figures = { saveMod: row.saveMod, injury: row.injury, ingestion: row.ingestion, effects: row.effects, forage: row.forage };
  doc.img = "icons/consumables/potions/bottle-round-corked-green.webp";
  doc.flags[MODULE_ID].poison = { ...figures, source: name, cite };
  // The page's own figures beside the stamp, so a repair tells a Judge's figure from the page's.
  doc.flags[MODULE_ID].cookbook.read = { poison: structuredClone(figures) };
  return doc;
}

/**
 * The Journal's venoms the Rulebook's list doesn't name, in whole or as one of
 * the names a row joins with a comma. None where either book is closed.
 * @param {import("../transforms/poison-records.mjs").PoisonRow[]} known the Rulebook's rows
 */
async function otherVenoms(known) {
  const grid = { ...BOOK_CODE.jj.venomGrid, read: BOOK_CODE.rr.poisonGrid.read };
  const press = await pressGrid(grid);
  const named = new Set(known.flatMap(({ name }) => [name, ...name.split(",")]).map((name) => slug(name)));
  // The list under it goes by Hit Dice, its rows opening with a figure: no creature's venom.
  const isCreature = (/** @type {string} */ name) => Number.isNaN(Number.parseInt(name, 10));
  return poisonRows(press).filter(({ name }) => isCreature(name) && !named.has(slug(name))).map((row) => ({ row, cite: citeFor(grid.book, grid.page) }));
}

/**
 * Materialize the poisons lists (RR p. 131, and what JJ p. 93 adds), one dose a row, on the price list's
 * shelf. `repair` writes the rows this world already holds over in place.
 * @param {string} [folderId]
 * @param {{repair?: object|null}} [opts]
 * @returns {Promise<{table: number, created: number, reason?: string}>}
 */
export async function importPoisons(folderId, { repair = null } = {}) {
  let rows;
  try {
    const press = await pressGrid(BOOK_CODE.rr.poisonGrid);
    if (press.reason === "book-closed") return { table: 0, created: 0, reason: "book not connected" };
    const own = poisonRows(press);
    rows = own.map((row) => ({ row, cite: citeFor(BOOK_CODE.rr.poisonGrid.book, BOOK_CODE.rr.poisonGrid.page) }));
    if (own.length > 0) rows.push(...(await otherVenoms(own)));
  } catch (error) {
    console.error(`${MODULE_ID} | poison-list extraction failed`, error);
    return { table: 0, created: 0, reason: "extraction error" };
  }
  if (!rows.length) return { table: 0, created: 0, reason: "table not found in book" };
  const folder = folderId ?? (await ensureItemFolder("def.priced."))?.id ?? null;
  /** @type {string[]} */
  const created = [];
  const batch = itemBatch();
  for (const { row, cite } of rows) {
    await pausePoint(batch.drain);
    const id = pricedId(`poison ${row.name}`);
    await batch.clear([id]);
    const held = await importedItem(id);
    if (held) {
      await rewriteRow(held, () => poisonDoc(row, id, cite), REPAIR.poison, repair);
      continue;
    }
    await batch.step([id], async () => {
      if (rememberImported(id, await createDoc(Item, { ...poisonDoc(row, id, cite), folder }))) created.push(id);
    });
  }
  await batch.drain();
  return { table: rows.length, created: created.length };
}

/**
 * Have the item that claims a price row answer for the row's id too, as a merged
 * printing does, so a kit that names the row finds it. Nothing is written where
 * some item answers already.
 * @param {Item.Implementation | null | undefined} item
 * @param {string} id the row's `pricedId`
 * @returns {Promise<void>}
 */
async function answerForRow(item, id) {
  if (!item || (await importedItem(id))) return;
  const merged = /** @type {string[]} */ (item.getFlag(MODULE_ID, "cookbook")?.merged ?? []);
  await item.update({ [`flags.${MODULE_ID}.cookbook.merged`]: [...merged, id] });
  rememberImported(id, item);
}

/**
 * The equipment annotation layer over one price row, as the gear cookbook
 * runs it: where a garment is worn, what a pouch costs to reach into. A
 * template copy cut from the row carries the declaration with it.
 */
async function annotatePriced(item) {
  try {
    await annotateItem(item);
  } catch (err) {
    console.warn(`${MODULE_ID} | equipment annotation skipped for ${item?.name}`, err);
  }
}

/**
 * Every printed price row of the reader's book, gear grid then clothing grid,
 * each pressed through the grid press and parsed from its records; null where
 * the book is not open on this seat. A grid the press does not find reads no rows.
 * `seams` holds the side names the press marked as a lone label at a page break.
 * @returns {Promise<{rows: object[], seams: Set<string>}|null>}
 */
async function pricedRows() {
  const rows = [];
  const seams = new Set();
  for (const table of Object.values(warGear.GRIDS)) {
    const press = await pressGrid({ ...table, book: WEAPON_TABLE.book });
    if (press.reason === "book-closed") return null;
    const raw = priceRecords.rowsOf(press);
    for (const cell of raw) if (cell.seam) seams.add(cell.name);
    rows.push(...warGear.rowsOfGrid(/** @type {import("../transforms/war-gear.mjs").SideCell[]} */ (raw), table.grid));
  }
  return { rows, seams };
}

/** The price row that is an entry's (`warGear.rowFor`), or null. */
const gridRowFor = async (/** @type {unknown} */ entry) =>
  warGear.rowFor(/** @type {Map<string, PriceRow>} */ (await gearPriceMap()), /** @type {EquipmentEntry} */ (entry).name);

/** The RR gear/clothing price map, built once per session from the reader's book. */
/** @type {Map<string, PriceRow>|null} */
let _priceMap = null;
/** @returns {Promise<Map<string, PriceRow>>} */
async function gearPriceMap() {
  if (_priceMap && _priceMap.size) return _priceMap;
  try {
    const priced = await pricedRows();
    if (!priced) return new Map(); // bookless: gear stays unpriced
    _priceMap = /** @type {Map<string, PriceRow>} */ (priceMapOf(priced.rows));
  } catch (err) {
    console.error(`${MODULE_ID} | gear price extraction failed`, err);
    _priceMap = new Map();
  }
  return _priceMap;
}

/**
 * Materialize the RR armour TABLE (suits, shields, helmets, barding) into
 * `armor` items from the reader's own book, as `importWeapons` does. AC,
 * encumbrance and cost come from the seat's page; a bookless seat gets
 * nothing. Deduped by cookbook id. `repair`, a tally (`repairTally`), writes each row this
 * world already holds over its document in place (`rewriteRow`).
 * @param {string} [folderId]
 * @param {{repair?: object|null}} [opts]
 * @returns {Promise<{table:number, created:number}>}
 */
export async function importArmor(folderId, { repair = null } = {}) {
  let rows;
  try {
    const press = await pressGrid(ARMOR_TABLE);
    if (press.reason === "book-closed") return { table: 0, created: 0, reason: "book not connected" };
    rows = armorRecords.armorRows(armorRecords.rowsOf(press));
  } catch (err) {
    console.error(`${MODULE_ID} | armour-table extraction failed`, err);
    return { table: 0, created: 0, reason: "extraction error" };
  }
  if (!rows.length) return { table: 0, created: 0, reason: "table not found in book" };
  const folder = folderId ?? (await ensureItemFolder("def.armor."))?.id ?? null;
  /** @type {string[]} */
  const created = [];
  const batch = itemBatch();
  for (const row of rows) {
    await pausePoint(batch.drain);
    const id = armorId(row.name);
    await batch.clear([id]);
    // Each row cites the page it was read from.
    const cite = citeFor(ARMOR_TABLE.book, row.page);
    const held = await importedItem(id);
    if (held) {
      await rewriteRow(held, () => bindArmorRow(row, id, cite), REPAIR.armor, repair);
      continue;
    }
    await batch.step([id], async () => {
      if (rememberImported(id, await createDoc(Item, { ...bindArmorRow(row, id, cite), folder }))) created.push(id);
    });
  }
  await batch.drain();
  return { table: rows.length, created: created.length };
}
