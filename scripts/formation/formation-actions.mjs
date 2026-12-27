/* global game, foundry, ui, Roll */
import { openRewards } from "./rewards-app.mjs";
import { participantsOf } from "./xp-shares.mjs";
import { openHpTool } from "../lib/apps/hp-app.mjs";
import {
  addMember,
  disband,
  getFrontage,
  getPartyActor,
  getPartyScene,
  getPartyToken,
  isHurried,
  memberActorById,
  mouthsOf,
  removeMember,
  swapCells,
  syncPartyActorSpeed,
  toggleRole,
  updateFormation,
} from "./formation-model.mjs";
import { askJourneyEncounter, postEncounterThrow } from "./encounter-card.mjs";
import { pressStreet } from "./encounter-street.mjs";
import { pickPoiTarget } from "./poi.mjs";
import {
  anchorMap,
  archiveSession,
  closeMapSession,
  saveFogAsMapItem,
  startMapSession,
} from "./map-items.mjs";
import {
  carryOutPick,
  pickMarchingOrder,
  promptForOrderName,
  saveTemplate,
} from "./marching-templates.mjs";
import { askPartyCheck, rollPartyCheck } from "./party-rolls.mjs";
import { askAbility } from "./ask-card.mjs";
import { askAbilityForParty, copyOf, rollAbilityForParty } from "./audit-roll.mjs";
import { defaultKeyOf, rollAbility } from "../abilities/ability-rolls.mjs";
import {
  applyCrossingForm, balanceFor, beginCrossing, endCrossing, askCrossing, askJump, haulToSurface, jumpFor, landFor, markBalanceDue, readCrossing, relayRefusalWords, reportLanding, rescueRefusalWords, setLead, setPace, setRescuer, throwAll, throwFor,
} from "./crossing.mjs";
import { lockPlanAsJudge, parsePick, planNote, planRefusal, reasonText, resolvePlanRound, resolvePlanTurn, unlockPlan, warmPlanMembers } from "./turn-plan.mjs";
import { deploymentOf, deployVehicle, strikeVehicle } from "../vehicles/deploy.mjs";
import { askHook, markFell, rigPress, setBelay, setHookState, setRigger, throwHook } from "./crossing-rope.mjs";
import { requestBringIn, requestCrossingBalance, requestCrossingBelay, requestCrossingHook, requestCrossingRig, requestCrossingLanding, requestCrossingPace, requestCrossingRescue, requestCrossingRun, requestCrossingThrow, requestPartyAction, requestPartyForm, requestPartyPress, requestTakeOut, sayPartyFormAnswer } from "./player-requests.mjs";
import { mayEditThrow, ownsRow, userOwnsMember } from "./membership.mjs";
import { spendPicks } from "../lib/picks.mjs";
import { askEncounterTable } from "./encounter-table.mjs";
import { chooseConveyance } from "./conveyance.mjs";
import { announce } from "./announce.mjs";
import { BASE_ACTIONS } from "./base-actions.mjs";
import { GROUP_ACTIONS } from "./subgroup-actions.mjs";
import { TRAIN_ACTIONS } from "./train-actions.mjs";
import { SIGHTING_ACTIONS } from "./sighting-actions.mjs";
import { MEASURE_ACTIONS } from "./measure-override.mjs";
import { sleepCamper, wakeAll, wakeCamper } from "./camp.mjs";
import { afterTheDay } from "./day-turn.mjs";
import { refillVessels, setBodyRung } from "./provision-day.mjs";
import { detachRefusal, toggleDetachMember, toggleMemberLeft } from "./deployment.mjs";
import { dismount } from "../lib/mount.mjs";
import { appliedEffects } from "../lib/effect-scan.mjs";
import { isLightShuttered, setLightShutter } from "../lib/light.mjs";
import { pressLightCast } from "./light-cast.mjs";
import { askEndDay } from "./sea-day.mjs";
import { SEA_ACTIONS } from "./sea-actions.mjs";
import { mealsOf } from "./sea-stores.mjs";
import { askTheCountry } from "./party-press.mjs";
import { askUnseen, asksBoard, rollAction } from "../lib/throw-dialog.mjs";
import { withSwap } from "../lib/table-swaps.mjs";
import { exposeParty } from "./disease.mjs";
import { askWeather } from "./weather-board.mjs";
import { meetNpcParty } from "./npc-party.mjs";
import { partyOf } from "./party-record.mjs";
import { askSearchHour, runSearchHour } from "./search-run.mjs";
import {
  addPlacedPoint,
  clearStock,
  markPointFound,
  openStockDialog,
  placeFromPoint,
  removePoint,
  askSurvey,
  surveyHex,
  trueHexOf,
} from "./hex-stock-run.mjs";
import { askStrayAndBegin, confirmDiscovery, confirmEnd, confirmReanchor, shiftTruth as moveTruth } from "./lost-dialog.mjs";
import { askNavigation, postNavigationThrow } from "./navigation-card.mjs";
import { applyTravelForm, clearDeclaredCountry, travelOf, underRoof } from "./travel.mjs";
import { standingWaterOf } from "./foraging.mjs";
import { applyPartyForm } from "./party-form.mjs";
import { setClockByHand, stepClock } from "./clock-hand.mjs";
import { openCountryBrush, PAINT_LAYERS } from "../battlemap/terrain-paint.mjs";
import { COUNTRY_KEYS } from "../battlemap/country.mjs";
import { forcedMarchBar, confirmBarOverride } from "./march-bar.mjs";
import { docOf, makeLoc } from "../lib/util.mjs";
import SkillAuditApp, { auditWindowId } from "./skill-audit.mjs";
import { openTrapbreakApp } from "./trapbreak-app.mjs";
import {
  addLight,
  addSpell,
  advanceRounds,
  consumeRations,
  askEncounterCheck,
  encounterCheck,
  SPELL_SOURCES,
  askPartySave,
  rollPartySave,
  toggleLight,
  toggleShield,
} from "./turn-engine.mjs";
import { trackedSpellTurns } from "./tracked-spell-turns.mjs";
import { notifyFault, notifyGuidance } from "../lib/notify.mjs";
import { sayUnloaded } from "./rules.mjs";
import { storedPosition } from "../lib/token-centre.mjs";
import { openSludgeOf } from "./sludge-window.mjs";

/**
 * The behaviors behind the party sheet, the single formation UI. A handler
 * tests the seat it acts for: Judge-only presses through `gmFormation`, the
 * crossing's through the party actor's ownership, a member's through
 * `seatOwnsMember`. Handlers run with `this` = the application, which must
 * expose a `formation` getter, `render()`, and `element`.
 */

const loc = makeLoc("ACKS-FORMATION");

/** The total of a dice formula, rolled where a tracked spell's duration is a die. */
const rollTotal = (formula) => new Roll(formula).evaluateSync().total;

function gmFormation(app) {
  const formation = app.formation;
  return formation && game.user.isGM ? formation : null;
}

/** The app's formation where this seat owns the party actor (Foundry's own test, true for a Judge), else null. The seat the crossing's presses and setup belong to. */
function partyOwnerFormation(app) {
  const formation = app.formation;
  return formation && getPartyActor(formation)?.isOwner ? formation : null;
}

/** Is the current user a Judge, or the owner of a member of the formation? The seat a save, a ration or a check is the press of. */
function seatOwnsMember(formation) {
  return game.user.isGM || userOwnsMember(formation, game.user);
}

/**
 * @param {unknown} value
 * @returns {value is HTMLElement}
 */
const isElement = (value) => value !== null && typeof value === "object" && Reflect.get(value, "nodeType") === 1;

/**
 * What a pressed control carries under `data-<key>`, "" for nothing.
 * @param {unknown} target
 * @param {string} key
 * @returns {string}
 */
const dataOf = (target, key) => (isElement(target) ? target.dataset[key] ?? "" : "");

/**
 * What the field a selector finds under a node holds, "" for no field or none picked.
 * @param {unknown} root
 * @param {string} selector
 * @returns {string}
 */
function pickedIn(root, selector) {
  const field = isElement(root) ? root.querySelector(selector) : null;
  /** @type {unknown} */
  const value = field ? Reflect.get(field, "value") : null;
  return typeof value === "string" ? value : "";
}

/**
 * The member a select of the crossing's rope strip names, for a press in that strip.
 * @param {unknown} target
 * @param {string} pick
 */
const ropePick = (target, pick) => pickedIn(isElement(target) ? target.closest(".acks-extras-crossing-rope") : null, `[data-pick='${pick}']`);

/**
 * One party check from this seat: a right click's override board first (`askPartyCheck`), then the roll,
 * the Judge's here and a player's on the Judge's client.
 * @param {unknown} app
 * @param {string} key
 * @param {unknown} [event]
 * @param {string[]|null} [only] the members it is made for; null for everyone
 * @returns {Promise<boolean>} whether it was rolled here
 */
async function pressPartyCheck(app, key, event = null, only = null) {
  const asked = partyOf(app);
  const edits = await askPartyCheck(asked, key, { event, may: (actorId) => (!only || only.includes(actorId)) && mayEditThrow(asked, game.user, actorId) });
  const formation = partyOf(app);
  if (!edits || !formation) return false;
  if (!game.user.isGM) {
    await requestPartyAction(formation.id, "check", { key, edits, ...(only ? { only } : {}) });
    return false;
  }
  await rollPartyCheck(formation, key, { only, edits });
  return true;
}

/** May the current user write the saved marching orders, the one world list every party shares? Foundry's own answer for changing world settings, so an Assistant whose grant was revoked is refused as core refuses the write. */
function seatCanSaveOrders() {
  return Boolean(game.user.can?.("SETTINGS_MODIFY"));
}

/** Does the current (non-GM) user own this member's actor (a summon's, by its token)? */
function ownsActor(actorId) {
  return ownsRow(actorId, game.user);
}

/**
 * What the row of a Skills tab press names.
 * @returns {{check?: string, abilityKey?: string, abilityName?: string}}
 */
const rowOf = (/** @type {HTMLElement} */ target) => target.closest("tr")?.dataset ?? {};

