/* global game, canvas, fromUuidSync */
import { defaultPartyShape, isCasualty, isDead, partyTokenShape } from "./formation-model.mjs";
import { appliedEffects } from "../lib/effect-scan.mjs";
import { roundsPerTurn } from "../lib/time-unit.mjs";
import { lightCite, lightControl, lightLevelOf, lightTableFigures, lightTypeOf, magicLights } from "../lib/light.mjs";
import { containedIn } from "../lib/item-model.mjs";
import {
  FORMATION_DOC,
  LIGHT_SOURCES,
  PARTY_TOKEN_SHAPES,
  restDueFor,
  restEnforced,
  restInterval,
  ROLE_HINTS,
  ROLE_LABELS,
  ROLE_ORDER,
  SAVE_KEYS,
} from "./constants.mjs";
import {
  canSeeInDark,
  carriedLoad,
  effectiveSpeed,
  getPartyActor,
  explorationSpeedOf,
  formationHasLight,
  getFrontage,
  getMapperActor,
  getMemberActor,
  isSummonMember,
  mapperMembers,
  partyCarriers,
  partyHeadcount,
  realMembers,
  getPartyScene,
  getPartyToken,
  holdsColumn,
  isDown,
  blindedSpeedShare,
  isHurried,
  isPartyInDark,
  mapperIsProficient,
  maxFrontage,
  memberOwnToken,
  memberPace,
  missingRoleGear,
  partyCombatSpeed,
  partySpeed,
} from "./formation-model.mjs";
import { mealName, mealsOf } from "./sea-stores.mjs";
import { detachRefusal, isMemberDeployed } from "./deployment.mjs";
import { campNightView, campTabStands } from "./camp.mjs";
import { isTemporaryAlly, summonOfData, summonRecordOf } from "../lib/summons-logic.mjs";
import { trapFigures } from "./trap-rules.mjs";
import { LIT_BY, MAP_BLOCK } from "./mapper-logic.mjs";
import { mappingNeedsLight, mappingOf } from "./mapping.mjs";
import { bringableActors } from "./membership.mjs";
import { buildGroupsView, memberGroupCell } from "./subgroups-view.mjs";
import { subgroupOf } from "./subgroups.mjs";
import { buildTrainColumns } from "./train-view.mjs";
import { senseProfile, VISION_MODES } from "../lib/senses.mjs";
import { mountOf } from "../lib/mount.mjs";
import { carrierSpeedFor } from "./formation-model.mjs";
import { VEHICLE_TYPE } from "../vehicles/constants.mjs";
import { occupantsOf, draftPullOf } from "../vehicles/occupants.mjs";
import { stationsFor } from "../vehicles/stations.mjs";
import { deploymentOf } from "../vehicles/deploy.mjs";
import { driftSummary } from "./lost.mjs";
import { sailingReadout, seaView } from "./sea-view.mjs";
import { shadowFor, shadowsOf, truePositionToken } from "./shadow.mjs";
import {
  travelOf, trueTravelOf, countryOf, tokenCentre, dayBudget, dayIsSpent, effectiveSeason, navigationOwed,
  ancillarySlots, ancillarySlotsProvenance, DAY_KINDS, ANCILLARY_ACTIVITIES, FOLLOWING_KINDS, ROAD_KINDS, SHOWN_KINDS, TERRITORY_KEYS,
  underRoof,
} from "./travel.mjs";
import { episodeScene } from "./lost-episode.mjs";
import { compassBetween, compassPad } from "./plate.mjs";
import { cadenceOf } from "./march.mjs";
import { cadenceMilesFor } from "./encounter-card.mjs";
import {
  climateColorFor, climateLabelFor, colorFor, hexLabelFromOffset, isHexScene, labelFor, layerColorFor, layerLabelFor,
  layerValueAt, paintableValues,
} from "../battlemap/terrain-paint.mjs";
import { COUNTRY_KEYS } from "../battlemap/country.mjs";
import { ROAD_TINT, WATER_TINT } from "../battlemap/road-markers.mjs";
import { sceneBlockFeet, sceneIncidents } from "../battlemap/scene-setup.mjs";
import { feetPerUnit, isExpeditionScale, sceneMilesPerCell } from "../lib/distance-units.mjs";
import { clockLineView } from "./clock-hand.mjs";
import { clockReading, clockText, isNightNow, isNightOf } from "../lib/world-time.mjs";
import {
  SETTLEMENT_DOC, SETTLEMENT_PACES, SETTLEMENT_LOCATIONS, ROUTE_KNOWLEDGE,
  SETTLEMENT_INTENTS, CONVEYANCES, HOUR_MODES,
  blocksPerTurn, citySpec, streetCadence, strayBlocks,
  resolveCityCadence, cadenceAttribution, districtReaction,
  pickIncidentSource, incidentRouting,
} from "./settlement.mjs";
import { streetUnder } from "./zones.mjs";
import { delveZones, journeyTravel } from "./encounter-zone.mjs";
import { cityQuietBy } from "./encounter-use.mjs";
import { zoneAnswers } from "./zone-layers.mjs";
import { findDistrict } from "./district-zone.mjs";
import { hunterName } from "./hunt.mjs";
import { marchLength } from "./base-logic.mjs";
import { baseView } from "./base-view.mjs";
import { ownsMember, userOwnsMember } from "./membership.mjs";
import { TERRAIN, travelMultiplier } from "../vehicles/vehicle-speed.mjs";
import { roadUsed, widePace } from "./wide-march.mjs";
import { sureFooting } from "./burden-beasts.mjs";
import { carrierPool, wheelsEnter } from "./conveyance.mjs";
import { buildMemberConveyance, buildMovementView, paceSetterNote } from "./movement-view.mjs";
import { darkSightTip, encFigureOf, encTip, loadedCarrier, speedTip, trainPaceTip, trainStationsTip } from "./order-tips.mjs";
import { holdOf } from "../vehicles/hold.mjs";
import { citeOf } from "../lib/tables.mjs";
import { tableTip } from "./figure-tip.mjs";
import { isGroupActor } from "../lib/group-logic.mjs";
import {
  CLIMATES,
  CONDITIONS,
  PRECIPITATION_KINDS,
  SEASONS,
  TEMPERATURE_BANDS,
  WEATHER_DOC,
  WIND_BANDS,
  conditionsOf,
  generatorReady,
} from "./weather.mjs";
import { ENCOUNTER_TERRAINS, encounterTerrainFor } from "./encounters.mjs";
import { encounterTerrainOf } from "./encounter-terrains.mjs";
import { expeditionFrom, expeditionTip } from "../lib/movement-scales.mjs";
import { countKey, docOf, fractionLabel, makeLoc, tenths } from "../lib/util.mjs";
import { signed } from "../lib/frame-model.mjs";
import { collectMapItems, heldByCombat } from "./map-items.mjs";
import { PARTY_CHECKS, resolveCheck } from "./party-rolls.mjs";
import { planView } from "./turn-plan.mjs";
import { buildCrossingView, canCross } from "./crossing.mjs";
import { formatTurns, SPELL_SOURCES, turnDistance } from "./turn-engine.mjs";
import { travelDays } from "./travel-ledger.mjs";
import { trackedSpellTurns } from "./tracked-spell-turns.mjs";
import { heldView } from "./held-spells.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { EPSILON, isFoundWater, provisionForecast, provisionOf, tidy } from "./provisions.mjs";
import { survivalStateOf, foodDaysOf, waterDaysOf } from "./provision-day.mjs";
import {
  NOURISHMENT, HYDRATION, EXPOSURE, heatBurden,
} from "../lib/survival.mjs";
import { MOVEMENT_MODES, composeMovement } from "../lib/movement-modes.mjs";
import { flightMultiplier, FLIGHT_LOADS } from "./flight.mjs";
import { FORAGE_KINDS, forageSpecsOf, huntSpec, standingWaterOf } from "./foraging.mjs";
import { forageThrowers, holdsSurvival } from "./forage-run.mjs";
import { foragedView } from "./foraged-view.mjs";
import { headOf } from "./camp-head.mjs";
import { NIGHT_LIGHTS } from "./night-sight.mjs";
import { campHeadsView } from "./camp-heads-view.mjs";
import { searchSpec, searchesAvailable } from "./searching.mjs";
import { weatherEffects, throwPenalty, foragePenalty } from "./weather-effects.mjs";
import { foundPointsView, hexStockView, readStock } from "./hex-stock-run.mjs";

/**
 * The trap figures the role hints interpolate, each as feet or the localized
 * "not imported": `search` and `pole` (the automatic search's reach bare and
 * with a pole) and `lead` (how far a pole probes ahead of its bearer).
 */
function roleFigures() {
  const figures = trapFigures();
  const feet = (value) => (value === null ? "" : `${value} ft`);
  return { search: feet(figures.searchFeet), pole: feet(figures.poleSearchFeet ?? figures.searchFeet), lead: feet(figures.poleLeadFeet) };
}

/**
 * The tooltip of the blinded badge: the imported speed share a blinded member
 * keeps, or the page reference alone while no share is imported.
 */
function blindTip() {
  const share = blindedSpeedShare();
  return share == null
    ? game.i18n.localize("ACKS-FORMATION.app.blindBadgeCite")
    : game.i18n.format("ACKS-FORMATION.app.blindBadge", { share: fractionLabel(share) });
}
import { hexStockKey } from "./hex-stock.mjs";

const tr = makeLoc("ACKS-FORMATION");
const MAP_STATE_PREFIX = "ACKS-FORMATION.map.state";
const STRIP_TIP_PREFIX = "ACKS-FORMATION.strip.tip";
const CAMP_TIP_PREFIX = "ACKS-FORMATION.camp.tip";
const WEATHER_EFFECT_PREFIX = "ACKS-FORMATION.travel.weather.effects";

/** The lang key of the light table's page, said where the table is not imported. */
const LIGHT_PAGE_KEY = "ACKS-FORMATION.frame.tip.refLight";

/** The lang key naming each kind of source a light reading can be decided by (`lightLevelAt`'s `source.kind`). */
const LIGHT_HERE_KINDS = Object.freeze({
  sky: "ACKS-FORMATION.app.lightHereKindSky",
  ambient: "ACKS-FORMATION.app.lightHereKindAmbient",
  token: "ACKS-FORMATION.app.lightHereKindToken",
  column: "ACKS-FORMATION.app.lightHereKindColumn",
  extra: "ACKS-FORMATION.app.lightHereKindExtra",
});

/**
 * The Kit tab's Light here line: how brightly the party's own token (the
 * formation's linked token on its scene, `getPartyToken`) is lit, as
 * `{caption, level, label, tip}`, the words already localized. `label` is the
 * stage's name (`ACKS-LIB.light.level.*`, the four `LIGHT_LEVELS`); `tip` names what decided it as a provenance, its
 * kind in words, its own name where it has one, and the page the reading cites
 * where one stands, joined by " · ". A dark point has no deciding source, so
 * its tip is empty. A journey's sky is its own night (the Judge's word on the
 * hour, else the clock, `isNightNow`) rather than the scene's darkness, passed
 * to the reading as `daylit`. Null, and the tab then draws no line, where the
 * party has no token on its scene, or has a hidden token (`strongestSource`
 * skips a hidden token, so the point no longer says where the party stands), or
 * the reading finds nothing.
 *
 * Where the party stands is its linked token, the scene `isPartyInDark` reads.
 * @param {object} formation a formation record
 * @param {(token: TokenDocument, opts?: {daylit?: boolean}) => object|null} [read]
 *   answers `{level, by, source}` for a token, as `lightLevelOf` does
 * @param {(source: object) => boolean} [canName] whether the seat may be told
 *   the deciding source's name; a source it refuses is named by its kind alone
 */
export function lightHere(formation, read = lightLevelOf, canName = () => true) {
  const token = getPartyToken(formation);
  if (!token || token.hidden) return null;
  const journeying = formation?.travel?.mode === "journey";
  const reading = read(token, journeying ? { daylit: !isNightNow(formation.travel.hour) } : {});
  if (!reading?.level) return null;
  const source = reading.source;
  const kindKey = LIGHT_HERE_KINDS[source?.kind];
  const parts = [];
  if (kindKey) {
    const kind = game.i18n.localize(kindKey);
    parts.push(source.name && canName(source) ? game.i18n.format("ACKS-FORMATION.app.lightHereNamed", { kind, name: source.name }) : kind);
  }
  if (source?.cite) parts.push(source.cite);
  return {
    caption: game.i18n.localize("ACKS-FORMATION.app.lightHereLabel"),
    level: reading.level,
    label: game.i18n.localize(`ACKS-LIB.light.level.${reading.level}`),
    tip: parts.join(" · "),
  };
}

/**
 * Whether this seat may be told the name of a light reading's deciding source:
 * a token's name only to a seat holding at least Observer on the token's actor
 * (Foundry's own test, which a GM passes); a token whose actor cannot be found
 * is not named. Every other kind of source is named freely. Pass it, bound to
 * the formation, as `lightHere`'s `canName`.
 * @param {object} formation a formation record
 * @param {{kind: string, id: string|null}} source a reading's `source`
 */
export function canNameLightSource(formation, source) {
  if (source?.kind !== "token") return true;
  const actor = (source.id ? getPartyScene(formation)?.tokens.get(source.id) : null)?.actor;
  return actor?.testUserPermission?.(game.user, "OBSERVER") ?? false;
}

/**
 * The Kit tab's rows for the light the members' effects hold: one per magic
 * light on each member, `{key, label, bearer, reachText, tip, set}` and the
 * light's `lightControl` fields (state badge and its `stateTip`, and the shutter
 * button's label, aria-label and tip, shown only where `canShutter`), with
 * `actorId` and `effectId` for the button's action to find the effect again.
 * `label` is the item the effect rides on, else the effect's own name; a light
 * whose effect states no reach says so and shows no figure. The `tip` names
 * the effect and where it sits, the way a figure's tooltip owes its source. A
 * light a cast wrote carries the spell's page (`cite`): its tip names the spell,
 * the bearer and that page, and where no reach is typed its cell is blank and
 * the page alone is the tip. A row with no reach also carries `canSetReach`
 * (the seat owns the record, `effect.isOwner`) and `setReachAria`, for the
 * Set reach control that opens the record's own sheet.
 * The state badge, the button and every name in them speak of the item, never
 * the effect.
 */
export function magicLightRows(formation) {
  const rows = [];
  const seen = new Set();
  for (const member of realMembers(formation)) {
    if (seen.has(member.actorId)) continue;
    seen.add(member.actorId);
    const actor = getMemberActor(member);
    if (!actor) continue;
    for (const light of magicLights(actor)) {
      const set = light.daylight != null || light.bright != null || light.dim != null;
      // Only a radius the effect states is shown: an unset one is no zero. The
      // daylight band leads, then the bright and dim pair.
      const parts = [];
      if (light.daylight != null) parts.push(game.i18n.format("ACKS-FORMATION.app.magicLightDaylight", { daylight: light.daylight }));
      if (light.bright != null || light.dim != null) {
        const reachKey = light.bright != null && light.dim != null ? "magicLightReach" : light.bright != null ? "magicLightBrightOnly" : "magicLightDimOnly";
        parts.push(game.i18n.format(`ACKS-FORMATION.app.${reachKey}`, { ...(light.bright != null ? { bright: light.bright } : {}), ...(light.dim != null ? { dim: light.dim } : {}) }));
      }
      // A light a cast wrote names the page its reach was read from: with no reach typed its cell stays blank and the page is the tooltip, since no words stand in for the figure.
      const cited = Boolean(light.cite);
      const reachText = set ? parts.join(" · ") : cited ? "" : game.i18n.localize("ACKS-FORMATION.app.magicLightNotSet");
      // A player is not told an item-borne effect's own name: on an item not yet
      // identified it is what the item sheet hides. The item's name is the one
      // the player already sees, a disguise's included.
      const effectName = light.itemName && !game.user?.isGM ? game.i18n.localize("ACKS-EQUIPMENT.itemSheet.effects.lightEffect") : light.label;
      const args = { effect: effectName, source: light.itemName ?? actor.name, reach: reachText };
      const effect = appliedEffects(actor).find((e) => e.id === light.id);
      const control = lightControl(effect, { name: light.itemName ?? light.label, bearer: actor.name }) ?? {};
      const itemLabel = light.itemName ?? light.label;
      rows.push({
        key: `${actor.id}.${light.id}`,
        actorId: actor.id,
        effectId: light.id,
        label: itemLabel,
        bearer: actor.name,
        set,
        reachText,
        // A blank reach offers Set reach to a seat that owns the record; it opens core's own effect sheet, where Foundry's own ownership decides who may write.
        canSetReach: !set && Boolean(effect?.isOwner),
        setReachAria: game.i18n.format("ACKS-FORMATION.app.setReachAria", { name: itemLabel }),
        tip: cited
          ? set
            ? game.i18n.format("ACKS-FORMATION.app.magicLightCastTip", { spell: light.label, source: actor.name, cite: light.cite, reach: reachText })
            : light.cite
          : game.i18n.format(set ? "ACKS-FORMATION.app.magicLightTip" : "ACKS-FORMATION.app.magicLightNotSetTip", args),
        ...control,
      });
    }
  }
  return rows;
}

