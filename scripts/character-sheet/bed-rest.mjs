// @ts-check
/* global ChatMessage, game */
/**
 * The bed rest a Mortal Wounds result calls for (RR pp. 301, 518), from the
 * press beside **Record wound** on its card.
 *
 * A click puts the wounded in bed for what the imported row states without
 * magic; a right click opens the board, where magical healing or any other
 * length is chosen. The rest is an ordinary timed condition
 * (`lib/timed-condition.mjs`), Incapacitated until the world clock passes it, so
 * a Judge ends it early by deleting it. What it holds healing to is
 * `lib/bed-rest.mjs`'s.
 */
import { BED_REST_FLAG } from "../lib/bed-rest.mjs";
import { MODULE_ID } from "../lib/constants.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { citeOf, optTable } from "../lib/tables.mjs";
import { askBoard, asksBoard } from "../lib/throw-dialog.mjs";
import { lengthSeconds, timedConditionData } from "../lib/timed-condition.mjs";
import { countKey, escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";
import { dateLabel } from "../lib/world-time.mjs";
import { WOUNDS_DOC } from "../lib/wounds.mjs";
import { LANG } from "./constants.mjs";
import { characterSheetSets } from "./rules.mjs";

/** @typedef {{count: number | null, unit: string, magicDays?: number | null}} Rest A row of the bed rest table; `magicDays` is what magical healing leaves of it. */
/** @typedef {{count: number, unit: string, magic: boolean}} Said */

const BED_REST_PREFIX = `${LANG}.bedRest`;
const loc = makeLoc(BED_REST_PREFIX);

/** The spans a rest is counted in. */
const UNITS = Object.freeze(["day", "week", "month"]);

/** A length as it reads: "2 week(s)". */
const lengthText = (/** @type {number} */ count, /** @type {string} */ unit) => game.i18n.format(countKey(`${BED_REST_PREFIX}.unit.${unit}`, count), { count: String(count) });

/**
 * The board: how the wounded was healed, and the length where neither is it.
 * @param {string} name
 * @param {Rest | null} row
 * @returns {Promise<Said | null>}
 */
function askRest(name, row) {
  const magic = numOrNull(row?.magicDays);
  const ways = [
    ...(row?.count ? [{ value: "plain", label: loc("plain", { length: lengthText(row.count, row.unit) }) }] : []),
    ...(magic === null ? [] : [{ value: "magic", label: loc("magic", { length: lengthText(magic, "day") }) }]),
    { value: "own", label: loc("own") },
  ];
  const options = ways.map(({ value, label }) => `<option value="${value}">${esc(label)}</option>`).join("");
  const units = UNITS.map((unit) => `<option value="${unit}"${unit === row?.unit ? " selected" : ""}>${esc(loc(`span.${unit}`))}</option>`).join("");
  return askBoard({
    title: loc("title", { name }),
    content: [
      `<div class="form-group"><label for="bed-rest-way">${esc(loc("way"))}</label><select id="bed-rest-way" name="way">${options}</select></div>`,
      `<div class="form-group"><label for="bed-rest-count">${esc(loc("length"))}</label><div class="form-fields"><input type="number" id="bed-rest-count" name="count" min="0" step="1" value="${row?.count ?? ""}"><select name="unit" aria-label="${esc(loc("length"))}">${units}</select></div></div>`,
    ].join(""),
    once: { icon: "fa-solid fa-bed", label: loc("start") },
    read: (valueOf) => {
      const way = valueOf("way");
      if (way === "plain" && row?.count) return { count: row.count, unit: row.unit, magic: false };
      if (way === "magic" && magic !== null) return { count: magic, unit: "day", magic: true };
      return { count: Math.trunc(numOrNull(valueOf("count")) ?? 0), unit: UNITS.find((unit) => unit === valueOf("unit")) ?? "day", magic: false };
    },
  });
}

/**
 * Put the wounded to bed for what the card's band states, and say so on a card.
 * A band the table gives no rest is told and writes nothing; with nothing
 * imported the board opens on a click too.
 */
export const startBedRest = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (characterSheetSets["wounds"]).command(async (/** @type {Actor.Implementation} */ actor, /** @type {number | null} */ band, /** @type {string} */ message, /** @type {unknown} */ event) => {
  const table = /** @type {Record<string, Rest> | null} */ (optTable(WOUNDS_DOC, "bedRest"));
  const row = table?.[`band${band}`] ?? null;
  const board = asksBoard(event) || !table || band === null;
  if (!board && !row?.count) {
    notifyGuidance("info", loc("none", { name: actor.name }));
    return false;
  }
  const said = board ? await askRest(actor.name, row) : { count: Number(row?.count), unit: String(row?.unit), magic: false };
  if (!said) return false;
  if (said.count <= 0) {
    notifyGuidance("info", loc("none", { name: actor.name }));
    return false;
  }
  const { data } = await timedConditionData({ state: { status: "incapacitated", lasts: String(said.count), unit: said.unit }, rowKey: BED_REST_FLAG });
  const stored = /** @type {{flags: Record<string, Record<string, unknown>>}} */ (data);
  const healsTo = /** @type {{healsTo?: number} | null} */ (optTable(WOUNDS_DOC, "bedRestHeal"))?.healsTo ?? null;
  const flags = { ...stored.flags, [MODULE_ID]: { ...stored.flags[MODULE_ID], [BED_REST_FLAG]: { message, healsTo } } };
  await actor.createEmbeddedDocuments("ActiveEffect", [/** @type {never} */ ({ ...stored, name: loc("name"), flags })]);
  const seconds = lengthSeconds(said.count, said.unit);
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: /** @type {Actor.Stored} */ (actor) }),
    content: renderRollCard({
      title: loc("name"),
      subtitle: actor.name,
      sections: [{ rows: [{ name: loc(said.magic ? "byMagic" : "byRest"), total: lengthText(said.count, said.unit), detail: board ? loc("set") : citeOf(WOUNDS_DOC, "bedRest") ?? "" }] }],
      lines: [...(seconds === null ? [] : [loc("until", { date: dateLabel(game.time.worldTime + seconds) })]), loc("cite")],
    }),
  });
  return true;
});
