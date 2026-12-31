/* global game, ui */
import { marchLength } from "./base-logic.mjs";
import { escape as esc, makeLoc } from "../lib/util.mjs";
import { formationSets, refuseAnswer } from "./rules.mjs";
import { addBlank, arrowDelta, autoArrange, getFormation, getFrontage, getMemberActor, getPartyScene, patchFormation, removeBlank, setHurried, swapCells, toggleRole } from "./formation-model.mjs";
import { addMember, removeMembers } from "./party-changes.mjs";
import { bringInRefusal, mayEditThrow, subgroupEditRefusal, subgroupMakeRefusal, subgroupPlaceRefusal, subgroupRemoveRefusal, takeOutRefusal } from "./membership.mjs";
import {
  SUBGROUP_MEMBERS_MAX, SUBGROUPS_MAX, cleanSubgroupName, dropSubgroup, makeSubgroup, orderSubgroups, placeInSubgroup,
  placeRole, renameSubgroup, subgroupOf, subgroupsOf, unplaceFromSubgroup,
} from "./subgroups.mjs";
import { hopRefusal, travelToPlace, announceHop } from "./poi.mjs";
import { nextHex, spendActivityHours } from "./journey.mjs";
import { closeDay } from "./day-close.mjs";
import { askNightRest } from "./rest-ask.mjs";
import { announce } from "./announce.mjs";
import { breakCamp, campRefusal, makeCamp } from "./camp.mjs";
import { mayEditKeyed } from "./edit-keys.mjs";
import { endDayArgs, pressWind } from "./sea-day.mjs";
import { pressFish } from "./fishing.mjs";
import { askForageDay, forageKeyActor, runForageDay } from "./forage-run.mjs";
import { readEdit, readEdits } from "../lib/throw-dialog.mjs";
import { runSearchHour, storedSearchAnswer } from "./search-run.mjs";
import { surveyHex, surveyorOf } from "./hex-stock-run.mjs";
import { ANCILLARY_ACTIVITIES, rollWeatherNow, setCampHeads, setDayConfirmed, TRAVEL_MODES } from "./travel.mjs";
import { DAY_KINDS, travelOf } from "./travel-state.mjs";
import { headPatchOf } from "./camp-head.mjs";
import { arrangeFastest, setGroupMovement, undoArrangement } from "./conveyance.mjs";
import { isMode as isMovementMode } from "../lib/movement-modes.mjs";
import { INDOOR_MODES } from "../lib/vocab.mjs";
import { partyPoint } from "./zones.mjs";
import { LIGHT_SOURCES, ROLES, ROLE_LABELS } from "./constants.mjs";
import { adjustSpell, removeLight, removeSpell } from "./turn-engine.mjs";
/**
 * The presses a seat that owns a party member may make on the party's own clock
 * and day, one entry per press. The Judge's seat runs an entry directly; any
 * other seat sends its name and arguments to the Judge's client, which runs the
 * SAME entry (`player-requests.mjs`, kind `partyPress`).
 *
 * An entry is `{ parse, actor?, modes, run }`:
 * - `parse(args, formation)` builds the entry's own argument object from the keys
 *   it names and nothing else, or answers null for arguments it refuses. Nothing
 *   a sender adds is read, so a payload carrying `judge` or `override` buys
 *   nothing.
 * - `actor(args, formation)`, present only where the press is a bearer's or a
 *   caster's own, names the member the sender must own; null refuses.
 * - `anyOwner`, true on a press that brings actors in, lets the relay pass a seat
 *   that owns no member: a seat that left out everything it owns must still be
 *   able to bring it back. The entry's `run` then tests ownership itself, per
 *   actor, since the relay's test is the only one a press without `actor` has.
 * - `modes` lists the travel modes the press is open in, one of `TRAVEL_MODES`
 *   or `"delve"`, so a press made against a mode the party has left is refused.
 * - `run(formation, args, { user })` does the work and answers
 *   `{ ok, refused?, said? }`. `said` is the declaration the relay announces after
 *   a write that happened; no `said` announces nothing.
 *
 * A run never reads `judge` and never passes `override`: a press from another
 * seat is blocked where a Judge's would be warned.
 */

const loc = makeLoc("ACKS-FORMATION");

/** Longest hex label a relayed press carries, in characters. */
const HEX_LABEL_MAX = 64;
/** Longest place-token id a relayed hop carries, in characters. */
const TOKEN_ID_MAX = 32;
/** Longest actor id, and most heads, a relayed night answer names. */
const ACTOR_ID_MAX = 32;
const HEADS_MAX = 64;

/**
 * A night answer's own arguments: the heads it is for and a patch of the
 * fields `camp-head.mjs` knows, or null for anything else.
 * @returns {{heads: string[], patch: object}|null}
 */
function parseCampHead(args) {
  if (!Array.isArray(args?.heads) || !args.heads.length || args.heads.length > HEADS_MAX) return null;
  if (args.heads.some((id) => !(typeof id === "string" && id && id.length <= ACTOR_ID_MAX))) return null;
  const patch = headPatchOf(args.patch);
  return patch ? { heads: [...new Set(args.heads)], patch } : null;
}

/**
 * What the day board's unspent hours are set aside for in the country: the kinds
 * foraged and whether anyone hunts, and whether such an hour is already spent.
 * @param {unknown} formation
 */
