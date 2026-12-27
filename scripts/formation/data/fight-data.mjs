// @ts-check
/* global foundry */
/**
 * Data model for the `acks-extras.fight` Item sub-type: one fight in the wilds
 * (`fight-logic.mjs`), who goes, what they met, what a hand put over a worked
 * figure, and what the roll came to until it is written to the sheets.
 */
import { bool, int, num, str } from "../../lib/fields.mjs";
import { PREPARED } from "../fight-logic.mjs";
import { FORMATIONS, SIZES } from "../skirmish-logic.mjs";

/** What the players' card tells: nothing at all, how hard it was and who fell, or all of it. */
export const SHOWS = Object.freeze(/** @type {const} */ (["nothing", "difficulty", "all"]));

/** Whether a fight is still to be rolled, has a result to look over, was got away from, or is written to the sheets. */
export const STATES = Object.freeze(/** @type {const} */ (["open", "rolled", "evaded", "applied"]));

/** What a roll did to a platoon: a mortal wound, the wear of the fight, nothing, a save nobody could throw, or death. */
export const HAPPENED = Object.freeze(/** @type {const} */ (["wounded", "worn", "held", "owed", "slain"]));

const count = () => num({ integer: true, min: 0 });
const whole = () => num({ integer: true });
/** The scales a hand may choose; blank is the one the numbers pick. */
const SCALES = Object.freeze(["", "combat", "skirmish", "battle"]);
/** The figures of a platoon's attack a hand may put over the worked ones. */
const STRIKE = Object.freeze({ front: count, second: count, on: whole, bonus: whole, cleaves: count, disorder: count, morale: count });
/** The figures a hand may put over the worked one, by what they may hold. */
const HAND = Object.freeze({ strength: count, level: count, xpTotal: count, base: count, challenge: whole, army: whole, weary: whole, later: whole, split: whole, roles: whole, prepared: whole, modifier: whole });

/** @augments {foundry.abstract.TypeDataModel<ReturnType<typeof FightData.defineSchema>, Item.Implementation>} */
export default class FightData extends foundry.abstract.TypeDataModel {
  /** @override */
  static defineSchema() {
    const { ArrayField, SchemaField, StringField } = foundry.data.fields;
    const uuids = () => new ArrayField(str());
    const pick = (/** @type {readonly string[]} */ choices) => new StringField({ required: true, initial: choices[0] ?? "", choices: [...choices] });
    const tally = () => int(0, { min: 0 });
    const hands = (/** @type {Readonly<Record<string, typeof count>>} */ made) => new SchemaField(Object.fromEntries(Object.entries(made).map(([key, make]) => [key, make()])));
    /** A platoon: what it is rated by, how it stands, who is with it, and how the skirmish finds it. */
    const platoons = () => new ArrayField(new SchemaField({
      id: str(), name: str(), uuid: str(), groupUuid: str(), stackKey: str(), br: num({ min: 0 }), level: count(), men: count(), whole: count(), save: whole(),
      foeId: str(), size: pick(SIZES), formation: pick(FORMATIONS), speed: count(), lieutenant: str(), heroes: uuids(),
      standard: str(), states: uuids(), ordered: bool(), strike: hands(STRIKE),
    }));
    /** A side of a skirmish: who commands it, what a hand put over their figures, and what they have spent this round. */
    const side = () => new SchemaField({ commander: str(), points: count(), reach: count(), strategic: whole(), spent: tally(), against: str() });
    return {
      banner: str(),
      /** The place it was had at, and the encounter card it was opened from. */
      placeUuid: str(),
      messageId: str(),
      /** The parties of the expedition by id, the people brought beside them, who of either stays behind and who leads from the rear. */
      parties: uuids(),
      heroes: uuids(),
      out: uuids(),
      rear: uuids(),
      units: platoons(),
      /** The other side's platoons, each of a row of `foes`. */
      bands: platoons(),
      foes: new ArrayField(new SchemaField({ id: str(), uuid: str(), stackKey: str(), name: str(), count: int(1, { min: 0 }), xp: count(), shown: bool() })),
      lair: bool(),
      weary: tally(),
      /** Fights had earlier the same day; blank counts those this world holds. */
      earlier: count(),
      parts: int(1, { min: 1 }),
      splitThrown: bool(),
      missing: count(),
      prepared: new StringField({ required: true, blank: true, initial: "", choices: ["", ...Object.keys(PREPARED)] }),
      reason: str(),
      reasonSteps: int(0),
      reasonAdd: int(0),
      dice: str(),
      hand: hands(HAND),
      skirmish: new SchemaField({ scale: new StringField({ required: true, blank: true, initial: "", choices: [...SCALES] }), sceneId: str(), combatId: str(), ours: side(), theirs: side() }),
      shows: pick(SHOWS),
      state: pick(STATES),
      /** When the dice fell, by which a later fight counts those before it. */
      at: num({ integer: true }),
      result: new SchemaField({
        outcome: str(),
        name: str(),
        lost: bool(),
        recovers: bool(),
        trace: str(),
        total: whole(),
        share: num({ min: 0 }),
        strength: count(),
        level: count(),
        worth: tally(),
        /** Who fought, and which of them have a mortal wound. */
        heroes: uuids(),
        hurt: uuids(),
        units: new ArrayField(new SchemaField({ id: str(), happened: pick(HAPPENED), fell: count(), back: count() })),
        gains: new ArrayField(new SchemaField({ uuid: str(), xp: count() })),
        trooper: count(),
        coin: count(),
        magic: count(),
        letter: str(),
        /** The pot the hoard or the magic already lies in, and whether the hoard was thrown there whole. */
        pot: str(),
        hoard: bool(),
        thrown: bool(),
        items: uuids(),
        parts: bool(),
        partsGp: count(),
        /** Wounds and loyalties already thrown for, by what each is of. */
        done: uuids(),
      }),
      notes: new foundry.data.fields.HTMLField({ required: false, blank: true, initial: "" }),
    };
  }

  /**
   * A fight that names no picture takes the crossed swords, whoever makes it.
   * @override
   * @param {never} data
   * @param {never} options
   * @param {never} user
   */
  async _preCreate(data, options, user) {
    const allowed = await super._preCreate(data, options, user);
    if (allowed !== false && !(/** @type {{img?: string}} */ (data)).img) this.parent.updateSource({ img: "icons/svg/combat.svg" });
    return allowed;
  }
}
