/* global game, ui, foundry, fromUuidSync, fromUuid, Actor, RollTable, Hooks, CONST, Roll, ChatMessage */
/**
 * LocationSheet — ActorSheetV2 for the `acks-extras.location` sub-type.
 *
 * A place: what it is, what it holds, what it sits inside — and, where there is
 * one, the market that recruits people there. This is the only sheet of the
 * location sub-type.
 *
 * MARKET tabs: settings + demographics, THE MARKET (the location's shared
 * monthly pools, RR 162), paid searches (postings), candidates, slander
 * registry, fee ledger. Players with OBSERVER permission see the candidates
 * their paid searches cover; GMs see everything.
 *
 * STORAGE tab: goods grouped by whose they are. Retrieval is offered on the
 * rows a user can claim (their own characters' goods; everything for a GM), a
 * UI convention and not a security boundary.
 */
import { makeLoc, docOf, libStorage as storage } from "../../lib/util.mjs";
import * as places from "../../lib/place.mjs";
import { droppedGoods } from "../../lib/bundles.mjs";
import { variationDataOf, withVariations } from "../../equipment/variation-items.mjs";
import { countView } from "../../lib/stack-count.mjs";
import { enrichFor } from "../../lib/secrets.mjs";
import { lairState, rollLair } from "../../lib/lair.mjs";
import { emptyMarket } from "../data/location-data.mjs";
import { GATE_ROLE, gateMarketOf } from "../gate.mjs";
import { linkScene, unlinkScene } from "../scene-link.mjs";
import { MODULE_ID, LANG_PREFIX, LOCATION_TYPE, PLACE_ROLES } from "../constants.mjs";
import { acksExtras } from "../../namespace.mjs";
import { HOOKS, SECONDS_PER_DAY, SECONDS_PER_WEEK } from "../../henchmen/constants.mjs";
import { RARITY_TIERS } from "../../henchmen/config.mjs";
import { openStashDialog } from "./stash-dialog.mjs";
import { openOccupants } from "./occupants-window.mjs";
import { occupantsState, recallOccupants, stackWords } from "../occupants.mjs";
import { coinParts } from "../pay-house-logic.mjs";
import { getTable, optTable } from "../../henchmen/rules/tables.mjs";
import { offerableClasses } from "../../henchmen/rules/availability.mjs";
import { processLocation, closePosting, setPostingDetails, candidateMasked, reloadMarket } from "../../henchmen/engine/recruitment.mjs";
import { executeAsGM } from "../../lib/sockets.mjs";
import { writerElsewhere, relayToWriter } from "../../markets/engine/market-writes.mjs";
import { addSpecialHire, writePlaceList, marketRows, changedMarketRows } from "../../henchmen/engine/hire.mjs";
import { openPostingDialog } from "../../henchmen/apps/posting-dialog.mjs";
import { openRecruitDialog, openRecruitSpecial, pickEmployer } from "../../henchmen/apps/recruit-dialog.mjs";
import { openInfluenceFor } from "../../henchmen/integrations/influence.mjs";
import { openHireGroupDialog } from "../../henchmen/apps/hire-group-dialog.mjs";
import { now, advanceDays, mayAdvanceTime, nextMarketRollTime, marketAnchored } from "../../henchmen/time.mjs";
import { ACTOR_TYPE } from "../../lib/vocab.mjs";
import { prepareTradeTab, bindTradeTab, TRADE_TAB_ACTIONS } from "../../markets/apps/trade-tab.mjs";
import { prepareResearchTab, bindResearchTab, RESEARCH_TAB_ACTIONS } from "../../magic/research-tab.mjs";
import { PicksMixin, spendPicks } from "../../lib/picks.mjs";
import { KEYING_ACTIONS, bindKeyingTab, prepareKeyingTab, takeThingDrop } from "../../scene-search/keying.mjs";
const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;

/* Storage-tab helpers. `loc` resolves under ACKS-LOCATION.*, which holds the
 * storage half's strings; the market half localizes under ACKS-HENCHMEN.*
 * inline. Both roots live in the one lang file. */
const loc = makeLoc(LANG_PREFIX);

/** The tabs that exist only where there is a market. */
const MARKET_TABS = ["recruitment", "henchmen", "mercenaries", "specialists", "trade", "ventures"];

/**
 * Does a directed-search spec match this candidate? A directed CLASS search
 * reveals every available candidate of that class (and, for the class+level
 * tier, that level) to the poster — not only the ones the replacement mechanic
 * converted. A proficiency-only search matches the tag the replacement stamps
 * on `notes` (best-effort — a bare walk-in carries no proficiency record).
 * Shared-segment specs (general henchman, mercenary, specialist) are NOT
 * directed and never match here; they are covered by the segment logic.
 */
function directedSpecMatches(spec, c) {
  const kind = spec?.kind ?? "";
  const wantsClass = kind === "henchmanByClass" || kind === "henchmanByClassProficiency";
  const wantsProf = kind === "henchmanByProficiency" || kind === "henchmanByClassProficiency";
  if (!wantsClass && !wantsProf) return false;
  if (wantsClass) {
    if (!spec.classKey) return false;
    if (String(c.classKey ?? "").toLowerCase() !== String(spec.classKey).toLowerCase()) return false;
    // class+level tier: the level was part of what was sought.
    if (spec.level != null && (c.level ?? null) !== spec.level) return false;
    return true;
  }
  // proficiency-only search: only a candidate carrying the proficiency tag matches.
  const name = String(spec.proficiencyName ?? "").toLowerCase();
  return !!name && String(c.notes ?? "").toLowerCase().includes(name);
}

/** Controls a non-owner viewer acts through: the Trade and Ventures tabs', the Research tab's own and the X of a bucket row it draws (each authorizes per researcher and relays to a GM), the Storage tab's deposit, pay and take controls (each moves goods or coin through a relay that checks the acting character), and the pure-DOM candidate filters. */
const VIEWER_CONTROLS = ':is([data-tab="trade"], [data-tab="ventures"]) :is(button, select, input), [data-research-control], [data-tab="research"] [data-bucket] button, [data-tab="storage"] :is([data-action="depositHere"], [data-action="payHouse"], [data-action="retrieveAll"], [data-action="retrieveRow"], input[data-pick]), [data-candidate-filter], [data-action="influenceHere"]';

/** Whether a drawn input or select no longer holds the value it was drawn with. */
function fieldTouched(el) {
  if (!el.options) return el.value !== el.defaultValue;
  const options = [...el.options];
  return el.value !== (options.find((o) => o.defaultSelected) ?? options[0])?.value;
}

/** The form's rows of one market list, each cut to its `id` and the fields touched since the form was drawn. */
function touchedRows(form, list, rows) {
  return Object.entries(rows).map(([index, row]) => {
    const prefix = `system.market.${list}.${index}.`;
    const touched = new Set(
      [...(form?.querySelectorAll?.(`[name^="${prefix}"]`) ?? [])].filter(fieldTouched).map((el) => el.name.slice(prefix.length).split(".")[0])
    );
    return Object.fromEntries(Object.entries(row).filter(([key]) => key === "id" || touched.has(key)));
  });
}

