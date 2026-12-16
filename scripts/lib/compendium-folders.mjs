// @ts-check
/* global game, ui, foundry, Folder */
/**
 * Where every compendium sits in the sidebar. The server files each declared
 * pack into its package's `packFolders` at every world launch and leaves a pack
 * whose folder a Judge cleared to null alone, so nothing here refiles at load.
 * What is left is `restoreCompendiumLibrary()` (the macro, which overrules) and
 * `fileImportedPack()` (shelves a world pack the importer has just made, which
 * the server's declarations do not cover).
 *
 * THE SYSTEM'S TREE IS THE SYSTEM'S. A restore reads the SYSTEM's own
 * declaration for the system's packs and this module's for this module's;
 * it states no folder name belonging to the other.
 */
import { MODULE_ID } from "./constants.mjs";
import { importedPacks, isJudgeLine, JUDGE_FOLDER, JUDGE_SHELF_OWNERSHIP, seriesOfLine } from "./library.mjs";
import { notifyGuidance } from "./notify.mjs";

/**
 * The sub-folder the importer's world packs are shelved under, inside this
 * module's own declared folder.
 *
 * A LITERAL rather than a lang key, exactly like the names in a manifest's
 * `packFolders`: a compendium folder is world state matched by NAME, so a
 * translated one would mint a second folder the day a Judge changes language
 * and leave the library split across both.
 */
const IMPORT_FOLDER = "From your books";

/**
 * The colour of a Judge's shelf folder: the design system's `--acks-ink-soft`,
 * so a GM-only shelf reads apart from the open ones (which take the root's
 * colour) and from the system's burgundy books. A literal because a folder's
 * colour is stored world data, not a style a theme can re-point.
 */
const JUDGE_FOLDER_COLOR = "#636466";

/**
 * The alphabetical sorting of a folder; the imported shelves take it.
 * @type {"a"}
 */
const SORT_ALPHA = "a";

/* -------------------------------------------- */
/*  Reading the declarations                     */
/* -------------------------------------------- */

/** @typedef {{name: string, color?: foundry.utils.Color | string | null | undefined, sorting?: "a" | "m" | undefined, packs?: Iterable<string> | undefined, folders?: Iterable<DeclaredNode> | undefined}} DeclaredNode  One folder a package declares, with the packs it holds and the folders under it. */

/** @typedef {{name: string, color: string | null, sorting: "a" | "m"}} FolderSpec  One folder of a planned path. */

/** @typedef {{id: string, packFolders?: Iterable<DeclaredNode> | undefined}} DeclaringPackage */

/** @typedef {Record<string, unknown>} PackEntry  One pack's configuration as given: only the keys that were set. */

/** @typedef {{id: string, type: string, folder: FolderLike | null}} FolderLike  A sidebar folder and the one it sits in. */

/**
 * The world's modules, undefined before the game has loaded them.
 * @returns {typeof game.modules | undefined}
 */
const worldModules = () => game.modules;

/**
 * The world's compendium packs, undefined before the game has loaded them.
 * @returns {typeof game.packs | undefined}
 */
const worldPacks = () => game.packs;

/**
 * The world's folders, undefined before the game has loaded them.
 * @returns {typeof game.folders | undefined}
 */
const worldFolders = () => game.folders;

/**
 * The notifications app, undefined before the interface is set up.
 * @returns {typeof ui.notifications | undefined}
 */
const notices = () => (typeof ui === "undefined" ? undefined : ui.notifications);

/**
 * The compendium sidebar tab, undefined where the sidebar has none.
 * @returns {typeof ui.compendium | undefined}
 */
const compendiumTab = () => (typeof ui === "undefined" ? undefined : ui.compendium);

/**
 * The world's compendium configuration, by pack collection id, undefined where nothing is stored.
 * @returns {CompendiumCollection.SettingData | undefined}
 */
const storedConfig = () => game.settings.get("core", "compendiumConfiguration");

/**
 * The packages whose declared trees this module maintains.
 * @returns {DeclaringPackage[]}
 */
const declaringPackages = () => [worldSystem(), ownModule()].filter(/** @returns {pkg is DeclaringPackage} */ (pkg) => Boolean(pkg));

