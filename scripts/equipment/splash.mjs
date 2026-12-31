// @ts-check
/* global game, Hooks, Roll */
/**
 * A thrown flask of oil or holy water once its throw has resolved (RR p. 298):
 * a hit marks its Apply with the second round's damage, and a hit or a throw
 * that beats everything but the target's Armor Class posts a card with a save
 * for each body about it. An unmodified 1 lands on the thrower, and any other
 * miss scatters by the page's dice, where the same card is posted.
 *
 * The splash's die and reach and the scatter's dice are imported: without them
 * the message says so and the Judge places it. A body hidden from the thrower's
 * seat is left off that seat's card.
 */
import { automated, automationOn } from "../lib/automations.mjs";
import { MODULE_ID, LANG } from "./constants.mjs";
import { ATTACK_DIALOG, placeAbove } from "./attack-row.mjs";
import { postHit, rollScatter, tellShot } from "./scatter.mjs";
import { RULEDATA_DOC } from "./overlays/scavenged.mjs";
import { classifyWeapon } from "./profiles.mjs";
import { creatureKinds, fightOf } from "../lib/actor-read.mjs";
import { centreOfToken } from "../lib/distance-units.mjs";
import { nameSeen } from "../lib/engagement.mjs";
import { hpEligibility } from "../lib/hp-logic.mjs";
import { referredName } from "../lib/item-model.mjs";
import { POST_ATTACK_HOOK, addAttackContributor, attackInFlight } from "../lib/patches/attack-throw.mjs";
import { citeOf, ensure, optTable } from "../lib/tables.mjs";
import { el, escape, makeLoc, numOrNull } from "../lib/util.mjs";
import { alignmentKey } from "../lib/vocab.mjs";

/** @typedef {TokenDocument.Implementation} Token */
/** @typedef {import("../lib/card-area-logic.mjs").Area} Area */

/** @typedef {"short" | "medium" | "long"} Range */

/** @typedef {{splash: string, radiusFt: number | null, scatter: Record<Range, string>}} SplashFigures  a figure not imported is blank or null */

/**
 * The attack as this feature reads it (`attackContext`).
 * @typedef {object} AttackCtx
 * @property {Actor.Implementation} actor
 * @property {Token | null} token
 * @property {Token | null} target
 * @property {Item.Implementation | null} item
 * @property {string | null} targetName
 */

/** @typedef {{result: {range?: string | null, attack: {targetValue: number}}, resolution: {total: number, isHit: boolean, isAutomaticMiss: boolean}}} Outcome  the system's own */

/** @typedef {{x: number, y: number, elevation: number, level?: string | null}} Spot */

/** The `equipment` table of the splash and the scatter. */
const SPLASH_TABLE = "splashThrow";
/** The card kind this feature registers its outcome for. */
const SPLASH_KIND = "splash";
/** The save a body near the flask makes. */
const SPLASH_SAVE = "blast";
const HOLY_WATER = "holywater";
const ROW_CLASS = "acks-extras-splash";
const SPLASH_PREFIX = `${LANG}.splash`;
const loc = makeLoc(SPLASH_PREFIX);

/** @returns {SplashFigures} */
function splashFigures() {
  const row = /** @type {Record<string, unknown> | null} */ (optTable(RULEDATA_DOC, SPLASH_TABLE) ?? null);
  /** @type {(key: string) => string} */
  const dice = (key) => {
    const held = row?.[key];
    return typeof held === "string" ? held : "";
  };
  return { splash: dice("splash"), radiusFt: numOrNull(row?.["radiusFt"]), scatter: { short: dice("short"), medium: dice("medium"), long: dice("long") } };
}

/**
 * The profile of a weapon that splashes, or null for any other.
 * @param {Item.Implementation | null} item
 * @returns {{key: string | null, special: string[], damage: string} | null}
 */
function splashProfile(item) {
  if (item?.type !== "weapon") return null;
  const profile = /** @type {{key: string | null, special: string[], damage: string}} */ (classifyWeapon(item));
  return profile.special.includes("splash") ? profile : null;
}

/**
 * Whether a weapon splashes what it lands beside.
 * @param {Item.Implementation | null} item
 * @returns {boolean}
 */
export const isSplashWeapon = (item) => splashProfile(item) !== null;

/**
 * Whether a flask harms a creature: null where its sheet does not say. Holy
 * water harms a chaotic enchanted creature alone.
 * @param {Item.Implementation} item
 * @param {Actor.Implementation | null} actor
 * @returns {boolean | null}
 */
function harms(item, actor) {
  if (splashProfile(item)?.key !== HOLY_WATER) return true;
  const kinds = creatureKinds(actor);
  if (kinds.size === 0) return null;
  if (!kinds.has("enchanted")) return false;
  const { details } = /** @type {{details?: {alignment?: string}}} */ (actor?.system ?? {});
  const alignment = alignmentKey(details?.alignment);
  return alignment === null ? null : alignment === "chaotic";
}

