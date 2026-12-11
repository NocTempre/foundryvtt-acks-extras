/**
 * The failure throw a condition puts on a cast: a caster who is disfavored
 * rolls it on a divine spell and one who is forgetful on an arcane spell
 * (`castFail` in `lib/conditions.mjs`). The die and the band of results on
 * which the spell fails are printed figures read from the registered
 * `conditions` document; with either unregistered the throw is not made and the
 * cast goes on, and the card's row stays blank with the page reference alone.
 *
 * The throw comes after the cast's spend, which stands whatever the throw
 * gives. A failed spell resolves nothing else (`castSpellRun`). Nothing here
 * ends the condition: the Judge lifts it from the condition palette.
 * FOUNDRY-FREE: the die is rolled through the dependency the caller supplies.
 */
import { conditionSet, castFailOf, conditionValues, ensureConditionTables, CONDITIONS_DOC, CONDITIONS_TABLE } from "../lib/conditions.mjs";
import { citeOf, getLayer, PRIORITY } from "../lib/tables.mjs";

/** Whether a Judge's override in the Ruledata Browser holds the condition's row. */
const judgeRow = (condition) => getLayer(CONDITIONS_DOC, PRIORITY.OVERRIDE)?.tables?.[CONDITIONS_TABLE]?.[condition] != null;

/**
 * The failure throw of one cast, made, or null where no condition of the
 * caster's reaches it.
 *
 * @param {object} from
 * @param {Iterable<string>} from.statuses  the caster's status ids
 * @param {string|null} from.kind  the cast's magic kind (`castMagicKind`)
 * @param {(formula: string) => Promise<{total: number}>} [from.rollDie]  rolls a formula and answers the evaluated roll; absent, no throw is made
 * @param {object} [from.values]  the registered condition rows; the registry's when omitted
 * @param {(raw: string) => string|null} [from.citeOf]  the page a raw table was read from; the registry's when omitted. Null where the figures are a Judge's override or nothing was imported
 * @param {(condition: string) => boolean} [from.judgeSet]  whether a Judge's override holds the condition's row; the registry's override layer when omitted
 * @returns {Promise<{record: {condition: string, blank?: true, die?: number, edge?: number, rolled?: number, failed?: boolean, cite?: string, judge?: true}, roll: object|null, failed: boolean}|null>}
 *   `record` is what the card stores: a blank one names the condition alone, a made one the die, the band's top, the result, whether the spell failed, and `judge` where the figures are a Judge's override; `roll` is the evaluated roll the card carries
 */
export async function castFailThrow({ statuses, kind, rollDie, values, citeOf: pageOf = (raw) => citeOf(CONDITIONS_DOC, raw), judgeSet = judgeRow }) {
  const set = conditionSet(statuses);
  if (!values && castFailOf(set, kind, {})) await ensureConditionTables();
  const reach = castFailOf(set, kind, values ?? conditionValues());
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