/**
 * A summoned member's control-end stamp, `"stays"` or `"hostile"`, or null
 * where its control has not ended. One out on the map carries its record on its
 * placed token's actor, which the caller passes as `placedActor` and which wins
 * over any stash the member still keeps; a stashed one carries it in its token
 * data's delta.
 */
export function summonLostOf(member, placedActor = null) {
  const record = placedActor ? summonRecordOf(placedActor) : summonOfData(member?.tokenData).summon;
  return record?.lost === "stays" || record?.lost === "hostile" ? record.lost : null;
}

/** The name line's badge for a control-end stamp: its glyph, its lang key, and whether it reads in the danger ink. */
const SUMMON_LOST_BADGE = {
  stays: { icon: "fa-link-slash", key: "ACKS-FORMATION.app.summonStaysBadge", danger: false },
  hostile: { icon: "fa-triangle-exclamation", key: "ACKS-FORMATION.app.summonHostileBadge", danger: true },
};

/**
 * Build the display context shared by the GM formation window and the party
 * actor sheet: marching order, roles, lights, tracked spells, the turn clock,
 * and rule warnings.
 */
export function buildFormationView(formation) {
  // A journey's speed never reads the scene's darkness: its night is the clock's.
  const journeying = travelOf(formation).mode === "journey";
  const speed = partySpeed(formation, journeying ? { dark: false } : undefined);
  const hurried = isHurried(formation);
  const view = {
    speed,
    effSpeed: effectiveSpeed(formation),
    hurried,
    clock: formation.clock,
    elapsed: formatTurns(formation.clock.turnsTotal),
    restMax: restInterval(formation),
    inCombat: Boolean(formation.combat?.active),
  };

  // Frontage is a free width, so the field is a number and the only ceiling
  // offered is the one the map imposes. A scene that cannot be measured (none
  // loaded yet) offers no ceiling rather than an invented one.
  const frontage = getFrontage(formation);
  view.frontage = frontage;
  view.frontageMax = maxFrontage(getPartyScene(formation) ?? canvas?.scene ?? game.scenes?.viewed);

  // The party's shape on the map, blank to follow the world's default, and the
  // tint its drawn column wears, blank for the token's disposition colour.
  const worldShape = game.i18n.localize(`ACKS-FORMATION.app.shape.${defaultPartyShape()}`);
  view.shapeOptions = [
    { value: "", label: game.i18n.format("ACKS-FORMATION.app.shape.default", { shape: worldShape }), selected: !formation.tokenShape },
    ...PARTY_TOKEN_SHAPES.map((value) => ({
      value,
      label: game.i18n.localize(`ACKS-FORMATION.app.shape.${value}`),
      selected: formation.tokenShape === value,
    })),
  ];
  view.columnColor = formation.columnColor ?? "";
  view.columnColorShown = partyTokenShape(formation) === "order";

  const dark = isPartyInDark(formation);
  view.dark = dark;
  view.partyImg = getPartyActor(formation)?.img ?? null;
  const load = carriedLoad(formation);
  const count = marchLength(formation);
  // Each member's own say on how they travel is a journey's; a fight freezes it.
  const going = journeying ? { load, pool: carrierPool(), t: travelOf(formation) } : null;
  const haltsColumn = realMembers(formation).some((m) => holdsColumn(getMemberActor(m), m, load));
  const held = heldView(formation, { journey: journeying });
  view.held = held;
  let ordinal = 0;
  view.members = formation.members.slice(0, count).map((member, index) => {
    const grid = {
      cellIndex: index,
      rank: Math.floor(index / frontage) + 1,
      rankStart: frontage > 1 && index % frontage === 0,
      canUp: index - frontage >= 0,
      canDown: index + frontage < count,
      showHoriz: frontage > 1,
      canLeft: frontage > 1 && index % frontage !== 0,
      canRight: frontage > 1 && index % frontage !== frontage - 1 && index + 1 < count,
    };
    if (member?.blank || !member?.actorId) return { ...grid, blank: true };
    const actor = getMemberActor(member);
    // Whoever holds the column at nothing reads 0 and is the slowest mark; with none held, the members at the party's figure carry it, a casualty walking nothing aside.
    const halts = Boolean(actor) && holdsColumn(actor, member, load);
    const memberSpeed = halts ? 0 : (actor && memberPace(formation, member, actor, load)) ?? explorationSpeedOf(actor);
    const owned = ownsMember(member, game.user);
    const sight = senseProfile(actor);
    // A blinded creature's touch reach is no dark sight.
    const touchOnly = sight.blinded && sight.visionMode === VISION_MODES.BLINDED;
    const encFigure = encFigureOf(actor, loadedCarrier(load, member, actor), load);
    const detachKey = detachRefusal(formation, member, actor, { override: game.user.isGM });
    return {
      ...grid,
      actorId: member.actorId,
      index: ++ordinal,
      // Players steer their own characters: reorder + roles on owned members.
      owned,
      canControl: game.user.isGM || owned,
      conveyance: going && actor
        ? buildMemberConveyance(formation, member, actor, { ...going, canControl: (game.user.isGM || owned) && !formation.combat?.active })
        : null,
      // A casualty's row says so, and offers the only two things that clear it.
      casualty: isCasualty(actor, member),
      // Leaving in place is offered to a casualty (who otherwise stops the
      // column) and to anyone already out on the map — the camp, the parked
      // wagons, the packs dropped before a fight.
      canLeave: isCasualty(actor, member) || isMemberDeployed(member) || Boolean(member.left),
      dead: isDead(actor, member),
      left: Boolean(member.left),
      name: actor?.name ?? game.i18n.localize("ACKS-FORMATION.app.missingActor"),
      img: actor?.img ?? "icons/svg/mystery-man.svg",
      speed: memberSpeed,
      slowest: halts || (!haltsColumn && !isCasualty(actor, member) && memberSpeed === speed && formation.members.length > 1),
      speedTip: actor ? speedTip(formation, member, actor, load, memberSpeed) : "",
      enc: encFigure.enc,
      encTip: encTip(encFigure.enc, actor?.system?.encumbrance?.max ?? "—", encFigure.carried),
      encMax: actor?.system?.encumbrance?.max ?? "—",
      stashed: Boolean(member.tokenData),
      deployed: isMemberDeployed(member),
      camped: Boolean(member.camped),
      // Out on their own feet rather than swept out by a combat. Only a detach
      // can be undone from here; a fighter is recalled when the fight ends.
      detached: Boolean(member.detached),
      // `detachRefusal` is the one reading of when the control is open and why
      // not: a detach places the member's token beside the party token, so with
      // none on the canvas the deploy returns empty. Stepping out needs a member
      // on their feet (a deploy carries a casualty) except for the Judge, whose
      // press is warned; recall is open to anyone out on a detach, down or not.
      canDetach: !detachKey,
      detachReason: detachKey ? game.i18n.localize(`ACKS-FORMATION.app.detachReason.${detachKey}`) : "",
      // How far this character sees with no light at all, for the chip that
      // explains why the scout can go where the rest of the party cannot. A
      // dark sense whose radius is not imported has no figure to show, and the
      // chip says so instead.
      darkSight: sight.sightRange > 0 && !touchOnly ? sight.sightRange : null,
      darkSightUnread: sight.seesInDark && sight.sightRange == null,
      darkSightTip: !touchOnly && (sight.seesInDark || sight.sightRange > 0) ? darkSightTip(sight) : "",
      down: isDown(actor, member),
      // A summoned member whose control has ended says so on its name line (RR ch. 5).
      summonLost: isSummonMember(member)
        ? (SUMMON_LOST_BADGE[summonLostOf(member, isMemberDeployed(member) ? memberOwnToken(member)?.actor : null)] ?? null)
        : null,
      held: held.badges.get(member.actorId) ?? null,
      blind: dark && !canSeeInDark(actor),
      // Read only for a member the dark slows, so a party with nobody dimmed reads no table.
      blindTip: dark && !canSeeInDark(actor) ? blindTip() : "",
      first: index === 0,
      last: index === count - 1,
      roles: ROLE_ORDER.map((role) => ({
        key: role,
        label: game.i18n.localize(ROLE_LABELS[role]),
        hint: game.i18n.format(ROLE_HINTS[role], roleFigures()),
        active: member.roles?.includes(role) ?? false,
      })),
      // Riding: the mount as a chip, so who-is-on-what reads off the roster.
      mount: (() => {
        const m = mountOf(actor);
        if (!m) return null;
        return {
          uuid: m.uuid,
          name: m.name,
          img: m.img,
          sub: null,
          qual: null,
          editable: game.user.isGM || owned,
          detachTooltip: game.i18n.localize("ACKS-FORMATION.app.dismount"),
        };
      })(),
    };
  });

  // The TRAIN: every carrier under a member — mounts, wagons, the horse in a
  // wagon's traces — each with its pace and, for a vehicle, its stations at a
  // glance. Carriers are not members; this is where they show anyway.
  view.train = buildTrain(formation, speed);

  // The party's groups: the strip, and the cell each member row carries. A seat sees every
  // group; it is offered controls only where it owns what they write.
  view.subgroups = buildGroupsView(formation, game.user);
  // On a journey the Order tab is the Train, and its columns draw the groups in the strip's place.
  view.columns = journeying ? buildTrainColumns(formation, game.user, view.subgroups) : null;
  for (const row of view.members) {
    if (row.actorId) row.group = memberGroupCell(formation, view.subgroups, formation.members[row.cellIndex], row.canControl);
  }

  // What a player could bring in. The Judge has the drop and the HUD, and every actor in the world.
  // An actor a group has left out is brought back from its group, so the list does not offer it twice.
  view.bringIn = game.user.isGM ? [] : bringableActors(game.user).filter((actor) => !subgroupOf(formation, actor.id)).map((actor) => ({
    ...actor,
    label: game.i18n.format("ACKS-FORMATION.membership.bring", { name: actor.name }),
  }));

  // The JOURNEY: the day board, the ground, the derived day's march, the log.
  view.travel = buildTravelView(formation);
  // The strip is the play surface in every mode; it reads the travel view it
  // sits beside so the camp forecast and the city board are derived once.
  view.strip = buildStripView(formation, speed, view.travel);
  view.campNight = campNightView(formation, { isGM: Boolean(game.user?.isGM) });
  // The night rows are the Night tab's, a journey's and any camp's. The sheet reads them at the root.
  view.campHeads = !view.travel.isSettlement || campTabStands(formation)
    ? campHeadsView(formation, travelOf(formation), { isGM: Boolean(game.user?.isGM), gmConnected: Boolean(game.users?.activeGM) })
    : null;

  const burnCite = lightCite() ?? game.i18n.localize("ACKS-FORMATION.app.lightJudgeTable");
  view.lights = formation.lights.map((light) => {
    const bearerActor = game.actors.get(light.bearerId);
    const owned = bearerActor?.isOwner ?? false;
    // The burn time is imported (RR p. 265): a light with none never burns down.
    const { turns } = lightTableFigures(light.type);
    const counted = turns != null && Number.isFinite(light.remaining);
    return {
      ...light,
      // A blank figure shows a dash so it has a face to hover; its tooltip is the table's page alone.
      remainingText: counted
        ? `${light.remaining} ${tr(countKey("app.turnsLeft", light.remaining))}`
        : "—",
      burnTip: counted
        ? tr(countKey("app.lightBurnTip", turns), { remaining: light.remaining, turns, cite: burnCite })
        : (lightCite() ?? game.i18n.localize(LIGHT_PAGE_KEY)),
      label: game.i18n.localize(LIGHT_SOURCES[light.type]?.label ?? light.type),
      bearer: bearerActor?.name ?? "?",
      shieldable: Boolean(LIGHT_SOURCES[light.type]?.shieldable),
      shielded: Boolean(light.shielded),
      // A player manages the lights their own character carries.
      canControl: game.user.isGM || owned,
      // Putting a light out is the bearer's owner's; a Judge's seat also clears a light whose bearer is gone.
      canRemove: game.user.isGM || Boolean(bearerActor?.isOwner),
    };
  });

  view.magicLights = magicLightRows(formation);
  view.lightHere = lightHere(formation, undefined, (source) => canNameLightSource(formation, source));

  view.spells = (formation.spells ?? []).map((spell) => {
    const caster = spell.casterId ? game.actors.get(spell.casterId) : null;
    const casterName = caster?.name ?? "—";
    return {
      ...spell,
      caster: casterName,
      remainingText: `${spell.remaining} ${tr(countKey("app.turnsLeft", spell.remaining))}`,
      // Where the count came from; a record that kept no source says nothing.
      tip: Object.hasOwn(SPELL_SOURCES, spell.source)
        ? tr(countKey(`app.spellTip.${spell.source}`, spell.remaining), { spell: spell.name, caster: casterName, remaining: spell.remaining })
        : "",
      // A spell's turns and its tracking are its caster's owner's to set; a spell with no caster is the Judge's.
      canAdjust: game.user.isGM || Boolean(caster?.isOwner),
    };
  });

  view.saves = SAVE_KEYS.map((key) => ({
    key,
    label: game.i18n.localize(`ACKS.saves.${key}.long`),
    tooltip: game.i18n.format("ACKS-FORMATION.app.saveTooltip", {
      save: game.i18n.localize(`ACKS.saves.${key}.long`),
    }),
  }));

  Object.assign(view, buildMapsView(formation));

  // The delve's Turn plan: what each member spends the stationary turn on.
  const mode = travelOf(formation).mode;
  view.base = baseView(formation);
  view.plan = mode === "journey" || mode === "settlement" ? null : planView(formation);
  // The crossing: the Crossing tab, drawn from the party actor's own flag.
  view.crossing = mode === "journey" || mode === "settlement" ? null : buildCrossingView(formation);

  view.warnings = buildWarnings(formation, speed);
  view.warnings.order.unshift(...held.warnings);
  return view;
}

/* -------------------------------------------- */
/*  Maps (shared, per-user sanitized)           */
/* -------------------------------------------- */

/** The `map.state` lang key, under this feature's root, that says how a mapper came to be lit. */
const LIT_STATE_KEY = Object.freeze({
  [LIT_BY.AMBIENT]: "litAmbient",
  [LIT_BY.LIGHT]: "litLight",
  [LIT_BY.UNIMPORTED]: "litUnimported",
  [LIT_BY.ASSUMED]: "litAssumed",
});

/**
 * Whether the party is mapping, for the Maps section: `{mapping, label, tip}`.
 * The tip is where the verdict came from, one line per mapper (can they work,
 * and what lights them) and the pause a fight or a hurry puts on it. It carries
 * no figure and never says whether a mapper has the proficiency, which stays a
 * Judge's secret. Assembled at render, so it reaches the template as text.
 */
