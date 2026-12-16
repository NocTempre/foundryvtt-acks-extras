// @ts-check
/**
 * Player summons — the pure half. A summon is a creature whose actor carries
 * the summoner's uuid in `flags["acks-extras"].summonedBy`; for an unlinked
 * token the flag lives in that token's own delta, so each token is one summon
 * and leaves with it. The module's own summoning stamps a second record beside
 * it (`summon`) naming what was summoned, by which cast and when, which is what
 * lets a cast be dismissed as a group. Foundry-free: documents arrive as the
 * duck-typed shapes the checks below name, so the relay's authorization is
 * testable offline.
 */
import { MODULE_ID } from "./constants.mjs";
import { CONTROL_ENDS } from "./magic-vocab.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { ownerGrant } from "./util.mjs";

/** @typedef {{id?: string, isGM?: boolean, viewedScene?: string | null, can?(permission: string): boolean}} SummonUser  the duck-typed user the checks read */
/** @typedef {{testUserPermission?(user: SummonUser, level: string): boolean}} Permitted  a document or pack that tests a user's permission */
/** @typedef {{castId?: unknown, name?: unknown, sourceUuid?: unknown, spellId?: unknown, spellName?: unknown, at?: unknown, lost?: unknown, [key: string]: unknown}} SummonRecord  the cast record a creature carries (`SUMMON_RECORD_FLAG`) */
/** @typedef {{x: number, y: number}} Point */
/** @typedef {{x: number, y: number, width: number, height: number}} Rect */
/** @typedef {Permitted & {id?: string, active?: boolean, dimensions?: {rect?: Rect | null} | null}} SceneLike */
/** @typedef {{type?: string, name?: string}} SpellItem */
/** @typedef {Permitted & {uuid?: string, type?: string, documentName?: string, getFlag?(scope: string, key: string): unknown, items?: {get?(id: string): SpellItem | null | undefined}}} SummonActor */
/** @typedef {Permitted & {type?: string, compendium?: Permitted | null}} SummonSource  the creature document a summon copies */
/** @typedef {SummonSource & {uuid?: string}} Openable  a creature document, or a compendium index entry carrying a uuid */
/** @typedef {{castId?: unknown, casterLevel?: unknown, invocationLevel?: unknown}} CastStated  a cast as a request states it */
/** @typedef {{castId: unknown, casterLevel: number | null, invocationLevel: number | null}} PolicyCast */
/** @typedef {{user: SummonUser, summoner: SummonActor, source: SummonSource, count: number, spellId: string, spell: SpellItem | null, cast: PolicyCast | null, positions: Point[] | null, scene: SceneLike | null}} PolicyRequest */
/** @typedef {(req: PolicyRequest) => unknown} SummonPolicy */
/** @typedef {"stays" | "gone" | "hostile"} ControlEnd */
/** @typedef {{partyId: string, actorId: string}} Member */
/** @typedef {{uuid: string, ownership?: Record<string, number>, summon?: SummonRecord | null, member?: Member | null}} PlanToken */
/** @typedef {{partyId: string, actorId: string, summon?: SummonRecord | null}} PlanHeld */
/** @typedef {{kind: "token" | "held", uuid?: string, partyId?: string, actorId?: string, lost: string | null, op: string, restore?: true, drop?: string[], disposition?: number, leave?: Member}} ControlStep */
/** @typedef {{delta?: {ownership?: Record<string, number>} | null, disposition?: number, [key: string]: unknown}} TokenData  a summoned token's plain data */

/** The actor flag naming the character a creature was summoned by (an actor uuid). */
export const SUMMON_FLAG = "summonedBy";

/** The actor flag the module's own summoning writes: `{sourceUuid, name, spellId, spellName, castId, at}`. */
export const SUMMON_RECORD_FLAG = "summon";

/**
 * The one switch that decides whether a summoning may name no spell. A request
 * whose summoner names a spell is never held to it; a request that names none
 * is refused `spellRequired` for a seat this answers false for. Every gate that
 * depends on the answer (the relay's check, the seat's own pre-check, the
 * bare Summon… prompt) reads it here and nowhere else. The answer is Foundry's
 * own grant of token creation (`User#can("TOKEN_CREATE")`), which a GM holds
 * by role and a Player holds only where the world's permission table or the
 * user's own grant says so; no role is read here.
 * @param {SummonUser|null|undefined} user
 * @returns {boolean} true for a user Foundry grants token creation
 */
export const bareSummonAllowed = (user) => user?.can?.("TOKEN_CREATE") === true;

/**
 * The registered policies, in registration order.
 * @type {Set<SummonPolicy>}
 */
const policies = new Set();

/**
 * Register a refusal policy a feature adds to `checkPlaceRequest` without lib
 * importing the feature. A policy is `({user, summoner, source,
 * count, spellId, spell, cast, positions, scene}) => string|null`: `cast` is
 * the request's `{castId, casterLevel, invocationLevel}` (a level the seat did
 * not state is null), `positions` the places chosen and `scene` the scene they
 * are on, the last two null wherever no place is chosen: the seat's own pre-check
 * and a join into a party, on the GM's client too. null (or anything that is not a
 * non-empty string) allows, a string is the refusal's reason id. It runs after
 * every built-in check, on the requesting seat and on the GM's client alike,
 * so it must answer from documents both can read, and synchronously: a
 * promise is not a string and allows. `source` is always the creature
 * document the request copies from. A policy that throws is logged and counts as an allow:
 * a broken feature never locks the summoner out.
 * @param {SummonPolicy} fn
 * @returns {() => boolean} unregisters it; true when it was registered
 */
export function registerSummonPolicy(fn) {
  if (typeof fn !== "function") throw new TypeError("registerSummonPolicy needs a function");
  policies.add(fn);
  return () => policies.delete(fn);
}

/**
 * The first refusal a registered policy gives, or null. A throwing policy is logged and skipped.
 * @param {PolicyRequest} req
 * @returns {string|null}
 */
