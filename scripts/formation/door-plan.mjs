/* global game, ChatMessage */
/**
 * A door within reach as a turn-plan choice (RR ch. 6, "Doors"): bashing it
 * open, battering it down, using a key, picking its lock and driving a spike.
 * Each is registered under its own key and offers one option per door the party's
 * token can work on (`door-reach.mjs`), with the door's name as the option's
 * `group`, so the Dungeon tab's select lists a door's choices under its name.
 *
 * The throw and the time are the ones the door window uses (`doors.mjs`): a bash
 * is the member's own Dungeonbashing throw, a battering the door grid's imported
 * row, a spike one of the door's imported limit, a pick the member's own
 * Lockpicking throw and the length it states. A key fits when the member carries
 * an item the door's key list names (`carriesListedKey`). No choice reads whether a
 * door is locked, or its keys, before it resolves: a Player's view draws a locked
 * door as shut, so "Not locked" and "No key fits" are card rows only. A figure nobody imported leaves
 * its choice blank or refused with no words (`door:notImported`). Doors declare no
 * `covers`: a generic Lockpicking throw stays offered for a chest, and a cover that
 * hid it only beside a door would differ by seat.
 *
 * A secret door is listed to a Judge only. The relay runs a player's lock on a
 * Judge's client, so a lock lists by the locker's seat (`ctx.user`), and a
 * resolution, whose context carries no seat, lists again by the entry's `by`
 * before it touches anything (`doorFor`); a door that turned secret since writes
 * nothing.
 *
 * Bashes at one door roll together: each queues on `doorBash:<door id>`, the first
 * two throw as basher and partner, and `flushDoorGroup` makes the throws. Every
 * door result is one row of the Doors card of the press (`postDoorsCard`),
 * public for an ordinary door and for the Judges alone for a secret one.
 */
import { makeLoc } from "../lib/util.mjs";
import { citeOf } from "../lib/tables.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { registerTurnActivity, turnActivity } from "../lib/turn-activities.mjs";
import { roundsPerTurn } from "../lib/time-unit.mjs";
import { outcomeFires } from "../lib/vocab.mjs";
import { durationOf, keyOf, rollsOf } from "../abilities/ability-rolls.mjs";
import { carriesListedKey } from "../equipment/containers.mjs";
import { wearingGloves } from "../equipment/locks.mjs";
import { FORMATION_DOC, MODULE_ID } from "./constants.mjs";
import { queueGroup } from "./turn-plan-logic.mjs";
import { memberActorById } from "./formation-model.mjs";
import { PARTY_CHECKS, checkTip, partText, resolveCheck, rollCheckFor } from "./party-rolls.mjs";
import { bashDoor, bashPlan, bashStrength, batterDoor, batterPlan, doorState, maxSpikes, setDoorTraits, setFailedPick, spikeDoor } from "./doors.mjs";
import { doorsNear, seatOf } from "./door-reach.mjs";
import { durationTurns } from "./turn-throw.mjs";
import { carriesTools } from "./trap-zone.mjs";
import { repeatLocked } from "./trap-rules.mjs";
import { FLAG_SEALED_BY, sealHolds } from "../magic/cast-seal.mjs";

const loc = makeLoc("ACKS-FORMATION");

/** The activity bashing a door open registers under. */
export const DOOR_BASH_KEY = "doorBash";

/** The activity battering a door down registers under, for a battering counted in turns. */
export const BATTER_KEY = "batter";

/** The activity battering a door down registers under, for a battering of one round. */
export const BATTER_ROUND_KEY = "batterRound";

/** The activity driving a spike registers under. */
export const DOOR_SPIKE_KEY = "doorSpike";

/** The activity using a key on a door registers under. */
export const DOOR_KEY_KEY = "doorKey";

/** The activities picking a door's lock registers under, hasty and methodical. */
export const PICK_HASTY_KEY = "pickHasty";
export const PICK_METHODICAL_KEY = "pickMethodical";

/** The door choices in the order a door's group lists them. */
export const DOOR_ORDER = Object.freeze([DOOR_BASH_KEY, BATTER_KEY, BATTER_ROUND_KEY, DOOR_KEY_KEY, PICK_HASTY_KEY, PICK_METHODICAL_KEY, DOOR_SPIKE_KEY]);

/**
 * The Lockpicking throw a door's pick rolls, per method: the character's own
 * held ability, as a chest's pick reads it, never the Adventuring figure. The
 * flag key is this config's own, so no party check's binding reaches it.
 */