/**
 * What a flask's damage is, as a splash and the second round read it.
 * @param {Item.Implementation} item
 * @returns {{types: string[], source: string, cite: string}}
 */
function damageFacts(item) {
  const { damage } = /** @type {{damage?: {base?: {types?: Iterable<string>}}}} */ (item.system);
  return { types: [...(damage?.base?.types ?? [])], source: referredName(item), cite: citeOf(RULEDATA_DOC, SPLASH_TABLE) ?? loc("cite") };
}

/**
 * The second round's damage as a hit's stamp carries it, timed by the thrower's place in the fight.
 * @param {Item.Implementation} item
 * @param {Token | null} thrower
 * @returns {import("../lib/delayed-damage.mjs").AfterHit | null}
 */
function secondRound(item, thrower) {
  const formula = splashProfile(item)?.damage;
  if (!formula) return null;
  const { source, cite } = damageFacts(item);
  const fight = thrower && fightOf(thrower);
  return { formula, source, cite, ...(fight ? { combatId: fight.combat.id ?? "", combatantId: fight.combatant.id ?? "" } : {}) };
}

const contributor = Object.freeze({
  ready: () => ensure(RULEDATA_DOC, [SPLASH_TABLE]),
  /**
   * @param {AttackCtx} ctx
   * @param {string} _type
   * @param {[string, unknown][]} marks
   * @returns {[string, unknown][]}
   */
  hitMarks(ctx, _type, marks) {
    const after = ctx.item && isSplashWeapon(ctx.item) && harms(ctx.item, ctx.target?.actor ?? null) !== false ? secondRound(ctx.item, ctx.token) : null;
    return after ? [...marks, ["after", after]] : marks;
  },
});

/**
 * Whether a body can be splashed as this seat sees it: hit points of its own, seen, and not known to be unharmed.
 * @param {Item.Implementation} item
 * @returns {(token: Token) => boolean}
 */
const splashed = (item) => (token) => hpEligibility(token.actor) === null && (game.user.isGM || !token.hidden) && harms(item, token.actor) !== false;

/**
 * Post the save card of the bodies a flask splashes. Nothing where there are none.
 * @param {Actor.Implementation} actor
 * @param {Item.Implementation} item
 * @param {{thrower: Token | null, bodies: Token[], area?: Area}} fall
 */
async function postSplash(actor, item, { thrower, bodies, area }) {
  const { splash } = splashFigures();
  const struck = bodies.filter(splashed(item));
  if (struck.length === 0) return;
  if (!splash) {
    await tell(actor, loc("blank"));
    return;
  }
  const { postOutcomeCard } = await import("../lib/item-run.mjs");
  const { areaFor } = await import("../lib/card-area-logic.mjs");
  const facts = damageFacts(item);
  await postOutcomeCard({
    kind: SPLASH_KIND,
    itemUuid: item.uuid ?? "",
    title: loc("title", { source: facts.source }),
    subtitle: actor.name,
    subjects: struck.map((token) => ({ key: token.uuid ?? "", name: nameSeen(token) ?? loc("someone") })),
    saveName: SPLASH_SAVE,
    facts: { ...facts, formula: splash, saveMagical: false, ...(splashProfile(item)?.key === HOLY_WATER ? { whom: true } : {}) },
    area: areaFor(area, { bearer: thrower, actors: [actor, ...struck.map((token) => token.actor)] }),
    speakerActorUuid: actor.uuid ?? "",
  });
}

/** Say what a flask did. */
const tell = (/** @type {Actor.Implementation} */ actor, /** @type {string} */ text) => tellShot(actor.name, text);

/**
 * The bodies within the splash's reach of a token or a spot.
 * @param {Scene.Implementation} scene
 * @param {{token: Token} | {point: Spot}} centre
 * @returns {Promise<{bodies: Token[], area?: Area}>}
 */
async function bodiesAbout(scene, centre) {
  const { radiusFt } = splashFigures();
  if (radiusFt === null) return { bodies: [] };
  const { reachSnapshot } = await import("../lib/aura-reach.mjs");
  const { tokens = [], area } = /** @type {{tokens?: Token[], area?: Area}} */ (reachSnapshot(scene, centre, radiusFt));
  return { bodies: tokens, ...(area ? { area } : {}) };
}

/**
 * Scatter a flask that missed: roll where it lands, show it, and post the splash there.
 * @param {AttackCtx & {item: Item.Implementation, target: Token}} ctx
 * @param {string | null | undefined} range
 */
async function scatter({ actor, item, token, target, targetName }, range) {
  const { scatter: dice } = splashFigures();
  const formula = dice[range === "medium" || range === "long" ? range : "short"];
  const scene = target.parent;
  const to = centreOfToken(target);
  if (!formula || !scene || !to) {
    await tell(actor, loc("blank"));
    return;
  }
  const { spot, hour, feet, rolls } = await rollScatter(scene, { from: token?.parent === scene ? centreOfToken(token) : null, to, formula });
  await tellShot(actor.name, loc("scatter", { source: escape(referredName(item)), feet, hour, target: escape(targetName ?? "") }), rolls);
  await postSplash(actor, item, { thrower: token, ...await bodiesAbout(scene, { point: { ...spot, elevation: target.elevation, level: /** @type {{level?: string | null}} */ (/** @type {unknown} */ (target)).level ?? null } }) });
}

