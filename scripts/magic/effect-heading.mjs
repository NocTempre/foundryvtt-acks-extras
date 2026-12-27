// @ts-check
/**
 * A spell's effect row named by what it does, with the rest of what it says on
 * a line under it: the Mechanics tab's list and its preview both read it.
 * Foundry-free: the names and the words are the caller's lookups.
 */
import { castParts, creatureOf, readEffect, valueText } from "./describe.mjs";
import { vocabLabel } from "../lib/magic-vocab.mjs";

/** What a row says about its time, its exemptions and its circumstance, left out of its name and put on its line. */
const AROUND = Object.freeze(["appliesTo", "condition", "note", "lasts", "recur", "saveEffect", "endsOn", "untimed", "hdBelow", "timesVs", "exemptSizeFrom", "exemptSizeOver", "mode", "attackKinds", "ownSave", "pickKind"]);

/** The rows whose own words are all they are. */
const WORDS_ONLY = Object.freeze(["limitation", "capability"]);

/** The kinds whose bare reading names itself. */
const SPEAKS_ALONE = Object.freeze(["modifier", "conditionGrant", "conditionRemove", "control", "throw", "spellLike", "limitation", "capability"]);

/** How each form of summoning says who comes. */
const SUMMONED = Object.freeze({ calling: "mech.calls", conjuration: "mech.conjures" });

/** @typedef {Exclude<Parameters<typeof valueText>[0], number | null | undefined> & {every?: number | null}} Figure */
/** @typedef {{type: string, note?: string, condition?: string, restriction?: string, mode?: string, roll?: string, value?: unknown, max?: unknown, hdCap?: unknown, maxHd?: boolean, amount?: number | null, control?: string, summonFormat?: string, ref?: string, recur?: string, recurSave?: string, saveEffect?: string, attackKinds?: Iterable<string>, vsKinds?: Iterable<string>}} HeadedRow the fields of an effect row its heading reads */
/** @typedef {(key: string, data?: object) => string} Say the sheet's lang reader, `ACKS-MAGIC.<key>` */
/** @typedef {{say: Say, nameOf?: ((ref: string) => string | null) | undefined, scopeText?: ((row: object) => string) | undefined}} Lookups `nameOf` a summon row's creature, `scopeText` whom a row's effect is held to */
/** @typedef {{name: string, line: string, extra: string}} Heading `extra` is the line without its growth */

/** The words that say something, with a point between them. */
export const joined = (/** @type {(string | undefined)[]} */ words) => words.filter(Boolean).join(" · ");

/** Words with their first letter raised. */
export const upper = (/** @type {string} */ words) => words.charAt(0).toLocaleUpperCase() + words.slice(1);

/** A figure of a row as its level value. */
const figureOf = (/** @type {unknown} */ figure) => /** @type {Figure | undefined} */ (figure ?? undefined);

/** The first of some words that says anything. */
const firstOf = (/** @type {(string | undefined)[]} */ ...words) => words.find(Boolean) ?? "";

/**
 * How many times an amount is rolled as its caster grows, in words.
 * @param {HeadedRow} row
 * @param {Say} say
 */
function growth({ type, roll, value, max }, say) {
  const grows = figureOf(value);
  if ((type !== "damage" && type !== "heal") || !roll || !grows?.kind || grows.kind === "flat") return "";
  const most = valueText(figureOf(max));
  const each = grows.kind === "perLevel" && grows.base === 1 && grows.per === 1;
  return [each ? say("mech.eachLevel") : say("mech.times", { times: valueText(grows) }), most && say("mech.most", { most })].filter(Boolean).join(", ");
}

/**
 * A summoning by who comes, with how many and on what terms on its line.
 * @param {HeadedRow} row
 * @param {Lookups} look
 * @returns {Heading}
 */
function summonHeading(row, { nameOf, say }) {
  const who = firstOf(creatureOf({ ref: row.ref ?? "" }, nameOf), [...(row.vsKinds ?? [])].join(", "), say("mech.creatures"));
  const each = valueText(figureOf(row.hdCap));
  const hd = valueText(figureOf(row.value));
  const format = /** @type {Record<string, string | undefined>} */ (SUMMONED)[row.summonFormat ?? ""];
  const line = upper(joined([firstOf(row.roll, row.amount ? String(row.amount) : ""), summonCeiling(row, say), each && say("mech.eachHd", { hd: each }), hd && `${hd} HD`, vocabLabel("controlKind", row.control ?? ""), row.condition, row.note]));
  return { name: say(format ?? "mech.summons", { who }), line, extra: line };
}

/** The most a summoning brings: in Hit Dice that grow evenly from first level, so many for each level. */
function summonCeiling(/** @type {HeadedRow} */ { max, maxHd }, /** @type {Say} */ say) {
  const figure = figureOf(max);
  if (maxHd && figure?.kind === "perLevel" && figure.base === figure.per && !figure.every) return say("mech.hdEach", { hd: figure.per });
  const most = valueText(figure);
  return most && say(maxHd ? "mech.mostHd" : "mech.most", { most });
}

/**
 * The name of a row, or nothing where its reading does not name it.
 * @param {HeadedRow} row
 * @param {{kind: string, bare: string, say: Say}} reading
 */
function headed({ type, vsKinds }, { kind, bare, say }) {
  if (type === "damage") return bare && say("mech.damage", { what: bare });
  const kinds = [...(vsKinds ?? [])].join(", ");
  if (type === "ward") return kinds && say("mech.wards", { kinds });
  return bare && !SPEAKS_ALONE.includes(type) ? `${kind}: ${bare}` : bare;
}

/** A row's time as its line says it: one throw each round to end it reads as one phrase. */
function laterThrow(/** @type {HeadedRow} */ row, /** @type {Say} */ say) {
  const parts = (/** @type {object} */ held) => castParts(/** @type {Parameters<typeof castParts>[0]} */ ({ ...row, ...held }));
  if (row.recur === "laterRounds" && row.recurSave === "row") return [say("mech.untilSaved"), ...parts({ recur: "", recurAt: "", saveEffect: "" })];
  return parts(row.saveEffect === "none" ? { saveEffect: "" } : {});
}

/**
 * A row named by what it does, with the rest of what it says on the line under it.
 * @param {HeadedRow} row
 * @param {Lookups} look
 * @returns {Heading}
 */
export function effectHeading(row, look) {
  const { type, note, condition } = row;
  const { nameOf, say, scopeText } = look;
  const words = [note, condition].filter((said) => said !== undefined && said !== "");
  const { kind, text } = readEffect({ ...row, ...Object.fromEntries(AROUND.map((field) => [field, undefined])) }, nameOf ? { nameOf } : {});
  if (WORDS_ONLY.includes(type) && !row.restriction) return { name: words[0] ?? kind, line: say("mech.byHand"), extra: "" };
  if (type === "summon") return summonHeading(row, look);
  const named = headed(row, { kind, bare: text === "—" ? "" : text, say });
  const name = firstOf(named, named ? "" : words.shift(), kind);
  const scope = scopeText?.(type === "ward" ? { ...row, vsKinds: [] } : row);
  const extra = joined([...laterThrow(row, say), row.mode === "set" ? say("mech.set") : "", [...(row.attackKinds ?? [])].join(", "), scope, ...words]);
  return { name: upper(name), line: upper(joined([growth(row, say), extra])), extra };
}