const PICK_CHECKS = Object.freeze(Object.fromEntries(["hasty", "methodical"].map((mode) => [mode, {
  flagKey: "doorLockpicking",
  capability: "kw:lockpicking",
  advKey: null,
  pattern: /lock\s*pick|pick\s*locks?|open\s*locks?/i,
  rollKey: mode,
}])));

/** Whether an activity key is one of the door choices. */
export const isDoorKey = (key) => DOOR_ORDER.includes(key);

/** The group-check key a door's bashes queue on, ahead of the door's id. */
const GROUP_PREFIX = "doorBash:";

/** The reason prefix and lang root every door refusal is worded under. */
const REASONS = Object.freeze({ prefix: "door:", root: ["ACKS-FORMATION", "plan.door"].join(".") });

/** The refusals a Judge's lock cannot work past: nothing can be built from them, or the act itself would find them again. */
const HELD = new Set(["door:noThrow", "door:notImported", "door:noKind", "door:tooSolid", "door:full", "door:noPick", "door:jammed"]);

/** A carried spike, and a carried crowbar, found by name. */
const SPIKE_ITEM = /\bspikes?\b/i;
const CROWBAR_ITEM = /\bcrowbar\b/i;

/**
 * The reason a Judge's lock of a door choice stays refused with, or null where
 * the refusal may be worked past.
 * @param {string} reason
 * @returns {string|null}
 */
export function doorRefusalHeld(reason) {
  return HELD.has(reason) ? reason : null;
}

/** Whether a group-check key is a door's. */
export const isDoorGroup = (key) => typeof key === "string" && key.startsWith(GROUP_PREFIX);

/* -------------------------------------------- */
/*  What is offered                             */
/* -------------------------------------------- */

/** The doors within reach for the seat a context names, listed once per seat kind where the context carries a memo. */
function listDoors(ctx) {
  if (!ctx?.formation) return [];
  const user = ctx.user ?? game.user;
  const key = user?.isGM ? "gm" : "player";
  if (ctx.doorMemo?.has(key)) return ctx.doorMemo.get(key);
  const list = doorsNear(ctx.formation, { user });
  ctx.doorMemo?.set(key, list);
  return list;
}

/** Whether a door is shut: the choices that act on a door's closing are offered at shut doors only. */
const shutDoors = (ctx) => listDoors(ctx).filter((door) => !door.open);

/** The option a door is offered as: its id, its name as the group, and the wall the choice acts on. */
const optionOf = (door) => ({ id: door.id, group: door.label, wall: door.wall });

/**
 * The door an entry still names, as its locker's seat lists it, or null: gone
 * from reach, no longer shut where it needs to be, or a secret door a locker who
 * is no Judge cannot list.
 */
function doorFor(ctx, entry, option) {
  if (!ctx?.formation) return null;
  return doorsNear(ctx.formation, { user: seatOf(entry?.by ?? null) }).find((door) => door.id === option?.id) ?? null;
}

/** Whether the actor carries something by name. */
const carries = (actor, pattern) => (actor?.items ?? []).some((item) => pattern.test(item.name ?? ""));

/** The page the door grid cites, else the module's own reference. */
const gridPage = () => citeOf(FORMATION_DOC, "doors") ?? loc("doors.page.grid");

/* -------------------------------------------- */
/*  Bashing                                     */
/* -------------------------------------------- */

/**
 * A member's own Dungeonbashing throw read the way a bash needs it: the check,
 * or the block that keeps a bash from being thrown: `noThrow` for a member with no
 * such throw, `notImported` where a figure the bash applies is not imported. The
 * terms read are the ones the locker brings (their own Strength and crowbar) and
 * the spikes the door holds, so a bash that could only be "not done" is refused at
 * the lock.
 */
function bashFigure(actor, wall = null) {
  const check = resolveCheck(actor, PARTY_CHECKS.dungeonbashing, { strength: false });
  if (!check) return { block: "noThrow" };
  if (!Number.isFinite(check.target)) return { block: "notImported" };
  const plan = bashPlan({
    target: check.target,
    proficient: !!check.skilled,
    strMod: bashStrength(actor),
    crowbar: carries(actor, CROWBAR_ITEM),
    spikes: wall ? doorState(wall).spikes : 0,
  });
  return plan.ready ? { check, plan } : { block: "notImported" };
}

