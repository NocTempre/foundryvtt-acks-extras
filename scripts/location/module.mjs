/* global game, CONFIG, Hooks, CONST */
/**
 * The location feature: location primitives for the module.
 *
 * Scope:
 *  - the `ruledata-import` provider (the rules compendium's tables mirrored into
 *    the lib tables registry on every client) and what it adds to that compendium's window;
 *  - the `acks-extras.location` actor and the STORAGE experience built on
 *    the lib storage primitives: the location sheet, the character sheet's
 *    Storage tab, the retirement of the system's banked-coin column, the vault
 *    sweep that moves banked balances somewhere real, and the GM storage manager;
 *  - the ground pile a character's container is set down into (`ground.mjs`).
 */
import { MADE_WITH_IMG } from "../lib/constants.mjs";
import { installCarousing } from "./carousing.mjs";
import { installFire } from "./fire/cards.mjs";
import { installReturns } from "./returns.mjs";
import { installUnrest } from "./unrest/cards.mjs";
import { acksExtras } from "../namespace.mjs";
import { MODULE_ID, LANG_PREFIX, LOCATION_TYPE } from "./constants.mjs";
import { primaryGMSettled, setPendingOwnership } from "../lib/util.mjs";
import { allPlaces, emptyOfPlaces, placeOpensToTable } from "../lib/place.mjs";
import { thingsOf } from "../lib/place-things.mjs";
import { hasWrittenNotes } from "./notes.mjs";
import { launchTimeOf, sparedByAge } from "./prune-age.mjs";

/** World setting: empty, unremarkable locations self-clean at ready. */
const PRUNE_SETTING = "pruneEmptyLocations";
import { startTableStore, ruledataImport } from "./table-store.mjs";
import { installSourceHooks } from "./table-source.mjs";
import { installTableValidation } from "./table-validate.mjs";
import { registerRuleTableSheet } from "./apps/rule-table-sheet.mjs";
import { openMissingTables } from "./apps/blank-tables.mjs";
import { MissingTablesMenu } from "./apps/blank-tables-menu.mjs";
import { installPackEntries, openRulesTables } from "./pack-entries.mjs";
import { LocationData } from "./data/location-data.mjs";
import { LocationSheet, registerLocationSheet } from "./apps/location-sheet.mjs";
import { installStorageTab } from "./apps/storage-tab.mjs";
import { installOccupantsRefresh, openOccupants } from "./apps/occupants-window.mjs";
import { occupantsHudButton } from "./occupants.mjs";
import { openEditedTables } from "./apps/edited-tables.mjs";
import { StorageManagerMenu, openStorageManager, installManagerRefresh } from "./apps/storage-manager.mjs";
import { runVaultSweep, vaultFor, payIntoVault } from "./vault-sweep.mjs";
import {
  createLocationForRegion,
  createLocationForScene,
  linkRegion,
  linkScene,
  locationOfRegion,
  locationOfScene,
  mayMakePlaceFor,
  regionOfLocation,
  registerSceneConfigRow,
  registerSceneContextMenu,
  registerSceneLinkSync,
  sceneOfLocation,
  unlinkRegion,
  unlinkScene,
} from "./scene-link.mjs";
import { depositReach, reachablePlaces, pinnedPlaces, setPinnedPlace, companionIds, standingSpots } from "./reach.mjs";
import { placeStandsOn, placeUnderParty, placesOnScene } from "./here.mjs";
import { registerLocationRepairChecks } from "./repair-checks.mjs";
import { registerGround, setDown } from "./ground.mjs";
import { installPlaceClass } from "./market-class.mjs";
import { installSchools, moveSchools } from "./school/move.mjs";
import { allSchools } from "./school/store.mjs";

