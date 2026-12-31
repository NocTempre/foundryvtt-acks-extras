/* global game, foundry, ChatMessage, ui, fromUuid, fromUuidSync */
import { noticeCard } from "../lib/roll-card.mjs";
import { makeLoc } from "../lib/util.mjs";
import { arrowDelta, getFormation, getFrontage, getPartyActor, getPartyScene, memberActorById, swapCells, toggleRole } from "./formation-model.mjs";
import { addMember, removeMember } from "./party-changes.mjs";
import { ROLE_LABELS, LIGHT_SOURCES } from "./constants.mjs";
import { baseRelay } from "./base.mjs";
import { applyFoes } from "./foes.mjs";
import { participantsOf } from "./xp-shares.mjs";
import { anchorMap } from "./map-items.mjs";
import { toggleDetachMember, toggleMemberLeft } from "./deployment.mjs";
import { chooseConveyance, rideLabel } from "./conveyance.mjs";
import { bringInRefusal, mayEditThrow, refusalText, takeOutRefusal, userOwnsMember } from "./membership.mjs";
import { executeAsGM, registerHandler, requesterOf } from "../lib/sockets.mjs";
import { rollAsked } from "./ask-card.mjs";
import { rollPartyCheck, PARTY_CHECKS } from "./party-rolls.mjs";
import { attemptDisarm, attemptRearm } from "./trap-zone.mjs";
import {
  CROSSING_KINDS,
  askCrossing,
  askJump,
  balanceFor,
  beginCrossing,
  endCrossing,
  haulToSurface,
  heldMembers,
  jumpFor,
  jumpPressRefusal,
  kindLabel,
  landFor,
  relayRefusalWords,
  reportLanding,
  rescueCheck,
  rescueRefusalWords,
  saveEvent,
  setPace,
  setRescuer,
  squeezePress,
  throwAll,
  throwFor,
} from "./crossing.mjs";
import { JUMP_KIND, SQUEEZE_KIND, SWIM_KIND, crossingMembers, crossingReadsReady, readCrossing, rowFor } from "./crossing-record.mjs";
import { DROWNING, FOOTINGS, paceStep } from "./crossing-logic.mjs";
import { PACES } from "./climb-pace.mjs";
import { OBSTACLES } from "./obstacles.mjs";
import { askHook, belayPressRefusal, hookPressRefusal, rigPress, rigPressRefusal, setBelay, throwHook } from "./crossing-rope.mjs";
import { addLight, addSpell, toggleLight, toggleShield } from "./turn-engine.mjs";
import { activityLabel, declaredActivity, lockPlan, lockPlanMany, reasonText, resolvePlanTurn, unlockPlan } from "./turn-plan.mjs";
import { turnActivity } from "../lib/turn-activities.mjs";
import { formUp, getTemplate } from "./marching-templates.mjs";
import { PARTY_PRESSES, PRESS_REFUSALS } from "./party-press.mjs";
import { TABLES_UNLOADED, formationSets, refuseAnswer } from "./rules.mjs";
import { travelOf } from "./travel-state.mjs";
import { PARTY_FORM_SAYS, applyPartyForm, pickPartyForm } from "./party-form.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { mayEditKeyed } from "./edit-keys.mjs";
import { readEdit, readEdits } from "../lib/throw-dialog.mjs";

/**
 * Player-declared party actions. All formation state lives in a world setting
 * only GMs can write, so member-owning players declare actions from the party
 * sheet and the primary GM's client validates and executes them. The request
 * types are the `case`s of `executeRequest`: lights, spells, a rest turn, party
 * checks, the turn plan, a Round or a turn asked of the Judge,
 * the marching order, forming the party up into a saved order, roles,
 * detaching, leaving a member behind, conveyance, bringing an actor in or out,
 * light discipline, anchoring a map, trapbreaking, a crossing's throw, its Begin,
 * End and Throw all (`crossingRun`, for the party actor's owner) and the
 * party's own presses (`partyPress`: the pace, a hop to a place, the next hex,
 * a day's foraging, ending the day) and its form fields (`partyForm`).
 *
 * Ownership is validated HERE, on the executing GM client, against the sender
 * Foundry's server attests (`lib/sockets.mjs` `runRelayed`); nothing the
 * requesting client writes names who asked. Every executed request is
 * announced publicly; check results still go to the GM.
 */

const REQUEST_HANDLER = "partyRequest";

const loc = makeLoc("ACKS-FORMATION");

async function announceDeclaration(formation, user, text) {
  await ChatMessage.create({
    content: `<div class="acks-formation-card"><em>${loc("request.declared", {
      user: foundry.utils.escapeHTML(user.name),
      action: text,
    })}</em></div>`,
    speaker: { alias: formation.name },
  });
}

/**
 * Tell the requesting user, and nobody else, why their crossing throw was not
 * made. A reason with no words (an absence refusal) is not whispered.
 */
async function whisperCrossingRefusal(formation, user, reason, actor, words = relayRefusalWords) {
  const said = words(reason, actor);
  if (!said) return;
  await ChatMessage.create({
    content: noticeCard("declined", `<p>${foundry.utils.escapeHTML(said)}</p>`),
    whisper: [user.id],
    speaker: { alias: formation.name ?? "" },
  });
}

/** The presses a relayed crossing request may name: the jump itself, a hanging jumper's climb up, its landing save and footing, a swimmer's rescuer and haul, a squeezer's ways out, a climber's pace, a hurt ledge member's balance save, a sheer climb's or a crawl's hook, a rope's rig and a climber's belayer. */
const CROSSING_STEPS = Object.freeze(["attempt", "climbUp", "rescue", "wiggle", "push", "pace", "land", "footing", "haul", "balance", "hook", "rig", "belay"]);

/** The rig steps a seat may name, each with the words its declaration says. */
const RIG_STEPS = Object.freeze({ secure: "request.crossingRigSecure", tighten: "request.crossingRigTighten" });

/** The relayed steps that are a jump's; a squeezer's two escapes are thrown as the crossing's own throw. */
const JUMP_STEPS = Object.freeze(["attempt", "climbUp"]);

/**
 * A rescuer named, or cleared, on a drowning member, for a seat that owns the
 * rescuer (`actor`: the one named, or the one now named when the request
 * clears). The drowning member is a separate field the request carries; a
 * player may not replace a rescuer another seat owns. The declaration is made
 * once `setRescuer` has taken the change.
 */
async function rescueStep(formation, user, actor, payload, crossingId) {
  const refuse = async (reason) => {
    await whisperCrossingRefusal(formation, user, reason, actor, rescueRefusalWords);
    return { ok: false, refused: reason };
  };
  const drownedId = typeof payload.drownedId === "string" ? payload.drownedId : "";
  const named = readCrossing(formation)?.members?.[drownedId]?.rescuer ?? null;
  const clear = payload.clear === true;
  if (!user.isGM) {
    if (clear && named !== actor?.id) return refuse("notOwner");
    if (named && named !== actor?.id && !userOwnsMember(formation, user, named)) return refuse("notOwner");
  }
  const out = await setRescuer(formation, drownedId, clear ? "" : actor.id, { crossingId, player: !user.isGM });
  if (!out.ok) return refuse(out.refused);
  await announceDeclaration(formation, user, loc(clear ? "request.crossingRescueClear" : "request.crossingRescue", {
    name: foundry.utils.escapeHTML(actor.name),
    drowned: foundry.utils.escapeHTML(game.actors.get(drownedId)?.name ?? "?"),
  }));
  return { ok: true };
}

