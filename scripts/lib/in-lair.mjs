// @ts-check
/* global CONST, game, fromUuidSync, Hooks */
/**
 * Whether somebody is in their lair, and the one place that marks it by hand. The mark
 * has one home for each kind of body: a deployed body's is on its group's stack, so it
 * holds however the bodies are sent out and gathered; a person's or a linked creature's
 * is on the roster row that names them; anyone else's is a flag on the actor itself.
 * A mark nobody has set is null and follows the ground the home is on (`lair-ground.mjs`);
 * a body put on a map takes the answer with it from then on.
 */
import { MODULE_ID } from "./constants.mjs";
import { isLairRow, lairOf } from "./lair-logic.mjs";
import { GROUP_FLAG, STACK_FLAG, groupTree, isGroupActor } from "./group-logic.mjs";
import { standsAgain } from "./place.mjs";
import { isLocation } from "./place-kind.mjs";
import { inService, isMonsterChassis } from "./actor-read.mjs";
import { ACTOR_TYPE } from "./vocab.mjs";
import { docOf, elementOf } from "./util.mjs";
import { automated, automationOn, unswitched } from "./automations.mjs";
import { lairAt, lairOfPlace } from "./lair-ground.mjs";
import { throwLair } from "./occupant-count.mjs";
import { renderRollCard } from "./roll-card.mjs";
import { postToJudges } from "./roll-audience.mjs";
import { tokenCentre } from "./token-centre.mjs";

/** The flag of an actor that neither a stack nor a roster speaks for. */
export const IN_LAIR_FLAG = "inLair";

/** @typedef {{key: string, lair?: boolean | null, template?: {uuid?: string | null} | null, size?: {current?: number}}} Stack */
/** @typedef {{uuid: string, lair?: boolean | null}} Row */
/** @typedef {{getFlag?: (scope: string, key: string) => unknown, baseActor?: Being | null}} BodyToken */
/** @typedef {{uuid?: string, type?: string, isToken?: boolean, isOwner?: boolean, hasPlayerOwner?: boolean, token?: BodyToken | null, system?: {stacks?: Stack[], roster?: Row[], toObject?: () => {stacks: Stack[], roster: Row[]}}, getFlag?: (scope: string, key: string) => unknown, update?: (changes: Record<string, unknown>) => Promise<unknown>}} Being */

/**
 * The group and stack a deployed body came out of, or null.
 * @param {Being} being
 * @returns {{group: Being, stack: Stack} | null}
 */
function stackOfBody(being) {
  const uuid = being.isToken ? being.token?.getFlag?.(MODULE_ID, GROUP_FLAG) : "";
  const group = typeof uuid === "string" && uuid ? /** @type {Being | null} */ (/** @type {unknown} */ (fromUuidSync(uuid))) : null;
  const key = being.token?.getFlag?.(MODULE_ID, STACK_FLAG);
  const stacks = group?.system?.stacks ?? [];
  const stack = key ? stacks.find((s) => s.key === key) : stacks[0];
  return group && stack ? { group, stack } : null;
}

/**
 * The places whose roster names this one body. A creature many tokens copy is none: its row
 * says where that row's bodies are, not where every token of it is.
 * @param {Being} being
 * @returns {Being[]}
 */
function homesOf(being) {
  const base = being.isToken ? being.token?.baseActor : being;
  if (!base?.uuid || standsAgain(base)) return [];
  const { actors } = /** @type {{actors?: Iterable<Being>}} */ (/** @type {unknown} */ (game));
  return [...(actors ?? [])].filter((place) => isLocation(/** @type {never} */ (place)) && place.system?.roster?.some((row) => row.uuid === base.uuid));
}

/**
 * Does the ground speak for this one: nobody's own, neither a player's nor in anyone's service?
 * One the world does not hold is a creature out of a book, and it does.
 * @param {unknown} actor
 */
