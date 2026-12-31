// @ts-check
/**
 * What going without shows on a body: the condition of each rung of
 * `lib/survival.mjs` it stands on, and the Constitution it owes as one managed
 * effect on a character's score (RR 276-277). Every writer of a body's
 * survival state goes through `writeSurvival`, so the marks and the state
 * cannot part. With the automation off the marks come off and the state is
 * still kept.
 */
import { MODULE_ID } from "./constants.mjs";
import { VEHICLE_TYPE } from "../vehicles/constants.mjs";
import { enteredScore } from "../lib/actor-read.mjs";
import { automationOn } from "../lib/automations.mjs";
import { figuredCopy } from "../lib/condition-figure-effects.mjs";
import { HELD_CONDITION_FLAG, heldEffectData, holdCondition, releaseCondition } from "../lib/held-condition.mjs";
import { managedDelete } from "../lib/managed-effects.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { inTurn } from "../lib/record-delete.mjs";
import { survivalOf } from "../lib/survival.mjs";
import { makeLoc } from "../lib/util.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";

/** @typedef {import("../lib/survival.mjs").SurvivalState} SurvivalState */
/** @typedef {import("../lib/survival.mjs").ConBy} ConBy */
/** @typedef {import("../lib/held-condition.mjs").HeldCondition} HeldCondition */

/** Where this file's words stand in `lang/en.json`. */
const WITHOUT_PREFIX = "ACKS-FORMATION.without";
const loc = makeLoc(WITHOUT_PREFIX);

/** The actor flag holding a body's hunger state: it travels with the actor, not the party. */
export const SURVIVAL_FLAG = "survival";

/** The flag on the effect that takes the Constitution a character owes. */
export const CON_LOST_FLAG = "conLost";

/** The score the effect changes. */
const CON_PATH = "system.scores.con.value";

/** The effect's fixed id, 16 letters. */
const CON_EFFECT_ID = "acksWithoutConst";

/** The rungs that are conditions, each held under an id of its own. */
const RUNGS = /** @type {readonly HeldCondition[]} */ (Object.freeze([
  { holder: "without.hungry", statusId: "hungry", id: "acksWithoutHungr" },
  { holder: "without.underfed", statusId: "underfed", id: "acksWithoutUnder" },
  { holder: "without.starving", statusId: "starving", id: "acksWithoutStarv" },
  { holder: "without.dehydrated", statusId: "dehydrated", id: "acksWithoutDehyd" },
  { holder: "without.hypothermic", statusId: "hypothermic", id: "acksWithoutHypot" },
]));

/**
 * The effects of the module's own that take Constitution from a body.
 * @param {Actor.Implementation} actor
 */
const conEffects = (actor) => [...actor.effects].filter((e) => e.getFlag(MODULE_ID, CON_LOST_FLAG));

/**
 * What an effect adds to Constitution as it stands, 0 while it is off.
 * @param {{disabled?: boolean, changes?: {key?: string | undefined, value?: unknown}[]}} effect
 * @returns {number}
 */
const addedBy = ({ disabled, changes = [] }) => (disabled ? 0 : changes.reduce((sum, { key, value }) => sum + (key === CON_PATH ? Number(value) || 0 : 0), 0));

/**
 * A body's Constitution without what going without took of it, or null for one with no score.
 * @param {Actor.Implementation} actor
 * @returns {number | null}
 */
function wholeCon(actor) {
  if (actor.type !== ACTOR_TYPE.character) return enteredScore(actor, "con");
  const { scores } = /** @type {{scores?: {con?: {value?: unknown}}}} */ (/** @type {unknown} */ (actor.system));
  const now = Number(scores?.con?.value);
  return (Number.isFinite(now) && now > 0) || conEffects(actor).length > 0 ? now - conEffects(actor).reduce((sum, e) => sum + addedBy(e), 0) : null;
}

/**
 * Make a character's Constitution effect take exactly `lost`: one effect, or none for no loss.
 * @param {Actor.Implementation} actor
 * @param {number} lost
 */
async function writeConLost(actor, lost) {
  const [mine, ...strays] = conEffects(actor);
  const gone = (lost > 0 ? strays : [mine, ...strays]).flatMap((e) => e?.id ?? []);
  if (gone.length > 0) await actor.deleteEmbeddedDocuments("ActiveEffect", gone, managedDelete());
  if (lost <= 0) return;
  const data = { name: loc("effect", { n: String(lost) }), changes: [{ key: CON_PATH, type: "add", value: -lost }] };
  if (!mine) {
    const made = { ...data, _id: CON_EFFECT_ID, img: "icons/svg/degen.svg", description: loc("effectHint"), transfer: false, flags: { [MODULE_ID]: { [CON_LOST_FLAG]: true } } };
    await actor.createEmbeddedDocuments("ActiveEffect", [/** @type {never} */ (made)], { keepId: true });
  } else if (mine.name !== data.name || mine.disabled || addedBy(/** @type {never} */ (mine)) !== -lost) await mine.update(/** @type {never} */ (data));
}

/** @param {ConBy} parts */
const owedOf = ({ hunger, thirst, cold }) => hunger + thirst + cold;

