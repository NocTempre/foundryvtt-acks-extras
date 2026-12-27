// @ts-check
/* global game, Hooks */
/**
 * Those of a place who wake again after a death. A death is written down when
 * somebody on the list is marked dead, and the next dawn takes the mark off,
 * gives them their hit points back and tells the Judges where they woke.
 * Players are told nothing.
 */
import { isDead } from "../formation/formation-model.mjs";
import { automated } from "../lib/automations.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { STATUS_DEAD, lift } from "../lib/status-effects.mjs";
import { docOf, isPrimaryGM, makeLoc } from "../lib/util.mjs";
import { dawnAfter, onWorldTimeAdvanced } from "../lib/world-time.mjs";
import { LANG_PREFIX } from "./constants.mjs";
import { cardOf, inTurn, nowTime, places } from "./fire/store.mjs";
import { wakers } from "./returns-logic.mjs";

/** @typedef {import("./secret-fields.mjs").Returns} Returns */
/** @typedef {import("./secret-fields.mjs").ReturnRow} ReturnRow */
/** @typedef {import("./fire/fields.mjs").FirePlace & {system: {returns: Returns}}} ReturnPlace */
/** @typedef {Actor.Stored & {system: {hp?: {value: number, max: number}}}} Body */

const RETURNS_PREFIX = `${LANG_PREFIX}.returns`;
export const loc = makeLoc(RETURNS_PREFIX);

/** @type {(place: object) => Returns} Those of a place who wake again, a copy. */
export const storedReturns = (place) => /** @type {{toObject: () => {system: {returns: Returns}}}} */ (place).toObject().system.returns;

/** @type {(place: ReturnPlace, patch: Partial<Returns>) => Promise<unknown>} */
export const writeReturns = (place, patch) => place.update(/** @type {Actor.UpdateData} */ (/** @type {unknown} */ ({ system: { returns: patch } })));

/**
 * Write some of one person's row.
 * @param {ReturnPlace} place
 * @param {string} uuid
 * @param {(row: ReturnRow) => Partial<ReturnRow>} change
 */
export const writePerson = (place, uuid, change) => writeReturns(place, { rows: storedReturns(place).rows.map((row) => (row.uuid === uuid ? { ...row, ...change(row) } : row)) });

/** @type {(uuid: string) => Body | null} */
const bodyOf = (uuid) => /** @type {Body | null} */ (/** @type {unknown} */ (docOf(uuid)));

/**
 * Somebody dies: the time is written down while the dead return, and the body marked.
 * @param {ReturnPlace} place
 * @param {string} uuid
 */
export const dies = (place, uuid) => inTurn(place.uuid, async () => {
  if (!storedReturns(place).ended) await writePerson(place, uuid, ({ diedAt }) => ({ diedAt: diedAt ?? nowTime() }));
  const body = bodyOf(uuid);
  if (body && !isDead(body)) await body.toggleStatusEffect(STATUS_DEAD, { active: true, overlay: true });
});

/** @type {(body: Body) => Body[]} Somebody, and each token on a map that keeps a body of its own. */
const bodiesOf = (body) => [body, ...game.scenes.contents.flatMap(({ tokens }) => tokens.filter(({ actorId, actorLink }) => actorId === body.id && !actorLink).map(({ actor }) => /** @type {Body} */ (/** @type {unknown} */ (actor))))];

/**
 * Raise whoever is dead of somebody's bodies: the mark goes and the hit points are whole.
 * @param {ReturnRow} row
 */
async function raise({ uuid }) {
  const own = bodyOf(uuid);
  for (const body of own ? bodiesOf(own).filter((one) => isDead(one)) : []) {
    await lift(body, [STATUS_DEAD]);
    if (body.system.hp) await body.update(/** @type {Actor.UpdateData} */ ({ "system.hp.value": body.system.hp.max }));
  }
}

/**
 * Wake some of the dead of a place, and tell the Judges where.
 * @param {ReturnPlace} place
 * @param {(returns: Returns) => ReturnRow[]} pick
 */
const wake = (place, pick) => inTurn(place.uuid, async () => {
  const returns = storedReturns(place);
  const risen = pick(returns);
  if (!risen.length) return;
  const woken = new Set(risen.map(({ uuid }) => uuid));
  await writeReturns(place, { rows: returns.rows.map((row) => (woken.has(row.uuid) ? { ...row, diedAt: null } : row)) });
  for (const row of risen) await raise(row);
  const names = risen.map(({ uuid, name }) => bodyOf(uuid)?.name ?? name).join(", ");
  const at = /** @type {{name?: string} | null} */ (docOf(returns.wakeUuid))?.name;
  await postToJudges(cardOf(place, { title: loc("cardTitle"), lines: [at ? loc("wokeAt", { names, place: at }) : loc("woke", { names })] }));
});

/** Wake somebody now, by hand. */
export const wakeNow = (/** @type {ReturnPlace} */ place, /** @type {string} */ uuid) => wake(place, ({ rows }) => rows.filter((row) => row.uuid === uuid));

const allOf = () => /** @type {ReturnPlace[]} */ (places());

/** Wake whoever the last dawn wakes, at every place. */
export async function wakeAtDawn() {
  const now = nowTime();
  for (const place of allOf()) if (wakers(place.system.returns, now, dawnAfter).length) await wake(place, (returns) => wakers(returns, now, dawnAfter));
}

/**
 * Follow a mark of death put on or taken off somebody of a list, on their token or themselves.
 * @param {ActiveEffect.Stored} effect
 * @param {boolean} died
 */
export async function followMark({ statuses, parent }, died) {
  const body = /** @type {{documentName: string, id: string} | null} */ (parent);
  if (body?.documentName !== "Actor" || !statuses.has(STATUS_DEAD)) return;
  const { uuid = "" } = game.actors.get(body.id) ?? {};
  for (const place of allOf()) {
    if (place.system.returns.rows.every((row) => row.uuid !== uuid)) continue;
    await inTurn(place.uuid, async () => {
      const { ended, rows } = storedReturns(place);
      const row = rows.find((one) => one.uuid === uuid);
      if (row && died === (row.diedAt === null) && !(died && ended)) await writePerson(place, uuid, () => ({ diedAt: died ? nowTime() : null }));
    });
  }
}

/** Follow a mark on the one seat that writes it down. */
function follow(/** @type {unknown} */ effect, /** @type {boolean} */ died) {
  if (isPrimaryGM()) followMark(/** @type {ActiveEffect.Stored} */ (effect), died).catch(console.error);
}

/** Follow the deaths and the dawns. Called once. */
export function installReturns() {
  Hooks.on("createActiveEffect", automated("automateReturns", (/** @type {unknown} */ effect) => {
    follow(effect, true);
  }));
  Hooks.on("deleteActiveEffect", automated("automateReturns", (/** @type {unknown} */ effect) => {
    follow(effect, false);
  }));
  onWorldTimeAdvanced(automated("automateReturns", () => {
    wakeAtDawn().catch(console.error);
  }));
}
