/**
 * A settlement's organisations arrive as FACTIONS.
 *
 * Three things this guards. Only an authored row makes a faction, so a row is
 * recognised by its kind AND its block and by nothing else — a heading gathers
 * a body's quarry beside its members, and a page that is read cannot tell them
 * apart. The data a faction is built from must carry its cookbook identity, so
 * the presence claim finds it on a second run. And an authored organisation's
 * block is read defensively: a kind or a stance outside this module's words
 * never reaches a sheet, the leader is a member without being said twice, a
 * concealed tie stays concealed, a quarter it controls becomes that quarter's
 * own place, and a second run owes only what the sheet does not already carry.
 *
 * The foot of the file reads the shipped AX3 cookbook: every organisation
 * ships a numbered label and a heading located by print key or by its seat's
 * key number, every id its block names is an entry of the right sort, and
 * NOBODY is rostered whom an authored row did not name.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  isOrganisationRow, organisationPlan, organisationData, owedRelations, notYetGiven, controlledRegions, isStrengthGridRow, strengthPlan,
  strengthFromGrid, aimsData, dealingsData, cutText, memberTerms, relationNote, senateData, writtenRows,
} from "../../scripts/importer/faction-binding.mjs";
import { differsFromBook } from "../../scripts/importer/clear-unused-logic.mjs";
import { printKey } from "../../scripts/importer/printed-name.mjs";
import { lineCreatureOf } from "../../scripts/importer/transforms/place-occupants.mjs";
import { districtPlaceId, isDistrictOverview, isPoiEntry } from "../../scripts/importer/poi-binding.mjs";
import { FACTION_INKS, FACTION_KINDS, FACTION_TYPE, RELATION_STANCES } from "../../scripts/factions/constants.mjs";
import { MODULE_ID } from "../../scripts/importer/constants.mjs";
import { failed, softHolds as ok, softSame as check } from "../suite.mjs";

check("an authored organisation is its kind and its block",
  isOrganisationRow({ kind: "kind.organisation", organisation: { kind: "guild" } }), true);
check("the kind without a block is not one", isOrganisationRow({ kind: "kind.organisation" }), false);
check("a block on another kind is not one", isOrganisationRow({ kind: "kind.npc", organisation: { kind: "guild" } }), false);
check("a block that is not an object is not one", isOrganisationRow({ kind: "kind.organisation", organisation: "guild" }), false);

// --- an authored organisation's block ----------------------------------------
const book = {
  "bk.millQuarter": { kind: "kind.location", name: "Mill Quarter", meta: { group: "Mill Quarter — Overview" } },
  "bk.quayQuarter": { kind: "kind.location", name: "Quay Quarter", meta: { group: "Quay Quarter — Overview" } },
  "bk.poi4": { kind: "kind.location", name: "POI 4", meta: { group: "Mill Quarter — Points of Interest" } },
  "bk.poi9": { kind: "kind.location", name: "POI 9", meta: { group: "Quay Quarter — Points of Interest" } },
  "bk.warden": { kind: "kind.npc", meta: { group: "Mill Quarter — Notable Residents" } },
  "bk.clerk": { kind: "kind.npc", meta: { group: "Mill Quarter — Notable Residents" } },
  "bk.cultist": { kind: "kind.npc", meta: { group: "Mill Quarter — Moon Cult" } },
  "bk.quarry": { kind: "kind.npc", meta: { group: "Mill Quarter — Moon Cult" } },
  "bk.sailor": { kind: "kind.npc", meta: { group: "Quay Quarter — Salt Ring" } },
  "bk.org1": {
    kind: "kind.organisation", name: "Organisation 1",
    organisation: {
      kind: "watch", seat: "bk.poi4", holdings: ["bk.poi9", "", 7], unheld: ["bk.poi4", null], ink: "teal", leader: "bk.warden",
      members: ["bk.clerk", { id: "bk.sailor", hidden: true }, { id: "" }, { hidden: true }, null, 7],
      controls: ["bk.millQuarter", "bk.quayQuarter", "bk.millQuarter", "bk.nowhere"],
      relations: [
        { to: "bk.org2", stance: "hostile", hidden: true },
        { to: "bk.org3", stance: "allied" },
        { to: "bk.org2", stance: "besotted" },
        { to: "", stance: "allied" },
        null,
      ],
    },
  },
  "bk.org2": {
    kind: "kind.organisation", name: "Organisation 2",
    organisation: { kind: "coven", nameFrom: "seat", seat: "bk.poi9", leader: { id: "bk.cultist", hidden: true }, members: ["bk.cultist"] },
  },
  "bk.org3": { kind: "kind.organisation", name: "Organisation 3", organisation: { kind: "guild" } },
};

const plan1 = organisationPlan("bk", book["bk.org1"], book);
check("a kind in the vocabulary is kept", plan1.kind, "watch");
check("not named after its seat unless the row says so", plan1.namedAfterSeat, false);
check("the seat is the keyed place", plan1.seat, "bk.poi4");
check("the seat's quarter is read off the place's group", plan1.seatQuarter, "Mill Quarter");
check("holdings keep only ids", [plan1.holdings, plan1.unheld], [["bk.poi9"], ["bk.poi4"]]);
check("an ink is a colour of the module's", [plan1.color, organisationPlan("bk", { organisation: { ink: "plaid" } }, book).color], [FACTION_INKS.teal, null]);
check("the leader is a member, said once and first, and a roster keeps only rows with an id",
  plan1.members, [{ id: "bk.warden", hidden: false }, { id: "bk.clerk", hidden: false }, { id: "bk.sailor", hidden: true }]);
check("a member is open unless the row conceals them", plan1.members.map((m) => m.hidden), [false, false, true]);
check("a controlled quarter becomes that quarter's place, once, and an unknown one is dropped",
  plan1.controls, [districtPlaceId("bk", "Mill Quarter"), districtPlaceId("bk", "Quay Quarter")]);
check("a relation keeps a stance in the vocabulary, and hidden only when said",
  plan1.relations, [{ to: "bk.org2", stance: "hostile", hidden: true }, { to: "bk.org3", stance: "allied", hidden: false }]);

const plan2 = organisationPlan("bk", book["bk.org2"], book);
check("a kind outside the vocabulary lands as other", plan2.kind, "other");
check("named after its seat when the row says so", plan2.namedAfterSeat, true);
check("a leader already among the members is not doubled", plan2.members.map((m) => m.id), ["bk.cultist"]);
check("the leader is the id, however the row spells them", plan2.leader, "bk.cultist");
ok("a leader the book keeps secret is rostered secret — the one head who is not on the public roster",
  plan2.members.every((m) => m.hidden));
check("no quarters, no relations", [plan2.controls, plan2.relations, plan2.holdings], [[], [], []]);

const bare = organisationPlan("bk", { kind: "kind.organisation", organisation: {} }, book);
check("an empty block is an empty plan",
  bare, { kind: "other", color: null, namedAfterSeat: false, seat: "", seatQuarter: "", holdings: [], unheld: [], leader: "", members: [], controls: [], relations: [], aims: [], senators: [] });
check("a missing entry is an empty plan", organisationPlan("bk", undefined).members, []);
ok("the test's words are the module's", FACTION_KINDS.includes("watch") && !FACTION_KINDS.includes("coven")
&& RELATION_STANCES.includes("hostile") && !RELATION_STANCES.includes("besotted"));

// --- an authored organisation's actor data -----------------------------------
const org = organisationData({
  stamp: { id: "bk.org1", cite: "", book: "bk", kind: "kind.faction", controls: ["bk.district.mill-quarter"] }, name: "Wardens of the Mill", kind: "watch", gmNotes: "<p>x</p>",
  seatUuid: "Actor.seat", leaderUuid: "Actor.lead", folderId: "f2",
  holdings: [{ uuid: "Actor.h1", name: "Quay Tower" }, { uuid: "" }, null, { uuid: "Actor.h2" }],
});
check("an authored organisation is the faction sub-type", org.type, FACTION_TYPE);
check("named as it was read", org.name, "Wardens of the Mill");
check("its kind is the row's", org.system.kind, "watch");
check("seated and led as asked", [org.system.seatUuid, org.system.leaderUuid], ["Actor.seat", "Actor.lead"]);
check("the page's own paragraph is the JUDGE's briefing", org.system.gmNotes, "<p>x</p>");
check("and the players' field is left for what the city is told", org.system.notes, "");
check("holdings are rows with a uuid, open to the players' eyes", org.system.holdings, [
  { uuid: "Actor.h1", name: "Quay Tower", note: "", hidden: false },
  { uuid: "Actor.h2", name: "", note: "", hidden: false },
]);
check("members are rostered after the build", org.system.members, []);
check("claimed under the entry's own id", org.flags[MODULE_ID].cookbook.id, "bk.org1");
check("audited as a faction", org.flags[MODULE_ID].cookbook.kind, "kind.faction");
check("the quarters it controls ride on the flag", org.flags[MODULE_ID].cookbook.controls, ["bk.district.mill-quarter"]);
ok("no quarters, no key", !("controls" in organisationData({ stamp: { id: "bk.org3", cite: "", book: "bk", kind: "kind.faction" }, name: "Organisation 3" }).flags[MODULE_ID].cookbook));
check("a kind outside the vocabulary never reaches the sheet",
  organisationData({ stamp: { id: "bk.org2", cite: "", book: "bk", kind: "kind.faction" }, name: "x", kind: "coven" }).system.kind, "other");

// --- relations a second run still owes ----------------------------------------
const factions = new Map([
  ["bk.org2", { uuid: "Actor.o2", name: "Salt Ring" }],
  ["bk.org3", { uuid: "Actor.o3", name: "Carters" }],
]);
check("every planned relation whose other end exists is owed, with the page as its note",
  owedRelations([], plan1.relations, factions, "BK p.4"), [
    { uuid: "Actor.o2", name: "Salt Ring", stance: "hostile", note: "BK p.4", hidden: true },
    { uuid: "Actor.o3", name: "Carters", stance: "allied", note: "BK p.4", hidden: false },
  ]);
check("a row the sheet already carries is the Judge's",
  owedRelations([{ uuid: "Actor.o2", stance: "friendly" }], plan1.relations, factions).map((r) => r.uuid), ["Actor.o3"]);
check("an organisation that was not built is owed nothing",
  owedRelations([], plan1.relations, new Map([["bk.org3", { uuid: "Actor.o3", name: "Carters" }]])).map((r) => r.uuid), ["Actor.o3"]);
check("two planned rows to one organisation are one row",
  owedRelations([], [{ to: "bk.org2", stance: "allied", hidden: false }, { to: "bk.org2", stance: "rival", hidden: false }], factions).length, 1);
check("a row given before and taken off by hand is not given again", notYetGiven([{ id: "a" }, { id: "b" }], ["a"]), [{ id: "b" }]);
check("nothing planned, nothing owed", owedRelations(undefined, undefined, factions), []);

// --- what a page says of a person, a tie and a seat, by position ----------------
{
  const cutOf = (/** @type {string} */ field, /** @type {string} */ text, /** @type {string} */ words, cite = "") => ({ field, at: [text.indexOf(words), text.indexOf(words) + words.length], key: printKey(words), ...(cite ? { cite } : {}) });
  const tie = "The Wardens guard the Carters. They are paid for it.";
  const node = { fields: { read1: { ok: true, title: "waRden osRiC", caps: true }, read2: [{ text: tie }], read3: 4, read4: "1d6" } };
  const title = cutOf("read1", "waRden osRiC", "waRden");
  const source = cutOf("read2", tie, "The Wardens guard the Carters.", "BK p.9");
  check("a title set in small capitals is set as a name", memberTerms(node, { title, count: "read3" }), { title: "Warden", quantity: 4 });
  check("a count that is dice, and a title nobody cut, are blank", memberTerms(node, { count: "read4" }), { title: "", quantity: null });
  check("an aim is its words, when it comes up and its page, and one the page no longer reads so is left out",
    aimsData(node, organisationPlan("bk", { organisation: { aims: [{ text: source, when: cutOf("read2", tie, "They are paid for it"), hidden: true }, { text: { ...source, key: "x" } }] } }).aims),
    [{ text: "The Wardens guard the Carters.", when: "They are paid for it", page: "BK p.9", hidden: true }]);
  check("a creature's printed label is cut as it stands", cutText({ fields: { read1: "Osric, Mill Bailiff" } }, { field: "read1", at: [7, 19], key: printKey("Mill Bailiff") }), "Mill Bailiff");
  check("words that are not the ones cut are left out", cutText({ fields: { read1: { title: "Bailiff Osric" } } }, title), "");
  const terms = "They pay \u{2212}1,200.5 gp or 12+ for oil.";
  const page = { fields: { read1: [{ text: terms }] } };
  const [oil, pay, over] = ["oil", "\u{2212}1,200.5 gp", "12+"].map((words) => cutOf("read1", terms, words, "BK p.9"));
  check("dealings are the cut words, a figure is its number, and a line the page no longer reads is left out",
    dealingsData(page, { services: [{ does: "buy", text: oil, percent: over }, { does: "carry", text: { ...oil, key: "x" } }], duties: [{ text: oil, figure: over, hidden: true }],
      joining: { fee: pay, target: over, dice: "reaction", table: "bk.fate", parts: [{ kind: "asked", label: oil, value: pay }], outcomes: [{ at: 1, does: "admit" }] } }),
    { services: [{ does: "buy", text: "Oil", percent: 12, page: "BK p.9" }], duties: [{ text: "Oil", figure: "12+", hidden: true, page: "BK p.9" }],
      joining: { fee: -1200.5, target: 12, page: "BK p.9", dice: "2d6", parts: [{ kind: "asked", label: "Oil", value: -1200.5 }], outcomes: [{ at: 1, does: "admit" }] } });
  check("a body with no way in is given none", dealingsData(page, {}), { services: [], duties: [] });
  check("a person keeps the cut and the count of the row", organisationPlan("bk", { organisation: { leader: { id: "bk.warden", title, count: "read3" } } }).members,
    [{ id: "bk.warden", hidden: false, title, count: "read3" }]);
  check("a tie is noted by its own sentence and page", relationNote(node, { source }, "BK p.4"), "The Wardens guard the Carters. (BK p.9)");
  check("a tie whose sentence is not read is noted by the page", [relationNote(null, { source }, "BK p.4"), relationNote(node, {}, "BK p.4")], ["BK p.4", "BK p.4"]);
  const { relations: [written] } = writtenRows({ relations: [{ to: "bk.org3", stance: "allied", hidden: false, source }] }, () => "Carters", "BK p.4");
  check("Clear Unused knows the import's note from a Judge's", ["The Wardens guard the Carters. (BK p.9)", "BK p.4", "They fell out. (BK p.9)", ""].map(written.note), [true, true, false, false]);
  const faction = (/** @type {string} */ note) => ({ name: "Wardens", system: { relations: [{ uuid: "x", name: "Carters", stance: "allied", note, hidden: false }] } });
  const bookSays = { holdings: [], relations: [written] };
  check("so a tie the import grew is no edit, and one a Judge reworded is", ["BK p.4", "They fell out."].map((n) => differsFromBook("Actor", faction(n), [{ name: "Wardens", system: { relations: [] } }], bookSays)), [false, true]);
  check("a council seats whoever the page names, by actor where there is one",
    senateData(node, [{ id: "bk.warden", name: title, party: title }, { id: "", name: title }, { id: "bk.gone" }], (id) => (id === "bk.warden" ? { uuid: "Actor.w", level: 5 } : null)),
    { senate: { seats: 2 }, senators: [{ id: "seat1", uuid: "Actor.w", level: 5, name: "Warden", party: "Warden" }, { id: "seat2", uuid: "", name: "Warden", party: "" }] });
  check("and a body that seats nobody has no council", senateData(node, [], () => null), null);
}

