// @ts-check
/* global Hooks */
/**
 * A missile or thrown attack near a melee: the row of the system's attack
 * window that says how the shot stands to one, and the rows it puts on the
 * throw (RR p. 297), Precise Shooting's part included (RR p. 116).
 *
 * How the shot stands is what the row says, else what the map shows
 * (`readShot`). Its figures are imported; one not imported adds no row and the
 * line under the choice says so. A shot the page rules out is still made: the
 * window and the card say so. A thrown flask may be aimed into a melee, at a
 * figure of its own that Precise Shooting spares (RR p. 298).
 */
import { automated } from "../lib/automations.mjs";
import { MODULE_ID, LANG, EFFECT_DOMAINS } from "./constants.mjs";
import { RULEDATA_DOC } from "./overlays/scavenged.mjs";
import { isSplashWeapon } from "./splash.mjs";
import { hasEffectFlag } from "./effects.mjs";
import { ATTACK_DIALOG, placeAbove, segmentedRow } from "./attack-row.mjs";
import { engineShotOf } from "./engine-carrier.mjs";
import { addAttackContributor, attackInFlight } from "../lib/patches/attack-throw.mjs";
import { abilityRank } from "../lib/capabilities.mjs";
import { attackMath, subjectOf } from "../lib/conditions.mjs";
import { bodyOf, engages, gridKindOf, nameSeen, standingOn } from "../lib/engagement.mjs";
import { citeOf, ensure, optTable, peeking } from "../lib/tables.mjs";
import { segmentTouchesRect } from "../lib/wall-geometry.mjs";
import { el, makeLoc, numOrNull } from "../lib/util.mjs";

/** @typedef {"clear" | "past" | "engaged" | "facing"} ShotKind  nothing in the way, past an engaged ally, at a target engaged with an ally, at a target engaging the shooter */

/** @typedef {{kind: ShotKind, by: TokenDocument.Implementation | null, unread?: boolean}} Shot  `by` the ally the kind rests on; `unread` where the map cannot be read */

/** @typedef {{past: number | null, engaged: number | null, eachRank: number | null, coverIgnored: number | null, flask: number | null}} ShotFigures */

/** @typedef {{label: string, value: number | string}} Row */

/**
 * The attack in flight as this feature reads and marks it (`attackContext`).
 * @typedef {object} AttackCtx
 * @property {Actor.Implementation} actor
 * @property {TokenDocument.Implementation | null} token
 * @property {TokenDocument.Implementation | null} target
 * @property {Item.Implementation | null} item
 * @property {Actor.Implementation | null} targetActor
 * @property {string | null} targetName
 * @property {string | null} type
 * @property {ShotKind} [meleeShot]  the window's choice, dropped with the target it was made for
 */

/** The `equipment` table of the shot's figures. */
const SHOT_TABLE = "shotNearMelee";
/** The table of a thrown flask, whose own figure it holds. */
const FLASK_TABLE = "splashThrow";
const PRECISE = "Precise Shooting";
const ROW_CLASS = "acks-extras-melee-shot";
const SHOT_PREFIX = `${LANG}.meleeShot`;
const loc = makeLoc(SHOT_PREFIX);

/** @type {readonly ShotKind[]} */
const KINDS = Object.freeze(["clear", "past", "engaged", "facing"]);

/** How far inside a body's edge a line has to pass to count, in cells: a graze of a corner does not. */
const GRAZE = 0.01;

/**
 * How a shot stands to a melee, by the map: the target engaging the shooter,
 * else engaged with an ally of the shooter either way round, else an ally in a
 * melee standing on the line between the two. A grid with no arcs is not read.
 *
 * @param {TokenDocument.Implementation | null} shooter
 * @param {TokenDocument.Implementation | null} target
 * @returns {Shot}
 */
