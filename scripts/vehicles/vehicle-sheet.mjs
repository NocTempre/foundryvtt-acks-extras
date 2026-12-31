/* global game, foundry, ui, Actor, fromUuid, fromUuidSync */
/**
 * The vehicle sheet: how fast it is going and what is slowing it, who is
 * aboard, what is in the hold, and where it stands when it is deployed as a
 * place.
 *
 * The picture and name over one tab per question; a warning stands on the page
 * that fixes it, its triangle on that page's tab. Every tab renders
 * inside the one form, so an inactive tab's inputs still submit and switching
 * tabs never drops an edit.
 *
 * The travel tab names its own reductions. A vessel showing far less than her
 * printed speed is either short-handed or hungry, and a Judge should not have
 * to work out which; every factor the derivation applied is listed beside the
 * result.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { VEHICLE_TYPE } from "./constants.mjs";
import { VEHICLE_KINDS, DRAFT_KINDS, CARRIAGE } from "./vehicle-data.mjs";
import { keepUnrenderedFields } from "../lib/sheet-rows.mjs";
import { MISSING_ICON } from "../lib/tab-groups.mjs";
import { stowedMastFeet, seaSpeeds, landSpeed, draftEquivalent, masterMarinerRank, WIND, TERRAIN, VOYAGES_DOC } from "./vehicle-speed.mjs";
import { citeOf } from "../lib/tables.mjs";
import { sourceBookOf, sourcePageOf } from "../lib/source-stamp.mjs";
import { isSinking, hullValue, speedFactor, repairPlan, sinkFormula } from "./vessel-damage.mjs";
import { SINKING_FLAG, SEA_FLAG, seaChoice, startSinkingClock, throwHazard, throwNavigation, tickSinkingClock } from "./sea-throws.mjs";
import { sailedDay, sailingOptions } from "./sailing-view.mjs";
import { complementMeans, COMPLEMENT_MEANS } from "./berths.mjs";
import { COVER_KINDS, COVER_SIDES, coverFieldsOf, coverSides, printedCover } from "./aboard.mjs";
import { holdFrom } from "./hold.mjs";
import { deploymentOf, deploySite, deployVehicle, strikeVehicle } from "./deploy.mjs";
import { borneWeight6, load6 } from "../lib/capacity.mjs";
import { attach, detach } from "../lib/attachment.mjs";
import { handOver, storesByOwner, storageFlagOf, quantityOf, offersCount } from "../lib/storage.mjs";
import { isProvider } from "../lib/storage-read.mjs";
import { parentUuidOf, placeIndex, placePath, setParent } from "../lib/place.mjs";
import { isLocation } from "../lib/place-kind.mjs";
import { occupantsOf, draftPullOf, derivedSkills } from "./occupants.mjs";
import { ENGINE_CREW, isEngine } from "./engine.mjs";
import { engineView } from "./engine-view.mjs";
import { stationsFor, effectiveCrewRoles, keyCrewRows } from "./stations.mjs";
import { routeActorDrop } from "./drop-dialog.mjs";
import { fractionLabel } from "../lib/util.mjs";
import { confirmDelete } from "../lib/confirm-delete.mjs";
import { keyboardTabs } from "../lib/tab-keys.mjs";
import { boardForBestPace, reboardLast } from "./boarding.mjs";
import { explorationSpeedOf, getMemberActor } from "../lib/member-speed.mjs";
import { STONE, encumbering6, isCurrency, stackCountOf } from "../lib/item-model.mjs";
import { deliverDrop, dropBundle, landCoin } from "../lib/bundles.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { expeditionFrom, expeditionTip, TRAVEL_PACE } from "../lib/movement-scales.mjs";
import { enrichFor } from "../lib/secrets.mjs";
import { RulesMixin } from "../lib/rules/rules-mixin.mjs";
import { vehicleSets } from "./rules.mjs";
import { ITEM_FLAG as MARKETS_FLAG } from "../lib/market-item.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { closedOutOfReach } from "../lib/watch-mixin.mjs";
import { rollAction } from "../lib/throw-dialog.mjs";
import { HAZARD_KINDS, WATERS } from "./navigation.mjs";

const LANG_PREFIX = "ACKS-VEHICLES";
const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;
const TEMPLATES = `modules/${MODULE_ID}/templates/vehicles`;

/** The page a piece of artillery alone has. */
const ENGINE_TAB = Object.freeze({ id: "engine", icon: "fa-solid fa-bullseye" });
/** The pages it does without. */
const CARRIER_TABS = Object.freeze(["travel", "aboard", "crew", "hold"]);

/** The parent select's value for "wherever the party stands when it deploys". */
const SITE_PARENT = "@site";

/**
 * The Seamanship controls of the Travel tab: the waters and the hazard this vessel's sea throws are made in.
 * @param {import("./sea-throws.mjs").Vessel} vessel
 * @returns {{name: string, label: string, hint: string, value: string, choices: Record<string, string>}[]}
 */
function seaFields(vessel) {
  const chosen = seaChoice(vessel);
  return Object.entries({ water: WATERS, hazard: HAZARD_KINDS }).map(([key, options]) => ({
    name: `flags.${MODULE_ID}.${SEA_FLAG}.${key}`,
    label: game.i18n.localize(`${LANG_PREFIX}.sea.${key}`),
    hint: game.i18n.localize(`${LANG_PREFIX}.sea.${key}Field`),
    value: chosen[/** @type {"water"|"hazard"} */ (key)],
    choices: Object.fromEntries(Object.entries(options).map(([value, { label }]) => [value, label])),
  }));
}

