// @ts-check
/* global ChatMessage, Hooks, Roll */
/**
 * Keeping a seat on a mount and changing it (RR p. 308): the save card for
 * whoever may be knocked off, what a failed save costs, and the check on a
 * rider getting on or down during a fight.
 *
 * A failed save takes the rider off the mount, leaves them Prone and deals the
 * imported fall, all of which the card's Undo gives back. A mount in the air
 * costs no damage here: the card says the rider falls. Where a rider or the
 * mount is out of hit points, or a vehicle wrecked, no save is thrown, and the
 * Judge's press on the card takes everyone off.
 */
import { automated } from "../lib/automations.mjs";
import { ACTOR_FLAGS, LANG, MODULE_ID } from "./constants.mjs";
import { attackerToken } from "./attack-row.mjs";
import { attackSaveDue, damageSaveDue, hasMilitarySaddle } from "./overlays/mounted.mjs";
import { overlayEnabled } from "./overlays/mounted-setting.mjs";
import { RULEDATA_DOC } from "./overlays/scavenged.mjs";
import { noticeCard } from "../lib/roll-card.mjs";
import { areEnemies, fightOf } from "../lib/actor-read.mjs";
import { TURN_ENDED_HOOK } from "../lib/constants.mjs";
import { carrierOf, detach, restoreArrangement, snapshotArrangement } from "../lib/attachment.mjs";
import { bodyOf, gridKindOf, nameSeen } from "../lib/engagement.mjs";
import { isAdjacent } from "../lib/facing.mjs";
import { MOUNT_HOOKS, dismount, mountOf, riderOf, riderWaivers, seatOf, seatedOn } from "../lib/mount.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { POST_ATTACK_HOOK } from "../lib/patches/attack-throw.mjs";
import { onHpFall } from "../lib/status-effects.mjs";
import { citeOf, ensure, optTable } from "../lib/tables.mjs";
import { escape, isPrimaryGM, judgesAndOwners, makeLoc } from "../lib/util.mjs";

/** @typedef {Actor.Implementation} Rider */

/** @typedef {"stationary" | "moved" | "charged"} MountState */

/** @typedef {"afterAttack" | "afterMountAttack" | "onDamage" | "felled" | "caltrops" | "wrecked"} SeatReason */

/** The `equipment` table of what a fall from the saddle deals. */
const FALL_TABLE = "mountedFall";
/** What throws everyone off with no save. */
const NO_SAVE = new Set(["felled", "wrecked"]);
/** The card kind this feature registers its outcome for. */
const SEAT_KIND = "mountedSeat";
const SEAT_SAVE = "paralysis";
const FALL_TYPES = Object.freeze(["bludgeoning"]);
const SEAT_PREFIX = `${LANG}.mounted`;
const loc = makeLoc(SEAT_PREFIX);

/**
 * The imported fall, blank where it was not read.
 * @returns {string}
 */
function fallDice() {
  const row = /** @type {{damage?: unknown} | null} */ (optTable(RULEDATA_DOC, FALL_TABLE) ?? null);
  return typeof row?.damage === "string" ? row.damage : "";
}

/**
 * The round an actor's fight stands at, as its flag keeps it; null outside one.
 * @param {Actor.Implementation} actor
 * @returns {{combatId: string | null, round: number} | null}
 */
export function roundOf(actor) {
  const token = attackerToken(actor);
  const combat = token && fightOf(token)?.combat;
  return combat?.started ? { combatId: combat.id, round: combat.round } : null;
}

/**
 * Whether a body has moved in its turn this round: by Foundry's own record of
 * it, which goes as the turn passes, else by the round kept on it then.
 * @param {Actor.Implementation} actor
 * @returns {boolean}
 */
function hasMoved(actor) {
  if ((attackerToken(actor)?.movementHistory.length ?? 0) > 1) return true;
  const now = roundOf(actor);
  const kept = /** @type {{combatId?: string | null, round?: number} | undefined} */ (/** @type {unknown} */ (actor.getFlag(MODULE_ID, ACTOR_FLAGS.MOUNT_MOVE)));
  return now !== null && kept?.round === now.round && kept.combatId === now.combatId;
}