/**
 * A jump's landing save or footing, or a drowning member's haul, for a member
 * the seat owns (the owner test is the case's, on `actor`). The crossing the
 * seat saw must still be the one open. The landing is rolled and the footing
 * reported with the row read for a player, whoever sent it: a press the Judge
 * would be warned of is refused here. The save carries the system's skip-dialog
 * key, so no dialog opens on this client for a save nobody here is making. A
 * `footing` outside `FOOTINGS` is refused. The declaration is made once the
 * press has taken: before the roll for the save, after the write for the others.
 */
async function landingStep(formation, user, actor, payload, step, crossingId) {
  const refuse = async (reason) => {
    await whisperCrossingRefusal(formation, user, reason, actor);
    return { ok: false, refused: reason };
  };
  const open = readCrossing(formation);
  if (!open) return refuse("closed");
  if (open.id !== crossingId) return refuse("stale");
  const name = foundry.utils.escapeHTML(actor.name);
  if (step === "haul") {
    const out = await haulToSurface(formation, actor.id);
    if (!out.ok) return refuse(out.refused);
    await announceDeclaration(formation, user, loc("request.crossingHaul", { name }));
    return { ok: true };
  }
  if (step === "land") {
    const out = await landFor(formation, actor.id, {
      event: saveEvent(null, true), judge: false,
      beforeRoll: () => announceDeclaration(formation, user, loc("request.crossingLand", { name })),
    });
    return out.ok ? { ok: true } : refuse(out.refused);
  }
  if (typeof payload.footing !== "string" || !FOOTINGS.includes(payload.footing)) return refuse("footing");
  const out = await reportLanding(formation, actor.id, payload.footing, { judge: false });
  if (!out.ok) return refuse(out.refused);
  await announceDeclaration(formation, user, loc("request.crossingFooting", { name, footing: loc(`crossing.footing.${payload.footing}`) }));
  return { ok: true };
}

/**
 * A climber's pace set, or put back to the base pace, for a member the seat owns.
 * The pick is checked against the closed set of paces on the GM client by
 * `setPace`, which refuses a player for a member who cannot be moved on (down,
 * detached, left behind, stalled) and warns a Judge. The declaration is made once
 * `setPace` has taken the change.
 */
async function paceRelay(formation, user, actor, payload, crossingId) {
  const pick = typeof payload.pace === "string" ? payload.pace : "";
  const out = await setPace(formation, actor.id, pick, { player: !user.isGM, crossingId });
  if (!out.ok) {
    await whisperCrossingRefusal(formation, user, out.refused, actor);
    return { ok: false, refused: out.refused };
  }
  await announceDeclaration(formation, user, loc("request.crossingPace", {
    name: foundry.utils.escapeHTML(actor.name),
    pace: game.i18n.localize(`ACKS-FORMATION.crossing.pace.${PACES.includes(pick) ? pick : "normal"}`),
  }));
  return { ok: true };
}

/**
 * A climber's belayer named, changed or cleared, for a seat that owns the belayer
 * (`actor`: the one named, or the one now named when the request clears). The
 * climber is a separate field the request carries; a player may not replace a
 * belayer another seat owns. The declaration is made once `setBelay` has taken
 * the change, and a belay a Judge would be warned of is refused to a player.
 */
async function belayRelay(formation, user, actor, payload, crossingId) {
  const refuse = async (reason) => {
    await whisperCrossingRefusal(formation, user, reason, actor);
    return { ok: false, refused: reason };
  };
  const climberId = typeof payload.climberId === "string" ? payload.climberId : "";
  const named = readCrossing(formation)?.members?.[climberId]?.belay?.by ?? null;
  const clear = payload.clear === true;
  if (!user.isGM) {
    if (clear && named !== actor?.id) return refuse("notOwner");
    if (named && named !== actor?.id && !userOwnsMember(formation, user, named)) return refuse("notOwner");
  }
  const out = await setBelay(formation, climberId, clear ? "" : actor.id, payload.rope, { crossingId, player: !user.isGM });
  if (!out.ok) return refuse(out.refused);
  await announceDeclaration(formation, user, loc(clear ? "request.crossingBelayClear" : "request.crossingBelay", {
    name: foundry.utils.escapeHTML(actor.name),
    climber: foundry.utils.escapeHTML(game.actors.get(climberId)?.name ?? "?"),
  }));
  return { ok: true };
}

/**
 * One entry of a request as it was sent.
 * @param {unknown} payload
 * @param {string} key
 * @returns {unknown}
 */
const entryOf = (payload, key) => (payload !== null && typeof payload === "object" ? Reflect.get(payload, key) : undefined);

/**
 * The figures a crossing's board sent, each kept only for a body its sender may change.
 * @param {unknown} formation
 * @param {unknown} user
 * @param {unknown} payload
 */
const editsSent = (formation, user, payload) => readEdits(entryOf(payload, "edits"), mayEditKeyed(formation, user));

/**
 * What the sender changed about one member's throw, or null where this user may change nothing of theirs.
 * @param {unknown} formation
 * @param {unknown} user
 * @param {unknown} payload the request, its member under `actorId`
 */
function editSent(formation, user, payload) {
  const actorId = entryOf(payload, "actorId");
  return typeof actorId === "string" && mayEditThrow(formation, user, actorId) ? readEdit(entryOf(payload, "edit")) : null;
}

/**
 * A grappling hook thrown for a member the seat owns. The GM client's own throw
 * reads the row for a player, and the answer is `ok` or the refusal alone: the
 * chat says nothing and the card goes to the Judges, since a hook that seems fast may not be.
 */
async function hookRelay(formation, user, actor, crossingId, edit) {
  const out = await throwHook(formation, actor.id, { player: !user.isGM, crossingId, edit });
  if (!out.ok) {
    await whisperCrossingRefusal(formation, user, out.refused, actor);
    return { ok: false, refused: out.refused };
  }
  return { ok: true };
}

/**
 * The next step of a rappel's or a crawl's rig, pressed for a member the seat owns. The step is one of
 * `RIG_STEPS` and `rigPress` checks it is the next one; the declaration is made once it has been taken, so
 * a refused request declares nothing.
 */
async function rigRelay(formation, user, actor, payload, crossingId) {
  const step = typeof payload.rigStep === "string" && Object.hasOwn(RIG_STEPS, payload.rigStep) ? payload.rigStep : null;
  if (!step) return { ok: false, refused: "rigOrder" };
  const out = await rigPress(formation, actor.id, { step, player: !user.isGM, crossingId });
  if (!out.ok) {
    await whisperCrossingRefusal(formation, user, out.refused, actor);
    return { ok: false, refused: out.refused };
  }
  await announceDeclaration(formation, user, loc(RIG_STEPS[step], { name: foundry.utils.escapeHTML(actor.name) }));
  return { ok: true };
}

/**
 * An edit of the rows of defeated creatures, from a seat that may deal the experience: a Judge, or one owning every member who takes a share.
 * @param {{id: string}} formation
 * @param {User} user
 * @param {unknown} payload
 * @returns {Promise<{ok: boolean, refused?: string}>}
 */