export default class VehicleSheet extends RulesMixin(HandlebarsApplicationMixin(ActorSheetV2)) {
  /** The sheet explains the vehicle's land speed, draft and voyage figures: their tables load when it opens, and it writes none of them. */
  static RULE_SETS = [vehicleSets.travel, vehicleSets.sea, vehicleSets.cover, vehicleSets.engine];

  static DEFAULT_OPTIONS = {
    // acks-extras-scroll is the family's scroll contract (lib.css); the tab
    // panels scroll inside it, so it is the backstop rather than the scroller.
    classes: ["acks-ui", "acks", "acks2", "acks-extras", "acks-extras-scroll", "acks-extras-vehicle", "acks-extras-win--board", "acks-extras-win--tall", "acks-extras-least--page"],
    window: { icon: "fa-solid fa-wagon-covered", resizable: true },
    form: { submitOnChange: true, closeOnSubmit: false },
    actions: {
      addRole: VehicleSheet.#addRole,
      removeRole: VehicleSheet.#removeRole,
      addTier: VehicleSheet.#addTier,
      removeTier: VehicleSheet.#removeTier,
      addAnimal: VehicleSheet.#addAnimal,
      removeAnimal: VehicleSheet.#removeAnimal,
      togglePulling: VehicleSheet.#togglePulling,
      disembark: VehicleSheet.#disembark,
      stationChipOpen: VehicleSheet.#openUuid,
      stationChipDetach: VehicleSheet.#disembark,
      boardBest: vehicleSets.both.command(VehicleSheet.#boardBest),
      reboard: VehicleSheet.#reboard,
      openCargo: VehicleSheet.#openCargo,
      unloadCargo: VehicleSheet.#unloadCargo,
      ...vehicleSets.sea.actions({ seaNavigation: rollAction(VehicleSheet.#seaNavigation), seaHazard: rollAction(VehicleSheet.#seaHazard) }),
      sinkStart: vehicleSets.sea.command(VehicleSheet.#sinkStart),
      sinkTick: vehicleSets.sea.command(VehicleSheet.#sinkTick),
      deploy: VehicleSheet.#deploy,
      strike: VehicleSheet.#strike,
      openPlace: VehicleSheet.#openUuid,
      clearJam: VehicleSheet.#clearJam,
      shootEngine: rollAction(VehicleSheet.#shootEngine),
    },
  };

  /**
   * The picture and name, a tab strip, and one part per tab.
   * Each tab's root is its own scroller (`scrollable: [""]`), so a re-render
   * on every submitted field keeps each tab where its reader left it.
   */
  static PARTS = {
    header: { template: `modules/${MODULE_ID}/templates/lib/window-head.hbs` },
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    engine: { template: `${TEMPLATES}/vehicle-tab-engine.hbs`, scrollable: [""] },
    travel: { template: `${TEMPLATES}/vehicle-tab-travel.hbs`, scrollable: [""] },
    aboard: { template: `${TEMPLATES}/vehicle-tab-aboard.hbs`, scrollable: [""] },
    crew: { template: `${TEMPLATES}/vehicle-tab-crew.hbs`, scrollable: ["", ".acks-extras-page__list"] },
    hold: { template: `${TEMPLATES}/vehicle-tab-hold.hbs`, scrollable: ["", ".acks-extras-page__list"] },
    place: { template: `${TEMPLATES}/vehicle-tab-place.hbs`, scrollable: [""] },
    figures: { template: `${TEMPLATES}/vehicle-tab-figures.hbs`, templates: [`${TEMPLATES}/vehicle-engine-figures.hbs`], scrollable: [""] },
    details: { template: `${TEMPLATES}/vehicle-tab-details.hbs`, scrollable: [""] },
  };

  static TABS = {
    primary: {
      tabs: [
        { id: "travel", icon: "fa-solid fa-route" },
        { id: "aboard", icon: "fa-solid fa-user-gear" },
        { id: "crew", icon: "fa-solid fa-user-gear" },
        { id: "hold", icon: "fa-solid fa-boxes-stacked" },
        { id: "place", icon: "fa-solid fa-campground" },
        { id: "figures", icon: "fa-solid fa-sliders" },
        { id: "details", icon: "fa-solid fa-book" },
      ],
      initial: "travel",
      labelPrefix: `${LANG_PREFIX}.tab`,
    },
  };

  /** The wind the Judge is looking at; a view choice, not stored on the boat. */
  #wind = "moderate";
  /** How she is sailed: by day, round the clock, or round the clock at one pace (RR p. 322); a view choice, like the wind. */
  #sailing = "day";

  /** The ground the cart is on — likewise a view choice, not a property of it. */
  #ground = { terrain: "grassland", road: false, raining: false, pavedRoad: false };

  /** How the day is being spent: dedicated travel, a forced march, or an hour here and there. */
  #pace = "dedicated";

  /** Where the next deploy files the vehicle: the site's place, a chosen one, or "" for none. */
  #deployParent = SITE_PARENT;

  /** @override Core's href-less tab anchors take no focus, so each draw puts the tab bar in the keyboard's reach. */
  async _onRender(context, options) {
    await super._onRender(context, options);
    keyboardTabs(this.element);
  }

  /**
   * The tabs of this vehicle: a piece of artillery has its own and no travel, seats or hold,
   * any other vehicle has no artillery tab. The open tab falls back to one that is there.
   * @override
   * @param {string} group
   */
  _prepareTabs(group) {
    const all = /** @type {Record<string, {id: string, active: boolean, cssClass: string}>} */ (super._prepareTabs(group));
    if (!isEngine(this.actor)) return all;
    const own = { ...ENGINE_TAB, group, label: `${LANG_PREFIX}.tab.${ENGINE_TAB.id}`, active: this.tabGroups[group] === ENGINE_TAB.id, cssClass: this.tabGroups[group] === ENGINE_TAB.id ? "active" : "" };
    const tabs = { [ENGINE_TAB.id]: own, ...Object.fromEntries(Object.entries(all).filter(([id]) => !CARRIER_TABS.includes(id))) };
    const [first] = Object.keys(tabs);
    if (first && !tabs[this.tabGroups[group] ?? ""]) {
      this.tabGroups[group] = first;
      for (const tab of Object.values(tabs)) Object.assign(tab, { active: tab.id === first, cssClass: tab.id === first ? "active" : "" });
    }
    return tabs;
  }

  /**
   * @override
   * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
   */
  _canRender(options) {
    return closedOutOfReach(this, options) ? false : super._canRender(options);
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const actor = this.actor;
    const sys = actor.system;
    const isSea = sys.kind === "sea";

    // Everyone aboard, assembled ONCE by the occupants feeder, and the hold
    // computed from it by the one reader boarding, the land tiers and a
    // market's loading all share (hold.mjs).
    const occupants = occupantsOf(actor);
    const hold = holdFrom(sys, { aboardStone: (load6(actor) ?? borneWeight6(actor)) / STONE, occupants });

    // The team's real pull and the effective crew count the ATTACHMENTS the
    // pure arithmetic cannot see, so both are STATED to the derivations. The
    // whole load, riders included, prices a land vehicle's tier.
    const pull = draftPullOf(actor);
    const effRoles = isSea ? effectiveCrewRoles(sys, occupants) : null;
    const speed = isSea
      ? seaSpeeds(sys, { wind: this.#wind, roles: effRoles })
      : landSpeed(sys, hold.used, this.#ground, { pull });
    // The `tablesMissing` reason only says a table is not imported, so this
    // list leaves it out.
    const reasons = (speed.reasons ?? []).filter((r) => r.key !== "tablesMissing").map((r) => ({
      label: game.i18n.localize(`${LANG_PREFIX}.reason.${r.key}`),
      // A hunger rung's figure says where it was read, or the page that prints it.
      tip: r.key === "underfed" || r.key === "starving" ? voyagesCite("hunger") : "",
      // A factor reads better as the fraction the book prints than as 0.667.
      factor: r.factor != null ? fractionLabel(r.factor) : null,
      over: r.over,
    }));
    const stations = this.#stationView(stationsFor(sys, occupants, { pull }));
    const hull = isSea ? hullState(sys, effRoles) : null;
    const place = this.#placeView();

    const short = Boolean(stations.some((station) => station.short));
    const warned = { hold: Boolean(hold.over), aboard: short, engine: short, travel: Boolean(hull?.sinking) };
    const tabs = /** @type {Record<string, {icon?: string} | undefined>} */ (context.tabs ?? {});
    for (const [id, tab] of Object.entries(tabs)) if (tab && warned[/** @type {keyof typeof warned} */ (id)]) tab.icon = MISSING_ICON;

    return Object.assign(context, {
      actor,
      system: sys,
      isSea,
      isLand: sys.kind === "land",
      engine: engineView(actor, occupants),
      seaThrow: isSea ? seaFields(this.actor) : null,
      sourceLine: { book: sourceBookOf(actor), cite: sourcePageOf(actor) },
      editable: this.isEditable,
      short,
      kinds: Object.entries(VEHICLE_KINDS).map(([value, k]) => ({
        value, label: game.i18n.localize(k.label), selected: value === sys.kind,
      })),
      // How the vehicle is carried; blank reads as pulled, the common case.
      carriages: Object.entries(CARRIAGE).map(([value, c]) => ({
        value, label: game.i18n.localize(c.label), selected: (sys.carriage || "pulled") === value,
      })),
      cover: isSea ? null : coverView(actor),
      hold: {
        ...hold,
        used: hold.used == null ? null : round2(hold.used),
        capacity: round2(hold.capacity),
        free: hold.free == null ? null : round2(hold.free),
        aboardStone: round2(hold.aboardStone),
        passengerStone: round2(hold.passengerStone),
        marineGear: round2(hold.marineGear),
      },
      sinkingClock: actor.getFlag(MODULE_ID, SINKING_FLAG) ?? null,
      speed,
      reasons,
      speedTips: isSea ? seaTips(sys, speed) : { pace: landTip(speed) },
      winds: Object.entries(WIND).map(([value, w]) => ({
        value, label: game.i18n.localize(w.label), selected: value === this.#wind,
      })),
      ground: this.#ground,
      // A wagon's day, in the scale a journey is actually planned in. The
      // terrain multiplier is already inside feetPerTurn, so it is not applied
      // a second time here.
      // Null miles while the expedition figures are not imported; `tip` names
      // the parts and the page they were read from.
      // Null too while the pace itself is unknown (an unweighed body aboard).
      expedition: isSea || speed.feetPerTurn == null ? null : { ...expeditionFrom(speed.feetPerTurn, { pace: this.#pace }), tip: expeditionTip({ pace: this.#pace }) },
      // A vessel's day and the wagon's day run on different clocks, so the
      // two are never shown as the same kind of number.
      voyage: isSea ? sailedDay(sys, { wind: this.#wind, roles: effRoles, sailing: this.#sailing, cite: voyagesCite("day") }) : null,
      sailings: sailingOptions(this.#sailing),
      hull,
      stations,
      skills: this.#skillNotes(),
      // The Seafaring field's ceiling: null until the rank is imported.
      masterRank: masterMarinerRank(),
      paces: Object.entries(TRAVEL_PACE).map(([value, p]) => ({
        value, label: game.i18n.localize(p.label), selected: value === this.#pace,
      })),
      terrains: Object.entries(TERRAIN).map(([value, t]) => ({
        value, label: game.i18n.localize(t.label), selected: value === this.#ground.terrain,
      })),
      // A cart on ground it may not enter without a road is stopped, not slow.
      blockedByGround: !isSea && Boolean(TERRAIN[this.#ground.terrain]?.wheelsNeedRoad) && !this.#ground.road,
      roles: (sys.crew?.roles ?? []).map((r, index) => ({
        ...r, index,
        short: r.motive && r.required > 0 && (effRoles?.[index]?.aboard ?? r.aboard) < r.required,
      })),
      tiers: (sys.speeds?.tiers ?? []).map((t, index) => ({ ...t, index })),
      animals: (sys.team?.animals ?? []).map((a, index) => ({
        ...a, index,
        count: Math.max(1, Number(a.count) || 1),
        kindLabel: game.i18n.localize(`${LANG_PREFIX}.draft.${a.kind}`),
        // What the ROW pulls, which is the whole stack it stands for — null
        // where the registry cannot price that kind, so the sheet can say
        // "unpriced" rather than show a confident nothing.
        pull: draftEquivalent(a.kind) == null
          ? null
          : draftEquivalent(a.kind) * Math.max(1, Number(a.count) || 1),
      })),
      pull,
      cargoRiders: occupants.filter((o) => o.role === "cargo"),
      // What the printed Crew column means here; blank follows the kind.
      meansOptions: Object.entries(COMPLEMENT_MEANS).map(([value, m]) => ({
        value, label: game.i18n.localize(m.label), selected: value === sys.crew?.means,
      })),
      meansAuto: game.i18n.format(`${LANG_PREFIX}.means.auto`, {
        effective: game.i18n.localize(`${LANG_PREFIX}.bucket.${complementMeans(sys)}`),
      }),
      cargo: this.#cargoView(),
      // A team that cannot pull what the vehicle was built for is worth
      // flagging even before a load makes it matter.
      underTeamed: !isSea && sys.team?.required > 0 && pull < sys.team.required,
      draftKinds: Object.keys(DRAFT_KINDS).map((k) => ({
        value: k, label: game.i18n.localize(`${LANG_PREFIX}.draft.${k}`),
      })),
      place,
      descriptionHTML: await enrichFor(actor, sys.description),
    });
  }

  /** Each tab part renders against its own tab record. */
  async _preparePartContext(partId, context, options) {
    context = await super._preparePartContext(partId, context, options);
    if (context.tabs?.[partId]) context.tab = context.tabs[partId];
    return context;
  }

  /**
   * What is actually in the hold. A vehicle is an Actor, so its freight is its
   * own items and their weight already reaches the hold figure through the
   * same sum every carrier uses — this only shows the reader what that figure
   * is made of. Goods stashed for somebody say whose; a market's trade goods
   * say so.
   */
  #cargoView() {
    return this.actor.items.map((it) => ({
      id: it.id,
      name: it.name,
      img: it.img,
      qty: stackCountOf(it) || 1,
      stone: round2(encumbering6(it) / STONE),
      // Only an item that offers a count shows one; a sword in hand does not.
      stacks: offersCount(it),
      ownerName: storageFlagOf(it)?.ownerName || null,
      merchandise: Boolean(it.getFlag(MODULE_ID, MARKETS_FLAG)?.merchandise),
    }));
  }

  /**
   * The Place tab: whether the vehicle stands as a place, what it is filed
   * under, where its marker is, and whose goods are aboard.
   */
  #placeView() {
    const actor = this.actor;
    const record = deploymentOf(actor);
    const provider = isProvider(actor);
    const index = placeIndex();
    const pathOf = (uuid) => placePath(uuid, index).map((n) => n.name).join(" › ");
    const parentUuid = parentUuidOf(actor);
    const site = record ? null : deploySite(actor);
    // A place is filed under a location; a vehicle is never filed inside
    // another vehicle, and nobody sees a location they cannot see.
    const locations = game.actors
      .filter((a) => isLocation(a) && a.testUserPermission(game.user, "LIMITED"))
      .map((a) => ({ value: a.uuid, label: pathOf(a.uuid) || a.name }))
      .sort((a, b) => a.label.localeCompare(b.label));
    const chosen = provider ? (parentUuid ?? "") : this.#deployParent;
    const options = locations.map((o) => ({ ...o, selected: o.value === chosen }));
    const marker = record?.tokenUuid ? fromUuidSync(record.tokenUuid) : null;
    const goods = provider
      ? [...storesByOwner(actor).values()].map((bucket) => ({
          ownerName: bucket.ownerName || game.i18n.localize(`${LANG_PREFIX}.place.nobody`),
          rows: bucket.items.map((i) => ({ name: i.name, qty: quantityOf(i)?.value ?? null })),
        }))
      : [];
    return {
      deployed: Boolean(record),
      provider,
      parentUuid,
      parentName: parentUuid ? pathOf(parentUuid) || (fromUuidSync(parentUuid)?.name ?? "") : "",
      options,
      siteOption: provider
        ? null
        : {
            value: SITE_PARENT,
            label: site?.parent
              ? game.i18n.format(`${LANG_PREFIX}.place.siteParent`, { place: site.parent.name })
              : game.i18n.localize(`${LANG_PREFIX}.place.siteNone`),
            selected: chosen === SITE_PARENT,
          },
      noneSelected: chosen === "",
      markerScene: marker?.parent?.name ?? null,
      markerMissing: Boolean(record?.tokenUuid) && !marker,
      siteScene: site?.scene?.name ?? null,
      goods,
    };
  }

  /**
   * @override — a row's fields the form does not render keep their stored values.
   *
   * The crew, tier and animal rows submit as dotted index paths, and an array
   * field is replaced whole and each row cleaned as a complete value, so a
   * field no input names (a team row's `pulling`) would reset. Core's own cast turns the index keys
   * back into arrays only after this returns.
   */
  _processFormData(event, form, formData) {
    const data = keepUnrenderedFields(super._processFormData(event, form, formData), this.actor._source);
    keyCrewRows(/** @type {{system?: import("./stations.mjs").CrewForm}} */ (data).system);
    return data;
  }

  /**
   * Take a changed field that is one of the sheet's view choices: the wind, how she is sailed, or the wagon's pace.
   * @param {string} name
   * @param {string} value
   * @returns {boolean} whether it was one
   */
  #takesChoice(name, value) {
    if (name === "wind") this.#wind = value;
    else if (name === "sailing") this.#sailing = value;
    else if (name === "pace") this.#pace = value;
    else return false;
    return true;
  }

  /** View choices re-render without touching the document. */
  async _onChangeForm(config, event) {
    const el = event.target;
    // How many of a piece of freight there are. The input carries no `name`,
    // so it never enters the submit path at all: an embedded item's count is
    // not part of the vehicle's own data, and routing it through the form
    // would mean writing it into the actor's system object on its way past.
    if (el?.dataset?.cargoQty !== undefined) {
      const item = this.actor.items.get(el.dataset.itemId);
      const held = item ? quantityOf(item) : null;
      if (held) await item.update({ [held.path]: Math.max(0, Number(el.value) || 0) });
      return this.render();
    }
    // The place it is filed under: written at once where the vehicle already
    // is a place, remembered for the next deploy where it is not. Unnamed like
    // the count above, so it never enters the actor's own submit.
    if (el?.dataset?.placeParent !== undefined) {
      if (isProvider(this.actor)) await setParent(this.actor, el.value || null);
      else this.#deployParent = el.value;
      return this.render();
    }
    if (this.#takesChoice(String(el?.name), String(el?.value))) return this.render();
    // The ground is a view choice too: where the cart is TODAY, not what it is.
    if (el?.name?.startsWith("ground.")) {
      const key = el.name.slice("ground.".length);
      this.#ground = { ...this.#ground, [key]: el.type === "checkbox" ? el.checked : el.value };
      return this.render();
    }
    return super._onChangeForm(config, event);
  }

  /**
   * An item dropped anywhere on the sheet is being loaded. Core's own drop runs
   * (the `dropActorSheetData` hook, then the document), and this is its item
   * case.
   *
   * Freight off an actor is MOVED through the family's one transfer, never
   * copied: loading a cart must not double the party's supplies, and a drop
   * from a sheet this user does not control is refused rather than duplicated.
   * Goods from outside any actor arrive as the stack they are, folding into an
   * identical one already aboard (`deliverDrop`), and a bundle as the goods it
   * lists (`dropBundle`).
   */
  async _onDropItem(_event, item) {
    if (!item || item.parent === this.actor) return null;
    // Coin goes where it goes on every sheet (`landCoin`): moved off an actor
    // like the rest, and from nobody onto the hold's row of its own kind — a
    // copy would be a second purse, at whatever count the shelf's is.
    if (isCurrency(item)) await landCoin(this.actor, item);
    else if (item.parent instanceof Actor) await handOver(item.parent, this.actor, [{ id: item.id }]);
    else if (item.type === ITEM_TYPE.bundle) await dropBundle(this.actor, item);
    else await deliverDrop(this.actor, item);
    this.render();
    return null;
  }

  /**
   * An actor dropped on a station takes that seat, and anywhere else asks which.
   * An animal is bound by uuid, never moved: the horse is still its own actor,
   * and a Judge who deletes the wagon has not deleted the team.
   */
  async _onDropActor(event, doc) {
    if (!doc || doc.documentName !== "Actor") return null;
    // A drop on a SPECIFIC station is unambiguous and attaches directly; a
    // drop anywhere else asks, preselecting the hold or team target so the
    // drop stays one click.
    const seat = event.target?.closest?.("[data-station]")?.dataset.station ?? null;
    const preselect
      = seat
        ?? (isEngine(this.actor) ? ENGINE_CREW : null)
        ?? (event.target?.closest?.(".acks-extras-vehicle-hold")
          ? "passengers"
          : event.target?.closest?.("[data-team]")
            ? "team"
            : null);
    const pick = await routeActorDrop(this.actor, doc, { preselect, auto: Boolean(seat) || isEngine(this.actor) });
    if (!pick) return null;
    const res = await attach(doc, this.actor, pick.role, { station: pick.station, kind: pick.kind });
    if (!res.ok) {
      const key = res.reason === "circular" ? "team.circular" : "team.cantHitch";
      notifyGuidance("warn", game.i18n.format(`${LANG_PREFIX}.${key}`, { name: doc.name }));
      return null;
    }
    this.render();
    return doc;
  }

  /**
   * Station groups resolved for the template: labels localized, chips built,
   * the unnamed stepper named after the field it writes, empty seats counted
   * out, and — at a bench where unproficient hands are worth less than a full
   * one — what the bench is worth (`effective`, stations.mjs), which stays
   * blank where nothing imported could weigh them (`unweighed`).
   */
  #stationView(groups) {
    const editable = this.isEditable;
    return groups.map((g) => {
      const named = g.named.map((o) => {
        const bodies = Math.max(0, o.bodies ?? 1);
        const base
          = g.role === "draft"
            ? game.i18n.localize(`${LANG_PREFIX}.draft.${o.kind}`)
            : g.role === "passenger" || g.role === "cargo"
              ? o.stone == null ? null : `${o.stone} st`
              : o.cargoGear && o.gearStone
                ? `${o.gearStone} st`
                : null;
        return {
          uuid: o.uuid,
          name: o.name,
          img: o.img,
          qual: o.qualified ?? null,
          // A stack says how many it stands for; the sub-line carries it.
          sub: [bodies !== 1 ? `×${bodies}` : null, base].filter(Boolean).join(" · ") || null,
          editable,
          detachTooltip: game.i18n.localize(
            g.role === "draft"
              ? `${LANG_PREFIX}.team.unhitch`
              : g.role === "crew"
                ? `${LANG_PREFIX}.station.relieve`
                : `${LANG_PREFIX}.cargo.disembark`,
          ),
        };
      });
      const effective = g.effective != null ? round2(g.effective) : null;
      return {
        key: g.key,
        label: g.labelText || game.i18n.localize(g.labelKey),
        role: g.role,
        dropStation: g.key,
        short: g.short,
        count:
          g.counts === "pull"
            ? `${g.filled ?? 0}${g.required ? ` / ${g.required}` : ""}`
            : g.required != null
              ? `${g.filled} / ${g.required}`
              : `${g.filled}`,
        named,
        unnamed: g.unnamed,
        stepperName:
          g.stepper
          ?? (g.key === "passengers"
            ? "system.cargo.passengers"
            : g.index !== undefined
              ? `system.crew.roles.${g.index}.aboard`
              : null),
        unnamedNote:
          g.key === "team" && g.unnamed ? game.i18n.localize(`${LANG_PREFIX}.station.abstractRows`) : null,
        empties: Array.from({ length: g.emptySlots ?? 0 }),
        effectiveNote:
          effective != null && g.counts === "people" && effective !== g.filled
            ? game.i18n.format(`${LANG_PREFIX}.station.effective`, { n: effective })
            : null,
        consequence: g.consequenceKey ? game.i18n.localize(g.consequenceKey) : null,
      };
    });
  }

  /**
   * What the NAMED crew supply of the typed skill statements, said beside
   * those fields with provenance. The typed fields stay authoritative — the
   * abstract crew is the common case — so this only tells the Judge what the
   * real people aboard would justify.
   */
  #skillNotes() {
    const d = derivedSkills(this.actor);
    return {
      driving: d.driving.has ? game.i18n.format(`${LANG_PREFIX}.station.drivingFrom`, { name: d.driving.from }) : null,
      seafaring:
        d.seafaring.rank > 0
          ? game.i18n.format(`${LANG_PREFIX}.station.seafaringFrom`, { rank: d.seafaring.rank, name: d.seafaring.from })
          : null,
      charts: d.charts.has ? game.i18n.format(`${LANG_PREFIX}.station.chartsFrom`, { name: d.charts.from }) : null,
    };
  }

  /** Open the document a chip or a place link names. */
  static async #openUuid(_e, target) {
    const doc = await fromUuid(target.dataset.uuid).catch(() => null);
    doc?.sheet?.render(true);
  }

  /** Open a piece of freight's own sheet. */
  static async #openCargo(_e, target) {
    this.actor.items.get(target.dataset.itemId)?.sheet?.render(true);
  }

  /** Take it off the wagon. It is deleted, not dropped on the road. */
  static async #unloadCargo(_e, target) {
    const item = this.actor.items.get(target.dataset.itemId);
    if (!item || !(await confirmDelete({ name: item.name }))) return;
    await item.delete();
    this.render();
  }

  /** Stand the vehicle as a place, filed where the Place tab says. */
  static async #deploy() {
    const parentUuid = this.#deployParent === SITE_PARENT ? undefined : this.#deployParent || null;
    const res = await deployVehicle(this.actor, { parentUuid });
    if (!res.ok && res.reason !== "already") {
      notifyGuidance("warn", game.i18n.localize(`${LANG_PREFIX}.place.refused.${res.reason}`));
    }
    this.#deployParent = SITE_PARENT;
    this.render();
  }

  /** Strike the camp: the marker comes up, and the vehicle is ready to roll. */
  static async #strike() {
    const res = await strikeVehicle(this.actor);
    if (!res.ok && res.reason !== "notDeployed") {
      notifyGuidance("warn", game.i18n.localize(`${LANG_PREFIX}.place.refused.${res.reason}`));
    }
    this.render();
  }

  /** @this {{actor: import("./sea-throws.mjs").Vessel}} */
  static async #seaNavigation(event) {
    await throwNavigation(this.actor, event);
  }

  /** @this {{actor: import("./sea-throws.mjs").Vessel}} */
  static async #seaHazard(event) {
    await throwHazard(this.actor, event);
  }

  static async #sinkStart() {
    await startSinkingClock(this.actor);
    this.render();
  }

  static async #sinkTick() {
    await tickSinkingClock(this.actor);
    this.render();
  }

  /**
   * The engine's jam is cleared: it can shoot again.
   * @this {{actor: {update: (changes: object) => Promise<unknown>}}}
   */
  static async #clearJam() {
    await this.actor.update({ "system.engine.jammed": false });
  }

  /**
   * The engine shoots: a click throws, a right click opens the window first.
   * @this {{actor: Actor.Implementation}}
   * @param {Event} event
   */
  static async #shootEngine(event) {
    const { shootEngine } = await import("../equipment/engine-shot.mjs");
    await shootEngine(this.actor, event);
  }

  static async #addRole() {
    const roles = [...(this.actor.system.crew?.roles ?? []), { key: "", label: "", required: 0, aboard: 0, motive: true }];
    await this.actor.update({ "system.crew.roles": roles });
  }

  static async #removeRole(_e, target) {
    const roles = [...(this.actor.system.crew?.roles ?? [])];
    roles.splice(Number(target.dataset.index), 1);
    await this.actor.update({ "system.crew.roles": roles });
  }

  static async #addTier() {
    const tiers = [...(this.actor.system.speeds?.tiers ?? []), { team: 1, maxLoadStone: 0, feetPerTurn: 0 }];
    await this.actor.update({ "system.speeds.tiers": tiers });
  }

