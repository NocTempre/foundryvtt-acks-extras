// @ts-check
/* global CONFIG, ChatMessage, foundry, game */
/**
 * Core patch: the adventuring throws the Judge makes in secret (RR 265) are
 * posted blind.
 *
 * Core's `rollAdventuring` builds its roll with no blind flag and takes no
 * option that sets one. Every sheet's adventuring row — the system's, this
 * module's, the Follower Card's — ends in that method, so the wrapper is the
 * one place a secret throw is told from the rest. A secret throw is rolled
 * through `rollThrow` and posted here, on the system's own card, by
 * `postSecretThrow` like every other secret throw: the public line, which
 * throw and by whom, where the actor has a player owner, then the card to
 * every GM in Foundry's `blind` mode from any seat. Foundry shows a blind
 * message's author `???` in place of its content unless the author is a GM,
 * and the card's body carries the mark core's render hook withholds. The card
 * carries no roll, as core's carries none: a whisper that does is shown to
 * every seat as a placeholder. Every other throw runs core's roll.
 *
 * This is the method's one wrapper, so what else reaches an adventuring throw
 * rides it: both paths run inside `withAdventuringConditions`, which holds the
 * creature's conditions on the stored target while it is read, and both are
 * judged by the natural die (`system-throw.mjs`).
 *
 * See docs/lib/DECISIONS.md, "The throws the Judge makes in secret are posted
 * blind by the adventuring throw's one wrapper".
 */
import { MODULE_ID } from "../constants.mjs";
import { rollDetailsDialog, skipDialogFor, situationalLabel } from "../roll-dialog.mjs";
import { postInChatMode, postSecretThrow } from "../roll-audience.mjs";
import { autoVerdict, rollThrow } from "../throws.mjs";
import { linedCard, settledCard, withNaturalDie } from "./system-throw.mjs";
import { askThrow, editedThrow, savedChange } from "../throw-dialog.mjs";
import { withAdventuringConditions } from "../status-effects.mjs";
import { withLegacyRollModes } from "../legacy-roll-modes.mjs";
import { hasAdventuring } from "../capabilities.mjs";
import { escape as esc } from "../util.mjs";
import { isRecord } from "../sheet-rows.mjs";

/** @typedef {"listening" | "searching"} SecretKey */

/** @typedef {{id: string, source: string}} Press a sheet's row pressed: the id its saved change is kept under, and where its figure comes from */

/** @typedef {{event?: Event | undefined, target?: number | undefined, proficient?: boolean | undefined, press?: Press | undefined}} RollOptions what the system's adventuring throw is given; `proficient`, whether the thrower is proficient, read off the Adventuring proficiency where it is not given */

/** @typedef {[RollOptions?, ...unknown[]]} RollArgs the arguments after the key */

/** @typedef {(advKey: string, ...rest: RollArgs) => unknown} WrappedRoll the method wrapped, bound to its actor */

/** @typedef {(this: Actor.Stored, advKey: string, ...rest: RollArgs) => unknown} RollAdventuring */

/** @typedef {{rollAdventuring?: RollAdventuring}} ActorProto */

/**
 * The `system.adventuring` keys whose throw is the Judge's to make in secret (RR 265).
 * @type {readonly SecretKey[]}
 */
export const SECRET_ADVENTURING = Object.freeze(["listening", "searching"]);

/** The system's own throw card; its `.blindable` body is what core's render hook withholds. */
const CARD_TEMPLATE = "systems/acks/templates/chat/roll-result.hbs";

/**
 * Whether a throw's key is one made in secret.
 * @param {string} advKey
 * @returns {advKey is SecretKey}
 */
const isSecretKey = (advKey) => SECRET_ADVENTURING.some((key) => key === advKey);

/**
 * Core's config, read for the Actor document class, which is absent before the system sets it.
 * @returns {{Actor?: {documentClass?: {prototype?: Actor}}}}
 */
function actorConfig() {
  return CONFIG;
}