// --- the regions a map hands over ----------------------------------------------
const regionOf = new Map([["bk.district.mill-quarter", "Scene.s.Region.mill"], ["bk.district.quay-quarter", "Scene.s.Region.quay"]]);
const live = new Set(["Scene.old.Region.keep", "Scene.s.Region.mill"]);
const exists = (uuid) => live.has(uuid);
check("a new map's quarters are added to what it held",
  controlledRegions(["Scene.old.Region.keep"], ["bk.district.mill-quarter"], regionOf, exists), ["Scene.old.Region.keep", "Scene.s.Region.mill"]);
check("a region that is gone is dropped",
  controlledRegions(["Scene.gone.Region.x"], ["bk.district.mill-quarter"], regionOf, exists), ["Scene.s.Region.mill"]);
check("a quarter the map does not draw adds nothing",
  controlledRegions([], ["bk.district.hill-quarter"], regionOf, exists), null);
check("nothing to change is null, so nothing is written",
  controlledRegions(["Scene.s.Region.mill"], ["bk.district.mill-quarter"], regionOf, exists), null);
check("a region held and named again is held once",
  controlledRegions(["Scene.s.Region.mill", "Scene.old.Region.keep"], ["bk.district.mill-quarter"], regionOf, exists), null);

// --- a strength grid: the unnamed people, counted ------------------------------
check("an authored strength grid is its kind and its columns block",
  isStrengthGridRow({ kind: "kind.strengthGrid", strength: { columns: { c1: "bk.org1" } } }), true);
