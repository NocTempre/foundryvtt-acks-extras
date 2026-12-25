/* global foundry */
/**
 * HenchmanRecord — module-owned data for one hireling, persisted at
 * `actor.flags["acks-extras"].record` (standalone DataModel serialized into
 * a flag, as the monster extras are). The core `retainer.*`
 * schema keeps what it already owns (enabled/loyalty/wage/managerid/category/
 * quantity — written through the adapter); this record holds everything the
 * core does not: rolled-up results, hire terms, the loyalty/morale ledgers,
 * and the event log.
 */
import { MODULE_ID, FLAG_RECORD } from "../constants.mjs";
// Leaf field-builders shared from the lib subsystem; `fields` stays for the
// composite types below.
import { num, str, int } from "../../lib/fields.mjs";

const fields = foundry.data.fields;

function ledgerEntry() {
  return new fields.SchemaField({
    time: int(),
    delta: int(),
    reason: str(),
    note: str(),
    compensated: new fields.BooleanField({ initial: false }),
    // The id of what caused the entry where one thing did (a recorded wound's effect), so it counts once; blank for the rest.
    source: str(),
  });
}

/** The data model for one hireling's module-owned record, stored in an actor flag. */
export default class HenchmanRecord extends foundry.abstract.DataModel {
  static ARRAY_PATHS = ["loyalty.permanents", "morale.permanents", "events", "rolled.doubleD100", "rolled.hpSteps"];

  static defineSchema() {
    return {
      origin: new fields.StringField({
        required: true,
        initial: "manual",
        choices: ["market", "follower", "adventure", "purchase", "manual"],
      }),
      locationUuid: str(),
      settlementName: str(),
      // Never a numeric initial: zero is a real worldTime, so an unset clock
      // must materialize as null. Guards downstream all test `== null`. See
      // docs/henchmen/DECISIONS.md, "Two repair macros retire into the code
      // that made them unnecessary".
      hiredTime: num({ integer: true }),

      // Generated identity (RR 495-503 People; JJ 245-257 NPCs).
      identity: new fields.SchemaField({
        gender: str(),
        culture: str(),
        age: num({ integer: true }),
        occupation: str(),
        appearance: str(),
      }),

      // Rolled results are RECORDED; the record is the interface to whatever
      // generates the person (docs/ROADMAP.md § Henchmen).
      rolled: new fields.SchemaField({
        attributes: new fields.SchemaField({
          str: num({ integer: true }),
          int: num({ integer: true }),
          wil: num({ integer: true }),
          dex: num({ integer: true }),
          con: num({ integer: true }),
          cha: num({ integer: true }),
        }),
        classKey: str(),
        classRarity: str(),
        // The market row's specialist type (a mercenary officer's rank, a marshal's kind), which
        // `troopCapability` reads to give a hired officer his row; blank for any other hire.
        specialistType: str(),
        template: str(),
        level: num({ integer: true }),
        // The hit point maximum rolled at hire and each level's roll behind
        // it (classes `rebuildHitPoints`); `hpUnrolled` names why none was
        // rolled — "noClass" (no imported class matches), "noDice" (the
        // class carries no hit dice) or "judgePick" (the class roll left the
        // class to the Judge) — and is blank where a roll was made or none
        // was attempted.
        hpRoll: num({ integer: true }),
        hpSteps: new fields.ArrayField(
          new fields.SchemaField({ level: int(), formula: str(), total: int() }),
        ),
        hpUnrolled: str(),
        doubleD100: new fields.ArrayField(new fields.NumberField({ integer: true })),
        notes: str(),
      }),

      terms: new fields.SchemaField({
        wageBasis: new fields.StringField({
          required: true,
          initial: "level",
          choices: ["level", "hd", "mercenary", "specialist", "upkeep"],
        }),
        // This hireling's own treasure share, as a fraction of a full one. Null
        // defers to the imported table (`rules/wages.mjs` `resolveShare`);
        // nothing stands in for a figure that is neither set nor imported. The
        // experience share is the system's own `details.xp.share`, never kept here.
        treasureShare: num(),
        signingBonusGp: num(),
        // The part of `signingBonusGp` the employer could not pay at hire.
        // Kept apart from `arrearsGp`, which paydays bill and forgive as wages.
        signingBonusOwedGp: new fields.NumberField({ required: true, initial: 0 }),
        // The employer level the hireling BELIEVES (RR 168 presented level);
        // discovery of the truth prefills a henchman's loyalty roll with the
        // apparent-level penalty. null = hired honestly.
        claimedEmployerLevel: num({ integer: true }),
        // Null, not zero — the same wage-clock rule as `hiredTime` above.
        lastPaidTime: num({ integer: true }),
        arrearsGp: new fields.NumberField({ required: true, initial: 0 }),
        vassalDomain: new fields.BooleanField({ initial: false }),
      }),

      loyalty: new fields.SchemaField({
        // Null where no figure was read for this hireling: the readers then
        // take the sheet's own Loyalty field, or show none
        // (`rules/loyalty.mjs` `effectiveLoyalty`). Zero is a figure, so it is
        // never the unset value.
        start: num({ integer: true }),
        permanents: new fields.ArrayField(ledgerEntry()),
      }),
      morale: new fields.SchemaField({
        // The base is the sheet's own morale field (`rules/service.mjs`
        // `moraleParts`); the record holds only what changes it.
        permanents: new fields.ArrayField(ledgerEntry()),
      }),

      counters: new fields.SchemaField({
        calamities: int(0),
        levelsGainedInService: int(0),
        startLevel: int(0),
      }),

      events: new fields.ArrayField(
        new fields.SchemaField({
          id: str(),
          time: int(),
          type: str(),
          note: str(),
          rollTotal: num({ integer: true }),
          outcome: str(),
          by: str(),
        }),
      ),

      special: new fields.SchemaField({
        skipCalamityLoyalty: new fields.BooleanField({ initial: false }),
        noSlot: new fields.BooleanField({ initial: false }),
        pendingCalamity: new fields.BooleanField({ initial: false }),
        // Set while days without food run on, so one stretch is one calamity.
        unfed: new fields.BooleanField({ initial: false }),
        irrefusableResult: str(),
        // The troop type a hired marshal's first training fixed (`troopCapability` reads it); blank until one has.
        trainsType: str(),
      }),
    };
  }

  /** Read (or default) the record from an actor's flags. */
  static fromActor(actor) {
    const raw = actor?.getFlag?.(MODULE_ID, FLAG_RECORD) ?? {};
    try {
      return new HenchmanRecord(raw);
    } catch (error) {
      console.warn(`${MODULE_ID} | invalid HenchmanRecord on ${actor?.name}; using defaults`, error);
      return new HenchmanRecord({});
    }
  }

  /** Persist (merge) record data onto the actor's flags. */
  static async save(actor, data) {
    return actor.setFlag(MODULE_ID, FLAG_RECORD, data);
  }

  /** Append an event and persist; `service-ledger.mjs` moves the older ones to their journal. */
  static async logEvent(actor, event) {
    const record = actor.getFlag(MODULE_ID, FLAG_RECORD) ?? {};
    const events = Array.isArray(record.events) ? [...record.events] : [];
    events.push({
      id: foundry.utils.randomID(),
      time: Math.floor(game?.time?.worldTime ?? 0),
      by: game?.user?.name ?? "",
      note: "",
      ...event,
    });
    return actor.setFlag(MODULE_ID, FLAG_RECORD, { ...record, events });
  }
}