function policyRefusal(req) {
  for (const fn of policies) {
    try {
      const reason = fn(req);
      if (typeof reason === "string" && reason) return reason;
    } catch (err) {
      console.error(`${MODULE_ID} | a summon policy threw and was treated as an allow`, err);
    }
  }
  return null;
}

/** The flag on the GM's world copy of a summoned creature: which source document it was copied from. */
export const SUMMON_COPY_FLAG = "summonCopy";

/**
 * The most creatures one request may place. A bound on what a relayed call
 * may ask the GM's client to create, not a figure from any rule.
 */
export const MAX_SUMMONS = 30;

/**
 * The actor types a summon may be made from (the system's monster and the module's animal).
 * @type {readonly string[]}
 */
export const SUMMON_SOURCE_TYPES = Object.freeze(["monster", `${MODULE_ID}.animal`]);

/**
 * Is this an actor type a summon may be made from?
 * @param {unknown} type
 * @returns {boolean}
 */
const isSourceType = (type) => typeof type === "string" && SUMMON_SOURCE_TYPES.includes(type);

/**
 * A stored or requested value as text, absent as "". A value that is not text keeps its string form.
 * @param {unknown} value
 * @returns {string}
 */
function textOf(value) {
  if (typeof value === "string") return value;
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- a flag or a payload may hold any value, and its string form is what the callers always read
  return String(value ?? "");
}

/** The actor type that may summon. */
export const SUMMONER_TYPE = "character";

/** The ownership level (`CONST.DOCUMENT_OWNERSHIP_LEVELS`) that is OWNER. */
const OWNER_LEVEL = 3;

/** Token display mode NONE (`CONST.TOKEN_DISPLAY_MODES.NONE`): nothing drawn beside the token. */
const DISPLAY_NONE = 0;

/**
 * The character a creature was summoned by, as the actor uuid its flag names, or null.
 * @param {SummonActor|null|undefined} actor
 * @returns {unknown}
 */
export const summonerOf = (actor) => actor?.getFlag?.(MODULE_ID, SUMMON_FLAG) ?? null;

/**
 * A cast record: an object with a `castId`, else null (a record with no cast is no record).
 * @param {unknown} value
 * @returns {SummonRecord|null}
 */
const asRecord = (value) => (isRecord(value) && value["castId"] ? value : null);

/**
 * The record the module's own summoning stamped on a creature, or null for a
 * creature bound by hand (which has a summoner and no record).
 * @param {SummonActor|null|undefined} actor
 * @returns {SummonRecord|null}
 */
export function summonRecordOf(actor) {
  return asRecord(actor?.getFlag?.(MODULE_ID, SUMMON_RECORD_FLAG));
}

/**
 * The module's flags in an unlinked token's delta, or null.
 * @param {unknown} tokenData
 * @returns {Record<string, unknown>|null}
 */
function deltaFlagsOf(tokenData) {
  if (!isRecord(tokenData) || tokenData["actorLink"]) return null;
  const delta = tokenData["delta"];
  const flags = isRecord(delta) ? delta["flags"] : null;
  const mine = isRecord(flags) ? flags[MODULE_ID] : null;
  return isRecord(mine) ? mine : null;
}

/**
 * The summoner and the record a summoned token's plain data carries, the same
 * two facts `summonerOf` and `summonRecordOf` read off a live actor. A stash a
 * party keeps for a summon is token data (`toObject()`), so the reader has no
 * actor to ask: the flags of an unlinked token live in its `delta`. A linked
 * token, a token that matches its actor (`delta: null`) and anything that is
 * not an object read as neither, and a record with no `castId` is no record,
 * as in `summonRecordOf`.
 * @param {unknown} tokenData  a token's plain data
 * @returns {{summonedBy: string|null, summon: SummonRecord|null}}
 */
export function summonOfData(tokenData) {
  const flags = deltaFlagsOf(tokenData);
  const by = flags?.[SUMMON_FLAG];
  return {
    summonedBy: typeof by === "string" && by ? by : null,
    summon: asRecord(flags?.[SUMMON_RECORD_FLAG]),
  };
}

/**
 * Does this record name a document read as an actor?
 * @param {Record<string, unknown>} subject
 * @returns {subject is Record<string, unknown> & SummonActor}
 */
const isActorDocument = (subject) => subject["documentName"] === "Actor";

/**
 * Does this subject carry a `toObject` function (a token document)?
 * @param {Record<string, unknown>} subject
 * @returns {subject is {toObject(): unknown}}
 */
const hasToObject = (subject) => typeof subject["toObject"] === "function";

/**
 * The record a subject of any held shape carries, as `isTemporaryAlly` reads it.
 * @param {Record<string, unknown>} subject
 * @returns {unknown}
 */
function temporaryRecordOf(subject) {
  if ("summon" in subject) return subject["summon"];
  if ("tokenData" in subject) return summonOfData(subject["tokenData"]).summon;
  if (isActorDocument(subject)) return summonRecordOf(subject);
  return summonOfData(hasToObject(subject) ? subject.toObject() : subject).summon;
}

/**
 * Is this body a temporary ally, as far as the module can tell from its own
 * records? The one place that answer is given: a creature a cast made carries
 * the cast's record (`summonRecordOf`), whichever summon format made it and
 * wherever it stands. Every other body in a party (a person, a hired or charmed
 * creature, a guest, a company, a creature bound by hand) carries no record
 * saying it is temporary, so it is not one here. A later source of temporary
 * allies is added to this function.
 *
 * The subject is read in the shape it is held in: a roster row (`summon`), a
 * party's stored member (its `tokenData`, which a deployed member keeps from
 * before it was deployed), an actor (`documentName` "Actor"), or a token
 * document or its plain data.
 * @param {unknown} subject
 * @returns {boolean}
 */
export function isTemporaryAlly(subject) {
  if (!isRecord(subject)) return false;
  return asRecord(temporaryRecordOf(subject)) !== null;
}

/**
 * The flags a summoned token's delta carries: the summoner and the record.
 * @param {string} summonerUuid
 * @param {{sourceUuid: string, name?: string, spellId?: string, spellName?: string, castId: string, at: number}} record
 *   `spellName` is kept beside `spellId` so a cast reads by the spell's name
 *   after the spell item is gone
 */
