// @ts-check
/* global ChatMessage, game */
/**
 * The count of uses of an ability a rule limits: each `capability` or
 * `spellLike` row with a frequency is one count, shown on the Abilities tab
 * with a press that spends a use.
 *
 * A use is stored as the world time it was spent at (`abilityUses`, by the row's
 * key), so it comes back when the clock passes its period and nothing resets
 * it. A period whose length only the page states (`wait` on the row) stands
 * until the board clears it where the length is not imported.
 *
 * How many uses a row allows is its `value`, read at the holder's level, or one.
 * Each copy of an ability keeps its own count. A slot given back
 * (`classes/regain.mjs`) is a `resource` row and none of this file's.
 */
import { itemCite } from "../lib/library.mjs";
import { printedFrequencyText, useKey } from "../lib/magic-vocab.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { askBoard, asksBoard, keepEntry, savedChange } from "../lib/throw-dialog.mjs";
import { modifierValue } from "../lib/typed-modifiers.mjs";
import { escape as esc, makeLoc } from "../lib/util.mjs";
import { abilityPowers } from "../lib/ability-powers.mjs";
import { automationOn } from "../lib/automations.mjs";
import { currentCalendar, dayOfWorldTime, isSpanUnit, monthStart, passageSeconds, spanSeconds } from "../lib/world-time.mjs";
import { FLAG_EXTRAS, LANG_PREFIX, MODULE_ID } from "./constants.mjs";

const USES_PREFIX = `${LANG_PREFIX}.uses`;
const loc = makeLoc(USES_PREFIX);

/** The item flag the spent uses are stored under. */
const USES_FLAG = "abilityUses";

/** The row types a frequency limits. */
const COUNTED_TYPES = new Set(["capability", "spellLike"]);

/** @typedef {{type?: string, frequency?: string, frequencyText?: string, spell?: string, value?: unknown, wait?: number | null, waitUnit?: string}} LimitedRow An effect row, as far as its uses go. */

/** @typedef {{id: string | null, name: string, isOwner: boolean, getFlag: (scope: string, key: string) => unknown, update: (data: object) => Promise<unknown>}} AbilityItem What is read of an ability. */

/** @typedef {{timeToComponents?: (time: number) => {year?: number, season?: number}}} YearCalendar */

/**
 * One count. `allowed` is null where nothing says how many the rule gives.
 * @typedef {{key: string, spell: string, frequency: string, often: string, allowed: number | null, worked: number | null, spent: number[]}} UseCount
 */

/**
 * A reading of the clock two times share when they fall in one season or year of the calendar; null with no calendar.
 * @param {number} time
 * @param {"season" | "year"} unit
 * @returns {string | null}
 */
function calendarSpan(time, unit) {
  const calendar = /** @type {YearCalendar | null} */ (/** @type {unknown} */ (currentCalendar()));
  const parts = calendar?.timeToComponents?.(time);
  if (!parts || (unit === "season" && parts.season === undefined)) return null;
  return unit === "season" ? `${parts.year}:${parts.season}` : String(parts.year);
}

/**
 * Whether a use spent at `at` is out for less than a length of time.
 * @param {number} at
 * @param {number} now
 * @param {number | null} seconds
 * @returns {boolean} true where the length is not known
 */
const within = (at, now, seconds) => seconds === null || seconds <= 0 || now - at < seconds;

/**
 * A length of time in seconds, in any `TIME_UNITS` unit; null where the clock gives none.
 * @param {number} count
 * @param {string} unit
 * @returns {number | null}
 */
export function lengthOf(count, unit) {
  const word = unit.replace(/s$/u, "");
  return isSpanUnit(word) ? passageSeconds({ count, unit: word }) : spanSeconds(count, unit);
}

/** @type {Record<string, (at: number, now: number, row: LimitedRow) => boolean>} Whether a use spent at `at` still counts, by frequency. A frequency with no entry limits nothing. */
const STILL_SPENT = {
  perTurn: (at, now) => within(at, now, lengthOf(1, "turns")),
  perHour: (at, now) => within(at, now, lengthOf(1, "hours")),
  perDay: (at, now) => dayOfWorldTime(at) === dayOfWorldTime(now),
  perWeek: (at, now) => within(at, now, lengthOf(1, "weeks")),
  perMonth: (at, now) => monthStart(at) === monthStart(now),
  perSeason: (at, now) => calendarSpan(at, "season") === calendarSpan(now, "season"),
  perYear: (at, now) => calendarSpan(at, "year") === calendarSpan(now, "year"),
  printedFreq1: (at, now, row) => within(at, now, waitSeconds(row)),
  printedFreq2: (at, now, row) => within(at, now, waitSeconds(row)),
  printedFreq3: (at, now) => dayOfWorldTime(at) === dayOfWorldTime(now),
};

/**
 * The length the page gives between two uses, in seconds; null where none was read.
 * @param {LimitedRow} row
 * @returns {number | null}
 */
const waitSeconds = (row) => (row.wait && row.waitUnit ? lengthOf(row.wait, row.waitUnit) : null);