  static async #removeTier(_e, target) {
    const tiers = [...(this.actor.system.speeds?.tiers ?? [])];
    tiers.splice(Number(target.dataset.index), 1);
    await this.actor.update({ "system.speeds.tiers": tiers });
  }

  /**
   * A row of one unnamed animal, of the kind the schema starts at, for the Judge to set.
   * @this {{actor: {system: {team: {animals: object[]}}, update: (changes: object) => Promise<unknown>}}}
   */
  static async #addAnimal() {
    await this.actor.update({ "system.team.animals": [...this.actor.system.team.animals, {}] });
  }

  static async #removeAnimal(_e, target) {
    const animals = [...(this.actor.system.team?.animals ?? [])];
    animals.splice(Number(target.dataset.index), 1);
    await this.actor.update({ "system.team.animals": animals });
  }

  static async #disembark(_e, target) {
    const doc = await fromUuid(target.dataset.uuid).catch(() => null);
    if (doc) await detach(doc);
    this.render();
  }

  /**
   * Load the party for the best pace. The candidates are the members of the
   * formation this vehicle travels with, falling back to every player
   * character — a Judge with no formation set up still gets the one-click
   * load.
   */
  static async #boardBest() {
    const api = game.modules.get(MODULE_ID)?.api?.formation;
    const carrying = api?.formationCarrying?.(this.actor);
    const members = (carrying ? [carrying] : []).flatMap((f) => (f.members ?? []).map((m) => getMemberActor(m)).filter(Boolean));
    const candidates = members.length ? members : game.actors.filter((a) => a.type === "character" && a.hasPlayerOwner);
    await boardForBestPace(this.actor, candidates, { ground: this.#ground, speedOf: explorationSpeedOf });
    this.render();
  }

  static async #reboard() {
    await reboardLast(this.actor);
    this.render();
  }

  static async #togglePulling(_e, target) {
    const animals = [...(this.actor.system.team?.animals ?? [])];
    const i = Number(target.dataset.index);
    if (!animals[i]) return;
    animals[i] = { ...animals[i], pulling: !animals[i].pulling };
    await this.actor.update({ "system.team.animals": animals });
  }
}

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * Where a figure of the voyages document comes from, for its tooltip: the
 * page the import recorded, else the page the module cites for it (a Judge's
 * override, or nothing imported, carries no page of its own).
 */