function countryHours(formation) {
  // `activities` is the day board's own field name; there is no `slots`. Only
  // the hours not yet spent are worked: a slot already done has had its throws.
  /** @type {{day: {activities: (string|null)[], done: unknown[]}}} */
  const { day } = travelOf(formation);
  const slots = new Set(day.activities.map((a, n) => (day.done[n] ? null : a)));
  const spent = day.activities.some((a, n) => (a === "forage" || a === "hunt") && Boolean(day.done[n]));
  return { kinds: slots.has("forage") ? ["food", "water", "firewood"] : [], hunting: slots.has("hunt"), spent };
}

/**
 * Whether this user may change one of the day's throws: a member's own by `mayEditThrow`, the party's by any member's owner.
 * @param {unknown} formation
 * @param {unknown} user
 * @returns {(key: string) => boolean}
 */
const mayEditForage = (formation, user) => (key) => {
  const id = forageKeyActor(key);
  return mayEditThrow(formation, user, id === "" ? null : id);
};

/**
 * The override board of the throws `workTheCountry` is about to make, on the seat that pressed.
 * With no hour to work it asks nothing, and the press says why.
 * @returns {Promise<import("../lib/throw-dialog.mjs").ThrowEdits|null>} null when the board was closed or saved
 */
export async function askTheCountry(formation, { thrower = null, event = null } = {}) {
  return askForageDay(formation, { ...countryHours(formation), thrower }, { event, may: mayEditForage(formation, game.user) });
}

/**
 * One argument of a press as it was sent.
 * @param {unknown} args
 * @param {string} key
 * @returns {unknown}
 */
const argOf = (args, key) => (args !== null && typeof args === "object" ? Reflect.get(args, key) : undefined);

/**
 * The change a seat typed to a throw it was not shown (`askUnseen`), where this user may make one.
 * @param {unknown} formation
 * @param {unknown} user
 * @param {unknown} args the press's arguments
 */
const unseenEdit = (formation, user, args) => (mayEditThrow(formation, user) ? readEdit({ by: argOf(args, "by") }) : null);

/**
 * Work the country: roll whatever hours the day board set aside for foraging
 * and hunting, put what is found into the foragers' own packs and mark those
 * hours spent. Answers `{ ok: false, refused: "noHours" }` with none set aside,
 * `"worked"` when each such hour is already spent, and `"quiet"` when nothing
 * was rolled (no one to work it), which says nothing. `thrower` is the actor id
 * of the member picked to throw the party's water (`runForageDay`), and `edits`
 * the figures changed before the throws (`askTheCountry`).
 * @returns {Promise<{ok: boolean, refused?: string}>}
 */
export async function workTheCountry(formation, { thrower = null, edits = {} } = {}) {
  const { kinds, hunting, spent } = countryHours(formation);
  if (!kinds.length && !hunting) return { ok: false, refused: spent ? "worked" : "noHours" };
  const results = await runForageDay(formation, { kinds, hunting, thrower, edits });
  if (!results) return { ok: false, refused: "quiet" };
  await spendActivityHours(formation.id, ["hunt", "forage"], { all: true });
  return { ok: true };
}

/** The directions a blank cell is moved in, as the sheet's arrows name them. */
const BLANK_DIRECTIONS = Object.freeze(["up", "down", "left", "right"]);

/** A grid position a press names: a whole number, never a numeric string. */
const isCell = (value) => Number.isInteger(value) && value >= 0;

/* -------------------------------------------- */
/*  The party's groups (`subgroups.mjs`)         */
/* -------------------------------------------- */

/** A group or actor id a relayed press names: a short string, never an object. */
const idArg = (value) => (typeof value === "string" && value && value.length <= ACTOR_ID_MAX ? value : null);

/** A place in a group's list a press names: absent, or a whole number. */
const indexArg = (value) => (value === undefined || value === null ? null : isCell(value) ? value : undefined);

/**
 * A group press: `parse` reads the arguments it names, and `run` is wrapped so
 * it reads them again, because the Judge's seat reaches `run` without `parse`.
 * Every group press is open in every mode, and none can name a `judge` or an
 * `override`. `anyOwner` marks a press the relay lets pass a seat that owns no
 * member (see the entry shape above); its `run` must test each actor itself.
 */
function groupPress(parse, run, { anyOwner = false } = {}) {
  return Object.freeze({
    parse,
    ...(anyOwner ? { anyOwner: true } : {}),
    modes: Object.freeze([...TRAVEL_MODES]),
    async run(formation, args, ctx) {
      const read = parse(args);
      return read ? run(formation, read, ctx) : { ok: false, refused: "badPress" };
    },
  });
}

/**
 * Edit the record's groups inside the ledger's lock. `edit(draft)` reads the
 * record as it stands now and answers a refusal key to refuse, `false` for
 * "nothing to write", or nothing after it changed the draft. Ownership is
 * tested in `edit`, against that fresh record, so a press made on a stale sheet
 * cannot write what the sender no longer owns.
 * @returns {Promise<{ok: boolean, refused?: string}>}
 */
async function editGroups(formation, edit) {
  let refused = null;
  const stored = await patchFormation(formation.id, (draft) => {
    const out = edit(draft);
    if (typeof out === "string") refused = out;
    return out === false || typeof out === "string" ? false : undefined;
  });
  if (!stored) return { ok: false, refused: "stale" };
  return refused ? { ok: false, refused } : { ok: true };
}