/**
 * A party check as the rail's search presses one, or an ability for each member who holds it.
 * @this {{formation: object|null, render: () => unknown}}
 * @param {PointerEvent} event
 * @param {HTMLElement} target
 */
async function pressSkillAll(event, target) {
  const { formation } = this;
  if (!formation || !seatOwnsMember(formation)) return;
  const { check = "", abilityKey: key = "", abilityName: name = "" } = rowOf(target);
  if (check) {
    if (await pressPartyCheck(this, check, event)) this.render();
    return;
  }
  if (!game.user.isGM) return;
  const edits = await askAbilityForParty(formation, { key, name }, event);
  if (edits) await rollAbilityForParty(formation, { key, name, edits });
}

/**
 * Post one card the players roll an open ability from.
 * @this {{formation: {id: string, name: string}|null}}
 * @param {Event} _event
 * @param {HTMLElement} target
 */
async function pressSkillAsk(_event, target) {
  const { abilityKey: key = "", abilityName: name = "" } = rowOf(target);
  if (!game.user.isGM || !this.formation || !key) return;
  if (!(await askAbility(this.formation, { key, name }))) notifyGuidance("warn", loc("skillsTab.askNobody", { name }));
}

/**
 * A party check for one member alone, or their own ability rolled as their sheet rolls it.
 * @this {{formation: object|null, render: () => unknown}}
 * @param {PointerEvent} event
 * @param {HTMLElement} target
 */
async function pressSkillOne(event, target) {
  const { formation } = this;
  const { actorId = "" } = target.dataset;
  if (!formation || !(game.user.isGM || ownsActor(actorId))) return;
  const { check = "", abilityKey: key = "" } = rowOf(target);
  if (check) {
    if (await pressPartyCheck(this, check, event, [actorId])) this.render();
    return;
  }
  const actor = /** @type {import("./party-record.mjs").MemberActor|null} */ (/** @type {unknown} */ (memberActorById(formation, actorId)));
  const item = /** @type {object|undefined} */ (actor ? copyOf(actor, key) : undefined);
  if (item) await rollAbility(item, defaultKeyOf(item), { event });
}

/**
 * Reorder a cell. A blank cell is moved by any seat that owns a member, through
 * the `moveBlank` press. GMs move any member directly; players move THEIR OWN
 * character by relaying to the GM, who recomputes the target cell from live
 * state — the click's cell index may be stale by the time the request lands,
 * the actor id never is.
 */
async function reorder(app, target, dir) {
  const formation = app.formation;
  if (!formation) return;
  const cell = Number(target.closest("[data-cell-index]")?.dataset.cellIndex);
  if (Number.isInteger(cell) && formation.members[cell]?.blank) {
    if (!seatOwnsMember(formation)) return;
    await requestPartyPress(formation, "moveBlank", { cell, dir });
    app.render();
    return;
  }
  if (game.user.isGM) {
    if (!Number.isInteger(cell)) return;
    const frontage = getFrontage(formation);
    const delta = dir === "up" ? -frontage : dir === "down" ? frontage : dir === "left" ? -1 : 1;
    await swapCells(formation, cell, delta);
    app.render();
    return;
  }
  const actorId = target.closest("[data-actor-id]")?.dataset.actorId;
  if (!actorId || !ownsActor(actorId)) return;
  await requestPartyAction(formation.id, "reorder", { actorId, dir });
}

/**
 * A tracked spell's row pressed: the spell's id and the formation, for a seat that
 * owns the spell's caster (a Judge's seat owns them all). A spell with no caster is
 * the Judge's alone.
 */
function trackedSpellPress(app, target) {
  const formation = app.formation;
  const spellId = target.closest("[data-spell-id]")?.dataset.spellId;
  const spell = formation?.spells?.find((s) => s.id === spellId);
  if (!spell || (!game.user.isGM && !ownsActor(spell.casterId))) return null;
  return { formation, spellId };
}

async function adjustTrackedSpell(app, target, delta) {
  const press = trackedSpellPress(app, target);
  if (!press) return;
  await requestPartyPress(press.formation, "spellAdjust", { spellId: press.spellId, delta });
  app.render();
}

/**
 * A press over a gap, for one member: the Judge's seat rolls it, a player's
 * seat relays it for a member they own, and a refusal the Judge's client gives
 * is said as a warning where it has words.
 * @param {unknown} sheet
 * @param {unknown} event
 * @param {unknown} target
 * @param {string} step
 * @returns {Promise<boolean>} whether the Judge's seat rolled it here
 */
async function crossingJumpPress(sheet, event, target, step) {
  const formation = partyOf(sheet);
  const actorId = dataOf(target, "actorId");
  if (!formation || !actorId) return false;
  if (!game.user.isGM) {
    if (ownsActor(actorId)) await requestCrossingThrow(formation, actorId, step, event);
    return false;
  }
  const edited = step === "attempt" ? { edit: await askJump(formation, actorId, event) } : { edits: await askCrossing(formation, { actorId, step, event }) };
  if (Object.values(edited).includes(null)) return false;
  warnRefusal(await jumpFor(formation, actorId, { step, event, ...edited }), actorId);
  return true;
}

/**
 * The Judge's own press of the hook: a right click's override board, then the throw.
 * @param {unknown} formation
 * @param {string} actorId
 * @param {unknown} event
 */
async function pressHook(formation, actorId, event) {
  const edit = await askHook(formation, actorId, event);
  if (edit) warnRefusal(await throwHook(formation, actorId, { edit }), actorId);
}

/** Warns the refusal a crossing press answered, in the words the relayed press uses; says nothing for a result that was not refused. */
function warnRefusal(result, actorId) {
  if (result.ok) return;
  const said = relayRefusalWords(result.refused, game.actors?.get?.(actorId));
  if (said) notifyGuidance("warn", said);
}

/** @typedef {{formation: import("./party-record.mjs").PartyRecord|null, render?: () => unknown}} PartySheet What a crossing's press reads of the sheet it was made on. */

