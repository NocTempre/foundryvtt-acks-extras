// @ts-check
/* global game, ChatMessage, Roll */
/**
 * What befalls a ruler raising troops this month (JJ 111-112): one roll on the
 * imported table, and the day it comes on. What comes is written to a field of
 * the month; its effect is the Judge's to play.
 */
import { LANG_PREFIX } from "./constants.mjs";
import { monthSet, sacredOf } from "./month.mjs";
import { rowsOf } from "../lib/sheet-rows.mjs";
import * as services from "../lib/services.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { optTable } from "../lib/tables.mjs";
import { askBoard, asksBoard } from "../lib/throw-dialog.mjs";
import { withSwap } from "../lib/table-swaps.mjs";
import { docOf, escape as esc, makeLoc, numOrNull, replaced } from "../lib/util.mjs";
import { dateLabel, monthStart, nextMonthStart, secondsPerDay } from "../lib/world-time.mjs";

/** @typedef {import("./month.mjs").DomainActor} DomainActor */
/** @typedef {{id: string, name: string, min: number, max: number, text: string, classSteps?: number, classMonths?: string}} Vagary */
/** @typedef {{uuid: string, name: string, families: number}} Town */
/** @typedef {{button: (place: Town, shift: {steps: number, months: number, note: string}) => import("../lib/roll-card.mjs").RollCardAction}} MarketShift */
/** @typedef {{entry?: string, natural?: number | null, modifier?: number | null, day?: number | null}} Said  What a hand set for this roll. */

const VAGARY_PREFIX = `${LANG_PREFIX}.vagary`;
const loc = makeLoc(VAGARY_PREFIX);

const DIE = "1d100";
/** The name the roll's modifier is saved under among the month's figures. */
const MODIFIER_KEY = "vagaryModifier";

/** @returns {Vagary[]} the table's entries from the lowest roll up, none where it is not imported */
const entries = () => [.../** @type {{rows?: Vagary[]} | null} */ (optTable("vagaries", "recruitment"))?.rows ?? []].toSorted((a, b) => a.min - b.min);

/**
 * The entry a total comes to; a total off either end of the table takes the end it passed.
 * @param {Vagary[]} rows
 * @param {number} total
 * @returns {Vagary | null}
 */
const vagaryAt = (rows, total) => rows.findLast((row) => row.min <= total) ?? rows[0] ?? null;

/**
 * The open month's first moment and its days, null with no calendar to bound it.
 * @returns {{start: number, days: number} | null}
 */
function monthSpan() {
  const start = monthStart(game.time.worldTime);
  const end = nextMonthStart(game.time.worldTime);
  return start === null || end === null ? null : { start, days: Math.max(1, Math.round((end - start) / secondsPerDay())) };
}

/**
 * The board: the die and its modifier, or the entry itself, and the day it comes.
 * @param {DomainActor} domain
 * @param {import("../lib/table-swaps.mjs").TableSwap} swap
 * @returns {Promise<Said | null>} null when nothing is to be rolled
 */
function askVagary(domain, swap) {
  const { edits } = domain.system.month;
  const rolled = loc("board.rolled");
  const field = (/** @type {string} */ name, /** @type {string} */ control) => `<div class="form-group"><label for="vagary-${name}">${esc(loc(`board.${name}`))}</label>${control}</div>`;
  const number = (/** @type {string} */ name, /** @type {string} */ value = "") => field(name, `<input type="number" id="vagary-${name}" name="${name}" step="1" value="${value}" placeholder="${esc(name === "modifier" ? "0" : rolled)}">`);
  const picks = () => entries().map((row) => `<option value="${esc(row.id)}">${row.min}-${row.max} ${esc(row.name)}</option>`).join("");
  return askBoard({
    title: loc("title"),
    tables: { keys: ["vagaries.recruitment"], swap },
    content: () => `<p class="hint">${esc(loc("board.hint"))}</p>${field("entry", `<select id="vagary-entry" name="entry"><option value="">${esc(rolled)}</option>${picks()}</select>`)}
      ${number("natural")}${number("modifier", String(edits[MODIFIER_KEY] ?? ""))}${number("day")}`,
    read: (valueOf) => {
      const entry = valueOf("entry");
      return { entry: typeof entry === "string" ? entry : "", natural: numOrNull(valueOf("natural")), modifier: numOrNull(valueOf("modifier")), day: numOrNull(valueOf("day")) };
    },
    save: async (/** @type {Said} */ { modifier }) => {
      const { [MODIFIER_KEY]: _old, ...others } = domain.system.month.edits;
      await domain.update(/** @type {never} */ ({ "system.month.edits": replaced(modifier ? { ...others, [MODIFIER_KEY]: modifier } : others) }));
    },
  });
}

