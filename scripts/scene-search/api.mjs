/* global game */
/**
 * `acksExtras.sceneSearch`: the calls a scene screen makes. Opening a session
 * is the Judge's alone; a player's call to it is refused with a `scene:` reason,
 * since the one relay that exists (the party's `plan` request) carries a
 * player's plan entry and nothing else. Ending one follows Foundry's own
 * permission: a seat that may update the party actor ends it, and any other is
 * refused. Assigning a member is a plan
 * lock, so a player assigns their own character through that relay and the Judge
 * is told, and a Judge's call locks the plan directly. For a player `ok: true`
 * means the request was declared to the Judge, who may still refuse it. The read calls answer
 * every seat, a player's through the projection that strips what is unfound.
 *
 * The turn plan, the party's request relay, the fight's record and a linked
 * table's draw are reached through `deps` so a suite supplies its own; the
 * module's wiring supplies the real ones.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { docOf } from "../lib/util.mjs";
import { LOCATION_TYPE } from "../lib/place-kind.mjs";
import { addThingTo, thingsOf, updateThingOn } from "../lib/place-things.mjs";
import { THING_KINDS } from "../lib/place-things-logic.mjs";
import { SEARCH_FLAG, normalizeRecord } from "../treasure/search-logic.mjs";
import { getFormation, getPartyActor } from "../formation/formation-model.mjs";
import { REFUSAL } from "../treasure/constants.mjs";
import { postDealRecord } from "../treasure/deal.mjs";
import { truthsOfDrop } from "../treasure/pot.mjs";
import { ACTIVITY, HARVEST, LAYER, LAYER_OF_ACTIVITY, SCENE, SESSION_REFUSAL } from "./constants.mjs";
import { sceneOptionsFor } from "./activities.mjs";
import { postTurnedUp } from "./finds.mjs";
import { seatParts } from "./harvest.mjs";
import { partOfOption } from "./harvest-logic.mjs";
import { addSceneLots, bringBodies, dealLateHaul, dealSceneHaul, leftBehind, mapSceneLots, reattachSceneHaul } from "./haul.mjs";
import { lairHolder } from "./holds-logic.mjs";
import { holdSources } from "./holds.mjs";
import { sceneView, seatView } from "./scene-logic.mjs";
import { bodiesFromRecord, playerLog, roomKeyOf, sessionEntries } from "./session-logic.mjs";
import { placeOfSession, readSession, readWorld, writeSession } from "./session.mjs";

/** @typedef {import("./constants.mjs").SceneSession} SceneSession */
/** @typedef {import("./constants.mjs").SceneWorld} SceneWorld */
/** @typedef {import("./constants.mjs").SceneParty} SceneParty */
/** @typedef {import("./constants.mjs").SceneLot} SceneLot */
/** @typedef {import("./constants.mjs").Source} Source */
/** @typedef {import("./constants.mjs").SceneBody} SceneBody */
/** @typedef {{partyId: string, placeUuid: string, sceneId?: string|null, recordMessageId?: string|null, sources?: Source[]|null, name?: string, metInLair?: boolean, confirmLair?: (warning: {letters: string[]}) => (boolean|Promise<boolean>)}} OpenArgs */
/** @typedef {{partyId: string, recordMessageId: string, style?: string, special?: boolean, metInLair?: boolean, armsSetting?: string, confirmLair?: OpenArgs["confirmLair"]}} JoinArgs */
/** @typedef {{partyId: string, actorId: string, layer: string, entryKey: string}} AssignArgs */
/** @typedef {{partyId: string, actorId: string}} MemberArgs */
/** @typedef {{partyId: string, press: string}} PressArgs */
/** @typedef {{ok: false, reason: string, detail?: string, entry?: string, missing?: string[]}} Refused */
/** @typedef {{partyId: string, lot: string, thing: string, layer: string}} MoveArgs */
/** @typedef {{partyId: string, item: unknown, thing: string, layer?: string}} HideArgs */