/** The Judge-facing action handlers shared by the formation windows, run with the window as `this`. */
export const SHARED_ACTIONS = {
  ...GROUP_ACTIONS,
  ...TRAIN_ACTIONS,
  ...SIGHTING_ACTIONS,
  ...MEASURE_ACTIONS,
  ...SEA_ACTIONS,
  ...BASE_ACTIONS,

  /** A group tile: the word for how the whole party moves. A seat that owns a member sets it too. */
  async movementTile(event, target) {
    const formation = this.formation;
    if (!formation || !seatOwnsMember(formation)) return;
    await requestPartyPress(formation, "movementTile", { mode: target.dataset.mode });
    this.render?.();
  },

  /** Fastest for all, and the way back to automatic: the group word clears. */
  async movementFastest() {
    const formation = this.formation;
    if (!formation || !seatOwnsMember(formation)) return;
    await requestPartyPress(formation, "movementFastest");
    this.render?.();
  },

  /** Put the arrangement back as the last group press found it. */
  async movementUndo() {
    const formation = this.formation;
    if (!formation || !seatOwnsMember(formation)) return;
    await requestPartyPress(formation, "movementUndo");
    this.render?.();
  },

  /** A member's own say on how they travel. A player relays it to the GM client. */
  async conveyancePick(event, target) {
    const formation = this.formation;
    const actorId = target.closest("[data-actor-id]")?.dataset.actorId;
    const pick = target.dataset.pick;
    if (!formation || !actorId || !pick) return;
    if (game.user.isGM) {
      await chooseConveyance(formation.id, actorId, pick);
      this.render?.();
      return;
    }
    if (!ownsActor(actorId)) return;
    await requestPartyAction(formation.id, "conveyance", { actorId, pick });
  },

  /**
   * Open the Rewards window: an adventure's experience and its found
   * treasure divided among the formation, henchmen included, with every
   * split shown before it lands.
   */
  dealXp() {
    const formation = this.formation;
    if (!formation) return;
    // The deal credits every participant, so a seat deals only where it owns them all.
    if (!game.user.isGM) {
      const participants = participantsOf(formation);
      if (!participants.length || participants.some((actor) => !actor.isOwner)) return;
    }
    openRewards(formation);
  },

  /** Open the hit-point window on this party's members: a Judge's on every member, another seat's on those it owns. */
  adjustHp() {
    const formation = this.formation;
    if (formation && seatOwnsMember(formation)) openHpTool({ parties: [formation.id] });
  },

  /**
   * Leave a casualty where they fell, or go back for them. A member left
   * behind sets no pace and weighs on no Carrier, but stays on the roster and
   * keeps their share of the experience — the party owes them that whether or
   * not it brought the body out. The GM acts directly; a member's owner
   * relays the declaration to the GM client.
   */
  async toggleLeftBehind(event, target) {
    const formation = this.formation;
    const actorId = target.closest("[data-actor-id]")?.dataset.actorId;
    if (!formation || !actorId) return;
    if (game.user.isGM) {
      if (await toggleMemberLeft(formation, actorId) === null) return;
      this.render?.();
      return;
    }
    if (!ownsActor(actorId)) return;
    await requestPartyAction(formation.id, "leftBehind", { actorId });
  },

  async openSheet(event, target) {
    const actor = game.actors.get(target.closest("[data-actor-id]")?.dataset.actorId);
    actor?.sheet?.render(true);
  },

  /** A station chip (mount, train carrier) opens the document it names. */
  async stationChipOpen(event, target) {
    docOf(target.dataset.uuid)?.sheet?.render(true);
  },

  /**
   * A vehicle in the train deploys as a place beside the party, or strikes
   * and rolls on. Its owner's call, as it is on the vehicle's own sheet.
   */
  async trainDeploy(event, target) {
    const vehicle = docOf(target.dataset.uuid);
    if (!vehicle?.isOwner) return;
    if (deploymentOf(vehicle)) await strikeVehicle(vehicle);
    else await deployVehicle(vehicle);
    this.render?.();
  },

  /**
   * A member's mount chip dismounts them. GM, or the member's own player —
   * getting off your horse is not a thing you ask permission for.
   */
  async stationChipDetach(event, target) {
    const rider = game.actors.get(target.closest("[data-actor-id]")?.dataset.actorId);
    if (!rider) return;
    if (!game.user.isGM && !rider.isOwner) return;
    await dismount(rider);
    this.render?.();
  },

  /**
   * Work the country: roll whatever hours the day board set aside for it, and
   * put what is found into the foragers' own packs. A seat that owns a member
   * presses it too: the Judge's client works the country (`workTheCountry`).
   * The member picked to throw the party's water is read from the Camp's select
   * as it stands now and goes with this press alone; a blank pick, or none
   * drawn, leaves the throw the party's best.
   */
  forageDay: rollAction(async function forageDay(event) {
    const formation = partyOf(this);
    if (!formation || !seatOwnsMember(formation)) return;
    const picked = pickedIn(this.element, "[data-pick=forageThrower]");
    const thrower = picked === "" ? null : picked;
    const edits = await askTheCountry(formation, { thrower, event });
    if (!edits) return;
    await requestPartyPress(formation, "forageDay", { thrower, edits });
    this.render();
  }),

  /**
   * Spend an hour looking. `present` is the Judge's answer to "is there
   * anything here" (the hex's stock, or yes, or no) and `target` what the
   * party is looking for; both are read from the selects at the foot of the
   * Points tab. A seat that owns a member calls the
   * hour from its own Points section instead: the Judge's client makes it on
   * the Judge's stored answers.
   */
  searchHour: rollAction(async function searchHour(event) {
    if (!game.user.isGM) {
      const asked = this.formation;
      if (!asked || !seatOwnsMember(asked)) return;
      const typed = await askUnseen({ title: loc("searchRun.title"), event });
      if (typed) await requestPartyPress(asked, "searchHour", typed);
      return;
    }
    const formation = gmFormation(this);
    if (!formation) return;
    const field = (name) => this.element?.querySelector?.(`[name="${name}"]`)?.value;
    const said = travelOf(formation).camp;
    const hunt = { present: field("travel.camp.present") ?? said.present ?? "no", target: field("travel.camp.target") ?? said.target };
    const edit = await askSearchHour(formation, hunt, event);
    if (!edit) return;
    await runSearchHour(formation, { ...hunt, edit });
    this.render();
  }),

  /** Stock the hex the party stands in: the dialog, then the roll. */
  async hexStock() {
    const formation = gmFormation(this);
    if (!formation) return;
    await openStockDialog(formation);
    this.render();
  },

  /** One Land Surveying attempt on the party's hex; a seat that owns a member asks the Judge's client for it. */
  hexSurvey: rollAction(async function hexSurvey(event) {
    if (!game.user.isGM) {
      const asked = this.formation;
      if (!asked || !seatOwnsMember(asked)) return;
      const typed = await askUnseen({ title: loc("hexStock.survey.title"), event });
      if (typed) await requestPartyPress(asked, "survey", typed);
      return;
    }
    const formation = gmFormation(this);
    if (!formation) return;
    const edit = await askSurvey(formation, event);
    if (!edit) return;
    await surveyHex(formation, { auto: false, edit });
    this.render();
  }),

  /** The party found this point of the hex's stock. */
  async hexFound(event, target) {
    const formation = gmFormation(this);
    if (!formation) return;
    await markPointFound(formation, target.dataset.pointId);
    this.render();
  },

  /** Make a point of the hex's stock a place on the map. */
  async hexPlace(event, target) {
    const formation = gmFormation(this);
    if (!formation) return;
    await placeFromPoint(formation, target.dataset.pointId);
    this.render();
  },

  /** Take a point out of the hex's stock. */
  async hexRemovePoint(event, target) {
    const formation = gmFormation(this);
    if (!formation) return;
    await removePoint(formation, target.dataset.pointId);
    this.render();
  },

  /** Add a point of the Judge's own to the hex's stock: a name and a note. */
  async hexAddPoint() {
    const formation = gmFormation(this);
    if (!formation) return;
    const picked = await foundry.applications.api.DialogV2.prompt({
      classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
      window: { title: loc("hexStock.addPoint"), icon: "fa-solid fa-location-dot" },
      content: `<div class="form-group"><label>${foundry.utils.escapeHTML(loc("hexStock.pointName"))}
        <input type="text" name="name" autofocus></label></div>
        <div class="form-group"><label>${foundry.utils.escapeHTML(loc("hexStock.pointNote"))}
        <input type="text" name="note"></label></div>`,
      ok: {
        label: loc("hexStock.addPoint"),
        callback: (_event, button) => ({
          name: button.form.elements.name.value.trim(),
          note: button.form.elements.note.value.trim(),
        }),
      },
    });
    if (!picked) return;
    await addPlacedPoint(formation, picked);
    this.render();
  },

  /** Clear the hex's whole stock, after a confirm. */
  async hexClear() {
    const formation = gmFormation(this);
    const here = formation ? trueHexOf(formation) : null;
    if (!here) return;
    const confirmed = await foundry.applications.api.DialogV2.confirm({
      classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
      window: { title: loc("hexStock.clear") },
      content: `<p>${foundry.utils.escapeHTML(loc("hexStock.clearConfirm", { hex: here.label }))}</p>`,
    });
    if (!confirmed) return;
    await clearStock(here.scene, here.key);
    this.render();
  },

  /** Open a lost episode: the Judge names the face, or rolls for it. */
  async lostBegin() {
    const formation = gmFormation(this);
    if (!formation) return;
    await askStrayAndBegin(formation);
    this.render();
  },

  /** They realise they are lost. Gives back nothing else. */
  async lostDiscover() {
    const formation = gmFormation(this);
    if (!formation) return;
    await confirmDiscovery(formation);
    this.render();
  },

  /** They find the last known landmark, and the true track is credited. */
  async lostReanchor() {
    const formation = gmFormation(this);
    if (!formation) return;
    await confirmReanchor(formation);
    this.render();
  },

  /** They turn back, or the Judge closes the episode; nothing is credited. */
  async lostEnd() {
    const formation = gmFormation(this);
    if (!formation) return;
    await confirmEnd(formation);
    this.render();
  },

  /**
   * Shift the truth one hex toward the pressed cell's `data-direction` (a
   * compass name, or `roll` for a blind face); the party token, what the party
   * believes, stays. A rolled face is said to the Judge.
   */
  async shiftTruth(_event, target) {
    const formation = gmFormation(this);
    const direction = target?.dataset?.direction ?? "";
    if (!formation || !direction) return;
    const moved = await moveTruth(formation, direction);
    if (moved?.face != null) ui.notifications?.info(loc("where.rolled", { face: moved.face + 1 }));
    this.render();
  },

  /**
   * Throw the day's navigation by hand. It counts as the day's throw (made
   * `by: "judge"`), and a failure acts as the step's would; a party on a road
   * or following a route owes none, so nothing is thrown and the Judge is told.
   */
  navigationThrowNow: rollAction(async function navigationThrowNow(event) {
    const formation = gmFormation(this);
    if (!formation || travelOf(formation).mode !== "journey") return;
    const edit = await askNavigation(formation, event);
    if (!edit) return;
    const thrown = await postNavigationThrow(formation, { by: "judge", edit });
    if (!thrown?.result?.throws) ui.notifications?.info(loc("navigation.nothingOwed"));
    this.render();
  }),

  /** Expose the party to a disease: rolled on a click, picked on the board a right click opens. */
  exposeDisease: rollAction(async function exposeDisease(event) {
    await exposeParty(gmFormation(this), { event });
  }),

  /** Open the sewer sludge's window. */
  openSludge() {
    openSludgeOf(gmFormation(this));
  },

  /** Make a party of NPC adventurers met here: rolled on a click, set on the board a right click opens. */
  makeNpcParty: rollAction(async function makeNpcParty(event, target) {
    await meetNpcParty(gmFormation(this), { event, control: target });
  }),

  /** Open a place named on the board: the one underfoot, or the quarter's own. */
  openPlace(_event, target) {
    const uuid = target?.dataset?.uuid ?? "";
    if (!uuid) return;
    docOf(uuid)?.sheet?.render(true);
  },

  /**
   * Walk the party to a point of interest on this map for the imported
   * district-travel figure, instead of dragging the token block by block. A
   * seat other than the Judge's is offered the places the Judge has not hidden.
   */
  async settlementTravelTo() {
    const formation = this.formation;
    if (!formation || !seatOwnsMember(formation)) return;
    const tokenId = await pickPoiTarget(formation, { shownOnly: !game.user.isGM });
    if (tokenId) await requestPartyPress(formation, "hop", { tokenId });
    this.render();
  },

  /** Roll the day's sky from the imported tables. A seat that owns a member presses it too; the Judge's client rolls, and only the Judge has a board. */
  travelWeatherRoll: rollAction(async function travelWeatherRoll(event) {
    const formation = partyOf(this);
    if (!formation || !seatOwnsMember(formation)) return;
    await withSwap(async (swap) => {
      const said = asksBoard(event) ? await askWeather(formation, swap) : {};
      if (said) await requestPartyPress(formation, "weatherRoll", said);
    });
    this.render();
  }, () => game.user.isGM),

  /** The world clock stepped by hand. The clock's own hook redraws the sheet. */
  async clockStep(_event, /** @type {HTMLElement} */ target) {
    await stepClock(target.dataset["unit"], Number(target.dataset["count"]));
  },

  /** The date and hour typed in, or Simple Calendar's window where it keeps the date. */
  async clockSet() {
    await setClockByHand();
  },

  /** The Judge takes back their word on one country key; the map's reading stands again. */
  async clearOverride(_event, target) {
    const formation = gmFormation(this);
    const key = target?.dataset?.key ?? "";
    if (!formation || !COUNTRY_KEYS.includes(key)) return;
    await applyTravelForm(formation.id, { override: { [key]: "" } });
    this.render();
  },

  /** The Judge retires a record's declaration of one country key; the map or the default answers again. */
  async clearDeclared(_event, target) {
    const formation = gmFormation(this);
    const key = target?.dataset?.key ?? "";
    if (!formation || !COUNTRY_KEYS.includes(key)) return;
    await clearDeclaredCountry(formation.id, key);
    this.render();
  },

  /**
   * Paint the hex the party stands in: the party's scene comes into view if
   * it is not, then the country brush is armed on the card's layer and its
   * palette opens — the toolbar tool's own path. Nothing is written until the
   * Judge clicks the map.
   */
  async paintThisHex(_event, target) {
    const formation = gmFormation(this);
    const scene = formation ? getPartyScene(formation) : null;
    if (!scene) return;
    const layer = Object.hasOwn(PAINT_LAYERS, target?.dataset?.layer ?? "") ? target.dataset.layer : "terrain";
    if (game.scenes?.viewed?.id !== scene.id) await scene.view();
    openCountryBrush({ layer, brush: target?.dataset?.brush || null, by: "sheet" });
  },

  /**
   * The party crosses into the next hex; the label input names it. Spends one
   * encounter-cadence unit's miles, so the clock, the day and the throws follow.
   * A seat that owns a member presses it too; the Judge's client spends the miles.
   */
  async travelEnterHex() {
    const formation = this.formation;
    if (!formation || !seatOwnsMember(formation)) return;
    const label = this.element?.querySelector('input[name="travel.hexLabel"]')?.value ?? "";
    await requestPartyPress(formation, "enterHex", { label });
    this.render();
  },

  /** A journey's encounter throw. A right click opens its board: the table in use and the country its rows go by. */
  travelEncounterThrow: rollAction(/** @this {{render: () => unknown}} */ async function travelEncounterThrow(event) {
    const formation = gmFormation(this);
    if (!formation) return;
    const over = asksBoard(event) ? await askJourneyEncounter(formation) : null;
    if (asksBoard(event) && !over) return;
    // A throw that cannot load its tables answers nothing, and the press says so once.
    const thrown = await postEncounterThrow(formation, { activity: "travel", manual: true, over });
    if (!thrown) sayUnloaded();
    this.render();
  }),

  /**
   * End the day. The figures logged are the ones the panel was showing —
   * derived once, by `closeDay`, not re-derived by the engine. A seat that owns
   * a member presses it too; the Judge's client closes the day. A right click
   * opens the board of the night's own rolls first, with the day's sailing at
   * sea (`askEndDay`).
   */
  travelEndDay: rollAction(async function travelEndDay(event) {
    const formation = partyOf(this);
    if (!formation || !seatOwnsMember(formation)) return;
    await withSwap(async (swap) => {
      const said = await askEndDay(formation, event, swap);
      if (said) await requestPartyPress(formation, "endDay", said);
    });
    this.render();
  }),

  /**
   * A day-kind tile: the same write the kind select made, through the form's own
   * path, so a forced march the ladder bars is asked of the Judge and refused to
   * a seat as before.
   */
  async dayKind(_event, target) {
    const kind = target?.dataset?.kind ?? "";
    if (!kind || !this.formation) return;
    await onChangeForm.call(this, null, null, { object: { "travel.day.kind": kind } });
  },

  /** Take the activity off one box of the day board; the box then offers its picker again. */
  async daySlotClear(_event, target) {
    const index = Number(target?.dataset?.index);
    if (!Number.isInteger(index) || !this.formation) return;
    await onChangeForm.call(this, null, null, { object: { [`travel.day.slot.${index}`]: "" } });
  },

  /**
   * Confirm the day, or press Unconfirm (`data-confirm="0"`). Any seat that owns
   * a member presses it; the Judge's client writes it and posts the plan.
   */
  async dayConfirm(_event, target) {
    const formation = this.formation;
    if (!formation || !seatOwnsMember(formation)) return;
    await requestPartyPress(formation, "dayConfirm", { confirmed: target?.dataset?.confirm !== "0" });
    this.render();
  },

  /** Make camp, or break it. A seat that owns a member presses it too; the Judge's client does the work. */
  async makeCamp() {
    const formation = this.formation;
    if (!formation || !seatOwnsMember(formation)) return;
    await requestPartyPress(formation, "makeCamp");
    this.render();
  },

  async breakCamp() {
    const formation = this.formation;
    if (!formation || !seatOwnsMember(formation)) return;
    await requestPartyPress(formation, "breakCamp");
    this.render();
  },

  /** The Judge wakes one camper, puts one back to sleep, or wakes the camp. */
  async campWake(_event, target) {
    const formation = gmFormation(this);
    if (formation) await wakeCamper(formation.id, target?.dataset?.actorId ?? "");
    this.render();
  },

  async campSleep(_event, target) {
    const formation = gmFormation(this);
    if (formation) await sleepCamper(formation.id, target?.dataset?.actorId ?? "");
    this.render();
  },

  async campWakeAll() {
    const formation = gmFormation(this);
    if (formation) await wakeAll(formation.id);
    this.render();
  },

  /**
   * A group button of the camp's night rows: one answer written to every head
   * this seat owns, in one press. The relay tests the ownership again per head.
   */
  async campHeads(_event, target) {
    const formation = this.formation;
    const patch = CAMP_HEAD_SETS[target?.dataset?.set];
    if (!formation || !patch || !seatOwnsMember(formation)) return;
    const heads = mouthsOf(formation).rows.filter((r) => r.actor?.isOwner && r.bodies > 0).map((r) => r.member.actorId);
    if (heads.length) await requestPartyPress(formation, "campHead", { heads, patch });
    this.render();
  },

  async disband() {
    const formation = gmFormation(this);
    if (!formation) return;
    const confirmed = await foundry.applications.api.DialogV2.confirm({
      classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
      window: { title: game.i18n.localize("ACKS-FORMATION.app.disband") },
      content: `<p>${game.i18n.format("ACKS-FORMATION.app.disbandConfirm", { name: foundry.utils.escapeHTML(String(formation.name ?? "")) })}</p>`,
    });
    if (!confirmed) return;
    if (formation.mapSession) await closeMapSession(formation, { silent: true });
    await disband(formation);
    this._afterDisband?.();
  },

  /** Out of the party. A player takes out their own, through the GM client. */
  async removeMember(event, target) {
    const formation = this.formation;
    const actorId = target.closest("[data-actor-id]")?.dataset.actorId;
    if (!formation || !actorId) return;
    if (!game.user.isGM) return void (await requestTakeOut(formation, actorId));
    await removeMember(formation, actorId);
    this.render();
  },

  /** One of a player's own actors into the party, from the Order tab's list. */
  async bringIn(event, target) {
    const formation = this.formation;
    const actor = game.actors.get(target.dataset.actorId);
    if (formation && actor) await requestBringIn(formation, actor);
  },

  /** Up/down move by a full rank when marching multiple abreast. */
  async memberUp(event, target) {
    await reorder(this, target, "up");
  },

  async memberDown(event, target) {
    await reorder(this, target, "down");
  },

  async memberLeft(event, target) {
    await reorder(this, target, "left");
  },

  async memberRight(event, target) {
    await reorder(this, target, "right");
  },

  /** GM toggles anyone's roles; a player declares roles for their own character. */
  async toggleRole(event, target) {
    const formation = this.formation;
    if (!formation) return;
    const actorId = target.closest("[data-actor-id]")?.dataset.actorId;
    const role = target.dataset.role;
    if (game.user.isGM) {
      // Same authority as the light panel: the kit appears rather than the role
      // being refused.
      await toggleRole(formation, actorId, role, { override: true });
      this.render();
      return;
    }
    if (!actorId || !ownsActor(actorId)) return;
    await requestPartyAction(formation.id, "role", { actorId, role });
  },

  /** Step out of the party token, or step back in. The GM moves anyone; a player moves their own character. */
  async toggleDetach(event, target) {
    const formation = this.formation;
    if (!formation) return;
    const actorId = target.closest("[data-actor-id]")?.dataset.actorId;
    if (game.user.isGM) {
      // A down member is carried, not sent out: the Judge's press sends them anyway, with a warning.
      const member = formation.members.find((m) => m?.actorId === actorId);
      const actor = game.actors.get(actorId);
      if (member && detachRefusal(formation, member, actor) === "down") {
        notifyGuidance("warn", loc("warn.detachDown", { name: actor?.name ?? "" }));
      }
      const result = await toggleDetachMember(formation, actorId, { override: true });
      if (result) {
        const name = game.actors.get(actorId)?.name ?? "";
        await announce(formation, loc(`chat.${result}`, { name }));
      } else {
        // Nothing moved. The commonest cause is a formation with no party token
        // on the canvas, where the deploy has no anchor to place a body beside.
        notifyFault("warn", loc("warn.detachFailed"));
      }
      this.render();
      return;
    }
    if (!actorId || !ownsActor(actorId)) return;
    await requestPartyAction(formation.id, "detach", { actorId });
  },

  /** Skill audit: how every party roll resolves per member; custom-skill flags. A seat that owns a member opens it too. */
  async openSkillAudit() {
    const formation = this.formation;
    if (!formation || !seatOwnsMember(formation)) return;
    const open = foundry.applications.instances.get(auditWindowId(formation.id));
    if (open) open.render({ force: true });
    else new SkillAuditApp({ formationId: formation.id }).render(true);
  },

  /**
   * Change the party's image like any other actor: actor, prototype, and
   *  placed token all update together.
   */
  async editPartyImage() {
    const formation = this.formation;
    if (!formation) return;
    const actor = getPartyActor(formation);
    // The picker browses files, which core withholds from a seat without FILES_BROWSE; the actor write needs its OWNER.
    if (!actor?.isOwner || !game.user.can("FILES_BROWSE")) return;
    const FilePickerCls = foundry.applications.apps.FilePicker.implementation;
    new FilePickerCls({
      type: "image",
      current: actor.img,
      callback: async (path) => {
        await actor.update({ "img": path, "prototypeToken.texture.src": path });
        const token = getPartyToken(formation);
        if (token) await token.update({ "texture.src": path });
        this.render();
      },
    }).browse();
  },

  /** Open a Map item's sheet from the maps list. */
  async openMapItem(event, target) {
    const uuid = target.closest("[data-item-uuid]")?.dataset.itemUuid;
    docOf(uuid)?.sheet?.render(true);
  },

  /** I-formation from roles and sheet data: full front & back lines, utility centered. */
  async autoArrange() {
    const formation = this.formation;
    if (!formation || !seatOwnsMember(formation)) return;
    await requestPartyPress(formation, "autoArrange");
    this.render();
  },

  /**
   * Remember the current arrangement under a name the seat gives it. The saved
   * orders are one world setting every party shares, so the write is direct and
   * only a seat that may change world settings makes it.
   */
  async saveMarchingOrder() {
    const formation = this.formation;
    if (!formation || !seatOwnsMember(formation) || !seatCanSaveOrders()) return;
    const name = await promptForOrderName(formation);
    if (!name) return;
    const saved = await saveTemplate(formation, name);
    if (!saved) return;
    ui.notifications.info(
      loc(saved.replaced ? "marching.replaced" : "marching.saved", { name: saved.template.name }),
    );
    this.render();
  },

  /**
   * Put the party back into a saved arrangement, or forget one. The pick runs on
   * this seat. A seat that is not the Judge's sends the chosen order's id to the
   * Judge's client, which writes the record and answers `{ok: false}` while a
   * fight is on; Forget is offered only to a seat that may write world settings,
   * and writes direct.
   */
  async loadMarchingOrder() {
    const formation = this.formation;
    if (!formation || !seatOwnsMember(formation)) return;
    const picked = await pickMarchingOrder();
    if (!game.user.isGM && picked?.template && picked.action === "apply") {
      const answer = await requestPartyAction(formation.id, "formUp", { templateId: picked.template.id });
      if (answer?.ok === false) notifyGuidance("warn", game.i18n.localize("ACKS-FORMATION.marching.notInCombat"));
      this.render();
      return;
    }
    if (await carryOutPick(formation, picked)) this.render();
  },

  async addBlank() {
    const formation = this.formation;
    if (!formation || !seatOwnsMember(formation)) return;
    await requestPartyPress(formation, "addBlank");
    this.render();
  },

  async removeBlank(event, target) {
    const formation = this.formation;
    if (!formation || !seatOwnsMember(formation)) return;
    const cell = Number(target.closest("[data-cell-index]")?.dataset.cellIndex);
    if (!Number.isInteger(cell)) return;
    await requestPartyPress(formation, "removeBlank", { cell });
    this.render();
  },

  /** GM shields any light; a player shields lights their character carries. */
  async toggleShield(event, target) {
    const formation = this.formation;
    if (!formation) return;
    const lightId = target.closest("[data-light-id]")?.dataset.lightId;
    if (game.user.isGM) {
      await toggleShield(formation, lightId);
      this.render();
      return;
    }
    const light = formation.lights.find((l) => l.id === lightId);
    if (!light || !ownsActor(light.bearerId)) return;
    await requestPartyAction(formation.id, "lightShield", { lightId });
  },

  /**
   * Shutter or open a member's magic light. The write is the effect's own, so
   * it needs no relay: whoever owns the effect makes it, and the redraw comes
   * from the effect hooks on every client.
   */
  async shutterMagicLight(event, target) {
    const actor = game.actors.get(target.dataset.lightActor);
    const effect = appliedEffects(actor).find((e) => e.id === target.dataset.lightEffect);
    if (!effect) return;
    await setLightShutter(effect, !isLightShuttered(effect));
  },

  /**
   * Open the record behind a magic light row whose reach is blank, on core's own
   * effect sheet, where its bands are typed. The record is the seat's own to
   * edit or it is not opened: the row draws the control only for an owner, and
   * the press asks again.
   */
  async setLightReach(event, target) {
    const actor = game.actors.get(target.dataset.lightActor);
    const effect = appliedEffects(actor).find((e) => e.id === target.dataset.lightEffect);
    if (!effect?.isOwner) return;
    effect.sheet?.render(true);
  },

  /** Cast the light spell the Kit tab's row has picked, as the Magic tab's Cast does (`pressLightCast`). */
  castLightSpell: rollAction(/** @type {(this: object, event: Event, target: HTMLElement) => Promise<void>} */ async function castLightSpell(event, target) {
    await pressLightCast(this, event, target);
  }),

  /**
   * Pace (RR p. 263): careful exploration, or hurried. A seat that owns a member
   * sets it too; the press names the pace it wants, so a second press from another
   * seat changes nothing.
   */
  async togglePace() {
    const formation = this.formation;
    if (!formation || !seatOwnsMember(formation)) return;
    await requestPartyPress(formation, "pace", { hurried: !isHurried(formation) });
    this.render();
  },

  /**
   * Light a new light. A seat that owns a member declares it to the Judge's
   * client, which asks the member's gear as the character's own sheet does; the
   * Judge's own press supplies what is missing.
   */
  async addLight() {
    const formation = this.formation;
    if (!formation || !seatOwnsMember(formation)) return;
    const type = this.element.querySelector("[data-pick=lightType]")?.value;
    const bearerId = this.element.querySelector("[data-pick=lightBearer]")?.value;
    if (!type || !bearerId) return;
    if (!game.user.isGM) {
      await requestPartyAction(formation.id, "light", { lightType: type, bearerId });
      return;
    }
    // A GM handing out a light is describing the world, not shopping in it.
    await addLight(formation, type, bearerId, { override: true });
    this.render();
  },

  /** GM douses/relights any light; a player, their own character's. */
  async toggleLight(event, target) {
    const formation = this.formation;
    if (!formation) return;
    const lightId = target.closest("[data-light-id]")?.dataset.lightId;
    if (game.user.isGM) {
      await toggleLight(formation, lightId);
      this.render();
      return;
    }
    const light = formation.lights.find((l) => l.id === lightId);
    if (!light || !ownsActor(light.bearerId)) return;
    await requestPartyAction(formation.id, "lightToggle", { lightId });
  },

  /** The Judge puts out any light; a seat that owns the bearer puts out theirs, through the relay. */
  async removeLight(event, target) {
    const formation = this.formation;
    if (!formation) return;
    const lightId = target.closest("[data-light-id]")?.dataset.lightId;
    const light = formation.lights.find((l) => l.id === lightId);
    if (!light || (!game.user.isGM && !ownsActor(light.bearerId))) return;
    await requestPartyPress(formation, "lightRemove", { lightId });
    this.render();
  },

  /**
   * Track a spell: the Judge writes it direct; a seat that owns the caster sends the
   * name, the turns and the caster to the Judge's client (`spell`, which checks the
   * ownership again).
   */
  async addSpell() {
    const formation = this.formation;
    if (!formation || !seatOwnsMember(formation)) return;
    const pick = this.element.querySelector("[data-pick=spellPick]")?.value ?? "";
    const manualName = this.element.querySelector("[data-pick=spellName]")?.value?.trim() ?? "";
    const manualTurns = Number(this.element.querySelector("[data-pick=spellTurns]")?.value) || 0;
    const manualCaster = this.element.querySelector("[data-pick=spellCaster]")?.value ?? null;

    let name = manualName;
    let casterId = manualCaster;
    let turns = manualTurns;
    let source = SPELL_SOURCES.hand;
    if (pick) {
      const [actorId, itemId] = pick.split("|", 2);
      const caster = game.actors.get(actorId);
      const item = caster?.items.get(itemId);
      if (item) {
        name = item.name;
        casterId = actorId;
        turns = manualTurns || trackedSpellTurns(caster, item, { roll: rollTotal }) || 0;
        if (!manualTurns) source = SPELL_SOURCES.spell;
      }
    }
    if (!name) {
      notifyGuidance("warn", game.i18n.localize("ACKS-FORMATION.warn.spellNeedsName"));
      return;
    }
    if (!(turns > 0)) {
      notifyGuidance("warn", game.i18n.localize("ACKS-FORMATION.warn.spellNeedsTurns"));
      return;
    }
    if (game.user.isGM) {
      await addSpell(formation, { name, casterId, turns, source });
      this.render();
      return;
    }
    if (!casterId || !ownsActor(casterId)) return;
    await requestPartyAction(formation.id, "spell", { name, casterId, turns, source });
  },

  async removeSpell(event, target) {
    const press = trackedSpellPress(this, target);
    if (!press) return;
    await requestPartyPress(press.formation, "spellRemove", { spellId: press.spellId });
    this.render();
  },

  async spellPlus(event, target) {
    await adjustTrackedSpell(this, target, 1);
  },

  async spellMinus(event, target) {
    await adjustTrackedSpell(this, target, -1);
  },

  /**
   * Members roll the pressed save; the saves rail's Magical toggle
   * (`app.magical`) says against what. A Judge rolls for every member; a seat
   * owning a member rolls for the members it owns, the save being each
   * character's own act.
   */
  partySave: rollAction(async function partySave(event, target) {
    const formation = partyOf(this);
    if (!formation || !seatOwnsMember(formation)) return;
    const magical = this.magical !== false;
    /** @type {(actor: import("./party-record.mjs").MemberActor) => boolean} */
    const own = (actor) => actor.isOwner;
    const who = game.user.isGM ? { magical } : { magical, only: own };
    const save = dataOf(target, "save");
    const edits = await askPartySave(formation, save, { ...who, event });
    const now = partyOf(this);
    if (edits && now) await rollPartySave(now, save, { ...who, edits });
  }),

  /**
   * One party check, from a cell that names it. A Judge rolls it directly; a
   * seat owning a member declares it to the Judge's client (the `check` op),
   * which rolls it and keeps the result.
   */
  partyCheck: rollAction(async function partyCheck(event, target) {
    const formation = this.formation;
    if (!formation || !seatOwnsMember(formation)) return;
    if (await pressPartyCheck(this, dataOf(target, "check"), event)) this.render();
  }),

  /** The Skills tab's press for everyone: `pressSkillAll`. */
  skillAll: rollAction(pressSkillAll),

  /** Post one card the players roll an open ability from: `pressSkillAsk`. */
  skillAsk: pressSkillAsk,

  /** The Skills tab's press for one member: `pressSkillOne`. */
  skillOne: rollAction(pressSkillOne),

  /**
   * The sheet's settings that are not figures: the encounter table the party
   * draws from. The pick is written by the form handler, the route the field
   * took when it stood on the sheet.
   */
  async tweaks() {
    const formation = gmFormation(this);
    if (!formation) return;
    const tableId = await askEncounterTable(String(formation.tableId ?? ""));
    if (tableId === null) return;
    await onChangeForm.call(this, null, null, { object: { tableId } });
  },

  /**
   * A stationary turn: the clock spends it once and the turn plan resolves. A
   * seat that owns a member asks the Judge for it; nothing moves until the
   * Judge presses.
   */
  async advanceTurn() {
    const formation = this.formation;
    if (!formation || !seatOwnsMember(formation)) return;
    if (!game.user.isGM) {
      await requestPartyAction(formation.id, "askPress", { press: "turn" });
      return;
    }
    await resolvePlanTurn(formation);
    this.render();
  },

  /**
   * One bookkeeping round (1 minute) — hasty actions, short delays. The press
   * also resolves the plan's round-length entries (`resolvePlanRound`); a round
   * that movement, combat or a crossing counts does not. A seat that owns a
   * member asks the Judge for it.
   */
  async advanceRound() {
    const formation = this.formation;
    if (!formation || !seatOwnsMember(formation)) return;
    if (!game.user.isGM) {
      await requestPartyAction(formation.id, "askPress", { press: "round" });
      return;
    }
    await advanceRounds(formation, 1, { reason: "manual" });
    await resolvePlanRound(formation);
    this.render();
  },

  /**
   * Search here: the scene search opens at the place the party stands in (or its
   * screen where one is open). A seat that owns a member sends the press to the
   * Judge's client, which makes the Judge's own call.
   */
  async searchHere() {
    const formation = this.formation;
    if (!formation || !seatOwnsMember(formation)) return;
    if (!game.user.isGM) {
      await requestPartyPress(formation, "searchHere");
      return;
    }
    await globalThis.acksExtras?.sceneSearch?.searchHere?.({ partyId: formation.id });
  },

  /**
   * The rest: the turn rests whatever the plan says, and the plan resolves. A
   * seat that owns a member declares it, and the Judge's client takes the turn.
   */
  async restTurn() {
    const formation = this.formation;
    if (!formation || !seatOwnsMember(formation)) return;
    if (!game.user.isGM) {
      await requestPartyAction(formation.id, "rest");
      return;
    }
    await resolvePlanTurn(formation, { resting: true });
    this.render();
  },

  /**
   * Lock the choice in a member's Turn plan row. The Judge writes it: a
   * refusal a player would get is a warning on the row and the lock stands,
   * and only a choice nothing can be built from stays refused. A player is
   * refused here with the reason, in a toast and on the row, since the relay
   * answers nothing, and otherwise relays the request for the Judge's client
   * to decide again.
   */
  async planLock(_event, target) {
    const formation = this.formation;
    const row = target.closest("[data-plan-actor]");
    const actorId = row?.dataset.planActor;
    const pick = parsePick(row?.querySelector("[data-pick]")?.value);
    if (!formation || !actorId || !pick) return;
    const request = { actorId, key: pick.key, option: pick.option };
    if (!game.user.isGM && !ownsActor(actorId)) return;
    const actor = game.actors.get(actorId);
    const turn = formation.clock?.turnsTotal ?? 0;
    const note = (kind, reason) => {
      const held = planNote(kind, reason, actor, turn);
      if (held) this.planNotes.set(actorId, held);
      else this.planNotes.delete(actorId);
      this.render();
    };
    this.planNotes.delete(actorId);
    if (game.user.isGM) {
      const done = await lockPlanAsJudge(formation, { ...request, by: game.user.id });
      if (done.ok) {
        if (done.warned) note("warned", done.warned.reason);
        return;
      }
      const said = reasonText(done.reason, actor);
      if (said) notifyGuidance("warn", said);
      note("refused", done.reason);
      return;
    }
    await warmPlanMembers(formation, [actorId]);
    const refused = planRefusal(formation, request);
    if (refused) {
      const said = reasonText(refused.reason, actor);
      if (said) notifyGuidance("warn", said);
      note("refused", refused.reason);
      return;
    }
    await requestPartyAction(formation.id, "plan", request);
  },

  /** Clear a member's Turn plan row: they keep watch again. */
  async planUnlock(_event, target) {
    const formation = this.formation;
    const actorId = target.closest("[data-plan-actor]")?.dataset.planActor;
    if (!formation || !actorId) return;
    this.planNotes.delete(actorId);
    if (game.user.isGM) {
      await unlockPlan(formation, actorId);
      return;
    }
    if (!ownsActor(actorId)) return;
    await requestPartyAction(formation.id, "plan", { actorId, unlock: true });
  },

  /** Open a crossing of the kind the begin row's pick names. The Judge's seat opens it; another seat that owns the party actor sends the press. */
  async crossingBegin(_event, target) {
    const formation = partyOwnerFormation(this);
    const kind = target.closest(".acks-extras-crossing")?.querySelector("[data-pick='crossing-kind']")?.value;
    if (!formation || !kind) return;
    if (game.user.isGM) await beginCrossing(formation, kind);
    else await requestCrossingRun(formation, "begin", { kind });
    this.render?.();
  },

  /** Close the crossing, members and all. The Judge's seat closes it; another seat that owns the party actor sends the press. */
  async crossingEnd() {
    const formation = partyOwnerFormation(this);
    if (!formation) return;
    if (game.user.isGM) await endCrossing(formation);
    else await requestCrossingRun(formation, "end");
    this.render?.();
  },

  /**
   * One stretch thrown for every member whose row allows it with no warning.
   * The Judge's seat throws for all; another seat that owns the party actor
   * sends the press and the Judge's client throws for the members it owns.
   */
  crossingThrowAll: rollAction(/** @this {PartySheet} */ async function crossingThrowAll(event) {
    const formation = partyOwnerFormation(this);
    if (!formation) return;
    const edits = await askCrossing(formation, { event });
    if (!edits) return;
    const { left } = game.user.isGM ? await throwAll(formation, { edits }) : (await requestCrossingRun(formation, "throwAll", { edits })) ?? {};
    if (left) ui.notifications.info(loc("crossing.leftForJudge", { count: left }));
    this.render?.();
  }),

  /**
   * One member's throw. The Judge's seat throws it; a player's seat hands the
   * press to `requestCrossingThrow`, which relays it to the GM client.
   */
  crossingThrow: rollAction(/** @this {PartySheet} */ async function crossingThrow(event, target) {
    const formation = this.formation;
    const actorId = target.dataset.actorId;
    if (!formation || !actorId) return;
    if (!game.user.isGM) {
      if (ownsActor(actorId)) await requestCrossingThrow(formation, actorId, null, event);
      return;
    }
    const edits = await askCrossing(formation, { actorId, event });
    if (edits) warnRefusal(await throwFor(formation, actorId, { edits }), actorId);
    this.render?.();
  }),

  /**
   * One stuck squeezer's way out, the step on the button: wiggling backwards on
   * the save or pushing forward on the Dungeonbashing throw. The Judge's seat
   * throws it; a player's seat hands the press to `requestCrossingThrow`.
   */
  crossingEscape: rollAction(/** @this {PartySheet} */ async function crossingEscape(event, target) {
    const formation = this.formation;
    const actorId = target.dataset.actorId;
    const step = target.dataset.step;
    if (!formation || !actorId || !step) return;
    if (!game.user.isGM) {
      if (ownsActor(actorId)) await requestCrossingThrow(formation, actorId, step, event);
      return;
    }
    const edits = await askCrossing(formation, { actorId, step, event });
    if (edits) warnRefusal(await throwFor(formation, actorId, { step, event, edits }), actorId);
    this.render?.();
  }, (target) => target.dataset.step === "push"),

  /**
   * One member's jump attempt over a gap. The Judge's seat rolls it; a
   * player's seat hands the press to `requestCrossingThrow`, which relays it.
   */
  crossingAttempt: rollAction(async function crossingAttempt(event, target) {
    if (await crossingJumpPress(this, event, target, "attempt")) this.render?.();
  }),

  /** A hanging jumper's climb up, pressed the same way as the attempt. */
  crossingClimbUp: rollAction(/** @this {PartySheet} */ async function crossingClimbUp(event, target) {
    if (await crossingJumpPress(this, event, target, "climbUp")) this.render?.();
  }),

  /**
   * A member's landing save, rolled through the system's own save roll. The
   * member's owner presses it: the Judge's seat rolls it with the press's
   * event, another seat hands it to `requestCrossingLanding`, which relays it.
   */
  async crossingLand(event, target) {
    const formation = this.formation;
    const actorId = target.dataset.actorId;
    if (!formation || !actorId || (!game.user.isGM && !ownsActor(actorId))) return;
    if (!game.user.isGM) {
      await requestCrossingLanding(formation, actorId, "land");
      return;
    }
    warnRefusal(await landFor(formation, actorId, { event }), actorId);
    this.render?.();
  },

  /**
   * A failed landing reported on the footing the row's pick names, with the
   * figures it yields. No hit point or condition is applied,
   * and a member who has attempted the jump has the pick written to the record.
   * The member's owner presses it; a seat that is no Judge relays it.
   */
  async crossingLandingFailed(_event, target) {
    const formation = this.formation;
    const actorId = target.dataset.actorId;
    const footing = target.closest(".acks-extras-crossing-landing")?.querySelector("[data-pick='crossing-footing']")?.value;
    if (!formation || !actorId || (!game.user.isGM && !ownsActor(actorId))) return;
    if (!game.user.isGM) {
      await requestCrossingLanding(formation, actorId, "footing", { footing });
      return;
    }
    warnRefusal(await reportLanding(formation, actorId, footing), actorId);
    this.render?.();
  },

  /**
   * A hurt ledge member's balance save, rolled through the system's own save roll.
   * The member's owner presses it: the Judge's seat rolls it with the press's
   * event, another seat hands it to `requestCrossingBalance`, which relays it.
   */
  async crossingBalance(event, target) {
    const formation = this.formation;
    const actorId = target.dataset.actorId;
    if (!formation || !actorId || (!game.user.isGM && !ownsActor(actorId))) return;
    if (!game.user.isGM) {
      await requestCrossingBalance(formation, actorId);
      return;
    }
    warnRefusal(await balanceFor(formation, actorId, { event }), actorId);
    this.render?.();
  },

  /**
   * The grappling hook thrown for the member the strip's By select names. The Judge's seat throws it; a
   * player's seat hands the press to `requestCrossingHook`, which relays it. The throw bills no time and
   * says nothing in the chat; a refusal that has words is said as a warning.
   */
  crossingHook: rollAction(async function crossingHook(event, target) {
    const formation = partyOf(this);
    const actorId = ropePick(target, "crossing-hook-by");
    if (!formation || !actorId) return;
    if (!game.user.isGM) {
      if (ownsActor(actorId)) await requestCrossingHook(formation, actorId, event);
      this.render?.();
      return;
    }
    await pressHook(formation, actorId, event);
    this.render?.();
  }),

  /**
   * The next step of the rope's rig for the member the strip's Rigged by select names: securing, a crawl's
   * far hook (the hook's own throw) or tightening, as the button's step says. The Judge's seat does it; a
   * player's seat hands the press to the relay. The step's rounds are billed by the press.
   */
  crossingRig: rollAction(async function crossingRig(event, target) {
    const formation = partyOf(this);
    const actorId = ropePick(target, "crossing-rig-by");
    const step = dataOf(target, "step");
    if (!formation || !actorId || !step) return;
    if (!game.user.isGM) {
      if (ownsActor(actorId)) await (step === "hook" ? requestCrossingHook(formation, actorId, event) : requestCrossingRig(formation, actorId, step));
      this.render?.();
      return;
    }
    if (step === "hook") await pressHook(formation, actorId, event);
    else warnRefusal(await rigPress(formation, actorId, { step }), actorId);
    this.render?.();
  }, (target) => dataOf(target, "step") === "hook"),

  /** The Judge's row press that rules a member fell: the record, the held conditions and the fall reported to the Judges. */
  async crossingFell(_event, target) {
    const formation = this.formation;
    const actorId = target.dataset.actorId;
    if (!formation || !actorId || !game.user.isGM) return;
    warnRefusal(await markFell(formation, actorId), actorId);
    this.render?.();
  },

  /** The Judge's "Took damage" press: puts a ledge member's balance save due for damage the hit-point hook could not see. */
  async crossingDamaged(_event, target) {
    const formation = this.formation;
    const actorId = target.dataset.actorId;
    if (!formation || !actorId || !game.user.isGM) return;
    warnRefusal(await markBalanceDue(formation, actorId), actorId);
    this.render?.();
  },

  /**
   * A drowning member brought to the surface: afloat again, the rescuer and the
   * held drowning let go. The drowning member's owner presses it: the Judge's
   * seat runs it, another seat hands it to `requestCrossingLanding`.
   */
  async crossingHaul(_event, target) {
    const formation = this.formation;
    const actorId = target.dataset.actorId;
    if (!formation || !actorId || (!game.user.isGM && !ownsActor(actorId))) return;
    if (!game.user.isGM) {
      await requestCrossingLanding(formation, actorId, "haul");
      return;
    }
    warnRefusal(await haulToSurface(formation, actorId), actorId);
    this.render?.();
  },

  /** The encounter check of a delve, or of a city's street. A right click opens its board: the table in use, its rows, and whether anything is thrown. */
  encounterNow: rollAction(async function encounterNow(event) {
    const formation = gmFormation(this);
    if (!formation) return;
    if (await pressStreet(formation, event)) return;
    const over = asksBoard(event) ? await askEncounterCheck(formation) : null;
    if (asksBoard(event) && !over) return;
    await encounterCheck(formation, { manual: true, over });
  }),

  /** Spend the party's rations. A Judge spends for every member; a seat owning a member spends for the members it owns, whose packs it may write. */
  async consumeRations() {
    const formation = this.formation;
    if (!formation || !seatOwnsMember(formation)) return;
    await consumeRations(formation, game.user.isGM ? {} : { only: (actor) => actor.isOwner });
  },

  /**
   * Fill every sized water vessel carried by a member this seat owns. No
   * Judge-only gate: a Judge owns every actor, so Foundry's own ownership of
   * the actor holding the vessel decides. One notice says what was filled and
   * which vessels were left for want of a size.
   */
  async refillVessels() {
    const formation = this.formation;
    if (!formation || !seatOwnsMember(formation)) return;
    const { filled, skipped } = await refillVessels(formation, { only: (actor) => actor.isOwner });
    const said = [];
    if (filled.length) {
      said.push(loc("camp.vessels.refilled", { count: filled.length }));
      if (!standingWaterOf(underRoof(travelOf(formation)))) said.push(loc("camp.vessels.noWater"));
    }
    if (skipped.length) {
      said.push(loc("camp.vessels.skipped", { items: skipped.map(({ actor, item }) => `${actor.name}: ${item.name}`).join(", ") }));
    }
    ui.notifications.info(said.length ? said.join(" ") : loc("camp.vessels.nothing"));
    this.render?.();
  },

  async togglePause() {
    const formation = gmFormation(this);
    if (!formation) return;
    // A journey honours only the Judge's own pause, so it toggles on who paused
    // it; the turn clock's modes toggle the flag itself.
    const was = travelOf(formation).mode === "journey"
      ? formation.clock.pausedBy === "judge"
      : Boolean(formation.clock.paused);
    formation.clock.paused = !was;
    // Who paused it is recorded.
    formation.clock.pausedBy = formation.clock.paused ? "judge" : null;
    // Re-anchor the tracker so distance covered while paused is not counted,
    // at the stored corner: a move this client is still drawing has its
    // prepared corner part way along.
    const token = getPartyToken(formation);
    if (token) formation.clock.lastPosition = storedPosition(token);
    await updateFormation(formation);
    this.render();
  },

  /** Clock-only rollback for accidental drags (world time is not rewound). */
  async undoTurn() {
    const formation = gmFormation(this);
    if (!formation) return;
    formation.clock.turnsTotal = Math.max(0, formation.clock.turnsTotal - 1);
    formation.clock.turnsSinceRest = Math.max(0, formation.clock.turnsSinceRest - 1);
    formation.clock.carryFeet = 0;
    await updateFormation(formation);
    this.render();
  },

  /* --- Maps --- */

  async newMap() {
    const formation = gmFormation(this);
    if (!formation) return;
    const confirmed = await foundry.applications.api.DialogV2.confirm({
      classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
      window: { title: game.i18n.localize("ACKS-FORMATION.map.newMap") },
      content: `<p>${game.i18n.localize("ACKS-FORMATION.map.newMapConfirm")}</p>`,
    });
    if (!confirmed) return;
    await startMapSession(formation);
    this.render();
  },

  async archiveMap() {
    const formation = gmFormation(this);
    if (!formation) return;
    if (await archiveSession(formation, { warn: true })) {
      ui.notifications.info(game.i18n.localize("ACKS-FORMATION.map.archived"));
    }
    this.render();
  },

  async closeMap() {
    const formation = gmFormation(this);
    if (!formation) return;
    await closeMapSession(formation);
    this.render();
  },

  /** GM anchors any map; a player consults (anchors) a map their member holds. */
  async anchorMap(event, target) {
    const formation = this.formation;
    if (!formation) return;
    const itemUuid = target.closest("[data-item-uuid]")?.dataset.itemUuid;
    if (game.user.isGM) {
      await anchorMap(formation, itemUuid);
      this.render();
      return;
    }
    const holder = docOf(itemUuid)?.parent;
    if (!holder?.isOwner) return;
    await requestPartyAction(formation.id, "anchorMap", { itemUuid });
  },

  async saveFogMap() {
    if (!game.user.isGM) return;
    await saveFogAsMapItem();
    this.render();
  },

  /**
   * Trapbreaking: pick the character, the trap, and the column of the table.
   *
   * The same action for a Judge and for a player — the dialog itself decides
   * whose characters it offers, which traps it is allowed to list, and whether
   * the throw is rolled here or declared to the Judge's client.
   */
  async openTrapbreak() {
    const id = this.formation?.id;
    if (id) openTrapbreakApp(id);
  },
};