/**
 * What comes: the entry a hand picked, or the die's.
 * @param {DomainActor} domain
 * @param {Said} said
 * @param {(formula: string) => Promise<number>} throwOne
 * @returns {Promise<{entry: Vagary | null, total: number | null, how: string}>}
 */
async function drawn(domain, said, throwOne) {
  const rows = entries();
  const picked = rows.find((row) => row.id === said.entry);
  if (picked) return { entry: picked, total: null, how: loc("card.byHand") };
  if (rows.length === 0) return { entry: null, total: null, how: "" };
  const modifier = said.modifier ?? domain.system.month.edits[MODIFIER_KEY] ?? 0;
  const natural = said.natural ?? (await throwOne(DIE));
  const total = natural + modifier;
  return { entry: vagaryAt(rows, total), total, how: loc("card.sum", { natural: String(natural), modifier: modifier < 0 ? `−${Math.abs(modifier)}` : `+${modifier}` }) };
}

/**
 * The day of the open month it comes on, "" with no calendar.
 * @param {number | null | undefined} typed
 * @param {(formula: string) => Promise<number>} throwOne
 */
async function dayOf(typed, throwOne) {
  const span = monthSpan();
  if (!span) return "";
  const day = typed ?? (await throwOne(`1d${span.days}`));
  return dateLabel(span.start + (day - 1) * secondsPerDay());
}

/**
 * The button that moves the class of the domain's largest settlement with a market, for an entry that does.
 * @param {DomainActor} domain
 * @param {Vagary | null} entry
 * @param {(formula: string) => Promise<number>} throwOne
 */
async function shiftButtons(domain, entry, throwOne) {
  const service = /** @type {MarketShift | null} */ (services.get("market-shift"));
  if (!service || !entry?.classSteps || !entry.classMonths) return [];
  const towns = /** @type {{uuid?: string}[]} */ (rowsOf(domain.system.holdings)).flatMap(({ uuid }) => {
    const place = /** @type {{uuid: string, name: string, system?: {market?: {urbanFamilies?: number | null} | null}} | null} */ (uuid ? docOf(uuid) : null);
    return place?.system?.market ? [{ uuid: place.uuid, name: place.name, families: place.system.market.urbanFamilies ?? 0 }] : [];
  });
  const [town] = towns.toSorted((a, b) => b.families - a.families);
  return town ? [service.button(town, { steps: entry.classSteps, months: await throwOne(entry.classMonths), note: entry.name })] : [];
}

/**
 * Roll what comes and when, write it to the month, and post it to the Judge.
 * @param {DomainActor} domain
 * @param {Said} said
 */
async function throwVagary(domain, said) {
  /** @type {Roll[]} */
  const dice = [];
  const throwOne = async (/** @type {string} */ formula) => {
    const roll = await new Roll(formula).evaluate();
    dice.push(roll);
    return roll.total;
  };
  const { entry, total, how } = await drawn(domain, said, throwOne);
  const when = entry ? await dayOf(said.day, throwOne) : "";
  if (entry) await domain.update(/** @type {never} */ ({ "system.month.vagary": when ? loc("kept", { name: entry.name, when }) : entry.name }));
  const buttons = await shiftButtons(domain, entry, throwOne);
  const sacred = sacredOf(domain);
  const content = renderRollCard({
    buttons,
    title: loc("title"),
    subtitle: domain.name,
    sections: [{ rows: [{ name: entry?.name ?? loc("card.none"), detail: how, total: total ?? "" }] }],
    lines: [entry?.text ?? loc("card.blank"), when ? loc("card.when", { when }) : "", sacred === 0 ? "" : loc(sacred > 0 ? "card.blessed" : "card.cursed"), loc("card.cite")].filter(Boolean),
  });
  await postToJudges(/** @type {never} */ ({ content, speaker: ChatMessage.getSpeaker({ actor: domain }), rolls: dice }));
}

/** Roll a vagary of recruitment: a click rolls, a right click asks the board first. */
export const pressVagary = monthSet.command(
  /**
   * @param {DomainActor} domain
   * @param {Event | null} event none where the whole realm is rolled for
   */
  (domain, event) => withSwap(async (swap) => {
    const said = event && asksBoard(event) ? await askVagary(domain, swap) : {};
    if (said) await throwVagary(domain, said);
  }),
);