/** @type {(reason: string, extra?: {detail?: string, entry?: string, missing?: string[]}) => Refused} */
const refuse = (reason, extra = {}) => ({ ok: false, reason, ...extra });
const isGM = () => Boolean(game.user?.isGM);

/** @type {(partyId: string) => SceneParty|null} */
const partyOf = (partyId) => getFormation(partyId);

/**
 * Does this seat own the actor? A player's plan request for anyone else would be dropped by the relay without an answer, so it is refused here.
 * @param {string} actorId
 */
const ownsActor = (actorId) => Boolean(game.actors?.get(actorId)?.isOwner);

/**
 * The activity key a layer name is assigned through.
 * @param {string} layer
 * @returns {string|null}
 */
const activityOf = (layer) => new Map([[LAYER.METHODICAL, ACTIVITY.METHODICAL], [LAYER.HASTY, ACTIVITY.HASTY], [HARVEST.LAYER, HARVEST.ACTIVITY]]).get(layer) ?? null;

/**
 * Does this seat see what an option names: an entry by its key, or a body's part (`partOption`)?
 * @param {SceneWorld["entries"]} entries
 * @param {string} option
 * @param {string} layer
 * @returns {boolean}
 */
function seatSees(entries, option, layer) {
  const named = layer === HARVEST.LAYER ? partOfOption(option) : { key: option };
  const entry = named ? seatView(entries, { isGM: isGM() }).find((e) => e.key === named.key) : null;
  return Boolean(entry) && (layer !== HARVEST.LAYER || seatParts(entry, { isGM: isGM() }).some((part) => part.id === named.partId));
}

/** @typedef {import("./holds-logic.mjs").Holder & {kind: string}} PlaceThing */

/**
 * The place's things, with a room among them: what one search of the whole place is made at (RR 265).
 * @param {Actor} place
 * @returns {Promise<PlaceThing[]>}
 */
async function thingsWithRoom(place) {
  const things = /** @type {PlaceThing[]} */ (thingsOf(place));
  return roomKeyOf(things) ? things : (/** @type {PlaceThing[]|null} */ (await addThingTo(place, { kind: THING_KINDS.FLOOR })) ?? things);
}

/**
 * The place actor a uuid names, when it is a location.
 * @param {string} uuid
 * @returns {Actor|null}
 */
function locationOf(uuid) {
  const doc = docOf(uuid);
  return doc?.documentName === "Actor" && doc.type === LOCATION_TYPE ? doc : null;
}

/**
 * The plan functions of `formation/turn-plan.mjs` this api calls.
 *
 * @typedef {object} PlanApi
 * @property {(formation: unknown, request: unknown) => Promise<{ok: true, entry: object}|{ok: false, reason: string, missing: string[]}>} lockPlan
 * @property {(formation: unknown, actorId: unknown) => Promise<boolean>} unlockPlan
 * @property {(formation: unknown, request: unknown) => {reason: string, missing: string[]}|null} planRefusal
 * @property {(formation: unknown, actorIds: unknown[]) => Promise<void>} warmPlanMembers
 * @property {(formation: unknown) => Record<string, {key: string, option?: string|null, remaining?: number, resolvedTurn?: number|null}|null>} readPlan
 */

/**
 * The scene search api over its dependencies.
 * @param {object} deps
 * @param {PlanApi|(() => Promise<PlanApi>)} deps.plan `formation/turn-plan.mjs`, or a loader for it
 * @param {(formationId: string, type: string, payload: object) => Promise<*>} deps.request the party's `requestPartyAction`
 * @param {(messageId: string) => object|null} [deps.record] a fight's record by the search card's message id
 * @param {(partyId: string) => *} [deps.announce] tells the table's other seats the scene was shown (the module's socket)
 * @param {(draw: {messageId: string, name: string, tableUuid: string}) => Promise<object[]>} [deps.drawTable] draws a fallen creature's linked table and answers the card truths it dealt (the treasure feature's own draw)
 */
