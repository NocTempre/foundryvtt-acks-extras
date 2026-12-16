/**
 * The Service panel's Share row tooltip (`service-view.mjs > shareTip`), what
 * the offline suite still pins: the shares a hireling's own record holds, which
 * no control writes, and the one a world with no import leaves, where a share
 * nothing supplied answers the page that prints it and nothing else. It also
 * holds where the blank row carries the tip, and the roster's hire-limit note
 * tooltip's arms, as the source and the template spell them. The imported
 * shares, a character's and a monster's, and the roster's counted limit are
 * `tools/e2e/henchmen/service.spec.mjs`'s.
 * Strings are invented stand-ins for the lang keys; no figure is a printed one.
 *
 * Run: node tools/test-service-share-tip.mjs
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const strings = {
  "ACKS-HENCHMEN.service.tip.shareRecord": "own",
  "ACKS-HENCHMEN.service.tip.shareSplit": "T={treasure} X={xp}",
  "ACKS-HENCHMEN.service.tip.sharePageTreasure": "PAGE-T",
  "ACKS-HENCHMEN.service.tip.sharePageXp": "PAGE-X",
};
globalThis.Hooks = { on() {}, once() {}, call() {}, callAll() {} };
globalThis.foundry = {
  abstract: { DataModel: class {} },
  data: { fields: {} },
  applications: { api: { ApplicationV2: class {}, HandlebarsApplicationMixin: (Base) => class extends Base {} } },
  utils: {},
};
globalThis.ui = { notifications: { warn() {}, info() {}, error() {} } };
globalThis.game = {
  settings: { get: () => undefined },
  time: { worldTime: 0 },
  i18n: {
    has: (k) => k in strings,
    localize: (k) => strings[k] ?? k,
    format: (k, d = {}) => (strings[k] ?? k).replaceAll(/\{(\w+)\}/g, (_m, n) => d[n]),
  },
};

const { shareTip } = await import("../scripts/henchmen/service-view.mjs");

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log(`  ok - ${name}`);
};

const from = (treasure, xp) => ({ shareFrom: { treasure, xp } });

console.log("service: the Share row's tooltip");
test("a share nothing supplied answers its own page alone, treasure's and experience's apart", () => {
  assert.equal(shareTip(from(null, null)), "T=PAGE-T X=PAGE-X");
});
test("one share supplied and one not: the supplied one's origin and the other's page", () => {
  assert.equal(shareTip(from("record", null)), "T=own X=PAGE-X");
  assert.equal(shareTip(from(null, "record")), "T=PAGE-T X=own");
});
test("both from the record read as one string", () => {
  assert.equal(shareTip(from("record", "record")), "own");
});

console.log("service: where the blank value's tooltip lands");
const read = (rel) => fs.readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
test("the Share row's label carries the tip while the value is blank, and the value span keeps it", () => {
  const panel = read("../templates/henchmen/service-panel.hbs");
  assert.match(panel, /row-label"\{\{#if s\.terms\.shareUnset\}\} data-tooltip-text="\{\{s\.terms\.shareTip\}\}"\{\{\/if\}\}>\{\{localize "ACKS-HENCHMEN\.service\.share"\}\}/);
  assert.match(panel, /data-tooltip-text="\{\{s\.terms\.shareTip\}\}">\{\{s\.terms\.share\}\}</);
});

console.log("roster: the hire limit's note");
test("the import gap's note tooltip is the page key; the other gaps keep theirs", () => {
  const source = read("../scripts/henchmen/apps/roster-app.mjs");
  assert.match(source, /hint: limit\.why === "import" \? "ACKS-HENCHMEN\.roster\.limitPage" : limit\.why === "charisma" \? "ACKS-HENCHMEN\.roster\.limitUnknown" : "ACKS-HENCHMEN\.roster\.limitHint"/);
});

console.log(`\n${passed} tests passed (service share tip)`);