/**
 * Keep on a mount or its rider the round it moved in, as its turn ends.
 * @param {Combat.Implementation} combat
 * @param {string} combatantId
 * @param {{round: number, path: unknown[]}} turn
 */
function onTurnEnded(combat, combatantId, { round, path }) {
  const actor = combat.combatants.get(combatantId)?.actor;
  if (path.length < 2 || !actor || !overlayEnabled() || !isPrimaryGM() || !(seatOf(actor) ?? riderOf(actor))) return;
  actor.setFlag(MODULE_ID, ACTOR_FLAGS.MOUNT_MOVE, { combatId: combat.id, round }).catch((/** @type {unknown} */ error) => {
    console.error(`${MODULE_ID} | the round a mount moved in could not be kept`, error);
  });
}

/**
 * What a mount did this round: its own token and its rider's say, or the condition a charge marks either with.
 * @param {Rider | null} rider
 * @param {Actor.Implementation} mount
 * @returns {MountState}
 */
export function mountState(rider, mount) {
  const pair = [mount, ...(rider ? [rider] : [])];
  if (pair.some((actor) => actor.statuses.has("charging"))) return "charged";
  return pair.some((actor) => hasMoved(actor)) ? "moved" : "stationary";
}

/**
 * Post the save of everyone who may be knocked off, or, where the pair is
 * felled, the Judge's own press. A rider with no token on the map is told in words.
 * @param {{speaker: Actor.Implementation, mount: Actor.Implementation, seated: Rider[], reason: SeatReason, fall?: {formula: string, cite: string} | null}} seat  `speaker` an actor this client's user owns; `fall` what being thrown deals where it is not a plain fall's
 * @returns {Promise<{activationId?: string} | null>} the posted card's answer, null where nobody has a token to save for
 */
export async function askSeatSave({ speaker, mount, seated, reason, fall = null }) {
  /** @type {{key: string, name: string}[]} */
  const subjects = [];
  for (const rider of seated) {
    const token = attackerToken(rider);
    if (token?.uuid) subjects.push({ key: token.uuid, name: nameSeen(token) ?? rider.name });
    else await tellRider(rider, loc(reason, { rider: escape(rider.name), mount: escape(mount.name) }));
  }
  if (subjects.length === 0) return null;
  await ensure(RULEDATA_DOC, [FALL_TABLE]);
  const airborne = [mount, ...seated].some((actor) => attackerToken(actor)?.movementAction === "fly");
  const { postOutcomeCard } = await import("../lib/item-run.mjs");
  const posted = await postOutcomeCard({
    kind: SEAT_KIND,
    title: loc("saveTitle", { mount: mount.name }),
    subtitle: loc(`why.${reason}`),
    subjects,
    saveName: NO_SAVE.has(reason) ? "" : SEAT_SAVE,
    facts: { mountUuid: mount.uuid, airborne, formula: airborne ? "" : fall?.formula ?? fallDice(), saveMagical: false, cite: fall?.cite ?? citeOf(RULEDATA_DOC, FALL_TABLE) ?? loc("cite") },
    speakerActorUuid: speaker.uuid ?? "",
  });
  return /** @type {{activationId?: string}} */ (posted);
}

/**
 * Whisper a line to a rider's player and the Judges.
 * @param {Rider} rider
 * @param {string} text
 */
async function tellRider(rider, text) {
  await ChatMessage.create(/** @type {ChatMessage.CreateData} */ ({ speaker: { alias: loc("speaker") }, whisper: judgesAndOwners(/** @type {Parameters<typeof judgesAndOwners>[0]} */ (rider)), content: `<p>${text}</p>` }));
}

/**
 * The writer of the card's outcome: a failed save, or the Judge's call, takes
 * the rider off. One already off the mount takes nothing more.
 * @param {{phase: string, saved: boolean, card: {mountUuid?: string, formula?: string}, actor: Rider, subjectToken: TokenDocument.Implementation}} press
 */