/** The id a count's saved change is kept under on its item. */
const savedId = (/** @type {string} */ key) => `uses-${key}`;

/**
 * The world time now.
 * @returns {number}
 */
const worldNow = () => game.time.worldTime;

/**
 * Whether a row states no count: no value at all, or the empty flat one the row editor stores.
 * @param {unknown} value
 */
function statesNone(value) {
  if (value === undefined || value === null) return true;
  const { kind, flat } = /** @type {{kind?: string, flat?: unknown}} */ (value);
  return kind === "flat" && (flat === null || flat === undefined);
}

/**
 * How many uses a row allows: its value at the holder's level, one with no
 * value, null for a printed count nobody read.
 * @param {unknown} actor
 * @param {AbilityItem} item
 * @param {LimitedRow} row
 * @returns {number | null}
 */
function allowedBy(actor, item, row) {
  if (statesNone(row.value)) return row.frequency === "printedFreq3" ? null : 1;
  const { value } = modifierValue(/** @type {object} */ (actor), item, row);
  return value === null ? null : Math.max(0, Math.floor(value));
}

/**
 * An ability's effect rows.
 * @param {AbilityItem} item
 * @returns {LimitedRow[]}
 */
const rowsOf = (item) => [.../** @type {{effects?: LimitedRow[]} | undefined} */ (item.getFlag(MODULE_ID, FLAG_EXTRAS))?.effects ?? []];

/**
 * The counts an ability keeps, one for each limited row.
 * @param {unknown} actor
 * @param {unknown} ability
 * @returns {UseCount[]}
 */
export function useCounts(actor, ability) {
  const item = /** @type {AbilityItem} */ (ability);
  const stored = /** @type {Record<string, number[] | undefined> | undefined} */ (item.getFlag(MODULE_ID, USES_FLAG));
  /** @type {Map<string, UseCount>} */
  const counts = new Map();
  for (const row of rowsOf(item)) {
    const { frequency = "", spell = "" } = row;
    const stillSpent = STILL_SPENT[frequency];
    if (!stillSpent || !COUNTED_TYPES.has(row.type ?? "")) continue;
    const key = useKey(row);
    if (counts.has(key)) continue;
    const now = worldNow();
    const worked = allowedBy(actor, item, row);
    const allowed = worked === null ? null : Math.max(0, worked + (savedChange(item, savedId(key))?.modifier ?? 0));
    const spent = Array.from(stored?.[key] ?? []).filter((at) => stillSpent(at, now, row));
    counts.set(key, { key, spell, frequency, often: printedFrequencyText(frequency, row.frequencyText), allowed, worked, spent });
  }
  return [...counts.values()];
}

/**
 * A count in words: what is left of it, or what is used where nothing says how many there are.
 * @param {{allowed: number | null, used: number, frequency: string}} count
 * @returns {string}
 */
export function countText({ allowed, used, frequency }) {
  const when = loc(`when.${frequency}`);
  return allowed === null ? loc("used", { used: String(used), when }) : loc("left", { left: String(Math.max(0, allowed - used)), max: String(allowed), when });
}

/**
 * An ability's counts as its row on the sheet draws them.
 * @param {unknown} actor
 * @param {unknown} ability
 * @returns {Array<{key: string, text: string, tip: string, press: string, out: boolean}>}
 */
export function useChips(actor, ability) {
  const item = /** @type {AbilityItem} */ (ability);
  const cite = itemCite(/** @type {never} */ (item));
  const casting = new Map((automationOn("automatePowerSpells") ? abilityPowers(/** @type {object} */ (ability)) : []).map((power) => [power.key, power]));
  const pressFor = (/** @type {string} */ key, /** @type {string} */ name) => loc(casting.has(key) ? "cast" : "press", { ability: name });
  const counts = useCounts(actor, item);
  // A spell nothing counts, such as one cast at will, has its press all the same.
  const free = /** @type {LimitedRow[]} */ (rowsOf(item)).filter((row) => casting.has(useKey(row)) && counts.every(({ key }) => key !== useKey(row)));
  const chips = counts.map((count) => {
    const used = count.spent.length;
    return {
      key: count.key,
      text: countText({ ...count, used }),
      tip: [count.spell, count.often, cite].filter(Boolean).join(" · "),
      press: pressFor(count.key, count.spell || item.name),
      out: count.allowed !== null && used >= count.allowed,
    };
  });
  return [...chips, ...free.map((row) => {
    const { spell = "", frequency = "", frequencyText } = row;
    const [key, text] = [useKey(row), spell === "" ? item.name : spell];
    return { key, text, tip: [printedFrequencyText(frequency, frequencyText), cite].filter(Boolean).join(" · "), press: pressFor(key, text), out: false };
  })];
}

/**
 * A whole number of at least zero from a field, else null.
 * @param {unknown} value
 * @returns {number | null}
 */