/**
 * The world's game system, null where there is none (an offline run).
 * @returns {DeclaringPackage | null}
 */
const worldSystem = () => game.system;

/**
 * This module's declared top-level folder — the root everything hangs off.
 * @returns {DeclaredNode | null}
 */
const declaredRoot = () => [...(ownModule()?.packFolders ?? [])][0] ?? null;

/**
 * This module's own entry in the world's modules, undefined where the world holds none (an offline run).
 * @returns {DeclaringPackage | undefined}
 */
const ownModule = () => worldModules()?.get(MODULE_ID);

/**
 * This seat's user, null before the game has loaded it.
 * @returns {typeof game.user | null}
 */
const seatUser = () => (typeof game === "undefined" ? null : game.user);

/**
 * A pack this world actually has, by the package that ships it and its name.
 * @param {string} packageId
 * @param {string} name
 * @returns {NonNullable<ReturnType<NonNullable<typeof game.packs>["find"]>> | null}
 */
const livePack = (packageId, name) =>
  worldPacks()?.find((p) => p.metadata.packageName === packageId && p.metadata.name === name) ?? null;

/**
 * Does this declared node, or anything under it, name a pack this world has?
 *
 * The pruning test. A manifest may declare a shelf for content the package has
 * not shipped yet — the system declares five and two of them stand empty — and
 * Foundry's own initializer prunes those rather than leaving bare folders in
 * the sidebar. So does this.
 * @param {string} packageId
 * @param {DeclaredNode | null | undefined} node
 * @returns {boolean}
 */
const declaresLivePack = (packageId, node) =>
  [...(node?.packs ?? [])].some((name) => livePack(packageId, name))
  || [...(node?.folders ?? [])].some((child) => declaresLivePack(packageId, child));

/* -------------------------------------------- */
/*  Planning                                     */
/* -------------------------------------------- */

/**
 * Walk a declared subtree and answer, for each of its packs, the FOLDER PATH it
 * belongs at — root first, leaf last. Nothing is created here; planning is
 * separate from building.
 * @param {string} packageId
 * @param {Iterable<DeclaredNode> | null | undefined} nodes
 * @param {FolderSpec[]} prefix
 * @param {Map<string, FolderSpec[]>} targets
 */
function walkDeclared(packageId, nodes, prefix, targets) {
  for (const node of nodes ?? []) {
    if (!declaresLivePack(packageId, node)) continue;
    const path = [
      ...prefix,
      { name: node.name, color: node.color ? String(node.color) : null, sorting: node.sorting ?? "m" },
    ];
    for (const name of node.packs ?? []) {
      const pack = livePack(packageId, name);
      if (pack) targets.set(pack.collection, path);
    }
    walkDeclared(packageId, node.folders, path, targets);
  }
}

/**
 * Where an imported pack belongs: this module's own declared folder, then "From
 * your books", then — only for a pack of another series — that series' folder,
 * and last, for a Judge's shelf, a "Judge" folder inside whichever of those it
 * reached. The ACKS library gets no series folder; it is the default shelf.
 * Open folders take the root's colour, a Judge's folder its own.
 * @param {string | null} line
 * @param {DeclaredNode} root
 * @returns {FolderSpec[]}
 */
function importPath(line, root) {
  const color = root.color ? String(root.color) : null;
  const series = seriesOfLine(line);
  return [
    { name: root.name, color, sorting: root.sorting ?? "m" },
    { name: IMPORT_FOLDER, color, sorting: SORT_ALPHA },
    ...(series ? [{ name: series, color, sorting: SORT_ALPHA }] : []),
    ...(isJudgeLine(line) ? [{ name: JUDGE_FOLDER, color: JUDGE_FOLDER_COLOR, sorting: SORT_ALPHA }] : []),
  ];
}

/**
 * Every placement this module maintains: pack collection id → folder path.
 *
 * Reading the declarations creates nothing, so planning is separate from what a
 * restore or a filing then writes.
 * @returns {Map<string, FolderSpec[]>}
 */