/**
 * Form submit handler: the party actor's description — the one field the
 * sheet writes to the actor itself, written by whoever owns that actor — and,
 * on a seat that owns a member, the record's fields (`applyPartyForm`): the
 * Judge's applies the whole submit, any other seat relays the allow-listed
 * part to the Judge's client (`requestPartyForm`). The crossing's setup fields
 * are flags on the party actor, written from the seat of whoever owns it.
 */
export async function onChangeForm(event, form, formData) {
  const data = foundry.utils.expandObject(formData.object);
  const formation = this.formation;
  if (!formation) return;
  let changed = false;
  // A refused or clamped entry writes nothing but must still redraw, or the
  // field keeps showing the number the formation did not take.
  let redraw = false;
  const description = foundry.utils.getProperty(data, "system.description");
  const actor = typeof description === "string" ? getPartyActor(formation) : null;
  if (actor?.isOwner && description !== (actor.system?.description ?? "")) {
    await actor.update({ "system.description": description });
    redraw = true;
  }
  // The crossing's setup fields are flags on the party actor, so they follow
  // its owner whether or not the seat owns a member: each changed one is
  // written by its own path, from this client.
  if (data.crossing && getPartyActor(formation)?.isOwner && readCrossing(formation)) {
    await applyCrossingForm(formation, data.crossing);
    redraw = true;
  }
  // The record's fields below follow the seat that owns a member: the Judge's
  // applies them here, any other seat sends them to the Judge's client.
  if (!seatOwnsMember(formation)) {
    if (redraw) this.render();
    return;
  }
  if (!game.user.isGM) {
    // A refused field redraws as well, or the control keeps the refused value.
    await requestPartyForm(formation, data);
    this.render();
    return;
  }
  // A forced march the survival ladder bars is the Judge's call: ask once,
  // here, so a Cancel drops the kind from the write and the select redraws
  // on the day it was.
  let override = false;
  const day = data.travel?.day;
  if (day?.kind === "forced" && day.kind !== travelOf(formation).day.kind) {
    const barred = forcedMarchBar(formation);
    if (barred.length) {
      override = await confirmBarOverride(barred);
      if (!override) delete day.kind;
    }
  }
  const applied = await applyPartyForm(formation, data, { judge: true, override });
  sayPartyFormAnswer(applied);
  changed = applied.changed;
  redraw ||= applied.redraw;
  if (changed || redraw) this.render();
}