function voyagesCite(table) {
  return citeOf(VOYAGES_DOC, table) ?? game.i18n.localize(`${LANG_PREFIX}.cite.${table}`);
}

/** @typedef {{key: string, factor?: number | null, appliesTo?: string, missing?: boolean}} SpeedReason a term `seaSpeeds` or `landSpeed` put on a figure */

/** The page of a `voyages` table, the chapter where the import recorded none. */
const seaPage = (/** @type {string} */ table) => citeOf(VOYAGES_DOC, table) ?? game.i18n.localize(`${LANG_PREFIX}.tip.seaChapter`);

/**
 * The options of a select, `picked` marked.
 * @param {Record<string, {label: string}>} rows
 * @param {string | undefined} picked
 */
const choicesOf = (rows, picked) => Object.entries(rows).map(([value, { label }]) => ({ value, label: game.i18n.localize(label), selected: value === picked }));

/**
 * The cover fieldset's lists and the imported figures its blank boxes stand for.
 * @param {{system: unknown}} vehicle
 */
function coverView(vehicle) {
  const cover = coverFieldsOf(vehicle);
  return {
    kinds: choicesOf(COVER_KINDS, cover?.kind),
    sides: choicesOf(COVER_SIDES, cover?.sides),
    sidesAuto: game.i18n.format(`${LANG_PREFIX}.cover.sides.auto`, { effective: game.i18n.localize(COVER_SIDES[coverSides({ kind: cover?.kind })].label) }),
    printed: printedCover(cover),
  };
}

