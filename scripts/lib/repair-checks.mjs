// @ts-check
/* global game, fromUuid, foundry, CONFIG, fetch, AbortController */
/**
 * The repair checks lib owns: bundles embedded where no sheet lists them,
 * carry links to actors that are gone, a weapon's two-handed die that
 * disagrees with its imported row, images whose file the server no longer has,
 * the effects the wear rule holds back, and the coin of actors a package no
 * longer installed left unloadable. The stranded-coin and worn-effects checks
 * report only: they list what they find and write nothing.
 */
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { makeLoc } from "./util.mjs";
import { ITEM_TYPE } from "./vocab.mjs";
import { danglingRefCheck, fixEach, registerRepairCheck, worldActors } from "./repair.mjs";
import { resolveBundleRow, unpackEmbeddedBundle } from "./bundles.mjs";
import { bundleRows, unpackStage } from "./bundles-logic.mjs";
import { ATTACH_FLAG, ATTACH_ROLES, attachmentOf } from "./attachment.mjs";
import { resolveActorSync } from "./storage-read.mjs";
import { distinctPaths, missingPaths, planRepair } from "./missing-images.mjs";
import { suppressedByWear } from "./patches/worn-effects.mjs";
import { isManagedEffect } from "./managed-effects.mjs";
import { changesLine } from "./changes-line.mjs";
import { getPath } from "./dotted-path.mjs";
import { isRecord } from "./sheet-rows.mjs";

/** @typedef {import("./repair-logic.mjs").RawFinding} RawFinding */
/** @typedef {import("./repair-logic.mjs").Finding} Finding */
/** @typedef {import("./repair-logic.mjs").RepairSpec} RepairSpec */
/** @typedef {import("./missing-images.mjs").ImageEntry} ImageEntry */

/** @typedef {{name: string, uuid: string | null, _source: object}} Doc a world document the image walk reads */
/** @typedef {{effects?: Iterable<ActiveEffect.Implementation> | null | undefined}} EffectHolder */
/** @typedef {Doc & EffectHolder & {type: string, system?: unknown, flags?: unknown}} ItemView */
/** @typedef {Doc & EffectHolder & {items?: Iterable<ItemView> | null | undefined}} ActorView */
/** @typedef {Doc & {results?: Iterable<Doc & {id: string | null}> | null | undefined}} TableView */
/** @typedef {Doc & {pages?: Iterable<Doc> | null | undefined}} JournalView */
/** @typedef {Doc & {baseActor?: {_source?: {img?: unknown} | null | undefined} | null | undefined}} TokenView */
/** @typedef {Doc & {levels?: Iterable<Doc> | null | undefined, tokens?: Iterable<TokenView> | null | undefined}} SceneView */

/**
 * The world's collections as they stand before setup has built them: any may be absent.
 * @typedef {object} WorldView
 * @property {Iterable<ActorView> | undefined} [actors]
 * @property {Iterable<ItemView> | undefined} [items]
 * @property {Iterable<Doc> | undefined} [macros]
 * @property {Iterable<TableView> | undefined} [tables]
 * @property {Iterable<JournalView> | undefined} [journal]
 * @property {Iterable<SceneView> | undefined} [scenes]
 */

/** @typedef {ImageEntry & {doc: {uuid: string | null}, name: string}} ImageDoc one document the missing-image check reads */

/** @typedef {{update: (changes: unknown) => Promise<unknown>}} Updatable */
/** @typedef {{unsetFlag: (scope: string, key: string) => Promise<unknown>}} FlagUnsetter */

const loc = makeLoc(LANG_PREFIX);

/**
 * @param {string} name
 * @returns {string}
 */
const key = (name) => `${LANG_PREFIX}.repair.check.${name}`;

/**
 * A text or a figure from stored data as text, anything else empty.
 * @param {unknown} value
 * @returns {string}
 */
const textOf = (value) => (typeof value === "string" || typeof value === "number" ? String(value) : "");

/** @returns {WorldView} the world's collections */
function world() {
  return game;
}