Hooks.once("init", () => {
  registerLocationRepairChecks();

  // Never gate this on an apiVersion check: lib attaches at import time, so it
  // is always present by init, and an early return would skip the sheet
  // registration below. See docs/location/DECISIONS.md, "The location sub-type
  // has one owner, and it is this feature".
  const lib = globalThis.acksExtras?.lib;
  lib.services.register("ruledata-import", ruledataImport);
  startTableStore();
  installSourceHooks();
  installTableValidation();
  registerRuleTableSheet();
  installPackEntries();
  console.log(`${MODULE_ID} | ruledata-import provider ready`);

  game.settings.register(MODULE_ID, PRUNE_SETTING, {
    name: `${LANG_PREFIX}.settings.pruneEmpty.name`,
    hint: `${LANG_PREFIX}.settings.pruneEmpty.hint`,
    scope: "world",
    config: false,
    type: Boolean,
    default: true,
  });

  game.settings.registerMenu(MODULE_ID, "missingTables", {
    name: `${LANG_PREFIX}.missing.title`,
    label: `${LANG_PREFIX}.missing.menuLabel`,
    hint: `${LANG_PREFIX}.missing.menuHint`,
    icon: "fa-solid fa-table-list",
    type: MissingTablesMenu,
    restricted: true,
  });

  // The data model and the sheet for `acks-extras.location` register here and
  // nowhere else, unconditionally.
  CONFIG.Actor.dataModels[LOCATION_TYPE] = LocationData;
  registerLocationSheet();

  // The parent pointer and the place flag join the Actor compendium index, so a
  // place held in a pack can be asked what is inside it without loading the
  // pack's documents. The fields reach an index only through a client
  // `pack.getIndex()`; the server's startup index carries core fields alone, so
  // a pack is read with them only after a `getIndex()`. Declared at init so
  // that call is built with them.
  const indexed = CONFIG.Actor.compendiumIndexFields;
  for (const field of ["system.parentUuid", `flags.${MODULE_ID}.place`]) {
    if (!indexed.includes(field)) indexed.push(field);
  }

  game.settings.registerMenu(MODULE_ID, "storageManager", {
    name: `${LANG_PREFIX}.manager.menuName`,
    label: `${LANG_PREFIX}.manager.menuLabel`,
    hint: `${LANG_PREFIX}.manager.menuHint`,
    icon: "fas fa-warehouse",
    type: StorageManagerMenu,
    restricted: false,
  });

  installStorageTab();
  installCarousing();
  installUnrest();
  installFire();
  installReturns();
  installManagerRefresh();

  // A place token's HUD opens the occupants window; the window redraws as bodies come and go.
  Hooks.on("renderTokenHUD", (hud, html) => occupantsHudButton(hud, html, { open: openOccupants }));
  installOccupantsRefresh();
  installSchools();

  // Scene ↔ place linking: a scene-config row, two directory context entries,
  // and the sync that keeps the location's mirror true. Nothing is created
  // until a GM asks.
  registerSceneConfigRow();
  registerSceneContextMenu();
  registerSceneLinkSync();

  // The Judge's handler and the three hooks of a ground pile (ground.mjs).
  registerGround();

  // A place stores the market class its urban families derive (market-class.mjs).
  installPlaceClass();

  /**
   * Gives a new location default ownership for the table and a map-marker
   * prototype token. Explicit creation data always wins, which is how the vault
   * sweep makes a personal vault, and a place carrying the importer's stamp is
   * left at core's own default (`placeOpensToTable`).
   */
  Hooks.on("preCreateActor", (doc, data) => {
    if (doc.type !== LOCATION_TYPE) return;
    const changes = {};
    // Ownership is never written through `updateSource` on a pending document (`setPendingOwnership`).
    if (placeOpensToTable(data)) setPendingOwnership(doc, { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER });
    // A place's token is a map marker, not a creature: named on hover, neutral,
    // no bars, no sight. Each field is set only where the creation data said
    // nothing, and `actorLink` is left alone (`here.mjs` matches on the base
    // actor id). See docs/location/DECISIONS.md, "A point of interest is a
    // place's token, not a note".
    const proto = data?.prototypeToken ?? {};
    const token = {};
    if (proto.displayName == null) token.displayName = CONST.TOKEN_DISPLAY_MODES.HOVER;
    if (proto.disposition == null) token.disposition = CONST.TOKEN_DISPOSITIONS.NEUTRAL;
    if (proto.bar1?.attribute === undefined) token.bar1 = { attribute: null };
    if (proto.bar2?.attribute === undefined) token.bar2 = { attribute: null };
    if (proto.sight?.enabled == null) token.sight = { enabled: false };
    // The token's picture is copied from the actor's at construction, before
    // this hook runs, so a default icon has to land on both.
    if (data?.img == null && proto.texture?.src == null) {
      changes.img = MADE_WITH_IMG[LOCATION_TYPE];
      token.texture = { src: MADE_WITH_IMG[LOCATION_TYPE] };
    }
    if (Object.keys(token).length) changes.prototypeToken = token;
    if (Object.keys(changes).length) doc.updateSource(changes);
  });
});