/**
 * A drowning member's Rescuer select: a change names or clears the rescuer. The
 * Judge's seat writes it; a player's relays it for a rescuer they own
 * (`requestCrossingRescue`). The select is a staging pick, so its change is no
 * form submit, and it is spent before the write so the redraw shows what was
 * stored; a refusal is said as a warning and the redraw puts the stored
 * rescuer back.
 */
async function changeRescuer(app, select) {
  const formation = app.formation;
  const drownedId = select.dataset.rescueFor;
  if (!formation || !drownedId) return;
  spendPicks(app.element, [select.dataset.pick]);
  if (game.user.isGM) {
    const result = await setRescuer(formation, drownedId, select.value);
    if (!result.ok) {
      const said = rescueRefusalWords(result.refused, game.actors.get(select.value));
      if (said) notifyGuidance("warn", said);
    }
  } else {
    await requestCrossingRescue(formation, drownedId, select.value);
  }
  app.render?.();
}

/**
 * A rung select of the Stores tab's Going without table: a change sets that
 * member's hunger or thirst rung by hand (`setBodyRung`). A rung belongs to the
 * actor, not the formation record, so the write is the actor's, made from this
 * seat where it owns the actor: the select is a staging pick, so its change is
 * no form submit, and it is spent before the write so the redraw shows what was
 * stored. A seat that does not own the member, or a member the formation does
 * not hold, writes nothing; the redraw puts the stored rung back.
 */