/** How many other members have a bash at this door locked and not yet thrown. */
function othersBashing(ctx, actorId, doorId) {
  return Object.entries(ctx.plan ?? {}).filter(([id, entry]) => id !== actorId && entry.key === DOOR_BASH_KEY && entry.option === doorId && entry.resolvedTurn == null).length;
}

/** Whether two bashers throw as a pair: only where the pair term is imported. */
const pairsThrow = () => !bashPlan({ target: 0, pair: true }).missing.includes("bashPairBonus");

/** The activity's own label, localized. */
const nameOf = (key) => {
  const label = turnActivity(key)?.label;
  return label ? game.i18n.localize(label) : key;
};

/** One card row on a door: `{row, roll, secret}`, the shape `postDoorsCard` takes. */
function cardItem(key, door, row, { roll = null } = {}) {
  return { row: { total: "—", emphasis: "neutral", ...row, detail: [nameOf(key), door.label, row.detail].filter(Boolean).join(" · ") }, roll, secret: door.secret };
}

/** The Doors card row of one bash throw by one or two members. */
function bashItem(door, basher, partner, result) {
  const names = [basher, partner].filter(Boolean).map((who) => who.name).join(", ");
  if (!result.ok) {
    const why = result.reason === "noThrow" ? "doors.refuse.noThrow" : "doors.refuse.missing";
    return cardItem(DOOR_BASH_KEY, door, { name: names, outcome: loc(why), emphasis: "failure" });
  }
  const parts = (result.plan?.parts ?? []).map((p) => `${loc(`doors.mod.${p.key}`)} ${p.value > 0 ? "+" : ""}${p.value}`).join(", ");
  const outcome = result.success
    ? loc("doors.opened")
    : result.botch
      ? [loc("doors.botched"), loc("doors.damageTo", { name: basher.name, damage: result.damage }), loc("doors.damageIsReported")].join(" ")
      : loc("doors.held");
  return cardItem(DOOR_BASH_KEY, door, {
    name: names,
    detail: parts,
    total: result.total,
    target: result.plan.target,
    targetTooltip: loc("doors.tip.needsThrow", { name: basher.name, target: result.plan.target, page: loc("doors.page.throw") }),
    outcome,
    emphasis: result.success ? "success" : "failure",
  }, { roll: result.roll });
}

/**
 * Make the throws of the members queued on one door's bash: the first two heave
 * together as basher and partner where the pair term is imported, any other
 * throws alone, and a door the first throws opened is not thrown at again. A
 * crowbar counts where either of a pair carries one.
 * @param {object} formation
 * @param {string} groupKey `doorBash:<door id>`
 * @param {string[]} ids The queued members, in the order they locked.
 * @returns {Promise<Array<{row: object, roll: object|null, secret: boolean}>>}
 */
export async function flushDoorGroup(formation, groupKey, ids) {
  const id = groupKey.slice(GROUP_PREFIX.length);
  const door = doorsNear(formation, { user: game.user }).find((d) => d.id === id);
  if (!door) return [];
  const actors = (ids ?? []).map((actorId) => memberActorById(formation, actorId)).filter(Boolean);
  const sets = pairsThrow() && actors.length > 1 ? [actors.slice(0, 2), ...actors.slice(2).map((a) => [a])] : actors.map((a) => [a]);
  const items = [];
  for (const [basher, partner = null] of sets) {
    if (door.wall.ds === (globalThis.CONST?.WALL_DOOR_STATES?.OPEN ?? 1)) break;
    const crowbar = carries(basher, CROWBAR_ITEM) || carries(partner, CROWBAR_ITEM);
    const result = await bashDoor(door.wall, { actor: basher, partner, crowbar, post: false });
    items.push(bashItem(door, basher, partner, result));
  }
  return items;
}

/* -------------------------------------------- */
/*  Registration                                */
/* -------------------------------------------- */

/** A battering's length in whole turns, or null where the row names no time. */
const batterTurns = (plan) => (plan.ok ? Math.max(1, Math.ceil(plan.rounds / roundsPerTurn() - 1e-9)) : null);

/** The door's battering as a choice's figure: its time and tool, or the page alone where the grid gives none. */
function batterFigure(plan) {
  if (!plan.ok) return { text: "—", tip: gridPage() };
  const unit = loc(`doors.unit.${plan.unit}`);
  return { text: loc("doors.batterLine", { count: plan.count, unit, tool: plan.tool }), tip: loc("doors.tip.row", { ordinal: plan.row.ordinal, page: gridPage() }) };
}