export function wholeOf(value) {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/**
 * The stored times once a hand sets how many uses are spent: the latest are kept, and a missing one is spent now.
 * @param {number[]} spent
 * @param {number} used
 * @returns {number[]}
 */
function spentAs(spent, used) {
  const kept = used > 0 ? spent.slice(-used) : [];
  while (kept.length < used) kept.push(worldNow());
  return kept;
}

/**
 * Store a count's spent uses.
 * @param {AbilityItem} item
 * @param {string} key
 * @param {number[]} spent
 */
async function storeSpent(item, key, spent) {
  await item.update({ [`flags.${MODULE_ID}.${USES_FLAG}.${key}`]: spent });
}

/**
 * Spend one use beside those already spent.
 * @param {AbilityItem} item
 * @param {UseCount} count
 * @param {number} used  how many were spent before it
 * @returns {Promise<{at: number, used: number}>} when it was spent, and how many are now
 */
export async function takeUse(item, count, used) {
  const at = worldNow();
  const spent = [...spentAs(count.spent, used), at];
  await storeSpent(item, count.key, spent);
  return { at, used: spent.length };
}

/**
 * Give one use back.
 * @param {AbilityItem} item
 * @param {string} key  the count's
 * @param {number} at  when it was spent
 */
export async function giveBackUse(item, key, at) {
  const stored = /** @type {Record<string, number[] | undefined> | undefined} */ (item.getFlag(MODULE_ID, USES_FLAG))?.[key] ?? [];
  const place = stored.lastIndexOf(at);
  if (place !== -1) await storeSpent(item, key, stored.toSpliced(place, 1));
}

/**
 * Keep how many uses a count has and how many are spent.
 * @param {AbilityItem} item
 * @param {UseCount} count
 * @param {{allowed: number | null, used: number}} said
 */
export async function keepCount(item, count, { allowed, used }) {
  const by = allowed === null ? 0 : allowed - (count.worked ?? 0);
  await keepEntry(item, savedId(count.key), by === 0 ? null : { modifier: by, target: 0 });
  await storeSpent(item, count.key, spentAs(count.spent, used));
}

/**
 * The board: how many uses the count has and how many are spent. Save keeps both and spends nothing.
 * @param {AbilityItem} item
 * @param {UseCount} count
 * @returns {Promise<{allowed: number | null, used: number} | null>}
 */
async function askUse(item, count) {
  /** @type {(name: string, value: number | null) => string} */
  const group = (name, value) => `<div class="form-group"><label for="acks-extras-uses-${name}">${esc(loc(name))}</label><input type="number" min="0" step="1" id="acks-extras-uses-${name}" name="${name}" value="${value ?? ""}"></div>`;
  return askBoard({
    title: count.spell ? `${item.name}: ${count.spell}` : item.name,
    content: `<p class="hint">${esc(loc("hint", { when: loc(`when.${count.frequency}`) }))}</p>${group("allowed", count.allowed)}${group("spent", count.spent.length)}`,
    once: { icon: "fa-solid fa-hand-sparkles", label: loc("once") },
    read: (valueOf) => ({ allowed: wholeOf(valueOf("allowed")), used: wholeOf(valueOf("spent")) ?? count.spent.length }),
    save: (said) => keepCount(item, count, said),
  });
}

/**
 * Spend one use of an ability and say so on a card; a right click opens the board.
 * @param {unknown} holder  the actor
 * @param {string} itemId
 * @param {string} key  the count's
 * @param {Event | null} [event]
 * @returns {Promise<boolean>} whether a use was spent
 */
export async function spendUse(holder, itemId, key, event = null) {
  const actor = /** @type {Actor.Implementation} */ (holder);
  const item = /** @type {AbilityItem | undefined} */ (/** @type {unknown} */ (actor.items.get(itemId)));
  const count = item?.isOwner ? useCounts(actor, item).find((c) => c.key === key) : undefined;
  if (!item || !count) return false;
  const board = asksBoard(event);
  if (!board && count.allowed !== null && count.spent.length >= count.allowed) {
    notifyGuidance("warn", loc("none", { ability: item.name, when: loc(`when.${count.frequency}`) }));
    return false;
  }
  const said = board ? await askUse(item, count) : { allowed: count.allowed, used: count.spent.length };
  if (!said) return false;
  const { used } = await takeUse(item, count, said.used);
  const past = said.allowed !== null && used > said.allowed;
  const changed = said.allowed !== count.worked;
  const content = renderRollCard({
    title: item.name,
    subtitle: actor.name,
    sections: [{ rows: [{ name: count.spell || item.name, total: countText({ allowed: said.allowed, used, frequency: count.frequency }), detail: [count.often, itemCite(/** @type {never} */ (item))].filter(Boolean).join(" · ") }] }],
    lines: [
      ...(changed ? [loc("changed", { from: String(count.worked ?? "—"), to: String(said.allowed ?? "—") })] : []),
      ...(past ? [loc("past")] : []),
    ],
    labels: { total: loc("uses") },
  });
  const { postInChatMode } = await import("../lib/roll-audience.mjs");
  await postInChatMode({ content, speaker: ChatMessage.getSpeaker({ actor: /** @type {Actor.Stored} */ (actor) }) });
  return true;
}