export function createSceneSearchApi({ plan, request, record = defaultRecord, announce = null, drawTable = null }) {
  /** @returns {Promise<PlanApi>} */
  const planOf = async () => (typeof plan === "function" ? plan() : plan);

  /**
   * A fight's record as a scene's bodies and the sources of its haul, the linked tables drawn where it is to be dealt.
   * @param {ReturnType<typeof normalizeRecord>} fight
   * @param {{recordMessageId: string|null, things: PlaceThing[], draws: boolean}} how
   * @returns {Promise<{bodies: SceneBody[], sources: Source[]}>}
   */
  async function fallenOf(fight, { recordMessageId, things, draws }) {
    /** @type {Record<string, object[]>} */
    const drawn = {};
    if (draws && drawTable) {
      for (const body of fight.fallen) {
        if (body.combatantId && body.tableUuid) drawn[body.combatantId] = await drawTable({ messageId: recordMessageId, combatantId: body.combatantId, name: body.name ?? "", tableUuid: body.tableUuid });
      }
    }
    const holder = lairHolder(things);
    return bodiesFromRecord(fight, { drawn, lair: holder ? `thing:${holder.id}` : roomKeyOf(things) });
  }

  /** @param {OpenArgs} args */
  async function open({ partyId, placeUuid, sceneId = null, recordMessageId = null, sources = null, ...deal }) {
    if (!isGM()) return refuse(SESSION_REFUSAL.NOT_ALLOWED);
    const formation = partyOf(partyId);
    if (!formation) return refuse(SESSION_REFUSAL.NO_PARTY);
    const place = locationOf(placeUuid);
    if (!place) return refuse(SESSION_REFUSAL.NO_PLACE);
    if (readSession(formation)) return refuse(SESSION_REFUSAL.SESSION_OPEN);

    const fight = recordMessageId ? normalizeRecord(record(recordMessageId)) : null;
    // A card that opened a scene once deals nothing again, whoever asks: the session reopens on the record's bodies and takes back the pot its first opening dealt. A deal the caller names (`sources`) is the caller's own and runs as asked.
    const reopening = Boolean(fight?.opened) && !sources;
    // A linked table is a roll, so it is drawn once the cheap refusals are past and only when the deal is the record's own.
    const things = await thingsWithRoom(place);
    const found = fight ? await fallenOf(fight, { recordMessageId, things, draws: !reopening && !sources }) : { bodies: [], sources: [] };
    const own = !reopening && !sources;
    const held = own ? await holdSources(things, { drawTable }) : { sources: [], dealt: [] };
    const left = own ? leftBehind(placeUuid) : { sources: [], clear: null };
    /** @type {Source[]} */
    const asked = sources ?? (reopening ? [] : [...found.sources, ...held.sources, ...left.sources]);
    const keys = new Set(sessionEntries({ things, session: { bodies: found.bodies, lots: [] } }).map((e) => e.key));
    const unknown = asked.find((s) => !keys.has(s.thing.trim()));
    if (unknown) return refuse(SESSION_REFUSAL.UNKNOWN_ENTRY, { entry: unknown.thing });

    /** @type {string|null} */
    let potUuid = null;
    /** @type {SceneLot[]} */
    let lots = [];
    let bodies = found.bodies;
    if (reopening) {
      const back = reattachSceneHaul(fight, found.bodies);
      if (back) ({ potUuid, lots, bodies } = back);
    } else if (asked.length) {
      const dealt = await dealSceneHaul({ ...deal, sources: asked, scene: { sceneId, placeUuid }, partyId });
      if (dealt.ok || dealt.reason === REFUSAL.empty) for (const { id, patch } of held.dealt) await updateThingOn(place, id, { state: patch });
      if (!dealt.ok) return refuse(SESSION_REFUSAL.DEAL_FAILED, { detail: dealt.reason });
      await left.clear?.();
      potUuid = dealt.potUuid;
      lots = dealt.lots.map(({ key, thing, layer, cardId }) => ({ key, thing, layer, cardId }));
    }
    const session = { sceneId, placeUuid, recordMessageId, potUuid, shown: false, bodies, lots, log: [] };
    await writeSession(formation, session);
    // `potGone` is true where the card kept a pot and it is no longer there, so a reopened scene has its bodies and nothing to find.
    return { ok: true, session: readSession(formation), potUuid, ...(reopening ? { reopened: true, potGone: Boolean(fight.potUuid) && !potUuid } : {}) };
  }

  /**
   * What late-come fallen hide: dealt now, or, for a card whose own search has ended, what that search left on them.
   * @param {ReturnType<typeof normalizeRecord>} fight
   * @param {{bodies: SceneBody[], sources: Source[]}} fallen
   * @param {string|null} potUuid the open search's pot
   * @param {Omit<JoinArgs, "partyId"|"recordMessageId">} deal
   * @returns {Promise<{ok: true, dealt: object[]} & ReturnType<typeof bringBodies>|Refused>}
   */
  async function lateHaul(fight, { bodies, sources }, potUuid, deal) {
    if (fight.opened) return { ok: true, dealt: [], ...bringBodies(fight, bodies, potUuid) };
    const made = await dealLateHaul({ ...deal, sources });
    if (made.ok) return { ok: true, dealt: made.dealt, bodies, lots: made.lots, clear: null };
    return made.reason === REFUSAL.empty ? { ok: true, dealt: [], bodies, lots: [], clear: null } : refuse(SESSION_REFUSAL.DEAL_FAILED, { detail: made.reason });
  }

  /**
   * Take a fight's fallen into the search the party has open: they join its
   * bodies and what they hide joins its pot, and nothing the search holds
   * changes. A card whose own search has ended brings its bodies as that search
   * left them, dealt nothing again, and only to the place it was at. Judge-only.
   * @param {JoinArgs} args
   * @returns {Promise<{ok: true, joined: boolean, session?: SceneSession}|Refused>} `joined` false where the fallen are in it already, or their search was elsewhere
   */
  async function join({ partyId, recordMessageId, ...deal }) {
    if (!isGM()) return refuse(SESSION_REFUSAL.NOT_ALLOWED);
    const formation = partyOf(partyId);
    const session = formation && readSession(formation);
    if (!session) return refuse(SESSION_REFUSAL.NO_SESSION);
    const place = placeOfSession(session);
    if (!place) return refuse(SESSION_REFUSAL.NO_PLACE);
    const fight = normalizeRecord(record(recordMessageId));
    const inSession = new Set(session.bodies.map((body) => body.id));
    if (fight.fallen.every((body) => inSession.has(body.combatantId ?? "")) || (fight.opened && fight.placeUuid !== session.placeUuid)) return { ok: true, joined: false };

    const fallen = await fallenOf(fight, { recordMessageId, things: await thingsWithRoom(place), draws: !fight.opened });
    const haul = await lateHaul(fight, fallen, session.potUuid, deal);
    if (!haul.ok) return haul;
    // Read again after each wait: the table goes on searching meanwhile.
    const now = readSession(formation);
    if (!now) return refuse(SESSION_REFUSAL.NO_SESSION);
    const added = haul.lots.length ? await addSceneLots(now, partyId, haul.lots) : null;
    if (added?.ok === false) return refuse(SESSION_REFUSAL.DEAL_FAILED, { detail: added.reason });
    await haul.clear?.();
    if (added && haul.dealt.length) await postDealRecord(docOf(added.session.potUuid), haul.dealt);
    const last = readSession(formation) ?? now;
    await writeSession(formation, {
      ...last,
      ...(added ? { potUuid: added.session.potUuid, lots: added.session.lots } : {}),
      recordMessageId: last.recordMessageId ?? recordMessageId,
      bodies: [...last.bodies, ...haul.bodies],
    });
    return { ok: true, joined: true, session: readSession(formation) };
  }

  /**
   * End the search. `post` first tells the table what turned up and who found it.
   * @param {string} partyId
   * @param {{post?: boolean}} [how]
   */
  async function end(partyId, { post = false } = {}) {
    const formation = partyOf(partyId);
    if (!formation) return refuse(SESSION_REFUSAL.NO_PARTY);
    if (!getPartyActor(formation)?.canUserModify(game.user, "update")) return refuse(SESSION_REFUSAL.NOT_ALLOWED);
    const world = readWorld(formation);
    if (!readSession(formation)) return refuse(SESSION_REFUSAL.NO_SESSION);
    if (post && world) await postTurnedUp(formation, world);
    await writeSession(formation, null);
    return { ok: true };
  }

  /**
   * Show the scene to the table: sets the session's `shown` flag and tells the other seats. Judge-only; pressing it again tells them again.
   * @param {string} partyId
   */
  async function show(partyId) {
    if (!isGM()) return refuse(SESSION_REFUSAL.NOT_ALLOWED);
    const formation = partyOf(partyId);
    if (!formation) return refuse(SESSION_REFUSAL.NO_PARTY);
    const session = readSession(formation);
    if (!session) return refuse(SESSION_REFUSAL.NO_SESSION);
    await writeSession(formation, { ...session, shown: true });
    await announce?.(partyId);
    return { ok: true };
  }

  /** @param {AssignArgs} args */
  async function assign({ partyId, actorId, layer, entryKey }) {
    const formation = partyOf(partyId);
    if (!formation) return refuse(SESSION_REFUSAL.NO_PARTY);
    const key = activityOf(layer);
    if (!key) return refuse(SESSION_REFUSAL.NOT_OFFERED);
    const world = readWorld(formation);
    if (!world) return refuse(SESSION_REFUSAL.NO_SESSION);
    if (!seatSees(world.entries, entryKey, layer)) return refuse(SESSION_REFUSAL.UNKNOWN_ENTRY);
    if (!formation.members?.some((m) => m.actorId === actorId)) return refuse(SESSION_REFUSAL.NOT_A_MEMBER);
    if (!isGM() && !ownsActor(actorId)) return refuse(SESSION_REFUSAL.NOT_ALLOWED);
    const turnPlan = await planOf();
    const asked = { actorId, key, option: entryKey, by: game.user.id };
    if (isGM()) {
      const locked = await turnPlan.lockPlan(formation, asked);
      return locked.ok ? { ok: true, entry: locked.entry } : refuse(locked.reason, { missing: locked.missing });
    }
    await turnPlan.warmPlanMembers(formation, [actorId]);
    const refused = turnPlan.planRefusal(formation, asked);
    if (refused) return refuse(refused.reason, { missing: refused.missing });
    const answer = await request(formation.id, "plan", { actorId, key, option: entryKey });
    return answer?.ok === false ? refuse(answer.refused ?? `${SCENE}notOffered`) : { ok: true };
  }

  /** @param {MemberArgs} args */
  async function unassign({ partyId, actorId }) {
    const formation = partyOf(partyId);
    if (!formation) return refuse(SESSION_REFUSAL.NO_PARTY);
    if (!readSession(formation)) return refuse(SESSION_REFUSAL.NO_SESSION);
    if (!isGM() && !ownsActor(actorId)) return refuse(SESSION_REFUSAL.NOT_ALLOWED);
    const turnPlan = await planOf();
    if (isGM()) return { ok: true, unlocked: await turnPlan.unlockPlan(formation, actorId) };
    await request(formation.id, "plan", { actorId, unlock: true });
    return { ok: true };
  }

  /**
   * The session, its entries as this seat reads them, and the log; null with no session open.
   * @param {string} partyId
   */
  function read(partyId) {
    const formation = partyOf(partyId);
    const world = formation ? readWorld(formation) : null;
    if (!world) return null;
    const { session, place, entries } = world;
    const { bodies: _bodies, lots, ...rest } = session;
    const seen = sceneView(entries, { isGM: isGM() });
    return {
      session: isGM() ? { ...rest, lots } : rest,
      place: { uuid: place.uuid, name: place.name },
      entries: seen,
      log: isGM() ? session.log : playerLog(session.log, seen.map((e) => e.key)),
    };
  }

  /**
   * A player's press of Round (`press: "round"`) or Spend a turn (`"turn"`): asks
   * the Judge through the party's relay, which announces it and moves no clock.
   * A Judge presses for themself, so their call is refused.
   * @param {PressArgs} args
   */
  async function ask({ partyId, press }) {
    if (isGM()) return refuse(SESSION_REFUSAL.NOT_ALLOWED);
    const formation = partyOf(partyId);
    if (!formation) return refuse(SESSION_REFUSAL.NO_PARTY);
    if (!readSession(formation)) return refuse(SESSION_REFUSAL.NO_SESSION);
    if (press !== "round" && press !== "turn") return refuse(SESSION_REFUSAL.NOT_OFFERED);
    await request(formation.id, "askPress", { press });
    return { ok: true };
  }

  /**
   * Who is assigned to which entry and layer: the plan's scene entries, `[{actorId, layer, entryKey, remaining, resolved}]`.
   * @param {string} partyId
   */
  async function assignments(partyId) {
    const formation = partyOf(partyId);
    const turnPlan = await planOf();
    const world = formation ? readWorld(formation) : null;
    const seen = world ? new Set(sceneView(world.entries, { isGM: isGM() }).map((e) => e.key)) : null;
    return Object.entries(formation ? turnPlan.readPlan(formation) : {})
      .map(([actorId, entry]) => {
        const part = entry?.key === HARVEST.ACTIVITY ? partOfOption(entry.option) : null;
        const layer = part ? HARVEST.LAYER : LAYER_OF_ACTIVITY[entry?.key];
        return { actorId, layer, entryKey: part?.key ?? entry?.option, ...(part ? { partId: part.partId } : {}), remaining: entry?.remaining, resolved: entry?.resolvedTurn != null };
      })
      .filter((row) => row.layer && (isGM() || seen?.has(row.entryKey)));
  }

  /**
   * Move something nobody has found to another entry, or to its other check:
   * the Judge who wants the hoard on the chief puts it there. Judge-only.
   * @param {MoveArgs} args
   */
  async function move({ partyId, lot, thing, layer }) {
    if (!isGM()) return refuse(SESSION_REFUSAL.NOT_ALLOWED);
    const formation = partyOf(partyId);
    const world = formation ? readWorld(formation) : null;
    if (!world) return refuse(SESSION_REFUSAL.NO_SESSION);
    if (!Object.values(LAYER).includes(layer) || world.entries.every((e) => e.key !== thing) || world.session.lots.every((held) => held.key !== lot)) return refuse(SESSION_REFUSAL.UNKNOWN_ENTRY);
    const session = { ...world.session, lots: world.session.lots.map((held) => (held.key === lot ? { ...held, thing, layer } : held)) };
    await writeSession(formation, session);
    await mapSceneLots(session);
    return { ok: true };
  }

  /**
   * Hide an item at an entry while the scene is searched. Judge-only.
   * @param {HideArgs} args
   */
  async function hide({ partyId, item, thing, layer = LAYER.METHODICAL }) {
    if (!isGM()) return refuse(SESSION_REFUSAL.NOT_ALLOWED);
    const formation = partyOf(partyId);
    const world = formation ? readWorld(formation) : null;
    if (!world) return refuse(SESSION_REFUSAL.NO_SESSION);
    if (world.entries.every((e) => e.key !== thing)) return refuse(SESSION_REFUSAL.UNKNOWN_ENTRY);
    const truths = await truthsOfDrop(item);
    const added = await addSceneLots(world.session, partyId, truths.map((truth) => ({ truth: { ...truth, found: false }, thing, layer })));
    if (!added.ok) return refuse(SESSION_REFUSAL.DEAL_FAILED, { detail: added.reason });
    await writeSession(formation, added.session);
    return { ok: true };
  }

  /**
   * What one member may attempt at every entry this seat can see (`layerOptions`' rows).
   * @param {MemberArgs} args
   */
  function options({ partyId, actorId }) {
    const formation = partyOf(partyId);
    const actor = game.actors?.get(actorId);
    return formation && actor ? sceneOptionsFor(formation, actor) : [];
  }

  return { open, join, end, show, assign, unassign, ask, read, assignments, options, move, hide };
}