/** Register battering: `round` is a row of one round, which resolves on the Round press; every other row counts whole turns. */
function registerBatter(key, round) {
  const among = (ctx) => shutDoors(ctx).filter((door) => {
    const plan = batterPlan(door.wall);
    return (plan.ok && plan.rounds === 1) === round;
  });
  registerTurnActivity({
    key,
    pace: round ? "hasty" : "methodical",
    ...(round ? { length: "round" } : {}),
    label: "ACKS-FORMATION.plan.activity.batter",
    reasons: REASONS,
    options: (_actor, ctx) => among(ctx).map(optionOf),
    turns: (_actor, option) => (round ? 1 : batterTurns(batterPlan(option.wall))),
    blocked: (_actor, option) => {
      // The stored choice decides "not set": a choice no row answers to stays blank, its page in the tooltip.
      if (!doorState(option.wall).chosenKind) return "door:noKind";
      return batterPlan(option.wall).reason === "tooSolid" ? "door:tooSolid" : null;
    },
    figure: (_actor, option) => batterFigure(batterPlan(option.wall)),
    resolve: async (actor, option, ctx, entry) => {
      const door = doorFor(ctx, entry, option);
      if (!door) return { name: actor.name };
      const done = await batterDoor(door.wall, actor, { spend: false });
      return { name: actor.name, door: cardItem(key, door, { name: actor.name, outcome: done.ok ? loc("plan.door.card.battered") : loc("plan.door.card.notDone"), emphasis: done.ok ? "success" : "failure" }) };
    },
  });
}

/* -------------------------------------------- */
/*  The key and the picks                       */
/* -------------------------------------------- */

/** Core's door states, read at the call so a host without them gets core's own numbers. */
const doorStates = () => ({ closed: globalThis.CONST?.WALL_DOOR_STATES?.CLOSED ?? 0, locked: globalThis.CONST?.WALL_DOOR_STATES?.LOCKED ?? 2 });

/** Whether a door's wall is locked: read only where a throw or a key is resolved, never to list a choice, since a Player's view draws a locked door as shut. */
const isLockedWall = (wall) => wall?.ds === doorStates().locked;

/** The lang keys of the pick and key activities' names. */
const LABELS = Object.freeze({
  [DOOR_KEY_KEY]: "ACKS-FORMATION.plan.activity.doorKey",
  [PICK_HASTY_KEY]: "ACKS-FORMATION.plan.activity.pickHasty",
  [PICK_METHODICAL_KEY]: "ACKS-FORMATION.plan.activity.pickMethodical",
});

/** The ability item an id names among an actor's items, or null. */
const itemOf = (actor, id) => [...(actor?.items ?? [])].find((item) => item.id === id) ?? null;

/**
 * Whether a failed pick breaks in the lock: the throw failed and the unmodified
 * die falls in the band an outcome row of the ability states for this method. A
 * row for no method applies to both; an ability with no such row, or a row whose
 * band is not imported, jams nothing.
 * @param {object[]|null} effects The ability's effect rows.
 * @param {"hasty"|"methodical"} mode
 * @param {number|null} natural The unmodified die.
 * @returns {boolean}
 */
export function jamFires(effects, mode, natural) {
  const band = (Array.isArray(effects) ? effects : []).find((row) => row?.type === "outcome" && row.trigger === "naturalBand"
    && Number.isInteger(row.naturalMax) && row.naturalMax >= 1 && (!row.appliesToRoll || row.appliesToRoll === mode));
  return !!band && outcomeFires(band, { natural }) === true;
}

/**
 * A member's own Lockpicking throw for one method, read the way the pick needs
 * it: the check, the ability holding it and the length its throw states, or null
 * where the member has no figure for the method.
 */
function pickFigure(actor, mode) {
  const check = resolveCheck(actor, PICK_CHECKS[mode]);
  if (!check || check.auto || !Number.isFinite(check.target)) return null;
  const item = itemOf(actor, check.itemId);
  const roll = item ? rollsOf(item).find((r, i) => keyOf(r, i) === check.rollKey) : null;
  return { check, item, duration: durationOf(roll) };
}

/** The level a character's failed hasty pick is recorded against. */
const levelOf = (actor) => Number(actor?.system?.details?.level) || 1;