function mapStateView(verdict) {
  const mapSay = makeLoc(MAP_STATE_PREFIX);
  const lines = verdict.mappers.map((m) =>
    m.working ? mapSay("works", { name: m.name, lit: mapSay(m.lit ? LIT_STATE_KEY[m.litBy] : "litNone") }) : mapSay("down", { name: m.name }),
  );
  if (verdict.block === MAP_BLOCK.COMBAT) lines.push(mapSay("blockedCombat"));
  if (verdict.block === MAP_BLOCK.HURRIED) lines.push(mapSay("blockedHurried"));
  return { mapping: verdict.mapping, label: mapSay(verdict.mapping ? "on" : "off"), tip: lines.join(" ") };
}

/**
 * The mapping status and the party's Map items — for EVERY user, because the
 * party carries the maps. Sanitized per viewer: whether the record is
 * distorted, and whether the mapper is actually proficient, are Judge secrets
 * (the whole point of a warped map is that its holders cannot tell), so those
 * fields exist only in the GM's context and never reach a player's DOM.
 * Players may anchor a map held by a member they own.
 */
function buildMapsView(formation) {
  const gm = game.user.isGM;
  const viewing = Boolean(formation.sceneId) && canvas?.scene?.id === formation.sceneId;
  const mapper = getMapperActor(formation);

  const mapping = {
    session: Boolean(formation.mapSession),
    viewing,
    hasMapper: Boolean(mapper),
    mapperName: mapper?.name ?? null,
    canStart: viewing && Boolean(mapper) && !heldByCombat(formation),
    state: mapperMembers(formation).length ? mapStateView(mappingOf(formation)) : null,
  };
  if (gm) mapping.proficient = mapperIsProficient(formation);
  if (formation.mapSession) {
    mapping.itemName = fromUuidSync(formation.mapSession.itemUuid)?.name ?? "?";
  }

  const mapItems = collectMapItems(formation).map(({ item, holder, map }) => {
    let anchorReason = null;
    if (map.anchored) anchorReason = "ACKS-FORMATION.map.reasonAnchored";
    else if (!map.explored) anchorReason = "ACKS-FORMATION.map.reasonEmpty";
    else if (map.sceneId !== formation.sceneId) anchorReason = "ACKS-FORMATION.map.reasonScene";
    else if (!viewing) anchorReason = "ACKS-FORMATION.map.reasonViewing";
    const owned = holder?.isOwner ?? false;
    if (!anchorReason && !gm && !owned) anchorReason = "ACKS-FORMATION.map.reasonNotYours";
    const row = {
      uuid: item.uuid,
      name: item.name,
      holder: holder.name,
      sceneName: map.sceneName ?? "?",
      anchored: Boolean(map.anchored),
      active: Boolean(map.active),
      owned,
      canAnchor: !anchorReason && (gm || owned),
      anchorReason: anchorReason ? game.i18n.localize(anchorReason) : null,
      // Opening the item sheet needs Foundry-side permission on the item.
      canOpen: gm || owned,
    };
    if (gm) {
      row.quality = map.quality;
      row.distorted = map.quality === "distorted";
    }
    return row;
  });

  return { mapping, mapItems };
}

/**
 * The members of a party who stand publicly hostile: a member's own token on
 * `scene` whose disposition reads exactly hostile, the one thing every seat at
 * the table sees of it (core draws it as the token's border). A hidden token, a
 * token on another scene, a stash and a stack read as nothing, and no flag, note
 * or effect is consulted. A temporary ally under control is left out
 * (`isTemporaryAlly`): a summons takes its creature's own disposition, so the
 * reading says nothing of it. One whose cast record reads lost hostile and that
 * is still a roster row, stashed or deployed, is named: its control ended
 * hostile, the end card said so, and it is still in the party. Its record is
 * read, never a token, so a stashed one is named with no scene in view.
 * @param {object} formation
 * @param {Scene|null} scene  the scene the seat is viewing
 * @returns {string[]} the members' names
 */
export function publiclyHostileMembers(formation, scene) {
  const hostile = globalThis.CONST?.TOKEN_DISPOSITIONS?.HOSTILE ?? -1;
  const names = [];
  for (const m of realMembers(formation)) {
    if (m.deployedStack) continue;
    if (isTemporaryAlly(m)) {
      // A deployed member's record is on its live token's actor, the stash's is the pre-deploy snapshot.
      const live = m.deployedTokenId ? game.scenes?.get?.(m.deployedSceneId)?.tokens?.get?.(m.deployedTokenId) : null;
      const record = live ? summonRecordOf(live.actor) : summonOfData(m.tokenData).summon;
      if (record?.lost === "hostile") names.push(getMemberActor(m)?.name ?? live?.name ?? m.tokenData?.name ?? "");
      continue;
    }
    if (!scene || !m.deployedTokenId || m.deployedSceneId !== scene.id) continue;
    const token = scene.tokens?.get?.(m.deployedTokenId);
    if (!token || token.hidden || token.disposition !== hostile) continue;
    names.push(getMemberActor(m)?.name ?? token.name ?? "");
  }
  return names;
}

/**
 * Does a token update change what `publiclyHostileMembers` reads: the token's
 * disposition, or whether it is hidden? Pure over the update's `changes`.
 * @param {object} changes
 * @returns {boolean}
 */
export const hostileReadingMoved = (changes) => Boolean(changes) && typeof changes === "object" && (Object.hasOwn(changes, "disposition") || Object.hasOwn(changes, "hidden"));

/**
 * The warnings, by the tab each is put right on. A member standing publicly hostile
 * on the viewed scene (`publiclyHostileMembers`) is named in one warning, the
 * same for a Judge and a Player; it changes nothing about the party. On a journey the dark is the
 * journey's own night (the Judge's word on the hour, else the world clock) and
 * not the scene's darkness, and the turn tracker's rest and winded warnings are
 * left out because a march keeps neither, and by daylight it wants no lantern.
 * The same two are left out wherever the world turned the rest requirement off.
 * @returns {Record<"mode"|"order"|"kit", string[]>}
 */
export function buildWarnings(formation, speed) {
  /** @type {Record<"mode"|"order"|"kit", string[]>} */
  const warnings = { mode: [], order: [], kit: [] };
  const journeying = travelOf(formation).mode === "journey";
  const inDark = journeying ? isNightNow(travelOf(formation).hour) : isPartyInDark(formation);
  // By daylight a journey needs no lantern: its light warnings are the night's.
  const lightMatters = !journeying || inDark;
  // A closed lantern sheds no light at all; a member's magic light does.
  const anyLitLight = formationHasLight(formation);
  if (formation.members.length && !mapperMembers(formation).length) {
    warnings.order.push(game.i18n.localize("ACKS-FORMATION.warnings.noMapper"));
  } else if (mapperMembers(formation).length) {
    // The mapping verdict, read the way the fog and the measurement read it. A
    // light warning needs the light requirement on: with it off the module
    // assumes light, so no mapper is ever unlit. The proficiency warning is the
    // Judge's alone, as the proficiency is a Judge's secret.
    const verdict = mappingOf(formation);
    const names = (rows) => rows.map((m) => m.name).join(", ");
    if (!verdict.working) {
      warnings.order.push(game.i18n.format("ACKS-FORMATION.warnings.mapperDown", { names: names(verdict.mappers) }));
    } else if (mappingNeedsLight() && !verdict.lit) {
      warnings.kit.push(game.i18n.format("ACKS-FORMATION.warnings.mapperNoLight", { names: names(verdict.mappers.filter((m) => m.working)) }));
    }
    if (game.user.isGM && verdict.working && verdict.mappers.every((m) => !(m.working && m.proficient))) {
      warnings.order.push(game.i18n.localize("ACKS-FORMATION.warnings.mapperNoProficiency"));
    }
  }
  if (formation.members.length && !anyLitLight) {
    if (inDark) {
      const sighted = [];
      const blinded = [];
      for (const m of formation.members) {
        if (m?.blank || !m?.actorId) continue;
        const actor = getMemberActor(m);
        if (!actor || isDown(actor, m)) continue;
        (canSeeInDark(actor) ? sighted : blinded).push(actor.name);
      }
      if (blinded.length) {
        warnings.kit.push(
          game.i18n.format("ACKS-FORMATION.warnings.darkBlinded", {
            blinded: blinded.join(", "),
            sighted: sighted.length ? sighted.join(", ") : "—",
          }),
        );
      } else if (sighted.length) {
        warnings.kit.push(game.i18n.format("ACKS-FORMATION.warnings.darkSighted", { sighted: sighted.join(", ") }));
      }
    } else if (lightMatters) {
      warnings.kit.push(game.i18n.localize("ACKS-FORMATION.warnings.noLight"));
    }
  }
  const restOwed = !journeying && restEnforced();
  if (restOwed && formation.clock.winded) {
    warnings.mode.push(game.i18n.localize("ACKS-FORMATION.warnings.winded"));
  } else if (restOwed && restDueFor(formation)) {
    warnings.mode.push(game.i18n.format("ACKS-FORMATION.warnings.restDue", { n: formation.clock.turnsSinceRest, max: restInterval(formation) }));
  }
  if (speed <= 0 && formation.members.length) {
    warnings.order.push(game.i18n.localize("ACKS-FORMATION.warn.overburdened"));
  }
  if (formation.combat?.active) {
    warnings.mode.push(game.i18n.localize("ACKS-FORMATION.warnings.inCombat"));
  }
  const hostileNow = publiclyHostileMembers(formation, game.scenes?.viewed ?? canvas?.scene ?? null);
  if (hostileNow.length) warnings.order.push(game.i18n.format("ACKS-FORMATION.warnings.hostileMember", { names: hostileNow.join(", ") }));

  // A role held without the implement it needs — the pole, or the mapper's
  // quill and parchment. A Judge can put anyone in any job (judge-override.mjs),
  // so this is the standing reminder of what that job is still missing.
  for (const m of formation.members) {
    const actor = getMemberActor(m);
    if (!actor) continue;
    for (const role of m.roles ?? []) {
      const missing = missingRoleGear(actor, role);
      if (!missing.length) continue;
      warnings.order.push(
        game.i18n.format("ACKS-FORMATION.warnings.roleNoKit", {
          name: actor.name,
          role: game.i18n.localize(ROLE_LABELS[role] ?? role),
          items: missing.map((spec) => game.i18n.localize(spec.label)).join(", "),
        }),
      );
    }
  }

  // Down members: carried (with the load shown) or in need of carriers.
  const load = carriedLoad(formation);
  if (load.down.length) {
    const names = load.down.map((a) => a.name).join(", ");
    if (load.carriers.length) {
      const detail = load.carriers
        .map((c) =>
          game.i18n.format(
            c.over ? "ACKS-FORMATION.warnings.carrierOver" : "ACKS-FORMATION.warnings.carrierLine",
            { name: c.name, base: c.baseEnc ?? "—", eff: c.effEnc ?? "—", cap: c.capacity ?? "—", speed: c.speed ?? "—" },
          ),
        )
        .join(" · ");
      warnings.order.push(
        `${game.i18n.format("ACKS-FORMATION.warnings.carrying", {
          names,
          stone: load.totalStone,
          carriers: load.carriers.length,
          share: load.sharePerCarrier,
        })} ${detail}`,
      );
    } else {
      warnings.order.push(game.i18n.format("ACKS-FORMATION.warnings.downNoCarrier", { names }));
    }
  }
  return warnings;
}

/* -------------------------------------------- */
/*  GM controls context                         */
/* -------------------------------------------- */

/**
 * Every carrier under a member — the mounts, the wagons, the horse in a
 * wagon's traces — and every vehicle in the order itself, each once. A
 * carrier's legs reach the party's pace through whoever rides it, so this is
 * the surface where it shows: name, pace, and for a vehicle its
 * stations at a glance, with the carrier actually setting the party's pace
 * marked.
 */
function buildTrain(formation, partyPace) {
  return partyCarriers(formation).map((carrier) => {
    const pace = carrierSpeedFor(carrier, formation);
    const isVehicle = carrier.type === VEHICLE_TYPE;
    let summary = null;
    if (isVehicle) {
      const groups = stationsFor(carrier.system, occupantsOf(carrier), { pull: draftPullOf(carrier) });
      summary = groups
        .filter((g) => g.required != null)
        .map((g) => `${g.labelText || game.i18n.localize(g.labelKey)} ${g.filled}/${g.required}`)
        .join(" · ");
    }
    return {
      uuid: carrier.uuid,
      name: carrier.name,
      img: carrier.img,
      isVehicle,
      pace: typeof pace === "number" ? `${pace}'/${game.i18n.localize("ACKS-FORMATION.app.turn")}` : "—",
      paceTip: trainPaceTip(carrier.name, pace, isVehicle && carrier.system?.kind === "land" ? holdOf(carrier).used : null),
      summary,
      summaryTip: summary ? trainStationsTip(summary) : "",
      setsPace: typeof pace === "number" && pace === partyPace && formation.members.length > 0,
      // A vehicle stood as a place beside the party (vehicles/deploy.mjs), and
      // whether this seat may deploy or strike it.
      deployed: isVehicle && Boolean(deploymentOf(carrier)),
      canDeploy: isVehicle && carrier.isOwner,
    };
  });
}

/**
 * The day's march, derived in the rules' order: the party's slowest UNSCALED
 * base (feet per turn), times the ground, the road and the weather — each
 * factor its own line, the door-helper idiom — times the day-kind's pace.
 * A camp day is priced at the dedicated pace so its travel slots can be walked,
 * and still reports `camp: true`. Hexes per day are stated only against a party
 * scene whose cell is a mile or more across.
 *
 * A multiplier an encounter zone states for the day's miles stands in the
 * ground's own (`journeyTravel`): the zones under the party's token, or with
 * `zoneIds` the ones it stood in after its last spend, so a step the journey
 * prices reads the zone at the end of the leg its ground is read at.
 *
 * `driving` prices a wagon whose driver has the proficiency.
 */
function marchReadout(formation, feet, { zoneIds = null, driving = false } = {}) {
  const t = travelOf(formation);
  const kind = DAY_KINDS[t.day?.kind] ?? DAY_KINDS.march;
  const conditions = conditionsOf(t.weather);
  const m = travelMultiplier({
    terrain: t.ground,
    road: roadUsed(formation, t.road),
    raining: Boolean(t.weather?.raining),
    snowing: Boolean(t.weather?.snowing),
    conditions,
    zone: journeyTravel(formation, { zoneIds }),
    footing: sureFooting(formation, t.ground),
    driverProficient: driving,
  });

  // The mode decides which of those factors the order actually meets, and a
  // flier contributes its own layer on top. Composing through the mode is what
  // keeps one answer for "how fast" across a march, a flight and a voyage —
  // the parts arrive from whoever prices them, and the mode only says which
  // are consulted, in what order, and which stand in for which.
  const mode = t.movement.mode;
  const parts = [...m.parts, ...widePace(formation, t.ground, mode)];
  let flight = null;
  if (mode === "flying") {
    flight = flightMultiplier({
      hoursAloft: t.movement.hoursAloft,
      // An unstated day is one spent entirely aloft — the common case, and
      // the only reading that invents no figure.
      dayHours: t.movement.dayHours || t.movement.hoursAloft,
      windy: conditions.includes("windy"),
      stormy: conditions.includes("stormy"),
      stormyAirSpeed: weatherEffects(["stormy"]).airSpeed,
      load: t.movement.load,
    });
    if (flight.parts) parts.push(...flight.parts);
    if (flight.multiplier == null) parts.push({ key: "aloft.unpriced", factor: 1, missing: true, note: true });
  }

  const composed = composeMovement({ mode, parts });
  const multiplier = composed.multiplier ?? m.multiplier;
  const scene = getPartyScene(formation);
  const e = expeditionFrom(feet, {
    multiplier,
    pace: kind.pace ?? "dedicated",
    milesPerHex: isExpeditionScale(scene) ? sceneMilesPerCell(scene) : null,
  });
  return {
    feet, camp: !kind.travels, multiplier, parts: composed.parts, conditions,
    // Where the day's figures came from, for the strip's tooltip.
    expeditionTip: expeditionTip({ pace: kind.pace ?? "dedicated" }),
    mode,
    modeLabel: game.i18n.localize(MOVEMENT_MODES[mode]?.label ?? ""),
    // What the mode refused or replaced, so a factor that vanished says why
    // rather than simply not appearing.
    dropped: composed.dropped,
    grounded: Boolean(flight?.grounded),
    ...e,
    // The hours the day has and the miles they make at this speed.
    budget: dayBudget(t, e.milesPerHour ?? null),
  };
}