async function foesRelay(formation, user, payload) {
  const actors = participantsOf(formation);
  const owns = actors.length > 0 && actors.every((actor) => actor.testUserPermission(user, "OWNER"));
  return user.isGM || owns ? applyFoes(formation.id, payload) : { ok: false, refused: "notOwner" };
}

/**
 * A seat's press on the party's own clock or day, checked on the GM client in
 * order: the press is one of `PARTY_PRESSES`, its arguments parse, the seat owns
 * the member the press is the act of (the one the entry names, else any member;
 * an entry marked `anyOwner` skips this, since its run tests the actors it
 * writes), and the party is still in a mode the press is open in. The entry's own `run`
 * then does what the Judge's press does. Nothing here reads `judge` or passes
 * `override`: the seat's press is blocked where a Judge's is warned. The
 * declaration is made once the run has written.
 * @returns {Promise<{ok: boolean, refused?: string}>}
 */
async function partyPressRelay(formation, user, payload) {
  const refuse = (refused) => ({ ok: false, refused });
  if (typeof payload.press !== "string" || !Object.hasOwn(PARTY_PRESSES, payload.press)) return refuse("badPress");
  const entry = PARTY_PRESSES[payload.press];
  const args = entry.parse(payload.args ?? {}, formation);
  if (!args) return refuse("badPress");
  const actorId = entry.actor ? entry.actor(args, formation) : null;
  if (entry.actor && !actorId) return refuse("notOwner");
  if (!entry.anyOwner && !userOwnsMember(formation, user, actorId)) return refuse("notOwner");
  if (!entry.modes.includes(travelOf(formation).mode)) return refuse("stale");
  const out = await entry.run(formation, args, { user });
  if (!out.ok) return refuse(out.refused);
  if (out.said) await announceDeclaration(formation, user, out.said);
  return { ok: true };
}

/** The steps a relayed crossing run may name: open a crossing, close it, or throw a stretch for every member the seat owns. */
const CROSSING_RUN_STEPS = Object.freeze(["begin", "end", "throwAll"]);

/**
 * A seat's press on the crossing as a whole (`crossingRun`), checked on the GM
 * client in order: the step is one of `CROSSING_RUN_STEPS`, the sender owns the
 * party actor (Foundry's OWNER test on the attested user), a `begin` names a
 * kind the crossing opens, and any other step names the crossing that is open
 * now. The run is the Judge's own with the sender passed in: `endCrossing`
 * refuses a seat that is no GM while a member is held, and `throwAll` throws
 * only for the members the sender owns. Nothing here reads `judge` or passes
 * `override`. The declaration is made once the run has written.
 * @returns {Promise<{ok: boolean, refused?: string, stuck?: string, drowning?: string, thrown?: number, left?: number}>}
 */
async function crossingRunRelay(formation, user, payload) {
  const refuse = (refused, extra = {}) => ({ ok: false, refused, ...extra });
  const step = typeof payload.step === "string" && CROSSING_RUN_STEPS.includes(payload.step) ? payload.step : null;
  if (!step) return refuse("badPress");
  if (!getPartyActor(formation)?.testUserPermission?.(user, "OWNER")) return refuse("notOwner");
  const open = readCrossing(formation);
  if (step === "begin") {
    if (typeof payload.kind !== "string" || !CROSSING_KINDS.includes(payload.kind)) return refuse("badPress");
    if (open || !(await beginCrossing(formation, payload.kind))) return refuse("stale");
    await announceDeclaration(formation, user, loc("request.crossingBegin", { kind: kindLabel(payload.kind) }));
    return { ok: true };
  }
  const crossingId = typeof payload.crossingId === "string" ? payload.crossingId : "";
  if (!open || open.id !== crossingId) return refuse("stale");
  if (step === "end") {
    const held = heldMembers(formation);
    if (!user.isGM && (held.stuck.length || held.drowning.length)) return refuse("held", { stuck: held.stuck.join(", "), drowning: held.drowning.join(", ") });
    if (!(await endCrossing(formation, { player: !user.isGM }))) {
      // A member held between the check above and the close is a hold, not a stale press.
      const now = heldMembers(formation);
      return !user.isGM && (now.stuck.length || now.drowning.length) ? refuse("held", { stuck: now.stuck.join(", "), drowning: now.drowning.join(", ") }) : refuse("stale");
    }
    await announceDeclaration(formation, user, loc("request.crossingEnd"));
    return { ok: true };
  }
  const out = await throwAll(formation, { asUser: user, edits: editsSent(formation, user, payload) });
  if (out.thrown) await announceDeclaration(formation, user, loc("request.crossingThrowAll"));
  return { ok: true, thrown: out.thrown, left: out.left };
}

/**
 * One choice for several of a seat's own members (`payload.actorIds`), locked in
 * one write with one declaration line. An id the seat does not own is dropped,
 * and a request made for another turn than the clock's is dropped whole. A
 * member the party's state now refuses is told to the asking seat alone, and the
 * rest still lock.
 */
async function planMany(formation, user, payload) {
  if (typeof payload.key !== "string" || !turnActivity(payload.key)) return;
  if (payload.turn !== undefined && payload.turn !== formation.clock?.turnsTotal) return;
  const ids = [...new Set(payload.actorIds)].filter((id) => typeof id === "string" && userOwnsMember(formation, user, id));
  if (!ids.length) return;
  const { locked, refused } = await lockPlanMany(formation, ids, { key: payload.key, by: user.id });
  for (const { actorId, reason } of refused) {
    const said = reasonText(reason, game.actors.get(actorId));
    if (said) await ChatMessage.create({ content: noticeCard("declined", `<p>${foundry.utils.escapeHTML(said)}</p>`), whisper: [user.id], speaker: { alias: formation.name ?? "" } });
  }
  if (!locked.length) return;
  await announceDeclaration(formation, user, loc("plan.request.lock", {
    name: locked.map(({ actorId }) => foundry.utils.escapeHTML(game.actors.get(actorId)?.name ?? "?")).join(", "),
    activity: foundry.utils.escapeHTML(activityLabel(payload.key)),
  }));
}

/**
 * Execute a validated request on the GM client. A crossing or party press
 * request answers `{ok, refused?}`, which the relay carries back to the
 * requesting seat; every other kind answers nothing. The entry: the party's
 * rules tables load before the request runs, and a request they did not load
 * for answers `tablesUnloaded`.
 */
const executeRequest = formationSets.party.command(runRequest, { refuse: refuseAnswer });

/** The request kinds whose callers say a refusal themselves (`sayPressAnswer`, the crossing's own words). */
const SAID_BY_CALLER = new Set(["partyPress", "partyForm", "crossingRun"]);

/** @type {Readonly<Record<string, (formation: unknown, user: User, payload: unknown) => Promise<object>>>} The requests a function of their own answers: the crossing's Begin, End and Throw all, a press of the party's or of its base, an edit of the defeated. */
const RELAYS = Object.freeze({ crossingRun: crossingRunRelay, partyPress: partyPressRelay, foes: foesRelay, base: baseRelay });

/** The request's answer, saying `tablesUnloaded` here when no caller will. */
function answered(type, answer) {
  if (answer?.refused === TABLES_UNLOADED && !SAID_BY_CALLER.has(type)) sayPressAnswer(answer);
  return answer;
}