/** The key activity: the member tries the keys they carry against a shut door. Never refused for want of a key, so a refusal cannot tell which door a carried item fits. */
function registerKey() {
  registerTurnActivity({
    key: DOOR_KEY_KEY,
    pace: "hasty",
    length: "round",
    label: LABELS[DOOR_KEY_KEY],
    reasons: REASONS,
    options: (_actor, ctx) => shutDoors(ctx).map(optionOf),
    turns: () => 1,
    resolve: async (actor, option, ctx, entry) => {
      const door = doorFor(ctx, entry, option);
      if (!door) return { name: actor.name };
      const done = (outcome, emphasis) => ({ name: actor.name, door: cardItem(DOOR_KEY_KEY, door, { name: actor.name, outcome, emphasis }) });
      if (!isLockedWall(door.wall)) return done(loc("plan.door.card.notLocked"), "neutral");
      if (!carriesListedKey(actor, doorState(door.wall).keys)) return done(loc("plan.door.card.noKey"), "failure");
      await door.wall.update({ ds: doorStates().closed });
      return done(loc("plan.door.card.keyFits"), "success");
    },
  });
}

/**
 * Register picking a door's lock. A hasty pick is a round, and only where the
 * imported throw states one round; a methodical pick takes the imported length in
 * whole turns. A member's refusals: no Lockpicking throw and a jammed lock stop
 * everyone; no thieves' tools, gloves and (hasty) a failed try at this level are
 * the Judge's to work past. A lock a seal holds is never picked: the throw is
 * not made.
 */
function registerPick(mode) {
  const hasty = mode === "hasty";
  const key = hasty ? PICK_HASTY_KEY : PICK_METHODICAL_KEY;
  registerTurnActivity({
    key,
    pace: mode,
    ...(hasty ? { length: "round" } : {}),
    label: LABELS[key],
    reasons: REASONS,
    options: (_actor, ctx) => shutDoors(ctx).map(optionOf),
    turns: (actor) => {
      const duration = pickFigure(actor, mode)?.duration;
      if (!duration) return null;
      return hasty ? (duration.unit === "rounds" && duration.amount === 1 ? 1 : null) : durationTurns(duration);
    },
    blocked: (actor, option) => {
      if (!pickFigure(actor, mode)) return "door:noPick";
      const state = doorState(option.wall);
      if (state.jammed) return "door:jammed";
      if (!carriesTools(actor)) return "door:noTools";
      if (wearingGloves(actor)) return "door:gloved";
      return hasty && repeatLocked(state.pickLock, actor.id, levelOf(actor)) ? "door:alreadyFailedHasty" : null;
    },
    figure: (actor) => {
      const found = pickFigure(actor, mode);
      return found ? { text: `${found.check.target}+`, tip: checkTip(found.check) } : { text: "—", tip: loc("plan.door.page.pick") };
    },
    resolve: async (actor, option, ctx, entry) => {
      const door = doorFor(ctx, entry, option);
      if (!door) return { name: actor.name };
      const wall = door.wall;
      const done = (outcome, emphasis, row = {}, roll = null) => ({ name: actor.name, door: cardItem(key, door, { name: actor.name, outcome, emphasis, ...row }, { roll }) });
      if (!isLockedWall(wall)) return done(loc("plan.door.card.notLocked"), "neutral");
      const state = doorState(wall);
      if (state.jammed) return done(loc("plan.door.card.jammed"), "failure");
      // A seal's lock cannot be picked at all, so nothing is rolled and nothing jams.
      if (sealHolds(wall.flags?.[MODULE_ID]?.[FLAG_SEALED_BY], wall.ds)) return done(loc("plan.door.card.sealed"), "failure");
      const rolled = await rollCheckFor(actor, PICK_CHECKS[mode], { extra: state.lockMod });
      if (!rolled?.row) return done(loc("plan.door.card.notDone"), "failure");
      const { roll, row, check } = rolled;
      const shown = {
        total: row.total,
        target: row.target ?? undefined,
        targetTooltip: row.sourceTip,
        detail: state.lockMod ? partText({ value: state.lockMod, label: loc("doors.mod.lock") }) : "",
      };
      if (row.success) {
        await wall.update({ ds: doorStates().closed });
        return done(loc("plan.door.card.picked"), "success", shown, roll);
      }
      const natural = roll?.dice?.[0]?.results?.[0]?.result ?? null;
      const jams = jamFires(itemOf(actor, check.itemId)?.getFlag?.(MODULE_ID, "extras")?.effects, mode, natural);
      if (jams) await setDoorTraits(wall, { jammed: true });
      if (hasty) await setFailedPick(wall, actor.id, levelOf(actor));
      return done(loc(jams ? "plan.door.card.missedJam" : "plan.door.card.missed"), "failure", shown, roll);
    },
  });
}