/** One line per term, the words of `ACKS-VEHICLES.tip.*`. */
const tipLine = (/** @type {string} */ key, /** @type {Record<string, unknown>} */ data) => game.i18n.format(`${LANG_PREFIX}.tip.${key}`, data);

/**
 * What each of a vessel's speeds is made of: the figure on the Details tab, then every term `seaSpeeds` put on that figure, with its page.
 * @param {{speeds?: Record<string, number>, mastStowed?: boolean}} sys the vessel's `system`
 * @param {{reasons: SpeedReason[]}} speed
 * @returns {Record<string, string>}
 */
function seaTips(sys, speed) {
  const term = (/** @type {SpeedReason} */ r) => {
    if (r.factor == null) return voyagesCite("hunger");
    const factor = fractionLabel(r.factor);
    const label = game.i18n.localize(`${LANG_PREFIX}.reason.${r.key}`);
    if (r.key === "shortCrew" || r.key === "shortSail") return tipLine("crew", { factor });
    return r.appliesTo
      ? tipLine("wind", { wind: label, factor, cite: seaPage("windStrength") })
      : tipLine("hunger", { state: label, factor, cite: seaPage("hunger") });
  };
  const line = (/** @type {string} */ key, { oar = false, mast = false, wind = true } = {}) => [
    tipLine("details", { figure: sys.speeds?.[key] ?? 0 }),
    mast && sys.mastStowed ? tipLine("mast", { feet: stowedMastFeet() ?? "—", cite: seaPage("mast") }) : "",
    ...speed.reasons
      .filter((r) => !r.missing && (wind || !r.key.startsWith("wind.")) && (!r.appliesTo || r.appliesTo === (oar ? "oar" : "sail")))
      .map(term),
  ].filter(Boolean).join(" · ");
  return {
    oarSprint: line("oarSprint", { oar: true, mast: true }),
    oarCruise: line("oarCruise", { oar: true, mast: true }),
    oarSlow: line("oarSlow", { oar: true }),
    voyageOar: line("voyageOar", { oar: true }),
    sail: line("sail"),
    voyageSail: line("voyageSail"),
    tack: `${line("sail", { wind: false })} · ${tipLine("tack", { cite: seaPage("tacking") })}`,
  };
}