/**
 * The api over the real dependencies, made once at init by `configureSceneSearchApi`.
 * @type {ReturnType<typeof createSceneSearchApi>}
 */
let live;

/**
 * Make the module's api over its real dependencies; the module's wiring calls
 * it once, at init, before `acksExtras.sceneSearch` is assigned.
 * @param {Parameters<typeof createSceneSearchApi>[0]} deps as `createSceneSearchApi` takes them
 */
export function configureSceneSearchApi(deps) {
  live = createSceneSearchApi(deps);
}

/**
 * Open a session at a place for a party and deal its haul (`createSceneSearchApi`'s `open`). Judge-only.
 * @param {OpenArgs} args
 */
export const openSceneSearch = (args) => live.open(args);

/**
 * Take a fight's fallen into the party's open session (`createSceneSearchApi`'s `join`). Judge-only.
 * @param {JoinArgs} args
 */
export const joinSceneSearch = (args) => live.join(args);

/**
 * Show the scene to the table (`createSceneSearchApi`'s `show`). Judge-only.
 * @param {string} partyId
 */
export const showSceneSearch = (partyId) => live.show(partyId);

/**
 * End the party's session (`createSceneSearchApi`'s `end`). Any seat that may update the party actor.
 * @param {string} partyId
 * @param {{post?: boolean}} [options]
 */