function ofGround(actor) {
  const being = /** @type {Being | null} */ (actor);
  return !being?.hasPlayerOwner && !inService(/** @type {never} */ (being));
}

/** Does any of these places stand on ground that is a lair? */
const homeSays = (/** @type {Being[]} */ homes) => homes.some((place) => lairOfPlace(place) === "in");

/**
 * Is a stack in its lair: as it is marked, else as the ground of the group's home says, which speaks for no player's own.
 * @param {unknown} given the group
 * @param {unknown} stack
 * @returns {boolean}
 */
export function stackIn(given, stack) {
  const group = /** @type {Being} */ (given);
  return /** @type {Stack} */ (stack).lair ?? (ofGround(group) && homeSays(homesOf(group)));
}

/**
 * Is this actor in its lair? A group is where any of its living bodies are, those of the groups inside it included.
 * @param {unknown} actor
 * @returns {boolean}
 */
export function inLair(actor) {
  const being = /** @type {Being | null | undefined} */ (actor);
  if (!being) return false;
  if (isGroupActor(being)) {
    const tree = /** @type {Being[]} */ (groupTree(being));
    return (tree.length > 0 ? tree : [being]).some((group) => group.system?.stacks?.some((stack) => (stack.size?.current ?? 0) > 0 && stackIn(group, stack)));
  }
  const body = stackOfBody(being);
  if (body) return stackIn(body.group, body.stack);
  const base = being.isToken ? being.token?.baseActor : being;
  const homes = homesOf(being);
  if (homes.length > 0) return homes.some((place) => place.system?.roster?.some((row) => row.uuid === base?.uuid && (row.lair ?? (ofGround(base) && homeSays([place])))));
  return Boolean(being.getFlag?.(MODULE_ID, IN_LAIR_FLAG));
}

/**
 * The mark a creature gives the stack made of it: its own flag, "not" included, null for none.
 * @param {unknown} actor
 * @returns {boolean | null}
 */
export function markFor(actor) {
  const held = /** @type {Being} */ (actor).getFlag?.(MODULE_ID, IN_LAIR_FLAG);
  return typeof held === "boolean" ? held : inLair(actor) || null;
}

/**
 * Is a roster row in its lair: as it is marked, else as the place's ground says? A group's row answers by the group itself, which its token and its sheet mark too.
 * @param {unknown} place
 * @param {{uuid: string}} row
 * @returns {boolean}
 */
export function rowInLair(place, row) {
  const group = docOf(row.uuid);
  if (!isGroupActor(/** @type {never} */ (group))) {
    const { lair } = /** @type {Row} */ (row);
    return isLairRow(place, row) || (lair ?? (ofGround(group) && homeSays([/** @type {Being} */ (place)])));
  }
  return inLair(group) || row.uuid === lairOf(/** @type {never} */ (place))?.group;
}

/**
 * Are a stack's bodies marked?
 * @param {unknown} stack
 * @returns {boolean}
 */
export const stackLair = (stack) => Boolean(/** @type {Stack | null | undefined} */ (stack)?.lair);

/**
 * The press of a stack's own mark on the group sheet.
 * @param {unknown} group
 * @param {unknown} stackKey
 * @param {unknown} button the pressed control, which says how it stood
 */
export async function pressStackLair(group, stackKey, button) {
  const { ariaPressed } = /** @type {HTMLElement} */ (button);
  if (typeof stackKey === "string" && stackKey) await markStacks(/** @type {Being} */ (group), ariaPressed !== "true", stackKey);
}

/**
 * Mark a group's stacks, one or all.
 * @param {Being} group
 * @param {boolean} on
 * @param {string} [stackKey] the one stack; blank for all
 */
async function markStacks(group, on, stackKey = "") {
  const stacks = group.system?.toObject?.().stacks ?? [];
  for (const stack of stacks) if (!stackKey || stack.key === stackKey) stack.lair = on;
  await group.update?.({ "system.stacks": stacks });
}