check("the kind without columns is not one", isStrengthGridRow({ kind: "kind.strengthGrid", strength: {} }), false);
check("columns on another kind are not one", isStrengthGridRow({ kind: "kind.organisation", strength: { columns: { c1: "bk.org1" } } }), false);

{
  // One body owning every column keeps the revenue column; a grid shared
  // between bodies prints no revenue anyone could attribute, so none is
  // planned even when the row names one.
  const own = strengthPlan({ strength: { columns: { c1: "bk.org1", c2: "bk.org1" }, revenue: "revenue" } });
  check("a single owner's columns, in grid order", [...own.owners], [["bk.org1", ["c1", "c2"]]]);
  check("and its revenue column", own.revenue, "revenue");
  const shared = strengthPlan({ strength: { columns: { c1: "bk.org1", c2: "bk.org2", c3: "bk.org1", c4: "" }, revenue: "revenue" } });
  check("a shared grid splits by owner, keeping each owner's grid order", [...shared.owners], [["bk.org1", ["c1", "c3"]], ["bk.org2", ["c2"]]]);
  check("a shared grid attributes no revenue", shared.revenue, "");
  check("no block plans nobody", [...strengthPlan({}).owners], []);
}

{
  const grid = {
    header: { c1: "fighteRs", c2: "Mages", c3: "SCOUTS", revenue: "Revenue" },
    rows: [
      { key: "3rd", label: "3rd", cells: { c1: 2, c2: 0, c3: 1, revenue: 500 } },
      { key: "2nd", label: "2nd", cells: { c1: 4, c2: 1, c3: null, revenue: 300 } },
      { key: "note", label: "Cost", cells: { c1: "each", c2: "each" } },
      { key: "1st", label: "1st", cells: { c1: 10, c2: 3, c3: 2, revenue: "N/A" } },
      { key: "total", label: "Total", cells: { c1: 16, c2: 4, c3: 3, revenue: 800 } },
    ],
  };
  const built = strengthFromGrid(grid, ["c1", "c2"], { revenue: "revenue", note: "p.7" });
  check("a header set in small capitals is set as a name; a plain one is kept",
    built.strength.columns.map((c) => c.label), ["Fighters", "Mages"]);
  check("one row per level label, in grid order, counting the body's columns only",
    built.strength.rows.map((r) => [r.level, r.counts]), [[3, [2, 0]], [2, [4, 1]], [1, [10, 3]]]);
  check("revenue is read where the grid states it and is none where it does not",
    built.strength.rows.map((r) => r.revenue), [500, 300, null]);
  check("the page reference rides as the note, the table starts shown", [built.strength.note, built.strength.hidden], ["p.7", false]);
  check("a row that is neither a level nor the total is not a row", built.strength.rows.length, 3);
  check("the total row is a check that passes when the columns add up", built.problems, []);
  // The other body's column reads the same grid; a blank cell is a zero.
  const other = strengthFromGrid(grid, ["c3"], { revenue: "", note: "" });
  check("a blank cell counts zero", other.strength.rows.map((r) => r.counts[0]), [1, 0, 2]);
  check("no revenue column, no revenue", other.strength.rows.every((r) => r.revenue === null), true);
  // A mis-cut column shows as a sum the page's own total row disagrees with.
  const cut = strengthFromGrid({ ...grid, rows: grid.rows.map((r) => (r.label === "Total" ? { ...r, cells: { ...r.cells, c1: 17 } } : r)) }, ["c1", "c2"]);
  check("a column whose sum is not the printed total is reported by key", cut.problems, ["column c1 sums to 16, the page's total row says 17"]);
  check("no level row, no strength", strengthFromGrid({ rows: [{ label: "Total", cells: { c1: 1 } }] }, ["c1"]), null);
  check("no columns, no strength", strengthFromGrid(grid, []), null);
}