/**
 * Land a flask on its thrower: its damage rolled on a card of its own, applied by the card's own press.
 * @param {AttackCtx & {item: Item.Implementation}} ctx
 */
async function fumble({ actor, item, token }) {
  const formula = splashProfile(item)?.damage;
  if (!formula || harms(item, actor) === false) return;
  const { types, source } = damageFacts(item);
  await postHit(actor.name, loc("fumble", { name: escape(actor.name), source: escape(source) }), formula, { targetUuid: (token ?? actor).uuid, types, after: secondRound(item, token) });
}

/**
 * What a flask's throw came to.
 * @param {AttackCtx & {item: Item.Implementation}} ctx
 * @param {Outcome} outcome
 */
async function land(ctx, { result, resolution }) {
  const { actor, item, target } = ctx;
  await ensure(RULEDATA_DOC, [SPLASH_TABLE]);
  if (resolution.isAutomaticMiss) {
    await fumble(ctx);
    return;
  }
  const scene = target?.parent;
  if (!target || !scene) return;
  const { ac } = /** @type {{ac?: {value?: unknown}}} */ (target.actor?.system ?? {});
  const beatsAllButArmor = resolution.total >= result.attack.targetValue - (numOrNull(ac?.value) ?? 0);
  if (!resolution.isHit && !beatsAllButArmor) {
    await scatter({ ...ctx, target }, result.range);
    return;
  }
  // With no reach imported nobody beside a struck target can be found, and the message says so.
  if (resolution.isHit && splashFigures().radiusFt === null) {
    await tell(actor, loc("blank"));
    return;
  }
  const about = await bodiesAbout(scene, { token: target });
  await postSplash(actor, item, { ...about, thrower: ctx.token, bodies: resolution.isHit ? about.bodies : [target, ...about.bodies] });
}

/**
 * The outcome of one body's save: a failure rolls the splash and writes it through the body's defenses.
 * @param {{phase: string, saved: boolean, card: {formula?: string, types?: string[]}, actor: Actor.Implementation, subjectToken: Token}} press
 */
async function splashOutcome({ phase, saved, card, actor, subjectToken }) {
  const nothing = { records: [], names: [], life: "raised" };
  if (phase !== "verdict" || saved) return nothing;
  const { dealToSubject } = await import("../lib/item-run.mjs");
  const roll = await new Roll(card.formula ?? "0").evaluate();
  return dealToSubject({ rolled: roll.total, types: card.types ?? [], saved: false, reduction: null, actor, subjectToken });
}

/** What the splash card draws beyond the common save card. */
const VIEW = Object.freeze({
  lines: (/** @type {{whom?: boolean, cite?: string}} */ card) => (card.whom ? [loc("whom", { cite: card.cite ?? "" })] : []),
  result: (/** @type {{formula?: string, cite?: string}} */ card, /** @type {{state?: string, saved?: boolean, amount?: number}} */ entry) =>
    (entry.state === "applied" && entry.saved === false ? { text: loc("burned", { amount: entry.amount ?? 0 }), tip: loc("burnedTip", { formula: card.formula ?? "", cite: card.cite ?? "" }) } : null),
});

/**
 * Say in the attack window that the flask does not harm its target.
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
  if (!direction || !ctx?.item || !ctx.target || !isSplashWeapon(ctx.item) || harms(ctx.item, ctx.target.actor) !== false) return;
  direction.before(el("p", ROW_CLASS, loc("harmless", { target: ctx.targetName ?? "" })));
}

/** Take the thrown flask's seat at the attack throw and in its window. */
export function installSplash() {
  addAttackContributor(contributor, "automateSplash");
  Hooks.on("renderApplicationV2", automated("automateSplash", onRenderDialog));
  Hooks.on(/** @type {Hooks.HookName} */ (POST_ATTACK_HOOK), /** @type {(...args: never[]) => void} */ ((/** @type {Actor.Implementation} */ _actor, /** @type {AttackCtx} */ ctx, /** @type {Outcome} */ outcome) => {
    const { item } = ctx;
    if (!item || !isSplashWeapon(item) || !automationOn("automateSplash")) return;
    land({ ...ctx, item }, outcome).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | a thrown flask's splash could not be worked out`, error);
    });
  }));
}

/** Register the splash card's outcome and what its card draws. */
export async function installSplashCard() {
  const { registerPressOutcome } = await import("../lib/item-run.mjs");
  const { registerOutcomeView } = await import("../lib/item-run-presenter.mjs");
  registerPressOutcome(SPLASH_KIND, splashOutcome);
  registerOutcomeView(SPLASH_KIND, VIEW);
}