/** @returns {InvalidHolder | undefined} the world's actors, which keep the documents they could not load */
function actorCollection() {
  return game.actors;
}

/** @returns {{system?: {id: string, title: string} | undefined, modules?: {get: (id: string) => {active: boolean, title?: string | undefined} | undefined} | undefined}} the active system and the installed modules */
function packages() {
  return game;
}

/**
 * Whether a resolved document can be updated.
 * @param {unknown} doc
 * @returns {doc is Updatable}
 */
const isUpdatable = (doc) => isRecord(doc) && typeof doc["update"] === "function";

/**
 * Whether a resolved document can clear a flag.
 * @param {unknown} doc
 * @returns {doc is FlagUnsetter}
 */
const isFlagged = (doc) => isRecord(doc) && typeof doc["unsetFlag"] === "function";

/**
 * Whether a resolved document is a stored item.
 * @param {unknown} doc
 * @returns {doc is Item.Stored}
 */
const isItemDoc = (doc) => isRecord(doc) && doc["documentName"] === "Item" && typeof doc["id"] === "string";

/**
 * Whether the package a sub-type names is active, installed but off, or absent.
 * @param {unknown} type
 * @returns {{ns: string | null, state: string, title: string}}
 */
function packageState(type) {
  const ns = typeof type === "string" && type.includes(".") ? (type.split(".", 1)[0] ?? null) : null;
  if (!ns) return { ns: null, state: "core", title: "" };
  const { system, modules } = packages();
  if (system?.id === ns) return { ns, state: "active", title: system.title };
  const mod = modules?.get(ns);
  if (!mod) return { ns, state: "absent", title: ns };
  return { ns, state: mod.active ? "active" : "disabled", title: mod.title ?? ns };
}

/**
 * A collection that keeps the documents it could not load.
 * @typedef {object} InvalidHolder
 * @property {Iterable<string> | null | undefined} [invalidDocumentIds]
 * @property {(id: string, options: {strict: boolean}) => {toObject?: (() => unknown) | undefined} | null | undefined} getInvalid
 */

/**
 * The raw source of one document a collection could not load, or null.
 * @param {InvalidHolder} collection
 * @param {string} id
 * @returns {Record<string, unknown> | null}
 */
function invalidSource(collection, id) {
  try {
    const raw = collection.getInvalid(id, { strict: false })?.toObject?.();
    return isRecord(raw) ? raw : null;
  } catch {
    return null;
  }
}

/**
 * The `{id, src}` raw source of every document an embedded collection could not load.
 * @param {InvalidHolder | null | undefined} collection
 * @returns {{id: string, src: Record<string, unknown> | null}[]}
 */
function invalidSources(collection) {
  /** @type {{id: string, src: Record<string, unknown> | null}[]} */
  const out = [];
  if (!collection) return out;
  for (const id of collection.invalidDocumentIds ?? []) out.push({ id, src: invalidSource(collection, id) });
  return out;
}

/**
 * One money row of an actor's raw source, counted as the vault sweep counts it:
 * its count plus its banked figure.
 * @param {unknown} item
 * @returns {{count: number, name: string} | null} null for any other row and for one that holds nothing
 */
function moneyRow(item) {
  if (!isRecord(item) || item["type"] !== ITEM_TYPE.money) return null;
  const system = isRecord(item["system"]) ? item["system"] : {};
  const count = (Number(system["quantity"]) || 0) + (Number(system["quantitybank"]) || 0);
  return count > 0 ? { count, name: textOf(item["name"]) || "?" } : null;
}

/**
 * An actor's coin as the raw source holds it: `{rows, text}`, over the money
 * rows that count more than nothing. A row's count and its banked figure are
 * added, since the vault sweep reaches loaded documents only.
 * @param {Record<string, unknown> | null} src
 * @returns {{rows: number, text: string}}
 */