/**
 * What a land vehicle's pace is made of: its load row, then the ground's factors.
 * @param {{feetPerTurn: number | null, tier: {feetPerTurn?: number} | null, reasons: SpeedReason[]}} speed
 * @returns {string}
 */
function landTip(speed) {
  if (speed.feetPerTurn == null) return "";
  if (!speed.tier) return tipLine("stopped", {});
  const ground = speed.reasons.filter((r) => r.factor != null && r.key !== "heavyLoad" && !r.missing);
  return [
    tipLine("tier", { feet: speed.tier.feetPerTurn }),
    ...ground.map((r) => tipLine("reason", { label: game.i18n.localize(`${LANG_PREFIX}.reason.${r.key}`), factor: fractionLabel(r.factor ?? 1) })),
  ].join(" · ");
}

/**
 * A hull, said plainly: how much of her is left, what her damage is costing
 * her, and — the part a Judge needs at exactly one moment — that she is going
 * down, and roughly how long the people aboard have.
 *
 * `roles` are the effective crew rows (`effectiveCrewRoles`): the speed factor
 * weighs a bench by what its hands are worth, and the repair line counts every
 * body aboard, named or not (`heads`), since hauling on a line asks no
 * proficiency. Only a printed fraction of what she took at sea can be put back
 * before a dock.
 */