/** Register the door choices. Called once at init on every client: the column and a player's own refusal read them where the plan is shown. */
export function registerDoorActivities() {
  registerTurnActivity({
    key: DOOR_BASH_KEY,
    pace: "hasty",
    length: "round",
    label: "ACKS-FORMATION.plan.activity.doorBash",
    reasons: REASONS,
    options: (_actor, ctx) => shutDoors(ctx).map(optionOf),
    turns: () => 1,
    blocked: (actor, option, ctx) => {
      const figure = bashFigure(actor, option.wall);
      if (figure.block) return `door:${figure.block}`;
      return othersBashing(ctx, actor.id, option.id) >= 2 ? "door:pairFull" : null;
    },
    figure: (actor) => {
      const check = resolveCheck(actor, PARTY_CHECKS.dungeonbashing);
      return check && Number.isFinite(check.target) ? { text: `${check.target}+`, tip: checkTip(check) } : { text: "—", tip: loc("doors.page.bash") };
    },
    resolve: (actor, option, ctx, entry) => (doorFor(ctx, entry, option) ? queueGroup(ctx, `${GROUP_PREFIX}${option.id}`, actor.id) : { name: actor.name }),
  });
  registerBatter(BATTER_KEY, false);
  registerBatter(BATTER_ROUND_KEY, true);
  registerKey();
  registerPick("hasty");
  registerPick("methodical");
  registerTurnActivity({
    key: DOOR_SPIKE_KEY,
    pace: "hasty",
    length: "round",
    label: "ACKS-FORMATION.plan.activity.doorSpike",
    reasons: REASONS,
    options: (_actor, ctx) => listDoors(ctx).map(optionOf),
    turns: () => 1,
    blocked: (actor, option) => {
      const cap = maxSpikes();
      if (cap == null) return "door:notImported";
      if (doorState(option.wall).spikes >= cap) return "door:full";
      return carries(actor, SPIKE_ITEM) ? null : "door:noSpikes";
    },
    resolve: async (actor, option, ctx, entry) => {
      const door = doorFor(ctx, entry, option);
      if (!door) return { name: actor.name };
      const done = await spikeDoor(door.wall, actor, { post: false });
      const outcome = done.ok ? loc("doors.spiked", { name: actor.name, n: done.spikes }) : loc("plan.door.card.notDone");
      return { name: actor.name, door: cardItem(DOOR_SPIKE_KEY, door, { name: actor.name, outcome, emphasis: done.ok ? "success" : "failure" }) };
    },
  });
}

/* -------------------------------------------- */
/*  The Doors card                              */
/* -------------------------------------------- */

/**
 * Post the Doors card of a press: one row for each door result the press made,
 * the resolved entries' own (`result.door`) and the bash throws the group
 * flush made (`flushed`, by group key). Rows on an ordinary door are on a public
 * card; rows on a secret one are on a card for the Judges alone. Nothing is
 * posted for no rows.
 * @param {object} formation
 * @param {object[]} results `resolveDue`'s results
 * @param {object} [flushed] `flushGroups`' answer
 */
export async function postDoorsCard(formation, results, flushed = {}) {
  const items = (results ?? [])
    .filter((r) => r.status === "resolved" && isDoorKey(r.key) && r.result?.door)
    .map((r) => r.result.door);
  for (const [key, list] of Object.entries(flushed ?? {})) if (isDoorGroup(key)) items.push(...(list ?? []));
  const card = (rows) => renderRollCard({ title: loc("plan.door.card.title"), subtitle: formation.name, sections: [{ rows: rows.map((i) => i.row) }] });
  const rollsOf = (rows) => rows.map((i) => i.roll).filter(Boolean);
  const open = items.filter((i) => !i.secret);
  const secret = items.filter((i) => i.secret);
  if (open.length) await ChatMessage.create({ content: card(open), rolls: rollsOf(open), speaker: { alias: formation.name } });
  if (secret.length) await postToJudges({ content: card(secret), rolls: rollsOf(secret), speaker: { alias: formation.name } });
}