/** The day's journey as it is made: a vessel's own sailing aboard one, else the march (`marchReadout`). */
export const travelReadout = (formation, feet, options = {}) => sailingReadout(formation, feet) ?? marchReadout(formation, feet, options);

/**
 * The miles a day the party covers on the march, whatever the day board says:
 * the figure a search is priced against, since looking is paced on the march
 * and not on a camp day's dedicated pace. Read from a march-kind copy of the
 * record through `travelReadout` at the dark-free speed; null while the
 * expedition figures are not imported, so no search is priced on a day nobody
 * could price.
 */
export function expeditionMiles(formation) {
  const t = travelOf(formation);
  const marching = { ...formation, travel: { ...formation.travel, day: { ...t.day, kind: "march" } } };
  const miles = travelReadout(marching, partySpeed(marching, { dark: false })).milesPerDay;
  return miles == null ? null : Number(miles) || 0;
}

/** The modes the band's select offers, in order, with the label of each. */
const STRIP_MODES = Object.freeze({
  delve: "ACKS-FORMATION.strip.modeDelve",
  journey: "ACKS-FORMATION.travel.legend",
  settlement: "ACKS-FORMATION.settlement.legend",
});

/**
 * The strip's clock cell for a journey: the time, whether it is night by the
 * journey's own reckoning, and the hours (in the calendar's own hours) to the
 * next dusk or dawn. Every figure is null where the world keeps no calendar or
 * has no dark.
 */
function journeyClock(t) {
  const reading = clockReading();
  const night = isNightOf(t.hour, reading?.dark);
  const out = {
    time: "",
    dark: night,
    hourMode: t.hour,
    // The Judge's word on the hour stands in for the clock, and says so.
    overridden: t.hour !== "clock",
    hourLabel: game.i18n.localize(HOUR_MODES[t.hour]?.label ?? ""),
    hoursToDusk: null,
    hoursToDawn: null,
  };
  if (!reading) return out;
  out.time = clockText(reading);
  if (reading.dawn === reading.dusk) return out;
  const now = reading.hour + (reading.minute + reading.second / 60) / 60;
  const until = (target) => {
    const ahead = (target - now) % reading.hoursPerDay;
    return tenths(Number(ahead > 0 ? ahead : ahead + reading.hoursPerDay) || 0);
  };
  if (night) out.hoursToDawn = until(reading.dawn);
  else out.hoursToDusk = until(reading.dusk);
  return out;
}

/**
 * The tooltips of the turn tracker's four figures, each saying where its figure
 * came from: its named parts with the party's own numbers, and the page that
 * prints the procedure. A figure whose imported part is missing (the rest
 * limit) carries the page reference alone. Strings assembled at render, for
 * `data-tooltip-text`.
 * @param {object} formation
 * @param {object} delve `strip.delve`, as `buildStripView` has filled it
 * @param {string} mode The travel mode; a city's turn distance is its pace's, so
 *   the carry figure names no round length there.
 * @returns {{speed: string, elapsed: string, rest: string, carry: string}}
 */
export function delveTips(formation, delve, mode) {
  const say = makeLoc(STRIP_TIP_PREFIX);
  const cite = game.i18n.localize("ACKS-FORMATION.strip.tip.refExploration");

  const setter = paceSetterNote(formation);
  const speedParts = [];
  if (setter) {
    speedParts.push(say("speedSetter", { name: setter.name, how: setter.how, feet: setter.speed }));
    // Only the dark lowers the party's figure below its slowest member's.
    if (delve.speed < setter.speed) speedParts.push(say("speedDark", { feet: delve.speed }));
  }
  const combat = delve.combatSpeed;
  if (delve.hurried) speedParts.push(say(combat == null ? "speedHurriedBare" : "speedHurried", { combat, feet: delve.effSpeed }));
  else if (combat != null) speedParts.push(say("speedCombat", { combat }));

  const restCite = game.i18n.localize("ACKS-FORMATION.strip.tip.refRest");
  const rest = delve.restMax == null
    ? restCite
    : say("rest", { since: delve.sinceRest ?? 0, max: delve.restMax, cite: citeOf(FORMATION_DOC, "restInterval") ?? game.i18n.localize("ACKS-FORMATION.app.lightJudgeTable") });

  const feet = delve.carryFeet ?? 0;
  const perTurn = roundsPerTurn();
  const roundFeet = mode === "delve" && delve.effSpeed > 0 ? tenths(delve.effSpeed / perTurn) : null;
  return {
    speed: speedParts.length ? say("speed", { parts: speedParts.join(" · "), cite }) : cite,
    elapsed: say("elapsed", { turns: delve.turns ?? 0, time: delve.elapsed, rounds: delve.roundsPartial, perTurn, cite }),
    rest,
    carry: roundFeet == null
      ? say("carryBare", { feet, cite })
      : say("carry", { feet, round: roundFeet, speed: delve.effSpeed, rounds: perTurn, cite }),
  };
}

/**
 * The play surface's context, by mode: the clock strip on the mode tab, which
 * the frame's band, rails and heads read as well.
 *
 * Every mode carries the mode picker, the pause state, and the camp's supplies.
 * The delve and the city also carry the turn tracker's four stats (the city
 * keeps the turn clock); a journey carries the speed in miles, the day's walked
 * tally against its budget, the hex (the travel view's, so as the seat is
 * shown it), the next throw, the clock and the supplies; a city adds the
 * board's rate, tally and cadence lines.
 *
 * @param {object} formation
 * @param {number} speed  `partySpeed` in feet per turn (dark-free on a journey)
 * @param {object|null} [travelView]  `buildTravelView`'s result when the caller
 *   already has it, so the camp forecast and the city board are derived once
 */
export function buildStripView(formation, speed, travelView = null) {
  const t = travelOf(formation);
  const tv = travelView ?? buildTravelView(formation);
  const clock = formation.clock ?? {};
  const mode = t.mode;
  const loc = (key) => game.i18n.localize(key);

  const own = tv.camp ? null : campSupplies(formation, t);
  const stock = own ?? { forecast: tv.camp.forecast, short: tv.camp.short };
  const mouths = own ? mouthsView(own.mouths) : tv.camp.mouthsView;
  const tips = own ? supplyTips(own) : tv.camp;
  const strip = {
    mode,
    isDelve: mode === "delve",
    isJourney: mode === "journey",
    isSettlement: mode === "settlement",
    modeLabel: loc(STRIP_MODES[mode]),
    modeOptions: Object.entries(STRIP_MODES).map(([value, label]) => ({
      value, label: loc(label), selected: value === mode,
    })),
    // A journey honours only the Judge's own pause; the turn clock's flag is
    // the one the delve and the city read.
    paused: mode === "journey" ? clock.pausedBy === "judge" : Boolean(clock.paused),
    // `known` is false for an order with no mouths in it, whose days are null.
    supplies: {
      known: stock.forecast.foodDays != null,
      foodDays: stock.forecast.foodDays,
      waterDays: stock.forecast.waterDays,
      short: stock.short,
      // Who eats: the total both figures divide by and the Mouths cell reads, with a row per member.
      mouths,
      // The packs' parts, one line per item carried, for the rail cell's tooltip.
      tip: [tips.foodTip, tips.waterTip].filter(Boolean).join("\n"),
      // The same parts a figure each, for the Camp tab's Food and Water chips.
      foodTip: tips.foodTip ?? "",
      waterTip: tips.waterTip ?? "",
    },
  };

  if (mode !== "journey") {
    strip.delve = {
      speed,
      effSpeed: effectiveSpeed(formation),
      hurried: isHurried(formation),
      // Feet per round: the pace-setting member's own figure as the system derives it; null leaves the cell blank.
      combatSpeed: partyCombatSpeed(formation),
      turns: clock.turnsTotal,
      elapsed: formatTurns(clock.turnsTotal),
      roundsPartial: clock.roundsPartial ?? 0,
      sinceRest: clock.turnsSinceRest,
      restMax: restInterval(formation),
      restOn: restEnforced(),
      winded: Boolean(clock.winded),
      carryFeet: clock.carryFeet,
      roundsPerTurn: roundsPerTurn(),
    };
    strip.delve.tips = delveTips(formation, strip.delve, mode);
  }

  if (mode === "settlement") {
    const s = tv.settlement ?? {};
    strip.settlement = {
      clockLine: s.clockLine ?? "",
      rateBlocks: s.rateBlocks,
      rateTip: s.rateTip,
      blocksUnpriced: Boolean(s.blocksUnpriced),
      straggling: Boolean(s.straggling),
      headcount: s.headcount,
      blocks: s.blocks,
      turns: s.turns,
      lost: Boolean(s.lost),
      cadenceLine: s.cadenceLine ?? "",
      cadence: s.cadence ?? null,
      cadenceMissing: Boolean(s.cadenceMissing),
      unpricedIntent: Boolean(s.unpricedIntent),
      poiTargets: s.poiTargets ?? 0,
    };
  }

  if (mode === "journey") {
    const readout = travelReadout(formation, speed);
    // Null while the expedition figures are not imported: the strip says so
    // rather than print a zero for a speed nobody priced.
    const milesPerHour = readout.milesPerHour ?? null;
    const sailing = sailingReadout(formation, speed);
    const { budget } = readout;
    const scene = getPartyScene(formation);
    // The cadence the engine spends by: the territory where the party REALLY
    // is (`spendJourneyMiles` reads the same), not the one it believes in.
    const cadence = cadenceOf({
      isHex: scene ? isHexScene(scene) : false,
      milesPerCell: scene ? sceneMilesPerCell(scene) : 0,
      mileHex: cadenceMilesFor(trueTravelOf(formation).territory),
    });
    const left = cadence.by === "miles" ? Math.max(0, cadence.miles - (Number(t.day.cadenceCarry) || 0)) : null;
    let next;
    // A player shown unknown country is shown no countdown either: the miles
    // to the next throw are the territory's, and would name it.
    if (tv.blank && !tv.shownUnknown) next = "";
    else if (cadence.by === "grid") next = loc("ACKS-FORMATION.strip.onEnteringHex");
    else if (cadence.by === "miles") next = `${tenths(left)} ${loc("ACKS-FORMATION.travel.milesShort")}`;
    else next = "";

    strip.speed = {
      milesPerHour: sailing ? sailing.said : milesPerHour,
      milesPerDay: readout.milesPerDay ?? null,
      hexesPerDay: readout.hexesPerDay ?? null,
      camp: Boolean(readout.camp),
      // The factors the figure was derived from, for the cell's tooltip. A ×1
      // factor says nothing, except the NOTE parts (a washed-out road),
      // whose whole point is explaining a silence. A part
      // that only says a table is missing (`missing`) is left out. The
      // last part is where the expedition figures came from.
      partsLine: sailing ? sailing.paceLine : [
        `${readout.feet}'/${loc("ACKS-FORMATION.app.turn")}`,
        ...(readout.parts ?? [])
          .filter((p) => !p.missing && (p.factor !== 1 || p.note))
          .map((p) => {
            // A zone's own figure names the zone and, where its row cites one, the page.
            const label = p.zone === undefined
              ? loc(`ACKS-VEHICLES.reason.${p.key}`)
              : game.i18n.format(p.cite ? "ACKS-VEHICLES.reason.terrain.zoneCited" : "ACKS-VEHICLES.reason.terrain.zone", { zone: p.zone, cite: p.cite });
            return p.note && p.factor === 1 ? label : `${label} ×${fractionLabel(p.factor)}`;
          }),
        readout.expeditionTip,
      ].join(" · "),
    };
    strip.atSea = Boolean(sailing);
    strip.walked = { miles: tenths(Number(t.day.miles) || 0), hours: tenths(Number(t.day.hours) || 0) };
    // A day nobody could price (its pace's hours, or the speed, not imported)
    // carries no budget: the tile says so instead of "of 0 h".
    strip.budget = {
      priced: budget.hours != null && budget.miles != null,
      hours: budget.hours == null ? null : tenths(budget.hours),
      miles: budget.miles == null ? null : tenths(budget.miles),
    };
    strip.spent = dayIsSpent(t.day, budget);
    // The hex as the seat is shown it: the travel view's, blank while the
    // Judge shows the party nothing of where it stands.
    strip.hex = { label: tv.hex ?? "", entered: t.day.hexesEntered ?? 0 };
    strip.cadence = {
      by: cadence.by,
      miles: cadence.miles,
      missing: cadence.missing ?? null,
      next,
      nextMiles: left == null ? null : tenths(left),
    };
    strip.clock = journeyClock(t);
    strip.dayCount = t.dayCount;
  }
  return strip;
}

/**
 * A distance the settlement board prints beside the scene's own unit.
 * Precision follows magnitude: a whole number at 10 and over, one decimal
 * from 1 up to 10, two significant digits below 1. A genuine zero prints
 * zero. See docs/formation/DECISIONS.md, "Settlement distances round by
 * magnitude, not by a fixed decimal count".
 */
function unitFigure(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n === 0) return 0;
  const size = Math.abs(n);
  if (size >= 10) return Math.round(n);
  if (size >= 1) return tenths(n);
  // `floor(log10)` is the place of the leading digit; one more keeps the second.
  const places = Math.min(1 - Math.floor(Math.log10(size)), 20);
  return Number(n.toFixed(places));
}

/**
 * What the panel says of the clock under the hour picker: the reading the
 * board follows, or the reading the Judge's word stands in for, or that the
 * world keeps no calendar to read. `clock` is `clockReading()`'s answer.
 */
function clockLine(board, clock) {
  const time = clockText(clock);
  if (board.hour !== "clock") return clock ? game.i18n.format("ACKS-FORMATION.settlement.clock.overridden", { time }) : "";
  if (!clock) return game.i18n.localize("ACKS-FORMATION.settlement.clock.unread");
  return game.i18n.format(`ACKS-FORMATION.settlement.clock.${clock.dark ? "night" : "day"}`, {
    time, dawn: clock.dawn, dusk: clock.dusk,
  });
}

/** Why a city turn owes no navigation throw, keyed by `citySpec`'s reason. */
const NO_THROW_REASONS = Object.freeze({
  route: "noThrowRoute",
  pace: "noThrowPace",
  stationary: "noThrowStationary",
});

/**
 * The settlement board's context: the two pickers, the derived block rate with
 * its factors named, and the turn's navigation prospect. Every unpriced
 * answer carries the reason it is unpriced. See docs/formation/DECISIONS.md,
 * "A figure that never arrived is never shown as a zero".
 */