// --- the shipped AX3 cookbook ------------------------------------------------
const here = dirname(fileURLToPath(import.meta.url));
const ax3 = JSON.parse(readFileSync(join(here, "..", "..", "cookbook", "ax3.json"), "utf8"));
const entries = Object.entries(ax3.entries);

const rows = entries.filter(([, e]) => isOrganisationRow(e));
ok("AX3 ships authored organisations", rows.length > 0, `${rows.length}`);
ok("nothing is both a place and an organisation", entries.every(([, e]) => !(isPoiEntry(e) && isOrganisationRow(e))));

const isPerson = (id) => ax3.entries[id]?.kind === "kind.npc";
const isPlace = (id) => ax3.entries[id]?.kind === "kind.location" && !isDistrictOverview(ax3.entries[id]);
const located = (h, by) => h?.op === "heading" && typeof h[by] === "string" && h[by] && !("text" in h) && Boolean(h.box || h.parts?.every((p) => p.box));

/* Who is rostered, and by whom. A person reaches a faction's roster ONE way —
 * an authored row that names them — so this map is built from the rows alone
 * and every claim below is checked against it. */
const rosteredBy = new Map();
for (const [id, e] of rows) {
  for (const m of organisationPlan("ax3", e, ax3.entries).members) {
    if (!rosteredBy.has(m.id)) rosteredBy.set(m.id, []);
    rosteredBy.get(m.id).push({ org: id, hidden: m.hidden });
  }
}