async function changeCampRung(app, select) {
  const formation = app.formation;
  const actorId = select.dataset.rungFor;
  if (!formation || !actorId) return;
  spendPicks(app.element, [select.dataset.pick]);
  const { actor } = mealsOf(formation).rows.find((r) => r.actor?.id === actorId) ?? {};
  const { ladder } = select.dataset;
  const { value } = select;
  const { id } = /** @type {{id: string}} */ (formation);
  if (actor?.isOwner) await afterTheDay(id, () => setBodyRung(actor, ladder, value));
  else if (actor) notifyGuidance("warn", loc("camp.without.notOwner", { name: actor.name }));
  app.render?.();
}

/** What each group button of the camp's night rows writes to every head the seat owns. */
const CAMP_HEAD_SETS = Object.freeze({
  fire: Object.freeze({ fire: true }),
  dry: Object.freeze({ wet: false }),
  armourOff: Object.freeze({ armour: false }),
});

/**
 * A control of the camp's night rows: a change writes that head's one answer
 * through the `campHead` press (the Judge's seat runs it directly, any other
 * relays it and the Judge's client tests the seat's ownership of the head). The
 * control is a staging pick, so its change is no form submit, and it is spent
 * before the write so the redraw shows what was stored; a refusal is said as a
 * warning and the redraw puts the stored answer back.
 */
