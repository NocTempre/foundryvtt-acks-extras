// @ts-check
/* global game, ChatMessage */
/**
 * The caster who rules a dungeon (RR 387-388), kept on the place the dungeon
 * is and shown under its rooms on the Forays tab: who the caster is, the area
 * they are attuned to, and the arcane power drawn from the rooms sworn to
 * them. A click throws or draws; a right click opens the figures first. The
 * arithmetic is `devotion-logic.mjs`.
 */
import { gpText } from "../lib/figure-text.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { optTable } from "../lib/tables.mjs";
import { askBoard, asksBoard, rollAction } from "../lib/throw-dialog.mjs";
import { docOf, escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";
import { dayOfWorldTime } from "../lib/world-time.mjs";
import { LANG_PREFIX } from "./constants.mjs";
import { attuning, drawnADay, fullness, worthOf } from "./devotion-logic.mjs";
import { announce, powerApi } from "./power-ledger-live.mjs";
import { askPress, throwPress } from "./research-press.mjs";
import { magicSets } from "./rules.mjs";

/** @typedef {import("./devotion-logic.mjs").Den} Den */
/** @typedef {import("./devotion-logic.mjs").Figures} Figures */
/** @typedef {{casterUuid: string, area: number | null, attuned: boolean, drawnOn: number | null}} Mastery */
/** @typedef {Actor.Stored & {system: {rooms: Den[], mastery: Mastery}}} Place */
/** @typedef {{actor: Place, element: HTMLElement}} Sheet */

const MASTERY_PREFIX = `${LANG_PREFIX}.mastery`;
const loc = makeLoc(MASTERY_PREFIX);
const devotionSet = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (magicSets["devotion"]);

/** The page's figures for a dungeon, empty where it is not read. */
const figuresNow = () => /** @type {Figures} */ ({ .../** @type {object | null} */ (optTable("devotion", "attuneProse")), .../** @type {object | null} */ (optTable("devotion", "drawProse")) });
const casterOf = (/** @type {Place} */ place) => /** @type {Actor.Stored | null} */ (docOf(place.system.mastery.casterUuid));

/** The days since power was last drawn, one where it never was; never more than arcane power lasts. */
function daysOwed(/** @type {Place} */ place, /** @type {Actor.Stored} */ caster) {
  const { drawnOn } = place.system.mastery;
  const today = dayOfWorldTime(game.time.worldTime);
  const days = drawnOn === null || today === null ? 1 : Math.max(0, today - drawnOn);
  return Math.min(days, powerApi.lifetimes(caster).arcane.span ?? days);
}

/**
 * What the strip under the rooms shows.
 * @param {Place} place
 */
export async function masteryView(place) {
  await devotionSet.load();
  const { mastery, rooms } = place.system;
  const figures = figuresNow();
  const { all, sworn } = worthOf(rooms);
  const { lairs, most } = fullness(rooms, figures);
  const daily = drawnADay(sworn, figures);
  const { penalty, hours } = attuning(mastery.area ?? 0, figures);
  return {
    ...mastery,
    casters: game.actors.filter((actor) => actor.type === ACTOR_TYPE.character).map(({ uuid, name }) => ({ uuid, name, selected: uuid === mastery.casterUuid })),
    lines: [
      loc("worth", { all: gpText(all), sworn: gpText(sworn) }),
      daily === null ? "" : loc("daily", { n: gpText(daily) }),
      most === null || rooms.length === 0 ? "" : loc(lairs >= most ? "full" : "lairs", { lairs: String(lairs), most: String(most) }),
      mastery.area === null || mastery.attuned || penalty === null || hours === null ? "" : loc("walk", { hours: String(hours), n: String(penalty) }),
    ].filter(Boolean),
  };
}

/**
 * Wire the strip's fields.
 * @param {Sheet} sheet
 */
export function bindMastery({ actor, element }) {
  for (const box of /** @type {NodeListOf<HTMLInputElement | HTMLSelectElement>} */ (element.querySelectorAll("[data-mastery]"))) {
    box.addEventListener("change", (event) => {
      event.stopPropagation();
      actor.update(/** @type {never} */ (changeOf(box))).catch(console.error);
    });
  }
}

/**
 * One field's change; another caster is not attuned to what the last one was.
 * @param {HTMLInputElement | HTMLSelectElement} box
 */
function changeOf(box) {
  const { mastery: key = "" } = box.dataset;
  if ("checked" in box && box.type === "checkbox") return { [`system.mastery.${key}`]: box.checked };
  if (box.type === "number") return { [`system.mastery.${key}`]: numOrNull(box.value) };
  return { [`system.mastery.${key}`]: box.value, "system.mastery.attuned": false, "system.mastery.drawnOn": null };
}

/**
 * Tell the Judges what came of a press.
 * @param {Place} place
 * @param {{title: string, rows?: object[], lines: string[], rolls?: Roll<Record<string, unknown>>[]}} card
 */
async function tell(place, { title, rows = [], lines, rolls = [] }) {
  const content = renderRollCard({ title, subtitle: place.name, sections: rows.length > 0 ? [{ rows: /** @type {import("../lib/roll-card.mjs").RollCardRow[]} */ (rows) }] : [], lines: lines.filter(Boolean), bare: true });
  await postToJudges(/** @type {never} */ ({ content, speaker: ChatMessage.getSpeaker({ actor: place }), rolls }));
}

const attune = devotionSet.command(async (/** @type {Place} */ place, /** @type {Actor.Stored} */ caster, /** @type {Event} */ event) => {
  const { penalty, hours } = attuning(place.system.mastery.area ?? 0, figuresNow());
  const against = { penalty: penalty ?? 0, why: loc("area") };
  const edit = await askPress(caster, { title: loc("attuneTitle", { name: place.name }), event, against });
  if (!edit) return;
  const { success, row, roll } = await throwPress(caster, edit, against);
  if (success !== null) await place.update(/** @type {never} */ ({ "system.mastery.attuned": success }));
  await tell(place, { title: loc("attuneTitle", { name: place.name }), rows: [row], rolls: [roll], lines: [hours === null ? "" : loc("walked", { hours: String(hours) }), success === null ? loc("unread") : loc(success ? "attunedNow" : "notAttuned"), loc("cite.attune")] });
});

/**
 * The board of a draw: the days and what each gives.
 * @param {{days: number, daily: number | null}} worked
 * @returns {Promise<{days: number, daily: number | null} | null>}
 */
const askDraw = ({ days, daily }) => askBoard({
  title: loc("drawTitle"),
  content: `<div class="form-group"><label for="mastery-days">${esc(loc("days"))}</label><input type="number" id="mastery-days" name="days" min="0" step="1" value="${days}"></div>
    <div class="form-group"><label for="mastery-daily">${esc(loc("dailyField"))}</label><input type="number" id="mastery-daily" name="daily" min="0" step="1" value="${daily ?? ""}"></div>`,
  read: (said) => ({ days: numOrNull(said("days")) ?? 0, daily: numOrNull(said("daily")) }),
  once: { icon: "fa-solid fa-hat-wizard", label: loc("draw") },
});

const draw = devotionSet.command(async (/** @type {Place} */ place, /** @type {Actor.Stored} */ caster, /** @type {Event} */ event) => {
  const { sworn } = worthOf(place.system.rooms);
  const worked = { days: daysOwed(place, caster), daily: drawnADay(sworn, figuresNow()) };
  const said = asksBoard(event) ? await askDraw(worked) : worked;
  if (!said) return;
  const amount = said.days * (said.daily ?? 0);
  if (amount <= 0) {
    notifyGuidance("warn", loc(said.daily === null ? "unread" : "nothing"));
    return;
  }
  if (!announce(await powerApi.gain(caster, "arcane", { amount, name: place.name, img: place.img ?? undefined }))) return;
  await place.update(/** @type {never} */ ({ "system.mastery.drawnOn": dayOfWorldTime(game.time.worldTime) }));
  await tell(place, { title: loc("drawTitle"), lines: [loc("drawn", { name: caster.name, n: gpText(amount), days: String(said.days), daily: gpText(said.daily ?? 0) }), place.system.mastery.attuned ? "" : loc("unattuned"), loc("cite.draw")] });
});

/**
 * A press of the strip, for the caster it names.
 * @param {(place: Place, caster: Actor.Stored, event: Event) => unknown} press
 */
const byMaster = (press) => /** @type {(this: Sheet, event: Event) => Promise<void>} */ (async function pressed(event) {
  if (!game.user.isGM) return;
  const typing = /** @type {HTMLInputElement | null} */ (this.element.querySelector("[data-mastery]:focus"));
  if (typing) await this.actor.update(/** @type {never} */ (changeOf(typing)));
  const caster = casterOf(this.actor);
  if (caster) await press(this.actor, caster, event);
  else notifyGuidance("warn", loc("noCaster"));
});

/** The strip's presses, by their `data-action`. */
export const MASTERY_ACTIONS = {
  masteryAttune: rollAction(byMaster(attune)),
  masteryDraw: rollAction(byMaster(draw)),
};