for (const [id, e] of rows) {
  const n = /^ax3\.org(\d+)$/u.exec(id)?.[1];
  ok(`${id} is numbered`, Boolean(n) && e.name === `Organisation ${n}`, e.name);
  const o = e.organisation;
  const plan = organisationPlan("ax3", e, ax3.entries);
  if (plan.namedAfterSeat) {
    ok(`${id} is named by its seat's key number`, located(e.fields?.name, "number") && e.fields.name.number === ax3.entries[plan.seat]?.fields?.name?.number);
    ok(`${id} is still found by its own print key`, located(e.fields?.anchor, "hash"));
  } else {
    ok(`${id} is named by print key`, located(e.fields?.name, "hash") && !e.fields?.anchor);
  }
  ok(`${id} reads a description`, e.fields?.description?.op === "text" && e.fields.description.paras?.length > 0);
  check(`${id} ships a kind and stances the module knows`, [plan.kind, plan.relations.length], [o.kind, (o.relations ?? []).length]);
  ok(`${id} is seated at a keyed place, or nowhere`, !o.seat || isPlace(o.seat), o.seat);
  ok(`${id} holds keyed places`, (o.holdings ?? []).every(isPlace));
  ok(`${id} is led by a person`, !plan.leader || isPerson(plan.leader), plan.leader);
  ok(`${id} rosters people`, plan.members.every((m) => isPerson(m.id)));
  // The plan folds a doubled id into one row, so an authoring slip is only
  // visible in the row itself — and a person named twice is a page misread.
  const named = [o.leader, ...(o.members ?? [])].map((v) => (typeof v === "string" ? v : v?.id)).filter(Boolean);
  ok(`${id} names each of its people once`, new Set(named).size === named.length, named.join(","));
  ok(`${id} rosters whoever leads it`, !plan.leader || plan.members.some((m) => m.id === plan.leader));
  ok(`${id} controls quarters the book gives an overview`, (o.controls ?? []).every((q) => isDistrictOverview(ax3.entries[q])));
  check(`${id} loses no quarter to the plan`, plan.controls.length, (o.controls ?? []).length);
  ok(`${id} stands to other organisations`, (o.relations ?? []).every((r) => r.to !== id && isOrganisationRow(ax3.entries[r.to])));
}