async function seatOutcome({ phase, saved, card, actor, subjectToken }) {
  const nothing = { records: [], names: [], life: "raised" };
  if (phase !== "verdict" || saved || carrierOf(actor)?.uuid !== card.mountUuid) return nothing;
  const seats = snapshotArrangement([actor]);
  if (mountOf(actor)) await dismount(actor);
  else await detach(actor);
  const { dealToSubject } = await import("../lib/item-run.mjs");
  const roll = card.formula ? await new Roll(card.formula).evaluate() : null;
  const dealt = roll ? await dealToSubject({ rolled: roll.total, types: [...FALL_TYPES], saved: false, reduction: null, actor, subjectToken }) : nothing;
  if ("judge" in dealt) {
    await restoreArrangement(/** @type {Parameters<typeof restoreArrangement>[0]} */ (seats));
    return dealt;
  }
  if (actor.statuses.has("prone")) return { ...dealt, seats };
  const { statusEffectData } = await import("../lib/held-condition.mjs");
  const prone = await statusEffectData("prone");
  return { ...dealt, records: [prone], names: [prone.name], seats };
}

/** What the card draws beyond the common save card. */
const VIEW = Object.freeze({
  lines: (/** @type {{airborne?: boolean, formula?: string, saveName?: string, cite?: string}} */ card) => [
    ...(card.saveName ? [] : [loc("felledLine", { cite: card.cite ?? "" })]),
    ...(card.airborne ? [loc("airborne", { cite: card.cite ?? "" })] : []),
    ...(card.airborne || card.formula ? [] : [loc("blank")]),
  ],
  result: (/** @type {{airborne?: boolean, formula?: string, cite?: string}} */ card, /** @type {{state?: string, saved?: boolean, amount?: number}} */ entry) =>
    (entry.state === "applied" && entry.saved === false
      ? { text: Number.isFinite(entry.amount) ? loc("knockedOff", { amount: entry.amount ?? 0 }) : loc(card.airborne ? "falls" : "off"), tip: loc("knockedOffTip", { formula: card.formula ?? "", cite: card.cite ?? "" }) }
      : null),
});

/** Register the seat card's outcome and what its card draws. */
export async function installSeatCard() {
  const { registerPressOutcome } = await import("../lib/item-run.mjs");
  const { registerOutcomeView } = await import("../lib/item-run-presenter.mjs");
  registerPressOutcome(SEAT_KIND, seatOutcome);
  registerOutcomeView(SEAT_KIND, VIEW);
}

/**
 * The mounts and riders whose hurt asks no save now, the act that hurts them asking its own.
 * @type {Set<object>}
 */
const hushed = new Set();

/**
 * Run a write that hurts a mount and asks its riders' save itself, so the hurt does not ask a second.
 * @template T
 * @param {Actor.Implementation} mount
 * @param {() => Promise<T>} run
 * @returns {Promise<T>}
 */
export async function withoutHurtSave(mount, run) {
  hushed.add(mount);
  try {
    return await run();
  } finally {
    hushed.delete(mount);
  }
}

/**
 * Ask a seat's save where anyone owes it.
 * @param {Parameters<typeof askSeatSave>[0]} seat
 */
function ask(seat) {
  if (seat.seated.length === 0) return;
  askSeatSave(seat).catch((/** @type {unknown} */ error) => {
    console.error(`${MODULE_ID} | the save to stay mounted could not be asked`, error);
  });
}

/**
 * After an attack by a rider, or by a mount under one.
 * @param {Actor.Implementation} actor
 */
function onAttack(actor) {
  if (!overlayEnabled()) return;
  const mount = seatOf(actor);
  const seated = (mount ? [actor] : seatedOn(actor)).filter((rider) => attackSaveDue({ hasWaiver: riderWaivers(rider).either }));
  ask({ speaker: actor, mount: mount ?? actor, seated, reason: mount ? "afterAttack" : "afterMountAttack" });
}

/**
 * After a rider or a mount lost hit points: everyone off where none are left,
 * else the save of the rider hurt, or of everyone on the mount hurt.
 * @param {Actor.Implementation} actor
 * @param {{next: number}} fall
 */