async function runRequest(formation, user, type, payload) {
  switch (type) {
    case "light": {
      if (!userOwnsMember(formation, user, payload.bearerId)) return;
      // The light type becomes a localization KEY: only known sources may pass,
      // or a crafted payload string would surface raw in chat on lookup miss.
      if (!(payload.lightType in LIGHT_SOURCES)) return;
      await announceDeclaration(formation, user, loc("request.light", {
        light: game.i18n.localize(`ACKS-LIB.light.${payload.lightType}`),
        bearer: foundry.utils.escapeHTML(game.actors.get(payload.bearerId)?.name ?? "?"),
      }));
      // The DECLARING user's authority, not this client's: `game.user.isGM` is
      // true on every GM-executed player request.
      await addLight(formation, payload.lightType, payload.bearerId, { override: user.isGM });
      break;
    }
    case "spell": {
      if (!userOwnsMember(formation, user, payload.casterId)) return;
      if (!payload.name || !(payload.turns > 0)) return;
      await announceDeclaration(formation, user, loc("request.spell", {
        spell: foundry.utils.escapeHTML(payload.name),
        caster: foundry.utils.escapeHTML(game.actors.get(payload.casterId)?.name ?? "?"),
        turns: payload.turns,
      }));
      await addSpell(formation, { name: payload.name, casterId: payload.casterId, turns: payload.turns, source: payload.source });
      break;
    }
    case "rest": {
      if (!userOwnsMember(formation, user)) return;
      await announceDeclaration(formation, user, loc("request.rest"));
      await resolvePlanTurn(formation, { resting: true });
      break;
    }

    /* --- The turn plan: a player chooses for their own character --- */
    case "plan": {
      if (Array.isArray(payload.actorIds)) return planMany(formation, user, payload);
      if (!userOwnsMember(formation, user, payload.actorId)) return;
      const name = foundry.utils.escapeHTML(game.actors.get(payload.actorId)?.name ?? "?");
      if (payload.unlock) {
        if (await unlockPlan(formation, payload.actorId)) {
          await announceDeclaration(formation, user, loc("plan.request.unlock", { name }));
        }
        return;
      }
      // Only a registered activity passes: its key names a lang entry and a roll route.
      if (typeof payload.key !== "string" || !turnActivity(payload.key)) return;
      const option = typeof payload.option === "string" && payload.option ? payload.option : null;
      const result = await lockPlan(formation, { actorId: payload.actorId, key: payload.key, option, by: user.id });
      if (!result.ok) {
        // The party changed since the declaring seat checked; tell it, unless
        // the refusal has no words (a length nobody imported).
        const said = reasonText(result.reason, game.actors.get(payload.actorId));
        if (said) {
          await ChatMessage.create({
            content: noticeCard("declined", `<p>${foundry.utils.escapeHTML(said)}</p>`),
            whisper: [user.id],
            speaker: { alias: formation.name ?? "" },
          });
        }
        return;
      }
      await announceDeclaration(formation, user, loc("plan.request.lock", {
        name,
        // A door's name is read from a listing that is no Judge's, so a secret door is never named here.
        activity: foundry.utils.escapeHTML(declaredActivity(formation, { actorId: payload.actorId, key: payload.key, option })),
      }));
      break;
    }
    case "askedThrow": {
      // A row of the card a Judge posted, for a member the sender owns.
      const messageId = entryOf(payload, "messageId");
      const actorIds = [entryOf(payload, "actorIds")].flat().filter((actorId) => typeof actorId === "string" && userOwnsMember(formation, user, actorId));
      if (typeof messageId !== "string" || actorIds.length === 0) return;
      await rollAsked(messageId, actorIds, editsSent(formation, user, payload));
      break;
    }
    case "check": {
      if (!userOwnsMember(formation, user)) return;
      // Closed set: the key names both a localization entry and a roll route.
      if (!(payload.key in PARTY_CHECKS)) return;
      // A solo check is not a party roll and has no party-roll route to take.
      if (PARTY_CHECKS[payload.key].solo) return;
      // A judgeOnly check is the Judge's to call; a seat's declaration of it is dropped.
      if (PARTY_CHECKS[payload.key].judgeOnly && !user.isGM) return;
      // A check for some members is for the sender's own; a list with none of them rolls nothing.
      const only = /** @type {unknown} */ (Reflect.get(payload, "only"));
      const named = Array.isArray(only) ? /** @type {unknown[]} */ (only).filter((actorId) => typeof actorId === "string" && userOwnsMember(formation, user, actorId)) : null;
      if (named?.length === 0) return;
      const label = game.i18n.localize(`ACKS-FORMATION.rolls.${payload.key}`);
      await announceDeclaration(formation, user, loc("request.check", { check: label }));
      await rollPartyCheck(formation, payload.key, { only: named, edits: readEdits(entryOf(payload, "edits"), (actorId) => mayEditThrow(formation, user, actorId)) });
      break;
    }

    /* --- Form up: a member's owner marches the party into a saved order --- */
    case "formUp": {
      if (!userOwnsMember(formation, user)) return;
      // Only an id of a saved order resolves; nothing else in the payload is read.
      const template = typeof payload.templateId === "string" ? getTemplate(payload.templateId) : null;
      if (!template) return;
      // Reforms first when the fight is over; null while one is still on, having written nothing.
      const result = await formUp(formation, template);
      if (!result) return { ok: false, refused: "inCombat" };
      await announceDeclaration(formation, user, loc("request.formUp", { order: foundry.utils.escapeHTML(template.name) }));
      break;
    }

    /* --- A player asks the Judge for a Round or a turn: declared, nothing more --- */
    case "askPress": {
      if (!userOwnsMember(formation, user)) return;
      // Closed set. The ask is announced and moves no clock and resolves no plan:
      // only the Judge's own press does either.
      const key = { round: "request.askRound", turn: "request.askTurn" }[payload.press];
      if (!key) return;
      await announceDeclaration(formation, user, loc(key));
      break;
    }

    /* --- Marching order: a player moves THEIR OWN character --- */
    case "reorder": {
      if (!userOwnsMember(formation, user, payload.actorId)) return;
      // Recompute position from live state: the requesting client's view may
      // be stale, the actor id never is.
      const index = formation.members.findIndex((m) => m.actorId === payload.actorId);
      if (index === -1) return;
      const frontage = getFrontage(formation);
      const delta = arrowDelta(frontage, index, payload.dir);
      if (!delta) return; // an edge, or no direction
      await swapCells(formation, index, delta); // bounds-checked inside
      break;
    }

    /* --- Roles: a player declares their own character's job --- */
    case "role": {
      if (!userOwnsMember(formation, user, payload.actorId)) return;
      // Closed set: a crafted role string never reaches the announcement.
      if (!(payload.role in ROLE_LABELS)) return;
      const had = formation.members.find((m) => m.actorId === payload.actorId)?.roles?.includes(payload.role) ?? false;
      const after = await toggleRole(formation, payload.actorId, payload.role, { override: user.isGM }); // kit gate inside
      const holds = after.members.find((m) => m.actorId === payload.actorId)?.roles?.includes(payload.role) ?? false;
      // Announce what HAPPENED: the kit gate can decline the request.
      if (holds === had) return;
      await announceDeclaration(formation, user, loc(holds ? "request.roleOn" : "request.roleOff", {
        name: foundry.utils.escapeHTML(game.actors.get(payload.actorId)?.name ?? "?"),
        role: game.i18n.localize(ROLE_LABELS[payload.role] ?? payload.role),
      }));
      break;
    }

    /* --- Step out of the party token to scout ahead, or step back in --- */
    case "detach": {
      if (!userOwnsMember(formation, user, payload.actorId)) return;
      const result = await toggleDetachMember(formation, payload.actorId);
      // Declined GM-side (mid-combat, not theirs to recall, no party token): the
      // declaring seat is told, since it believes the request is in flight.
      if (!result) {
        await ChatMessage.create({
          content: noticeCard("declined", `<p>${loc("request.detachDeclined")}</p>`),
          whisper: [user.id],
          speaker: { alias: formation?.name ?? "" },
        });
        return;
      }
      await announceDeclaration(formation, user, loc(`request.${result}`, {
        name: foundry.utils.escapeHTML(game.actors.get(payload.actorId)?.name ?? "?"),
      }));
      break;
    }

    /* --- Leave a casualty where they fell, or go back for them --- */
    case "leftBehind": {
      if (!userOwnsMember(formation, user, payload.actorId)) return;
      if (formation.members.every((m) => !(m?.actorId === payload.actorId))) return;
      const leaving = await toggleMemberLeft(formation, payload.actorId);
      if (leaving === null) return;
      await announceDeclaration(formation, user, loc(leaving ? "request.leftBehind" : "request.wentBackFor", {
        name: foundry.utils.escapeHTML(game.actors.get(payload.actorId)?.name ?? "?"),
      }));
      break;
    }

    /* --- How the player's own character travels --- */
    case "conveyance": {
      if (!userOwnsMember(formation, user, payload.actorId)) return;
      if (typeof payload.pick !== "string") return;
      const landed = await chooseConveyance(formation.id, payload.actorId, payload.pick);
      if (!landed) return;
      await announceDeclaration(formation, user, loc("request.conveyance", {
        name: foundry.utils.escapeHTML(game.actors.get(payload.actorId)?.name ?? "?"),
        how: foundry.utils.escapeHTML(rideLabel(landed.pick)),
      }));
      break;
    }

    /* --- Who stands in the party: a player's own actors, in or out --- */
    case "bringIn": {
      const token = payload.tokenUuid ? fromUuidSync(payload.tokenUuid) : null;
      const actor = token?.actor ?? game.actors.get(payload.actorId);
      if (bringInRefusal(formation, actor, user, token)) return;
      await addMember(formation, actor, token, { scene: getPartyScene(formation) });
      await announceDeclaration(formation, user, loc("request.bringIn", { name: foundry.utils.escapeHTML(actor.name) }));
      break;
    }
    case "takeOut": {
      if (takeOutRefusal(formation, payload.actorId, user)) return;
      const name = memberActorById(formation, payload.actorId)?.name ?? "?";
      await removeMember(formation, payload.actorId);
      await announceDeclaration(formation, user, loc("request.takeOut", { name: foundry.utils.escapeHTML(name) }));
      break;
    }

    /* --- Light discipline on a light the player's character carries --- */
    case "lightToggle":
    case "lightShield": {
      const light = formation.lights.find((l) => l.id === payload.lightId);
      if (!light || !userOwnsMember(formation, user, light.bearerId)) return;
      const bearer = foundry.utils.escapeHTML(game.actors.get(light.bearerId)?.name ?? "?");
      if (type === "lightShield") {
        await announceDeclaration(formation, user, loc(light.shielded ? "request.unshield" : "request.shield", { bearer }));
        await toggleShield(formation, payload.lightId);
      } else {
        await announceDeclaration(formation, user, loc(light.lit ? "request.douse" : "request.relight", { bearer }));
        await toggleLight(formation, payload.lightId);
      }
      break;
    }

    /* --- Trapbreaking: one character, one found trap, one column --- */
    case "trapbreak":
    case "trapRearm": {
      if (!userOwnsMember(formation, user, payload.actorId)) return;
      const actor = game.actors.get(payload.actorId);
      if (!actor) return;
      // A declaring client names the character, the trap and the column, and
      // nothing else about the throw; `attemptDisarm` re-reads the trap and
      // refuses a uuid the party is not standing at.
      const mode = payload.mode === "hasty" ? "hasty" : "methodical";
      await announceDeclaration(formation, user, loc(type === "trapRearm" ? "request.trapRearm" : "request.trapbreak", {
        name: foundry.utils.escapeHTML(actor.name),
      }));
      if (type === "trapRearm") await attemptRearm(formation, actor, { targetUuid: payload.targetUuid, edit: editSent(formation, user, payload) });
      else {
        // The modifier the seat typed: a finite number, else none. `judge` is never passed.
        const extra = Number.isFinite(payload.extra) ? payload.extra : 0;
        await attemptDisarm(formation, actor, { mode, extra, targetUuid: payload.targetUuid, askUserId: user.id, edit: editSent(formation, user, payload) });
      }
      break;
    }

    /* --- A crossing: one stretch thrown, or a rescuer named, for a member the player owns --- */
    case "crossing": {
      // A payload with no actor id must not fall through to "owns any member".
      const actorId = typeof payload.actorId === "string" ? payload.actorId : null;
      const actor = actorId ? game.actors.get(actorId) : null;
      // The answer names only the reason: it travels back to the requesting seat.
      const step = CROSSING_STEPS.includes(payload.step) ? payload.step : null;
      const refuse = async (reason) => {
        await whisperCrossingRefusal(formation, user, reason, actor, step === "rescue" ? rescueRefusalWords : relayRefusalWords);
        return { ok: false, refused: reason };
      };
      if (!actorId) return refuse("notOwner");
      // An actor the player owns that the party no longer holds is told so, not
      // called someone else's; an actor they do not own learns nothing more.
      if (!userOwnsMember(formation, user, actorId)) {
        return refuse(actor?.testUserPermission?.(user, "OWNER") ? "member" : "notOwner");
      }
      // The crossing id the requester saw, or "" for none, which matches no crossing.
      const crossingId = typeof payload.crossingId === "string" ? payload.crossingId : "";
      const edit = editSent(formation, user, payload);
      // A swimmer's rescuer is named or cleared; nothing is thrown.
      if (step === "rescue") return rescueStep(formation, user, actor, payload, crossingId);
      // A climber's pace is set or cleared; nothing is thrown.
      if (step === "pace") return paceRelay(formation, user, actor, payload, crossingId);
      // A hook thrown for a member the seat owns: no declaration, since the table is not told whether it holds.
      if (step === "hook") return hookRelay(formation, user, actor, crossingId, edit);
      // A rope's rig step: declared to the table once taken, since a rig is built in the open.
      if (step === "rig") return rigRelay(formation, user, actor, payload, crossingId);
      // A climber's belayer named or cleared; nothing is thrown, and the table is told who belays whom.
      if (step === "belay") return belayRelay(formation, user, actor, payload, crossingId);
      // A hurt ledge member's balance save: the Judge's own function, read for a player and rolled on the GM client.
      if (step === "balance") {
        const out = await balanceFor(formation, actorId, {
          judge: false, crossingId, event: saveEvent(null, true),
          beforeRoll: () => announceDeclaration(formation, user, loc("request.crossingBalance", { name: foundry.utils.escapeHTML(actor?.name ?? "?") })),
        });
        return out.ok ? { ok: true } : refuse(out.refused);
      }
      // A jump's landing save or footing, or a haul: the Judge's own functions, run for a seat that owns the member.
      if (step === "land" || step === "footing" || step === "haul") return landingStep(formation, user, actor, payload, step, crossingId);
      // The declaration is made once every check has passed and the member's
      // throw is claimed, so a refused or busy request declares nothing. A press
      // over a gap names its step; anything else is a stretch thrown.
      const beforeRoll = () => announceDeclaration(formation, user, loc({ attempt: "request.crossingJump", climbUp: "request.crossingClimbUp", wiggle: "request.crossingWiggle", push: "request.crossingPush" }[step] ?? "request.crossing", {
        name: foundry.utils.escapeHTML(actor?.name ?? "?"),
      }));
      const edits = editsSent(formation, user, payload);
      const out = JUMP_STEPS.includes(step)
        ? await jumpFor(formation, actorId, { step, player: !user.isGM, crossingId, beforeRoll, edit, edits })
        : await throwFor(formation, actorId, { player: !user.isGM, crossingId, beforeRoll, step, edits });
      if (!out.ok) return refuse(out.refused);
      return { ok: true };
    }

    /* --- The party's own fields: written from a closed list, blocked where the Judge is warned --- */
    case "partyForm": {
      if (!userOwnsMember(formation, user)) return { ok: false, refused: "notOwner" };
      // `judge` is false whoever sent it and nothing in the payload is read but
      // the form; `applyPartyForm` picks the allow-list again.
      const out = await applyPartyForm(formation, pickPartyForm(payload.form ?? {}), { judge: false });
      const { ok, refused, names, warned } = out;
      return { ok, ...(refused ? { refused, names } : {}), ...(warned ? { warned } : {}) };
    }

    /* --- The crossing as a whole, the party's own press, its base's, and the rows of defeated creatures --- */
    case "crossingRun":
    case "partyPress":
    case "base":
    case "foes":
      return RELAYS[type](formation, user, payload);

    /* --- Consult (anchor) a map the player's character holds --- */
    case "anchorMap": {
      const item = await fromUuid(payload.itemUuid);
      const holderId = item?.parent?.id;
      if (!holderId || !userOwnsMember(formation, user, holderId)) return;
      await announceDeclaration(formation, user, loc("request.anchor", {
        map: foundry.utils.escapeHTML(item.name),
      }));
      await anchorMap(formation, payload.itemUuid);
      break;
    }
  }
}