/* Two ways a row finds its name, and the row says which: the runs the book set
 * the name in, or a heading of the body's own. A row that lost its `as` would
 * still compile against the OTHER shape's search and quietly name the faction
 * off the wrong part of the page, so the split is asserted rather than assumed. */
const namedByRun = rows.filter(([, e]) => !e.fields?.anchor && Array.isArray(e.fields?.name?.parts));
const namedByHeading = rows.filter(([, e]) => !e.fields?.anchor && !e.fields?.name?.parts);
ok("a body is named by the runs the page set its name in", namedByRun.length > 0, `${namedByRun.length}`);
for (const [id, e] of namedByRun) {
  ok(`${id}'s name is read from boxed runs`, e.fields.name.parts.length > 0 && e.fields.name.parts.every((p) => Boolean(p.box)));
}
for (const [id, e] of namedByHeading) {
  ok(`${id} is named by a heading of its own, boxed and keyed`, e.fields.name.op === "heading" && Boolean(e.fields.name.box) && Boolean(e.fields.name.hash));
}

/* The tripwire the group-derived path failed. A heading gathers everyone
 * printed under it — a body's members, the people it holds contracts against,
 * and a guest beside both — so membership that was never authored is a page
 * read as a roster. Nobody is rostered whom a row does not name, and a person
 * the book leaves unaffiliated stays unaffiliated. */
