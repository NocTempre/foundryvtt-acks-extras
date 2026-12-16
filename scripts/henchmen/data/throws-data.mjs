/**
 * Social-roll AUTOMATION config — this module's own, not an imported book
 * table: each throw's dice, controls and derive keys (`chaMod`,
 * `slanderCount`…). No result column ships here: an opener hands in the
 * imported one as `outcomes` (`rules/hiring-offer.mjs`), and an imported
 * per-count or checkbox figure as `stepValues`. A control with no figure adds
 * nothing, and a throw with no column names no result. Ships at SAMPLE
 * priority: a content catalog or world import may still override it by the
 * `throws` doc id.
 *
 * Registered at setup via the lib subsystem's table registry; read by
 * ThrowDialog and the further-heads roll through getThrowDef/getTable
 * ("throws", …).
 */

const employerChaMod = {
  id: "employerCha", kind: "auto", control: "stepper", valuePerStep: 1,
  min: -5, max: 5, derive: "chaMod", label: "ACKS-HENCHMEN.mod.employerCha",
};

/** The `throws` table doc: each social throw's dice, controls and derive keys, with no result column. */
export const THROWS_DATA = {
  id: "throws",
  source: { note: "Module roll-automation config (module vocabulary; not book data)." },
  tables: {},
  throws: {
    // The result column and both per-count figures are the Judge's imported
    // `influence.hiringOffer` (rules/hiring-offer.mjs); an opener passes them
    // in as `outcomes` and `stepValues`, and refuses to open without them.
    reactionToHiring: {
      label: "ACKS-HENCHMEN.throw.reactionToHiring",
      formula: "2d6",
      secret: false,
      modifiers: [
        employerChaMod,
        {
          id: "signingBonus", kind: "situational", control: "select",
          label: "ACKS-HENCHMEN.mod.signingBonus", hint: "ACKS-HENCHMEN.mod.signingBonusHint",
          options: [
            { id: "none", label: "ACKS-HENCHMEN.mod.signingBonusNone", value: 0 },
            // Each tier's figure is the Judge's imported bribe ladder
            // (`signingBonusBonuses`), passed in as `optionValues`; a tier
            // with none stays disabled.
            { id: "tier1", label: "ACKS-HENCHMEN.mod.signingBonusTier1" },
            { id: "tier2", label: "ACKS-HENCHMEN.mod.signingBonusTier2" },
            { id: "tier3", label: "ACKS-HENCHMEN.mod.signingBonusTier3" },
          ],
        },
        {
          id: "previousRefusals", kind: "auto", control: "stepper",
          min: 0, max: 20, derive: "previousRefusals",
          label: "ACKS-HENCHMEN.mod.previousRefusals", hint: "ACKS-HENCHMEN.mod.previousRefusalsHint",
        },
        {
          id: "slander", kind: "auto", control: "stepper",
          min: 0, max: 20, derive: "slanderCount",
          label: "ACKS-HENCHMEN.mod.slander", hint: "ACKS-HENCHMEN.mod.slanderHint",
        },
      ],
    },
  },
};

/**
 * The tables this document registers, for `tools/validate-producers.mjs`;
 * each is read from no page, so none names a raw source.
 * @public
 */
export const PRODUCES = Object.freeze(
  Object.fromEntries(
    [THROWS_DATA].map((doc) => [doc.id, Object.fromEntries(Object.keys(doc.tables).map((k) => [k, null]))]),
  ),
);