/**
 * The figure an actor throws an adventuring check against, as the system stores it.
 * @param {Actor.Stored} actor
 * @param {string} advKey
 * @returns {number | null | undefined}
 */
function storedTarget(actor, advKey) {
  const system = actor.system;
  /** @type {unknown} */
  const adventuring = "adventuring" in system ? system.adventuring : undefined;
  const stored = isRecord(adventuring) ? adventuring[advKey] : undefined;
  return typeof stored === "number" || stored === null ? stored : undefined;
}

/**
 * Whether Dice So Nice has put its dice box on the game.
 * @returns {boolean}
 */
const hasDiceBox = () => "dice3d" in game && Boolean(game.dice3d);

/**
 * What a throw is made with once whoever asked has answered: a `press` rolls at once
 * with its saved change, or opens the board on a right click; any other caller's
 * dialog states the visibility and asks for a situational modifier, unless the system's skip key is held.
 * @param {Actor.Stored} actor
 * @param {string} title
 * @param {number | null | undefined} target
 * @param {{event?: Event | undefined, press?: Press | undefined}} how
 * @returns {Promise<{asked: {value: number, label: string} | null, target: number | null | undefined, changed: string} | null>} null when nothing is to be rolled
 */
async function askedOf(actor, title, target, { event, press }) {
  if (press) {
    const { id, source } = press;
    const edit = await askThrow({ title, name: actor.name, source, target: target ?? null, blank: true, holder: actor, id, event });
    return edit && editedThrow({ target: target ?? null }, edit, savedChange(actor, id));
  }
  if (skipDialogFor(event)) return { asked: null, target, changed: "" };
  const answer = await rollDetailsDialog({ title, formula: "1d20", messageMode: "blind", lockMode: true });
  return answer && { asked: { value: Math.trunc(answer.bonus) || 0, label: situationalLabel() }, target, changed: "" };
}

/**
 * Make one adventuring throw and post it on the system's card, blind where it
 * is a secret one. The target is read before anything is awaited, so a shift
 * held across the call is the figure thrown against.
 *
 * The wrapper's own route for a secret key and for a sheet's `press`. A figure stated by the caller
 * reaches it through the wrapper, which holds it on the stored field.
 *
 * @param {Actor.Stored} actor
 * @param {string} advKey
 * @param {object} [opts]
 * @param {Event | undefined} [opts.event]    the gesture that asked, read for the skip key
 * @param {boolean | undefined} [opts.proficient]
 * @param {Press | undefined} [opts.press]
 * @returns {Promise<Awaited<ReturnType<typeof rollThrow>>["roll"] | undefined>} the Roll, or undefined when the dialog is
 *   closed — what core's own roll answers
 */