/** The group with this id in the draft, or null. */
const groupIn = (draft, groupId) => subgroupsOf(draft).find((g) => g.id === groupId) ?? null;

/** What a refusal object says as a press code, or null for none. */
const codeOf = (refusal) => refusal?.key ?? null;

/** Names of these actors, escaped and joined, for a declaration. */
const namesOf = (actorIds) => esc(actorIds.map((id) => game.actors.get(id)?.name ?? "?").join(", "));

/**
 * After a group write that took: where the Train's drop asked for it
 * (`roleByPlace`), hand a member the role its place gives. `toggleRole` flips,
 * so the role is written only when the member lacks it, and the answer says so
 * only when it is held afterwards (a role whose kit the member lacks is
 * refused there, with its own warning, and the move stands). An actor no longer
 * a member, or already holding the role, is left as it is.
 * @returns {Promise<{ok: boolean, refused?: string, said?: string}>} `out`, with `said` where a role was taken up
 */
async function withPlaceRole(out, roleByPlace, formationId, groupId, actorId, user) {
  if (!out.ok || !roleByPlace) return out;
  const fresh = getFormation(formationId);
  const role = fresh ? placeRole(fresh, groupId) : null;
  const member = fresh?.members.find((m) => m?.actorId === actorId);
  if (!role || !member || member.roles?.includes(role)) return out;
  const after = await toggleRole(fresh, actorId, role, { override: Boolean(user.isGM) });
  if (!after.members.find((m) => m?.actorId === actorId)?.roles?.includes(role)) return out;
  return { ok: true, said: loc("request.roleOn", { name: namesOf([actorId]), role: game.i18n.localize(ROLE_LABELS[role] ?? role) }) };
}

/**
 * Bring actors back into a party one at a time, each as `bringInRefusal` allows
 * it for this user (the Judge moves one out of another party, as a drop does).
 * An actor already a member, or in no group, is skipped. The first refusal is
 * answered where none came back, and each is confirmed against the stored
 * record, since `addMember` declines with a warning alone.
 * @returns {Promise<{brought: string[], refused: string}>}
 */
async function bringBack(formationId, actorIds, user) {
  const brought = [];
  let refused = "stale";
  for (const actorId of actorIds) {
    const fresh = getFormation(formationId);
    if (!fresh || fresh.members.some((m) => m?.actorId === actorId) || !subgroupOf(fresh, actorId)) continue;
    const actor = game.actors.get(actorId);
    const no = bringInRefusal(fresh, actor, user);
    if (no && !(user.isGM && no.key === "inParty")) {
      if (refused === "stale") refused = no.key;
      continue;
    }
    await addMember(fresh, actor, null, { scene: getPartyScene(fresh), judge: Boolean(user.isGM) });
    if (getFormation(formationId)?.members.some((m) => m?.actorId === actorId)) brought.push(actorId);
  }
  return { brought, refused };
}

/**
 * The group presses, by name. A press follows the ownership of what it writes
 * (`membership.mjs`, "Groups"): a group is a member-owner's to start and to
 * order, the owner of every actor in it renames or deletes it, and an actor is
 * put in, moved, taken out, left out or brought in by its own owner. The Judge
 * may all. They carry no `actor`, since the actor a press names may stand
 * outside the party, so each press tests its actors itself, per actor, on the
 * Judge's client; the relay's own test, that the seat owns some member, stands
 * for every press but the two that bring actors in (`anyOwner`).
 * Leaving out and bringing in change who stands in the party, as the player's
 * take-out and bring-in do, and announce the same way; the rest set words and
 * announce nothing, except that an add or a move the Train's drop made announces the
 * role its place gave (`withPlaceRole`).
 */