function plan() {
  /** @type {Map<string, FolderSpec[]>} */
  const targets = new Map();
  for (const pkg of declaringPackages()) walkDeclared(pkg.id, [...(pkg.packFolders ?? [])], [], targets);
  const root = declaredRoot();
  // No declared root means no manifest to hang the imported shelf off, and
  // inventing one here would be this file stating a folder name the manifest
  // owns.
  if (root) for (const { pack, line } of importedPacks()) targets.set(pack.collection, importPath(line, root));
  return targets;
}

/* -------------------------------------------- */
/*  Building and writing                         */
/* -------------------------------------------- */

/**
 * A Compendium folder of this name under this parent, made if it is missing.
 *
 * Matched by name WITHIN ITS PARENT, which is how Foundry's initializer
 * matches: two packages declaring "Equipment" under different books get a
 * folder each, and two declaring it under the same book share one.
 * @param {string} name
 * @param {string | null} parentId
 * @param {{color?: string | null, sorting?: "a" | "m"}} [spec]
 * @param {boolean} [reconcile]
 * @returns {Promise<{id: string} | null | undefined>}
 */
async function ensureFolder(name, parentId, { color = null, sorting = "m" } = {}, reconcile = false) {
  const found = worldFolders()?.find(
    (f) => f.type === "Compendium" && f.name === name && (f.folder?.id ?? null) === parentId,
  );
  if (found && reconcile) {
    // Core hands a folder's colour back as a Color, which stringifies to its hex.
    const now = { color: found.color ? String(found.color) : null, sorting: found.sorting };
    if (now.color !== color || now.sorting !== sorting) await found.update({ color, sorting }).catch(() => null);
  }
  if (found) return found;
  return Folder.create({ name, type: "Compendium", folder: parentId, color, sorting }).catch((/** @type {unknown} */ err) => {
    console.error(`${MODULE_ID} | could not create the "${name}" compendium folder`, err);
    return null;
  });
}

/**
 * Build a planned path, creating only what is missing. Answers the leaf id.
 * With `reconcile`, a folder already standing takes the colour and sorting the
 * path plans for it.
 * @param {FolderSpec[]} path
 * @param {boolean} [reconcile]
 * @returns {Promise<string | null>}
 */
async function materialize(path, reconcile = false) {
  /** @type {string | null} */
  let parent = null;
  for (const spec of path) {
    const folder = await ensureFolder(spec.name, parent, spec, reconcile);
    if (!folder) return null;
    parent = folder.id;
  }
  return parent;
}

/**
 * Does this pack's entry need writing, given the strength of the pass?
 *
 * A filing claims only a slot with no `folder` key — a folder reference that
 * resolves, and a `null` a Judge cleared, are the Judge's arrangement,
 * honoured. A restore claims every slot, because dropping the per-pack
 * overrides is half of what it does.
 * @param {PackEntry} entry
 * @param {boolean} reset
 * @returns {boolean}
 */
const needsWrite = (entry, reset) => reset || entry["folder"] === undefined;

/**
 * The folder a pack's entry files it under, null for none.
 * @param {PackEntry} entry
 * @returns {string | null}
 */
const folderOf = (entry) => (typeof entry["folder"] === "string" ? entry["folder"] : null);

/**
 * A pack's configuration entry as it was given. Core hands one back with every
 * key of its schema, the ones never given undefined, and counts keys when it
 * compares two objects: an entry as read never equals the one a pass leaves,
 * which holds only the keys that pass sets.
 * @param {PackEntry | undefined} entry
 * @returns {PackEntry}
 */
const given = (entry) =>
  Object.fromEntries(Object.entries(entry ?? {}).filter(([, value]) => value !== undefined));

/**
 * Write the folder assignments and answer what changed.
 *
 * With `reset` (a restore) each entry is rewritten down to `{folder}` alone,
 * dropping every per-pack override back to the package's own defaults;
 * without it only an entry with no folder is filled.
 * Clearing `locked` is not the same as unlocking it: with no entry Foundry
 * reads a package's pack as locked and a world pack as writable.
 * @param {Map<string, FolderSpec[]>} targets
 * @param {{reset: boolean}} pass
 * @returns {Promise<{moved: number, folders: number, vacated: Set<string>}>}
 */
