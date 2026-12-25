// @ts-check
/* global ChatMessage, game, Hooks */
/**
 * Clambering onto a larger creature (RR p. 305), beyond what every maneuver
 * does (`overlays/maneuvers.mjs`, `maneuver-save.mjs`): the creature has to be
 * the larger, and a holder of Climbing throws it before the attack, where a
 * made throw waives the penalty. The attack window shows the throw's result
 * and takes the hand's in its place.
 */
import { automated } from "../lib/automations.mjs";
import { LANG } from "./constants.mjs";
import { maneuverMods, overlayEnabled } from "./overlays/maneuvers.mjs";
import { classifyWeapon } from "./profiles.mjs";
import { ATTACK_DIALOG, placeAbove, segmentedRow } from "./attack-row.mjs";
import { sizeRank } from "../lib/actor-read.mjs";
import { holdsAbility } from "../lib/capabilities.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { addAttackContributor, attackInFlight } from "../lib/patches/attack-throw.mjs";
import { askThrows } from "../lib/throw-dialog.mjs";
import { makeLoc } from "../lib/util.mjs";

/**
 * The attack in flight as this feature reads and marks it (`attackContext`).
 * @typedef {object} AttackCtx
 * @property {Actor.Implementation} actor
 * @property {Item.Implementation | null} item
 * @property {Actor.Implementation | null} targetActor
 * @property {string | null} targetName
 * @property {string | null} maneuver
 * @property {{skipDialog?: boolean}} options
 * @property {boolean} [climbed]  whether the Climbing throw was made; absent for one who does not hold it
 */

/** @typedef {{label: string, value: number | string}} Row */

const CLAMBER = "clamber";
/**
 * The maneuvers whose hit leaves its card nothing to apply. An overrun's stays, for a target that saves and blocks (RR p. 306).
 * @type {ReadonlySet<string | null>}
 */
const HARMLESS = new Set([CLAMBER, "wrestling"]);
const ROW_CLASS = "acks-extras-clamber";
const CLAMBER_PREFIX = `${LANG}.clamber`;
const loc = makeLoc(CLAMBER_PREFIX);

/**
 * @param {AttackCtx} ctx
 * @returns {boolean}
 */
const isClamber = (ctx) => ctx.maneuver === CLAMBER && overlayEnabled();

/**
 * Roll the attacker's Climbing throw and post it. Null where they do not hold
 * it or its figure is not known, "closed" where its board was.
 * @param {Actor.Implementation} actor
 * @param {boolean} board  whether the throw's own board is asked first
 * @returns {Promise<boolean | "closed" | null>}
 */
async function climbFirst(actor, board) {
  const { CLIMB_CHECK } = await import("../formation/crossing-logic.mjs");
  const check = { ...CLIMB_CHECK, label: `${CLAMBER_PREFIX}.climb` };
  if (!holdsAbility(actor, CLIMB_CHECK.capability, CLIMB_CHECK.pattern)) return null;
  const { checkThrowRow, rollCheckFor } = await import("../formation/party-rolls.mjs");
  const { renderRollCard } = await import("../lib/roll-card.mjs");
  const { postInChatMode } = await import("../lib/roll-audience.mjs");
  const thrower = /** @type {Actor.Stored} */ (actor);
  const asked = board ? checkThrowRow(CLAMBER, thrower, check) : null;
  const edits = asked && (await askThrows({ title: loc("climb"), rows: [asked] }));
  if (asked && !edits) return "closed";
  const rolled = await rollCheckFor(thrower, check, { edit: edits?.[CLAMBER] ?? null });
  const row = rolled?.row;
  if (!row) return null;
  const content = renderRollCard({
    title: loc("climb"),
    subtitle: actor.name,
    sections: [{ rows: [{
      name: row.name, detail: row.source, total: row.total, target: row.target, targetTooltip: row.sourceTip,
      outcome: loc(row.success ? "made" : "missed"), emphasis: row.success ? "success" : "failure",
    }] }],
    footnote: loc("cite"),
  });
  await postInChatMode(/** @type {ChatMessage.CreateData} */ ({ content, speaker: ChatMessage.getSpeaker({ actor: /** @type {Actor.Stored} */ (actor) }), rolls: [rolled.roll].filter(Boolean) }));
  return row.success;
}

const contributor = Object.freeze({
  /**
   * A creature known to be no larger refuses a player and warns a Judge.
   * @param {AttackCtx} ctx
   * @returns {boolean}
   */
  refuses(ctx) {
    if (!isClamber(ctx) || !ctx.targetActor) return false;
    const [mine, theirs] = [sizeRank(ctx.actor), sizeRank(ctx.targetActor)];
    if (mine === null || theirs === null || theirs > mine) return false;
    notifyGuidance("warn", loc("notLarger", { target: ctx.targetName ?? "" }));
    return !game.user.isGM;
  },
  /**
   * @param {AttackCtx} ctx
   * @returns {Promise<boolean>}  false where the Climbing throw's board was closed, which makes no attack
   */
  async prepare(ctx) {
    const climbed = isClamber(ctx) && ctx.climbed === undefined ? await climbFirst(ctx.actor, ctx.options.skipDialog !== true) : null;
    if (typeof climbed === "boolean") ctx.climbed = climbed;
    return climbed !== "closed";
  },
  /**
   * @param {AttackCtx} ctx
   * @param {string} _type
   * @param {Row[]} rows
   * @returns {Row[]}
   */
  attack(ctx, _type, rows) {
    if (!ctx.climbed || !isClamber(ctx) || !ctx.item) return rows;
    const penalty = maneuverMods(/** @type {Actor.Stored} */ (ctx.actor), classifyWeapon(ctx.item), CLAMBER)?.attackPenalty ?? 0;
    return penalty < 0 ? [...rows, { label: loc("waived"), value: -penalty }] : rows;
  },
  /**
   * @param {AttackCtx} ctx
   * @param {string} _type
   * @param {[string, unknown][]} marks
   * @returns {[string, unknown][]}
   */
  hitMarks: (ctx, _type, marks) => (overlayEnabled() && HARMLESS.has(ctx.maneuver) ? [...marks, ["harmless", true]] : marks),
});

/**
 * Write the Climbing row above the direction in the window's options.
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {HTMLElement} element
 * @param {{actor?: Actor.Implementation}} context
 * @param {{parts?: string[]}} options
 */
function onRenderDialog(app, element, context, options) {
  if (!app.options.classes.includes(ATTACK_DIALOG) || (options.parts && !options.parts.includes("options"))) return;
  /** @type {unknown} */
  const flight = attackInFlight(context.actor);
  const ctx = /** @type {AttackCtx | null} */ (flight);
  const direction = placeAbove(element, ROW_CLASS);
  if (!direction || ctx?.climbed === undefined) return;
  const { row, picked } = segmentedRow({
    name: "acksExtrasClamber",
    label: loc("climb"),
    tip: loc("tip"),
    options: ["made", "missed"].map((value) => ({ value, label: loc(value) })),
    value: ctx.climbed ? "made" : "missed",
  });
  row.classList.add(ROW_CLASS);
  row.addEventListener("change", () => {
    ctx.climbed = picked() === "made";
  });
  direction.before(row);
}

/** Take clambering's seat at the attack throw and in its window. */
export function installClamber() {
  addAttackContributor(contributor, "automateClambering");
  Hooks.on("renderApplicationV2", automated("automateClambering", onRenderDialog));
}