/**
 * Mark a person's row on every roster that names them.
 * @param {Being[]} homes
 * @param {string} uuid
 * @param {boolean} on
 */
async function markRows(homes, uuid, on) {
  for (const place of homes) {
    const roster = place.system?.toObject?.().roster ?? [];
    for (const row of roster) if (row.uuid === uuid) row.lair = on;
    await place.update?.({ "system.roster": roster });
  }
}

/**
 * Mark an actor as in its lair, or not, where its mark is kept. A body's mark is its whole stack's.
 * @param {unknown} actor
 * @param {boolean} on
 */
export async function setInLair(actor, on) {
  const being = /** @type {Being} */ (actor);
  if (isGroupActor(being)) {
    const tree = /** @type {Being[]} */ (groupTree(being));
    for (const group of tree.length > 0 ? tree : [being]) if (group.isOwner) await markStacks(group, on);
    return;
  }
  const body = stackOfBody(being);
  if (body) {
    await markStacks(body.group, on, body.stack.key);
    return;
  }
  // The flag follows the rows, so the mark is as it was left once nothing lists them.
  const homes = homesOf(being);
  const base = being.isToken ? being.token?.baseActor : being;
  if (homes.length > 0) await markRows(homes, base?.uuid ?? "", on);
  const own = homes.length > 0 ? base : being;
  if (own?.isOwner) await own.update?.({ [`flags.${MODULE_ID}.${IN_LAIR_FLAG}`]: on });
}

/** @typedef {{actor?: Being | null, parent: Scene | null, _source: object, x: number, y: number, elevation?: number, level?: string, disposition?: number, getFlag?: (scope: string, key: string) => unknown}} Placed a token as it was put down */

/**
 * What a token's own spot, else its home, answers for one kind of body: true or false, or null where neither states it.
 * A stated throw is thrown here and shown to the Judges.
 * @param {Placed} token
 * @param {{home: Being, source: unknown, name: string}} who whose home is asked, and the creature whose chance is thrown
 * @returns {Promise<boolean | null>}
 */
async function answerOf(token, { home, source, name }) {
  const { parent: scene } = token;
  if (!scene) return null;
  const here = lairAt({ scene, point: tokenCentre(/** @type {never} */ (token), scene, /** @type {never} */ (token._source)), elevation: token.elevation ?? 0, level: token.level });
  const says = here || homesOf(home).map((place) => lairOfPlace(place)).find(Boolean);
  if (says !== "roll") return says ? says === "in" : null;
  const thrown = automationOn("automateLairThrow") ? await throwLair(/** @type {never} */ (source)) : null;
  if (!thrown) return null;
  await postToJudges({
    speaker: { alias: name },
    rolls: [thrown.die],
    content: renderRollCard({
      title: game.i18n.localize("ACKS-LIB.inLair.label"),
      bare: true,
      sections: [{ rows: [{ name, detail: game.i18n.format("ACKS-LIB.inLair.chance", { chance: String(thrown.chance) }), total: String(thrown.die.total), outcome: game.i18n.localize(thrown.inLair ? "ACKS-LIB.inLair.label" : "ACKS-LIB.inLair.away"), emphasis: "neutral" }] }],
    }),
  });
  return thrown.inLair;
}

/** Can this one be at home anywhere: a creature, a counted group, or a person no player owns? */
const canLair = (/** @type {Being} */ actor) => isGroupActor(actor) || isMonsterChassis(actor) || (actor.type === ACTOR_TYPE.character && !actor.hasPlayerOwner);

/** Does the ground mark whoever this token stands for? Not a friend of the party, and only on a Judge's seat. */
const groundMarks = (/** @type {Placed} */ token, /** @type {Being} */ who) => game.user.isGM && ofGround(who) && token.disposition !== CONST.TOKEN_DISPOSITIONS.FRIENDLY;