async function filePacks(targets, { reset }) {
  /** @type {Record<string, PackEntry>} */
  const config = foundry.utils.deepClone(storedConfig() ?? {});
  /** @type {Set<string>} */
  const vacated = new Set();
  /** @type {Map<string, string | null>} */
  const built = new Map();
  let moved = 0;
  let folders = 0;
  const countFolders = () => (worldFolders()?.filter((f) => f.type === "Compendium") ?? []).length;
  const judges = new Set(importedPacks().filter(({ line }) => isJudgeLine(line)).map(({ pack }) => pack.collection));
  // A restore re-colours only this module's own tree; the system's folders
  // keep whatever the world gave them.
  const ownRoot = declaredRoot()?.name ?? null;
  for (const [collection, path] of targets) {
    const entry = given(config[collection]);
    if (!needsWrite(entry, reset)) continue;
    // JSON, not a joined string: a separator is a guess about what a folder
    // name cannot contain, and there is no such character.
    const key = JSON.stringify(path.map((p) => p.name));
    if (!built.has(key)) {
      const before = countFolders();
      built.set(key, await materialize(path, reset && path[0]?.name === ownRoot));
      folders += countFolders() - before;
    }
    const folderId = built.get(key);
    if (!folderId) continue;
    const current = folderOf(entry);
    const restored = judges.has(collection) ? { folder: folderId, ownership: { ...JUDGE_SHELF_OWNERSHIP } } : { folder: folderId };
    const next = reset ? restored : { ...entry, folder: folderId };
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition, @typescript-eslint/no-deprecated -- a build without `equals` is compared by its older name, `objectsEqual`
    if (current === folderId && (foundry.utils.equals ?? foundry.utils.objectsEqual)(entry, next)) continue;
    if (current && current !== folderId) vacated.add(current);
    config[collection] = next;
    moved++;
  }
  if (moved) {
    await game.settings.set("core", "compendiumConfiguration", /** @type {CompendiumCollection.SettingData} */ (config));
    void compendiumTab()?.render();
  }
  return { moved, folders, vacated };
}

/**
 * Remove the folders this pass emptied, and the ancestors they emptied in
 * turn — narrowly, a folder goes only once it holds no other pack and no
 * sub-folder, so a Judge's own empty folder is never a candidate. Passes
 * repeat until one changes nothing, collapsing a renamed shelf's whole empty
 * chain without needing to know how deep it went.
 * @param {Set<string>} vacated the folders a pass left a pack out of
 * @param {{withinOwnTree?: boolean}} [options]
 * @returns {Promise<number>} how many folders were removed
 */
async function sweepVacated(vacated, { withinOwnTree = false } = {}) {
  const candidates = emptiedCandidates(vacated, withinOwnTree);
  let removed = 0;
  /** @type {number} */
  let passed;
  /** @type {Set<string>} */
  const orphaned = new Set();
  do {
    passed = await sweepPass(candidates, orphaned);
    removed += passed;
  } while (passed > 0);
  if (orphaned.size) {
    /** @type {Record<string, PackEntry>} */
    const config = foundry.utils.deepClone(storedConfig() ?? {});
    for (const c of orphaned) {
      // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- the key is a pack collection id read from the stored configuration
      delete config[c];
    }
    await game.settings.set("core", "compendiumConfiguration", /** @type {CompendiumCollection.SettingData} */ (config));
  }
  return removed;
}

/**
 * The folders a sweep may remove: each vacated folder and every Compendium folder above it, and
 * on a restore every folder inside this module's own tree, which no pack ever vacated (deleting an
 * imported pack leaves its line's folder standing).
 * @param {Set<string>} vacated
 * @param {boolean} withinOwnTree
 * @returns {Set<string>}
 */
function emptiedCandidates(vacated, withinOwnTree) {
  /** @type {Set<string>} */
  const candidates = new Set();
  for (const id of vacated) {
    for (let f = /** @type {FolderLike | undefined} */ (worldFolders()?.get(id)); f?.type === "Compendium"; f = f.folder ?? undefined) candidates.add(f.id);
  }
  const root = withinOwnTree ? declaredRoot() : null;
  const ownRoot = root
    ? worldFolders()?.find((f) => f.type === "Compendium" && f.name === root.name && !f.folder)
    : null;
  if (!ownRoot) return candidates;
  for (const folder of worldFolders()?.filter((f) => f.type === "Compendium") ?? []) {
    for (let a = folder.folder; a; a = a.folder) if (a.id === ownRoot.id) candidates.add(folder.id);
  }
  return candidates;
}