/**
 * Tell the Judges a body has no Constitution left. Nothing else is done to it: what becomes of it is theirs.
 * @param {Actor.Implementation} actor
 * @param {number} whole
 * @param {ConBy} low
 */
async function tellSpent(actor, whole, low) {
  const causes = /** @type {const} */ (["hunger", "thirst", "cold"]).filter((cause) => low[cause] > 0);
  const rows = causes.map((cause) => ({ name: loc(`cause.${cause}`), total: `−${low[cause]}`, outcome: "" }));
  await postToJudges(/** @type {never} */ ({
    speaker: { alias: actor.name },
    content: renderRollCard({
      title: loc("spent.title"),
      subtitle: actor.name,
      sections: [{ rows }],
      lines: [loc("spent.line", { whole: String(whole), lost: String(owedOf(low)) }), loc("spent.judge")],
      labels: { name: loc("spent.cause"), total: loc("spent.con") },
    }),
  }));
}

/**
 * The rungs of a state a body is marked with: none while the automation is off.
 * @param {SurvivalState} state
 * @returns {Set<string>}
 */
const markedRungs = ({ nourishment, hydration, exposure }) => new Set(automationOn("automateGoingWithout") ? [nourishment, hydration, exposure] : []);

/**
 * A body as `writeSurvival` would leave its conditions, as a copy in memory:
 * nothing is written. The body itself where none of them would change. The
 * Constitution owed is not on the copy, since no saving throw reads it.
 * @param {Actor.Implementation} actor
 * @param {SurvivalState} state
 * @returns {Promise<Actor.Implementation>}
 */
export async function markedCopy(actor, state) {
  const rungs = markedRungs(state);
  const holderOf = (/** @type {{getFlag: (scope: string, key: string) => unknown}} */ effect) => effect.getFlag(MODULE_ID, HELD_CONDITION_FLAG);
  const held = new Set([...actor.effects].map((e) => holderOf(/** @type {never} */ (e))));
  const gone = new Set(RUNGS.filter(({ statusId, holder }) => held.has(holder) && !rungs.has(statusId)).map(({ holder }) => holder));
  const due = RUNGS.filter(({ statusId, holder }) => !held.has(holder) && rungs.has(statusId));
  if (gone.size === 0 && due.length === 0) return actor;
  const kept = [...actor.effects].filter((e) => !gone.has(String(holderOf(/** @type {never} */ (e))))).map((e) => e.toObject());
  const made = await Promise.all(due.map((one) => heldEffectData(one, "")));
  return figuredCopy(actor, [...kept, ...made]);
}

/**
 * Put on a body the marks its state calls for and take off the rest. A
 * condition or an effect a hand set is never read or touched.
 * @param {Actor.Implementation} actor
 * @param {SurvivalState} state
 */
async function writeMarks(actor, state) {
  const rungs = markedRungs(state);
  for (const held of RUNGS) {
    if (rungs.has(held.statusId)) await holdCondition(actor, held, { description: loc("conditionHint") });
    else await releaseCondition(actor, held);
  }
  if (actor.type === ACTOR_TYPE.character) await writeConLost(actor, automationOn("automateGoingWithout") ? state.conLost : 0);
}

/**
 * Store a body's survival state and make its marks agree. The Judges are told
 * the once, when the loss reaches the whole of the body's Constitution.
 * @param {unknown} body  an actor
 * @param {unknown} next  the state to store
 * @param {ConBy} [low]  what the body owed at the day's worst, before its ration gave any back
 */
export function writeSurvival(body, next, low) {
  const actor = /** @type {Actor.Implementation} */ (body);
  return inTurn(actor, () => storeSurvival(actor, next, low));
}

/**
 * Change a body's survival state from what stands once every write before this one has landed.
 * @param {unknown} body  an actor
 * @param {(state: SurvivalState) => SurvivalState | null} change  null writes nothing
 * @returns {Promise<SurvivalState | null>} the state written
 */
export function changeSurvival(body, change) {
  const actor = /** @type {Actor.Implementation} */ (body);
  return inTurn(actor, async () => {
    const next = change(survivalOf(actor.getFlag(MODULE_ID, SURVIVAL_FLAG)));
    if (next) await storeSurvival(actor, next);
    return next;
  });
}

/**
 * The write of both, on the body's turn: the marks read the effects as they stand.
 * @param {Actor.Implementation} actor
 * @param {unknown} next
 * @param {ConBy} [low]
 */
async function storeSurvival(actor, next, low) {
  const before = survivalOf(actor.getFlag(MODULE_ID, SURVIVAL_FLAG));
  const state = survivalOf(next);
  await actor.setFlag(MODULE_ID, SURVIVAL_FLAG, /** @type {never} */ (state));
  if (/** @type {string} */ (actor.type) === VEHICLE_TYPE) return;
  const whole = wholeCon(actor);
  await writeMarks(actor, state);
  const worst = low && owedOf(low) > state.conLost ? low : state.conBy;
  if (automationOn("automateGoingWithout") && whole !== null && whole > before.conLost && whole <= owedOf(worst)) await tellSpent(actor, whole, worst);
}