/** The location sub-type's sheet: identity, nesting, contents, storage and, where there is one, the market. */
export class LocationSheet extends PicksMixin(HandlebarsApplicationMixin(ActorSheetV2)) {
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-location-sheet"],
    position: { width: 760, height: 720 },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: {
      createPosting: LocationSheet.#onCreatePosting,
      processNow: LocationSheet.#onProcessNow,
      reloadMarket: LocationSheet.#onReloadMarket,
      advanceWeek: LocationSheet.#onAdvanceWeek,
      closePosting: LocationSheet.#onClosePosting,
      togglePlayerDetails: LocationSheet.#onTogglePlayerDetails,
      recruit: LocationSheet.#onRecruit,
      hireGroup: LocationSheet.#onHireGroup,
      recruitSpecial: LocationSheet.#onRecruitSpecial,
      removeSpecial: LocationSheet.#onRemoveSpecial,
      setSpecialLimit: LocationSheet.#onSetSpecialLimit,
      removeCandidate: LocationSheet.#onRemoveCandidate,
      addSlander: LocationSheet.#onAddSlander,
      removeSlander: LocationSheet.#onRemoveSlander,
      addDemographic: LocationSheet.#onAddDemographic,
      removeDemographic: LocationSheet.#onRemoveDemographic,
      addRarityOverride: LocationSheet.#onAddRarityOverride,
      removeRarityOverride: LocationSheet.#onRemoveRarityOverride,
      addBlockedClass: LocationSheet.#onAddBlockedClass,
      removeBlockedClass: LocationSheet.#onRemoveBlockedClass,
      exportDemographics: LocationSheet.#onExportDemographics,
      // --- storage tab ---
      retrieveRow: LocationSheet.#onRetrieveRow,
      retrieveAll: LocationSheet.#onRetrieveAll,
      houseRetrievable: LocationSheet.#onHouseRetrievable,
      depositHere: LocationSheet.#onDepositHere,
      payHouse: LocationSheet.#onPayHouse,
      openManager: LocationSheet.#onOpenManager,
      holdGoods: LocationSheet.#onHoldGoods,
      openOwner: LocationSheet.#onOpenOwner,
      // --- contents tab: nesting, occupancy, stacking, the map ---
      openPlace: LocationSheet.#onOpenPlace,
      enterAtGate: LocationSheet.#onEnterAtGate,
      influenceHere: LocationSheet.#onInfluenceHere,
      detachPlace: LocationSheet.#onDetachPlace,
      addChildPlace: LocationSheet.#onAddChildPlace,
      removeOccupant: LocationSheet.#onRemoveOccupant,
      keepOccupant: LocationSheet.#onKeepOccupant,
      toggleOccupantHidden: LocationSheet.#onToggleOccupantHidden,
      editOccupantNote: LocationSheet.#onEditOccupantNote,
      editSpecialNote: LocationSheet.#onEditSpecialNote,
      splitStack: LocationSheet.#onSplitStack,
      openScene: LocationSheet.#onOpenScene,
      takeOutMap: LocationSheet.#onTakeOutMap,
      unlinkScene: LocationSheet.#onUnlinkScene,
      rollLair: LocationSheet.#onRollLair,
      openOccupants: LocationSheet.#onOpenOccupants,
      recallOccupants: LocationSheet.#onRecallOccupants,
      // --- trade tab (handlers live in the markets feature) ---
      ...TRADE_TAB_ACTIONS,
      // --- research tab (handlers live in the magic feature) ---
      ...RESEARCH_TAB_ACTIONS,
      // --- things tab (handlers live in scene search) ---
      ...KEYING_ACTIONS,
      // --- the market gate ---
      addMarket: LocationSheet.#onAddMarket,
      removeMarket: LocationSheet.#onRemoveMarket,
    },
    // Culture mix by drag-and-drop: drop a RollTable of cultures on the
    // demographics block to SET this town's mix (result text = culture,
    // weight = result weight/range width). The exported mix round-trips.
    dragDrop: [{ dropSelector: ".demographics-block" }],
  };

  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/location/location-sheet.hbs`, scrollable: [""] },
  };

  /** Sheet tabs. */
  static TABS = {
    primary: {
      tabs: [
        { id: "contents", icon: "fas fa-sitemap" },
        { id: "notes", icon: "fas fa-note-sticky" },
        { id: "recruitment", icon: "fas fa-scroll" },
        { id: "henchmen", icon: "fas fa-user-group" },
        { id: "mercenaries", icon: "fas fa-shield-halved" },
        { id: "specialists", icon: "fas fa-user-gear" },
        { id: "trade", icon: "fas fa-coins" },
        { id: "ventures", icon: "fas fa-scale-balanced" },
        { id: "storage", icon: "fas fa-boxes-stacked" },
        { id: "research", icon: "fas fa-flask" },
        { id: "things", icon: "fas fa-magnifying-glass" },
        { id: "gmSettings", icon: "fas fa-gears" },
        { id: "gmView", icon: "fas fa-eye" },
      ],
      // Contents is true of every place; a market is not.
      initial: "contents",
      // Every tab label resolves under one prefix, so the storage tab's label
      // is ACKS-HENCHMEN.location.tab.storage though its other strings live
      // under ACKS-LOCATION.*.
      labelPrefix: "ACKS-HENCHMEN.location.tab",
    },
  };

  /** Localized label for a shared-pool segment key. */
  #segmentLabel(segment) {
    const [kind, key] = String(segment ?? "").split(":");
    if (kind === "henchman") return game.i18n.format("ACKS-HENCHMEN.market.henchmanSegment", { level: key });
    if (kind === "mercenary") return game.i18n.localize(`ACKS-HENCHMEN.troop.${key}`);
    if (kind === "specialist") return game.i18n.localize(`ACKS-HENCHMEN.specialist.${key}`);
    return segment;
  }

  #specLabel(spec) {
    const kind = game.i18n.localize(`ACKS-HENCHMEN.posting.kind.${spec.kind}`);
    const detail =
      spec.classKey ||
      spec.troopType ||
      spec.specialistType ||
      spec.proficiencyName ||
      (spec.level != null ? game.i18n.format("ACKS-HENCHMEN.posting.levelN", { level: spec.level }) : "");
    return detail ? `${kind}: ${detail}` : kind;
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const actor = this.actor;
    const sys = actor.system;
    const t = now();

    context.actor = actor;
    context.system = sys;
    context.isGM = game.user.isGM;
    // Storage lists whose goods sit here and the till's total, so it shows to
    // a seat that observes the place; every write on it has its own test.
    context.canSeeStorage = actor.testUserPermission(game.user, "OBSERVER");
    // Split and the demographics export each create a world document, which
    // core asks the seat's own create permission for.
    context.canSplit = this.isEditable && Actor.canUserCreate(game.user);
    context.canAddChild = this.isEditable && Actor.canUserCreate(game.user);
    context.canAdvanceTime = mayAdvanceTime();
    context.canExportTable = RollTable.canUserCreate(game.user);
    context.hasMarket = sys.hasMarket;
    // Owners may run due processing (idempotent) so arrivals reveal
    // without waiting on a GM click; the clock itself is for a seat that
    // `mayAdvanceTime`.
    context.canProcess = game.user.isGM || actor.testUserPermission(game.user, "OWNER");

    // The market is prepared only where there is one.
    await this.#preparePlace(context);
    this.#prepareFactions(context);
    this.#prepareDomain(context);
    if (sys.hasMarket) this.#prepareMarket(context, t);
    if (sys.hasMarket) await prepareTradeTab(this, context);

    // Tabs: labels carry live counts. The market tabs exist only where there is
    // a market, Settings only for a seat that can edit the place, and Things
    // and GM View only for GMs.
    context.tabs = this.#prepareVisibleTabs(context);
    await this.#prepareStorage(context);
    await prepareKeyingTab(this, context);
    await prepareResearchTab(this, context);

    const tabCounts = {
      contents: context.contentRows.length + context.occupants.length,
      recruitment:
        (context.postings?.filter((p) => p.isActive).length ?? 0) +
        (context.directedRows?.length ?? 0) +
        (context.specialHires?.length ?? 0),
      henchmen: context.henchmenRows?.length ?? 0,
      mercenaries: context.mercenaryRows?.length ?? 0,
      specialists: context.specialistRows?.length ?? 0,
      trade: context.tradeRows?.length ?? 0,
      ventures: context.ventureActions?.length ?? 0,
      storage: context.groups.length,
      things: context.keying?.count,
      research: context.researchOpen,
    };
    for (const [id, tab] of Object.entries(context.tabs)) {
      const base = game.i18n.localize(`ACKS-HENCHMEN.location.tab.${id}`);
      tab.label = tabCounts[id] != null ? `${base} (${tabCounts[id]})` : base;
    }
    return context;
  }

  /**
   * Which tabs this viewer gets, guaranteeing one is active: the tab remembered
   * per instance (`this.tabGroups`) may be one this viewer no longer has, which
   * would render a nav bar and no body.
   */
  #prepareVisibleTabs(context) {
    const tabs = this._prepareTabs("primary");
    if (!context.hasMarket) for (const id of MARKET_TABS) delete tabs[id];
    if (!context.canSeeStorage) delete tabs.storage;
    // Settings writes the place, so it follows ownership of it (a locked pack's
    // place still shows it, its fields disabled by core); Things and GM View
    // hold the Judge's secrets and stay the Judge's.
    if (!this.actor.isOwner) delete tabs.gmSettings;
    if (!game.user.isGM) {
      delete tabs.things;
      delete tabs.gmView;
    }
    if (!Object.values(tabs).some((tab) => tab.active)) {
      const fallback = tabs.contents ?? Object.values(tabs)[0];
      if (fallback) {
        this.tabGroups.primary = fallback.id;
        for (const tab of Object.values(tabs)) {
          tab.active = tab.id === fallback.id;
          tab.cssClass = tab.active ? "active" : "";
        }
      }
    }
    return tabs;
  }

  /**
   * The place half: where it sits, what is in it, who is in it.
   *
   * One `allPlaces()` scan is threaded through every call that needs it. A
   * place held in a COMPENDIUM asks its own pack as well.
   * See docs/location/DECISIONS.md, "A place in a compendium can see its own family (2026-08-25)".
   */
  async #preparePlace(context) {
    const actor = this.actor;
    // Its own pack when it lives in one; otherwise its PARENT's pack (a place
    // dragged out of the library keeps a pointer naming the library's copy).
    // A pack whose index has not been read yet answers its startup rows, which
    // hold no parent pointer; its place family is asked again once that read lands.
    const where = { pack: actor.pack ?? places.packIdOf(actor.system.parentUuid) };
    let nodes = places.allPlaces(where);
    if (nodes.pending) {
      await nodes.pending;
      nodes = places.allPlaces(where);
    }
    const index = places.indexPlaces(nodes);

    // Breadcrumb: root first; this place itself is dropped.
    context.breadcrumb = places
      .placePath(actor.uuid, index)
      .slice(0, -1)
      .map((node) => ({ uuid: node.uuid, name: node.name }));
    context.parentName = context.breadcrumb.at(-1)?.name ?? null;

    // Contents: sub-places first, then goods; `contentRows` folds a container
    // item and a sub-location into one row shape.
    // Detach rewrites the child's parent pointer, which needs the child's
    // owner as well as this place's.
    context.contentRows = places.contentRows(actor, nodes).map((row) => ({
      ...row,
      canDetach: row.isPlace && this.isEditable && !!docOf(row.uuid)?.isOwner,
      icon: row.isPlace ? (row.kind === "container" ? "fa-box" : "fa-map-location-dot") : "fa-cube",
    }));

    // Occupants: the stored roster, plus whoever is standing on the linked
    // scene, filtered to what this viewer may see (place-logic.mjs owns the
    // order of those three steps).
    const scene = actor.system.sceneUuid ? this.#linkedScene() : null;
    const ownedUuids = game.user.isGM
      ? []
      : game.actors.filter((a) => a.testUserPermission(game.user, "OWNER")).map((a) => a.uuid);
    // What is out on the map in view, read apart from the linked scene above: a group's stacks, the
    // bodies of each on the map and down, and the people whose tokens stand on a map.
    const placed = await occupantsState(actor, { scene: game.scenes.viewed ?? null, isGM: game.user.isGM, ownedUuids });
    const placedRows = new Map(placed.rows.map((r) => [r.uuid, r]));
    context.occupantsActions = {
      place: !!actor.isOwner && !placed.shelved && placed.rows.length > 0,
      recall: !!actor.isOwner && !placed.shelved && placed.out > 0,
      shelved: placed.shelved && placed.rows.length > 0,
    };
    context.occupants = places
      .rosterFor(actor, { scene, isGM: game.user.isGM, ownedUuids })
      .map((row) => ({
        ...row,
        ...LocationSheet.#placedView(placedRows.get(row.uuid)),
        kindLabel: game.i18n.localize(`${LANG_PREFIX}.occupant.kind.${row.kind}`),
        // A row whose actor is gone is shown struck through, not dropped.
        // `fromUuidSync` THROWS on a uuid into an unloaded compendium, so it
        // cannot be called bare on a render path.
        missing: !LocationSheet.#exists(row.uuid),
      }));
    context.headcount = places.headcount(context.occupants);
    context.lair = game.user.isGM ? await LocationSheet.#lairView(actor) : null;

    context.scene = scene ? { uuid: scene.uuid, name: scene.name, active: scene.active } : null;
    // A place with no map of this world may have one on the shelf of a book's Adventure; only a GM is offered it.
    context.shelfMap = null;
    if (game.user.isGM && !scene) {
      const map = await LocationSheet.#shelfMap(actor);
      if (map) {
        context.shelfMap = {
          ...map,
          taking: this.#takingOut,
          tip: game.i18n.format(`${LANG_PREFIX}.place.shelfMapTip`, { book: map.bookLabel, cite: map.cite }),
          label: game.i18n.format(`${LANG_PREFIX}.place.shelfMapLabel`, { name: map.name }),
        };
      }
    }
    // Unlinking writes the place and the scene it names, so the control needs both.
    context.canUnlinkScene = this.isEditable && (!scene || !!scene.isOwner);
    context.stackCount = actor.system.instanceCount;
    context.isStacked = context.stackCount > 1;
    context.coinRollupGC = places.coinRollupGC(actor, nodes);

    // The role picker: a blank entry plus every role, the current one selected.
    // A viewer who cannot edit sees only the set role as a tag.
    const role = actor.system.placeRole;
    context.roleOptions = [
      { value: "", label: game.i18n.localize(`${LANG_PREFIX}.place.role.none`), selected: !role },
      ...Object.entries(PLACE_ROLES).map(([value, def]) => ({
        value,
        label: game.i18n.localize(def.label),
        selected: value === role,
      })),
    ];
    context.roleTag = role ? { icon: PLACE_ROLES[role].icon, label: game.i18n.localize(PLACE_ROLES[role].label) } : null;

    // A gate names the market it is the point of entry to. One with no market
    // above it says so to whoever can place it: nesting it needs its owner.
    context.gateEntry = null;
    if (role === GATE_ROLE) {
      const market = gateMarketOf(actor, index);
      if (market) {
        const canOpen = market.sheet?.isVisible ?? market.testUserPermission(game.user, "LIMITED");
        context.gateEntry = { uuid: market.uuid, name: market.name, canOpen };
        context.gateEntry.entryFor = game.i18n.format(`${LANG_PREFIX}.place.gate.entryFor`, { market: market.name });
      } else if (this.isEditable) context.gateEntry = { none: true };
    }
  }

  /**
   * The Judge's lair section: the monster this place is the lair of (null where
   * it is not imported, and its row is blank but for the page it prints on,
   * `monsterCite`, as the row's tooltip), the group it rolled (or why none), and
   * whether a Roll would do anything. Null for a place that is no lair.
   */
  static async #lairView(actor) {
    const state = await lairState(actor);
    if (!state) return null;
    const { monster, group } = state;
    return {
      monster: monster && { ...monster, tip: monster.cite ? loc("place.lair.monsterTip", { cite: monster.cite }) : loc("place.lair.monsterNoCite") },
      monsterCite: state.monsterCite,
      group: group && { ...group, countLabel: group.total == null ? "" : `×${group.total}` },
      why: state.why,
      canRoll: state.canRoll,
      shelved: state.shelved,
    };
  }

  /**
   * The organisations at this place: the ones seated here or holding this
   * place, and the ones that control the quarter it is.
   *
   * Read through the `acksExtras.factions` api at render time, not by import;
   * a world without the factions feature renders no section. A holding marked
   * hidden is shown to the Judge only.
   */
  #prepareFactions(context) {
    const api = acksExtras.factions;
    if (!api?.factionsHolding) return;
    if (!game.user.isGM && !this.actor.testUserPermission(game.user, "OWNER")) return;
    const uuid = this.actor.uuid;
    const label = (key) => game.i18n.localize(`${LANG_PREFIX}.place.factionsHere.${key}`);
    const rows = [];
    for (const faction of api.factionsHolding(uuid) ?? []) {
      const seat = faction.system.seatUuid === uuid;
      const holding = seat ? null : (faction.system.holdings ?? []).find((h) => h.uuid === uuid);
      if (holding?.hidden && !game.user.isGM) continue;
      rows.push({ uuid: faction.uuid, name: faction.name, label: label(seat ? "seat" : "holds"), note: holding?.note ?? "" });
    }
    const region = this.actor.system.regionUuid;
    for (const faction of (region ? (api.factionsControlling?.(region) ?? []) : [])) {
      if (rows.some((r) => r.uuid === faction.uuid)) continue;
      rows.push({ uuid: faction.uuid, name: faction.name, label: label("controls"), note: "" });
    }
    if (rows.length) context.factionsHere = rows;
  }

  /**
   * The domain this place answers to: the one holding it, or the one holding
   * the nearest place it stands inside (`acksExtras.domains.domainOf`). Read
   * through the api, as the organisations are; a holding the domain hides is
   * shown to the Judge only.
   */
  #prepareDomain(context) {
    const api = acksExtras.domains;
    if (!api?.domainOf) return;
    if (!game.user.isGM && !this.actor.testUserPermission(game.user, "OWNER")) return;
    const domain = api.domainOf(this.actor);
    if (!domain) return;
    const rows = [...(domain.system.holdings ?? [])];
    const seen = new Set();
    let doc = this.actor;
    let held = null;
    while (doc && !seen.has(doc.uuid)) {
      seen.add(doc.uuid);
      held = rows.find((h) => h.uuid === doc.uuid) ?? null;
      if (held) break;
      const parent = places.parentUuidOf(doc);
      try {
        doc = parent ? fromUuidSync(parent) : null;
      } catch {
        doc = null;
      }
    }
    if (!held || (held.hidden && !game.user.isGM)) return;
    const own = held.uuid === this.actor.uuid;
    context.domainHere = {
      uuid: domain.uuid,
      name: domain.name,
      label: own
        ? game.i18n.localize(`${LANG_PREFIX}.place.domainHere.holds`)
        : game.i18n.format(`${LANG_PREFIX}.place.domainHere.around`, { place: doc?.name ?? held.name }),
    };
  }

  /** Does this uuid still resolve? Never throws — render paths cannot afford it. */
  static #exists(uuid) {
    try {
      return !!fromUuidSync(uuid);
    } catch {
      return false;
    }
  }

  /** The scene this place is, or null when the link is dead. */
  #linkedScene() {
    const uuid = this.actor.system.sceneUuid;
    if (!uuid) return null;
    try {
      const scene = fromUuidSync(uuid);
      return scene?.documentName === "Scene" ? scene : null;
    } catch {
      return null;
    }
  }

  /** Everything the four market tabs render. Only called when there IS a market. */
  #prepareMarket(context, t) {
    const actor = this.actor;
    const sys = actor.system;
    // "Not stuck" visibility: current market week + when the next whole-
    // market roll lands (a late-month board is quiet by RAW, not stalled).
    if (marketAnchored(sys)) {
      context.marketWeek = Math.max(1, Math.floor((t - sys.monthAnchorTime) / SECONDS_PER_WEEK) + 1);
      const next = nextMarketRollTime(sys.monthAnchorTime, t);
      context.nextRollDays = next ? Math.max(0, Math.ceil((next - t) / SECONDS_PER_DAY)) : null;
    }
    // An unknown class shows a blank badge and no search fee.
    const known = sys.marketClass != null;
    context.marketClass = sys.marketClass;
    context.marketClassRoman = known ? ["I", "II", "III", "IV", "V", "VI"][sys.marketClass - 1] : "";
    context.searchFeeFormula = (() => {
      if (!known) return "";
      try {
        return getTable("availability", "searchFees").byMarketClass[String(sys.marketClass)];
      } catch {
        return "";
      }
    })();
    context.marketClassSource = !known
      ? game.i18n.localize("ACKS-HENCHMEN.location.sourceDefault")
      : sys.market?.marketClassOverride
        ? game.i18n.localize("ACKS-HENCHMEN.location.sourceOverride")
        : game.i18n.localize("ACKS-HENCHMEN.location.sourceFamilies");
    context.rarityVariants = Object.entries(optTable("rarity", "classRarityTables")?.variants ?? {}).map(([id, v]) => ({
      id,
      label: game.i18n.localize(v.label),
      selected: id === sys.market?.classRarityTableId,
    }));
    // The market's own word on a class's rarity: one row per class, the tier
    // picked from the ladder the availability rules shift along.
    context.rarityOverrides = marketRows(this.actor, "rarityOverrides").map((r, index) => ({
      id: r.id,
      index,
      classKey: r.classKey,
      tiers: RARITY_TIERS.map((id) => ({
        id,
        label: game.i18n.localize(`ACKS-HENCHMEN.rarity.${id}`),
        selected: id === r.rarity,
      })),
    }));
    // The classes this market never offers: one row per class, picked from
    // what the imported tables can offer here. A stored class those tables no
    // longer list stays on its row as its own option rather than vanishing.
    const offerable = offerableClasses(sys.market?.classRarityTableId || "default");
    context.offerableClasses = offerable.length > 0;
    context.blockedClasses = [...(sys.market?.blockedClasses ?? [])].map((value, index) => ({
      index,
      value,
      options: [...new Set([...(value && !offerable.includes(value) ? [value] : []), ...offerable])].map((id) => ({ id, label: id, selected: id === value })),
    }));
    context.cultureOptions = Object.entries(optTable("people", "cultures")?.list ?? {}).map(([id, c]) => ({
      id,
      label: c.label,
    }));
    const listed = new Set(context.cultureOptions.map((c) => c.id));
    context.demographics = marketRows(this.actor, "demographics").map((d, index) => ({ ...d, index, unlisted: Boolean(d.culture) && !listed.has(d.culture) }));

    const candidates = (sys.candidates ?? []).map((c) => c.toObject?.() ?? c);
    const postings = (sys.postings ?? []).map((p) => p.toObject?.() ?? p);

    // --- The market: shared monthly pools ---
    context.marketPools = (sys.marketRolls ?? []).map((r) => {
      const roll = r.toObject?.() ?? r;
      const mine = candidates.filter((c) => c.segment === roll.segment);
      const week = Math.max(1, Math.floor((t - roll.monthStartTime) / SECONDS_PER_WEEK) + 1);
      return {
        ...roll,
        label: this.#segmentLabel(roll.segment),
        week,
        arrived: mine.filter((c) => c.status === "available").reduce((s, c) => s + (c.quantity ?? 1), 0),
        pending: mine.filter((c) => c.status === "pending").reduce((s, c) => s + (c.quantity ?? 1), 0),
        hired: mine.filter((c) => c.status === "hired").reduce((s, c) => s + (c.quantity ?? 1), 0),
      };
    });

    // --- Paid searches ---
    const myActorUuids = game.user.isGM
      ? []
      : game.actors.filter((a) => a.testUserPermission(game.user, "OWNER")).map((a) => a.uuid);
    context.postings = postings.map((p) => {
      let employer = null;
      try {
        employer = p.employerUuid ? fromUuidSync(p.employerUuid) : null;
      } catch {
        /* unresolved */
      }
      const lied = p.presentedLevel != null && employer && p.presentedLevel !== (employer.system?.details?.level ?? null);
      return {
        ...p,
        specLabel: this.#specLabel(p.spec),
        employerName: employer?.name ?? "",
        feesTotal: (p.feesPaid ?? []).reduce((s, f) => s + f.gp, 0),
        statusLabel: game.i18n.localize(`ACKS-HENCHMEN.posting.status.${p.status}`),
        isActive: p.status === "active",
        isPrivate: !p.segment,
        isMine: game.user.isGM || myActorUuids.includes(p.employerUuid),
        liedLevel: game.user.isGM && lied ? p.presentedLevel : null,
      };
    });

    // --- Candidates: visibility per paid-search coverage ---
    const visibility = game.settings.get(MODULE_ID, "playerMarketVisibility");
    const ownedUuids = game.user.isGM
      ? []
      : game.actors.filter((a) => a.testUserPermission(game.user, "OWNER")).map((a) => a.uuid);
    // A posting covers its shared segment; the GENERAL henchman post
    // ("henchman:*", the option players buy) covers every henchman level.
    const coveredSegments = new Set();
    let coversAllHenchmen = false;
    for (const p of postings) {
      if (p.status !== "active") continue;
      if (!(game.user.isGM || ownedUuids.includes(p.employerUuid))) continue;
      if (p.segment === "henchman:*") coversAllHenchmen = true;
      else if (p.segment) coveredSegments.add(p.segment);
    }
    const maskedSegments = new Set(
      postings.filter((p) => p.segment && p.playersSeeDetails === false).map((p) => p.segment)
    );
    // A viewer's own active DIRECTED (private, no shared segment) searches
    // reveal every matching available candidate to them and route it to the
    // SPECIAL bucket. This only ADDS visibility; it never hides a candidate.
    const myDirectedSpecs = game.user.isGM
      ? []
      : postings
          .filter((p) => p.status === "active" && !p.segment && ownedUuids.includes(p.employerUuid))
          .map((p) => p.spec?.toObject?.() ?? p.spec ?? {});
    const matchesMyDirected = (c) => myDirectedSpecs.some((s) => directedSpecMatches(s, c));
    const playerVisible = (c) => {
      if (game.user.isGM) return true;
      if (c.privateToUuid) return ownedUuids.includes(c.privateToUuid) && ["available", "hired"].includes(c.status);
      // a network find exists only in its holder's market
      if (c.networkFor && !ownedUuids.includes(c.networkFor)) return false;
      if (!["available", "hired"].includes(c.status)) return false;
      // A replaced candidate is always visible to the recruiter whose
      // directed search found them (highlighted, month-long).
      if (c.highlightFor && ownedUuids.includes(c.highlightFor)) return true;
      // My directed search reveals every available candidate it matches.
      if (matchesMyDirected(c)) return true;
      if (visibility === "none") return false;
      if (visibility === "all") return true;
      if (String(c.segment ?? "").startsWith("henchman:") && coversAllHenchmen) return true;
      return coveredSegments.has(c.segment);
    };

    const cultures = optTable("people", "cultures")?.list ?? {};
    const henchKinds = ["henchman", "henchmanByClass", "henchmanByProficiency"];
    const holderName = (uuid) => {
      try {
        return fromUuidSync(uuid)?.name ?? "?";
      } catch {
        return "?";
      }
    };
    const rows = candidates
      .filter(playerVisible)
      .filter((c) => game.user.isGM || c.status !== "withdrawn")
      .map((c) => {
        const masked = candidateMasked({ isGM: game.user.isGM, segment: c.segment, maskedSegments, coveredSegments, coversAllHenchmen });
        const isHench = henchKinds.includes(c.kind);
        let identityLine = "";
        if (!masked) {
          if (isHench) {
            identityLine = [c.level != null ? `L${c.level}` : "", c.classKey, c.occupation]
              .filter(Boolean)
              .join(" · ");
            if (c.notes) identityLine = [identityLine, c.notes].filter(Boolean).join(" · ");
          } else if (c.kind === "specialist") {
            identityLine = game.i18n.localize(`ACKS-HENCHMEN.specialist.${c.specialistType}`);
          }
        }
        return {
          ...c,
          name: masked ? game.i18n.localize("ACKS-HENCHMEN.candidate.masked") : c.name,
          cultureLabel: masked ? "" : (cultures[c.culture]?.label ?? c.culture ?? ""),
          identityLine,
          appearanceTip: masked
            ? ""
            : [
                c.appearance,
                c.hitDice ? game.i18n.format("ACKS-HENCHMEN.candidate.hitDice", { hd: c.hitDice }) : "",
                c.profCount != null ? game.i18n.format("ACKS-HENCHMEN.candidate.profCount", { count: c.profCount }) : "",
              ]
                .filter(Boolean)
                .join(" — "),
          isAggregate: (c.quantity ?? 1) > 1,
          isPrivate: !!c.privateToUuid,
          // only the holder and the Judge reach this row, so both may be told whose
          networkTip: c.networkFor ? game.i18n.format("ACKS-HENCHMEN.candidate.network", { name: holderName(c.networkFor) }) : "",
          // replaced-by-your-search: highlighted for that recruiter (and GM)
          isHighlighted: !!c.highlightFor && (game.user.isGM || ownedUuids.includes(c.highlightFor)),
          refusalCount: (c.refusals ?? []).length,
          statusLabel: game.i18n.localize(`ACKS-HENCHMEN.candidate.status.${c.status}`),
          isAvailable: c.status === "available",
        };
      })
      .sort((a, b) => (a.status === b.status ? 0 : a.status === "available" ? -1 : 1));
    // The SPECIAL bucket holds everything a viewer's directed searches reveal:
    // candidates claimed privately, those highlighted for them, and every
    // available candidate their active class/proficiency search matches. A row
    // lands in the special bucket OR a normal one, never both.
    const isDirectedRow = (c) => c.isPrivate || c.isHighlighted || matchesMyDirected(c);
    context.directedRows = rows.filter(isDirectedRow);
    context.henchmenRows = rows.filter((c) => henchKinds.includes(c.kind) && !isDirectedRow(c));
    context.mercenaryRows = rows.filter((c) => c.kind === "mercenary" && !isDirectedRow(c));
    context.specialistRows = rows.filter((c) => c.kind === "specialist" && !isDirectedRow(c));
    context.candidateCount = rows.length - context.directedRows.length;

    // Special hires: real actors placed by the GM (no time limit unless
    // set) or found on adventures (until hired that month, RAW default).
    context.specialHires = (sys.specialHires ?? [])
      .map((s) => s.toObject?.() ?? s)
      .filter((s) => game.user.isGM || s.status === "available")
      .map((s) => ({
        ...s,
        originLabel: game.i18n.localize(`ACKS-HENCHMEN.special.origin.${s.origin}`),
        statusLabel: game.i18n.localize(`ACKS-HENCHMEN.special.status.${s.status}`),
        isAvailable: s.status === "available",
        refusalCount: (s.refusals ?? []).length,
        limitLabel:
          s.expiresTime > 0
            ? game.i18n.format("ACKS-HENCHMEN.special.daysLeft", {
                days: Math.max(0, Math.ceil((s.expiresTime - t) / SECONDS_PER_DAY)),
              })
            : game.i18n.localize("ACKS-HENCHMEN.special.noLimit"),
      }));

    context.slander = marketRows(this.actor, "slander").map((s, index) => ({ ...s, index }));
    context.ledger = (sys.searchLedger ?? []).slice(-20).reverse();
    context.ledgerTotal = (sys.searchLedger ?? []).reduce((s, l) => s + l.gp, 0);
    // Market ledger (rollback record) — newest first, day-stamped. A row's label
    // is the trade history's for a market row and the hiring set's for the rest.
    context.marketLog = (sys.marketLog ?? [])
      .map((l) => l.toObject?.() ?? l)
      .slice(-30)
      .reverse()
      .map((l) => ({
        ...l,
        typeLabel: game.i18n.localize(game.i18n.has(`ACKS-MARKETS.history.type.${l.type}`) ? `ACKS-MARKETS.history.type.${l.type}` : `ACKS-HENCHMEN.marketLog.${l.type}`),
        when: game.i18n.format("ACKS-HENCHMEN.marketLog.day", { day: Math.floor(l.time / SECONDS_PER_DAY) }),
      }));
  }

  /**
   * Keep the viewer's own controls live on a sheet they cannot edit. Core
   * disables every form element when the viewer does not own the document,
   * which leaves a player who only observes a market unable to trade at it.
   * The Trade tab's handlers authorize per acting trader and relay to a GM,
   * and the candidate filters touch no document, so neither needs the lock.
   * @override
   */
  _toggleDisabled(disabled) {
    super._toggleDisabled(disabled);
    if (!disabled) return;
    for (const control of this.element.querySelectorAll(VIEWER_CONTROLS)) control.disabled = false;
  }

  /** The place the Things here tab's rail keys: this sheet's own. */
  keyingPlace() {
    return this.actor;
  }

  /** DragDrop instances for the declared configs; _onRender only re-binds them. */
  #dragDrop;

  /**
   * Candidate-list ergonomics for big markets: a text filter and
   * click-to-sort headers, both pure DOM (no re-render, keeps the sheet
   * snappy at Class I scale).
   * @override
   */
  _onRender(context, options) {
    super._onRender(context, options);
    const root = this.element;
    bindTradeTab(this);
    bindResearchTab(this);
    bindKeyingTab(this);

    // The GM-only permission gates the bind itself: a player's demographics
    // block gets no drop handlers at all.
    this.#dragDrop ??= (this.options.dragDrop ?? []).map(
      (config) =>
        new foundry.applications.ux.DragDrop.implementation({
          ...config,
          permissions: { drop: () => this.isEditable },
          callbacks: { drop: (ev) => this.#onDropDemographics(ev) },
        })
    );
    for (const dragDrop of this.#dragDrop) dragDrop.bind(root);

    // One filter per candidate tab, scoped to its own tables.
    root.querySelectorAll("[data-candidate-filter]").forEach((filterInput) => {
      const scope = filterInput.closest(".tab") ?? root;
      filterInput.addEventListener("input", () => {
        const needle = filterInput.value.trim().toLowerCase();
        scope.querySelectorAll(".candidates-table tbody tr").forEach((tr) => {
          tr.style.display = !needle || tr.textContent.toLowerCase().includes(needle) ? "" : "none";
        });
      });
    });

    root.querySelectorAll(".candidates-table th[data-sortable]").forEach((th) => {
      th.addEventListener("click", () => {
        const table = th.closest("table");
        const tbody = table.querySelector("tbody");
        const index = [...th.parentElement.children].indexOf(th);
        const ascending = th.dataset.sortDir !== "asc";
        table.querySelectorAll("th[data-sortable]").forEach((h) => delete h.dataset.sortDir);
        th.dataset.sortDir = ascending ? "asc" : "desc";
        const rows = [...tbody.querySelectorAll("tr")];
        rows.sort((a, b) => {
          const av = a.children[index]?.textContent.trim() ?? "";
          const bv = b.children[index]?.textContent.trim() ?? "";
          const an = parseFloat(av);
          const bn = parseFloat(bv);
          const cmp = Number.isFinite(an) && Number.isFinite(bn) ? an - bn : av.localeCompare(bv);
          return ascending ? cmp : -cmp;
        });
        rows.forEach((r) => tbody.appendChild(r));
      });
    });
  }

  /**
   * Indexed form arrays arrive as numeric-keyed objects. The rows of the
   * three row lists (slander, demographics, class rarity) and the blocked
   * classes are not written with the rest of the form: each goes to the market's
   * writer as the changes made on this form, each row named by its id and each
   * blocked class by its value, and the writer applies them over the lists it
   * holds at that moment. A field nobody touched here is never sent: the form can
   * still show what another seat has just changed.
   * @override
   */
  async _processSubmitData(event, form, submitData, options) {
    const edits = [];
    for (const list of ["slander", "demographics", "rarityOverrides"]) {
      const rows = submitData.system?.market?.[list];
      if (rows === undefined) continue;
      edits.push([list, changedMarketRows(this.actor, list, touchedRows(form, list, rows))]);
      delete submitData.system.market[list];
    }
    if (submitData.system?.market) delete submitData.system.market.blockedClasses;
    // A changed select is taken once: its remembered value moves to the new one at
    // once, so a second change before the sheet draws again names the right row.
    const blockedChanges = [];
    for (const row of form?.querySelectorAll?.("[data-blocked-value]") ?? []) {
      const to = row.querySelector("select")?.value;
      const from = row.dataset.blockedValue;
      if (to === undefined || to === from) continue;
      blockedChanges.push({ from, to });
      row.dataset.blockedValue = to;
    }
    await super._processSubmitData(event, form, submitData, options);
    for (const [list, rows] of edits) if (rows.length) await writePlaceList(this.actor, "patchRows", { list, rows });
    for (const change of blockedChanges) await writePlaceList(this.actor, "changeBlocked", change);
  }

  #posting(target) {
    const id = target.closest("[data-posting-id]")?.dataset.postingId;
    return (this.actor.system.postings ?? []).find((p) => p.id === id);
  }

  #candidate(target) {
    const id = target.closest("[data-candidate-id]")?.dataset.candidateId;
    return (this.actor.system.candidates ?? []).find((c) => c.id === id);
  }

  static async #onCreatePosting() {
    openPostingDialog(this.actor);
  }

  static async #onProcessNow() {
    const { arrived } = await processLocation(this.actor);
    ui.notifications.info(game.i18n.format("ACKS-HENCHMEN.location.processed", { arrived }));
  }

  /**
   * Reload — re-load the persisted rules tables into the registry and re-render,
   * to recover a board that reads empty because of a render / registry glitch
   * (the data is still stored; the display or its labels failed). It does NOT
   * roll the market — that is Process time. Client-local, so any viewer may run
   * it; no location write.
   */
  static async #onReloadMarket() {
    const result = await reloadMarket();
    // Force a full re-render: recovers a sheet that blanked when the registry
    // lost its tables — the persisted market and its labels reappear.
    await this.render(true);
    if (!result.tablesPresent) {
      ui.notifications.error(game.i18n.localize("ACKS-HENCHMEN.location.reloadNoTables"));
    } else {
      ui.notifications.info(
        game.i18n.format("ACKS-HENCHMEN.location.reloaded", { layers: result.reloaded?.layers ?? 0 })
      );
    }
  }

  static async #onAdvanceWeek() {
    if (!mayAdvanceTime()) return;
    await advanceDays(7);
  }

  /** Take a notice down. Players relay through the GM socket (they cannot
   *  write the location actor); ownership of the posting is enforced there. */
  static async #onClosePosting(_event, target) {
    const posting = this.#posting(target);
    if (!posting) return;
    // Local-first: location owners (players on an OWNER-default bulletin
    // board) close directly; only permission-less seats relay.
    // With a GM connected on another client the write runs there, on that client's chain.
    if (writerElsewhere()) {
      await relayToWriter("closePosting", { locationUuid: this.actor.uuid, postingId: posting.id });
    } else if (game.user.isGM || this.actor.testUserPermission(game.user, "OWNER")) {
      await closePosting(this.actor, posting.id, { requestUserId: game.user.isGM ? null : game.user.id });
    } else {
      await executeAsGM("closePosting", {
        locationUuid: this.actor.uuid,
        postingId: posting.id,
        requestUserId: game.user.id,
      });
    }
  }

  /** Show or hide a posting's candidate details from players. Like closing, a seat without the location write relays through the GM, who re-reads the sender's ownership of the employer. */
  static async #onTogglePlayerDetails(_event, target) {
    const posting = this.#posting(target);
    if (!posting) return;
    const value = !posting.playersSeeDetails;
    if (writerElsewhere()) {
      await relayToWriter("setPostingDetails", { locationUuid: this.actor.uuid, postingId: posting.id, value });
    } else if (game.user.isGM || this.actor.testUserPermission(game.user, "OWNER")) {
      await setPostingDetails(this.actor, posting.id, value, { requestUserId: game.user.isGM ? null : game.user.id });
    } else {
      await executeAsGM("setPostingDetails", {
        locationUuid: this.actor.uuid,
        postingId: posting.id,
        value,
        requestUserId: game.user.id,
      });
    }
  }

  static async #onRecruit(_event, target) {
    const candidate = this.#candidate(target);
    if (candidate) openRecruitDialog(this.actor, candidate.id);
  }

  /** Assemble available troops + an officer into one group. */
  static async #onHireGroup() {
    await openHireGroupDialog(this.actor);
  }

  /**
   * Dropping an actor: WHERE it lands decides what it means. On the
   * recruitment tab a dropped NPC is somebody the party can hire; anywhere else
   * it is somebody who is HERE (an occupant). Dropping a LOCATION re-parents it
   * (nesting), through the cycle guard.
   * See docs/location/DECISIONS.md, "A dropped actor means what the tab it lands on says".
   */
  async _onDropActor(event, actor) {
    if (!actor) return;
    if (actor.uuid === this.actor.uuid) return;

    // A domain stands above a place: the hold is made from the domain's sheet.
    if (acksExtras.domains?.isDomain?.(actor)) {
      ui.notifications.warn(game.i18n.format(`${LANG_PREFIX}.place.domainDropped`, { name: actor.name }));
      return;
    }

    // A LOCATION dropped on a location is nesting, whichever tab it lands on.
    // Narrower than `isPlace`: a non-location provider dropped here is an
    // occupant, not a sub-place.
    if (places.isLocation(actor)) {
      if (!actor.isOwner || !this.actor.isOwner) return;
      await places.setParent(actor, this.actor.uuid);
      this.render();
      return;
    }

    const tab = event?.target?.closest?.(".tab")?.dataset?.tab ?? this.tabGroups.primary;
    if (tab === "recruitment" && this.actor.system.hasMarket) {
      // Offering an actor for hire is a step toward handing it to an employer
      // (`hireExistingActor` rewrites its ownership), so the seat owns it too.
      if (!actor.isOwner || !this.actor.isOwner) return;
      const existing = this.actor.system.specialHires.find(
        (s) => s.actorUuid === actor.uuid && s.status === "available"
      );
      if (existing) {
        ui.notifications.info(game.i18n.format("ACKS-HENCHMEN.special.already", { name: actor.name }));
        return;
      }
      // The row records who placed it: the Judge, or a player who owns both.
      const entry = await addSpecialHire(this.actor, actor, { origin: game.user.isGM ? "gm" : "owner" });
      if (!entry) ui.notifications.warn(game.i18n.localize("ACKS-LIB.socket.noGm"));
      else ui.notifications.info(game.i18n.format("ACKS-HENCHMEN.special.added", { name: actor.name }));
      return;
    }

    // Anywhere else: this actor is here. Ownership is recorded so a player's
    // own occupant stays visible to them on a GM-hidden roster.
    if (!this.actor.isOwner) return;
    const added = await places.addOccupant(this.actor, actor, {
      ownerUuid: game.user.isGM ? "" : (game.user.character?.uuid ?? ""),
    });
    if (added) ui.notifications.info(game.i18n.format(`${LANG_PREFIX}.place.occupantAdded`, { name: actor.name }));
    this.render();
  }

  /**
   * Core's `_onDropDocument` has cases for ActiveEffect, Actor, Item and
   * Folder only; this adds the Scene case.
   * @override
   */
  async _onDropDocument(event, document) {
    if (document?.documentName === "Scene") return (await this._onDropScene(event, document)) ?? null;
    return super._onDropDocument(event, document);
  }

  /** Dropping a SCENE on a place links the map to it, through `linkScene`, which refuses a seat that does not own every end it writes, writes both and lets the old ones go. */
  async _onDropScene(_event, scene) {
    if (!scene) return;
    if (!(await linkScene(scene, this.actor))) return;
    ui.notifications.info(game.i18n.format(`${LANG_PREFIX}.place.sceneLinked`, { name: scene.name }));
    this.render();
  }

  #specialHire(target) {
    const id = target.closest("[data-special-id]")?.dataset.specialId;
    return (this.actor.system.specialHires ?? []).find((s) => s.id === id);
  }

  static async #onRecruitSpecial(_event, target) {
    const entry = this.#specialHire(target);
    if (entry) openRecruitSpecial(this.actor, entry.id);
  }

  static async #onRemoveSpecial(_event, target) {
    const entry = this.#specialHire(target);
    if (!entry) return;
    await writePlaceList(this.actor, "removeSpecial", { id: entry.id });
  }

  /** GM: set/clear a decision time limit (in days from now; 0 = none). */
  static async #onSetSpecialLimit(_event, target) {
    const entry = this.#specialHire(target);
    if (!entry) return;
    const days = await foundry.applications.api.DialogV2.prompt({
      classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
      window: { title: game.i18n.format("ACKS-HENCHMEN.special.limitTitle", { name: entry.name }) },
      content: `<input type="number" name="days" min="0" step="1" placeholder="${game.i18n.localize("ACKS-HENCHMEN.special.limitPlaceholder")}" />`,
      ok: { callback: (_e, button) => button.form.elements.days.value },
    }).catch(() => null);
    if (days === null) return;
    const n = Math.max(0, Number(days) || 0);
    await writePlaceList(this.actor, "patchSpecial", { id: entry.id, changes: { expiresTime: n > 0 ? now() + n * SECONDS_PER_DAY : 0 } });
  }

  static async #onRemoveCandidate(_event, target) {
    const candidate = this.#candidate(target);
    if (!candidate) return;
    await writePlaceList(this.actor, "removeCandidate", { id: candidate.id });
  }

  static async #onAddSlander() {
    await writePlaceList(this.actor, "addRow", { list: "slander" });
    Hooks.callAll(HOOKS.SLANDER_CHANGED, { location: this.actor });
  }

  static async #onRemoveSlander(_event, target) {
    const id = target.closest("[data-row-id]")?.dataset.rowId;
    await writePlaceList(this.actor, "removeRow", { list: "slander", id });
    Hooks.callAll(HOOKS.SLANDER_CHANGED, { location: this.actor });
  }

  /** Adds a demographics row on the first imported culture; the culture is left for the Judge to pick when none is imported. */
  static async #onAddDemographic() {
    const [firstCulture = ""] = Object.keys(optTable("people", "cultures")?.list ?? {});
    await writePlaceList(this.actor, "addRow", { list: "demographics", row: { culture: firstCulture } });
  }

  static async #onRemoveDemographic(_event, target) {
    const id = target.closest("[data-row-id]")?.dataset.rowId;
    await writePlaceList(this.actor, "removeRow", { list: "demographics", id });
  }

  /** A blank rarity row: the class is typed, the tier picked. */
  static async #onAddRarityOverride() {
    await writePlaceList(this.actor, "addRow", { list: "rarityOverrides" });
  }

  static async #onRemoveRarityOverride(_event, target) {
    const id = target.closest("[data-row-id]")?.dataset.rowId;
    await writePlaceList(this.actor, "removeRow", { list: "rarityOverrides", id });
  }

  /** A new blocked-class row, on the first offerable class no row names yet. */
  static async #onAddBlockedClass() {
    const rows = [...(this.actor.system.market?.blockedClasses ?? [])];
    const free = offerableClasses(this.actor.system.market?.classRarityTableId || "default").find((c) => !rows.includes(c));
    if (!free) return;
    await writePlaceList(this.actor, "addBlocked", { value: free });
  }

  static async #onRemoveBlockedClass(_event, target) {
    const value = target.closest("[data-blocked-value]")?.dataset.blockedValue;
    await writePlaceList(this.actor, "removeBlocked", { value });
  }

  /** Drop a RollTable on the demographics block → set the culture mix. */
  async #onDropDemographics(event) {
    // Without this the drop bubbles to the sheet root, where ActorSheetV2's own
    // DragDrop would treat it as a document drop on the actor.
    event.stopPropagation();
    const dropData = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    if (dropData?.type !== "RollTable") return;
    const table = await fromUuid(dropData.uuid).catch(() => null);
    if (!table) return;
    const cultures = optTable("people", "cultures")?.list ?? {};
    const byLabel = Object.fromEntries(
      Object.entries(cultures).map(([id, c]) => [String(c.label ?? id).toLowerCase(), id])
    );
    const demographics = [];
    const unknown = [];
    for (const r of table.results) {
      const text = String(r.description ?? r.text ?? "").trim();
      const key = text.toLowerCase();
      const culture = cultures[key] ? key : byLabel[key];
      const [min, max] = r.range ?? [];
      const weight = Number(r.weight) || (Number.isFinite(min) && Number.isFinite(max) ? max - min + 1 : 1);
      if (!culture) {
        unknown.push(text);
        continue;
      }
      demographics.push({ culture, weight });
    }
    if (!demographics.length) {
      ui.notifications.warn(game.i18n.format("ACKS-HENCHMEN.location.mixNoCultures", { name: table.name }));
      return;
    }
    await writePlaceList(this.actor, "setRows", { list: "demographics", rows: demographics });
    ui.notifications.info(
      game.i18n.format("ACKS-HENCHMEN.location.mixApplied", { name: table.name, n: demographics.length }) +
        (unknown.length ? " " + game.i18n.format("ACKS-HENCHMEN.location.mixUnknown", { list: unknown.join(", ") }) : "")
    );
  }

  /** Export the current culture mix as a prefilled world RollTable. */
  static async #onExportDemographics() {
    if (!RollTable.canUserCreate(game.user)) return;
    const cultures = optTable("people", "cultures")?.list ?? {};
    const demographics = (this.actor.system.demographics ?? []).map((d) => d.toObject?.() ?? d);
    const rows = demographics.length
      ? demographics
      : Object.keys(cultures).map((id) => ({ culture: id, weight: 1 }));
    let at = 0;
    const results = rows.map((d) => {
      const w = Math.max(1, Number(d.weight) || 1);
      const range = [at + 1, at + w];
      at += w;
      return { text: cultures[d.culture]?.label ?? d.culture, weight: w, range };
    });
    const table = await RollTable.create({
      name: game.i18n.format("ACKS-HENCHMEN.location.mixTableName", { name: this.actor.name }),
      formula: `1d${Math.max(1, at)}`,
      description: game.i18n.localize("ACKS-HENCHMEN.location.mixTableHint"),
      results,
    });
    ui.notifications.info(game.i18n.format("ACKS-HENCHMEN.location.mixExported", { name: table.name }));
    table.sheet.render(true);
  }

  /* ====================================================================== */
  /*  Contents tab — nesting, occupancy, stacking, and the map.             */
  /* ====================================================================== */

  /** Open a sub-place, a parent, or a stored container. */
  static async #onOpenPlace(_event, target) {
    const uuid = target.closest("[data-place-uuid]")?.dataset.placeUuid;
    if (!uuid) return;
    const doc = await fromUuid(uuid).catch(() => null);
    doc?.sheet?.render(true);
  }

  /** A gate's Enter control: the market's sheet, on its Ventures tab, where entry is charged. */
  static async #onEnterAtGate(_event, target) {
    const uuid = target.dataset.marketUuid;
    const market = uuid ? await fromUuid(uuid).catch(() => null) : null;
    const sheet = market?.sheet;
    if (!sheet?.isVisible) return;
    await sheet.render({ force: true });
    sheet.changeTab("ventures", "primary", { force: true });
  }

  /** Open the Influence window for a character the viewer chooses, with this place's slander held as a row. */
  static async #onInfluenceHere() {
    const speaker = await pickEmployer(null, { title: game.i18n.localize("ACKS-HENCHMEN.influence.pickSpeaker") });
    if (!speaker) {
      ui.notifications.warn(game.i18n.localize("ACKS-HENCHMEN.influence.noSpeaker"));
      return;
    }
    openInfluenceFor(speaker, this.actor);
  }

  /** Lift a sub-place out to the root — the undo for a wrong drop. */
  static async #onDetachPlace(_event, target) {
    if (!this.isEditable) return;
    const uuid = target.closest("[data-place-uuid]")?.dataset.placeUuid;
    const child = uuid ? await fromUuid(uuid).catch(() => null) : null;
    if (child) await places.setParent(child, null);
    this.render();
  }

  /** Make a new place inside this one — the ordinary way to build a hierarchy. */
  static async #onAddChildPlace() {
    if (!this.isEditable || !Actor.canUserCreate(game.user)) return;
    const name = await foundry.applications.api.DialogV2.prompt({
      classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
      window: { title: loc("place.newChildTitle") },
      content: `<input type="text" name="name" value="${game.i18n.localize(`${LANG_PREFIX}.place.newChildDefault`)}" />`,
      ok: { callback: (_e, button) => button.form.elements.name.value },
    }).catch(() => null);
    if (!name) return;
    const child = await Actor.create({
      name,
      type: LOCATION_TYPE,
      img: "icons/svg/house.svg",
      // Inherits the parent's ownership.
      ownership: this.actor.toObject().ownership,
      system: { parentUuid: this.actor.uuid },
    });
    child?.sheet?.render(true);
    this.render();
  }

  static async #onRemoveOccupant(_event, target) {
    const uuid = target.closest("[data-occupant-uuid]")?.dataset.occupantUuid;
    if (uuid) await places.removeOccupant(this.actor, uuid);
    this.render();
  }

  /**
   * Promote a DERIVED row (someone standing on the linked scene) into a stored
   * one. Only on request: a party crossing a map does not take up residence in
   * it.
   */
  static async #onKeepOccupant(_event, target) {
    const uuid = target.closest("[data-occupant-uuid]")?.dataset.occupantUuid;
    const actor = uuid ? await fromUuid(uuid).catch(() => null) : null;
    if (actor) await places.addOccupant(this.actor, actor.actor ?? actor);
    this.render();
  }

  static async #onToggleOccupantHidden(_event, target) {
    if (!game.user.isGM) return;
    const uuid = target.closest("[data-occupant-uuid]")?.dataset.occupantUuid;
    const rows = (this.actor.system.roster ?? []).map((r) => r.toObject?.() ?? r);
    const row = rows.find((r) => r.uuid === uuid);
    if (!row) return;
    row.hidden = !row.hidden;
    await this.actor.update({ "system.roster": rows });
  }

  /** One prompt, shared by both note editors. Empty clears the note. */
  async #promptNote(current, title) {
    return foundry.applications.api.DialogV2.prompt({
      window: { title },
      classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
      content: `<div class="form-group"><textarea name="note" rows="4">${foundry.utils.escapeHTML(current ?? "")}</textarea></div>`,
      ok: { callback: (_e, button) => button.form.elements.note.value.trim() },
    }).catch(() => null);
  }

  /**
   * Why this garrison is billeted here. Stored rows only — a derived
   * scene-token row is a live observation with nowhere to keep one.
   */
  static async #onEditOccupantNote(_event, target) {
    if (!this.isEditable) return;
    const uuid = target.closest("[data-occupant-uuid]")?.dataset.occupantUuid;
    const rows = (this.actor.system.roster ?? []).map((r) => r.toObject?.() ?? r);
    const row = rows.find((r) => r.uuid === uuid);
    if (!row) return;
    const note = await this.#promptNote(row.notes, loc("place.noteTitle", { name: row.name ?? "" }));
    if (note === null) return;
    row.notes = note;
    await this.actor.update({ "system.roster": rows });
    this.render();
  }

  /** Edit a special hire's note. */
  static async #onEditSpecialNote(_event, target) {
    if (!this.isEditable) return;
    const id = target.closest("[data-special-id]")?.dataset.specialId;
    const row = (this.actor.system.specialHires ?? []).find((r) => r.id === id);
    if (!row) return;
    const note = await this.#promptNote(row.notes, loc("place.noteTitle", { name: row.name ?? "" }));
    if (note === null) return;
    // The prompt awaited, so the list is read afresh inside the market's write chain.
    await writePlaceList(this.actor, "patchSpecial", { id, changes: { notes: note } });
    this.render();
  }

  /** Split one instance out of a stacked place (eight bays → seven + one). */
  static async #onSplitStack() {
    if (!this.isEditable || !Actor.canUserCreate(game.user)) return;
    const made = await places.splitPlace(this.actor, 1);
    if (made) {
      ui.notifications.info(game.i18n.format(`${LANG_PREFIX}.place.split`, { name: made.name }));
      made.sheet?.render(true);
    }
    this.render();
  }

  /** Show the place's map: the world Scene a tag names (`data-scene-id`), else the scene its link resolves. */
  static async #onOpenScene(_event, target) {
    const id = target?.dataset?.sceneId;
    const scene = id ? game.scenes.get(id) : await fromUuid(this.actor.system.sceneUuid).catch(() => null);
    scene?.view?.();
  }

  /** The map a book's Adventure lists for a place (`importer.placeMap`), or null; the importer is read through its api. */
  static async #shelfMap(actor) {
    try {
      return (await acksExtras.importer?.placeMap?.(actor)) ?? null;
    } catch (err) {
      console.warn(`${MODULE_ID} | no shelf map read for ${actor.name}`, err);
      return null;
    }
  }

  /** Whether the map tag's take-out is under way: the tag is drawn disabled meanwhile. */
  #takingOut = false;

  /** Take this place's map out of its book's Adventure into the world, open it, and draw the sheet again. */
  static async #onTakeOutMap() {
    if (this.#takingOut || !game.user.isGM) return;
    this.#takingOut = true;
    try {
      const map = await LocationSheet.#shelfMap(this.actor);
      if (!map) return;
      await this.render();
      if (!map.worldId) await acksExtras.importer.takeOutMaps(map.book, [map.sceneId], { say: true });
      const now = await LocationSheet.#shelfMap(this.actor);
      game.scenes.get(now?.worldId ?? map.worldId ?? map.sceneId)?.view?.();
    } finally {
      this.#takingOut = false;
      this.render();
    }
  }

  /**
   * What a roster row reads of the map in view: its stacks as lines, how many of them are out and
   * down (the tags on a group's own row), and the scene a person's token stands on.
   */
  static #placedView(view) {
    if (!view) return { stacks: [], tagOut: "", tagDown: "", tagPerson: "" };
    const here = view.stacks.reduce((n, s) => n + s.here, 0);
    const down = view.stacks.reduce((n, s) => n + s.down, 0);
    const say = (key, data) => game.i18n.format(`${LANG_PREFIX}.out.${key}`, data);
    return {
      stacks: view.stacks.map((s) => ({ label: s.label, words: stackWords(s, { short: true }) })),
      tagOut: here ? say("tagOut", { n: here }) : "",
      tagDown: down ? say("tagDown", { n: down }) : "",
      tagPerson: view.onScene ? say("tagPerson") : "",
      tagPersonTip: view.onScene ? say("onScene", { scene: view.onScene }) : "",
    };
  }

  /** Open the occupants window for this place on the map in view. */
  static #onOpenOccupants() {
    openOccupants(this.actor, game.scenes.viewed ?? null);
  }

  /** Take this place's occupants off the map in view; what the window's Recall does. */
  static async #onRecallOccupants() {
    await recallOccupants(this.actor, { scene: game.scenes.viewed ?? null });
    this.render();
  }

  /** Roll this lair's encounter on the wilderness line; a refusal that has words is said on the sheet and the group opens from its row. */
  static async #onRollLair() {
    const result = await rollLair(this.actor);
    if (!result.ok && result.text) ui.notifications.warn(result.text);
    this.render();
  }

  /** Break the scene link from the place side. The scene's flag is authoritative,
   *  so BOTH ends are cleared: through `unlinkScene` where the mirror's scene
   *  resolves (it refuses a seat that does not own it and the place it names),
   *  and by the place's own mirror alone where it does not. */
  static async #onUnlinkScene() {
    if (!this.isEditable) return;
    const scene = await fromUuid(this.actor.system.sceneUuid).catch(() => null);
    if (scene && !(await unlinkScene(scene))) return;
    if (this.actor.system.sceneUuid) await this.actor.update({ "system.sceneUuid": "" });
    this.render();
  }

  /* ---------------------------- the market gate ------------------------- */

  /**
   * Give this place a market: one write of a fully-defaulted `system.market`
   * subtree (null on a place without one).
   */
  static async #onAddMarket() {
    if (!this.isEditable || this.actor.system.hasMarket) return;
    await this.actor.update({ "system.market": emptyMarket() });
    this.tabGroups.primary = "recruitment";
    this.render();
  }

  /**
   * Take the market away, after a confirm that tallies what is discarded:
   * every posting, candidate, slander entry and fee ledger line. Hired people
   * are real actors and are untouched.
   */
  static async #onRemoveMarket() {
    if (!this.isEditable || !this.actor.system.hasMarket) return;
    const sys = this.actor.system;
    // The slander is the Judge's record: it goes with the market, and only a
    // Judge's confirm counts it.
    const tally = [
      { n: sys.postings.length, key: "postings" },
      { n: sys.candidates.length, key: "candidates" },
      { n: sys.specialHires.length, key: "specialHires" },
      ...(game.user.isGM ? [{ n: sys.slander.length, key: "slander" }] : []),
    ].filter((row) => row.n > 0);
    const detail = tally.length
      ? `<ul>${tally.map((row) => `<li>${row.n} × ${game.i18n.localize(`${LANG_PREFIX}.place.discard.${row.key}`)}</li>`).join("")}</ul>`
      : `<p>${game.i18n.localize(`${LANG_PREFIX}.place.discardNothing`)}</p>`;
    const ok = await foundry.applications.api.DialogV2.confirm({
      classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
      window: { title: game.i18n.format(`${LANG_PREFIX}.place.removeMarketTitle`, { name: this.actor.name }) },
      content: `<p>${game.i18n.localize(`${LANG_PREFIX}.place.removeMarketWarn`)}</p>${detail}`,
    }).catch(() => false);
    if (!ok) return;
    await this.actor.update({ "system.market": null });
    this.tabGroups.primary = "contents";
    this.render();
  }

  /* ====================================================================== */
  /*  Storage tab — what is KEPT here, as opposed to who is hired here.      */
  /* ====================================================================== */

  /** Goods grouped by whose they are, plus what this user may do with them. */
  async #prepareStorage(context) {
    const api = storage();
    const actor = this.actor;
    // Enriched for display only; the raw text is what the notes editor edits.
    context.notesHTML = await enrichFor(actor, actor.system.notes);
    // The Judge's private record: a player's context never carries the text.
    context.gmNotesHTML = game.user.isGM ? await enrichFor(actor, actor.system.gmNotes) : "";
    context.vaultOwner = api.resolveActorSync(api.vaultOwnerUuid(actor))?.name ?? null;
    // A place holds goods only once storage is on; until then the tab offers
    // the switch and no deposit.
    context.holdsGoods = api.isProvider(actor);
    // The deposit button needs a character this user could stash FROM, and a
    // ground pile takes no deposit from anyone.
    context.canDeposit =
      context.holdsGoods &&
      !places.isGroundPile(actor) &&
      game.actors.some((a) => a.type === ACTOR_TYPE.character && a.isOwner);
    // Paying the house moves coin, which is not goods the place must be set to
    // hold: it needs a character this user could pay from, and a place that is
    // not a pile on the ground nor a row on a compendium shelf, whose coin
    // would leave the world.
    context.canPay = !places.isGroundPile(actor) && !actor.pack && game.actors.some((a) => a.type === ACTOR_TYPE.character && a.isOwner);

    const HOUSE = acksExtras.lib?.money?.HOUSE_OWNER;
    const groups = [];
    for (const bucket of api.storesByOwner(actor).values()) {
      const isHouse = HOUSE && bucket.ownerUuid === HOUSE;
      const owner = isHouse ? null : api.resolveActorSync(bucket.ownerUuid);
      // The house bucket is the place's OWN till and stock: the place's owner
      // takes freely; any other seat takes only rows marked retrievable, a
      // spoil row included.
      const canTakeGroup = isHouse ? this.isEditable : game.user.isGM || !!owner?.isOwner;
      groups.push({
        ownerUuid: bucket.ownerUuid,
        // A deleted owner keeps their stored name; the storage manager reassigns it.
        name: isHouse ? loc("storage.house") : owner?.name || bucket.ownerName || loc("storage.unattributed"),
        dangling: !isHouse && !owner,
        isHouse,
        houseControls: isHouse && this.isEditable,
        canTake: canTakeGroup,
        coinGC: api.coinTotalGC(bucket.items),
        // The figure's parts, named with the counts held, set at render.
        coinTip: coinParts(bucket.items).map((p) => loc("storage.coinPart", p)).join(" · "),
        rows: bucket.items.map((item) => {
          const sFlag = item.flags?.[MODULE_ID]?.storage ?? {};
          const spoil = !!item.flags?.[MODULE_ID]?.spoil;
          const retrievable = !!sFlag.retrievable;
          const { stack, countTip } = countView(item);
          return {
            id: item._id,
            name: item.name,
            img: item.img,
            type: item.type,
            quantity: api.quantityOf(item)?.value ?? null,
            // The count draws on `stack`; the take-how-many field on `stackable`.
            stack,
            countTip,
            stackable: api.offersCount(item),
            spoil,
            retrievable,
            canTake: canTakeGroup || (isHouse && retrievable),
          };
        }),
      });
    }
    groups.sort((a, b) => a.name.localeCompare(b.name));
    context.groups = groups;
    context.storageEmpty = !groups.length;
  }

  /** The character this user is taking goods back to. */
  #claimant(ownerUuid) {
    // House goods belong to the PLACE: whoever takes them takes them home —
    // the user's own character, or any character a GM owns.
    if (ownerUuid === acksExtras.lib?.money?.HOUSE_OWNER) {
      return game.user.character ?? game.actors.find((a) => a.type === ACTOR_TYPE.character && a.isOwner) ?? null;
    }
    const owner = storage().resolveActorSync(ownerUuid);
    if (owner?.isOwner) return owner;
    if (!game.user.isGM) return null;
    // A GM claiming for a deleted owner has nowhere to send the goods; the
    // manager's reassign is the cure.
    return owner ?? null;
  }

  #rowContext(target) {
    const row = target.closest("[data-item-id]");
    const group = target.closest("[data-owner-uuid]");
    return { itemId: row?.dataset.itemId ?? null, ownerUuid: group?.dataset.ownerUuid ?? "" };
  }

  /** A seat that does not own the place may take a house row only once its
   * owner marks it retrievable (a spoil row included). UI rule, like the rest
   * of the storage surface — the manager outranks it. */
  #houseRowBlocked(itemId, ownerUuid) {
    if (this.actor.isOwner || ownerUuid !== acksExtras.lib?.money?.HOUSE_OWNER) return false;
    const item = this.actor.items.get(itemId);
    return !item?.flags?.[MODULE_ID]?.storage?.retrievable;
  }

  static async #onRetrieveRow(_event, target) {
    const { itemId, ownerUuid } = this.#rowContext(target);
    const owner = this.#claimant(ownerUuid);
    if (!itemId) return;
    if (this.#houseRowBlocked(itemId, ownerUuid)) return;
    if (!owner) {
      ui.notifications.warn(loc("storage.noClaimant"));
      return;
    }
    // A pick survives the sheet's redraws, so a typed amount is read from the
    // control and spent once the retrieval has taken it.
    const row = target.closest(".acks-location-row");
    const pick = `qty-${itemId}`;
    const input = row?.querySelector(`input[data-pick="${pick}"]`);
    const quantity = input?.value === "" || input == null ? null : Number(input.value);
    spendPicks(row, [pick]);
    await storage().retrieve(this.actor, owner, [{ id: itemId, quantity }]);
    this.render();
  }

  static async #onRetrieveAll(_event, target) {
    const ownerUuid = target.closest("[data-owner-uuid]")?.dataset.ownerUuid ?? "";
    const owner = this.#claimant(ownerUuid);
    if (!owner) {
      ui.notifications.warn(loc("storage.noClaimant"));
      return;
    }
    const spec = storage()
      .storedItems(this.actor, { ownerUuid })
      .filter((i) => !this.#houseRowBlocked(i.id, ownerUuid))
      .map((i) => ({ id: i.id }));
    if (!spec.length) return;
    await storage().retrieve(this.actor, owner, spec);
    this.render();
  }

  /** Mark or unmark a house row as retrievable by a seat that does not own the place; writing the row's flag needs the place's owner. */
  static async #onHouseRetrievable(_event, target) {
    if (!this.actor.isOwner) return;
    const { itemId } = this.#rowContext(target);
    const item = this.actor.items.get(itemId);
    if (!item) return;
    const flag = item.getFlag(MODULE_ID, "storage") ?? {};
    await item.setFlag(MODULE_ID, "storage", { ...flag, retrievable: !flag.retrievable });
    this.render();
  }

  static async #onDepositHere() {
    const mine = game.actors.filter((a) => a.type === ACTOR_TYPE.character && a.isOwner);
    if (!mine.length) {
      ui.notifications.warn(loc("storage.noCharacter"));
      return;
    }
    await openStashDialog(mine, this.actor);
    this.render();
  }

  /** Pay the place coin out of a character this user owns: the stash picker in pay mode. */
  static async #onPayHouse() {
    const mine = game.actors.filter((a) => a.type === ACTOR_TYPE.character && a.isOwner);
    if (!mine.length) {
      ui.notifications.warn(loc("storage.pay.noCharacter"));
      return;
    }
    await openStashDialog(mine, this.actor, { mode: "pay" });
    this.render();
  }

  static async #onOpenManager() {
    const { openStorageManager } = await import("./storage-manager.mjs");
    openStorageManager(this.actor);
  }

  /** Let this place hold goods; `setProvider` asks for the place's owner too. */
  static async #onHoldGoods() {
    if (!this.actor.isOwner) return;
    await storage().setProvider(this.actor, true);
    this.render();
  }

  static async #onOpenOwner(_event, target) {
    const uuid = target.closest("[data-owner-uuid]")?.dataset.ownerUuid;
    storage().resolveActorSync(uuid)?.sheet?.render(true);
  }

  /**
   * Dropping an item from another actor STORES it here — a real move; core's
   * drop handler only creates on the target, so this path never falls through
   * to it. The place's owner's drop turns storage on first; a drop on a place that
   * holds none and is not the owner's is refused by `stash`.
   */
  async _onDropItem(event, item) {
    // On the Things here tab an Item some kind of thing accepts is a thing of this place; goods are the sheet's own.
    if (await takeThingDrop(this, event, item)) return null;
    const source = item?.parent;
    if (this.actor.isOwner && !storage().isProvider(this.actor) && source?.uuid !== this.actor.uuid) {
      await storage().setProvider(this.actor, true);
    }
    if (!source || source.documentName !== "Actor") {
      // A compendium or sidebar item belongs to nobody, so it files under the
      // house. `stockProvider` stamps it (`storedItems` lists only flagged
      // rows) and folds a stack into the house's own.
      if (!this.actor.isOwner) {
        ui.notifications.warn(loc("storage.dropNeedsOwner"));
        return null;
      }
      // The variations the item holds are documents beside it: they are filed with it, concealed ones as they are.
      const held = variationDataOf(item);
      await storage().stockProvider(this.actor, withVariations(droppedGoods(item), held), {
        keepId: held.length > 0,
        ownerUuid: acksExtras.lib.money.HOUSE_OWNER,
        ownerName: loc("storage.house"),
      });
      this.render();
      return null;
    }
    if (source.uuid === this.actor.uuid) return null;
    await storage().stash(source, this.actor, [{ id: item.id }]);
    this.render();
    return null;
  }
}

/** Register the one sheet for the one `location` sub-type. */
export function registerLocationSheet() {
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Actor, MODULE_ID, LocationSheet, {
    types: [LOCATION_TYPE],
    makeDefault: true,
    label: `${LANG_PREFIX}.sheet.location`,
  });
}