export function summonFlags(summonerUuid, { sourceUuid, name = "", spellId = "", spellName = "", castId, at }) {
  /** @type {{sourceUuid: string, name: string, castId: string, at: number, spellId?: string, spellName?: string}} */
  const summon = { sourceUuid, name, castId, at };
  if (spellId) {
    summon.spellId = spellId;
    if (spellName) summon.spellName = spellName;
  }
  return { [MODULE_ID]: { [SUMMON_FLAG]: summonerUuid, [SUMMON_RECORD_FLAG]: summon } };
}

/**
 * A cast id as a request may name it: short, alphanumeric. Anything else is the GM's to mint.
 * @param {unknown} id
 * @returns {id is string}
 */
export const validCastId = (id) => typeof id === "string" && /^[A-Za-z0-9]{1,32}$/u.test(id);

/**
 * The token data a placement preview is drawn from: the creature's own look
 * (picture, size, shape, disposition) and nothing that acts — no light, sight,
 * flags, bars or name. The preview stands on the summoner's own actor, since
 * core's placement refuses a preview the seat does not own.
 * @param {object|null|undefined} prototype  the creature's prototype token, as plain data
 * @param {string} summonerActorId  the summoner's actor id
 * @returns {Record<string, unknown>}
 */
export function previewTokenData(prototype, summonerActorId) {
  /** @type {unknown} */
  const parsed = prototype ? JSON.parse(JSON.stringify(prototype)) : {};
  /** @type {Record<string, unknown>} */
  const proto = isRecord(parsed) ? parsed : {};
  /** @type {Record<string, unknown>} */
  const data = {
    name: textOf(proto["name"]),
    actorId: summonerActorId,
    actorLink: false,
    hidden: false,
    displayName: DISPLAY_NONE,
    displayBars: DISPLAY_NONE,
    x: 0,
    y: 0,
  };
  for (const key of ["texture", "width", "height", "shape", "alpha", "disposition", "ring"]) {
    if (proto[key] !== undefined) data[key] = proto[key];
  }
  return data;
}

/** @typedef {{x?: unknown, y?: unknown, elevation?: unknown, rotation?: unknown, level?: unknown}} PlacedSource */
/** @typedef {PlacedSource & {_source?: PlacedSource}} PlacedToken */
/** @typedef {{x: number, y: number, elevation?: number, rotation?: number, level?: string}} PlacedPosition */

/**
 * The positions a finished placement chose, as the plain records the relay
 * carries. A placement the user cut short yields fewer than were asked for.
 * @param {Iterable<PlacedToken>|null|undefined} documents  the placed preview tokens
 * @returns {PlacedPosition[]}
 */
export function placedPositions(documents) {
  return Array.from(documents ?? [], (d) => {
    const s = d._source ?? d;
    /** @type {PlacedPosition} */
    const out = { x: Number(s.x), y: Number(s.y) };
    if (Number.isFinite(Number(s.elevation))) out.elevation = Number(s.elevation);
    if (Number.isFinite(Number(s.rotation))) out.rotation = Number(s.rotation);
    if (typeof s.level === "string" && s.level) out.level = s.level;
    return out;
  });
}

/**
 * Who owns the summons of a character: every user with OWNER over it other
 * than a GM. Returned as the ownership map a token delta carries.
 * @param {Record<string, number>|undefined} ownership  the summoner's `ownership` map (user id → level)
 * @param {Iterable<string>} [also]  user ids to add (the requester)
 * @param {(id: string) => boolean} [isGM]  whether a user id is a GM seat
 * @returns {Record<string, number>}
 */
export function summonOwnership(ownership, also = [], isGM = () => false) {
  const out = ownerGrant(ownership, isGM);
  for (const id of also) if (id && !isGM(id)) out[id] = OWNER_LEVEL;
  return out;
}

/**
 * The inverse of `summonOwnership`: the user ids a summons' delta stops naming
 * when its control ends, every entry but the map's `default`. The caller sets
 * each to NONE: an update merges objects, so an empty map would remove
 * nothing, and a forced deletion cannot lower a level the world copy grants.
 * @param {Record<string, number>|null|undefined} ownership  a summons' token delta `ownership` map
 * @returns {string[]} user ids
 */
export const ownershipDrop = (ownership) => Object.keys(ownership ?? {}).filter((id) => id !== "default");

/** The token disposition a summons turns to when it turns hostile (`CONST.TOKEN_DISPOSITIONS.HOSTILE`). */
export const HOSTILE_DISPOSITION = -1;

/**
 * The outcome a row's `controlEnd` names: a member of `CONTROL_ENDS`, else
 * `stays`. A blank key, an unknown word and a summons with no row all read as
 * the creatures staying.
 * @param {unknown} value
 * @returns {ControlEnd}
 */
export const controlEndOf = (value) => (isControlEnd(value) ? value : "stays");

/**
 * Is this a key of `CONTROL_ENDS`?
 * @param {unknown} value
 * @returns {value is ControlEnd}
 */
function isControlEnd(value) {
  return typeof value === "string" && Object.hasOwn(CONTROL_ENDS, value);
}

/**
 * The outcome a Judge sets by hand to put a cast's creatures back under
 * control. It is no member of `CONTROL_ENDS`, which is the vocabulary of a spell
 * row's `controlEnd` and so of what a control end can be; `controlEndOf` reads it
 * as `stays`, and only `controlEndPlan` and `stashAfterControlEnd` know it.
 */
export const UNDER_CONTROL = "control";

/** The outcomes a Judge may set on one cast by hand, in the order a select lists them: back under control, then each end. */
export const CONTROL_PICKS = Object.freeze([UNDER_CONTROL, ...Object.keys(CONTROL_ENDS)]);

/**
 * Did this cast record's creature turn hostile, and so lose its owners and its look (`controlEndPlan`)?
 * @param {SummonRecord|null|undefined} summon
 * @returns {boolean}
 */
