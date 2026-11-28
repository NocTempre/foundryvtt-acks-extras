/**
 * The Service panel's Share row tooltip (`service-view.mjs > shareTip`) and
 * where the blank row carries it, and the roster's hire-limit note tooltip: a
 * figure nothing supplied answers the page that prints it and nothing else.
 * Strings are invented stand-ins for the lang keys; no figure is a printed one.
 *
 * Run: node tools/test-service-share-tip.mjs
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const strings = {
  "ACKS-HENCHMEN.service.tip.shareRecord": "own",
  "ACKS-HENCHMEN.service.tip.shareImported": "imported {page}",
  "ACKS-HENCHMEN.service.tip.shareSplit": "T={treasure} X={xp}",
  "ACKS-HENCHMEN.service.tip.noPage": "no page",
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
    format: (k, d = {}) => (strings[k] ?? k).replace(/\{(\w+)\}/g, (_m, n) => d[n]),
  },
};

const { shareTip } = await import("../scripts/henchmen/service-view.mjs");
const tables = await import("../scripts/lib/tables.mjs");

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
test("both from the record read as one string; an imported share names the page its import recorded", () => {
  assert.equal(shareTip(from("record", "record")), "own");
  const saved = globalThis.acksExtras;
  globalThis.acksExtras = { lib: { tables } };
  tables.resetTables();
  try {
    tables.registerTable({
      id: "wages", source: { pages: "W 1-9" }, cites: { treasureShare: "W 2", xpShare: "W 7" },
      tables: { treasureShare: { share: 0.3 }, xpShare: { share: 0.2 } },
    }, { priority: tables.PRIORITY.WORLD });
    assert.equal(shareTip(from("imported", "imported")), "T=imported W 2 X=imported W 7");
    assert.equal(shareTip(from("imported", null)), "T=imported W 2 X=PAGE-X");
  } finally {
    tables.resetTables();
    globalThis.acksExtras = saved;
  }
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