/**
 * Relay handler, on the active GM: acts for the attested sender
 * (`requestUserId`, null when a GM sent it). Returns the executed request's
 * answer, so a result-bearing relay reaches the requesting seat; a request
 * kind that gives none answers `{ok: true}`, so the requesting seat can tell
 * an executed request from a relay that came back with nothing.
 */
async function handlePartyRequest({ formationId, type, payload, requestUserId } = {}) {
  const formation = getFormation(formationId);
  const user = requesterOf(requestUserId);
  if (!formation || !user) return;
  return (await executeRequest(formation, user, type, payload ?? {})) ?? { ok: true };
}

/**
 * Declare a party action. GMs execute directly; players relay to the active
 * GM (executeAsGM routes to exactly one GM client). A player's seat is told
 * "sent" only when the GM client answered and did not refuse: a request kind
 * that answers `{ok: false}` (a crossing's throw) is not announced as declared,
 * and a relay that came back with no answer is not announced either.
 * `sent: false` leaves the "sent" notice out, for a request a seat makes on
 * every field edit.
 * @returns {Promise<{ok: boolean, refused?: string}|undefined>} the executing
 *   client's answer, where the request kind gives one
 */
export async function requestPartyAction(formationId, type, payload = {}, { sent = true } = {}) {
  const formation = getFormation(formationId);
  if (!formation) return;
  if (game.user.isGM) return answered(type, await executeRequest(formation, game.user, type, payload));
  if (!game.users.activeGM) {
    notifyGuidance("warn", game.i18n.localize("ACKS-FORMATION.request.noGM"));
    return;
  }
  const answer = await executeAsGM(REQUEST_HANDLER, { formationId, type, payload });
  if (sent && answer && answer.ok !== false) ui.notifications.info(game.i18n.localize("ACKS-FORMATION.request.sent"));
  return answered(type, answer);
}