async function changeCampHead(app, input) {
  const formation = app.formation;
  const { headFor: head, headField: field } = input.dataset;
  if (!formation || !head || !field) return;
  spendPicks(app.element, [input.dataset.pick]);
  const { type, checked, value: typed } = input;
  const value = { checkbox: checked, number: Number(typed) }[type] ?? typed;
  if (Number.isNaN(value)) {
    app.render?.();
    return;
  }
  await requestPartyPress(formation, "campHead", { heads: [head], patch: { [field]: value } });
  app.render?.();
}

/**
 * A holder's Pace select: a change sets or clears the member's pace. The
 * Judge's seat writes it; a player's relays it for a member they own
 * (`requestCrossingPace`). The select is a staging pick, so its change is no form
 * submit, and it is spent before the write so the redraw shows what was stored; a
 * refusal is said as a warning and the redraw puts the stored pace back.
 */
async function changeCrossingPace(app, select) {
  const formation = app.formation;
  const actorId = select.dataset.paceFor;
  if (!formation || !actorId) return;
  spendPicks(app.element, [select.dataset.pick]);
  if (game.user.isGM) {
    const result = await setPace(formation, actorId, select.value);
    if (!result.ok) {
      const said = relayRefusalWords(result.refused, game.actors.get(actorId));
      if (said) notifyGuidance("warn", said);
    }
  } else {
    await requestCrossingPace(formation, actorId, select.value);
  }
  app.render?.();
}