function strandedCoin(src) {
  const items = Array.isArray(src?.["items"]) ? /** @type {unknown[]} */ (src["items"]) : [];
  const coin = items.flatMap((item) => moneyRow(item) ?? []);
  return { rows: coin.length, text: coin.map(({ count, name }) => `${count} × ${name}`).join(", ") };
}

/**
 * The two-handed die a weapon's imported row names, read off the figures the
 * importer stamped from the Judge's own page, or the modes an older import
 * stored: `""` when the row names none, and null when the item carries no
 * imported row at all.
 * @param {{flags?: unknown}} item
 * @returns {string | null}
 */
function rowTwoHandedDie(item) {
  const read = getPath(item, `flags.${MODULE_ID}.cookbook.read.alternate`);
  if (typeof read === "string") return read;
  const modes = getPath(item, `flags.${MODULE_ID}.weapon.modes`);
  if (!Array.isArray(modes) || !modes.length) return null;
  /** @type {unknown[]} */
  const held = modes;
  const twoHanded = held.find((m) => isRecord(m) && m["grip"] === "two-handed" && m["damage"]);
  return isRecord(twoHanded) ? textOf(twoHanded["damage"]) : "";
}

/**
 * A die with its spacing and case folded away, so two spellings of one die agree.
 * @param {string} die
 * @returns {string}
 */
const foldDie = (die) => die.replaceAll(/\s+/gu, "").toLowerCase();

/**
 * Every weapon the two-handed-die check reads, labelled as it prints them: the
 * world's actors' items, then the world's items. An unlinked token's actor is
 * left out: its record is the base actor's plus a delta.
 * @yields {{item: ItemView, name: string}}
 * @returns {Generator<{item: ItemView, name: string}>}
 */
function* weaponDocs() {
  const { actors, items } = world();
  for (const actor of actors ?? []) {
    for (const item of actor.items ?? []) {
      if (item.type === ITEM_TYPE.weapon) yield { item, name: `${actor.name} → ${item.name}` };
    }
  }
  for (const item of items ?? []) {
    if (item.type === ITEM_TYPE.weapon) yield { item, name: item.name };
  }
}

/**
 * Every weapon whose stored alternate die differs from the one its imported
 * row names. The finding carries the die to write (`want`, `""` for none).
 * @returns {(RawFinding & {want: string})[]}
 */
function twoHandedFindings() {
  const none = loc("repair.check.twoHandedRow.none");
  /** @type {(RawFinding & {want: string})[]} */
  const out = [];
  for (const { item, name } of weaponDocs()) {
    const row = rowTwoHandedDie(item);
    if (row == null) continue;
    const stored = textOf(getPath(item, "system.damage.alternate.formula")).trim();
    if (foldDie(stored) === foldDie(row)) continue;
    out.push({
      key: item.uuid,
      uuid: item.uuid,
      name,
      want: row,
      detail: loc("repair.check.twoHandedRow.detail", { stored: stored || none, row: row || none }),
    });
  }
  return out;
}

/**
 * One image entry, as the missing-image check reads it.
 * @param {string} kind a key of `IMAGE_FIELDS`
 * @param {Doc} doc
 * @param {string} name
 * @returns {ImageDoc}
 */
const imageDoc = (kind, doc, name) => ({ kind, doc, name, source: doc._source });

/**
 * The entries of a document's embedded effects, labelled under it.
 * @param {EffectHolder} owner
 * @param {string} label
 * @returns {ImageDoc[]}
 */
const effectEntries = (owner, label) => [...(owner.effects ?? [])].map((fx) => imageDoc("ActiveEffect", fx, `${label} → ${fx.name}`));

/**
 * An actor's entries: itself, its effects, its items and their effects.
 * @param {ActorView} actor
 * @returns {ImageDoc[]}
 */
function actorEntries(actor) {
  const out = [imageDoc("Actor", actor, actor.name), ...effectEntries(actor, actor.name)];
  for (const item of actor.items ?? []) {
    const label = `${actor.name} → ${item.name}`;
    out.push(imageDoc("Item", item, label), ...effectEntries(item, label));
  }
  return out;
}