function readShot(shooter, target) {
  const scene = target?.parent;
  if (!shooter || !target || !scene || shooter.parent !== scene || !["square", "gridless"].includes(gridKindOf(scene.grid.type) ?? "")) return { kind: "clear", by: null, unread: true };
  if (engages(target, shooter)) return { kind: "facing", by: null };
  const bodies = standingOn(scene);
  /** @type {(a: TokenDocument.Implementation, b: TokenDocument.Implementation) => boolean} */
  const fight = (a, b) => engages(a, b) || engages(b, a);
  const allies = bodies.filter((token) => token.id !== shooter.id && token.id !== target.id && token.disposition === shooter.disposition);
  const locked = allies.find((ally) => fight(ally, target));
  if (locked) return { kind: "engaged", by: locked };
  const [from, to] = [bodyOf(shooter, scene.grid), bodyOf(target, scene.grid)].map((body) => body && { x: body.x + body.w / 2, y: body.y + body.h / 2 });
  const between = from && to && allies.find((ally) => {
    const body = bodyOf(ally, scene.grid);
    return body !== null && segmentTouchesRect([from.x, from.y, to.x, to.y], { minX: body.x + GRAZE, minY: body.y + GRAZE, maxX: body.x + body.w - GRAZE, maxY: body.y + body.h - GRAZE }) && bodies.some((other) => fight(ally, other));
  });
  return between ? { kind: "past", by: between } : { kind: "clear", by: null };
}

/**
 * The imported figures, each null where it was not read.
 * @returns {ShotFigures}
 */
function shotFigures() {
  const row = /** @type {Record<string, unknown> | null} */ (optTable(RULEDATA_DOC, SHOT_TABLE) ?? null);
  return {
    past: numOrNull(row?.["past"]),
    engaged: numOrNull(row?.["engaged"]),
    eachRank: numOrNull(row?.["eachRank"]),
    coverIgnored: numOrNull(row?.["coverIgnored"]),
    flask: numOrNull(/** @type {{engaged?: unknown} | null} */ (optTable(RULEDATA_DOC, FLASK_TABLE) ?? null)?.engaged),
  };
}

/**
 * How many times the shooter took Precise Shooting; an effect that grants it counts as once.
 * @param {Actor.Implementation} actor
 * @returns {number}
 */
const preciseRank = (actor) => abilityRank(actor, PRECISE) || (hasEffectFlag(actor, EFFECT_DOMAINS.PRECISE_SHOOTING) ? 1 : 0);

/**
 * What a kind of shot costs at a rank of Precise Shooting: 0 for nothing, null
 * for a figure not imported. A shot the page rules out costs nothing here: it is told, not priced.
 * @param {ShotKind} kind
 * @param {number} rank
 * @param {ShotFigures} figures
 * @param {boolean} flask  whether what is thrown splashes
 * @returns {number | null}
 */
function shotPenalty(kind, rank, figures, flask) {
  if (kind === "past") return rank ? 0 : figures.past;
  if (flask) return kind === "clear" || rank ? 0 : figures.flask;
  if (kind !== "engaged" || !rank) return 0;
  if (figures.engaged === null || (rank > 1 && figures.eachRank === null)) return null;
  return Math.min(0, figures.engaged + (figures.eachRank ?? 0) * (rank - 1));
}

/**
 * Whether the page rules the shot out.
 * @param {ShotKind} kind
 * @param {number} rank
 * @param {boolean} flask
 * @returns {boolean}
 */
const shotBarred = (kind, rank, flask) => !flask && (kind === "facing" || (kind === "engaged" && !rank));

/**
 * Whether an attack is one the row is for: a missile or thrown attack at a target.
 * @param {AttackCtx} ctx
 * @param {string | null} type
 * @returns {boolean}
 */
const isShot = (ctx, type) => ctx.target !== null && !engineShotOf(ctx.item) && (type === "missile" || type === "thrown");

/**
 * How the attack in flight stands to a melee: the window's choice, else the map.
 * @param {AttackCtx} ctx
 * @returns {ShotKind}
 */
const kindOf = (ctx) => ctx.meleeShot ?? readShot(ctx.token, ctx.target).kind;

/**
 * What the target's cover takes off the throw, as a positive figure.
 * @param {AttackCtx} ctx
 * @param {import("../lib/conditions.mjs").AttackKind} type
 * @returns {number}
 */
function coverOn(ctx, type) {
  const asSubject = (/** @type {unknown} */ actor) => subjectOf(/** @type {import("../lib/conditions.mjs").ActorLike} */ (actor));
  const { terms } = attackMath({ attacker: asSubject(ctx.actor), target: asSubject(ctx.targetActor), kind: type });
  return terms.reduce((sum, term) => (term.condition.startsWith("cover-") ? sum - term.value : sum), 0);
}

/**
 * The rows a shot adds to the throw.
 * @param {AttackCtx} ctx
 * @param {import("../lib/conditions.mjs").AttackKind} type
 * @returns {Row[]}
 */