const turnedHostile = (summon) => summon?.lost === "hostile";

/**
 * What ending a cast's control does, creature by creature, as a list of steps
 * the GM's client carries out. Every step carries `lost`, the outcome every
 * creature is stamped with (a non-GM's dismissal is refused on a `hostile` one).
 * The creatures are the ones the caller read off the cast's own records, and
 * nothing here names a creature by anything else.
 * - `stays`: each token is stamped (`op: "stamp"`);
 * - `gone`: a token is deleted (`op: "delete"`), or released through the roster
 *   where it is a deployed party member (`op: "release"`), and a stashed
 *   creature is released; with no `release` to call, a stashed creature is
 *   `unapplied`;
 * - `hostile`: a token drops its owners (`drop`) and turns to
 *   `HOSTILE_DISPOSITION` (`op: "hostile"`); a stashed creature is amended
 *   through the roster (`stashAfterControlEnd`) and takes the same op, with
 *   nothing more on its step, since the stash is rewritten whole. A temporary
 *   ally (`isTemporaryAlly`) also leaves its party where the roster has an
 *   `ejectSummons` to call: a deployed member's step carries `leave` (its row
 *   goes, its token stays), and a stashed one takes `op: "eject"` (amended, then
 *   stood on the party's scene as a token) in place of `hostile`. With no
 *   `ejectSummons` it is amended and stays a member.
 * A stashed creature that stays takes `op: "stamp"` the same way. With no
 * `amend` to call, a stashed creature that stays or turns hostile is
 * `unapplied`.
 * - `UNDER_CONTROL`, a Judge's hand on a cast whose control ended: each token,
 *   deployed members included, and each stashed creature takes `op: "control"`
 *   with `lost` null, which clears the stamp and puts nothing on a party roster
 *   and releases nothing. A token whose record reads hostile (`restore: true`,
 *   also on a `stays` stamp) is given back the owners a summons grants and its
 *   creature's own disposition; a stash decides that on its own record when it
 *   is amended (`stashAfterControlEnd`).
 * @param {object} o
 * @param {string} [o.outcome]  a `CONTROL_ENDS` key or `UNDER_CONTROL`, anything else reads `stays`
 * @param {PlanToken[]} [o.tokens]  the cast's scene tokens, `member` set where the roster answers for the token and `summon` the cast record the token carries
 * @param {PlanHeld[]} [o.held]  the cast's stashed creatures, `summon` the cast record each carries
 * @param {boolean} [o.canRelease]  whether the roster service has a `release`
 * @param {boolean} [o.canAmend]  whether the roster service has an `amendSummons`
 * @param {boolean} [o.canEject]  whether the roster service has an `ejectSummons`
 * @returns {{outcome: string, steps: ControlStep[]}}
 */
export function controlEndPlan({ outcome, tokens = [], held = [], canRelease = true, canAmend = true, canEject = false } = {}) {
  const back = outcome === UNDER_CONTROL;
  const end = back ? UNDER_CONTROL : controlEndOf(outcome);
  const caps = { canRelease, canAmend, canEject };
  const steps = [
    ...tokens.map((t) => tokenStep(t, end, back, canEject)),
    ...held.map((h) => heldStep(h, end, back, caps)),
  ];
  return { outcome: end, steps };
}

/**
 * The step for one scene token (`controlEndPlan`).
 * @param {PlanToken} t
 * @param {ControlEnd|"control"} end
 * @param {boolean} back  whether a Judge's hand puts the cast back under control
 * @param {boolean} canEject
 * @returns {ControlStep}
 */
function tokenStep(t, end, back, canEject) {
  /** @type {{kind: "token", uuid: string, lost: string|null}} */
  const step = { kind: "token", uuid: t.uuid, lost: back ? null : end };
  const restore = turnedHostile(t.summon) ? { restore: /** @type {const} */ (true) } : {};
  const member = t.member;
  if (back) return { ...step, op: "control", ...restore };
  if (end === "gone") {
    if (member?.partyId && member.actorId) return { ...step, op: "release", partyId: member.partyId, actorId: member.actorId };
    return { ...step, op: "delete" };
  }
  if (end === "hostile") {
    const leave = canEject && member?.partyId && member.actorId && isTemporaryAlly(t) ? { leave: { partyId: member.partyId, actorId: member.actorId } } : {};
    return { ...step, op: "hostile", drop: ownershipDrop(t.ownership), disposition: HOSTILE_DISPOSITION, ...leave };
  }
  return { ...step, op: "stamp", ...restore };
}

/**
 * The step for one stashed creature (`controlEndPlan`).
 * @param {PlanHeld} h
 * @param {ControlEnd|"control"} end
 * @param {boolean} back
 * @param {{canRelease: boolean, canAmend: boolean, canEject: boolean}} caps  what the roster service can do
 * @returns {ControlStep}
 */
function heldStep(h, end, back, { canRelease, canAmend, canEject }) {
  const step = { kind: /** @type {const} */ ("held"), partyId: h.partyId, actorId: h.actorId, lost: back ? null : end };
  if (end === "gone") return { ...step, op: canRelease ? "release" : "unapplied" };
  if (end === "hostile" && canEject && isTemporaryAlly(h)) return { ...step, op: "eject" };
  return { ...step, op: canAmend ? amendOp(end) : "unapplied" };
}

/**
 * The op an amended stash takes for an outcome.
 * @param {ControlEnd|"control"} end
 * @returns {string}
 */
function amendOp(end) {
  if (end === UNDER_CONTROL) return "control";
  return end === "hostile" ? "hostile" : "stamp";
}

/**
 * A deep copy of plain data, through JSON.
 * @template T
 * @param {T} value
 * @returns {T}
 */
function jsonCopy(value) {
  /** @type {unknown} */
  const copy = JSON.parse(JSON.stringify(value));
  return /** @type {T} */ (copy);
}

