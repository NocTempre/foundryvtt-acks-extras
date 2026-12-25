/**
 * The failure throw a condition puts on a cast: a caster who is disfavored
 * rolls it on a spell prayed for and one who is forgetful on a spell studied
 * (`castFail` in `lib/conditions.mjs`, `failKindOf`). The die and the band of results on
 * which the spell fails are printed figures, read from the rows the caster's
 * condition effect stores (`lib/condition-figures.mjs`); with either not stored
 * the throw is not made and the cast goes on, and the card's row stays blank with the page reference alone.
 *
 * The throw comes after the cast's spend, which stands whatever the throw
 * gives. A failed spell resolves nothing else (`castSpellRun`). Nothing here
 * ends the condition: the Judge lifts it from the condition palette, or a day marked done (`daily-study.mjs`).
 * FOUNDRY-FREE: the die is rolled through the dependency the caller supplies.
 */
import { conditionSet, castFailOf, conditionValues, ensureConditionTables, CONDITIONS_DOC, CONDITIONS_TABLE } from "../lib/conditions.mjs";
import { citeOf, isOverridden } from "../lib/tables.mjs";

/**
 * Whether the condition's row of the modifiers table is the Judge's: changed after the import, or typed in.
 * @param {string} condition
 * @returns {boolean}
 */
const judgeRow = (condition) => isOverridden(CONDITIONS_DOC, CONDITIONS_TABLE, condition);

/**
 * The failure throw of one cast, made, or null where no condition of the
 * caster's reaches it.
 *
 * @param {object} from
 * @param {Iterable<string>} from.statuses  the caster's status ids
 * @param {string|null} from.kind  the kind the throw goes by (`failKindFor`)
 * @param {(formula: string) => Promise<{total: number}>} [from.rollDie]  rolls a formula and answers the evaluated roll; absent, no throw is made
 * @param {object} [from.values]  the condition rows the caster's effects store (`figureValuesOf`); none given reads every figure as not stored
 * @param {(raw: string) => string|null} [from.citeOf]  the page a raw table was read from; the registry's when omitted. Null where the figures are the Judge's or nothing was imported
 * @param {(condition: string) => boolean} [from.judgeSet]  whether the condition's row is the Judge's; the registry's mark of a changed row when omitted
 * @returns {Promise<{record: {condition: string, blank?: true, die?: number, edge?: number, rolled?: number, failed?: boolean, cite?: string, judge?: true}, roll: object|null, failed: boolean}|null>}
 *   `record` is what the card stores: a blank one names the condition alone, a made one the die, the band's top, the result, whether the spell failed, and `judge` where the figures are the Judge's; `roll` is the evaluated roll the card carries
 */
export async function castFailThrow({ statuses, kind, rollDie, values, citeOf: pageOf = (raw) => citeOf(CONDITIONS_DOC, raw), judgeSet = judgeRow }) {
  const reach = castFailOf(conditionSet(statuses), kind, values);
  if (!reach) return null;
  const { condition, die, edge, raw } = reach;
  const blank = { record: { condition, blank: true }, roll: null, failed: false };
  if (die == null || edge == null || typeof rollDie !== "function") return blank;
  const roll = await rollDie(`1d${die}`);
  const rolled = Number(roll?.total);
  if (!Number.isFinite(rolled)) return blank;
  const failed = rolled <= edge;
  const record = { condition, die, edge, rolled, failed, cite: pageOf(raw) ?? "" };
  if (judgeSet(condition)) record.judge = true;
  return { record, roll, failed };
}

/**
 * The one failure throw of a cast: a condition's of the caster's, or, where none reaches it, that of a spell whose
 * formula is not at hand. Its caster is forgetful for that spell alone (RR p. 181), so its figures come from the table.
 *
 * @param {Parameters<typeof castFailThrow>[0] & {formula?: {name: string, at: string} | null, figures?: () => Promise<object>}} from
 *   `formula` is the one gone (`formulaGone`), or none; `figures` reads the condition rows once the table is in hand
 * @returns {Promise<{record: {condition: string, blank?: true, formula?: {name: string, at: string}}, roll: object|null, failed: boolean}|null>} as `castFailThrow` answers, its record naming the formula
 */
export async function spellFailThrow({ formula, figures = () => ensureConditionTables().then(conditionValues), ...from }) {
  const own = await castFailThrow(from);
  if (own || !formula) return own;
  const made = await castFailThrow({ ...from, statuses: ["forgetful"], kind: "arcane", values: await figures() });
  return made && { ...made, record: { ...made.record, formula } };
}