for (const [id, who] of rosteredBy) {
  ok(`${id} is rostered because a row names them`, who.every((w) => {
    const m = (ax3.entries[w.org]?.organisation?.members ?? []).some((v) => (typeof v === "string" ? v : v?.id) === id);
    return m || (typeof ax3.entries[w.org]?.organisation?.leader === "string"
      ? ax3.entries[w.org].organisation.leader === id
      : ax3.entries[w.org]?.organisation?.leader?.id === id);
  }));
}
const people = entries.filter(([, e]) => e.kind === "kind.npc").map(([id]) => id);
ok("every rostered id is one of the book's people", [...rosteredBy.keys()].every((id) => people.includes(id)));

/* And the shape of the data that proves the reading was done. Seven people are
 * printed under ONE heading and belong in four different places: the body that
 * page introduces, the city watch, a scholastic order, and nothing at all —
 * because the page runs a body's members and the people it holds contracts
 * against under adjacent headings, in two columns. A path that took the heading
 * rostered all seven as one body, the watch officer among them. */
const oneHeading = people.filter((id) => ax3.entries[id]?.meta?.group === "Temple District — Special Locations");
check("seven people share that heading", oneHeading.length, 7);
check("and each is rostered by what a row says, not by the heading they share",
  oneHeading.map((id) => (rosteredBy.get(id) ?? []).map((w) => w.org)).map((v) => v.join(",")).sort(),
  ["", "", "", "", "ax3.org16", "ax3.org20", "ax3.org4"]);

/* A body the book hides hides its people with it. One AX3 row is a cult whose
 * whole location turns on nobody on the surface knowing it is there, so every
 * tie it rosters is concealed — and a flag flattened anywhere between the row
 * and the roster would publish that premise on a sheet a player can open. The
 * round-trip below proves the mechanism; this proves the data. */
const concealed = ax3.entries["ax3.org21"];
if (concealed) {
  const plan = organisationPlan("ax3", concealed, ax3.entries);
  ok("the body whose page turns on nobody knowing it rosters every tie concealed",
    plan.members.length > 0 && plan.members.every((m) => m.hidden),
    plan.members.map((m) => `${m.id}:${m.hidden}`).join(","));
}