/**
 * One pass over the candidates: delete each that is now empty. A configuration entry only holds a
 * folder open while its pack still exists; a dead entry is dropped along with the folder it named.
 * @param {Set<string>} candidates
 * @param {Set<string>} orphaned collects the packs whose entry named a deleted folder
 * @returns {Promise<number>} how many folders this pass removed
 */
async function sweepPass(candidates, orphaned) {
  const config = storedConfig() ?? {};
  let removed = 0;
  for (const id of [...candidates]) {
    const folder = worldFolders()?.get(id);
    if (folder?.type !== "Compendium") {
      candidates.delete(id);
      continue;
    }
    if (worldFolders()?.some((f) => f.type === "Compendium" && f.folder?.id === id)) continue;
    if (Object.entries(config).some(([c, entry]) => entry.folder === id && worldPacks()?.get(c))) continue;
    if (await folder.delete().then(() => true).catch(() => false)) {
      for (const [c, entry] of Object.entries(config)) if (entry.folder === id) orphaned.add(c);
      candidates.delete(id);
      removed++;
    }
  }
  return removed;
}

/* -------------------------------------------- */
/*  The two entry points                         */
/* -------------------------------------------- */

/**
 * The macro: put the whole ACKS library back where it belongs.
 *
 * Rebuilds the system's declared tree and this module's, re-files every pack of
 * both into it, shelves the importer's world packs under this module's folder,
 * resets each pack's configuration to its package's defaults, and removes the
 * folders that fall empty in the process.
 *
 * @param {object} [options]
 * @param {boolean} [options.confirm] show the GM what will change and ask first
 * @returns {Promise<{packs:number, folders:number, removed:number}|null>} null
 *   if the GM declined, or is not a GM.
 */
export async function restoreCompendiumLibrary({ confirm = true } = {}) {
  if (!seatUser()?.isGM) {
    notifyGuidance("warn", game.i18n.localize("ACKS-LIB.library.gmOnly"));
    return null;
  }
  const targets = plan();
  if (confirm) {
    const shelves = new Set([...targets.values()].map((path) => path.map((p) => p.name).join(" / ")));
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: game.i18n.localize("ACKS-LIB.library.restoreTitle") },
      classes: ["acks-extras", "acks-extras-scroll"],
      content:
        `<p>${game.i18n.format("ACKS-LIB.library.restoreBody", { packs: String(targets.size), folders: String(shelves.size) })}</p>`
        + `<p>${game.i18n.localize("ACKS-LIB.library.restoreCost")}</p>`,
      yes: { label: game.i18n.localize("ACKS-LIB.library.restoreGo") },
      no: { label: game.i18n.localize("ACKS-LIB.library.restoreCancel"), default: true },
    });
    if (!ok) return null;
  }
  const { moved, folders, vacated } = await filePacks(targets, { reset: true });
  const removed = await sweepVacated(vacated, { withinOwnTree: true });
  notices()?.info(game.i18n.format("ACKS-LIB.library.restoreDone", { packs: String(moved), folders: String(folders), removed: String(removed) }));
  return { packs: moved, folders, removed };
}

/**
 * File a pack the importer has just minted, without disturbing anything else.
 * A pack whose entry already carries a folder, or a cleared `null`, is left.
 * Called from the importer's own `packFor` at the moment of creation, since a
 * pack made through `CompendiumCollection.createCompendium` carries no folder
 * at all. `line` is the one the label was built from, so the shelf and the
 * label can never disagree about which books a pack holds.
 * @param {string} collection the pack's collection id
 * @param {string | null} [line]
 * @returns {Promise<boolean>} whether the pack was filed
 */
export async function fileImportedPack(collection, line = null) {
  if (!seatUser()?.isGM) return false;
  const root = declaredRoot();
  if (!root) return false;
  const { moved } = await filePacks(new Map([[collection, importPath(line, root)]]), { reset: false });
  return moved > 0;
}