/**
 * A roll table's entries: itself and its results.
 * @param {TableView} table
 * @returns {ImageDoc[]}
 */
function tableEntries(table) {
  const out = [imageDoc("RollTable", table, table.name)];
  for (const result of table.results ?? []) out.push(imageDoc("TableResult", result, `${table.name} → ${result.name || result.id}`));
  return out;
}

/**
 * A scene's entries: itself, its levels and its tokens, each token carrying its base actor's image as `ownerImg`.
 * @param {SceneView} scene
 * @returns {ImageDoc[]}
 */
function sceneEntries(scene) {
  const out = [imageDoc("Scene", scene, scene.name)];
  for (const level of scene.levels ?? []) out.push(imageDoc("Level", level, `${scene.name} → ${level.name}`));
  for (const token of scene.tokens ?? []) {
    out.push({ ...imageDoc("Token", token, `${scene.name} → ${token.name}`), ownerImg: token.baseActor?._source?.img });
  }
  return out;
}

/**
 * Every world document the missing-image check reads, as `{kind, doc, name,
 * source, ownerImg?}`: the world's actors with their items and effects, the
 * world's items with their effects, macros, roll tables with their results,
 * journal pages, and every scene with its levels and tokens. An unlinked
 * token's synthetic actor is left out. A scene token
 * carries its base actor's image as `ownerImg`, the default its own art falls
 * back to.
 * @yields {ImageDoc}
 * @returns {Generator<ImageDoc>}
 */
function* imageDocs() {
  const { actors, items, macros, tables, journal, scenes } = world();
  for (const actor of actors ?? []) yield* actorEntries(actor);
  for (const item of items ?? []) yield* [imageDoc("Item", item, item.name), ...effectEntries(item, item.name)];
  for (const macro of macros ?? []) yield imageDoc("Macro", macro, macro.name);
  for (const table of tables ?? []) yield* tableEntries(table);
  for (const entry of journal ?? []) {
    for (const page of entry.pages ?? []) yield imageDoc("JournalEntryPage", page, `${entry.name} → ${page.name}`);
  }
  for (const scene of scenes ?? []) yield* sceneEntries(scene);
}

/**
 * The default image of a document kind: its class's `DEFAULT_ICON`, or null (a scene, level, journal page or table result has none).
 * @param {string} kind
 * @returns {string | null}
 */
function defaultImage(kind) {
  /** @type {unknown} */
  const config = CONFIG;
  const entry = isRecord(config) ? config[kind] : undefined;
  const documentClass = isRecord(entry) ? entry["documentClass"] : undefined;
  const icon = typeof documentClass === "function" && "DEFAULT_ICON" in documentClass ? documentClass.DEFAULT_ICON : undefined;
  return typeof icon === "string" ? icon : null;
}

/** Longest a probe waits for the server before the path counts as unknown. */
const PROBE_TIMEOUT_MS = 10_000;

/** The statuses that say a file is gone for good. */
const HTTP_NOT_FOUND = 404;
const HTTP_GONE = 410;

/**
 * Ask the server whether a local file is there, with one HEAD request, which
 * moves no image bytes and needs no file-browsing permission. Only a 404 or
 * 410 answers false; any other failure, a timeout included, answers null, so
 * an unreachable server never reports every image missing.
 * @param {string} path
 * @returns {Promise<boolean|null>}
 */