const GROUP_PRESSES = {
  subgroupCreate: groupPress(
    (args) => {
      const name = cleanSubgroupName(args?.name);
      const actorIds = Array.isArray(args?.actorIds) ? args.actorIds.map(idArg) : [];
      if (!name || actorIds.length > SUBGROUP_MEMBERS_MAX || actorIds.some((id) => !id)) return null;
      return { name, actorIds: [...new Set(actorIds)] };
    },
    (formation, { name, actorIds }, { user }) => editGroups(formation, (draft) => {
      const no = subgroupMakeRefusal(draft, user) ?? actorIds.map((id) => subgroupPlaceRefusal(draft, id, user)).find(Boolean);
      if (no) return codeOf(no);
      return makeSubgroup(draft, { id: foundry.utils.randomID(), name, actorIds }) ? undefined : "groupFull";
    }),
  ),

  subgroupRename: groupPress(
    (args) => (idArg(args?.groupId) && cleanSubgroupName(args?.name) ? { groupId: args.groupId, name: cleanSubgroupName(args.name) } : null),
    (formation, { groupId, name }, { user }) => editGroups(formation, (draft) => {
      const group = groupIn(draft, groupId);
      if (!group) return "stale";
      const no = subgroupEditRefusal(draft, group, user);
      if (no) return codeOf(no);
      return renameSubgroup(draft, groupId, name) ? undefined : false;
    }),
  ),

  subgroupDelete: groupPress(
    (args) => (idArg(args?.groupId) ? { groupId: args.groupId } : null),
    (formation, { groupId }, { user }) => editGroups(formation, (draft) => {
      const group = groupIn(draft, groupId);
      if (!group) return "stale";
      const no = subgroupEditRefusal(draft, group, user);
      if (no) return codeOf(no);
      return dropSubgroup(draft, groupId) ? undefined : "stale";
    }),
  ),

  subgroupReorder: groupPress(
    (args) => {
      const order = Array.isArray(args?.order) ? args.order.map(idArg) : [];
      return order.length && order.length <= SUBGROUPS_MAX && order.every(Boolean) ? { order } : null;
    },
    (formation, { order }, { user }) => editGroups(formation, (draft) => {
      const no = subgroupMakeRefusal(draft, user);
      if (no) return codeOf(no);
      return orderSubgroups(draft, order) ? undefined : false;
    }),
  ),

  // Put an actor that is in no group into one; `index` places it among the group's. `roleByPlace` is the Train's drop (`withPlaceRole`).
  subgroupAdd: groupPress(
    (args) => (idArg(args?.groupId) && idArg(args?.actorId) && indexArg(args?.index) !== undefined ? { groupId: args.groupId, actorId: args.actorId, index: indexArg(args.index), roleByPlace: args.roleByPlace === true } : null),
    async (formation, { groupId, actorId, index, roleByPlace }, { user }) => withPlaceRole(await editGroups(formation, (draft) => {
      if (!groupIn(draft, groupId) || subgroupOf(draft, actorId)) return "stale";
      const no = subgroupPlaceRefusal(draft, actorId, user);
      if (no) return codeOf(no);
      return placeInSubgroup(draft, groupId, actorId, { index }) ? undefined : "groupFull";
    }), roleByPlace, formation.id, groupId, actorId, user),
  ),

  // Move an actor that is in a group to another group, or another place in its own; its saved roles go with it.
  subgroupMove: groupPress(
    (args) => (idArg(args?.groupId) && idArg(args?.actorId) && indexArg(args?.index) !== undefined ? { groupId: args.groupId, actorId: args.actorId, index: indexArg(args.index), roleByPlace: args.roleByPlace === true } : null),
    async (formation, { groupId, actorId, index, roleByPlace }, { user }) => withPlaceRole(await editGroups(formation, (draft) => {
      if (!groupIn(draft, groupId)) return "stale";
      if (!subgroupOf(draft, actorId)) return "notGrouped";
      const no = subgroupPlaceRefusal(draft, actorId, user);
      if (no) return codeOf(no);
      return placeInSubgroup(draft, groupId, actorId, { index }) ? undefined : "groupFull";
    }), roleByPlace, formation.id, groupId, actorId, user),
  ),

  // Take an actor out of its group; the party keeps it. Any member-owner may clear an entry whose actor no longer exists.
  subgroupRemove: groupPress(
    (args) => (idArg(args?.actorId) ? { actorId: args.actorId } : null),
    (formation, { actorId }, { user }) => editGroups(formation, (draft) => {
      if (!subgroupOf(draft, actorId)) return "stale";
      const no = subgroupRemoveRefusal(draft, actorId, user);
      if (no) return codeOf(no);
      return unplaceFromSubgroup(draft, actorId) ? undefined : "stale";
    }),
  ),

  // Leave a grouped member out for now: the take-out, with the member's roles kept on its group entry.
  subgroupLeaveOut: groupPress(
    (args) => (idArg(args?.actorId) ? { actorId: args.actorId } : null),
    async (formation, { actorId }, { user }) => {
      const fresh = getFormation(formation.id);
      if (!fresh) return { ok: false, refused: "stale" };
      if (!subgroupOf(fresh, actorId)) return { ok: false, refused: "notGrouped" };
      const no = takeOutRefusal(fresh, actorId, user);
      if (no) return { ok: false, refused: no.key === "notMember" ? "stale" : no.key };
      await removeMembers(fresh, [actorId]);
      return { ok: true, said: loc("request.takeOut", { name: namesOf([actorId]) }) };
    },
  ),

  // Bring a grouped actor that is out back in, with the roles its entry kept where its kit allows.
  subgroupBringIn: groupPress(
    (args) => (idArg(args?.actorId) ? { actorId: args.actorId } : null),
    async (formation, { actorId }, { user }) => {
      const out = await bringBack(formation.id, [actorId], user);
      return out.brought.length ? { ok: true, said: loc("request.bringIn", { name: namesOf(out.brought) }) } : { ok: false, refused: out.refused };
    },
    { anyOwner: true },
  ),

  // Leave out every member of a group that this seat owns.
  subgroupLeaveAll: groupPress(
    (args) => (idArg(args?.groupId) ? { groupId: args.groupId } : null),
    async (formation, { groupId }, { user }) => {
      const fresh = getFormation(formation.id);
      const group = fresh ? groupIn(fresh, groupId) : null;
      if (!group) return { ok: false, refused: "stale" };
      const held = group.members.map((m) => m.actorId).filter((id) => fresh.members.some((m) => m?.actorId === id));
      const refusals = held.map((id) => takeOutRefusal(fresh, id, user));
      const going = held.filter((_, i) => !refusals[i]);
      if (!going.length) return { ok: false, refused: refusals.find(Boolean)?.key ?? "stale" };
      await removeMembers(fresh, going);
      return { ok: true, said: loc("request.takeOut", { name: namesOf(going) }) };
    },
  ),

  // Bring back every actor of a group that is out and that this seat owns.
  subgroupBringAll: groupPress(
    (args) => (idArg(args?.groupId) ? { groupId: args.groupId } : null),
    async (formation, { groupId }, { user }) => {
      const fresh = getFormation(formation.id);
      const group = fresh ? groupIn(fresh, groupId) : null;
      if (!group) return { ok: false, refused: "stale" };
      const out = await bringBack(formation.id, group.members.map((m) => m.actorId), user);
      return out.brought.length ? { ok: true, said: loc("request.bringIn", { name: namesOf(out.brought) }) } : { ok: false, refused: out.refused };
    },
    { anyOwner: true },
  ),
};