async function rollOwnAdventuring(actor, advKey, { event, proficient, press } = {}) {
  const stored = storedTarget(actor, advKey);
  const secret = isSecretKey(advKey);
  const title = game.i18n.format("ACKS.roll.adventuring", { adventuring: game.i18n.localize(`ACKS.adventuring.${advKey}`) });
  const said = await askedOf(actor, title, stored, { event, press });
  if (!said) return undefined;
  const { asked, target, changed } = said;
  // The Roll carries its target where core's does, for a caller that reads it.
  const rollData = { roll: { target, blindroll: secret } };
  // The system's own adventuring throw rolls the plain die and so does its open twin.
  const { roll, natural, total } = await rollThrow({
    formula: "1d20",
    asked,
    data: rollData,
  });
  const success = target !== undefined && (target !== null || !press) && total >= (target ?? 0);
  const lines = [press?.source ?? "", changed].filter(Boolean);
  const dice = await roll.render();

  let content;
  try {
    content = await foundry.applications.handlebars.renderTemplate(CARD_TEMPLATE, {
      title,
      data: { actor: { img: actor.img }, ...rollData },
      result: { isSuccess: success, isFailure: !success, target },
      rollACKS: dice,
    });
    content = linedCard(settledCard(content, { title, proficient }) ?? content, title, lines);
  } catch (error) {
    // A moved or renamed core template costs the throw its banner, never its
    // secrecy: the stand-in keeps the body core's hook withholds.
    console.error(`${MODULE_ID} | could not render ${CARD_TEMPLATE}; posting the throw without its card`, error);
    const word = game.i18n.localize((autoVerdict(natural, { proficient }) ?? success) ? "ACKS.Success" : "ACKS.Failure");
    content = `<h2>${esc(title)}</h2><div class="blindable" data-blind="${secret}"><b>${esc(word)}</b> (${esc(target)})${lines.map((line) => `<div>${esc(line)}</div>`).join("")}${dice}</div>`;
  }
  if (!secret) {
    await postInChatMode({ speaker: ChatMessage.getSpeaker({ actor }), content, rolls: [/** @type {Roll} */ (/** @type {unknown} */ (roll))] });
    return roll;
  }

  await postSecretThrow({
    actor,
    notice: game.i18n.localize(`ACKS.adventuring.${advKey}`),
    speaker: ChatMessage.getSpeaker({ actor }),
    content,
    // The dice are shown through Dice So Nice; the card carries no Roll.
    rolls: [/** @type {Roll} */ (/** @type {unknown} */ (roll))],
    // Core's own cue when no dice box plays one.
    ...(hasDiceBox() ? {} : { sound: CONFIG.sounds.dice }),
  });
  return roll;
}

/**
 * MIXED form: a secret throw and a sheet's `press` are made here and core's roll is not called;
 * every other throw is core's. Either runs with the creature's conditions
 * held on the target. `options.target` is a figure to throw against in place
 * of the stored one, before conditions: it is held on the stored field with the
 * conditions applied, so core's roll and the secret roll both read it there and
 * the conditions count once.
 * @this {Actor.Stored}
 * @param {WrappedRoll} wrapped
 * @param {string} advKey
 * @param {RollArgs} rest
 * @returns {unknown}
 */
function onRollAdventuring(wrapped, advKey, ...rest) {
  const [options] = rest;
  const proficient = options?.proficient ?? hasAdventuring(this);
  const title = game.i18n.format("ACKS.roll.adventuring", { adventuring: game.i18n.localize(`ACKS.adventuring.${advKey}`) });
  const roll = isSecretKey(advKey) || options?.press
    ? () => rollOwnAdventuring(this, advKey, { event: options?.event, proficient, press: options?.press })
    : () => withLegacyRollModes(() => withNaturalDie(this, { title, proficient }, () => wrapped(advKey, ...rest)));
  const target = options?.target;

  return withAdventuringConditions(this, advKey, roll, target === undefined ? {} : { target });
}

/**
 * Install at `ready`, when the system's Actor class is final. A registration
 * that fails leaves adventuring throws the system's own and costs nothing
 * else.
 */
export function installAdventuringRollPatch() {
  const proto = /** @type {ActorProto | undefined} */ (actorConfig().Actor?.documentClass?.prototype);
  if (typeof proto?.rollAdventuring !== "function") {
    console.warn(`${MODULE_ID} | no Actor#rollAdventuring to wrap; adventuring throws stay the system's own.`);
    return;
  }
  try {
    if (globalThis.libWrapper?.register) {
      globalThis.libWrapper.register(MODULE_ID, "CONFIG.Actor.documentClass.prototype.rollAdventuring", onRollAdventuring, "MIXED");
      return;
    }
    const original = proto.rollAdventuring;
    /**
     * @this {Actor.Stored}
     * @param {string} advKey
     * @param {RollArgs} rest
     * @returns {unknown}
     */
    proto.rollAdventuring = function rollAdventuring(advKey, ...rest) {
      return onRollAdventuring.call(this, (key, ...inner) => original.call(this, key, ...inner), advKey, ...rest);
    };
  } catch (error) {
    console.error(`${MODULE_ID} | could not wrap rollAdventuring; adventuring throws stay the system's own`, error);
  }
}