/**
 * A stashed summon's token data after its control ends: a copy carrying the
 * `lost` stamp in its summon record, and, for `hostile`, every owner but the
 * map's `default` set to NONE and the disposition turned to
 * `HOSTILE_DISPOSITION`, which is what the deployed token's write does. Pure:
 * the argument is never mutated. Null for data that carries no summon record
 * (`summonOfData`) and for an outcome that is none of `stays`, `hostile` and
 * `UNDER_CONTROL`, so an edit built on it writes nothing there.
 *
 * `UNDER_CONTROL` clears the stamp. A stash whose record reads hostile is, for
 * `stays` and `UNDER_CONTROL` alike, given back what hostile took: each owner in
 * `back.ownership` (user id to level, the map `summonOwnership` answers) and
 * `back.disposition` where it is a number. A stash that was never hostile keeps
 * its owners and its look, and with no `back` nothing is given back.
 * @param {TokenData} data  a party stash's token data
 * @param {string} end  `stays`, `hostile` or `UNDER_CONTROL`; any other word returns null
 * @param {{ownership?: Record<string, number>, disposition?: number|null}|null} [back]  what a hostile stash is given back
 * @returns {TokenData|null}
 */
export function stashAfterControlEnd(data, end, back = {}) {
  if ((end !== "stays" && end !== "hostile" && end !== UNDER_CONTROL) || !summonOfData(data).summon) return null;
  const out = jsonCopy(data);
  const record = summonOfData(out).summon;
  const delta = out.delta;
  if (!record || !delta) return null;
  const wasHostile = turnedHostile(record);
  if (end === UNDER_CONTROL) delete record.lost;
  else record.lost = end;
  if (end === "hostile") {
    const ownership = delta.ownership ?? {};
    for (const id of ownershipDrop(ownership)) ownership[id] = 0;
    out.disposition = HOSTILE_DISPOSITION;
  } else if (wasHostile) {
    if (back?.ownership && Object.keys(back.ownership).length) delta.ownership = { ...delta.ownership, ...back.ownership };
    if (typeof back?.disposition === "number" && Number.isFinite(back.disposition)) out.disposition = back.disposition;
  }
  return out;
}

/**
 * Is a request's count one the relay will act on?
 * @param {unknown} count
 * @returns {count is number}
 */
export const validCount = (count) => typeof count === "number" && Number.isInteger(count) && count >= 1 && count <= MAX_SUMMONS;

/**
 * Is the point finite, and inside the scene's rectangle when it states one?
 * @param {unknown} p
 * @param {Rect|null} rect
 * @returns {boolean}
 */
function positionValid(p, rect) {
  if (!isRecord(p)) return false;
  const { x, y } = p;
  if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) return false;
  if (!rect) return true;
  return x >= rect.x && y >= rect.y && x <= rect.x + rect.width && y <= rect.y + rect.height;
}

/**
 * Does this user own the document? A GM does.
 * @param {SummonUser|null|undefined} user
 * @param {Permitted|null|undefined} doc
 * @returns {boolean}
 */
function owns(user, doc) {
  if (!user) return false;
  if (user.isGM) return true;
  return Boolean(doc?.testUserPermission?.(user, "OWNER"));
}

/**
 * Is the scene one this user can be looking at?
 * @param {SceneLike|null|undefined} scene
 * @param {SummonUser|null|undefined} user
 * @returns {scene is SceneLike}
 */
export function sceneViewable(scene, user) {
  if (!scene || !user) return false;
  if (user.isGM || scene.active || user.viewedScene === scene.id) return true;
  return Boolean(scene.testUserPermission?.(user, "LIMITED"));
}

/**
 * Can this user read the document the creature is copied from? A document in
 * a compendium is read through the pack's own permission.
 * @param {SummonSource|null|undefined} source
 * @param {SummonUser|null|undefined} user
 * @returns {boolean}
 */
export function sourceReadable(source, user) {
  if (!source || !user) return false;
  if (user.isGM) return true;
  return Boolean((source.compendium ?? source).testUserPermission?.(user, "OBSERVER"));
}

/**
 * @typedef {object} PlaceRequest
 * @property {SummonUser|null} [user]  the requesting user (`isGM`, `id`, `viewedScene`)
 * @property {SummonActor|null} [summoner]  the character actor
 * @property {SummonSource|null} [source]  the creature document to copy; none is `badSource`, and so is a document of
 *   another type. The requesting user must observe it (`unreadable`), a Judge always does; a spell naming the
 *   creature grants nothing
 * @property {SceneLike|null} [scene]  the scene to place on
 * @property {unknown} [count]
 * @property {unknown} [positions]  the places chosen, `Point[]`; omitted where no place is chosen: the seat only asking whether it may, and a join into a party
 * @property {string} [spellId]  the summoner's spell item the cast is made from; empty is a bare
 *   summoning, which only a seat `bareSummonAllowed` answers true for may make (`spellRequired`)
 * @property {CastStated|null} [cast]  the cast the request belongs to, handed to every policy as it
 *   stands (levels not finite numbers read null)
 */

/**
 * Authorize a request to place summons, in the order a refusal is most
 * informative: the sender must own the summoner before anything else about the
 * request is weighed. Pure over duck-typed documents; the relay and the
 * requesting seat both run it, so a refusal reads the same on either side.
 * @param {PlaceRequest} [req]
 * @returns {{ok: true}|{ok: false, reason: string}}
 */
export function checkPlaceRequest(req = {}) {
  const { user, summoner, count } = req;
  if (!user) return { ok: false, reason: "noUser" };
  if (summoner?.type !== SUMMONER_TYPE) return { ok: false, reason: "notSummoner" };
  if (!owns(user, summoner)) return { ok: false, reason: "notOwner" };
  if (!validCount(count)) return { ok: false, reason: "badCount" };
  return checkPlaceTarget(user, summoner, count, req);
}

/**
 * The checks of `checkPlaceRequest` that follow the sender, the summoner and the count.
 * @param {SummonUser} user
 * @param {SummonActor} summoner
 * @param {number} count
 * @param {PlaceRequest} req
 * @returns {{ok: true}|{ok: false, reason: string}}
 */