/** A player's own actor into the party, refused here with the reason where the GM client would refuse it silently. */
export async function requestBringIn(formation, actor, token = null) {
  const refused = bringInRefusal(formation, actor, game.user, token);
  if (refused) return void notifyGuidance("warn", refusalText(refused, actor));
  await requestPartyAction(formation.id, "bringIn", { actorId: actor.id, tokenUuid: token?.uuid ?? null });
}

/** A player's own actor out of the party, refused the same way. */
export async function requestTakeOut(formation, actorId) {
  const refused = takeOutRefusal(formation, actorId, game.user);
  if (refused) return void notifyGuidance("warn", refusalText(refused, memberActorById(formation, actorId)));
  await requestPartyAction(formation.id, "takeOut", { actorId });
}

/**
 * Why a member's crossing throw cannot be pressed on this seat, or null: the row read as the seat sees it.
 * @returns {unknown}
 */
function crossingThrowRefusal(formation, crossing, entry, step) {
  if (!crossing) return "closed";
  if (!entry) return "member";
  if (crossing.kind === JUMP_KIND) return step ? jumpPressRefusal(formation, crossing, entry, step) : JUMP_KIND;
  if (crossing.kind === SQUEEZE_KIND) return squeezePress({ ...entry, ...rowFor(formation, crossing, entry) }, step).refused;
  if (step) return "stale";
  /** @type {{row: {can?: unknown, refusal?: {reason?: string}|null}}} */
  const { row } = rowFor(formation, crossing, entry);
  return row.can ? null : row.refusal?.reason ?? "member";
}

/**
 * A seat's press on a member's crossing throw. The row is read for this seat
 * first and a refusal is said here, so a press that cannot succeed is never
 * sent; the GM client reads the row again and is the one that rolls, writes
 * and posts. The request names the formation, the crossing the seat saw, the
 * member and, over a gap, the step pressed (`attempt` or `climbUp`) or, for a stuck
 * squeezer, the way out (`wiggle` or `push`), what was changed on the throw's
 * board (`askJump`, `askCrossing`), and nothing else.
 * @param {import("./party-record.mjs").PartyRecord} formation
 * @param {string} actorId
 * @param {string|null} [step]
 * @param {unknown} [event]
 * @returns {Promise<{ok: boolean, refused?: string, held?: boolean}>} whether the request was
 *   sent and the GM client took it, or why not; `held` where the board was closed or saved and nothing was sent
 */
export async function requestCrossingThrow(formation, actorId, step = null, event = null) {
  await crossingReadsReady(formation);
  const crossing = readCrossing(formation);
  const entry = crossingMembers(formation).find((e) => e.member.actorId === actorId);
  const refused = crossingThrowRefusal(formation, crossing, entry, step);
  if (refused) {
    const said = relayRefusalWords(refused, entry?.actor ?? game.actors.get(actorId));
    if (said) notifyGuidance("warn", said);
    return { ok: false, refused };
  }
  const jumping = step === "attempt";
  const edits = jumping ? await askJump(formation, actorId, event) : await askCrossing(formation, { actorId, step, event });
  if (!edits) return { ok: true, held: true };
  const answer = await requestPartyAction(formation.id, "crossing", { crossingId: crossing.id, actorId, ...(step ? { step } : {}), [jumping ? "edit" : "edits"]: edits });
  return answer?.ok === false ? { ok: false, refused: answer.refused } : { ok: true };
}

