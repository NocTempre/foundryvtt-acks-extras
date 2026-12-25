// @ts-check
/* global CONFIG, Hooks */
/**
 * What has no wounds to treat at zero hit points: a construct, an incarnation
 * or undead is destroyed, a plant or an ooze is slain (RR p. 301). The body is
 * marked with core's defeated status, once, as its hit points reach zero. The
 * mark this file made goes when the hit points stand above zero again, so an
 * undo or a Judge's own figure brings the body back whole. A body kept to its
 * bed by a wound is slain the same way when it falls to zero again.
 */
import { automationOn, unswitched } from "./automations.mjs";
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { endAtZero } from "./actor-read.mjs";
import { inBed } from "./bed-rest.mjs";
import { postToJudges } from "./roll-audience.mjs";
import { STATUS_DEAD, onHpFall } from "./status-effects.mjs";
import { escape, isPrimaryGM, makeLoc, numOrNull } from "./util.mjs";

const loc = makeLoc(LANG_PREFIX);

/** The flag on the defeated effect this file made. */
const FLAG_AT_ZERO = "downAtZero";

/**
 * Whether a creature's hit points stand above zero.
 * @param {Actor.Implementation} actor
 * @returns {boolean}
 */
const standsAgain = (actor) => (numOrNull(/** @type {{hp?: {value?: unknown}}} */ (actor.system).hp?.value) ?? 0) > 0;

/**
 * Mark a creature that ended, and tell the Judges.
 * @param {Actor.Implementation} actor
 */
async function markEnded(actor) {
  const end = endAtZero(actor) ?? (inBed(actor) ? "inBed" : null);
  const status = CONFIG.specialStatusEffects.DEFEATED || STATUS_DEAD;
  if (!end || actor.statuses.has(status)) return;
  const effect = await actor.toggleStatusEffect(status, { active: true, overlay: true });
  if (effect && typeof effect === "object") await effect.update(/** @type {ActiveEffect.UpdateData} */ ({ flags: { [MODULE_ID]: { [FLAG_AT_ZERO]: true } } }));
  await postToJudges({ content: `<p>${loc(`zeroHp.${end}`, { name: escape(actor.name) })}</p>` });
}

/**
 * Take the mark off a creature whose hit points stand above zero again.
 * @param {Actor.Implementation} actor
 */
async function unmarkRisen(actor) {
  /** @type {ActiveEffect.Implementation[]} */
  const effects = [...actor.effects];
  const made = effects.filter((effect) => /** @type {Record<string, Record<string, unknown> | undefined>} */ (effect.flags)[MODULE_ID]?.[FLAG_AT_ZERO] === true);
  const ids = made.flatMap((effect) => effect.id ?? []);
  if (ids.length > 0) await actor.deleteEmbeddedDocuments("ActiveEffect", ids);
}

/**
 * Run one write, a failure logged and never thrown.
 * @param {Promise<void>} work
 * @param {Actor.Implementation} actor
 */
const logged = (work, actor) => {
  work.catch((/** @type {unknown} */ error) => {
    console.error(`${MODULE_ID} | ${actor.name} at zero hit points could not be marked`, error);
  });
};

/** Listen for hit points reaching zero, and rising above it. The primary GM's client acts. */
export function installZeroHp() {
  onHpFall((/** @type {Actor.Implementation} */ actor) => {
    logged(markEnded(actor), actor);
  }, { where: (/** @type {Actor.Implementation} */ _actor, /** @type {{prior: number, next: number}} */ { prior, next }) => prior > 0 && next <= 0 && isPrimaryGM() && automationOn("automateZeroHp") });
  Hooks.on("updateActor", unswitched((actor) => {
    if (isPrimaryGM() && standsAgain(actor)) logged(unmarkRisen(actor), actor);
  }));
}
