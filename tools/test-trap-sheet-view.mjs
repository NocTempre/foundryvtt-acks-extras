/**
 * The trap sheet's views where the world holds no import: a part the world
 * does not hold, or holds with no page, is its page reference alone, and no
 * figure stands in its place. The views with the import in place, the level
 * strip and the writes are `tools/e2e/formation/trap-sheet.spec.mjs`, on a
 * world that holds the import and so cannot show these branches.
 *
 * Every figure, cite and label here is invented. Run: node tools/test-trap-sheet-view.mjs
 */
import assert from "node:assert/strict";

globalThis.game = { i18n: { localize: (k) => k, format: (k, d = {}) => k } };
// The sheet module subclasses core's item sheet at load; nothing here constructs one.
globalThis.foundry = {
  applications: { api: { HandlebarsApplicationMixin: (B) => B }, sheets: { ItemSheetV2: class {} } },
};

const { pitTooltip, triggerBandView } = await import("../scripts/formation/trap-sheet.mjs");

let pass = 0;
const check = (label, fn) => {
  try {
    fn();
    pass++;
  } catch (error) {
    console.error(`FAIL ${label}`);
    throw error;
  }
};

/** A formatter that names the key and the data it was given, so a figure's presence is readable. */
const loc = (key, data = {}) => `${key}${Object.keys(data).length ? JSON.stringify(data) : ""}`;
const REF_TRAP = "ACKS-FORMATION.traps.ref.trap";
const REF_SPIKES = "ACKS-FORMATION.traps.ref.spikes";
const REF_FALL = "ACKS-FORMATION.crossing.ref.jumping";
const FALL = { count: 3, faces: 8, feetPerDie: 7 };
const SPIKE = { count: "2d4", faces: 12 };
const CITES = { fall: "ZZ p.41", pitSpikeCount: "ZZ p.43", trapTriggerOn: "ZZ p.45" };
const cite = (table) => CITES[table] ?? null;
const noCite = () => null;

check("a spiked pit with no spike figures keeps the spikes' page reference and no figure", () => {
  const tip = pitTooltip({ depthFeet: 40, spiked: true, figures: { fall: FALL, spike: null }, unknown: ["spikes"], cite, loc });
  const spikes = tip.split(" · ").at(-1);
  assert.equal(spikes, REF_SPIKES);
  assert.ok(!/\d/.test(spikes), "no digit stands in the spikes' place");
  assert.match(tip, /ZZ p\.41/, "the imported fall keeps its page");
});

check("no fall import: the depth and the page reference alone, no dice", () => {
  const tip = pitTooltip({ depthFeet: 40, spiked: false, figures: { fall: null, spike: null }, unknown: ["fall"], cite, loc });
  const parts = tip.split(" · ");
  assert.equal(parts.length, 2);
  assert.equal(parts[1], REF_FALL);
  assert.ok(!tip.includes("fallDice"), "no fall dice are named");
});

check("a part imported with no page (an override) falls back to the shipped reference", () => {
  const tip = pitTooltip({ depthFeet: 40, spiked: true, figures: { fall: FALL, spike: SPIKE }, unknown: [], cite: noCite, loc });
  assert.match(tip, new RegExp(`\\(${REF_FALL}\\)`));
  assert.match(tip, new RegExp(`\\(${REF_SPIKES}\\)`));
});

check("a pit nothing is imported for still has a tooltip, and a spiked one has both references", () => {
  const tip = pitTooltip({ depthFeet: 40, spiked: true, figures: { fall: null, spike: null }, unknown: ["fall", "spikes"], cite: noCite, loc });
  assert.deepEqual(tip.split(" · ").slice(1), [REF_FALL, REF_SPIKES]);
});

check("a typed band with nothing imported is the trap's own, with the shipped reference", () => {
  assert.equal(triggerBandView({ own: 5, imported: null, cite: noCite, loc }).tip, `ACKS-FORMATION.traps.band.own{"page":"${REF_TRAP}"}`);
});

check("a blank band read from an import with no page names the shipped reference", () => {
  assert.match(triggerBandView({ own: undefined, imported: 2, cite: noCite, loc }).tip, new RegExp(REF_TRAP));
});

check("a band nothing holds is blank, its tooltip the page reference alone", () => {
  assert.deepEqual(triggerBandView({ own: null, imported: null, cite: noCite, loc }), { text: "", tip: REF_TRAP });
});

console.log(`test-trap-sheet-view: ${pass} passed`);
