// @ts-check
/* global foundry, game */
/**
 * The two presses that ask the table to rest: End day, whose hours run to dawn, and Rest on a caster's sheet, whose
 * hours are the sleep castings return on (RR p. 179). `rest-count.mjs` says what the hours do.
 */
import { formationSets } from "./rules.mjs";
import { getFormation, getFormations, realMembers } from "./formation-model.mjs";
import { sleepNeed, sleepOf } from "../classes/casting.mjs";
import { sleepCountsFrom } from "../classes/sleep-logic.mjs";
import { asksTable, askTable, countInTheWay, countNow, keyOf, pressCount, showCount } from "../lib/table-count.mjs";
import { inHours } from "../lib/table-count-logic.mjs";
import { makeLoc, escape as esc } from "../lib/util.mjs";
import { clockReadingAt, clockText, untilNextDawn } from "../lib/world-time.mjs";

/** The kind of count both presses open. */
export const REST_COUNT = "rest";

/** @typedef {{edits?: object, sea?: object}} DayWord what End day's board said */
/** @typedef {{actor?: string, seconds?: number, from?: number}} SheetRest what a caster's press sends; `from` is when a camp turns to sleep */

const WORDS_PREFIX = "ACKS-FORMATION.restCount";
const loc = makeLoc(WORDS_PREFIX);
const worldNow = () => /** @type {{worldTime: number}} */ (/** @type {unknown} */ (game.time)).worldTime;
const hourAt = (/** @type {number} */ at) => clockText(clockReadingAt(at));

/** The party a body is a member of, or null. */
export const partyIdOf = (/** @type {string | null} */ actorId) => /** @type {{id: string}[]} */ (Object.values(getFormations())).find((party) => /** @type {{actorId: string, baseActorId?: string}[]} */ (realMembers(party)).some((member) => [member.actorId, member.baseActorId].includes(actorId ?? "")))?.id ?? null;

/**
 * Ask the table to rest to dawn, on the Judge's client, in place of closing the day at once.
 * @param {{id: string}} formation
 * @param {DayWord} said
 * @param {unknown} presser the user who pressed
 * @returns {Promise<boolean>} false where the day is to be closed at once, as with the switch off
 */
export async function askNightRest({ id }, said, presser) {
  const user = /** @type {import("../lib/table-count-logic.mjs").Person} */ (presser);
  if (!asksTable()) return false;
  const now = countNow();
  if (now?.phase !== "stopped" || now.kind !== REST_COUNT || now.party !== id || now.from !== worldNow()) await askTable({ kind: REST_COUNT, party: id, by: keyOf(user), who: user.name ?? "", seconds: untilNextDawn() ?? 0, args: { said, dawn: true } });
  return true;
}

/**
 * Sleep that cannot count yet: camp until it does, or rest and get no castings.
 * @param {Actor.Implementation} actor
 * @param {{at: number, sleep: number}} counts
 * @param {number} need
 * @returns {Promise<number | null>} the seconds to ask for, or null
 */
async function askAgain(actor, { at, sleep }, need) {
  const now = worldNow();
  const { counted } = sleepOf(actor, need);
  const woke = counted.at(-1)?.to ?? now;
  const data = { woke: hourAt(woke), now: hourAt(now), at: hourAt(at), hours: String(inHours(at + sleep - now)), need: String(inHours(need)) };
  const pick = (/** @type {string} */ value, /** @type {boolean} */ on) => `<label class="acks-extras-table-count__line"><input type="radio" name="rest" value="${value}"${on ? " checked" : ""}> <span>${esc(loc(`again.${value}`, data))}</span></label>`;
  const answer = await foundry.applications.api.DialogV2.wait({
    window: { title: loc("again.title") },
    classes: ["acks-ui", "acks-extras", "acks-extras-win--prompt"],
    content: `<div class="acks-extras-table-count__body"><p>${esc(loc("again.line", data))}</p>${pick("camp", true)}${pick("now", false)}</div>`,
    buttons: [
      { action: "cancel", label: loc("again.cancel"), callback: () => null },
      { action: "ok", label: loc("again.ask"), default: true, callback: (_event, button) => new FormData(/** @type {HTMLFormElement} */ (button.form)).get("rest") },
    ],
    rejectClose: false,
  });
  if (answer === "camp") return at + sleep - now;
  return answer === "now" ? need : null;
}

/**
 * Rest on a caster's sheet, on the client that pressed it.
 * @type {(actor: Actor.Implementation) => Promise<boolean>} false where the castings are to be restored at once, as with the switch off
 */
export const askSheetRest = async (actor) => {
  if (!asksTable()) return false;
  if (countInTheWay(partyIdOf(actor.id), REST_COUNT)) showCount();
  else await withSleep(actor);
  return true;
};

const withSleep = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (formationSets["sleep"]).command(async (/** @type {Actor.Implementation} */ actor) => {
  const need = sleepNeed();
  let seconds = need?.need ?? 0;
  let from = 0;
  if (need) {
    const counts = sleepCountsFrom(sleepOf(actor, need.need), worldNow(), need);
    const said = counts.at > worldNow() ? await askAgain(actor, counts, need.need) : counts.sleep;
    if (said === null) return;
    seconds = said;
    if (said > need.need) from = counts.at;
  }
  await pressCount({ op: "ask", kind: REST_COUNT, what: { actor: actor.uuid, seconds, from } });
});

/**
 * A caster's press as it reaches the Judge's client: a seat rests a body it owns.
 * @param {unknown} what
 * @param {import("../lib/table-count-logic.mjs").Person} user
 * @returns {Promise<import("../lib/table-count.mjs").Asked | null>}
 */
export async function openSheetRest(what, user) {
  const { actor: uuid, seconds, from } = /** @type {SheetRest} */ (what ?? {});
  const actor = /** @type {Actor.Implementation | null} */ (/** @type {unknown} */ (await foundry.utils.fromUuid(/** @type {never} */ (String(uuid)))));
  if (!actor?.testUserPermission(/** @type {never} */ (user), "OWNER") || !Number.isFinite(seconds) || Number(seconds) < 0) return null;
  const party = partyIdOf(actor.id);
  return { kind: REST_COUNT, party: party && getFormation(party) ? party : null, by: keyOf(user), who: user.name ?? "", seconds: Number(seconds), args: { actor: actor.uuid, ...(Number(from) > worldNow() ? { sleep: Number(from) } : {}) } };
}
