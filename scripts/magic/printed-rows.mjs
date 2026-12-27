// @ts-check
/**
 * How the build a book prints for one of its spells meets the effect rows read
 * from that spell's own page. The build's figures stand, but in the rows a spell
 * keeps as its page has them; what a chart has no word for is kept from the
 * page. Pure: the import and the Build tab's press share it.
 */
import { PRINTED_ORIGIN } from "../lib/magic-vocab.mjs";

/** @typedef {Record<string, unknown>} EffectRow */

/** Whether a figure says nothing. */
export const unsaid = (/** @type {unknown} */ figure) => figure === undefined || figure === null || figure === "" || (typeof figure === "object" && Reflect.get(figure, "kind") === "flat" && (Reflect.get(figure, "flat") ?? null) === null);

/** The figures of an effect that rolls: a build that leaves one out has none. */
const ROLLED = Object.freeze(["value", "max", "roll", "rollBonus", "throwDice", "throwDiceMax"]);
/** When an effect comes again, whose a creature is once the spell ends, and what it is a choice among: the page's own row says it closer than a chart's. */
const CLOSER = Object.freeze(["recur", "recurAt", "recurSave", "control", "controlEnd", "pick", "pickOption"]);

/**
 * A row of the build with what the page's own row says and the build does not.
 * @param {EffectRow} row
 * @param {EffectRow} read the row it is written in place of
 * @returns {EffectRow}
 */
function besides(row, read) {
  const { note: _label, exemptSizeOver: _size, ...stated } = row;
  const said = Object.fromEntries(Object.entries(stated).filter(([, figure]) => !unsaid(figure)));
  if (read["type"] !== row["type"]) return { ...said, note: read["note"] };
  const rolls = !unsaid(said["roll"]);
  const { unread, ...kept } = Object.fromEntries(Object.entries(read).filter(([key]) => !rolls || !ROLLED.includes(key)));
  const closer = Object.fromEntries(CLOSER.filter((key) => read[key] !== undefined).map((key) => [key, read[key]]));
  // A figure the page left blank stays marked so, unless the build gives it.
  const blank = Array.isArray(unread) ? unread.filter((key) => said[String(key)] === undefined && !(rolls && ROLLED.includes(String(key)))) : [];
  // An effect with no save on one its page calls willing stays the willing's.
  const willing = read["appliesTo"] === "recipient" && row["appliesTo"] === "target" && row["saveEffect"] === "none" ? { appliesTo: "recipient" } : {};
  return { ...kept, ...said, ...closer, ...willing, ...(blank.length > 0 ? { unread: blank } : {}) };
}

/** What an effect row does, whatever its figures: two that say the same are one. */
export const doing = (/** @type {EffectRow} */ { type, target, conditions, ref, gate, movementMode }) => JSON.stringify([type, target ?? "", conditions ?? "", ref ?? "", gate ?? "", movementMode ?? ""]);

/** Whether a hand's effect is a build's own by another figure: the same work, the same way round, on whom and of a kind the two do not say differently. */
export function sameWork(/** @type {EffectRow} */ own, /** @type {EffectRow} */ row) {
  if (own["key"] === row["key"]) return true;
  const kinds = [own, row].map(({ damage }) => [damage ?? []].flat());
  const [mine = [], its = []] = kinds;
  const onOne = !own["appliesTo"] || !row["appliesTo"] || own["appliesTo"] === row["appliesTo"];
  return doing(own) === doing(row) && own["reversed"] !== true && onOne && (kinds.some((kind) => kind.length === 0) || mine.some((kind) => its.includes(kind)));
}

/**
 * The rows the book's own build writes on a spell, beside the ones its page gave. A build's reminders are left out, since the page's say more;
 * so is what a row of the page already does, and a row of the page that does something of its own stands before the build's.
 * @param {EffectRow[]} composed keyed `_` and the build row's key
 * @param {EffectRow[]} read
 * @param {{own?: ReadonlyArray<string>, told?: ReadonlySet<unknown>}} [said] `own` the keys of the page's rows that stand whatever the build says, `told` the keys of the build's reminders the page has no word of
 * @returns {EffectRow[]}
 */
export function rowsOver(composed, read, { own = [], told = new Set() } = {}) {
  const twin = (/** @type {EffectRow} */ row) => read.find(({ key }) => `_${String(key)}` === row["key"]);
  const replaces = (/** @type {EffectRow} */ row, /** @type {EffectRow} */ page) => ["limitation", row["type"]].includes(page["type"]) || page["origin"] === PRINTED_ORIGIN;
  const left = read.filter((page) => composed.every((row) => twin(row) !== page || own.includes(String(page["key"])) || !replaces(row, page)));
  const done = new Set(left.filter((row) => row["reversed"] !== true).map(doing));
  return composed.flatMap((row) => {
    const page = twin(row);
    if (told.has(row["key"])) return [row];
    if (row["type"] === "limitation" || own.includes(String(row["key"]).slice(1))) return [];
    if (!page) return done.has(doing(row)) ? [] : [row];
    return replaces(row, page) ? [besides(row, page)] : [];
  });
}