function buildSettlementView(formation, t) {
  const s = t.settlement;
  const opt = (value, label, selected) => ({ value, label, selected });
  const loc = (key) => game.i18n.localize(key);
  // The SAME count the tick straggles by: bodies, a stack counting the ones it
  // holds. A marching order keeps blank cells for the ranks a Judge has left
  // open, and counting them puts a straggling tier on the panel that the turn
  // never applies.
  const heads = partyHeadcount(formation ?? {});

  // A party staying put covers no ground, never navigates, and is thrown for
  // by the DAY. The tick branches on exactly this; a panel that did not would
  // show a holed-up party a block rate and a navigation target it is not
  // subject to, which reads as the tick forgetting to apply them.
  // Where the party actually is, by the two readers the tick consults: the road
  // drawn under the token, then the picker. A panel showing the picker's
  // cadence while the tick used the road's reads as the tick ignoring the panel.
  const { road, here } = streetUnder(formation, s);

  const stationary = Boolean(SETTLEMENT_LOCATIONS[here.where]?.stationary);
  const rate = stationary ? { blocks: 0, parts: [] } : blocksPerTurn({ pace: s.pace, headcount: heads });
  const spec = stationary
    ? { throws: false, reason: "stationary" }
    : citySpec({ pace: s.pace, route: s.route });

  // What a Judge has drawn over the ground the party is standing on — the SAME
  // two lookups the tick resolves the cadence with, so the panel can never show
  // a rhythm the tick does not also use. Reading both from one lookup avoids a
  // panel that asked only the street while the turn also asked the zone.
  // The hour as the next turn will resolve it: the board's own word, or the
  // world clock's reading, which the panel also prints beside the picker so a
  // cadence that changed at dusk is explained where it is shown. It is read
  // before the zones, which state a target after dark.
  const clock = clockReading();
  const night = isNightOf(s.hour, clock?.dark);
  const zoneHit = delveZones(formation, { night });
  const districtHit = findDistrict(formation);
  const zone = zoneHit.fields;
  const district = districtHit?.behavior?.system ?? null;
  const cadence = resolveCityCadence(
    streetCadence({ where: here.where, night, intent: s.intent }),
    { zone, district, night, intent: s.intent, entryOnly: Boolean(zoneHit.cadence?.only) },
  );
  // WHERE the rhythm came from, so a zone or district override never reads as
  // the street's own number. The same reader the turn card uses, and per
  // FIGURE: the interval and the target can have different owners.
  const said = cadenceAttribution(cadence, {
    street: loc("ACKS-FORMATION.settlement.cadenceStreet"),
    zone: zoneHit.name,
    entry: zoneHit.cadence?.entry?.region?.name ?? "",
    district: districtHit?.region?.name ?? "",
  });
  const quiet = cityQuietBy({ answer: zoneAnswers(zoneHit.layers), district, scene: getPartyScene(formation) });
  const cadenceLine = quiet || (said ? game.i18n.format(said.key, said.data) : "");
  const districtName = districtHit?.region?.name ?? "";
  const reaction = districtReaction(district, { where: here.where });
  let districtReactionLine = "";
  if (reaction) {
    // A bare negative already reads as a penalty; a bare positive does not, so
    // the sign is written out rather than trusted to `Number#toString`.
    const modifier = reaction.modifier >= 0 ? `+${reaction.modifier}` : `${reaction.modifier}`;
    districtReactionLine = reaction.scope === "any"
      ? game.i18n.format("ACKS-FORMATION.settlement.district.reaction", { place: districtName, modifier })
      : game.i18n.format("ACKS-FORMATION.settlement.district.reactionWhere", {
          place: districtName, modifier, where: loc(SETTLEMENT_LOCATIONS[reaction.scope].label),
        });
  }

  // What the party's own movement is being timed by here. The scene answers,
  // so the panel and the tracker can never disagree about the rate.
  const scene = getPartyScene(formation);
  const blockFeet = sceneBlockFeet(scene);
  // The block size as the Judge typed it, and the turn's rate, both converted
  // to the scene's unit and rounded through the same `unitFigure` formatter.
  const turnFeet = unitFigure((turnDistance(formation, scene) || 0) / feetPerUnit(scene?.grid?.units));
  // The place the party is standing AT, and the quarter's own place — by the
  // location feature's readers, because which token is a place is that
  // feature's question. Read through its api, which is published at ready and
  // is always there by the time a sheet renders.
  const location = globalThis.acksExtras?.location;
  const placeHere = location?.here?.placeUnderParty?.(formation) ?? null;
  const districtPlace = districtHit?.region
    ? (location?.scenes?.locationOfRegion?.(districtHit.region) ?? null)
    : null;
  const poiTargets = scene ? (location?.here?.placesOnScene?.(scene) ?? []).length : 0;
  const mayView = (place) => Boolean(place?.testUserPermission?.(game.user, "LIMITED"));

  // Which list the next incident is read from, by the SAME order the turn
  // walks (`pickIncidentSource`), with every list named ahead of it that no
  // longer exists. Judge-only: it names tables the players cannot see. A
  // party with no token anywhere has no map to have said anything, so the
  // map's list is asked of the scene the party is on.
  const listLines = game.user?.isGM
    ? incidentRouting(
        pickIncidentSource({ district, zone: zoneAnswers(zoneHit.layers), wanted: s.wanted, city: sceneIncidents(scene) }),
        (uuid) => docOf(uuid)?.name ?? null,
      ).map((line) => ({
        warn: Boolean(line.warn),
        text: game.i18n.format(`ACKS-FORMATION.settlement.lists.${line.key}`, {
          ...line.data,
          ...(line.data.list ? { list: loc(`ACKS-FORMATION.settlement.lists.source.${line.data.list}`) } : {}),
        }),
      }))
    : [];

  return {
    ...s,
    // The SAME count `blocksPerTurn` straggles by, so a Judge asking why the
    // party is crowded here can be told the number rather than only the word.
    headcount: heads,
    // Null stays null — it is the silence `timedByBlocks` reads, not a size.
    blockFeet: blockFeet == null ? null : unitFigure(blockFeet),
    turnFeet,
    onMap: Boolean(scene),
    units: scene?.grid?.units ?? "",
    paceOptions: Object.entries(SETTLEMENT_PACES).map(([k, v]) => opt(k, loc(v.label), k === s.pace)),
    whereOptions: Object.entries(SETTLEMENT_LOCATIONS).map(([k, v]) => opt(k, loc(v.label), k === s.where)),
    routeOptions: Object.entries(ROUTE_KNOWLEDGE).map(([k, v]) => opt(k, loc(v.label), k === s.route)),
    hourOptions: Object.entries(HOUR_MODES).map(([k, v]) => opt(k, loc(v.label), k === s.hour)),
    // Whether it is dark for the NEXT turn, resolved the way the tick resolves
    // it, and what the clock says beside the picker: the reading it follows,
    // or the reading the Judge's word is standing in for.
    night,
    clockLine: clockLine(s, clock),
    intentOptions: Object.entries(SETTLEMENT_INTENTS).map(([k, v]) => opt(k, loc(v.label), k === s.intent)),
    conveyanceOptions: Object.entries(CONVEYANCES).map(([k, v]) => opt(k, loc(v.label), k === s.conveyance)),
    // Holing up is measured in DAYS, and the world clock credits them: a party
    // that is not going anywhere has no movement for the tracker to read.
    stationary,
    // Which layer priced the cadence below, so the readout can name the
    // quarter or the drawn zone instead of printing an overridden rhythm as
    // though it were the street's own.
    cadenceLine,
    // The district the party is standing in, or "" outside one.
    districtName,
    // Who set the hunted flag, when a faction's ledger did (hunt.mjs): The
    // city section names it under the Judge's own Hunted pill.
    huntedByName: hunterName(s),
    // How the quarter's own reputation reads here, or "" when the district is
    // silent about it (no district, no modifier, or a modifier owed somewhere
    // else in the quarter).
    districtReactionLine,
    // Where the party is standing, as a PLACE: the token under it and the
    // quarter's own place. Null is "nowhere in particular". Each is named to
    // everyone — the token on the map already names it — and opens only for a
    // seat that may view it: an imported place is owned by nobody until the
    // Judge shares it.
    placeHere: placeHere ? { uuid: placeHere.uuid, name: placeHere.name, canOpen: mayView(placeHere) } : null,
    districtPlace: districtPlace ? { uuid: districtPlace.uuid, name: districtPlace.name, canOpen: mayView(districtPlace) } : null,
    // How many places have a token on this map: what a walk can be made to.
    poiTargets,
    // Which list answers here, and which named lists are gone — `{text, warn}`
    // rows, already formatted.
    listLines,
    // Whether The city section has anything for the seat: the pickers and the
    // tracker are for a seat that owns a member, the places underfoot are the
    // table's.
    shown: Boolean(game.user?.isGM) || userOwnsMember(formation, game.user) || Boolean(districtName || placeHere || districtPlace),
    // The RATE, kept apart from the tally the spread above carries.
    rateBlocks: rate.blocks,
    rateTip: tableTip(SETTLEMENT_DOC, ["paces", "straggling"], [loc("ACKS-FORMATION.tip.blocks")]),
    blocksUnpriced: rate.blocks == null,
    straggling: (rate.parts ?? []).some((p) => p.key === "straggling"),
    throws: Boolean(spec.throws),
    // A suppressed throw says WHY: staying put, a known route, or a pace that
    // never gets lost.
    noThrowReason: spec.throws ? "" : loc(`ACKS-FORMATION.settlement.${NO_THROW_REASONS[spec.reason] ?? "noThrowPace"}`),
    navTarget: spec.throws ? spec.target : null,
    navModifier: spec.throws ? (spec.modifier ?? 0) : 0,
    navTip: tableTip(SETTLEMENT_DOC, ["navigation"], [loc("ACKS-FORMATION.tip.navigation")]),
    strayTip: tableTip(SETTLEMENT_DOC, ["navigation"], [loc("ACKS-FORMATION.tip.stray")]),
    navUnpriced: Boolean(spec.throws) && spec.target == null,
    unpricedIntent: Boolean(cadence?.unpricedIntent),
    // What a failed throw costs, named beside the throw itself rather than
    // only after the fact on the card: a Judge deciding whether to risk the
    // throw at all needs the price up front.
    stray: strayBlocks(),
    cadence,
    cadenceMissing: !cadence,
    // Blocks are timed only when the map declared a block size AND the
    // registry priced the pace; missing either falls back to walking speed.
    timedByBlocks: !stationary && Boolean(blockFeet) && rate.blocks != null,
    // The street the MAP says the party is on, when a road says so. The picker
    // stays on its own value — it is what the Judge typed, and a select that
    // silently re-pointed itself would hide the override rather than show it.
    whereFromRoad: here.from === "road",
    roadLine: here.from === "road"
      ? game.i18n.format(
          `ACKS-FORMATION.settlement.road.${road.name ? "here" : "hereUnnamed"}`,
          { road: road.name, where: loc(`ACKS-FORMATION.settlement.street.${here.where}`) },
        )
      : "",
    // Whether the last move was counted along the streets. Null until the party
    // has moved: a tracker claiming either of two measurements before one has
    // been made is naming a rate nothing used.
    measuredAlong: s.measuredAlong,
  };
}

/**
 * What the packs hold against the mouths in the order: the forecast the camp
 * block and the strip both print, read by the SAME readers the provisioning
 * uses (`foodDaysOf`, `mealsOf`) so the forecast and the meal can never
 * disagree about what is carried or who eats it. `actors` is every member's,
 * since every pack feeds the order; `mouths` is `mealsOf`, whose total the
 * forecast and both tips divide by, as the Mouths cell does.
 */
export function campSupplies(formation, t) {
  const mouths = mealsOf(formation ?? {});
  const actors = mouths.rows.map((r) => r.actor).filter(Boolean);
  const food = actors.reduce((n, a) => n + foodDaysOf(a), 0);
  const water = actors.reduce((n, a) => n + waterDaysOf(a), 0);
  const burden = heatBurden({ band: t.weather?.temperature ?? "" });
  const forecast = provisionForecast({ mouths: mouths.rows.map((r) => r.bodies), food, water, waterNeed: burden.waterNeed });
  return {
    actors,
    mouths,
    burden,
    forecast,
    short: (forecast.foodDays != null && forecast.foodDays < 1)
      || (forecast.waterDays != null && forecast.waterDays < 1),
  };
}

/** A figure in days as the camp prints it: two places at most, no trailing zeros. */
const daysLabel = (n) => String(Math.round(Number(n) * 100) / 100);

/** The glyph each day-kind tile carries. */
const DAY_KIND_ICONS = Object.freeze({
  march: "fa-solid fa-person-walking",
  forced: "fa-solid fa-person-running",
  camp: "fa-solid fa-campground",
});

/** The kinds of provision each camp figure counts: the food figure takes hunted game too, as `foodDaysOf` does. */
const CAMP_KINDS = Object.freeze({ food: ["food", "hunt"], water: ["water"] });

/**
 * Every provision item the actors carry that reads as one of `kinds` and still
 * holds a unit, as `{actor, item, provision}`: the one walk the camp's
 * tooltips and its vessel list share, over the same reader the forecast uses.
 */
function carriedProvisions(actors, kinds) {
  const rows = [];
  for (const actor of actors) {
    for (const item of actor.items ?? []) {
      const provision = provisionOf(item);
      if (provision && provision.units > 0 && kinds.includes(provision.kind)) rows.push({ actor, item, provision });
    }
  }
  return rows;
}

/** The page reference naming where a provision kind's size is printed; game reads as food. */
const provisionCite = (kind) => game.i18n.localize(`ACKS-EQUIPMENT.itemSheet.provision.cite.${kind === "water" ? "water" : "food"}`);

/** The word saying where an item's size came from, in the item sheet's own words. */
function sizeSourceWord(provision) {
  const key = { declared: "sourceHand", page: "sourcePage", name: "sourceName", foraged: "sourceForaged" }[provision.sizeSource];
  return game.i18n.format(`ACKS-EQUIPMENT.itemSheet.provision.${key}`, { cite: provisionCite(provision.kind) });
}

/**
 * The tooltip of the camp's Food or Water figure: the parts, each named, with
 * this party's own numbers. A first line gives the figure, the person-days the
 * packs pool and the mouths; then one line per sized item carried (its size
 * and where the size came from, and for a vessel what is left), then one per
 * item carried with no size, with the page that prints it; found water is
 * named as such, with the days it holds. Water adds the
 * need per person where today's weather raises it.
 */
function provisionTip(kind, actors, { figure, pooled, mouths, need = 1 }) {
  const t = makeLoc(CAMP_TIP_PREFIX);
  const lines = [t("head", {
    kind: game.i18n.localize(`ACKS-FORMATION.camp.${kind}`),
    figure: figure ?? "—",
    pooled: daysLabel(pooled),
    mouths,
  })];
  for (const { actor, item, provision } of carriedProvisions(actors, CAMP_KINDS[kind])) {
    const base = { member: actor.name, item: item.name, units: provision.units };
    if (!provision.sized) lines.push(t("unsized", { ...base, cite: provisionCite(provision.kind) }));
    else if (isFoundWater(item, provision)) lines.push(t("found", { ...base, left: daysLabel(provision.left) }));
    else if (provision.kind === "water") {
      lines.push(t("sizedWater", { ...base, perUnit: daysLabel(provision.perUnit), left: daysLabel(provision.left), source: sizeSourceWord(provision) }));
    } else lines.push(t("sized", { ...base, perUnit: daysLabel(provision.perUnit), source: sizeSourceWord(provision) }));
  }
  if (kind === "water" && need > 1) lines.push(t("need", { need: daysLabel(need) }));
  return lines.join("\n");
}

/** The parts of the two supply figures for a `campSupplies` read: what the packs pool and the mouths counted, one line per item carried. */
function supplyTips({ actors, mouths, burden, forecast }) {
  const food = actors.reduce((n, a) => n + foodDaysOf(a), 0);
  const water = actors.reduce((n, a) => n + waterDaysOf(a), 0);
  return {
    foodTip: provisionTip("food", actors, { figure: forecast.foodDays, pooled: food, mouths: mouths.total }),
    waterTip: provisionTip("water", actors, { figure: forecast.waterDays, pooled: water, mouths: mouths.total, need: burden.waterNeed }),
  };
}

/**
 * The mouths as a view carries them, with no document in it: `{total, rows}`,
 * a row `{name, bodies, stack}` for every one `mealsOf` read, those that
 * eat none (the dead, a vehicle, an empty stack) included at zero.
 */
const mouthsView = ({ total, rows }) => ({
  total,
  rows: rows.map((r) => ({ name: mealName(r), bodies: r.bodies, stack: isGroupActor(r.actor) })),
});

/** The rungs of a ladder as `<option>` rows, the member's own marked selected. */
const rungOptions = (rungs, current) => Object.entries(rungs).map(([value, { label }]) => ({
  value, label: game.i18n.localize(label), selected: value === current,
}));