/** The presses a seat may name, before their runs take the entry's wrapper. */
const PRESSES = Object.freeze({
  ...GROUP_PRESSES,

  pace: Object.freeze({
    parse: (args) => (typeof args?.hurried === "boolean" ? { hurried: args.hurried } : null),
    modes: Object.freeze(["delve", "settlement"]),
    async run(formation, { hurried }) {
      const changed = await setHurried(formation.id, hurried);
      return { ok: true, said: changed ? loc(hurried ? "request.paceHurried" : "request.paceCareful") : undefined };
    },
  }),

  hop: Object.freeze({
    parse: (args) => (typeof args?.tokenId === "string" && args.tokenId && args.tokenId.length <= TOKEN_ID_MAX ? { tokenId: args.tokenId } : null),
    modes: Object.freeze(["settlement"]),
    async run(formation, { tokenId }, { user }) {
      // A token the Judge has hidden is no place a seat may be walked to.
      if (!user.isGM && partyPoint(formation)?.scene.tokens.get(tokenId)?.hidden) return { ok: false, refused: "noTarget" };
      const result = await travelToPlace(formation.id, tokenId);
      const refused = hopRefusal(result);
      if (refused) return { ok: false, refused };
      await announceHop(result, formation, tokenId);
      return { ok: true, said: loc("request.hop", { place: esc(result.place) }) };
    },
  }),

  enterHex: Object.freeze({
    parse: (args) => {
      if (typeof args?.label !== "string") return null;
      const label = args.label.trim();
      return label.length <= HEX_LABEL_MAX ? { label } : null;
    },
    modes: Object.freeze(["journey"]),
    async run(formation, args) {
      const label = typeof args?.label === "string" ? args.label.trim() : "";
      if (!(await nextHex(formation.id, label))) return { ok: false, refused: "stale" };
      return { ok: true, said: label ? loc("request.enterHex", { hex: esc(label) }) : loc("request.enterHexBlank") };
    },
  }),

  forageDay: Object.freeze({
    parse: (args) => ({ thrower: idArg(argOf(args, "thrower")), edits: argOf(args, "edits") }),
    modes: Object.freeze(["journey"]),
    async run(formation, args, { user }) {
      const out = await workTheCountry(formation, { thrower: idArg(argOf(args, "thrower")), edits: readEdits(argOf(args, "edits"), mayEditForage(formation, user)) });
      return out.ok ? { ok: true, said: loc("request.forageDay") } : out;
    },
  }),

  endDay: Object.freeze({
    parse: (args) => ({ edits: argOf(args, "edits") }),
    modes: Object.freeze(["journey", ...INDOOR_MODES]),
    async run(formation, args, { user }) {
      const said = endDayArgs(args, user, mayEditKeyed(formation, user));
      // The table is asked first, and the day closes when its hours have run.
      if (await askNightRest({ id: String(formation.id) }, said, user)) return { ok: true };
      return (await closeDay(formation, said)) ? { ok: true, said: loc("request.endDay") } : { ok: false, refused: "quiet" };
    },
  }),

  // Confirm the day, or take the confirmation back: a word to the table that
  // the plan on the day board is what the party means, never a lock (the Judge
  // drives the token whatever it says, and a seat may set out or end the day
  // unconfirmed). A confirmation posts who pressed it and the plan, once; any
  // later change to the plan clears it (`applyTravelForm`). A press on a day
  // that already stands as asked is stale. A run re-reads its arguments because
  // the Judge's seat reaches it without `parse`.
  dayConfirm: Object.freeze({
    parse: (args) => (typeof args?.confirmed === "boolean" ? { confirmed: args.confirmed } : null),
    modes: Object.freeze(["journey"]),
    async run(formation, args, { user }) {
      if (typeof args?.confirmed !== "boolean") return { ok: false, refused: "badPress" };
      if (!args.confirmed) return (await setDayConfirmed(formation.id, null)) ? { ok: true } : { ok: false, refused: "stale" };
      if (!(await setDayConfirmed(formation.id, { by: user.id, at: game.time?.worldTime ?? 0 }))) return { ok: false, refused: "stale" };
      const day = travelOf(getFormation(formation.id) ?? formation).day;
      const boxes = day.activities.filter(Boolean).map((a) => game.i18n.localize(ANCILLARY_ACTIVITIES[a]?.label ?? a));
      await announce(formation, loc("dayConfirm.said", {
        user: user.name,
        kind: game.i18n.localize(DAY_KINDS[day.kind]?.label ?? DAY_KINDS.march.label),
        boxes: boxes.length ? boxes.join(", ") : loc("dayConfirm.noBoxes"),
      }));
      return { ok: true };
    },
  }),

  // The camp (`camp.mjs`): the Wilderness and City heads'. The run posts the one
  // public card itself, so a Judge's press says what a relayed one does. A Judge
  // is warned of a fight and the camp is made all the same; the seat is refused.
  makeCamp: Object.freeze({
    parse: () => ({}),
    modes: Object.freeze(["journey", "settlement"]),
    async run(formation, _args, { user }) {
      const refused = campRefusal(formation, user);
      if (refused) return { ok: false, refused };
      return (await makeCamp(formation.id, { user })) ? { ok: true } : { ok: false, refused: "quiet" };
    },
  }),

  // A camp standing in any mode can be broken: leaving shelter must not strand it.
  breakCamp: Object.freeze({
    parse: () => ({}),
    modes: Object.freeze([...TRAVEL_MODES]),
    async run(formation) {
      return (await breakCamp(formation.id, { dawn: true })) ? { ok: true } : { ok: false, refused: "stale" };
    },
  }),

  // The night's answers, a head at a time (`camp-head.mjs`): the Night tab's
  // rows and their group buttons. A head is the actor a row stands for, and the
  // sender's ownership of it is tested here, per head, on the Judge's client:
  // a head the sender does not own is left as it was, and a press naming none
  // the sender owns is refused. It sets a word, so nothing is announced. A run
  // re-reads its arguments because the Judge's seat reaches it without `parse`.
  campHead: Object.freeze({
    parse: (args) => parseCampHead(args),
    modes: Object.freeze([...TRAVEL_MODES]),
    async run(formation, args, { user }) {
      const read = parseCampHead(args);
      if (!read) return { ok: false, refused: "badPress" };
      const owns = (id) => formation.members.some((m) => m.actorId === id && getMemberActor(m)?.testUserPermission?.(user, "OWNER"));
      const heads = read.heads.filter((id) => user.isGM || owns(id));
      if (!heads.length) return { ok: false, refused: "notOwner" };
      return (await setCampHeads(formation.id, heads, read.patch)) ? { ok: true } : { ok: false, refused: "stale" };
    },
  }),

  // How the party moves: a group tile, the way back to automatic, and its undo.
  // A tile is the Movement tab's, so it is the journey's; the Order head draws
  // Fastest and Undo in every mode. None announces: they set a word, nothing in
  // the world acts. A run re-reads its arguments because the Judge's seat reaches
  // it without `parse`.
  movementTile: Object.freeze({
    parse: (args) => (typeof args?.mode === "string" && isMovementMode(args.mode) ? { mode: args.mode } : null),
    modes: Object.freeze(["journey"]),
    async run(formation, { mode }) {
      if (typeof mode !== "string" || !isMovementMode(mode)) return { ok: false, refused: "badPress" };
      await setGroupMovement(formation.id, mode);
      return { ok: true };
    },
  }),

  movementFastest: Object.freeze({
    parse: () => ({}),
    modes: Object.freeze([...TRAVEL_MODES]),
    async run(formation) {
      await arrangeFastest(formation.id);
      return { ok: true };
    },
  }),

  // Nothing to put back is a press made on a sheet that has since moved on.
  movementUndo: Object.freeze({
    parse: () => ({}),
    modes: Object.freeze([...TRAVEL_MODES]),
    async run(formation) {
      return (await undoArrangement(formation.id)) === null ? { ok: false, refused: "stale" } : { ok: true };
    },
  }),

  // The marching grid: arrangement presses, open in every mode and announcing
  // nothing. A cell is named by its position in the record, which a stale sheet
  // may have wrong, so each cell press checks it is still a blank.
  autoArrange: Object.freeze({
    parse: () => ({}),
    modes: Object.freeze([...TRAVEL_MODES]),
    async run(formation) {
      await autoArrange(formation);
      return { ok: true };
    },
  }),

  addBlank: Object.freeze({
    parse: () => ({}),
    modes: Object.freeze([...TRAVEL_MODES]),
    async run(formation) {
      await addBlank(formation);
      return { ok: true };
    },
  }),

  removeBlank: Object.freeze({
    parse: (args) => (isCell(args?.cell) ? { cell: args.cell } : null),
    modes: Object.freeze([...TRAVEL_MODES]),
    async run(formation, { cell }) {
      if (!isCell(cell)) return { ok: false, refused: "badPress" };
      if (!formation.members[cell]?.blank) return { ok: false, refused: "stale" };
      await removeBlank(formation, cell);
      return { ok: true };
    },
  }),

  // A blank cell swaps with the cell beside it in the direction pressed; at an
  // edge of the grid there is nothing to swap with.
  moveBlank: Object.freeze({
    parse: (args) => (isCell(args?.cell) && BLANK_DIRECTIONS.includes(args.dir) ? { cell: args.cell, dir: args.dir } : null),
    modes: Object.freeze([...TRAVEL_MODES]),
    async run(formation, { cell, dir }) {
      if (!isCell(cell) || !BLANK_DIRECTIONS.includes(dir)) return { ok: false, refused: "badPress" };
      if (!formation.members[cell]?.blank) return { ok: false, refused: "stale" };
      const frontage = getFrontage(formation);
      const delta = arrowDelta(frontage, cell, dir);
      const target = cell + delta;
      if (!delta || target < 0 || target >= marchLength(formation)) return { ok: false, refused: "stale" };
      await swapCells(formation, cell, delta);
      return { ok: true };
    },
  }),

  // The Sky tab's Roll weather: the journey's. It
  // announces, since it acts in the world; a registry that cannot answer writes
  // nothing and says nothing, as the Judge's press does.
  weatherRoll: Object.freeze({
    parse: () => ({}),
    modes: Object.freeze(["journey"]),
    async run(formation, { by = null } = {}) {
      return (await rollWeatherNow(String(formation.id), { by })) ? { ok: true, said: loc("request.weatherRoll") } : { ok: false, refused: "quiet" };
    },
  }),

  // The Wind tab's Roll wind: the voyage is the Judge's, so no seat's relay names it.
  windRoll: Object.freeze({
    parse: () => null,
    modes: Object.freeze(["journey"]),
    async run(formation, args, { user }) {
      return (await pressWind(formation, args, user)) ? { ok: true, said: loc("request.windRoll") } : { ok: false, refused: "quiet" };
    },
  }),

  // The At sea tab's Fish: a seat sets the members it owns to it, the Judge everyone (`pressFish`).
  fishDay: Object.freeze({
    parse: (args) => ({ edits: argOf(args, "edits") }),
    modes: Object.freeze(["journey"]),
    async run(formation, args, { user }) {
      return (await pressFish(formation, args, user)) ? { ok: true, said: loc("request.fishDay") } : { ok: false, refused: "quiet" };
    },
  }),

  // The Points tab: a seat's hour of searching and its Land
  // Survey. Each runs the Judge's own procedure on the Judge's client, the
  // throws staying on the Judge's card. The seat's answer is the same whatever
  // the hour found; the table is told found-or-nothing in chat, where a miss and
  // empty ground read the same. A search takes the Judge's stored answers
  // (`storedSearchAnswer`). A survey refuses only with no surveyor, which the
  // party already knows.
  searchHour: Object.freeze({
    parse: (args) => ({ by: argOf(args, "by") }),
    modes: Object.freeze(["journey"]),
    async run(formation, args, { user }) {
      const out = await runSearchHour(formation, { ...storedSearchAnswer(formation), edit: unseenEdit(formation, user, args) });
      return out?.ok ? { ok: true, said: loc("request.searchHour") } : { ok: false, refused: "notMade" };
    },
  }),

  survey: Object.freeze({
    parse: (args) => ({ by: argOf(args, "by") }),
    modes: Object.freeze(["journey"]),
    async run(formation, args, { user }) {
      if (!surveyorOf(formation)) return { ok: false, refused: "noSurveyor" };
      await surveyHex(formation, { auto: false, edit: unseenEdit(formation, user, args) });
      return { ok: true, said: loc("request.survey") };
    },
  }),

  // Search here, on the Turn plan and the Streets. The run is the Judge's own press: it calls the
  // scene search's api, whose own Judge check is the executor, so this client is
  // the Judge's by the time it runs. The api answers `{ ok: false, reason }` for a
  // search that did not open (no place under the party, a session already
  // opening) and has told the Judge in its own words; the seat is told only that
  // it did not open.
  searchHere: Object.freeze({
    parse: () => ({}),
    modes: Object.freeze([...INDOOR_MODES, "settlement"]),
    async run(formation) {
      const opened = await globalThis.acksExtras?.sceneSearch?.searchHere?.({ partyId: formation.id });
      if (!opened?.ok) return { ok: false, refused: "searchClosed" };
      return { ok: true, said: loc("request.searchHere") };
    },
  }),

  // The fight-over card's Search the scene and its reopening, pressed by a member-owner. Only the card's message id is read: the scene search re-reads the card's record on this client and refuses a card that names another party than this relay's, and the reply is ok or a refusal, never the record. A lair the card leaves unmet blocks the seat where it warns a Judge.
  searchCard: Object.freeze({
    parse: (args) => (idArg(args?.messageId) ? { messageId: args.messageId } : null),
    modes: Object.freeze([...TRAVEL_MODES]),
    async run(formation, { messageId }) {
      const opened = await globalThis.acksExtras?.sceneSearch?.searchHere?.({ partyId: formation.id, recordMessageId: messageId, fromSeat: true });
      if (opened?.ok) return { ok: true, said: loc("request.searchHere") };
      return { ok: false, refused: opened?.reason === "lairUnmet" ? "lairUnmet" : "searchClosed" };
    },
  }),

  // The Kit tab's three tracked-thing presses are the bearer's or the caster's own,
  // so each names that member and the relay tests the seat's ownership of it. The
  // Kit is the same in every mode.
  lightRemove: Object.freeze({
    parse: (args) => (typeof args?.lightId === "string" && args.lightId ? { lightId: args.lightId } : null),
    actor: ({ lightId }, formation) => formation.lights.find((l) => l.id === lightId)?.bearerId ?? null,
    modes: Object.freeze([...TRAVEL_MODES]),
    async run(formation, { lightId }) {
      const light = formation.lights.find((l) => l.id === lightId);
      if (!light) return { ok: false, refused: "stale" };
      const name = `${game.i18n.localize(LIGHT_SOURCES[light.type]?.label ?? light.type)} — ${game.actors.get(light.bearerId)?.name ?? "?"}`;
      await removeLight(formation, lightId);
      return { ok: true, said: loc("request.lightRemove", { light: esc(name) }) };
    },
  }),

  spellAdjust: Object.freeze({
    parse: (args) => (typeof args?.spellId === "string" && args.spellId && (args.delta === 1 || args.delta === -1) ? { spellId: args.spellId, delta: args.delta } : null),
    actor: ({ spellId }, formation) => (formation.spells ?? []).find((s) => s.id === spellId)?.casterId ?? null,
    modes: Object.freeze([...TRAVEL_MODES]),
    async run(formation, { spellId, delta }, { user }) {
      const spell = (formation.spells ?? []).find((s) => s.id === spellId);
      if (!spell) return { ok: false, refused: "stale" };
      // The declaring user's authority, not this client's.
      await adjustSpell(formation, spellId, delta, { judge: Boolean(user?.isGM) });
      return { ok: true, said: loc("request.spellAdjust", { spell: esc(spell.name) }) };
    },
  }),

  spellRemove: Object.freeze({
    parse: (args) => (typeof args?.spellId === "string" && args.spellId ? { spellId: args.spellId } : null),
    actor: ({ spellId }, formation) => (formation.spells ?? []).find((s) => s.id === spellId)?.casterId ?? null,
    modes: Object.freeze([...TRAVEL_MODES]),
    async run(formation, { spellId }) {
      const spell = (formation.spells ?? []).find((s) => s.id === spellId);
      if (!spell) return { ok: false, refused: "stale" };
      await removeSpell(formation, spellId);
      return { ok: true, said: loc("request.spellRemove", { spell: esc(spell.name) }) };
    },
  }),
});