export const endSceneSearch = (partyId, options) => live.end(partyId, options);

/**
 * Move something unfound to another entry (`createSceneSearchApi`'s `move`). Judge-only.
 * @param {MoveArgs} args
 */
export const moveSceneLot = (args) => live.move(args);

/**
 * Hide an item at an entry of the open search. Judge-only.
 * @param {HideArgs} args
 */
export const hideInScene = (args) => live.hide(args);

/**
 * Assign a member to an entry's layer: a plan lock, or a player's declaration through the relay.
 * @param {AssignArgs} args
 */
export const assignSceneCheck = (args) => live.assign(args);

/**
 * Take a member's scene assignment off the plan.
 * @param {MemberArgs} args
 */
export const unassignSceneCheck = (args) => live.unassign(args);

/**
 * A player's Round or Spend a turn press, asked of the Judge through the party's relay.
 * @param {PressArgs} args
 */
export const askScenePress = (args) => live.ask(args);

/**
 * The session, its entries as this seat reads them, and the log; null with no session open.
 * @param {string} partyId
 */
export const readSceneSearch = (partyId) => live.read(partyId);

/**
 * Who is assigned to which entry and layer, `[{actorId, layer, entryKey, remaining, resolved}]`.
 * @param {string} partyId
 */
export const sceneAssignments = (partyId) => live.assignments(partyId);

/**
 * What one member may attempt at every entry this seat can see.
 * @param {MemberArgs} args
 */
export const sceneOptions = (args) => live.options(args);

/**
 * A fight's record from the search card's message.
 * @param {string} messageId
 */
function defaultRecord(messageId) {
  return game.messages?.get(messageId)?.flags?.[MODULE_ID]?.[SEARCH_FLAG] ?? null;
}