/**
 * The select that picks who throws the party's water: each member who may, the
 * party's best marked in its text and selected, and for the Judge each member's
 * own target and modifier beside the name. Where no member who may throw holds
 * the party's figure (`forageSpecsOf`, `best` -1) the first option is "the
 * party's best", and it is the one selected. Null with fewer than two members to choose between. The
 * pick is read from the control when the press is made and stored nowhere.
 * @param {object} formation
 * @param {object} t  `travelOf(formation)`
 * @param {object} common  `forageSpecsOf`'s shared inputs for the water kind
 * @returns {{label: string, tip: string, options: {value: string, label: string, selected: boolean}[]}|null}
 */
function throwerPick(formation, t, common) {
  const throwers = forageThrowers(formation, t);
  const { own, best } = forageSpecsOf(common, throwers);
  const eligible = throwers.map((f, n) => ({ f, n })).filter(({ f }) => f.eligible);
  if (eligible.length < 2) return null;
  const fmt = (key, data) => game.i18n.format(key, data);
  const judge = Boolean(game.user?.isGM);
  const options = eligible.map(({ f, n }) => {
    const name = n === best ? fmt("ACKS-FORMATION.forageRun.best", { name: f.actor.name }) : f.actor.name;
    const figure = judge && own[n].ok ? ` · ${fmt("ACKS-FORMATION.camp.throw", { target: own[n].target, modifier: own[n].bonus })}` : "";
    return { value: f.actor.id, label: name + figure, selected: n === best };
  });
  if (best < 0) options.unshift({ value: "", label: fmt("ACKS-FORMATION.forageRun.pooledOption"), selected: true });
  const cite = citeOf("foraging", "targets");
  return {
    label: game.i18n.localize("ACKS-FORMATION.forageRun.thrower"),
    tip: [game.i18n.localize("ACKS-FORMATION.forageRun.throwerTip"), cite].filter(Boolean).join(" · "),
    options,
  };
}

/**
 * The hunt line's figures: a Survival holder hunts on a figure of their own, so it carries the lowest modifier and, where they differ, the highest (`bonusTop`).
 * @param {unknown} territory
 * @param {unknown[]} survivals who of the order holds Survival
 */
function huntLine(territory, survivals) {
  const [low, top = low] = [false, true].filter((held) => survivals.includes(held)).map((survival) => huntSpec({ territory, survival }));
  return low ? { ...low, bonusTop: top.bonus, varies: low.ok && low.bonus !== top.bonus, tip: tableTip("foraging", ["huntTarget", "huntTerritory", "survivalBonus"], [game.i18n.localize("ACKS-FORMATION.tip.hunt")]) } : null;
}

/**
 * The camp: what the party is living on, and who is going without — one
 * section, since a Judge asks how long the packs last, who is going short,
 * and whether tonight's foraging is worth the hours together. `milesPerDay` is
 * the expedition's march day (`expeditionMiles`), which prices a search hour.
 * `stock` is the Judge's `hexStockView`, or null for a player: the search
 * selects (`presentOptions`, `targetOptions`) and the point names in them are
 * built only from it.
 *
 * `foodTip` and `waterTip` are the parts of the two figures (`provisionTip`).
 * `forage` is a row per kind the day board set aside; the water row carries
 * `thrower` (`throwerPick`) where the order has members to choose between.
 * `mouths` is the total both divide by (`mealsOf`), `mouthsView` its rows.
 * `vessels` is a row per water vessel a member carries, as `provisionOf` reads
 * it, found water left out since it is no container; `canRefill` says this seat owns at least one member, whose vessels the
 * Refill press fills. `members` is every member's hunger and thirst rung, the
 * word for each and, where this seat owns the member (`editable`), the
 * options of its rung menus; `handSet` marks a rung a hand set. Exposure and
 * lost Constitution ride as a trailing note.
 */
function buildCampView(formation, t, milesPerDay = 0, stock = null) {
  const supplies = campSupplies(formation, t);
  const { actors, mouths, burden, forecast, short } = supplies;
  const loc = (key, data) => game.i18n.format(key, data);

  const { foodTip, waterTip } = supplyTips(supplies);

  const vessels = carriedProvisions(actors, CAMP_KINDS.water).filter(({ item, provision }) => !isFoundWater(item, provision)).map(({ actor, item, provision }) => {
    const unsized = !provision.sized;
    const full = unsized ? null : tidy(provision.units * provision.perUnit);
    const empty = !unsized && provision.left <= EPSILON;
    let status;
    if (unsized) status = loc("ACKS-FORMATION.camp.vessels.unsized", { cite: provisionCite("water") });
    else if (empty) status = loc("ACKS-FORMATION.camp.vessels.empty");
    else status = loc("ACKS-FORMATION.camp.vessels.left", { left: daysLabel(provision.left), full: daysLabel(full) });
    // Where the figure comes from: the unit count, the size of a unit and where that size was read.
    const tip = unsized ? "" : loc("ACKS-FORMATION.camp.vessels.tip", {
      units: provision.units, perUnit: daysLabel(provision.perUnit), source: sizeSourceWord(provision),
    });
    return {
      member: actor.name, actorId: actor.id, item: item.name, itemId: item.id, units: provision.units,
      left: unsized ? null : provision.left, full, empty, unsized, cite: unsized ? provisionCite("water") : "", status, tip,
    };
  });

  // Every member is listed: a rung is a control, and the Judge needs the
  // well-fed beside the starving to set either by hand.
  const members = mouths.rows.filter((r) => r.actor).map((row) => {
    const { actor: a } = row;
    const state = survivalStateOf(a);
    const editable = Boolean(a.isOwner);
    return {
      actorId: a.id,
      name: mealName(row),
      nourishment: state.nourishment,
      hydration: state.hydration,
      nourishmentLabel: loc(NOURISHMENT[state.nourishment].label),
      hydrationLabel: loc(HYDRATION[state.hydration].label),
      nourishmentOptions: editable ? rungOptions(NOURISHMENT, state.nourishment) : [],
      hydrationOptions: editable ? rungOptions(HYDRATION, state.hydration) : [],
      editable,
      handSet: { ...state.handSet },
      exposureLabel: state.exposure === "sheltered" ? "" : loc(EXPOSURE[state.exposure].label),
      conLost: state.conLost,
      scurvy: state.scurvy,
    };
  });

  // What the picked slots could actually yield tonight.
  // The day board stores its picks as `activities` — reading a `slots` that
  // no writer ever sets leaves this list permanently empty, which reads as a
  // party that chose no ancillary work rather than as a broken lookup.
  const slots = Array.isArray(t.day?.activities) ? t.day.activities : [];
  // Each forager's throw is priced on its own Survival and its head's
  // willingness to steal (`forageSpecsOf`); the water line also offers who
  // throws the party's water (`throwerPick`). The line shows the lowest modifier
  // the order's throws carry and, where they differ, the highest (`bonusTop`);
  // the party's one throw (`perParty`) shows its own.
  const traits = mouths.rows.filter((r) => r.actor && !r.crew).map(({ member, actor }) => ({
    survival: holdsSurvival(actor),
    willingToSteal: headOf(t.camp.heads[member.actorId]).steal,
  }));
  const kinds = ["food", "water", "firewood"].filter((k) => slots.includes("forage") || k === "food");
  const fx = weatherEffects(conditionsOf(t.weather), { terrain: t.ground });
  const forage = slots.includes("forage")
    ? kinds.map((kind) => {
        const common = {
          kind, terrain: t.ground, territory: t.territory,
          standingWater: standingWaterOf(t),
          weather: foragePenalty(fx, kind),
        };
        const { own, party } = forageSpecsOf(common, traits);
        const priced = party.ok && !party.automatic;
        const bonuses = party.perParty || !own.length ? [party.bonus] : own.map((s) => s.bonus);
        const spec = priced ? { ...party, bonus: Math.min(...bonuses), bonusTop: Math.max(...bonuses) } : party;
        return {
          kind,
          label: game.i18n.localize(FORAGE_KINDS[kind].label),
          ...spec,
          tip: tableTip("foraging", ["targets", "forageTerrain", "forageTerritory", "survivalBonus"], [loc("ACKS-FORMATION.tip.forage")]),
          varies: priced && spec.bonus !== spec.bonusTop,
          unpriced: !spec.ok,
          ...(kind === "water" && priced ? { thrower: throwerPick(formation, t, common) } : {}),
        };
      })
    : [];
  const hunt = slots.includes("hunt") ? huntLine(t.territory, traits.map((f) => f.survival)) : null;

  const search = slots.includes("search")
    ? {
        ...searchSpec({ milesPerDay: milesPerDay ?? null, terrain: t.ground, weather: throwPenalty(fx, "searching") }),
        tip: tableTip("searching", ["targets"], [loc("ACKS-FORMATION.tip.search")]),
      }
    : null;

  // The Judge's two search answers. The stock is offered only where the hex
  // holds one, and is then the default; the point list is the unfound ones.
  // The record's word is selected where the hex still offers it, so the
  // choice survives the re-render its own submit makes; one it no longer
  // offers (the stock of an unstocked hex, a point since found) falls back.
  const presentOptions = [];
  const targetOptions = [];
  if (stock) {
    const said = t.camp.present;
    const answer = said && (said !== "stock" || stock.stocked) ? said : (stock.stocked ? "stock" : "no");
    for (const value of ["stock", "yes", "no"]) {
      if (value === "stock" && !stock.stocked) continue;
      presentOptions.push({
        value, label: game.i18n.localize(`ACKS-FORMATION.searchRun.presentOptions.${value}`), selected: value === answer,
      });
    }
    const unfound = stock.points.filter((p) => !p.found);
    const wanted = ["anything", "elsewhere", ...unfound.map((p) => p.id)].includes(t.camp.target) ? t.camp.target : "anything";
    targetOptions.push(
      { value: "anything", label: game.i18n.localize("ACKS-FORMATION.searchRun.lookingAnything"), selected: wanted === "anything" },
      ...unfound.map((p) => ({ value: p.id, label: p.name || p.kindLabel, selected: wanted === p.id })),
      { value: "elsewhere", label: game.i18n.localize("ACKS-FORMATION.searchRun.lookingElsewhere"), selected: wanted === "elsewhere" },
    );
  }

  return {
    mouths: mouths.total,
    mouthsView: mouthsView(mouths),
    forecast,
    waterNeed: burden.waterNeed,
    thirstyWeather: burden.waterNeed > 1,
    short,
    foodTip,
    waterTip,
    vessels,
    anyVessels: vessels.length > 0,
    canRefill: actors.some((a) => a.isOwner),
    members,
    foraged: foragedView(formation),
    forage,
    hunt,
    search,
    presentOptions,
    targetOptions,
    searchesHeld: searchesAvailable({ slots, forced: t.day?.kind === "forced" }),
    // The camp's declarations. `waterAuto` is the standing-water answer the
    // rest of the record already gives (a followed river, a river pick), so the
    // Camp tab can say the water is at hand without the box being ticked.
    water: t.camp.water,
    waterAuto: standingWaterOf({ ...t, camp: { ...t.camp, water: false } }),
  };
}

/**
 * The context of the Judge's declarations (the titled sections of the mode
 * tab, the Judge's tab and the Sightings tab). Outside a journey or a city it
 * is only the mode; inside a journey it is the pickers, the day board, the
 * camp, the hex trace, the GM-only lost state, and the newest slice of the log;
 * inside a city, the board's pickers and place lines. What the strip prints
 * (speed, the walked tally, the clock) is `buildStripView`'s.
 *
 * The hex is the one the party BELIEVES it stands in — the party token's —
 * and `travel.shown` decides what of it a seat is shown, the same on every
 * seat: the hex drawn on the plate (`plate`), its label (`hex`) and the
 * country's cards; or, `unknown`, a blank plate, no label and the one
 * "Unknown country" line (`blank`, and `shownUnknown` on the Judge's copy).
 * `hexField` is the head's hex field: the record's own label on the Judge's
 * seat, so a blank never submits over it; on a player's seat the label the
 * party believes, which is blank while the party is shown unknown country.
 *
 * `asPlayer` builds what a player's seat gets: no stock (the points the party
 * found are its `found`), no Judge's marks on the cards, none of the Judge
 * tab's context. A Judge's view carries that context as `judge`
 * (`buildJudgeTravel`), whose preview of a player's rendering is this
 * function's own `asPlayer` branch.
 *
 * @param {object} formation
 * @param {{asPlayer?: boolean}} [options]  `asPlayer` defaults to the seat's own
 */
export function buildTravelView(formation, { asPlayer = !game.user?.isGM } = {}) {
  const t = travelOf(formation);
  const isJourney = t.mode === "journey";
  const isSettlement = t.mode === "settlement";
  const blank = isJourney && t.shown === "unknown";
  const standing = isJourney ? standingLabel(formation, t) : t.hex.label;
  const view = {
    isJourney, isSettlement, mode: t.mode,
    // The bends the day has walked, in hexes. Shown apart from the march so the
    // road's cost and its benefit stay legible as two different things.
    winding: Number(t.day?.winding) || 0,
    dayCount: t.dayCount, hex: blank ? "" : standing, hexField: asPlayer ? (blank ? "" : standing) : t.hex.label, hexesEntered: t.day?.hexesEntered ?? 0,
    shown: t.shown,
    blank,
    shownUnknown: blank && !asPlayer,
  };
  if (isSettlement) return { ...view, settlement: buildSettlementView(formation, t) };
  if (!isJourney) return { ...view, camp: buildCampView(formation, underRoof(t)) };
  view.plate = believedPlate(formation, t, { judge: !asPlayer, blank, hexLabel: standing });
  // The Judge's "This hex" block; a player's view carries none of the stock,
  // only the points the party has found (`found`).
  view.hexStock = asPlayer ? null : hexStockView(formation);
  view.found = asPlayer ? foundPointsView(formation) : null;
  view.camp = buildCampView(formation, t, expeditionMiles(formation), view.hexStock);

  const opt = (value, label, selected) => ({ value, label, selected });
  // The country as read: four cards, the climate the Sky tab reads, and
  // the table the encounters draw on. The band's chips read the two lists.
  const country = buildCountryView(formation, t, { judge: !asPlayer });
  view.country = blank ? { unknown: true, cards: [], climate: country.climate, encountersDrawOn: null } : country;
  view.territories = TERRITORY_KEYS.map((value) =>
    opt(value, game.i18n.localize(`ACKS-FORMATION.travel.territory.${value}`), value === t.territory));
  view.followingOptions = FOLLOWING_KINDS.map((value) =>
    opt(value, game.i18n.localize(`ACKS-FORMATION.travel.following.${value}`), value === t.following));
  view.weather = buildWeatherView(t, opt, view.country.climate);
  view.wheels = wheelRefusals(formation, t);
  // The Sky group's pickers are drawn for a seat that owns a member; any other
  // seat sees it only for what it already told the table (the chips, the night
  // band, a wagon that cannot roll).
  view.skyShown = !asPlayer || userOwnsMember(formation, game.user)
    || Boolean(view.weather.chips.length || view.weather.night || view.wheels.length);

  // How the order moves. The flight fields appear only for a flier, because
  // hours aloft mean nothing to a party on foot and an always-visible field
  // that never applies reads as one the Judge forgot to fill.
  view.movement = t.movement;
  view.arrangement = buildMovementView(formation, t);
  view.flying = t.movement.mode === "flying";
  view.flightLoads = Object.entries(FLIGHT_LOADS).map(([value, cfg]) =>
    opt(value, game.i18n.localize(cfg.label), value === t.movement.load));

  view.sea = seaView(formation, { judge: !asPlayer, supplies: view.camp });

  // The day's kind as a row of tiles, one pressed.
  view.dayKinds = Object.entries(DAY_KINDS).map(([key, cfg]) => ({
    key,
    label: game.i18n.localize(cfg.label),
    icon: DAY_KIND_ICONS[key] ?? "fa-solid fa-sun",
    pressed: key === t.day.kind,
  }));
  view.forced = Boolean(DAY_KINDS[t.day.kind]?.consumesAncillary);
  const activityOptions = Object.entries(ANCILLARY_ACTIVITIES).filter(([, cfg]) => !cfg.declared).map(([value, cfg]) => ({
    value,
    label: game.i18n.localize(cfg.label),
  }));
  const activityLabel = (value) => game.i18n.localize(ANCILLARY_ACTIVITIES[value]?.label ?? "");
  // With the slot count not imported the board draws no slot, whatever the
  // stored day carries, and the marker beside it stays blank; with it imported
  // the day's own slots are drawn, as many as it was made with.
  view.slotsNotImported = ancillarySlots(formation) == null;
  view.slotTip = [game.i18n.localize("ACKS-FORMATION.travel.slotHint"), ancillarySlotsProvenance(formation)].filter(Boolean).join(" · ");
  view.slots = (view.slotsNotImported ? [] : t.day.activities ?? []).map((value, index) => ({
    index,
    number: index + 1,
    options: activityOptions.map((o) => ({ ...o, selected: o.value === value })),
    empty: value == null,
    // What a filled box holds, shown as a word; `kept` is a box nothing may take
    // the activity off of (a forced march spends it, a resolved one is done).
    activity: value == null ? "" : activityLabel(value),
    done: Boolean(t.day.done?.[index]),
    kept: view.forced || Boolean(t.day.done?.[index]),
  }));
  // Confirm the day: who called the plan settled, as a word to the table.
  const confirmed = t.day.confirmed;
  view.dayConfirm = {
    confirmed: Boolean(confirmed),
    text: confirmed
      ? game.i18n.format("ACKS-FORMATION.dayConfirm.confirmedBy", { name: game.users?.get(confirmed.by)?.name ?? "?" })
      : game.i18n.localize("ACKS-FORMATION.dayConfirm.not"),
  };
  // The day's own declaration: traps managed.
  view.traps = t.day.traps;
  view.hourOptions = Object.entries(HOUR_MODES).map(([value, cfg]) =>
    opt(value, game.i18n.localize(cfg.label), value === t.hour));
  // ONE lost view: the fields the episode needs and the fields the panel
  // needs are the same object, filled once.
  const drift = driftSummary(t.lost, t.dayCount);
  const phase = t.lost.phase ?? null;
  view.lost = {
    active: phase === "astray",
    aware: phase === "aware",
    open: Boolean(phase),
    // A shadow standing with no episode open: an earlier ending left it, and
    // the panel's closing buttons still retire it.
    leftover: !phase && !asPlayer ? shadowsOf(formation.id).length > 0 : false,
    judgeNote: t.lost.judgeNote ?? "",
    days: drift?.days ?? 0,
    fakedHexes: drift?.fakedHexes ?? 0,
    hasHex: t.hex?.i != null && t.hex?.j != null,
  };
  // A party shown unknown country is shown no hex on its past days either:
  // the log's rows are named by the hex they ended in.
  const finished = travelDays(formation, 10);
  view.logLink = finished.link;
  view.log = finished.days.map((e) => ({
    ...e,
    hex: blank ? "" : e.hex,
    kindLabel: game.i18n.localize(DAY_KINDS[e.dayKind]?.label ?? STRIP_MODES[e.dayKind] ?? DAY_KINDS.march.label),
    weatherLine: [e.weather?.temperature, e.weather?.precipitation, e.weather?.wind]
      .map((k) => TEMPERATURE_BANDS[k] ?? PRECIPITATION_KINDS[k] ?? WIND_BANDS[k])
      .filter(Boolean)
      .map((cfg) => game.i18n.localize(cfg.label))
      .join(" · "),
  }));
  if (!asPlayer) view.judge = buildJudgeTravel(formation, t);
  return view;
}