function onHurt(actor, { next }) {
  const mount = seatOf(actor) ?? actor;
  const all = seatedOn(mount);
  if (next <= 0) {
    ask({ speaker: mount, mount, seated: all, reason: "felled" });
    return;
  }
  if (hushed.has(actor)) return;
  const saddled = hasMilitarySaddle(mount);
  const hurt = mount === actor ? all : [actor];
  ask({ speaker: mount, mount, seated: hurt.filter((rider) => damageSaveDue({ militarySaddle: saddled, hasBothProficiencies: riderWaivers(rider).both })), reason: "onDamage" });
}

/**
 * What stands against a rider changing seats now, or null: a hostile mount, one
 * out of reach, or one that moved under a rider who holds neither proficiency.
 * @param {Rider} rider
 * @param {Actor.Implementation} mount
 * @param {"mount" | "dismount"} act
 * @returns {"hostile" | "tooFar" | "moving" | null}
 */
function seatBar(rider, mount, act) {
  const [from, to] = [attackerToken(rider), attackerToken(mount)];
  if (act === "mount" && from && to) {
    if (areEnemies(from, to) === true) return "hostile";
    const grid = to.parent?.grid;
    const reads = grid && from.parent === to.parent && ["square", "gridless"].includes(gridKindOf(grid.type) ?? "");
    if (reads && !isAdjacent({ attacker: bodyOf(from, grid), target: bodyOf(to, grid) })) return "tooFar";
  }
  const moved = mountState(act === "dismount" ? rider : null, mount) !== "stationary";
  return moved && !riderWaivers(rider).either ? "moving" : null;
}

/**
 * A rider getting on or down by hand in a fight: what stands against it
 * refuses a player and warns a Judge, and the chat says the action it takes.
 * @param {Rider | null} rider
 * @param {Actor.Implementation | null} mount
 * @param {"mount" | "dismount"} act
 * @returns {boolean | undefined}  false where it may not be done
 */
function onSeatChanging(rider, mount, act) {
  const token = rider && attackerToken(rider);
  if (!overlayEnabled() || !rider || !mount || !token || !fightOf(token)?.combat.started) return undefined;
  const names = { rider: rider.name, mount: mount.name };
  const bar = seatBar(rider, mount, act);
  if (bar) {
    notifyGuidance("warn", loc(`change.${bar}`, names));
    if (!game.user.isGM) return false;
  }
  const airborne = act === "dismount" && attackerToken(mount)?.movementAction === "fly";
  const lines = [loc(`change.${act}.${riderWaivers(rider).either ? "movement" : "attack"}`, { rider: escape(rider.name), mount: escape(mount.name) }), ...(airborne ? [loc("change.falls", { rider: escape(rider.name) })] : [])];
  ChatMessage.create(/** @type {ChatMessage.CreateData} */ ({ speaker: { alias: rider.name }, content: noticeCard("mounting", `<p>${lines.join(" ")}</p>`) })).catch((/** @type {unknown} */ error) => {
    console.error(`${MODULE_ID} | the action a rider spent could not be told`, error);
  });
  return undefined;
}

/**
 * Listen for what asks a save to stay mounted, and for a rider getting on or
 * down by hand. Each reads the world setting as it fires. The hit points'
 * listener reaches every client, and only the primary Judge's posts.
 */
export function registerSeat() {
  Hooks.on(/** @type {Hooks.HookName} */ (POST_ATTACK_HOOK), /** @type {(...args: never[]) => void} */ (automated("overlayMounted", onAttack)));
  Hooks.on(TURN_ENDED_HOOK, automated("overlayMounted", onTurnEnded));
  onHpFall(automated("overlayMounted", onHurt), { where: () => overlayEnabled() && isPrimaryGM() });
  Hooks.on(/** @type {Hooks.HookName} */ (/** @type {string} */ (MOUNT_HOOKS.CHANGING)), /** @type {(...args: never[]) => boolean | void} */ (automated("overlayMounted", onSeatChanging)));
}