/**
 * Mark an unmarked stack as the ground its bodies were put on says.
 * @param {unknown} given the group
 * @param {string} stackKey
 * @param {unknown} token one of the bodies' tokens
 */
export async function settleStack(given, stackKey, token) {
  const group = /** @type {Being & {name?: string}} */ (given);
  const placed = /** @type {Placed} */ (token);
  const stack = group.system?.stacks?.find(({ key }) => key === stackKey);
  if (!stack || (stack.lair ?? null) !== null || !groundMarks(placed, group)) return;
  const source = docOf(stack.template?.uuid ?? "") ?? placed.actor;
  const answer = await answerOf(placed, { home: group, source, name: /** @type {{name?: string} | null} */ (source)?.name ?? group.name ?? "" });
  if (answer !== null) await markStacks(group, answer, stackKey);
}

/**
 * Mark whoever a Judge puts on a map as its ground says, where nothing marks them yet.
 * A body out of a group is its stack's (`settleStack`).
 * @param {Placed} token
 */
async function settleToken(token) {
  const { actor } = token;
  if (!actor || !canLair(actor) || token.getFlag?.(MODULE_ID, GROUP_FLAG) || !groundMarks(token, actor)) return;
  if (isGroupActor(actor)) {
    for (const group of /** @type {Being[]} */ (groupTree(actor))) for (const { key } of group.system?.stacks ?? []) await settleStack(group, key, token);
    return;
  }
  const base = actor.isToken ? actor.token?.baseActor : actor;
  const rows = homesOf(actor).flatMap((place) => place.system?.roster?.filter((row) => row.uuid === base?.uuid) ?? []);
  if (rows.some((row) => typeof row.lair === "boolean") || typeof actor.getFlag?.(MODULE_ID, IN_LAIR_FLAG) === "boolean") return;
  const answer = await answerOf(token, { home: actor, source: actor, name: /** @type {{name?: string}} */ (actor).name ?? "" });
  if (answer !== null) await setInLair(actor, answer);
}

const HUD_CLASS = "acks-extras-lair-hud";

/**
 * Draw the lair mark into a token's HUD, for the Judge: on a creature, a counted group or a person no player owns, and on a player's own while the mark stands.
 * @param {{object?: {document?: {actor?: Being | null}} | null}} hud
 * @param {unknown} html
 */
function drawHud(hud, html) {
  const actor = hud.object?.document?.actor;
  const root = elementOf(/** @type {never} */ (html));
  if (!game.user.isGM || !actor || !root || root.querySelector(`.${HUD_CLASS}`)) return;
  if (!canLair(actor) && !(actor.type === ACTOR_TYPE.character && inLair(actor))) return;
  const button = document.createElement("button");
  button.type = "button";
  button.dataset["tooltip"] = "ACKS-LIB.inLair.hudTip";
  button.setAttribute("aria-label", game.i18n.localize("ACKS-LIB.inLair.label"));
  button.innerHTML = '<i class="fa-solid fa-mound acks-extras-gi--cave-entrance" inert></i>';
  const show = () => {
    const on = inLair(actor);
    button.className = `control-icon ${HUD_CLASS}${on ? " active" : ""}`;
    button.setAttribute("aria-pressed", String(on));
  };
  show();
  button.addEventListener("click", (event) => {
    event.preventDefault();
    void setInLair(actor, !inLair(actor)).then(show);
  });
  (root.querySelector(".col.right") ?? root).append(button);
}

/** Register the token HUD's mark and the marking of whoever is put on a map. Called once, at `ready`. */
export function installInLair() {
  Hooks.on("renderTokenHUD", unswitched((hud, html) => {
    drawHud(/** @type {never} */ (hud), html);
  }));
  Hooks.on("createToken", automated("automateLairGround", (token, _options, userId) => {
    if (userId === game.user.id && game.user.isGM) void settleToken(/** @type {Placed} */ (/** @type {unknown} */ (token)));
  }));
}