/* -------------------------------------------- */
/*  The plates and the Judge's tab              */
/* -------------------------------------------- */

/**
 * A plate's context: what the plate partial renders (`kind`, `draw`, `blank`,
 * `hex`, `aria`, `img`, `edit`, `differ`) and what `drawPlate` paints from
 * (`sceneId`, `center`, `tint`, `points`, `mark`, `judge`). `token` stands in
 * the hex drawn — the party token for the hex the party believes it stands
 * in, the shadow for the true one — and the plate draws nothing without it.
 * The stock's points are this formation's found ones; a Judge's plate also
 * carries the unfound, which it draws dashed. `blank` is the plate of a hex
 * the party is shown nothing of: the frame, no drawing and no label.
 */
function plateOf(formation, { kind, scene, token, judge = false, blank = false, hexLabel = "", mark = null }) {
  const img = getPartyActor(formation)?.img ?? null;
  const base = { kind, judge, blank, img, hex: blank ? "" : hexLabel, draw: false, edit: false, differ: false, aria: "" };
  if (blank) return { ...base, aria: game.i18n.localize("ACKS-FORMATION.plate.blank") };
  if (!scene?.grid || !token) return base;
  // The true and the believed plates stand side by side, so each is named
  // for what it is before the hex; the frame's plate is the only one of its kind.
  const named = kind === "true" || kind === "believed" ? game.i18n.localize(`ACKS-FORMATION.where.${kind}`) : null;
  let aria;
  if (named) {
    aria = hexLabel
      ? game.i18n.format("ACKS-FORMATION.plate.ariaOf", { kind: named, hex: hexLabel })
      : game.i18n.format("ACKS-FORMATION.plate.ariaOfNoHex", { kind: named });
  } else {
    aria = hexLabel ? game.i18n.format("ACKS-FORMATION.plate.aria", { hex: hexLabel }) : game.i18n.localize("ACKS-FORMATION.plate.ariaNoHex");
  }
  const center = tokenCentre(token, scene);
  const hexed = isHexScene(scene);
  const key = hexed ? hexStockKey({ offset: scene.grid.getOffset(center) }) : hexStockKey({ label: hexLabel });
  const record = key ? readStock(scene, key) : null;
  const points = (record?.points ?? [])
    .map((p) => ({ id: p.id, found: Object.hasOwn(p.found ?? {}, formation.id) }))
    .filter((p) => p.id != null && (judge || p.found));
  const painted = hexed ? layerValueAt(scene, center, "terrain") : null;
  return {
    ...base,
    draw: true,
    sceneId: scene.id,
    center,
    tint: painted ? colorFor(painted) : null,
    points,
    mark: mark ?? img,
    aria,
  };
}

/** The image a plate marks the party with: its token's, else its actor's. */
const markOf = (formation) => getPartyToken(formation)?.texture?.src ?? getPartyActor(formation)?.img ?? null;

/**
 * The label of the hex the party believes it stands in: the record's own
 * (the trace's, or the Judge's typed one), else the party token's cell read
 * off a hex scene, so a party placed and not yet walked is still named;
 * empty where neither answers.
 */
function standingLabel(formation, t) {
  if (t.hex.label) return t.hex.label;
  const token = getPartyToken(formation);
  const scene = token?.parent;
  if (!token || !scene?.grid || !isHexScene(scene)) return "";
  return hexLabelFromOffset(scene.grid.getOffset(tokenCentre(token, scene)));
}

/**
 * The plate of the hex the party believes it stands in: the party token's,
 * drawn on the frame of every seat while a journey has a token on a scene, or
 * the blank of a hex the party is shown nothing of. `hexLabel` is the hex's
 * label as the view names it (`standingLabel`).
 */
function believedPlate(formation, t, { judge, blank, hexLabel = t.hex.label }) {
  const token = getPartyToken(formation);
  return plateOf(formation, {
    kind: "frame", scene: token?.parent ?? getPartyScene(formation), token, judge, blank, hexLabel, mark: markOf(formation),
  });
}

/** A compass direction's name on the Judge's tab, long or short. */
const compassName = (dir, { short = false } = {}) =>
  game.i18n.localize(`ACKS-FORMATION.where.compass.${short ? "short." : ""}${dir}`);

/**
 * Where they are, for the Judge: the true hex (`truePositionToken` — the
 * shadow while an episode keeps one, else the party token) and the believed
 * hex (the party token's), each as a plate, whether they differ, and the
 * compass direction from the belief to the truth (`compassBetween`, a name of
 * the six, no distance). With no episode open both are the party token's: a
 * shadow an earlier ending left standing is not where the party is. `pad` is
 * the Shift the truth pad, laid out by the grid's orientation (`compassPad`),
 * while an episode is open and its shadow stands on a hex scene; null
 * otherwise.
 */
function whereView(formation, t) {
  const open = Boolean(t.lost.phase);
  const scene = (open ? episodeScene(formation, t.lost) : null) ?? getPartyScene(formation);
  const party = getPartyToken(formation);
  const believedToken = party && party.parent?.id === scene?.id ? party : null;
  const truthToken = (open && scene ? truePositionToken(scene, formation) : null) ?? believedToken;
  const offsetOf = (token) => (token && scene?.grid ? scene.grid.getOffset(tokenCentre(token, scene)) : null);
  const hexed = Boolean(scene) && isHexScene(scene);
  const labelOf = (offset, fallback) => (offset && hexed ? hexLabelFromOffset(offset) : fallback);
  const believedHex = offsetOf(believedToken);
  const trueHex = offsetOf(truthToken);
  const believedLabel = labelOf(believedHex, t.hex.label);
  const trueLabel = labelOf(trueHex, t.hex.label);
  const differ = Boolean(believedHex) && Boolean(trueHex) && (believedHex.i !== trueHex.i || believedHex.j !== trueHex.j);
  const dir = differ && hexed ? compassBetween(scene, believedHex, trueHex) : null;
  const mark = markOf(formation);
  const layout = open && hexed && shadowFor(scene, formation.id) ? compassPad(scene) : null;
  return {
    open,
    trueHex: trueLabel,
    believedHex: believedLabel,
    differ,
    compass: dir ? { dir, label: compassName(dir) } : null,
    truth: plateOf(formation, { kind: "true", scene, token: truthToken, judge: true, hexLabel: trueLabel, mark }),
    belief: { ...plateOf(formation, { kind: "believed", scene, token: believedToken, judge: true, hexLabel: believedLabel, mark }), differ },
    pad: layout
      ? layout.map((cell) => {
          if (cell == null) return { empty: true };
          if (cell === "center") return { direction: "roll", short: "", label: game.i18n.localize("ACKS-FORMATION.where.roll"), roll: true };
          return { direction: cell, short: compassName(cell, { short: true }), label: compassName(cell) };
        })
      : null,
  };
}

/** The words a route spares the throw by: a road's surface, or what the party follows. */
function routeLabel({ route, road }) {
  if (route === "road") return countryLabel("road", road);
  if (route === "vessel") return game.i18n.localize("ACKS-FORMATION.sea.ownCourse");
  return countryLabel("following", route);
}

/**
 * Navigation, quietly: when the next throw is owed (`navigationOwed`) as one
 * line, and the record's history, newest first. A row's day is the End-day
 * count the throw was made on, counted from one as the log and the head count
 * it; a throw that could not be made — its target unimported — leaves its
 * figures and verdict blank.
 */
function navigationView(formation, t) {
  const owed = navigationOwed(formation);
  const line = {
    owed: game.i18n.localize("ACKS-FORMATION.navigation.owed"),
    thrown: game.i18n.localize("ACKS-FORMATION.navigation.thrown"),
    following: owed.route ? game.i18n.format("ACKS-FORMATION.navigation.following", { what: routeLabel(owed) }) : "",
    none: "",
  }[owed.state];
  const history = t.navigation.history.map((e) => {
    const made = e.success != null;
    return {
      day: e.count == null ? "—" : e.count + 1,
      hex: e.hexLabel || "—",
      figures: made ? game.i18n.format("ACKS-FORMATION.navigation.figures", { total: e.total, target: e.target }) : "",
      verdict: made ? game.i18n.localize(`ACKS-FORMATION.navigation.verdict.${e.success ? "kept" : "strayed"}`) : "",
      strayed: e.success === false,
      by: game.i18n.localize(`ACKS-FORMATION.navigation.by.${e.by}`),
    };
  });
  return { state: owed.state, line, history, canThrow: owed.state !== "none" };
}

/**
 * The Judge's pages' context on a journey: what the party is shown (`shown`, the
 * radio tiles of `SHOWN_KINDS`, and `preview`, a player's plate, hex and
 * country from `buildTravelView`'s own `asPlayer` branch), where they are
 * (`whereView`) and the navigation throw (`navigationView`).
 */
function buildJudgeTravel(formation, t) {
  const preview = buildTravelView(formation, { asPlayer: true });
  return {
    shown: SHOWN_KINDS.map((value) => ({
      value,
      label: game.i18n.localize(`ACKS-FORMATION.shown.${value}`),
      hint: game.i18n.localize(`ACKS-FORMATION.shown.${value}Hint`),
      checked: value === t.shown,
    })),
    preview: { plate: { ...preview.plate, kind: "preview" }, hex: preview.hex, blank: preview.blank, country: preview.country },
    where: whereView(formation, t),
    navigation: navigationView(formation, t),
  };
}

/** The country keys the Country section draws as cards, each with the brush layer it is painted on. */
const COUNTRY_CARDS = Object.freeze([
  { key: "ground", label: "ACKS-FORMATION.travel.ground", layer: "terrain" },
  { key: "road", label: "ACKS-FORMATION.travel.roadLabel", layer: null },
  { key: "following", label: "ACKS-FORMATION.travel.followingLabel", layer: null },
  { key: "territory", label: "ACKS-FORMATION.travel.territoryLabel", layer: "territory" },
]);

/** The label each country key is chosen by in the Judge's hand. */
const COUNTRY_KEY_LABELS = Object.freeze({
  ground: "ACKS-FORMATION.travel.ground",
  encounterTerrain: "ACKS-FORMATION.travel.enc.terrainLabel",
  territory: "ACKS-FORMATION.travel.territoryLabel",
  climate: "ACKS-FORMATION.travel.weather.climate",
  road: "ACKS-FORMATION.travel.roadLabel",
  following: "ACKS-FORMATION.travel.followingLabel",
});

/** A PIXI tint as the CSS colour a swatch is painted in. */
const cssTint = (n) => (Number.isFinite(n) ? `#${n.toString(16).padStart(6, "0")}` : null);

/** The words a country key's value is read in on the sheet; the unset dash where it has none. */
function countryLabel(key, value) {
  if (value == null || value === "") return game.i18n.localize("ACKS-FORMATION.travel.weather.unset");
  if (key === "ground") return labelFor(value);
  if (key === "encounterTerrain") {
    return ENCOUNTER_TERRAINS[value] ? game.i18n.localize(ENCOUNTER_TERRAINS[value].label) : labelFor(value);
  }
  if (key === "climate") return climateLabelFor(value);
  if (key === "territory") return layerLabelFor(value, key);
  return game.i18n.localize(`ACKS-FORMATION.travel.${key}.${value}`);
}

/**
 * The colour a card's swatch is painted in: the brush's for a ground or a
 * territory (a ground in the colour of the encounter terrain it stands for,
 * where that one is on it), the climate's own, the overlay's for a road or a
 * river, and none where the party is on neither.
 */
function countrySwatch(key, value, t) {
  if (key === "ground") return colorFor(ENCOUNTER_TERRAINS[t.encounterTerrain]?.ground === value ? t.encounterTerrain : value);
  if (key === "territory") return value ? layerColorFor(value, key) : null;
  if (key === "climate") return value ? climateColorFor(value) : null;
  if (key === "road") return value && value !== "none" ? cssTint(ROAD_TINT[value] ?? ROAD_TINT.earth) : null;
  if (key === "following") return value === "river" ? cssTint(WATER_TINT.river) : null;
  return null;
}

/**
 * The chip a reading earns: "override" where the Judge's word stands over a
 * different reading of the map, "declared" where a word — the Judge's, or a
 * record's own — stands with no reading under it, and none where the map,
 * the scene or a deriving layer answered, or where the Judge's word says what
 * the map says.
 */
function countryChip(provenance, value, mapValue) {
  if (provenance === "override") {
    if (mapValue == null) return "declared";
    return mapValue !== value ? "override" : null;
  }
  return provenance === "declared" ? "declared" : null;
}

/**
 * The value a paint chip arms its brush with: the card's own where that
 * layer's brush lays it, a bare ground's own table (`encounterTerrainFor`),
 * else the brush's last.
 */