async function probeImage(path) {
  const ctl = new AbortController();
  const timer = setTimeout(() => {
    ctl.abort();
  }, PROBE_TIMEOUT_MS);
  try {
    const res = await fetch(foundry.utils.getRoute(path), { method: "HEAD", signal: ctl.signal });
    if (res.status === HTTP_NOT_FOUND || res.status === HTTP_GONE) return false;
    return res.ok ? true : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Every world document whose image names a local file the server answers
 * not-found for. The finding carries the change set to write (`update`); a
 * document of a kind with no default image (a scene's thumbnail and level
 * images, a journal page's file, a roll-table result's image) is listed and
 * not offered.
 * @returns {Promise<(RawFinding & {update: Record<string, string> | null})[]>}
 */
async function missingImageFindings() {
  const docs = [...imageDocs()];
  const missing = await missingPaths(distinctPaths(docs), probeImage);
  if (!missing.size) return [];
  /** @type {(RawFinding & {update: Record<string, string> | null})[]} */
  const out = [];
  for (const entry of docs) {
    const plan = planRepair(entry, missing, defaultImage);
    if (!plan) continue;
    out.push({
      key: entry.doc.uuid,
      uuid: entry.doc.uuid,
      name: entry.name,
      update: plan.update,
      detail: loc("repair.check.missingImages.detail", { paths: plan.paths.join(", ") }),
      ...(plan.update ? {} : { fixable: false, reason: loc("repair.check.missingImages.noDefault") }),
    });
  }
  return out;
}

/**
 * Every enabled effect an actor's item transfers that the wear rule holds back
 * (`suppressedByWear`), one finding each. The finding's subject is the item,
 * which is where the effect is worn or marked; the effect's own uuid is the key.
 * @returns {RawFinding[]}
 */
function wornEffectFindings() {
  /** @type {RawFinding[]} */
  const out = [];
  for (const actor of /** @type {ActorView[]} */ (worldActors())) {
    for (const item of actor.items ?? []) {
      for (const effect of item.effects ?? []) {
        if (effect.disabled || isManagedEffect(effect) || !suppressedByWear(effect)) continue;
        out.push({
          key: effect.uuid,
          uuid: item.uuid,
          name: `${actor.name} → ${item.name}`,
          detail: `${effect.name}: ${changesLine(effect) || loc("repair.check.wornEffects.noChanges")}`,
        });
      }
    }
  }
  return out;
}

/**
 * The names of the rows of a bundle that nothing resolves.
 * @param {object} plain the bundle's data
 * @returns {Promise<string[]>}
 */
async function unresolvedRows(plain) {
  /** @type {string[]} */
  const missing = [];
  for (const row of bundleRows(plain)) if (!(await resolveBundleRow(row))) missing.push(row.name || row.uuid);
  return missing;
}

/**
 * The finding for one embedded bundle, with whether its rows can all be unpacked.
 * @param {{name: string}} actor
 * @param {{uuid: string | null, name: string, toObject: () => object}} bundle
 * @param {object[]} held the actor's items as data
 * @returns {Promise<RawFinding>}
 */
async function bundleFinding(actor, bundle, held) {
  const plain = bundle.toObject();
  const stage = unpackStage(plain, held);
  const missing = stage === "fresh" ? await unresolvedRows(plain) : [];
  const shape = stage !== "fresh" ? "partial" : "other";
  return {
    key: bundle.uuid,
    uuid: bundle.uuid,
    name: `${actor.name}: ${bundle.name}`,
    detail: loc(`repair.check.embeddedBundles.${shape}`, { rows: bundleRows(plain).length }),
    fixable: !missing.length,
    reason: missing.length ? loc("repair.check.embeddedBundles.missing", { rows: missing.join(", ") }) : null,
  };
}

/**
 * Every bundle embedded in a world actor, with whether it can be unpacked.
 * @returns {Promise<RawFinding[]>}
 */
async function embeddedBundleFindings() {
  /** @type {RawFinding[]} */
  const out = [];
  for (const actor of worldActors()) {
    const held = actor.items.map((i) => i.toObject());
    for (const bundle of actor.items.filter((i) => i.type === ITEM_TYPE.bundle)) out.push(await bundleFinding(actor, bundle, held));
  }
  return out;
}

/**
 * The reference findings of the attachment check: each actor bound to another, with the bound actor's uuid as `ref`.
 * @returns {(RawFinding & {ref: string})[]}
 */
function attachmentCandidates() {
  return worldActors().flatMap((a) => {
    const at = attachmentOf(a);
    if (!at) return [];
    return [{
      key: a.uuid,
      uuid: a.uuid,
      name: a.name,
      ref: at.uuid,
      detail: loc("repair.check.attachments.detail", { role: game.i18n.localize(ATTACH_ROLES[at.role].label) }),
    }];
  });
}

/**
 * The findings of the stranded-coin check: each actor a package no longer installed left unloadable, holding coin.
 * @returns {RawFinding[]}
 */
function strandedCoinFindings() {
  /** @type {RawFinding[]} */
  const out = [];
  for (const { id, src } of invalidSources(actorCollection())) {
    const pkg = packageState(src?.["type"]);
    if (pkg.state !== "absent" && pkg.state !== "disabled") continue;
    const coin = strandedCoin(src);
    if (!coin.rows) continue;
    const name = src?.["name"];
    out.push({
      key: `Actor.${id}`,
      uuid: null,
      name: typeof name === "string" || typeof name === "number" ? name : id,
      detail: loc("repair.check.strandedCoin.detail", { type: textOf(src?.["type"]) || "?", coin: coin.text }),
      reason: pkg.state === "disabled" ? loc("repair.enablePackage", { title: pkg.title }) : loc("repair.check.strandedCoin.reportOnly"),
    });
  }
  return out;
}

/** Registers lib's checks. Called once, at `init`. */
export function registerLibRepairChecks() {
  registerRepairCheck({
    id: "lib.twoHandedRow",
    label: key("twoHandedRow.label"),
    hint: key("twoHandedRow.hint"),
    order: 6,
    scan: twoHandedFindings,
    fix: (findings) =>
      fixEach(findings, async (f) => {
        const item = await fromUuid(f.uuid);
        if (!isUpdatable(item)) throw new Error(loc("repair.subjectGone"));
        await item.update({ "system.damage.alternate.formula": "want" in f ? f.want : undefined });
      }),
  });

  // Report only: an item in a pack is ordinary, and a fix would put every one on.
  registerRepairCheck({
    id: "lib.wornEffects",
    label: key("wornEffects.label"),
    hint: key("wornEffects.hint"),
    order: 8,
    scan: wornEffectFindings,
  });

  registerRepairCheck({
    id: "lib.missingImages",
    label: key("missingImages.label"),
    hint: key("missingImages.hint"),
    order: 7,
    scan: missingImageFindings,
    fix: (findings) =>
      fixEach(findings, async (f) => {
        const doc = await fromUuid(f.uuid);
        if (!isUpdatable(doc)) throw new Error(loc("repair.subjectGone"));
        await doc.update("update" in f ? f.update : undefined);
        return loc("repair.check.missingImages.done");
      }),
  });

  registerRepairCheck({
    id: "lib.embeddedBundles",
    label: key("embeddedBundles.label"),
    hint: key("embeddedBundles.hint"),
    order: 10,
    scan: embeddedBundleFindings,
    fix: (findings) =>
      fixEach(findings, async (f) => {
        const bundle = await fromUuid(f.uuid);
        if (!isItemDoc(bundle)) return null;
        const done = await unpackEmbeddedBundle(bundle);
        if (!done.ok) throw new Error(loc("repair.check.embeddedBundles.missing", { rows: done.missing.join(", ") }));
        return loc("repair.check.embeddedBundles.done", { count: done.created.length });
      }),
  });

  registerRepairCheck(
    danglingRefCheck({
      id: "lib.attachments",
      label: key("attachments.label"),
      hint: key("attachments.hint"),
      order: 20,
      collect: attachmentCandidates,
      live: (c) => Boolean("ref" in c && typeof c.ref === "string" && resolveActorSync(c.ref)),
      clear: async (f) => {
        const holder = await fromUuid(f.uuid);
        return isFlagged(holder) ? holder.unsetFlag(MODULE_ID, ATTACH_FLAG) : undefined;
      },
    }),
  );

  registerRepairCheck({
    id: "lib.strandedCoin",
    label: key("strandedCoin.label"),
    hint: key("strandedCoin.hint"),
    order: 40,
    scan: strandedCoinFindings,
  });
}
