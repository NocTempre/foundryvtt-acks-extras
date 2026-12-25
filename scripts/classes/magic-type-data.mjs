// @ts-check
import { num, str, int, bool, html, choice } from "../lib/fields.mjs";
import { CASTING_KINDS, CHASSIS_KEYS, PROGRESSIONS, REPERTOIRE_KINDS, RESEARCH_CHOICES } from "./constants.mjs";
import { MAGIC_SOURCES } from "../lib/magic-vocab.mjs";
import { FACTOR_TYPES, RESEARCH_KINDS, TYPE_VALUES } from "./magic-type-cost.mjs";

/**
 * Data model for the `acks-extras.magicType` Item sub-type: a kind of magic
 * the class builder may spend a value on (JJ ch. 15). What is typed is stored;
 * what the charts work out from it is not, and shows on the sheet as the
 * figure a blank field stands for.
 * @augments {foundry.abstract.TypeDataModel<ReturnType<typeof MagicTypeData.defineSchema>, Item.Implementation>}
 */
export default class MagicTypeData extends foundry.abstract.TypeDataModel {
  /** @override */
  static defineSchema() {
    const { ArrayField, SchemaField } = foundry.data.fields;
    /**
     * @template {string} K
     * @template F
     * @param {readonly K[]} keys
     * @param {() => F} field
     * @returns {Record<K, F>}
     */
    const each = (keys, field) => /** @type {Record<K, F>} */ (Object.fromEntries(keys.map((key) => [key, field()])));
    return {
      /** What the class builder names the type by. */
      key: str(),
      source: new SchemaField({ book: str(), cite: str() }),
      description: html(),
      kind: choice(CASTING_KINDS, { initial: "vancian", blank: false }),
      /** The source whose colour and icon its spells wear; blank wears magic's own. */
      look: choice(MAGIC_SOURCES),
      /** Each spell type's source factor; blank takes the chart's own. */
      factors: new SchemaField(each(FACTOR_TYPES, () => new SchemaField({ factor: num(), closed: bool() }))),
      /** Typed over the cost the factors work out. */
      baseXp: num({ integer: true }),
      progression: choice(PROGRESSIONS, { initial: "standard", blank: false }),
      repertoire: choice(REPERTOIRE_KINDS),
      /** Whether its casters keep a code of behaviour. */
      code: bool(),
      savesAs: choice(Object.fromEntries(CHASSIS_KEYS.map((key) => [key, {}]))),
      /** What a class category value buys, typed over what the chart gives; `powers` are the class powers it adds. */
      values: new ArrayField(new SchemaField({ value: int(1, { min: 0 }), power: num({ integer: true }), cost: num({ integer: true }), powers: int(0, { min: 0 }) }), { initial: () => TYPE_VALUES.map((value) => ({ value, power: null, cost: null, powers: 0 })) }),
      /** Each kind of research opened or closed by hand; blank is what the factors say. */
      research: new SchemaField(each(RESEARCH_KINDS, () => choice(RESEARCH_CHOICES))),
      /** The spells its casters learn from, each with the level it is cast at where that is not the spell's own. */
      spells: new ArrayField(new SchemaField({ ref: str(), level: num({ integer: true }) })),
    };
  }
}