function paintBrushFor(layer, key, t) {
  const values = paintableValues(layer);
  const held = key === "ground"
    ? [t.encounterTerrain, t.ground, encounterTerrainFor(t.ground)]
    : [t[key]];
  return held.find((v) => v && values.includes(v)) ?? "";
}

/**
 * The Country section's context. Each card — ground, road, following,
 * territory, and the climate the Sky tab reads — carries the value
 * `travelOf` resolved, the source that answered it (`provenance`), what the
 * map alone says under it (`mapValue`), the chip their difference earns and
 * the action that retires the word behind the chip (`clearAction`).
 * `paintable` offers a Judge the brush for the card's layer where the party's
 * token stands in a hex the map has not painted on it. `judge` is set on each
 * card a Judge's seat reads, which draws the source, the chips and the brush;
 * a player's cards carry none of them. `encountersDrawOn` names the table the
 * encounter throws use: for a Judge the true position's (`trueTravelOf`), for
 * a player the believed hex's, which is all a party lost without knowing it
 * could say.
 */
function buildCountryView(formation, t, { judge = Boolean(game.user?.isGM) } = {}) {
  const { provenance, mapValues } = countryOf(formation);
  const scene = getPartyScene(formation);
  const token = getPartyToken(formation);
  const centre = judge && scene && token && isHexScene(scene) ? tokenCentre(token, scene) : null;
  const card = ({ key, label, layer }) => {
    const value = key === "climate" ? t.weather.climate : t[key];
    const mapValue = mapValues[key] ?? null;
    const paintable = Boolean(layer) && Boolean(centre) && layerValueAt(scene, centre, layer) == null;
    return {
      key,
      judge,
      label: game.i18n.localize(label),
      value,
      valueLabel: countryLabel(key, value),
      swatch: countrySwatch(key, value, t),
      provenance: provenance[key],
      provenanceLabel: game.i18n.localize(`ACKS-FORMATION.country.provenance.${provenance[key]}`),
      chip: countryChip(provenance[key], value, mapValue),
      clearAction: provenance[key] === "override" ? "clearOverride" : provenance[key] === "declared" ? "clearDeclared" : null,
      mapValue,
      mapLabel: mapValue == null ? null : countryLabel(key, mapValue),
      paintable,
      paintLayer: layer,
      paintBrush: paintable ? paintBrushFor(layer, key, t) : "",
    };
  };
  const drawn = judge ? trueTravelOf(formation) : t;
  const table = encounterTerrainOf(drawn);
  return {
    cards: COUNTRY_CARDS.map(card),
    // The climate is the map's setting, never a hex's, so its card has no brush.
    climate: card({ key: "climate", label: "ACKS-FORMATION.travel.weather.climate", layer: null }),
    encountersDrawOn: table ? game.i18n.localize(ENCOUNTER_TERRAINS[table].label) : null,
  };
}

/** Every climate as `<optgroup>`s by group, `current` selected. */
function climateOptionGroups(current) {
  const groups = new Map();
  for (const [code, cfg] of Object.entries(CLIMATES)) {
    if (!groups.has(cfg.group)) {
      groups.set(cfg.group, { label: game.i18n.localize(`ACKS-FORMATION.travel.weather.climateGroup.${cfg.group}`), options: [] });
    }
    groups.get(cfg.group).options.push({ value: code, label: countryLabel("climate", code), selected: code === current });
  }
  return [...groups.values()];
}

/**
 * The Judge's hand: one select per country key, holding the Judge's word on
 * it (`travel.override`) and blank where the Judge has said nothing, each
 * with whether the map reads anything under it, and what. A word no longer
 * among the options stays offered, so the select still shows it and a submit
 * cannot clear it unasked.
 */
function countryOverrideRows(formation) {
  const t = travelOf(formation);
  const { provenance, mapValues } = countryOf(formation);
  const vocab = {
    ground: Object.keys(TERRAIN),
    encounterTerrain: Object.keys(ENCOUNTER_TERRAINS),
    territory: [...TERRITORY_KEYS],
    climate: [],
    road: [...ROAD_KINDS],
    following: [...FOLLOWING_KINDS],
  };
  return COUNTRY_KEYS.map((key) => {
    const set = provenance[key] === "override";
    const current = set ? t.override[key] : "";
    const offered = key === "climate" || vocab[key].includes(current) || !set ? vocab[key] : [...vocab[key], current];
    const mapValue = mapValues[key] ?? null;
    return {
      key,
      label: game.i18n.localize(COUNTRY_KEY_LABELS[key]),
      name: `travel.override.${key}`,
      options: offered.map((value) => ({ value, label: countryLabel(key, value), selected: value === current })),
      groups: key === "climate" ? climateOptionGroups(current) : [],
      set,
      hasMap: mapValue != null,
      mapLabel: mapValue == null ? null : countryLabel(key, mapValue),
    };
  });
}

/**
 * One `weather-effects` readout line as the text printed after its label: a
 * signed modifier for a throw or a forage, feet for a ceiling, a multiplier for
 * a factor or a speed, the localized word for a night's rest, a percentage
 * beside its condition for a disease. A line with no figure (a frostbite
 * clause, a dust wind that states no speed) prints nothing after its label.
 */
function effectValue({ key, value, condition }) {
  const restWord = makeLoc(WEATHER_EFFECT_PREFIX);
  if (key.startsWith("throw.") || key.startsWith("forage.")) return signed(value);
  if (key === "visibility.feet") return `${value}'`;
  if (key === "visibility.factor" || key === "airSpeed") return `×${fractionLabel(value)}`;
  if (key === "dust") return value == null ? "" : `×${fractionLabel(value)}`;
  if (key === "rest") return restWord(value);
  if (key === "disease") {
    const cond = CONDITIONS[condition] ? game.i18n.localize(CONDITIONS[condition].label) : "";
    return [value == null ? "" : `${value}%`, cond ? `(${cond})` : ""].filter(Boolean).join(" ");
  }
  return value == null ? "" : String(value);
}

/**
 * The weather block's context: the climate as read (`climate`, the country
 * view's reading of it), the generator's pickers, the three band selects
 * (band keys are structural, so a Judge with nothing imported still SETS the
 * sky by hand), the derived condition chips, and the footing.
 */
function buildWeatherView(t, opt, climate = null) {
  const w = t.weather;
  const { moonlight, temperatureNight } = w;
  const season = effectiveSeason(t);
  const unset = game.i18n.localize("ACKS-FORMATION.travel.weather.unset");
  const bands = (vocab, current) => [
    opt("", unset, !current),
    ...Object.entries(vocab).map(([value, cfg]) => opt(value, game.i18n.localize(cfg.label), value === current)),
  ];
  // A <select> cannot draw a glyph per option, so the CURRENT choice's icon
  // sits beside its control. An unset band shows none rather than a stand-in.
  const glyph = (vocab, current) => (current ? vocab[current]?.icon ?? null : null);

  const conditions = conditionsOf(w);
  const fx = weatherEffects(conditions, { terrain: t.ground });
  const seasonName = (/** @type {string} */ key) => game.i18n.localize(`ACKS-FORMATION.travel.weather.seasons.${key}`);

  return {
    clock: clockLineView(),
    auto: Boolean(w.auto),
    fronts: Boolean(w.fronts),
    temperatureIcon: glyph(TEMPERATURE_BANDS, w.temperature),
    precipitationIcon: glyph(PRECIPITATION_KINDS, w.precipitation),
    windIcon: glyph(WIND_BANDS, w.wind),
    climate,
    seasonName: season.season ? seasonName(season.season) : "",
    // The calendar's season is the first choice and follows the clock; any other is the hand's and stands until it is put back.
    seasons: (season.calendarKey ? ["", ...SEASONS] : SEASONS).map((s) => opt(
      s,
      s ? seasonName(s) : game.i18n.format("ACKS-FORMATION.travel.weather.seasonFromCalendar", { season: seasonName(season.calendarKey) }),
      s === (season.fromCalendar ? "" : season.season),
    )),
    seasonHint: season.calendarName
      ? game.i18n.format(`ACKS-FORMATION.travel.weather.${season.fromCalendar ? "seasonFollows" : "seasonByHand"}`, { name: season.calendarName })
      : game.i18n.localize("ACKS-FORMATION.travel.weather.seasonNoCalendar"),
    temperatures: bands(TEMPERATURE_BANDS, w.temperature),
    precipitations: bands(PRECIPITATION_KINDS, w.precipitation),
    winds: bands(WIND_BANDS, w.wind),
    moonlights: bands(NIGHT_LIGHTS, moonlight),
    night: temperatureNight ? game.i18n.localize(TEMPERATURE_BANDS[temperatureNight]?.label ?? "") : "",
    // Each chip wears the icon its own condition names, so the strip reads at a
    // glance and a Judge can pick the cold out of a row of five.
    chips: conditions.map((key) => ({
      key,
      label: game.i18n.localize(CONDITIONS[key].label),
      icon: CONDITIONS[key].icon ?? null,
    })),
    // What today's sky does, one line per stated effect; the figures are the
    // imported table's, and an unimported table leaves the list empty.
    effectsTip: tableTip(WEATHER_DOC, ["conditionEffects"], [game.i18n.localize("ACKS-FORMATION.travel.enc.tip.sky")]),
    effects: fx.lines.map((line) => ({
      key: line.key,
      label: game.i18n.localize(`ACKS-FORMATION.travel.weather.effects.${line.key}`),
      value: effectValue(line),
    })),
    footingMud: ["none", "muddy", "frozen"].map((m) =>
      opt(m, game.i18n.localize(`ACKS-FORMATION.travel.weather.mud.${m}`), m === w.footing.mud)),
    footingSnow: Boolean(w.footing.snow),
    ready: generatorReady(),
  };
}

/**
 * The wagons that cannot roll today: every land vehicle in the party's
 * train, asked against the ground, the road and the footing. Table
 * knowledge — a stuck wagon is not a secret.
 */
function wheelRefusals(formation, t) {
  const out = [];
  for (const carrier of partyCarriers(formation)) {
    if (carrier.type !== VEHICLE_TYPE) continue;
    const verdict = wheelsEnter(carrier, t);
    if (!verdict.ok) {
      out.push({
        name: carrier.name,
        reason: game.i18n.localize(`ACKS-FORMATION.travel.weather.wheels.${verdict.reason}`),
      });
    }
  }
  return out;
}

/**
 * The Kit tab's add-light row: the light kinds it offers (`keys`, each with its
 * burn time where one is read) and the tooltip naming where those figures came
 * from.
 * @param {string[]} keys  `LIGHT_SOURCES` keys, in the order they are listed
 */
function lightPickerContext(keys) {
  // The page the table was read from; the Judge's own table where figures show without one; else the page that prints it.
  const anyBurn = Object.keys(LIGHT_SOURCES).some((key) => lightTableFigures(key).turns != null);
  return {
    lightTypesTip: game.i18n.format("ACKS-FORMATION.app.lightTypesTip", {
      cite: lightCite() ?? game.i18n.localize(anyBurn ? "ACKS-FORMATION.app.lightJudgeTable" : LIGHT_PAGE_KEY),
    }),
    lightTypes: keys.map((key) => {
      const { turns } = lightTableFigures(key);
      return {
        key,
        label: game.i18n.localize(LIGHT_SOURCES[key].label),
        turnsText: turns != null
          ? `${turns} ${game.i18n.localize("ACKS-FORMATION.app.turns")}`
          : "",
      };
    }),
  };
}

/**
 * The light kinds a member carries that none of the party's lit lights already
 * is: a source outside a container, with a torch stack left for the sheet's
 * Ready, as the character sheet's own light menu offers them.
 */
function carriedUnlitKinds(actor, lights) {
  const kinds = new Set();
  for (const item of actor.items ?? []) {
    const type = lightTypeOf(item);
    if (!type || containedIn(item)) continue;
    if (type === "torch" && item.type === ITEM_TYPE.item) continue;
    if (lights.some((l) => l.bearerId === actor.id && l.type === type && l.lit)) continue;
    kinds.add(type);
  }
  return kinds;
}

/**
 * Context a Judge's seat adds: the light-source and bearer pickers, the encounter tables and a journey's country overrides.
 * The Judge's light row lists every kind and every member.
 */
export function buildGMExtras(formation) {
  const extras = {};

  // The Judge may always open the Trapbreaking dialog; a player's seat reads
  // `buildPlayerPanel`'s own `canTrapbreak`. The Dungeon tab's head asks one question.
  extras.canTrapbreak = true;

  Object.assign(extras, lightPickerContext(Object.keys(LIGHT_SOURCES)));
  extras.bearerOptions = formation.members
    .map((m) => getMemberActor(m))
    .filter(Boolean)
    .map((a) => ({ id: a.id, name: a.name }));

  // The Judge's word on a journey's country, over what the map reads.
  if (travelOf(formation).mode === "journey") extras.countryOverrides = countryOverrideRows(formation);

  // Maps and mapping status live in the SHARED view (buildMapsView) so
  // players see the party's maps too; only the GM context carries the
  // quality/proficiency secrets.

  return extras;
}

/* -------------------------------------------- */
/*  Player action panel context                 */
/* -------------------------------------------- */

/**
 * The known spells of `actors`, one picker row each, with the count the spell
 * starts tracking at (`trackedSpellTurns`; a dice duration shows none, being
 * rolled when the spell is tracked).
 * @returns {{key: string, label: string}[]}  `key` is `<actorId>|<itemId>`
 */
function knownSpellRows(actors) {
  const rows = [];
  for (const actor of actors) {
    const call = {};
    for (const item of actor.items ?? []) {
      if (item.type !== ITEM_TYPE.spell) continue;
      const turns = trackedSpellTurns(actor, item, { call });
      rows.push({
        key: `${actor.id}|${item.id}`,
        label: `${item.name} — ${actor.name}${turns ? ` (${turns})` : ""}`,
      });
    }
  }
  return rows;
}

/**
 * Context for the Kit tab's add-spell row, built for every seat: the known spells
 * of the members the seat owns (`spellOptions`) and those members as casters
 * (`spellCasters`). A member is the seat's by Foundry's own `isOwner`, which is
 * true on every actor for a Judge, so no seat is handed a member it does not own
 * and a Judge's seat reads the whole party. It carries none of `buildGMExtras`'s
 * Judge-only context.
 */
export function buildSpellTracker(formation) {
  const owned = formation.members
    .map((m) => getMemberActor(m))
    .filter((a) => a?.isOwner);
  return {
    spellOptions: knownSpellRows(owned),
    spellCasters: owned.map((a) => ({ id: a.id, uuid: a.uuid, name: a.name })),
  };
}

/**
 * Context a non-Judge seat takes: the Kit tab's add-light row over the members
 * the seat owns (`ownsMember`), listing the kinds one of them carries unlit,
 * and the offers the Dungeon tab's head and the Crossing tab read. A member whose
 * row names no world actor is left out, since the relayed light cannot be
 * lit for it.
 */
export function buildPlayerPanel(formation) {
  const ownedRows = formation.members.filter((m) => m?.actorId && ownsMember(m, game.user));
  const owned = ownedRows.map((m) => getMemberActor(m)).filter(Boolean);
  const bearers = ownedRows.map((m) => game.actors.get(m.actorId)).filter(Boolean);
  const carried = new Set();
  for (const actor of bearers) for (const kind of carriedUnlitKinds(actor, formation.lights ?? [])) carried.add(kind);
  const panel = {
    ...lightPickerContext(Object.keys(LIGHT_SOURCES).filter((key) => carried.has(key))),
    bearerOptions: bearers.map((a) => ({ id: a.id, uuid: a.uuid, name: a.name })),
    // Trapbreaking is offered only to a seat that could actually make the
    // throw — by the skill, or by Adventuring.
    canTrapbreak: owned.some(
      (a) => resolveCheck(a, PARTY_CHECKS.trapbreakHasty) || resolveCheck(a, PARTY_CHECKS.trapbreakMethodical),
    ),
    // A crossing throw is offered to a seat with an owned member whose row
    // allows one: the rows the crossing section draws, on the modes that draw it.
    canCross: !["journey", "settlement"].includes(travelOf(formation).mode) && canCross(formation),
  };
  return panel;
}