function shotRows(ctx, type) {
  const rank = preciseRank(ctx.actor);
  const figures = shotFigures();
  const kind = kindOf(ctx);
  const penalty = shotPenalty(kind, rank, figures, isSplashWeapon(ctx.item));
  const spared = rank ? Math.min(figures.coverIgnored ?? 0, coverOn(ctx, type)) : 0;
  return [
    ...(penalty && kind !== "clear" ? [{ label: loc(`row.${kind}`), value: penalty }] : []),
    ...(spared > 0 ? [{ label: loc("row.cover"), value: spared }] : []),
  ];
}

const contributor = Object.freeze({
  ready: () => ensure(RULEDATA_DOC, [SHOT_TABLE, FLASK_TABLE]),
  /**
   * @param {AttackCtx} ctx
   * @param {import("../lib/conditions.mjs").AttackKind} type
   * @param {Row[]} rows
   * @returns {Row[]}
   */
  attack: (ctx, type, rows) => (isShot(ctx, type) ? [...rows, ...shotRows(ctx, type)] : rows),
  /**
   * @param {AttackCtx} ctx
   * @param {string | null} type
   * @param {object[]} lines
   * @returns {object[]}
   */
  cardBars: (ctx, type, lines) =>
    isShot(ctx, type) && shotBarred(kindOf(ctx), preciseRank(ctx.actor), isSplashWeapon(ctx.item)) ? [...lines, { key: "shot", conditions: ["engaged"], target: ctx.targetName ?? "" }] : lines,
});

/**
 * What the map shows, as the line under the choice says it.
 * @param {AttackCtx} ctx
 * @returns {string}
 */
function mapLine(ctx) {
  const { kind, by, unread } = readShot(ctx.token, ctx.target);
  if (unread) return loc("map.unread");
  return loc(`map.${kind}`, { ally: (by && nameSeen(by)) ?? loc("map.someone"), target: ctx.targetName ?? "" });
}

/**
 * What the choice comes to: a shot the page rules out, or a figure nobody imported.
 * @param {ShotKind} kind
 * @param {number} rank
 * @param {boolean} flask
 * @returns {string}
 */
function resultLine(kind, rank, flask) {
  if (shotBarred(kind, rank, flask)) return loc("barred");
  return shotPenalty(kind, rank, shotFigures(), flask) === null ? loc("blank") : "";
}

/**
 * Write the row above the direction in the window's options.
 * @param {HTMLElement} element
 * @param {AttackCtx} ctx
 */
function writeRow(element, ctx) {
  const direction = placeAbove(element, ROW_CLASS);
  if (!direction || !isShot(ctx, ctx.type)) return;
  const rank = preciseRank(ctx.actor);
  const block = el("div", ROW_CLASS);
  const { row, picked } = segmentedRow({
    name: "acksExtrasMeleeShot",
    label: loc("label"),
    tip: loc("tip", { cite: citeOf(RULEDATA_DOC, SHOT_TABLE) ?? loc("cite") }),
    options: KINDS.map((each) => ({ value: each, label: loc(`kind.${each}`) })),
    value: kindOf(ctx),
  });
  const facts = el("p", `${ROW_CLASS}__facts`);
  const map = [mapLine(ctx), rank ? loc("rank", { rank }) : ""];
  const tell = () => {
    facts.replaceChildren([...map, resultLine(kindOf(ctx), rank, isSplashWeapon(ctx.item))].filter(Boolean).join(" "));
  };
  tell();
  block.append(row, facts);
  // Heard here before the window's own change handler, which then builds the throw again from the attack's context.
  block.addEventListener("change", () => {
    ctx.meleeShot = KINDS.find((each) => each === picked()) ?? "clear";
    tell();
  });
  direction.before(block);
}

/**
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {HTMLElement} element
 * @param {{actor?: Actor.Implementation}} context
 * @param {{parts?: string[]}} options
 */
function onRenderDialog(app, element, context, options) {
  if (!app.options.classes.includes(ATTACK_DIALOG) || (options.parts && !options.parts.includes("options"))) return;
  /** @type {unknown} */
  const ctx = attackInFlight(context.actor);
  if (!ctx) return;
  try {
    peeking(() => {
      writeRow(element, /** @type {AttackCtx} */ (ctx));
    });
  } catch (error) {
    console.error(`${MODULE_ID} | the attack window's row for a shot near a melee could not be written; the map's reading still counts`, error);
  }
}

/** Take the shot's seat at the attack throw and in its window. */
export function installMeleeShot() {
  addAttackContributor(contributor, "automateShotsNearMelee");
  Hooks.on("renderApplicationV2", automated("automateShotsNearMelee", onRenderDialog));
}