/* The strength grids. Each names its columns by the id of an authored
 * organisation, is found by its heading's print key, ships a grid op whose
 * columns are the ones the block names, and attributes revenue only where one
 * body owns the whole grid. */
const gridRows = entries.filter(([, e]) => isStrengthGridRow(e));
ok("AX3 ships strength grids", gridRows.length > 0, `${gridRows.length}`);
const orgIds = new Set(rows.map(([id]) => id));
for (const [id, e] of gridRows) {
  const n = /^ax3\.strength(\d+)$/u.exec(id)?.[1];
  ok(`${id} is numbered`, Boolean(n) && e.name === `Strength grid ${n}`, e.name);
  ok(`${id} is found by print key`, located(e.fields?.name, "hash"));
  const op = e.fields?.["grids.strength"];
  ok(`${id} ships one grid op with a header band and a label span`, op?.op === "grid" && Boolean(op.headerBand) && Boolean(op.label));
  const cols = new Set((op?.cols ?? []).map((c) => c.key));
  const plan = strengthPlan(e);
  ok(`${id} names an authored organisation for every counted column`, plan.owners.size > 0 && [...plan.owners.keys()].every((org) => orgIds.has(org)), [...plan.owners.keys()].join(","));
  ok(`${id} counts only columns its grid op cuts`, [...plan.owners.values()].flat().every((k) => cols.has(k)));
  ok(`${id} attributes revenue only to a single owner`, !plan.revenue || (plan.owners.size === 1 && cols.has(plan.revenue)), plan.revenue);
  ok(`${id} ships no header word`, (op?.cols ?? []).every((c) => !(typeof c.label === "string" && c.label)));
}

/* A concealed tie is display-gated, never access-gated, so it must survive the
 * plan exactly as the row spells it — a roster that flattened `hidden` would
 * publish a secret the page keeps. */
for (const [rowId, e] of rows) {
  const spelled = new Map();
  for (const v of [e.organisation.leader, ...(e.organisation.members ?? [])]) {
    if (!v) continue;
    const pid = typeof v === "string" ? v : v.id;
    if (pid) spelled.set(pid, (spelled.get(pid) ?? false) || (typeof v === "object" && v.hidden === true));
  }
  for (const m of organisationPlan("ax3", e, ax3.entries).members) {
    check(`${rowId} keeps ${m.id} as the row spells them`, m.hidden, spelled.get(m.id) ?? false);
  }
}

/* AX1 and AX5 name creatures too: the book's own, or one a room's stat line is the whole of (`lineCreatureOf`). */
/** @typedef {Record<string, {kind: string, fields: Record<string, unknown>, occupantRefs?: Record<string, string|null>}>} Held */
for (const code of ["ax1", "ax5"]) {
  /** @type {unknown} */
  const cookbook = JSON.parse(readFileSync(join(here, "..", "..", "cookbook", `${code}.json`), "utf8"));
  const { entries: held } = /** @type {{entries: Held}} */ (cookbook);
  for (const [id, e] of Object.entries(held).filter(([, row]) => isOrganisationRow(row))) {
    const plan = /** @type {{members: {id: string}[], aims: object[], relations: {to: string}[]}} */ (organisationPlan(code, e, held));
    ok(`${id} rosters people and creatures the import makes`, plan.members.every((m) => {
      const line = lineCreatureOf(m.id);
      return ["kind.npc", "kind.monsterLegacy"].includes(held[m.id]?.kind) || (line && `occupants.${line.index}.name` in held[line.place].fields && !held[line.place].occupantRefs?.[line.index]);
    }));
    ok(`${id} says what it wants and is tied to other bodies of the book`, plan.aims.length > 0 && plan.relations.every((r) => r.to !== id && isOrganisationRow(held[r.to])));
  }
}

if (failed) {
  console.error(`${failed} check(s) failed`);
  process.exit(1);
}
console.log("importer/test-faction-binding: all checks passed");