function checkPlaceTarget(user, summoner, count, { source, scene = null, positions = null, spellId = "", cast = null }) {
  const spell = spellId ? (summoner.items?.get?.(spellId) ?? null) : null;
  if (!source || !isSourceType(source.type)) return { ok: false, reason: "badSource" };
  const refused = sourceRefusal(user, source, spellId, spell);
  if (refused) return { ok: false, reason: refused };
  /** @type {Point[]|null} */
  let places = null;
  if (positions) {
    if (!sceneViewable(scene, user)) return { ok: false, reason: "badScene" };
    if (!positionsValid(positions, count, scene.dimensions?.rect ?? null)) return { ok: false, reason: "badPositions" };
    places = positions;
  }
  const refusal = policyRefusal({
    user,
    summoner,
    source,
    count,
    spellId,
    spell,
    cast: policyCastOf(cast),
    positions: places,
    scene: places ? scene : null,
  });
  if (refusal) return { ok: false, reason: refusal };
  return { ok: true };
}

/**
 * The refusal reason the source and the spell earn, or null.
 * @param {SummonUser} user
 * @param {SummonSource} source
 * @param {string} spellId
 * @param {SpellItem|null} spell
 * @returns {string|null}
 */
function sourceRefusal(user, source, spellId, spell) {
  if (!sourceReadable(source, user)) return "unreadable";
  if (spellId && spell?.type !== "spell") return "badSpell";
  if (!spellId && !bareSummonAllowed(user)) return "spellRequired";
  return null;
}

/**
 * Are the places exactly `count` points, each finite and inside the rectangle?
 * @param {unknown} positions
 * @param {number} count
 * @param {Rect|null} rect
 * @returns {positions is Point[]}
 */
function positionsValid(positions, count, rect) {
  return Array.isArray(positions) && positions.length === count && positions.every((p) => positionValid(p, rect));
}

/**
 * The cast as a policy reads it: the levels only where finite numbers.
 * @param {CastStated|null} cast
 * @returns {PolicyCast|null}
 */
function policyCastOf(cast) {
  if (!cast) return null;
  return { castId: cast.castId ?? null, casterLevel: finiteOrNull(cast.casterLevel), invocationLevel: finiteOrNull(cast.invocationLevel) };
}

/**
 * A figure as a request may carry it: a finite number, else null.
 * @param {unknown} n
 * @returns {number|null}
 */
const finiteOrNull = (n) => (typeof n === "number" && Number.isFinite(n) ? n : null);

/**
 * The cast a placement request belongs to, as the GM's client reads it: the
 * cast id only when well formed (else the caller's `fallbackId`), and the two
 * levels the seat stated only when finite numbers. The levels are the seat's
 * word; nothing here can recompute a level a hand set.
 * @param {CastStated|null|undefined} cast
 * @param {string} fallbackId  the id minted where the request names none that is well formed
 * @returns {{castId: string, casterLevel: number|null, invocationLevel: number|null}}
 */
export function normalizeCast(cast, fallbackId) {
  return {
    castId: validCastId(cast?.castId) ? cast.castId : fallbackId,
    casterLevel: finiteOrNull(cast?.casterLevel),
    invocationLevel: finiteOrNull(cast?.invocationLevel),
  };
}

/** The farthest the measure may exceed a range before a point is out: a float's slack, not a rule's figure. */
const RANGE_SLACK = 1e-6;

/**
 * The range a request states, as a limit in feet: a finite non-negative number,
 * else null. `null`, a blank, a string and a non-finite figure all state none,
 * and a range that states none is not measured.
 * @param {unknown} rangeFeet
 * @returns {number|null}
 */
export const rangeLimitOf = (rangeFeet) => (typeof rangeFeet === "number" && Number.isFinite(rangeFeet) && rangeFeet >= 0 ? rangeFeet : null);

/**
 * Hold a set of places to the range a cast states: each place is measured from
 * the centre of the caster's token, as it was stored and with no creature size
 * added, and one beyond `rangeFeet` refuses the placement. A `calling` (the
 * creature is called from where it already is, so the place is not the
 * caster's to bound) and a range that states none are exempt, and so is a
 * place the grid cannot measure.
 * @param {object} o
 * @param {Point[]|null|undefined} o.positions
 * @param {Point|null} o.from  the centre of the caster's token, null where none is on the scene
 * @param {unknown} o.rangeFeet  a request's figure, read by `rangeLimitOf`
 * @param {unknown} [o.calling]
 * @param {(from: Point, to: Point) => number|null|undefined} o.measure  feet between two points, null where unmeasurable
 * @returns {{ok: true}|{ok: false, reason: "noCaster"|"outOfRange"}}
 */
export function checkPlacementRange({ positions, from, rangeFeet, calling = false, measure }) {
  const limit = rangeLimitOf(rangeFeet);
  if (calling === true || limit === null) return { ok: true };
  if (!from) return { ok: false, reason: "noCaster" };
  for (const point of positions ?? []) {
    const gap = measure(from, point);
    if (gap !== null && gap !== undefined && gap > limit + RANGE_SLACK) return { ok: false, reason: "outOfRange" };
  }
  return { ok: true };
}

/**
 * Does a summon named by its two facts belong to this summoner by the module's
 * own summoning? The one test both a token and a held member are held to.
 * @param {SummonActor} summoner
 * @param {unknown} summonedBy
 * @param {SummonRecord|null} record
 * @returns {boolean}
 */
const madeFor = (summoner, summonedBy, record) => Boolean(summonedBy) && summonedBy === summoner.uuid && Boolean(record);