/**
 * A seat's press on a jump's landing (`land`, the save; `footing`, a failed
 * landing on the footing picked) or on a drowning member's `haul`, for a member
 * it owns. The row is read for this seat first and a refusal said here, so a
 * press that cannot succeed is never sent; the GM client reads it again and is
 * the one that rolls, writes and posts. The request names the formation, the
 * crossing the seat saw, the member, the step and, for `footing`, the footing.
 * @param {object} formation
 * @param {string} actorId
 * @param {"land"|"footing"|"haul"} step
 * @param {{footing?: string}} [extra]
 * @returns {Promise<{ok: boolean, refused?: string}>}
 */
export async function requestCrossingLanding(formation, actorId, step, { footing = null } = {}) {
  await crossingReadsReady(formation);
  const crossing = readCrossing(formation);
  const entry = crossingMembers(formation).find((e) => e.member.actorId === actorId);
  let refused = null;
  if (!crossing) refused = "closed";
  else if (!entry) refused = "member";
  else if (step === "haul") {
    if (crossing.kind !== SWIM_KIND) refused = "notSwim";
    else if (crossing.members?.[actorId]?.state !== DROWNING) refused = "notDrowning";
  } else if (crossing.kind !== JUMP_KIND) refused = "notJump";
  else if (step === "footing" && !FOOTINGS.includes(footing)) refused = "footing";
  else {
    const { landing, row } = rowFor(formation, crossing, entry);
    if (!landing.needed) refused = "noSave";
    // The footing is reported after the attempt, when the row can no longer be thrown; the GM client refuses it where a Judge would be warned.
    else if (step === "land" && !landing.can) {
      const why = landing.refusal ?? row.refusal;
      refused = why?.cls === "absence" ? "absence" : why?.reason ?? "member";
    }
  }
  if (refused) {
    const said = relayRefusalWords(refused, entry?.actor ?? game.actors.get(actorId));
    if (said) notifyGuidance("warn", said);
    return { ok: false, refused };
  }
  const answer = await requestPartyAction(formation.id, "crossing", {
    crossingId: crossing.id, actorId, step, ...(step === "footing" ? { footing } : {}),
  });
  return answer?.ok === false ? { ok: false, refused: answer.refused } : { ok: true };
}

/**
 * A seat's press on a hurt ledge member's balance save, for a member it owns.
 * The GM client reads the row for a player, refuses what a Judge would be warned
 * of and is the one that rolls, writes and posts; the request names the
 * formation, the crossing the seat saw, the member and the step.
 * @returns {Promise<{ok: boolean, refused?: string}>}
 */
export async function requestCrossingBalance(formation, actorId) {
  const crossing = readCrossing(formation);
  if (!crossing) {
    const said = relayRefusalWords("closed", game.actors.get(actorId));
    if (said) notifyGuidance("warn", said);
    return { ok: false, refused: "closed" };
  }
  const answer = await requestPartyAction(formation.id, "crossing", { crossingId: crossing.id, actorId, step: "balance" });
  return answer?.ok === false ? { ok: false, refused: answer.refused } : { ok: true };
}

/**
 * A seat's choice of rescuer for a drowning member: the seat names a member it
 * owns as the rescuer, or clears the rescuer it owns. The choice is checked for
 * this seat first and a refusal said here; the GM client checks it again and is
 * the one that writes. `rescuerId` "" clears.
 * @returns {Promise<{ok: boolean, refused?: string}>}
 */
export async function requestCrossingRescue(formation, drownedId, rescuerId) {
  const crossing = readCrossing(formation);
  const named = crossing?.members?.[drownedId]?.rescuer ?? null;
  const actorId = rescuerId || named;
  let refused = null;
  if (!crossing) refused = "closed";
  else if (crossing.kind !== SWIM_KIND) refused = "notSwim";
  else if (!actorId) return { ok: true };
  else refused = rescueCheck(formation, crossing, drownedId, rescuerId);
  if (refused) {
    const said = rescueRefusalWords(refused, game.actors.get(actorId));
    if (said) notifyGuidance("warn", said);
    return { ok: false, refused };
  }
  const answer = await requestPartyAction(formation.id, "crossing", {
    crossingId: crossing.id, actorId, drownedId, step: "rescue", ...(rescuerId ? {} : { clear: true }),
  });
  return answer?.ok === false ? { ok: false, refused: answer.refused } : { ok: true };
}

/**
 * A seat's pick of a pace for a member it owns: the base pace for "". The pick is
 * checked for this seat first and a refusal said here; the GM client checks it
 * again and is the one that writes.
 * @returns {Promise<{ok: boolean, refused?: string}>}
 */
export async function requestCrossingPace(formation, actorId, pick) {
  await crossingReadsReady(formation);
  const crossing = readCrossing(formation);
  const entry = crossingMembers(formation).find((e) => e.member.actorId === actorId);
  let refused = null;
  if (!crossing) refused = "closed";
  else if (!Object.hasOwn(OBSTACLES, crossing.kind)) refused = "notClimb";
  else if (!entry) refused = "member";
  else refused = paceStep(rowFor(formation, crossing, entry).row.pace, pick).refusal?.reason ?? null;
  if (refused) {
    const said = relayRefusalWords(refused, entry?.actor ?? game.actors.get(actorId));
    if (said) notifyGuidance("warn", said);
    return { ok: false, refused };
  }
  const answer = await requestPartyAction(formation.id, "crossing", { crossingId: crossing.id, actorId, step: "pace", pace: pick });
  return answer?.ok === false ? { ok: false, refused: answer.refused } : { ok: true };
}

/**
 * A seat's press of the grappling hook for a member it owns. The press is checked for this seat first and a refusal said here; the GM client checks it again and is the one that throws.
 * @param {import("./party-record.mjs").PartyRecord} formation
 * @param {string} actorId
 * @param {unknown} [event]
 * @returns {Promise<{ok: boolean, refused?: string}>}
 */
export async function requestCrossingHook(formation, actorId, event = null) {
  await crossingReadsReady(formation);
  const crossing = readCrossing(formation);
  const refused = hookPressRefusal(formation, actorId);
  if (refused) {
    const said = relayRefusalWords(refused, game.actors.get(actorId));
    if (said) notifyGuidance("warn", said);
    return { ok: false, refused };
  }
  const edit = await askHook(formation, actorId, event);
  if (!edit) return { ok: true };
  const answer = await requestPartyAction(formation.id, "crossing", { crossingId: crossing.id, actorId, step: "hook", edit });
  return answer?.ok === false ? { ok: false, refused: answer.refused } : { ok: true };
}

/**
 * A seat's choice of belayer for a climber: the seat names a member it owns with the rope's length, or clears
 * the belayer it owns (`belayerId` ""). The choice is checked for this seat first and a refusal said here; the
 * GM client checks it again and is the one that writes.
 * @returns {Promise<{ok: boolean, refused?: string}>}
 */