/**
 * A climber's Belayed by select or Rope field: a change names the belayer with
 * the rope's length, changes either, or clears the belayer for "None". The
 * Judge's seat writes it (`setBelay`); a player's relays it for a belayer they own
 * (`requestCrossingBelay`). The controls are staging picks, so a change is no form
 * submit: a belayer chosen before the rope is typed stays staged until it is, and
 * both are spent once the choice has been sent, so the redraw shows what was stored.
 * A refusal is said as a warning and the redraw puts the stored belay back.
 */
async function changeCrossingBelay(app, control) {
  const formation = app.formation;
  const climberId = control.dataset.belayFor;
  if (!formation || !climberId) return;
  const select = app.element.querySelector(`select[data-belay-for="${CSS.escape(climberId)}"]`);
  const rope = app.element.querySelector(`input[data-belay-for="${CSS.escape(climberId)}"]`);
  if (!select || !rope) return;
  const belayerId = select.value;
  if (!belayerId && !select.dataset.current) return;
  if (belayerId && !(Number(rope.value) > 0)) {
    const said = relayRefusalWords("belayRope", game.actors.get(belayerId));
    if (said) notifyGuidance("warn", said);
    return;
  }
  spendPicks(app.element, [select.dataset.pick, rope.dataset.pick]);
  const result = game.user.isGM
    ? await setBelay(formation, climberId, belayerId, rope.value, { crossingId: select.dataset.crossingId || null })
    : await requestCrossingBelay(formation, climberId, belayerId, rope.value);
  if (!result.ok && game.user.isGM) {
    const said = relayRefusalWords(result.refused, game.actors.get(belayerId));
    if (said) notifyGuidance("warn", said);
  }
  app.render?.();
}

/**
 * The Judge's Hook state select: a change sets the hook by hand (`setHookState`). The select is a
 * staging pick, so its change is no form submit, and it is spent before the write so the redraw shows what
 * was stored.
 */
async function changeCrossingHook(app, select) {
  const formation = app.formation;
  if (!formation || !game.user.isGM) return;
  spendPicks(app.element, [select.dataset.pick]);
  await setHookState(formation, select.value, { crossingId: select.dataset.crossingId || null });
  app.render?.();
}

/**
 * The Judge's Rigged by select: a change names who rigged (`setRigger`) once the rig is complete. Before
 * that the select is the press's own staging pick and is left as it stands; once written it is spent, so
 * the redraw shows what was stored.
 */
async function changeCrossingRig(app, select) {
  const formation = app.formation;
  if (!formation || !game.user.isGM) return;
  const out = await setRigger(formation, select.value, { crossingId: select.dataset.crossingId || null });
  if (!out.ok) return;
  spendPicks(app.element, [select.dataset.pick]);
  app.render?.();
}

/**
 * A member's kit checkbox or Assisted by select: a change marks the kit or
 * names the leading member on the party, from the seat that owns the party
 * (`setLead`). The controls are staging picks, so a change is no form submit; a
 * refusal is said as a warning and the redraw puts the stored value back.
 */
async function changeCrossingLead(app, control) {
  const formation = app.formation;
  const actorId = control.dataset.leadFor;
  const field = control.dataset.leadField;
  if (!formation || !actorId || !field) return;
  spendPicks(app.element, [control.dataset.pick]);
  const result = await setLead(formation, actorId, field, field === "kit" ? control.checked : control.value, { crossingId: control.dataset.crossingId || null });
  if (!result.ok) {
    const said = relayRefusalWords(result.refused, game.actors.get(actorId));
    if (said) notifyGuidance("warn", said);
  }
  app.render?.();
}

/**
 * The party sheet's crossing and camp controls that write on a change, by the
 * selector of the control: each handler takes the sheet and the control, and the
 * sheet's `_onChangeForm` runs the first whose selector the changed control
 * matches, in place of the form's submit.
 */
export const CROSSING_CHANGES = Object.freeze({
  "select[data-rescue-for]": changeRescuer,
  "select[data-rung-for]": changeCampRung,
  "[data-head-for]": changeCampHead,
  "select[data-pace-for]": changeCrossingPace,
  "[data-belay-for]": changeCrossingBelay,
  "select[data-hook-state]": changeCrossingHook,
  "select[data-rig-by]": changeCrossingRig,
  "[data-lead-for]": changeCrossingLead,
});

/** How long a drop waits for the record of a party made a moment ago, and how often it looks, in milliseconds. */
const RECORD_WAIT = Object.freeze({ most: 5000, step: 100 });

/**
 * Wait for a party's record: the Judge's client makes it a moment after the party's actor.
 * @param {() => boolean} made
 * @returns {Promise<void>} once it is made, or once the wait is spent
 */
async function awaitRecord(made) {
  for (let waited = 0; !made() && waited < RECORD_WAIT.most; waited += RECORD_WAIT.step) {
    await new Promise((resolve) => {
      setTimeout(resolve, RECORD_WAIT.step);
    });
  }
}

/**
 * An actor or token dropped on the party sheet, as a new member: the Judge's
 * directly, a player's own through the GM client. The sheet's core drop calls
 * this from its actor and token cases; a dropped item is refused there
 * (`refuseGoods`). A party with no record says that nobody joined.
 * @returns {Promise<Actor|null>} the actor dropped, or null where nothing was added or asked
 */
export async function dropMember(app, actor, tokenDoc = null) {
  if (!actor) return null;
  await awaitRecord(() => Boolean(app.formation));
  const formation = app.formation;
  if (!formation) {
    notifyGuidance("warn", loc("warn.noRecord", { name: String(actor.name) }));
    return null;
  }
  if (!game.user.isGM) {
    await requestBringIn(formation, actor, tokenDoc);
    return null;
  }
  await addMember(formation, actor, tokenDoc, { judge: true });
  app.render();
  return actor;
}