function hullState(sys, roles) {
  const value = hullValue(sys);
  const max = Number(sys?.shp?.max) || 0;
  // No maximum, or no current value typed yet: nothing to measure a hull by.
  if (max <= 0 || value === null) return null;
  const { factor, worst, crew, hull } = speedFactor(sys, { roles });
  const aboard = (roles ?? sys?.crew?.roles ?? []).reduce((sum, r) => sum + (Number(r.heads ?? r.aboard) || 0), 0);
  const plan = repairPlan(max - value, aboard, { atSea: true });
  return {
    value,
    max,
    pct: Math.max(0, Math.min(100, Math.round((value / max) * 100))),
    sinking: isSinking(sys),
    sinkFormula: sinkFormula(),
    factor,
    factorLabel: fractionLabel(factor),
    // Naming which of the two governs stops a Judge patching the hull to fix a
    // speed the missing rowers were costing all along. The KEY is resolved
    // here rather than assembled in the template, which has no concat helper.
    worst,
    governsKey: `${LANG_PREFIX}.damage.governs.${worst}`,
    crewFactorLabel: fractionLabel(crew),
    hullFactorLabel: fractionLabel(hull),
    damage: max - value,
    repairable: plan.repairable,
    dockOnly: plan.dockOnly,
    repairTurns: Number.isFinite(plan.turns) ? plan.turns : null,
    crewPerPoint: plan.crewPerPoint,
    repairMissing: Boolean(plan.missing),
    handsAboard: aboard,
  };
}

/** This feature owns the sub-type's sheet; registered once, unconditionally. */
export function registerVehicleSheet() {
  foundry.applications.apps.DocumentSheetConfig.registerSheet(Actor, MODULE_ID, VehicleSheet, {
    types: [VEHICLE_TYPE],
    makeDefault: true,
    label: `${LANG_PREFIX}.sheet.vehicle`,
  });
}
