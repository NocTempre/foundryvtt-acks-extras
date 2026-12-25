// @ts-check
/* global Actor, CONST, Roll */
/**
 * One adventurer of the Judge's, made whole: a class off the imported table,
 * attributes that meet it, its level, its hit points and one of its class's
 * starting packages. What the class leaves to be chosen stays open on the sheet.
 */
import { classDocuments, classNamed } from "../../classes/registry.mjs";
import { ANY, classMinimums } from "../../classes/attributes.mjs";
import { applyClass } from "../../classes/apply.mjs";
import { applyTemplate } from "../../classes/chargen.mjs";
import { readTemplates } from "../../classes/starting-templates.mjs";
import { keyAttributeFloor } from "../../classes/xp-bonus.mjs";
import { ACTOR_TYPE } from "../../lib/vocab.mjs";
import { BLOCKED_CLASS_DRAWS, JUDGE_PICK_CLASS, rollAttributes, rollClassFromDistribution } from "../rules/candidates.mjs";
import { classRacesReady, generateIdentity } from "../rules/identity.mjs";
import { henchmenSets } from "../rules.mjs";

/** @typedef {{level: number, classKey: string, alignment: string, folder: string | null}} NpcAsk */
/** @typedef {{actor: Actor.Stored, className: string}} MadeNpc */
/** @typedef {import("../../classes/registry.mjs").ClassItem} ClassItem */

const recruit = /** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (henchmenSets["recruit"]);

/** The tradition a class of a divine order casts by. */
const DIVINE = "divine";

/** The refusal of a maker whose tables did not load, which the press that asked says. */
const refuseNone = () => null;

/**
 * One roll's total.
 * @param {string} formula
 * @returns {Promise<number>}
 */
async function thrown(formula) {
  const roll = await new Roll(formula).evaluate();
  return roll.total;
}

/** Whether a class key names a class of a divine tradition. */
const isDivine = (/** @type {string} */ key) => [.../** @type {{system?: {casting?: Iterable<{key: string}>}} | null} */ (classNamed(key))?.system?.casting ?? []].some((tradition) => tradition.key === DIVINE);

/**
 * A class key off the imported table, `special` where the class is the Judge's
 * to pick. `divine` draws until a class of a divine tradition comes, and is
 * `special` too where none does.
 */
export const rollNpcClass = /** @type {(ask?: {divine?: boolean}) => Promise<string | null>} */ (recruit.command(async (/** @type {{divine?: boolean}} */ { divine = false } = {}) => {
  if (divine) await classDocuments();
  for (let draws = divine ? BLOCKED_CLASS_DRAWS : 1; draws > 0; draws -= 1) {
    const { classKey } = await rollClassFromDistribution(thrown);
    if (!divine || isDivine(classKey)) return classKey;
  }
  return JUDGE_PICK_CLASS;
}, { refuse: refuseNone }));

/**
 * Scores with each one a class asks more of raised to what it asks.
 * @param {Record<string, number>} scores
 * @param {ClassItem | null} cls
 * @returns {Record<string, number>}
 */
function raised(scores, cls) {
  const out = { ...scores };
  if (!cls) return out;
  for (const { attr, min } of classMinimums(/** @type {Parameters<typeof classMinimums>[0]} */ (cls), keyAttributeFloor())) {
    if (typeof min !== "number") continue;
    const [best = ""] = Object.keys(out).toSorted((a, b) => (out[b] ?? 0) - (out[a] ?? 0));
    const key = attr === ANY ? best : attr;
    out[key] = Math.max(out[key] ?? 0, min);
  }
  return out;
}

/**
 * The class's own package, one of its templates at random, on the actor.
 * @param {Actor.Stored} actor
 * @param {ClassItem} cls
 * @param {number | null} intScore
 */
async function outfit(actor, cls, intScore) {
  const templates = await readTemplates(/** @type {import("../../classes/starting-templates.mjs").TemplateClass} */ (/** @type {unknown} */ (cls)));
  if (templates.length === 0) return;
  const at = await thrown(`1d${templates.length}`);
  await applyTemplate(/** @type {never} */ (actor), cls, /** @type {never} */ (templates[at - 1]), /** @type {never} */ ({ intScore }));
}

/** Make one adventurer; `className` is blank where no class of that key is in the world. */
export const makeNpc = /** @type {(ask: NpcAsk) => Promise<MadeNpc | null>} */ (recruit.command(async (/** @type {NpcAsk} */ { level, classKey, alignment, folder }) => {
  await classRacesReady();
  await classDocuments();
  const named = classKey === JUDGE_PICK_CLASS ? null : /** @type {ClassItem | null} */ (classNamed(classKey));
  const cls = named?.system?.isStub ? null : named;
  const { name, age, appearance } = /** @type {(ask: object) => {name: string, age: number | null, appearance?: string}} */ (/** @type {unknown} */ (generateIdentity))({ level, classKey: cls ? classKey : "" });
  const rolled = await rollAttributes(thrown);
  const { wil: wis = 0, ...others } = /** @type {Record<string, number>} */ (rolled ?? {});
  const scores = rolled ? raised({ ...others, wis }, cls) : null;
  const actor = /** @type {Actor.Stored | undefined} */ (await Actor.create(/** @type {never} */ ({
    name,
    type: ACTOR_TYPE.character,
    folder,
    prototypeToken: { name, actorLink: true, disposition: CONST.TOKEN_DISPOSITIONS.NEUTRAL },
    system: {
      details: { level, alignment, biography: appearance ?? "", ...(age ? { age } : {}) },
      ...(scores ? { scores: Object.fromEntries(Object.entries(scores).map(([key, value]) => [key, { value }])) } : {}),
    },
  })));
  if (!actor) return null;
  if (!cls) return { actor, className: "" };
  await applyClass(actor, cls, { level, confirm: false, rebuildVitals: true, grantAwards: true, unattended: true, announce: false });
  await outfit(actor, cls, scores?.["int"] ?? null);
  return { actor, className: cls.name };
}, { refuse: refuseNone }));