/**
 * Authorize a request to dismiss summons: the sender must own the summoner,
 * and only a summon the module's own summoning made for THIS summoner goes. A
 * token bound by hand, or summoned by someone else, is refused and left alone.
 * A summon riding in a party token is named by its roster row (`held`:
 * `{partyId, actorId, summonedBy, summon}`, read from the `party-roster`
 * service, never from the request) and is held to the same test. A creature
 * whose control ended and left it hostile (its record carries `lost:
 * "hostile"`, `controlEndPlan`) is a Judge's to dismiss: a seat that is no GM
 * and names only such creatures is refused `controlLost`, and one that names
 * others too has those left out and counted refused. A creature that stayed
 * is dismissed like any other.
 * @template {{actor?: SummonActor|null}} T
 * @template {{summonedBy?: unknown, summon?: unknown}} R
 * @param {{user?: SummonUser|null, summoner?: SummonActor|null, tokens?: (T|null)[], held?: (R|null)[]}} [req]
 *   `tokens` are the token documents named, `held` the roster rows of the held summons named
 * @returns {{ok: false, reason: string}|{ok: true, tokens: T[], held: R[], refused: number}}
 */
export function checkDismissRequest({ user, summoner, tokens, held } = {}) {
  if (!user) return { ok: false, reason: "noUser" };
  if (summoner?.type !== SUMMONER_TYPE) return { ok: false, reason: "notSummoner" };
  if (!owns(user, summoner)) return { ok: false, reason: "notOwner" };
  const byToken = sortDismissals(tokens ?? [], user, summoner, (t) => [summonerOf(t.actor), summonRecordOf(t.actor)]);
  const byRow = sortDismissals(held ?? [], user, summoner, (row) => [row.summonedBy, asRecord(row.summon)]);
  const lost = byToken.lost + byRow.lost;
  if (lost && !byToken.mine.length && !byRow.mine.length) return { ok: false, reason: "controlLost" };
  return { ok: true, tokens: byToken.mine, held: byRow.mine, refused: byToken.refused + byRow.refused + lost };
}

/**
 * Sort dismissal candidates into those that go and the counts refused and lost.
 * @template X
 * @param {(X|null)[]} items
 * @param {SummonUser} user
 * @param {SummonActor} summoner
 * @param {(item: X) => [unknown, SummonRecord|null]} factsOf  an item's summoner uuid and cast record
 * @returns {{mine: X[], refused: number, lost: number}}
 */
function sortDismissals(items, user, summoner, factsOf) {
  /** @type {X[]} */
  const mine = [];
  let refused = 0;
  let lost = 0;
  for (const item of items) {
    const verdict = item ? dismissVerdict(user, summoner, ...factsOf(item)) : "refused";
    if (verdict === "mine" && item) mine.push(item);
    else if (verdict === "lost") lost++;
    else if (verdict === "refused") refused++;
  }
  return { mine, refused, lost };
}

/**
 * How a dismissal treats one summon: `refused` where the summoner's own summoning did not make it,
 * `lost` where its control ended hostile and the user is no GM, else `mine`.
 * @param {SummonUser} user
 * @param {SummonActor} summoner
 * @param {unknown} summonedBy
 * @param {SummonRecord|null} record
 * @returns {"refused"|"lost"|"mine"}
 */
function dismissVerdict(user, summoner, summonedBy, record) {
  if (!madeFor(summoner, summonedBy, record)) return "refused";
  return record?.lost === "hostile" && !user.isGM ? "lost" : "mine";
}

/**
 * @template E
 * @typedef {{castId: string, name: string, sourceUuid: string, spellId: string, spellName: string, at: number, entries: E[]}} Cast
 */

/**
 * Group summons by the cast that made them. Entries the module's own
 * summoning did not make (no record) are returned apart as `loose`.
 * @template {{record?: SummonRecord|null}} E
 * @param {(E|null|undefined)[]|null|undefined} entries  anything carrying a `record`
 * @returns {{casts: Cast<E>[], loose: (E|null|undefined)[]}}
 */
export function groupByCast(entries) {
  /** @type {Map<unknown, Cast<E>>} */
  const byId = new Map();
  /** @type {(E|null|undefined)[]} */
  const loose = [];
  for (const entry of entries ?? []) {
    const r = entry?.record;
    if (!entry || !r?.castId) {
      loose.push(entry);
      continue;
    }
    let cast = byId.get(r.castId);
    if (!cast) {
      cast = { castId: textOf(r.castId), name: textOf(r.name), sourceUuid: textOf(r.sourceUuid), spellId: textOf(r.spellId), spellName: textOf(r.spellName), at: Number(r.at) || 0, entries: [] };
      byId.set(r.castId, cast);
    }
    cast.entries.push(entry);
  }
  return { casts: [...byId.values()].sort((a, b) => a.at - b.at), loose };
}

/** @typedef {{get(id: string): {name?: string}|null|undefined}} SpellMap */
/** @typedef {SpellMap|Record<string, {name?: string}|undefined>} SpellLookup */

/**
 * Is the lookup a map answering `get`, rather than a record keyed by item id?
 * @param {SpellLookup} lookup
 * @returns {lookup is SpellMap}
 */
const isSpellMap = (lookup) => typeof Reflect.get(lookup, "get") === "function";

/**
 * The spell a lookup holds for an item id, or null.
 * @param {SpellLookup|null|undefined} lookup
 * @param {string} id
 * @returns {{name?: string}|null}
 */
function spellFrom(lookup, id) {
  if (!lookup) return null;
  return (isSpellMap(lookup) ? lookup.get(id) : lookup[id]) ?? null;
}

/**
 * Group a character's summons by the spell that called them, then by cast.
 * Three destinations, each a different command in the party cell:
 * - `casts`: a record whose `spellId` still resolves to a spell, one entry per
 *   cast (oldest first), carrying the spell's CURRENT name (the record's
 *   `spellName` when the lookup gives none);
 * - `loose`: a record with no spell that resolves (a bare GM summoning, or a
 *   spell since deleted), left as plain entries so a caller can still group
 *   them with `groupByCast` and dismiss them;
 * - `bound`: an entry with no record at all (bound by hand), which only
 *   Release acts on.
 * @template {{record?: SummonRecord|null}} E
 * @param {(E|null|undefined)[]|null|undefined} entries  anything carrying a `record`
 * @param {SpellLookup|null|undefined} spellsById  the summoner's spells by item id
 * @returns {{casts: {spellId: string, spellName: string, castId: string, tokens: E[]}[], loose: E[], bound: E[]}}
 */