export async function requestCrossingBelay(formation, climberId, belayerId, rope) {
  await crossingReadsReady(formation);
  const crossing = readCrossing(formation);
  const named = crossing?.members?.[climberId]?.belay?.by ?? null;
  const actorId = belayerId || named;
  if (!belayerId && !actorId) return { ok: true };
  const refused = belayPressRefusal(formation, climberId, belayerId, rope);
  if (refused) {
    const said = relayRefusalWords(refused, game.actors.get(actorId));
    if (said) notifyGuidance("warn", said);
    return { ok: false, refused };
  }
  const answer = await requestPartyAction(formation.id, "crossing", { crossingId: crossing.id, actorId, climberId, step: "belay", rope, ...(belayerId ? {} : { clear: true }) });
  return answer?.ok === false ? { ok: false, refused: answer.refused } : { ok: true };
}

/**
 * A seat's press of the next rig step for a member it owns. The press is checked for this seat first and a refusal said here; the GM client checks it again and is the one that writes.
 * @returns {Promise<{ok: boolean, refused?: string}>}
 */
export async function requestCrossingRig(formation, actorId, rigStep) {
  await crossingReadsReady(formation);
  const crossing = readCrossing(formation);
  const refused = rigPressRefusal(formation, actorId, rigStep);
  if (refused) {
    const said = relayRefusalWords(refused, game.actors.get(actorId));
    if (said) notifyGuidance("warn", said);
    return { ok: false, refused };
  }
  const answer = await requestPartyAction(formation.id, "crossing", { crossingId: crossing.id, actorId, step: "rig", rigStep });
  return answer?.ok === false ? { ok: false, refused: answer.refused } : { ok: true };
}

/**
 * Say a crossing run's refusal to the seat that pressed: an End held back by a
 * member who is stuck or drowning is said with the names, any other refusal
 * goes through `sayPressAnswer`.
 */
export function sayCrossingRunAnswer(answer) {
  if (answer?.ok !== false) return;
  if (answer.refused !== "held") return sayPressAnswer(answer);
  for (const state of ["stuck", "drowning"]) {
    if (answer[state]) notifyGuidance("warn", loc(`crossing.endRefused.${state}`, { names: answer[state] }));
  }
}

/**
 * A seat's press on the crossing as a whole: `begin` (with the `kind` in
 * `extra`), `end` or `throwAll`. The party actor's owner sends the step, and the
 * crossing's id for the last two, to the Judge's client, which checks the owner
 * again and runs the Judge's own function with this seat's user passed in. An
 * End that a held member would refuse is said here and not sent. The answer is
 * said here and returned.
 * @param {object} formation
 * @param {"begin"|"end"|"throwAll"} step
 * @param {{kind?: string, edits?: import("../lib/throw-dialog.mjs").ThrowEdits}} [extra] `edits` is what a hand changed before Throw all (`askCrossing`)
 * @returns {Promise<{ok: boolean, refused?: string, thrown?: number, left?: number}|undefined>}
 */
export async function requestCrossingRun(formation, step, { kind = null, edits = null } = {}) {
  const crossing = readCrossing(formation);
  if (step === "end" && !game.user.isGM) {
    const held = heldMembers(formation);
    if (held.stuck.length || held.drowning.length) {
      const answer = { ok: false, refused: "held", stuck: held.stuck.join(", "), drowning: held.drowning.join(", ") };
      sayCrossingRunAnswer(answer);
      return answer;
    }
  }
  const payload = step === "begin" ? { step, kind } : { step, crossingId: crossing?.id ?? "", ...(edits ? { edits } : {}) };
  const answer = await requestPartyAction(formation.id, "crossingRun", payload, { sent: false });
  sayCrossingRunAnswer(answer);
  return answer;
}

/**
 * Say a party press's refusal to the seat that pressed, at the level the code
 * gives it. A code `PRESS_REFUSALS` does not know is said as the generic
 * refusal; an answer that is not a refusal says nothing (no GM, which the relay
 * has already warned of, or a press that took).
 */
export function sayPressAnswer(answer) {
  if (answer?.ok !== false) return;
  const said = Object.hasOwn(PRESS_REFUSALS, answer.refused) ? PRESS_REFUSALS[answer.refused] : PRESS_REFUSALS.badPress;
  if (said.level === "none") return;
  notifyGuidance(said.level, game.i18n.localize(said.key));
}

/**
 * A seat's press on the party's own clock or day (`PARTY_PRESSES`). The Judge's
 * seat runs the entry directly; any other seat sends the press name and its
 * arguments to the Judge's client, which checks the seat against the member it
 * owns and runs the same entry. The answer is said here and returned.
 * @param {object} formation
 * @param {string} press  a key of `PARTY_PRESSES`
 * @param {object} [args]  what the entry's `parse` reads
 * @returns {Promise<{ok: boolean, refused?: string}|undefined>}
 */
export async function requestPartyPress(formation, press, args = {}) {
  const entry = Object.hasOwn(PARTY_PRESSES, press) ? PARTY_PRESSES[press] : null;
  let answer;
  if (!entry) answer = { ok: false, refused: "badPress" };
  else if (game.user.isGM) answer = await entry.run(formation, args, { user: game.user });
  else answer = await requestPartyAction(formation.id, "partyPress", { press, args });
  sayPressAnswer(answer);
  return answer;
}

/**
 * Say a party form's answer to the seat that submitted it: each warning (a
 * frontage refused or clamped) and a refusal `PARTY_FORM_SAYS` names, as a
 * warning with the answer's own figures in it; any other refusal goes through
 * `sayPressAnswer`. A form that took says nothing.
 */
export function sayPartyFormAnswer(answer) {
  if (!answer) return;
  for (const said of answer.warned ?? []) {
    if (Object.hasOwn(PARTY_FORM_SAYS, said.code)) notifyGuidance("warn", game.i18n.format(PARTY_FORM_SAYS[said.code], said));
  }
  if (answer.ok !== false) return;
  if (Object.hasOwn(PARTY_FORM_SAYS, answer.refused)) notifyGuidance("warn", game.i18n.format(PARTY_FORM_SAYS[answer.refused], { names: answer.names ?? "" }));
  else sayPressAnswer(answer);
}

/**
 * A seat's party form fields (`pickPartyForm`'s allow-list). The Judge's seat
 * applies them directly; any other seat sends them to the Judge's client, which
 * checks the seat owns a member and applies the same fields with `judge: false`,
 * so a forced march the ladder bars is refused where the Judge is asked. The
 * answer is said here and returned; a form with nothing to write sends nothing.
 * @param {object} formation
 * @param {object} data  the submit, expanded
 * @returns {Promise<{ok: boolean, refused?: string, names?: string, warned?: object[]}|undefined>}
 */
export async function requestPartyForm(formation, data) {
  const form = pickPartyForm(data);
  if (!Object.keys(form).length) return { ok: true };
  const answer = game.user.isGM
    ? await applyPartyForm(formation, form, { judge: true })
    : await requestPartyAction(formation.id, "partyForm", { form }, { sent: false });
  sayPartyFormAnswer(answer);
  return answer;
}

/** Register the GM-side request handler. */
export function registerRequestSocket() {
  registerHandler(REQUEST_HANDLER, handlePartyRequest);
}