/**
 * The presses a seat may name, by the name the request carries. Each `run` is
 * its press's entry: it loads the party's rules tables and answers
 * `tablesUnloaded` where they did not load, for the Judge's seat and the
 * relay alike.
 */
export const PARTY_PRESSES = Object.freeze(
  Object.fromEntries(Object.entries(PRESSES).map(([name, press]) => [name, Object.freeze({ ...press, run: formationSets.party.command(press.run, { refuse: refuseAnswer }) })])),
);

/**
 * What each refusal code says to the seat that pressed, as a full lang key and
 * the notification level it is said at. `level: "none"` says nothing.
 */
export const PRESS_REFUSALS = Object.freeze({
  badPress: Object.freeze({ key: "ACKS-FORMATION.request.refused", level: "warn" }),
  tablesUnloaded: Object.freeze({ key: "ACKS-FORMATION.request.tablesUnloaded", level: "warn" }),
  notOwner: Object.freeze({ key: "ACKS-FORMATION.request.refused", level: "warn" }),
  stale: Object.freeze({ key: "ACKS-FORMATION.request.refused", level: "warn" }),
  noHours: Object.freeze({ key: "ACKS-FORMATION.forageRun.noHours", level: "info" }),
  worked: Object.freeze({ key: "ACKS-FORMATION.forageRun.worked", level: "info" }),
  searchClosed: Object.freeze({ key: "ACKS-FORMATION.request.searchClosed", level: "warn" }),
  lairUnmet: Object.freeze({ key: "ACKS-TREASURE.refuse.lairUnmet", level: "warn" }),
  notMade: Object.freeze({ key: "ACKS-FORMATION.request.notMade", level: "warn" }),
  noSurveyor: Object.freeze({ key: "ACKS-FORMATION.hexStock.noSurveyor", level: "warn" }),
  noTarget: Object.freeze({ key: "ACKS-FORMATION.settlement.poi.refused.noTarget", level: "warn" }),
  far: Object.freeze({ key: "ACKS-FORMATION.settlement.poi.refused.far", level: "warn" }),
  outside: Object.freeze({ key: "ACKS-FORMATION.settlement.poi.refused.outside", level: "warn" }),
  inCombat: Object.freeze({ key: "ACKS-FORMATION.campNight.refused.inCombat", level: "warn" }),
  noToken: Object.freeze({ key: "ACKS-FORMATION.campNight.refused.noToken", level: "warn" }),
  notHoledUp: Object.freeze({ key: "ACKS-FORMATION.campNight.refused.notHoledUp", level: "warn" }),
  noCamp: Object.freeze({ key: "ACKS-FORMATION.campNight.refused.noCamp", level: "warn" }),
  notYours: Object.freeze({ key: "ACKS-FORMATION.subgroup.refused.notYours", level: "warn" }),
  cannotMarch: Object.freeze({ key: "ACKS-FORMATION.subgroup.refused.cannotMarch", level: "warn" }),
  inParty: Object.freeze({ key: "ACKS-FORMATION.subgroup.refused.inParty", level: "warn" }),
  notGrouped: Object.freeze({ key: "ACKS-FORMATION.subgroup.refused.notGrouped", level: "warn" }),
  groupFull: Object.freeze({ key: "ACKS-FORMATION.subgroup.refused.groupFull", level: "warn" }),
  quiet: Object.freeze({ key: null, level: "none" }),
});