export function groupBySpell(entries, spellsById) {
  const spellOf = (/** @type {string} */ id) => spellFrom(spellsById, id);
  const grouped = groupByCast(entries);
  /** @type {{casts: {spellId: string, spellName: string, castId: string, tokens: E[]}[], loose: E[], bound: E[]}} */
  const out = { casts: [], loose: [], bound: grouped.loose.filter((e) => e !== null && e !== undefined) };
  const { casts } = grouped;
  for (const cast of casts) {
    const spell = cast.spellId ? spellOf(cast.spellId) : null;
    if (!spell) {
      out.loose.push(...cast.entries);
      continue;
    }
    out.casts.push({ spellId: cast.spellId, spellName: spell.name ?? cast.spellName, castId: cast.castId, tokens: cast.entries });
  }
  return out;
}

/**
 * A creature ref as the request carries it: trimmed, a leading `uuid:` dropped.
 * @param {unknown} ref
 * @returns {string}
 */
export const normalizeRef = (ref) => textOf(ref).trim().replace(/^uuid:/u, "");

/**
 * Does a ref read as an id the GM's client can resolve (a document uuid or an
 * importer cookbook id, both dotted and with no space) rather than a printed
 * name? Only an id is worth passing through unresolved.
 * @param {unknown} ref
 * @returns {boolean}
 */
export const refLooksLikeId = (ref) => /^[^\s.]+(?:\.[^\s.]+)+$/u.test(normalizeRef(ref));

/**
 * The choices a spell's rows put in the creature prompt. Pure: `resolved` is
 * the seat's own answer for each row's ref, parallel to `rows`, a `{uuid,
 * name}` or null where the seat could not resolve it.
 * - a resolved row is offered by its creature's uuid and name;
 * - an unresolved row whose ref reads as an id is offered with the ref passed
 *   through untouched, which the placement resolves and weighs against the
 *   requesting user's own level on it, labelled by the row's
 *   own imported `name` (blank when it carries none, for the caller to label);
 * - an unresolved row whose ref is neither is dropped.
 * A creature offered twice is offered once.
 * @param {({ref?: unknown, name?: unknown, amount?: unknown}|null|undefined)[]|null|undefined} rows
 * @param {({uuid?: string, name?: unknown}|null|undefined)[]|null|undefined} resolved
 * @returns {Offer[]}
 */
export function offerRows(rows, resolved) {
  /** @type {Offer[]} */
  const out = [];
  (rows ?? []).forEach((row, i) => {
    const ref = textOf(row?.ref).trim();
    if (!row || !ref) return;
    const offer = offerOf(row, ref, resolved?.[i] ?? null);
    if (offer && !out.some((o) => o.value === offer.value)) out.push(offer);
  });
  return out;
}

/** @typedef {{value: string, name: string, amount: number, passed: boolean}} Offer */

/**
 * The offer one row makes: its resolved creature, else its ref passed through where it reads as an id, else none.
 * @param {{name?: unknown, amount?: unknown}} row
 * @param {string} ref  the row's trimmed ref
 * @param {{uuid?: string, name?: unknown}|null} doc  the seat's answer for the ref
 * @returns {Offer|null}
 */
function offerOf(row, ref, doc) {
  const amount = Number(row.amount) || 0;
  if (doc?.uuid) return { value: doc.uuid, name: textOf(doc.name), amount, passed: false };
  if (refLooksLikeId(ref)) return { value: ref, name: textOf(row.name).trim(), amount, passed: true };
  return null;
}

/**
 * The creatures a pack's index offers as a summon, by name. An index row is
 * `{uuid, name, type}`; a row of another type is not a creature to summon.
 * @param {Iterable<{uuid?: string, name?: unknown, type?: string}|null|undefined>|null|undefined} index
 * @returns {{uuid: string, name: string}[]}
 */
export function summonEntries(index) {
  /** @type {{uuid: string, name: string}[]} */
  const entries = [];
  for (const row of index ?? []) {
    if (row?.uuid && isSourceType(row.type)) entries.push({ uuid: row.uuid, name: textOf(row.name) });
  }
  return entries.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The compendium id a compendium document's uuid names (`Compendium.<scope>.<pack>.…`), or null for any other uuid.
 * @param {unknown} uuid
 * @returns {string|null}
 */
export const packIdOfUuid = (uuid) => /^Compendium\.(?<pack>[^.]+\.[^.]+)\./u.exec(textOf(uuid))?.groups?.["pack"] ?? null;

/**
 * Can this user open the creature? The test is Foundry's own and the one the
 * cast applies (`sourceReadable`): OBSERVER or better on the document, or on its
 * compendium where it is a pack document. A GM always can, whatever is handed in.
 * A compendium INDEX ENTRY carries a uuid and no permission test, so its pack is
 * read from the uuid (`packOf`, which the caller binds to the world's pack
 * registry) and the user's level on the pack answers. A missing document, or an
 * index entry with no `packOf`, opens for nobody but a GM.
 * @param {Openable|null|undefined} doc  a document, or an index entry `{uuid, …}`
 * @param {SummonUser|null|undefined} user  `{isGM, …}` with whatever Foundry's `testUserPermission` reads
 * @param {object} [o]
 * @param {(uuid: string) => Permitted|null} [o.packOf]  the compendium a uuid is in, as a pack with `testUserPermission`
 * @returns {boolean}
 */
export function creatureOpens(doc, user, { packOf = () => null } = {}) {
  if (!user) return false;
  if (user.isGM) return true;
  if (!doc) return false;
  if (doc.compendium || typeof doc.testUserPermission === "function") return sourceReadable(doc, user);
  return Boolean(packOf(doc.uuid ?? "")?.testUserPermission?.(user, "OBSERVER"));
}

/**
 * What a seat reads for a creature: its name where the seat can open it, else
 * the neutral label.
 * @param {{name: string, opens: boolean, neutral: string}} o
 * @returns {string}
 */
export const seatLabel = ({ name, opens, neutral }) => (opens ? name : neutral);