Hooks.once("ready", () => {
  acksExtras.location = {
    openRulesTables,
    openMissingTables,
    openStorageManager,
    openEditedTables,
    runVaultSweep,
    /**
     * A character's vault (vault-sweep.mjs): `vaultFor` finds it or makes it,
     * `payIntoVault` lands coin in it as theirs. Nothing outside this feature
     * builds a vault.
     */
    vaultFor,
    payIntoVault,
    LOCATION_TYPE,
    LocationSheet,
    /**
     * Scene ↔ place and Region ↔ place linking (scene-link.mjs). The scene's
     * or region's flag is canonical; the place carries the mirror.
     */
    scenes: {
      locationOfScene, sceneOfLocation, linkScene, unlinkScene, createLocationForScene,
      locationOfRegion, regionOfLocation, linkRegion, unlinkRegion, createLocationForRegion,
      mayMakePlaceFor,
    },
    /**
     * Who can leave something where (reach.mjs). The one definition of reach;
     * consumers do not re-derive it. `standingSpots` is its one reading of
     * where a character stands (the party token for a rider, a deployed
     * member's own body, else the character's tokens).
     */
    reach: { depositReach, reachablePlaces, pinnedPlaces, setPinnedPlace, companionIds, standingSpots },
    /**
     * A location actor reached through its own TOKEN rather than a scene
     * link (here.mjs) — the place a party's token happens to be standing on,
     * every place standing on a map, and whether one named place does.
     */
    here: { placeUnderParty, placesOnScene, placeStandsOn },
    /**
     * A carried container and its contents set down on the ground at the
     * character's spot (ground.mjs): `setDown(actor, item)`. The Judge's seat
     * makes the pile.
     */
    ground: { setDown },
  };

  if (game.system?.id !== "acks") return;
  // One window sweeps, since it creates actors and moves coin: the elected
  // primary GM, once known.
  void primaryGMSettled().then(async (primary) => {
    if (!primary) return;
    // Before the prune, which spares a school's seat.
    await moveSchools();
    runVaultSweep().catch((error) => console.error(`${MODULE_ID} | vault sweep failed`, error));
    pruneEmptyLocations({ bornBefore: worldLaunchTime() }).catch((error) => console.error(`${MODULE_ID} | empty-location prune failed`, error));
  });
});

/**
 * When this world was launched, in milliseconds, from the `lastPlayed` the
 * server stamps at launch; null when the world carries none that parses.
 * @returns {number|null}
 */
export function worldLaunchTime() {
  return launchTimeOf(game.world?.lastPlayed);
}

/**
 * Deletes the empty, unremarkable locations. A location survives empty when it
 * is a market (any market class or a market subtree), someone's vault, a place
 * a GM made hold goods, a scene-linked place, a quarter's own place, a place
 * standing on a map as a token, a place a domain holds, a gladiator school's seat, a place with notes
 * written on it (`hasWrittenNotes`), a place keyed with things (`thingsOf`),
 * or a place that a surviving place sits in
 * (`emptyOfPlaces`). Gated by the `pruneEmptyLocations` setting. `dryRun`
 * deletes nothing, setting or not, and answers with the uuids a sweep would
 * remove. `bornBefore` (milliseconds) also spares a place created at or after
 * it (`sparedByAge`); the ready sweep passes the world's launch time, so a
 * place made since the launch waits for the next one, and a direct call
 * without it sweeps by contents alone. See docs/lib/DECISIONS.md, "Money is
 * physical; four rulings land at once".
 * @param {{dryRun?: boolean, bornBefore?: number|null}} [options]
 * @returns {Promise<{pruned: number, doomed?: string[]}>}
 */
export async function pruneEmptyLocations({ dryRun = false, bornBefore = null } = {}) {
  if (!dryRun && !game.settings.get(MODULE_ID, PRUNE_SETTING)) return { pruned: 0 };
  // Every actor with a token on any scene, hidden tokens included, collected
  // in one pass for the whole sweep.
  const placed = new Set();
  for (const scene of game.scenes ?? []) {
    for (const token of scene.tokens ?? []) if (token.actorId) placed.add(token.actorId);
  }
  const seats = /** @type {Set<unknown>} */ (new Set(allSchools().map(({ system }) => system.seatUuid)));
  const empty = game.actors.filter((a) => {
    if (a.type !== LOCATION_TYPE) return false;
    if (seats.has(a.uuid)) return false;
    if (sparedByAge(a._stats?.createdTime, bornBefore)) return false;
    if (a.items.size > 0) return false;
    if ((a.system?.roster ?? []).length > 0) return false;
    if (a.system?.market != null || a.system?.marketClass != null) return false;
    if (hasWrittenNotes(a.system)) return false;
    if (thingsOf(a).length > 0) return false;
    const kept = a.getFlag(MODULE_ID, "storage");
    if (kept?.vaultOf || kept?.provider) return false;
    if (sceneOfLocation(a) || regionOfLocation(a)) return false;
    if (placed.has(a.id)) return false;
    // A world without the domains feature holds nothing.
    if (acksExtras.domains?.holdsPlace?.(a.uuid)) return false;
    return true;
  });
  const gone = emptyOfPlaces(allPlaces(), empty.map((a) => a.uuid));
  const doomed = empty.filter((a) => gone.has(a.uuid));
  if (dryRun) return { pruned: 0, doomed: doomed.map((a) => a.uuid) };
  for (const a of doomed) await a.delete();
  if (doomed.length) {
    console.log(`${MODULE_ID} | pruned ${doomed.length} empty location(s): ${doomed.map((a) => a.name).join(", ")}`);
  }
  return { pruned: doomed.length };
}
