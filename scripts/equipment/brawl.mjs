// @ts-check
/* global Hooks */
/**
 * A strike with fist or foot (RR p. 305): the two rows an unarmed strike has in
 * the system's attack window. Strike with trades the fist's die for the kick's,
 * at its penalty; Damage to says whose hit points the hit's Apply writes, and
 * opens on the striker's where a creature in no more than light armor, without
 * Unarmed Fighting (RR p. 121), strikes one in medium or heavy.
 *
 * The kick's die and penalty are imported; without the die the kick cannot be
 * picked.
 */
import { MODULE_ID, LANG, EFFECT_DOMAINS } from "./constants.mjs";
import { isUnarmedStrike } from "./actions.mjs";
import { ATTACK_DIALOG, placeAbove, segmentedRow } from "./attack-row.mjs";
import { wornArmourType } from "./containers.mjs";
import { hasEffectFlag } from "./effects.mjs";
import { asUnarmedDie } from "./gear-rules-figure.mjs";
import { RULEDATA_DOC } from "./overlays/scavenged.mjs";
import { armorRank } from "./proficiency.mjs";
import { addAttackContributor, attackInFlight } from "../lib/patches/attack-throw.mjs";
import { ensure, optTable, peeking } from "../lib/tables.mjs";
import { makeLoc, numOrNull } from "../lib/util.mjs";

/** @typedef {{label: string, value: number | string}} Row */

/**
 * The attack in flight as this feature reads and marks it (`attackContext`).
 * @typedef {object} AttackCtx
 * @property {Actor.Implementation} actor
 * @property {TokenDocument.Implementation | null} token
 * @property {Item.Implementation | null} item
 * @property {Actor.Implementation | null} targetActor
 * @property {string | null} type
 * @property {boolean} [kick]
 * @property {"target" | "striker"} [hurts]  the window's choice, dropped with the target it was made for
 */

/** The `equipment` table of the kick. */
const KICK_TABLE = "brawlingKick";
const ROW_CLASS = "acks-extras-brawl";
const BRAWL_PREFIX = `${LANG}.brawl`;
const loc = makeLoc(BRAWL_PREFIX);

/**
 * The kick's imported figures, each null where it was not read.
 * @returns {{die: string | null, penalty: number | null}}
 */
function kickFigures() {
  const row = /** @type {{die?: unknown, attack?: unknown} | null} */ (optTable(RULEDATA_DOC, KICK_TABLE) ?? null);
  return { die: asUnarmedDie(row?.die), penalty: numOrNull(row?.attack) };
}

/**
 * Whether the target's armor turns the strike on its maker.
 * @param {AttackCtx} ctx
 * @returns {boolean}
 */
function armorTurns({ actor, targetActor }) {
  if (!targetActor || hasEffectFlag(actor, EFFECT_DOMAINS.UNARMED_FIGHTING)) return false;
  const light = armorRank("light");
  return armorRank(wornArmourType(targetActor)) > light && armorRank(wornArmourType(actor)) <= light;
}

/**
 * Whose hit points the hit writes: the window's choice, else what the armor says.
 * @param {AttackCtx} ctx
 * @returns {"target" | "striker"}
 */
const hurtsOf = (ctx) => ctx.hurts ?? (armorTurns(ctx) ? "striker" : "target");

/**
 * The strike an item's owner is making with it, or null.
 * @param {unknown} actor
 * @returns {AttackCtx | null}
 */
function strikeOf(actor) {
  /** @type {unknown} */
  const flight = attackInFlight(actor);
  const ctx = /** @type {AttackCtx | null} */ (flight);
  return ctx && isUnarmedStrike(ctx.item) ? ctx : null;
}

const contributor = Object.freeze({
  ready: () => ensure(RULEDATA_DOC, [KICK_TABLE]),
  /**
   * @param {AttackCtx} ctx
   * @param {string} _type
   * @param {Row[]} rows
   * @returns {Row[]}
   */
  attack(ctx, _type, rows) {
    const penalty = ctx.kick ? kickFigures().penalty : null;
    return penalty ? [...rows, { label: loc("with.kick"), value: penalty }] : rows;
  },
  /**
   * @param {Item.Implementation} item
   * @param {string} _mode
   * @param {string} formula
   * @returns {string}
   */
  damageFormula: (item, _mode, formula) => (strikeOf(item.parent)?.kick ? (kickFigures().die ?? formula) : formula),
  /**
   * @param {AttackCtx} ctx
   * @param {string} _type
   * @param {[string, unknown][]} marks
   * @returns {[string, unknown][]}
   */
  hitMarks: (ctx, _type, marks) => (isUnarmedStrike(ctx.item) && hurtsOf(ctx) === "striker" ? [...marks, ["targetUuid", (ctx.token ?? ctx.actor).uuid], ["turned", true]] : marks),
});

/**
 * Write the two rows above the direction in an unarmed strike's window.
 * @param {HTMLElement} element
 * @param {AttackCtx} ctx
 */
function writeRows(element, ctx) {
  const direction = placeAbove(element, ROW_CLASS);
  if (!direction) return;
  const strike = segmentedRow({
    name: "acksExtrasStrike",
    label: loc("with.label"),
    tip: loc(kickFigures().die ? "with.tip" : "with.blank"),
    options: [{ value: "punch", label: loc("with.punch") }, { value: "kick", label: loc("with.kick"), off: !kickFigures().die }],
    value: ctx.kick ? "kick" : "punch",
  });
  const hurt = segmentedRow({
    name: "acksExtrasHurts",
    label: loc("hurts.label"),
    tip: loc("hurts.tip"),
    options: ["target", "striker"].map((value) => ({ value, label: loc(`hurts.${value}`) })),
    value: hurtsOf(ctx),
  });
  strike.row.addEventListener("change", () => {
    ctx.kick = strike.picked() === "kick";
  });
  hurt.row.addEventListener("change", () => {
    ctx.hurts = hurt.picked() === "striker" ? "striker" : "target";
  });
  for (const { row } of [strike, hurt]) {
    row.classList.add(ROW_CLASS);
    direction.before(row);
  }
}

/**
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {HTMLElement} element
 * @param {{actor?: Actor.Implementation}} context
 * @param {{parts?: string[]}} options
 */
function onRenderDialog(app, element, context, options) {
  if (!app.options.classes.includes(ATTACK_DIALOG) || (options.parts && !options.parts.includes("options"))) return;
  try {
    const ctx = strikeOf(context.actor);
    if (ctx) {
      peeking(() => {
        writeRows(element, ctx);
      });
    }
  } catch (error) {
    console.error(`${MODULE_ID} | the attack window's rows for an unarmed strike could not be written; the armor worn still counts`, error);
  }
}

/** Take the unarmed strike's seat at the attack throw and in its window. */
export function installBrawl() {
  addAttackContributor(contributor);
  Hooks.on("renderApplicationV2", onRenderDialog);
}
