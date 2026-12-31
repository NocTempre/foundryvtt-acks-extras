/** The register rules between an adventure's rows, fed invented rows. No PDFs, no Foundry. */
import {
  KEY_NUMBER, bareKey, erratumProblems, errataIdsOf, lairOfProblems, magicItemKeyProblems, magicItemPairProblems, magicItemProblems, marketColumnProblems, ordinalProblems, pairProblems, partyProblems, regionMapProblems, replacementProblems, rowMetaProblems, sceneLinkProblems,
  scenePartProblems, siteProblems, spaceKeyed, spaceProblems,
} from "./register-rules.mjs";
import { marketRecordProblems } from "./market-record-rules.mjs";
import { staleProblems } from "./cookbook-inputs.mjs";
import { holds as check, passed as pass, same } from "../suite.mjs";

const none = (label, problems) => { same(`${label}: ${problems.join(" / ")}`, problems, []); };
const flags = (label, problems, re) => { check(label, problems.some((p) => re.test(p)), problems); };
/** @type {(...rows: import("./register-rules.mjs").Row[]) => Map<string, import("./register-rules.mjs").Row>} */
const rowsOf = (...rows) => new Map(rows.map((r) => [r.id, r]));
const loc = (id, extra = {}) => ({ id, book: id.split(".", 1)[0], kind: "kind.location", name: "x", anchor: { hash: "abc" }, ...extra });

/* --- key numbers: ranges and run-in keys are keys of their own --- */

for (const k of ["30.", "36U.", "20/20U.", "1-3.", "1–3.", "9a.", "12", "19r.", "11c-l.", "11m–p."]) check(`"${k}" is a key number`, KEY_NUMBER.test(k));
for (const k of ["1-.", "-3.", "1--3.", "a1.", "1-3-5.", "30 .", "1-a.", "11c-.", "11c-l-p."]) check(`"${k}" is not a key number`, !KEY_NUMBER.test(k));
check("a printed en dash is written as a hyphen", bareKey("1–3.") === "1-3");
check("the closing stop is dropped", bareKey("9a.") === "9a");

/* --- key spaces: id and label come from the space --- */

const fort = loc("ax1.fort", { name: "Fort" });
const level1 = loc("ax1.l1", { name: "Level 1" });
check("a stem ending in a letter takes no hyphen", spaceKeyed(fort, "9a.").id === "ax1.fort9a");
check("a stem ending in a digit takes a hyphen", spaceKeyed(level1, "12.").id === "ax1.l1-12");
check("a range keeps its hyphen in the id", spaceKeyed(fort, "1–3.").id === "ax1.fort1-3");
check("a range of lettered rooms keeps its hyphen in the id", spaceKeyed(fort, "11c-l.").id === "ax1.fort11c-l");
check("the label is the space's name and the key", spaceKeyed(level1, "12.").label === "Level 1 12");

const keyed = (id, name, number, meta) => loc(id, { name, anchor: { number, as: "runin" }, meta });
const building = keyed("ax1.fort9", "Fort 9", "9.", { space: "ax1.fort", parent: "ax1.fort" });
const subKey = keyed("ax1.fort9a", "Fort 9a", "9a.", { space: "ax1.fort", parent: "ax1.fort9" });
const room = keyed("ax1.l1-12", "Level 1 12", "12.", { space: "ax1.l1", parent: "ax1.l1" });
none("a well-formed space, building, sub-key and room", spaceProblems(rowsOf(fort, level1, building, subKey, room)));

flags("a keyed area under a POI label", spaceProblems(rowsOf(fort, keyed("ax1.fort9", "POI 9", "9.", { space: "ax1.fort" }))), /is named "Fort 9"/);
flags("a keyed area under an unscoped id", spaceProblems(rowsOf(level1, keyed("ax1.l112", "Level 1 12", "12.", { space: "ax1.l1" }))), /has the id "ax1\.l1-12"/);
flags("a space that names no row", spaceProblems(rowsOf(keyed("ax1.fort9", "Fort 9", "9.", { space: "ax1.keep" }))), /no row defines/);
flags("a space of another book", spaceProblems(rowsOf(loc("ax3.fort", { name: "Fort" }), keyed("ax1.fort9", "Fort 9", "9.", { space: "ax3.fort" }))), /another book/);
flags("a space anchored by its words", spaceProblems(rowsOf({ ...fort, anchor: { display: "x" } }, building)), /key space anchors by hash/);

const read = (id, name, heading, meta) => ({ id, book: id.split(".", 1)[0], kind: "kind.location", name, ocr: { name: { op: "heading", box: {}, ...heading } }, ...(meta ? { meta } : {}) });
const readSpace = read("ax9.scenario2", "Scenario 2", { hash: "abc" });
none("a picture-read space and area anchor by their heading", spaceProblems(rowsOf(readSpace, read("ax9.scenario2-4a", "Scenario 2 4a", { number: "4a" }, { space: "ax9.scenario2" }))));
flags("a picture-read space with no hash", spaceProblems(rowsOf(read("ax9.scenario2", "Scenario 2", {}), read("ax9.scenario2-4", "Scenario 2 4", { number: "4" }, { space: "ax9.scenario2" }))), /key space anchors by hash/);
flags("a picture-read area under the wrong id", spaceProblems(rowsOf(readSpace, read("ax9.scenario24", "Scenario 2 4", { number: "4" }, { space: "ax9.scenario2" }))), /has the id "ax9\.scenario2-4"/);
flags("spaces do not nest", spaceProblems(rowsOf(fort, { ...level1, meta: { space: "ax1.fort" } }, keyed("ax1.l1-12", "Level 1 12", "12.", { space: "ax1.l1" }))), /do not nest/);
flags("a row in a space anchored by its words", spaceProblems(rowsOf(fort, loc("ax1.fortGate", { anchor: { display: "x" }, meta: { space: "ax1.fort" } }))), /key number or by hash/);
none("a section of a space anchors by hash", spaceProblems(rowsOf(level1, loc("ax1.l1-area1", { meta: { space: "ax1.l1", parent: "ax1.l1" } }))));
flags("meta.space on a person", spaceProblems(rowsOf(fort, { ...loc("ax1.npc1"), kind: "kind.npc", meta: { space: "ax1.fort" } })), /location row only/);

/* --- parents: same book, same space, no cycle --- */

flags("a parent in another space", spaceProblems(rowsOf(fort, level1, building, keyed("ax1.l1-12", "Level 1 12", "12.", { space: "ax1.l1", parent: "ax1.fort9" }))), /in the key space ax1\.fort/);
flags("a keyed area parented outside its space", spaceProblems(rowsOf(fort, loc("ax1.region"), keyed("ax1.fort9", "Fort 9", "9.", { space: "ax1.fort", parent: "ax1.region" }))), /outside every key space/);
flags("a row outside spaces parented inside one", spaceProblems(rowsOf(fort, building, loc("ax1.region", { meta: { parent: "ax1.fort9" } }))), /this row is outside every key space/);
none("a space parented by a place outside spaces", spaceProblems(rowsOf(loc("ax1.region"), { ...fort, meta: { parent: "ax1.region" } }, building)));
flags("a parent of another book", spaceProblems(rowsOf(loc("ax3.region"), loc("ax1.site1", { meta: { parent: "ax3.region" } }))), /row of another book/);
flags("a parent that names no row", spaceProblems(rowsOf(loc("ax1.site1", { meta: { parent: "ax1.nowhere" } }))), /no row defines/);
flags("a row parented by itself", spaceProblems(rowsOf(loc("ax1.site1", { meta: { parent: "ax1.site1" } }))), /the row itself/);
const cycle = spaceProblems(rowsOf(loc("ax1.a", { meta: { parent: "ax1.b" } }), loc("ax1.b", { meta: { parent: "ax1.a" } }), loc("ax1.c", { meta: { parent: "ax1.a" } })));
check("each row on a cycle reports it", cycle.filter((p) => p.includes("cycle")).length === 2);
check("a row leading into a cycle does not", cycle.every((p) => !p.startsWith("ax1.c:")));

/* --- a lair's monster: an ACKS II monster or template, on a keyed place --- */

const beast = { id: "mm.beast", book: "mm", kind: "kind.monster", name: "Beast" };
const template = { id: "mm.beastkind", book: "mm", kind: "kind.monsterTemplate", name: "Beastkind" };
const lair = (id, of, extra = {}) => loc(id, { name: "Lair 1", anchor: { hash: "abc" }, meta: { space: "ax1.fort", of }, ...extra });
none("a keyed place that is the lair of a monster", lairOfProblems(rowsOf(fort, beast, lair("ax1.lair1", "mm.beast"))));
none("a keyed place that is the lair of a monster template", lairOfProblems(rowsOf(fort, template, lair("ax1.lair1", "mm.beastkind"))));
none("a keyed place with no monster", lairOfProblems(rowsOf(fort, beast, lair("ax1.lair1", undefined, { meta: { space: "ax1.fort" } }))));
flags("a monster no row defines", lairOfProblems(rowsOf(fort, lair("ax1.lair1", "mm.nowhere"))), /ax1\.lair1: meta\.of names mm\.nowhere, which no row defines/);
flags("a monster of an ACKS I book", lairOfProblems(rowsOf(fort, { ...beast, id: "ax2.beast", book: "ax2" }, lair("ax1.lair1", "ax2.beast"))), /no ACKS II monster/);
flags("a row of another sort", lairOfProblems(rowsOf(fort, { ...beast, kind: "kind.location" }, lair("ax1.lair1", "mm.beast"))), /no monster or monster template row/);
flags("an id that is no row id", lairOfProblems(rowsOf(fort, lair("ax1.lair1", "Beast"))), /row id of an ACKS II monster/);
flags("meta.of on a place outside a key space", lairOfProblems(rowsOf(beast, loc("ax1.lair1", { meta: { of: "mm.beast" } }))), /keyed place/);
flags("meta.of on a person", lairOfProblems(rowsOf(beast, { ...loc("ax1.npc1"), kind: "kind.npc", meta: { space: "ax1.fort", of: "mm.beast" } })), /keyed place/);

/* --- creature replacements: a hash, an ACKS II monster, the books reviewed --- */

const wisp = { id: "mm.wisp", book: "mm", kind: "kind.monster", name: "Wisp" };
const swarmed = rowsOf(wisp, template, fort, { ...beast, id: "ax2.beast", book: "ax2" });
none("a replacement of an ACKS II monster for a book with rows", replacementProblems({ "1a2b3c": { ref: "mm.wisp", books: ["ax1"] } }, swarmed));
flags("a key that is a name", replacementProblems({ Wisps: { ref: "mm.wisp", books: ["ax1"] } }, swarmed), /keyed by the hash/);
flags("a row that carries a name", replacementProblems({ "1a2b3c": { ref: "mm.wisp", books: ["ax1"], name: "Wisp" } }, swarmed), /a ref and its books only \(name\)/);
flags("a monster no row defines", replacementProblems({ "1a2b3c": { ref: "mm.nowhere", books: ["ax1"] } }, swarmed), /no row defines/);
flags("a monster of an ACKS I book", replacementProblems({ "1a2b3c": { ref: "ax2.beast", books: ["ax1"] } }, swarmed), /no ACKS II monster row/);
flags("a monster template, which is no creature", replacementProblems({ "1a2b3c": { ref: "mm.beastkind", books: ["ax1"] } }, swarmed), /no ACKS II monster row/);
flags("no books", replacementProblems({ "1a2b3c": { ref: "mm.wisp", books: [] } }, swarmed), /books names the books/);
flags("a book with no rows", replacementProblems({ "1a2b3c": { ref: "mm.wisp", books: ["zz"] } }, swarmed), /books names the books/);

/* --- pairs: on the earlier book's row, with the reviewer's unique list --- */

const later = loc("ax3.site27");
const earlier = (meta, id = "ax1.fortPlace") => loc(id, { meta });
none("a pair from the earlier book", pairProblems(rowsOf(later, earlier({ sameAs: "ax3.site27", unique: [2, 5] }))));
none("an earlier printing that adds nothing", pairProblems(rowsOf(later, earlier({ sameAs: "ax3.site27", unique: [] }))));
flags("a pair declared on the later book's row", pairProblems(rowsOf(loc("ax1.fortPlace"), loc("ax3.site27", { meta: { sameAs: "ax1.fortPlace", unique: [] } }))), /earlier book's row/);
none("a pair between same-year books the series orders", pairProblems(rowsOf(loc("ax4.x"), loc("ax2.x", { meta: { sameAs: "ax4.x", unique: [] } }))));
flags("a pair between same-year books nothing orders", pairProblems(rowsOf(loc("axc.x"), loc("ax2.x", { meta: { sameAs: "axc.x", unique: [] } }))), /no printing order/);
flags("a pair with a book of no year", pairProblems(rowsOf(loc("cat.x"), earlier({ sameAs: "cat.x", unique: [] }))), /no printing order/);
flags("a pair within one book", pairProblems(rowsOf(loc("ax1.other"), earlier({ sameAs: "ax1.other", unique: [] }))), /another book's row/);
flags("a pair without the reviewer's list", pairProblems(rowsOf(later, earlier({ sameAs: "ax3.site27" }))), /carries meta\.unique/);
flags("a unique list of words", pairProblems(rowsOf(later, earlier({ sameAs: "ax3.site27", unique: ["intro"] }))), /paragraph ordinals/);
flags("a unique list counting from 0", pairProblems(rowsOf(later, earlier({ sameAs: "ax3.site27", unique: [0] }))), /paragraph ordinals/);
flags("a unique list that repeats", pairProblems(rowsOf(later, earlier({ sameAs: "ax3.site27", unique: [2, 2] }))), /repeats/);
flags("a unique list with no pair", pairProblems(rowsOf(earlier({ unique: [1] }))), /beside meta\.sameAs/);
flags("a pair with a missing row", pairProblems(rowsOf(earlier({ sameAs: "ax3.site99", unique: [] }))), /no row defines/);
flags("a pair with a row of another kind", pairProblems(rowsOf({ ...later, kind: "kind.npc" }, earlier({ sameAs: "ax3.site27", unique: [] }))), /another kind/);
flags("a pair with a place of another role", pairProblems(rowsOf({ ...later, meta: { role: "gate" } }, earlier({ sameAs: "ax3.site27", unique: [] }))), /another role/);
flags("a pair onto a market's site", pairProblems(rowsOf({ ...later, meta: { market: "mkt20" } }, earlier({ sameAs: "ax3.site27", unique: [] }))), /builds no place to pair/);
none("a pair onto a later book's market", pairProblems(rowsOf({ id: "ax3.mkt9", book: "ax3", kind: "kind.marketRecord", meta: { market: "mkt9" } }, earlier({ sameAs: "ax3.mkt9", unique: [1] }))));
flags("a pair onto an adventure's site", pairProblems(rowsOf({ ...later, meta: { place: "adventure" } }, earlier({ sameAs: "ax3.site27", unique: [] }))), /builds no place to pair/);
flags("a pair from a market's site", pairProblems(rowsOf(later, earlier({ sameAs: "ax3.site27", unique: [], market: "mkt1" }))), /builds no place to pair/);
flags("a pair from a person", pairProblems(rowsOf(later, { ...earlier({ sameAs: "ax3.site27", unique: [] }), kind: "kind.npc" })), /location row only/);
flags("a list of pairs", pairProblems(rowsOf(later, earlier({ sameAs: ["ax3.site27"], unique: [] }))), /one row id/);
flags("two rows of one book on one place", pairProblems(rowsOf(later, earlier({ sameAs: "ax3.site27", unique: [] }), earlier({ sameAs: "ax3.site27", unique: [] }, "ax1.fortGate"))), /already paired with ax1\.fortPlace/);

/* --- the places a market grid's columns name --- */

const record = (id, meta = {}) => ({ id, book: id.split(".", 1)[0], kind: "kind.marketRecord", meta: { market: id.split(".", 2)[1], ...meta } });
const demandGrid = (markets, id = "ax1.marketGrid1") => ({
  id, book: id.split(".", 1)[0], kind: "kind.marketGrid", meta: { markets },
  assists: { grids: { markets: { transpose: true, cols: [{ key: "mkt1" }, { key: "mkt2" }, { key: "mkt3" }] } } },
});
// A grid printed the other way round: its markets are its row bands, its columns goods.
const bandGrid = (meta, id = "ax3.marketGrid2") => ({
  id, book: id.split(".", 1)[0], kind: "kind.marketGrid", meta,
  assists: { grids: { markets: { rowBands: [{ key: "mkt1" }, { key: "mkt2" }], cols: [{ key: "salt" }, { key: "marketClass" }] } } },
});
const ownPlace = loc("ax1.home");
const columns = (...rows) => marketColumnProblems(rowsOf(...rows));
none("a column paired with a later market, one on a place of its book, one on its settlement",
  columns(record("ax3.mkt9"), ownPlace, demandGrid({ mkt1: { sameAs: "ax3.mkt9" }, mkt2: { place: "ax1.home" }, mkt3: { place: "adventure" } })));
flags("a market the grid does not print", columns(ownPlace, demandGrid({ mkt7: { place: "ax1.home" } })), /no market of the grid/);
flags("a column naming both", columns(record("ax3.mkt9"), ownPlace, demandGrid({ mkt1: { sameAs: "ax3.mkt9", place: "ax1.home" } })), /exactly one of sameAs or place/);
flags("a column naming neither", columns(demandGrid({ mkt1: {} })), /exactly one of sameAs or place/);
flags("meta.markets on a place", columns({ ...ownPlace, meta: { markets: {} } }), /market grid row only/);
flags("a pair with a book printed earlier", columns(record("ax1.mkt9"), demandGrid({ mkt1: { sameAs: "ax1.mkt9" } }, "ax3.marketGrid9")), /earlier book's grid/);
flags("a pair within one book", columns(record("ax1.mkt9"), demandGrid({ mkt1: { sameAs: "ax1.mkt9" } })), /another book's market/);
none("a pair between same-year books the series orders", columns(record("ax6.mkt9"), demandGrid({ mkt1: { sameAs: "ax6.mkt9" } }, "ax5.marketGrid1")));
flags("a pair between same-year books nothing orders", columns(record("axc.mkt9"), demandGrid({ mkt1: { sameAs: "axc.mkt9" } }, "ax5.marketGrid1")), /no printing order/);
flags("a pair with a row no record defines", columns(demandGrid({ mkt1: { sameAs: "ax3.mkt9" } })), /no row defines/);
flags("a pair with a row that is no market or place", columns({ id: "ax3.box9", book: "ax3", kind: "kind.prose" }, demandGrid({ mkt1: { sameAs: "ax3.box9" } })), /no market record or place/);
none("a pair with a market a later site names, one its grid alone prints, and a later site's own place",
  columns(loc("ax3.site36", { meta: { market: "mkt22" } }), bandGrid({}), loc("ax3.site29"),
    demandGrid({ mkt1: { sameAs: "ax3.mkt22" }, mkt2: { sameAs: "ax3.mkt2" }, mkt3: { sameAs: "ax3.site29" } })));
flags("a pair with a site bound onto its market", columns(loc("ax3.site36", { meta: { market: "mkt22" } }), demandGrid({ mkt1: { sameAs: "ax3.site36" } })), /pair with ax3\.mkt22/);
flags("a pair with a site bound onto its settlement", columns(loc("ax3.site9", { meta: { place: "adventure" } }), demandGrid({ mkt1: { sameAs: "ax3.site9" } })), /builds no place to pair/);
flags("a pair with a market its grid lands on a place", columns(loc("ax3.home"), bandGrid({ markets: { mkt2: { place: "ax3.home" } } }), demandGrid({ mkt1: { sameAs: "ax3.mkt2" } })), /lands on ax3\.home; pair with that place/);
flags("a pair with a market no later row claims", columns(bandGrid({}), demandGrid({ mkt1: { sameAs: "ax3.mkt7" } })), /no row defines/);
flags("a column and a place of one book on one later place", columns(loc("ax3.site29"), earlier({ sameAs: "ax3.site29", unique: [] }), demandGrid({ mkt1: { sameAs: "ax3.site29" } })), /already paired with ax1\.fortPlace/);
flags("a pair with a record that is its book's settlement", columns(record("ax3.mkt9", { place: "adventure" }), demandGrid({ mkt1: { sameAs: "ax3.mkt9" } })), /builds no market to pair/);
flags("two columns of one book on one market", columns(record("ax3.mkt9"), demandGrid({ mkt1: { sameAs: "ax3.mkt9" }, mkt2: { sameAs: "ax3.mkt9" } })), /already paired with ax1\.marketGrid1 mkt1/);
flags("a column and a place of one book on one market", columns(record("ax3.mkt9"), earlier({ sameAs: "ax3.mkt9", unique: [] }), demandGrid({ mkt1: { sameAs: "ax3.mkt9" } })), /already paired with ax1\.fortPlace/);
flags("a place of another book", columns(loc("ax3.home"), demandGrid({ mkt1: { place: "ax3.home" } })), /a row of ax1/);
flags("a place no row defines", columns(demandGrid({ mkt1: { place: "ax1.nowhere" } })), /no row defines/);
flags("a place that builds none", columns(loc("ax1.home", { meta: { market: "mkt2" } }), demandGrid({ mkt1: { place: "ax1.home" } })), /builds none/);
none("a row band of a grid printed the other way round lands on a place", columns(loc("ax3.home"), bandGrid({ markets: { mkt2: { place: "ax3.home" } } })));
flags("a goods column of that grid is no market", columns(loc("ax3.home"), bandGrid({ markets: { salt: { place: "ax3.home" } } })), /no market of the grid/);

/* --- the printing errors a market row declares --- */

const ERRATA_IDS = errataIdsOf("# Errata\n\n## bk-p9-offset\n\ntext\n\n### not-an-entry\n");
const errata = (...rows) => erratumProblems(rowsOf(...rows), ERRATA_IDS);
none("ERRATA.md defines its level-two headings only", ERRATA_IDS.has("not-an-entry") ? ["defined"] : []);
none("a corrected market of the grid, and one only a row claims",
  errata(loc("ax3.home", { meta: { market: "mkt5" } }), bandGrid({ errata: { mkt1: "bk-p9-offset", mkt5: "bk-p9-offset" } })));
flags("an erratum ERRATA.md does not define", errata(bandGrid({ errata: { mkt1: "bk-p9-nothing" } })), /does not define/);
flags("a market nobody claims", errata(bandGrid({ errata: { mkt7: "bk-p9-offset" } })), /no row of ax3 claims it/);
flags("a market another grid bands", errata(bandGrid({ errata: { mkt9: "bk-p9-offset" } }), {
  ...bandGrid({}, "ax3.marketGrid1"), assists: { grids: { markets: { rowBands: [{ key: "mkt9" }], cols: [] } } },
}), /another grid of ax3 bands/);
flags("errata on a place", errata(loc("ax3.home", { meta: { errata: {} } })), /market grid row only/);
none("a record whose grid class is the misprint", errata(record("ax3.mkt1", { gridClassErratum: "bk-p9-offset" })));
flags("a grid-class erratum ERRATA.md does not define", errata(record("ax3.mkt1", { gridClassErratum: "bk-p9-class" })), /does not define/);
flags("a grid-class erratum on a grid", errata(bandGrid({ gridClassErratum: "bk-p9-offset" })), /market record only/);
none("a record whose family count is the misprint", errata(record("ax3.mkt1", { familiesErratum: "bk-p9-offset" })));
flags("a families erratum ERRATA.md does not define", errata(record("ax3.mkt1", { familiesErratum: "bk-p9-families" })), /does not define/);
flags("a families erratum on a grid", errata(bandGrid({ familiesErratum: "bk-p9-offset" })), /market record only/);

/* --- one row's own meta: revisions and character binding --- */

none("a revision into a later book", rowMetaProblems({ id: "ax2.m1", book: "ax2", kind: "kind.monster", meta: { revisedBy: "mm.m1" } }));
flags("a revision into an earlier book", rowMetaProblems({ id: "mm.m1", book: "mm", kind: "kind.monster", meta: { revisedBy: "ax2.m1" } }), /not a later printing/);
none("a revision into a later book of the same year", rowMetaProblems({ id: "ax2.m1", book: "ax2", kind: "kind.monster", meta: { revisedBy: "ax6.m1" } }));
flags("a revision between same-year books nothing orders", rowMetaProblems({ id: "ax2.m1", book: "ax2", kind: "kind.monster", meta: { revisedBy: "axc.m1" } }), /not a later printing/);
none("a person bound to a character", rowMetaProblems({ id: "ax1.npc1", book: "ax1", kind: "kind.npc", meta: { actor: "character" } }));
flags("an actor of another sort", rowMetaProblems({ id: "ax1.npc1", book: "ax1", kind: "kind.npc", meta: { actor: "monster" } }), /not an actor/);
flags("an actor on a place", rowMetaProblems({ id: "ax1.poi1", book: "ax1", kind: "kind.location", meta: { actor: "character" } }), /npc row only/);
none("a market record switched to its city's gate toll", rowMetaProblems({ id: "ax3.mkt5", book: "ax3", kind: "kind.marketRecord", meta: { market: "mkt5", gateToll: "city" } }));
flags("a gate toll on a row that is no market record", rowMetaProblems({ id: "ax3.poi1", book: "ax3", kind: "kind.location", meta: { gateToll: "city" } }), /market record only/);
flags("a gate toll other than the city's", rowMetaProblems({ id: "ax3.mkt5", book: "ax3", kind: "kind.marketRecord", meta: { market: "mkt5", gateToll: "class" } }), /is not a gate toll/);

none("a market record whose city taxes treasure", rowMetaProblems({ id: "ax3.mkt5", book: "ax3", kind: "kind.marketRecord", meta: { market: "mkt5", treasureTax: { page: 2, crop: {} } } }));
flags("a treasure tax with no picture", rowMetaProblems({ id: "ax3.mkt5", book: "ax3", kind: "kind.marketRecord", meta: { market: "mkt5", treasureTax: {} } }), /the page and the crop/u);

{
  const cell = { x0: 1, x1: 9, y0: 1, y1: 9 };
  const market = (/** @type {object} */ meta, /** @type {object} */ assists, hash = "h1") => marketRecordProblems(new Map([["ax5.mkt1", { id: "ax5.mkt1", kind: "kind.marketRecord", anchor: { hash }, meta, assists }], ["jj.settlement1", { id: "jj.settlement1" }]]));
  const spans = { marketClass: { box: cell, hash: "h1", at: [3, 4] } };
  none("a market on a line of a liege's list", market({ listed: true }, { nameBox: cell, familiesBox: cell }));
  flags("a listed market with a class cell", market({ listed: true }, { nameBox: cell, familiesBox: cell, marketClassBox: cell }), /families cell alone/u);
  none("a market a sentence states", market({ place: "jj.settlement1" }, { figureSpans: spans }));
  flags("a stated market whose place no row makes", market({ place: "jj.settlement2" }, { figureSpans: spans }), /names the row its place is made from/u);
  flags("a stated market anchored by another line", market({ place: "jj.settlement1" }, { figureSpans: spans }, "h2"), /anchors by the hash/u);
  flags("a figure span with no position", market({ place: "jj.settlement1" }, { figureSpans: { marketClass: { box: cell, hash: "h1" } } }), /its line's box/u);
}

/* --- the kinds labelled by ordinal --- */

none("a pregen", ordinalProblems({ id: "ax1.pc3", kind: "kind.pregen", name: "PC 3", anchor: { hash: "abc" } }, "ax1"));
none("a prose section", ordinalProblems({ id: "ax1.prose1", kind: "kind.prose", name: "Prose 1", anchor: { hash: "abc" } }, "ax1"));
none("an adventure item", ordinalProblems({ id: "ax1.item2", kind: "kind.adventureItem", name: "Item 2", anchor: { hash: "abc" } }, "ax1"));
none("a link", ordinalProblems({ id: "ax1.link4", kind: "kind.sceneLink", name: "Link 4" }, "ax1"));
flags("a pregen under its printed name", ordinalProblems({ id: "ax1.pc3", kind: "kind.pregen", name: "Somebody", anchor: { hash: "abc" } }, "ax1"), /named "PC <n>"/);
flags("an item under another ordinal's id", ordinalProblems({ id: "ax1.item1", kind: "kind.adventureItem", name: "Item 2", anchor: { hash: "abc" } }, "ax1"), /has the id "ax1\.item2"/);
flags("a prose section anchored by its words", ordinalProblems({ id: "ax1.prose1", kind: "kind.prose", name: "Prose 1", anchor: { display: "x" } }, "ax1"), /anchors by hash/);
flags("a link with a text anchor", ordinalProblems({ id: "ax1.link1", kind: "kind.sceneLink", name: "Link 1", anchor: { hash: "abc" } }, "ax1"), /no text anchor/);

/* --- prepared parties: a pregen's group is "Party <n>", introduced by a prose row --- */

const pc = (id, group) => ({ id, book: "ax9", kind: "kind.pregen", name: "PC 1", ...(group === undefined ? {} : { meta: { group } }) });
const intro = (id, title, book = "ax9") => ({ id, book, kind: "kind.prose", name: "Prose 1", meta: { group: "Parties", title } });
none("a party introduced by its prose row", partyProblems(rowsOf(intro("ax9.prose1", "Party 2"), pc("ax9.pc1", "Party 2"), pc("ax9.pc2", "Party 2"))));
none("a pregen with no group", partyProblems(rowsOf(pc("ax9.pc1"))));
flags("a group that is a printed name", partyProblems(rowsOf(intro("ax9.prose1", "Somebody's Company"), pc("ax9.pc1", "Somebody's Company"))), /"Party <n>"/);
flags("a party with no prose row", partyProblems(rowsOf(pc("ax9.pc1", "Party 3"))), /no prose row of ax9 titled "Party 3"/);
flags("a party introduced by another book's row", partyProblems(rowsOf(intro("ax8.prose1", "Party 3", "ax8"), pc("ax9.pc1", "Party 3"))), /no prose row of ax9/);
flags("a party introduced under another title", partyProblems(rowsOf(intro("ax9.prose1", "Party 4"), pc("ax9.pc1", "Party 3"))), /no prose row/);

/* --- sites: by number where keyed, else by a run-in hash under an ordinal --- */

none("a site keyed by number", siteProblems({ id: "ax3.site4", anchor: { number: "4." } }, "ax3"));
none("a site printed under a run-in title", siteProblems({ id: "ax1.site2", name: "Site 2", anchor: { hash: "abc", as: "runin" } }, "ax1"));
flags("a hash site sought among display headings", siteProblems({ id: "ax1.site2", name: "Site 2", anchor: { hash: "abc" } }, "ax1"), /as "runin"/);
flags("a site anchored by its words", siteProblems({ id: "ax1.site2", name: "Site 2", anchor: { runin: "x" } }, "ax1"), /never by its printed words/);
flags("a hash site under its printed name", siteProblems({ id: "ax1.site2", name: "Somewhere", anchor: { hash: "abc", as: "runin" } }, "ax1"), /named "Site <n>"/);
flags("a hash site under another ordinal's id", siteProblems({ id: "ax1.site3", name: "Site 2", anchor: { hash: "abc", as: "runin" } }, "ax1"), /has the id "ax1\.site2"/);

/* --- scene links --- */

const box = { x0: 1, x1: 2, y0: 1, y1: 2 };
const above = { x0: 1, x1: 2, y0: 21, y1: 22 };
const scene = (id, levels) => ({ id, book: id.split(".", 1)[0], kind: "kind.scene", scene: levels ? { crop: { x: 0, y: 0, w: 10, h: 10 }, levels } : {} });
const scenes = rowsOf(scene("ax1.fortMap"), scene("ax1.level1Map"), scene("ax3.regionMap"), scene("ax1.fort9Map", [{ x: 0, y: 20 }]),
  loc("ax1.fort9"), { id: "ax1.link9", kind: "kind.sceneLink", name: "Link 9" });
const link = (l) => ({ id: "ax1.link1", kind: "kind.sceneLink", name: "Link 1", link: l });
none("a teleport between two books' maps", sceneLinkProblems(link({ mode: "teleport", ends: [{ scene: "ax1.fortMap", box }, { scene: "ax3.regionMap", box }], both: true }), scenes));
none("a stair between two storeys", sceneLinkProblems(link({ mode: "level", ends: [{ scene: "ax1.fort9Map", box, level: 0 }, { scene: "ax1.fort9Map", box: above, level: 1 }] }), scenes));
none("an end standing for a place", sceneLinkProblems(link({ mode: "teleport", ends: [{ scene: "ax1.fortMap", box, place: "ax1.fort9" }, { scene: "ax1.fort9Map", box: above, level: 1 }] }), scenes));
flags("an end standing for a row that is no place", sceneLinkProblems(link({ mode: "teleport", ends: [{ scene: "ax1.fortMap", box, place: "ax1.link9" }, { scene: "ax1.level1Map", box }] }), scenes), /no location row/);
flags("a stair whose storeys' boxes stand on two spots", sceneLinkProblems(link({ mode: "level", ends: [{ scene: "ax1.fort9Map", box, level: 0 }, { scene: "ax1.fort9Map", box: { ...above, x0: 3, x1: 4 }, level: 1 }] }), scenes), /coincide/);
flags("a box off its storey", sceneLinkProblems(link({ mode: "teleport", ends: [{ scene: "ax1.fort9Map", box: above }, { scene: "ax1.level1Map", box }] }), scenes), /does not lie on ax1\.fort9Map's picture/);
flags("a link with no block", sceneLinkProblems({ id: "ax1.link1" }, scenes), /needs a "link" block/);
flags("an unknown mode", sceneLinkProblems(link({ mode: "walk", ends: [{ scene: "ax1.fortMap", box }, { scene: "ax1.level1Map", box }] }), scenes), /not a way a link moves/);
flags("one end", sceneLinkProblems(link({ mode: "teleport", ends: [{ scene: "ax1.fortMap", box }] }), scenes), /two or more ends/);
flags("an end on no scene row", sceneLinkProblems(link({ mode: "teleport", ends: [{ scene: "ax1.fortMap", box }, { scene: "ax1.nowhere", box }] }), scenes), /no scene row/);
flags("an end named by a word", sceneLinkProblems(link({ mode: "teleport", ends: [{ scene: "ax1.fortMap", box }, { scene: "the cellar", box }] }), scenes), /scene row's id/);
flags("an inverted box", sceneLinkProblems(link({ mode: "teleport", ends: [{ scene: "ax1.fortMap", box: { x0: 2, x1: 1, y0: 1, y1: 2 } }, { scene: "ax1.level1Map", box }] }), scenes), /x0 < x1/);
flags("an end key the link does not know", sceneLinkProblems(link({ mode: "teleport", ends: [{ scene: "ax1.fortMap", box, label: "Stairs" }, { scene: "ax1.level1Map", box }] }), scenes), /unknown key "label"/);
flags("a level named by a word", sceneLinkProblems(link({ mode: "level", ends: [{ scene: "ax1.fort9Map", box, level: "cellar" }, { scene: "ax1.fort9Map", box, level: 1 }] }), scenes), /storey ordinal/);
flags("a level the scene does not have", sceneLinkProblems(link({ mode: "level", ends: [{ scene: "ax1.fort9Map", box, level: 0 }, { scene: "ax1.fort9Map", box, level: 2 }] }), scenes), /not a level of ax1\.fort9Map/);
flags("a level on a scene without levels", sceneLinkProblems(link({ mode: "teleport", ends: [{ scene: "ax1.fortMap", box, level: 0 }, { scene: "ax1.level1Map", box }] }), scenes), /not a level of ax1\.fortMap/);
flags("a level link across scenes", sceneLinkProblems(link({ mode: "level", ends: [{ scene: "ax1.fort9Map", box, level: 0 }, { scene: "ax1.fortMap", box }] }), scenes), /levels of one scene/);
flags("a level link onto one level", sceneLinkProblems(link({ mode: "level", ends: [{ scene: "ax1.fort9Map", box, level: 1 }, { scene: "ax1.fort9Map", box, level: 1 }] }), scenes), /different level/);
flags("a confirm that is not a flag", sceneLinkProblems(link({ mode: "teleport", confirm: "yes", ends: [{ scene: "ax1.fortMap", box }, { scene: "ax1.level1Map", box }] }), scenes), /confirm is true or false/);

/* --- a book's one region map --- */

const grid = { family: "hexCols", box: { w: 2, h: 2 }, centre: [1, 1], distance: 6, units: "mi" };
const mapRow = (id, s) => ({ id, book: id.split(".", 1)[0], kind: "kind.scene", scene: { crop: box, ...s } });
none("one region map beside plans, quarters and another book's region map", regionMapProblems(rowsOf(
  mapRow("ax1.regionMap", { grid }), mapRow("ax1.fort19Map", { grid, place: "ax1.fort19" }), mapRow("ax1.fortMap", {}),
  mapRow("ax1.cityMap", { grid, districts: [{ place: "ax1.p1" }] }), mapRow("ax3.regionMap", { grid }))));
flags("a grid plan that names no place beside the region map", regionMapProblems(rowsOf(mapRow("ax1.regionMap", { grid }), mapRow("ax1.fort19Map", { grid }))),
  /ax1\.fort19Map: .*ax1's region map, and ax1\.regionMap already is one/);
flags("two grid plans that name no place, with no region map", regionMapProblems(rowsOf(mapRow("ax1.fort19Map", { grid }), mapRow("ax1.fort20Map", { grid }))),
  /ax1\.fort20Map: .*names the place it draws/);

/* --- a place's scenes: several are told apart by part --- */

none("a place with one scene and no parts, and a scene with no place", scenePartProblems(rowsOf(
  mapRow("ax1.fortMap", { place: "ax1.fort" }), mapRow("ax1.cityMap", {}), mapRow("ax1.fort19Map", { place: "ax1.fort19" }))));
none("a place's own map with two parts", scenePartProblems(rowsOf(
  mapRow("ax1.fortMap", { place: "ax1.fort" }), mapRow("ax1.fortMap1", { place: "ax1.fort", part: 1 }), mapRow("ax1.fortMap2", { place: "ax1.fort", part: 2 }))));
flags("parts with no scene of the place's own", scenePartProblems(rowsOf(
  mapRow("ax1.fortMap1", { place: "ax1.fort", part: 1 }))), /ax1\.fort: .*no scene without one/);
flags("parts beside two scenes of the place's own", scenePartProblems(rowsOf(
  mapRow("ax1.fortMap", { place: "ax1.fort" }), mapRow("ax1.fort2Map", { place: "ax1.fort" }), mapRow("ax1.fortMap1", { place: "ax1.fort", part: 1 }))), /2 scenes without one/);
flags("two parts with one number", scenePartProblems(rowsOf(
  mapRow("ax1.fortMap", { place: "ax1.fort" }), mapRow("ax1.fortMap1", { place: "ax1.fort", part: 1 }), mapRow("ax1.fortMap2", { place: "ax1.fort", part: 1 }))), /share part 1/);

/* --- a magic item's row: a common name or "Item <n>", never a figure --- */

const CATS = ["potions", "rings", "misc"];
const item = (n, extra = {}) => ({ id: `zz.item${n}`, book: "zz", kind: "kind.magicItem", name: `Item ${n}`, anchor: { hash: "abc" }, pages: [60], meta: { category: "rings" }, ...extra });
const cleared = (n, name, extra = {}) => item(n, { name, anchor: { display: name }, named: "2026-11-17", ...extra });
none("a flagged row", magicItemProblems(item(5), "zz", CATS));
none("a cleared row anchored by display", magicItemProblems(cleared(6, "Brenmoth Flask"), "zz", CATS));
none("a cleared row on the hash fallback", magicItemProblems(cleared(6, "Brenmoth Flask", { anchor: { hash: "abc" } }), "zz", CATS));
none("a variant-led row with no values", magicItemProblems(item(7, { values: [] }), "zz", CATS));
none("a row spanning two pages", magicItemProblems(item(8, { pages: [60, 61] }), "zz", CATS));
flags("an id that is not an ordinal", magicItemProblems(item(5, { id: "zz.lantern" }), "zz", CATS), /id is "zz\.item<n>"/);
flags("an Item n that differs from the id's", magicItemProblems(item(5, { name: "Item 6" }), "zz", CATS), /has the id "zz\.item6"/);
flags("an Item n with no hash", magicItemProblems(item(5, { anchor: { display: "x" } }), "zz", CATS), /anchors by hash/);
flags("a name with a digit that is not Item n", magicItemProblems(cleared(6, "Ring of 3 Zantiks"), "zz", CATS), /digit/);
flags("a cleared row with no named", magicItemProblems(cleared(6, "Brenmoth Flask", { named: undefined }), "zz", CATS), /carries "named"/);
flags("a cleared row with neither anchor", magicItemProblems(cleared(6, "Brenmoth Flask", { anchor: {} }), "zz", CATS), /anchors by display, or by hash/);
flags("a display anchor that is not the name", magicItemProblems(cleared(6, "Brenmoth Flask", { anchor: { display: "Other" } }), "zz", CATS), /display anchor is its name/);
flags("a category outside the vocabulary", magicItemProblems(item(5, { meta: { category: "gems" } }), "zz", CATS), /not a magic-item category/);
flags("a gap in pages", magicItemProblems(item(5, { pages: [60, 62] }), "zz", CATS), /ascending and contiguous/);
flags("pages out of order", magicItemProblems(item(5, { pages: [61, 60] }), "zz", CATS), /ascending and contiguous/);
flags("no pages", magicItemProblems(item(5, { pages: [] }), "zz", CATS), /ascending and contiguous/);
flags("an alsoKey listed twice", magicItemProblems(item(5, { alsoKeys: ["k1", "k1"] }), "zz", CATS), /twice/);
none("alsoKeys distinct across rows", magicItemKeyProblems(rowsOf(item(5, { alsoKeys: ["k1"] }), item(6, { anchor: { hash: "h6" }, alsoKeys: ["k2"] }))));
flags("an alsoKey shared by two rows", magicItemKeyProblems(rowsOf(item(5, { alsoKeys: ["k1"] }), item(6, { anchor: { hash: "h6" }, alsoKeys: ["k1"] }))), /key k1 also names zz\.item5/);
flags("an alsoKey that is another row's hash", magicItemKeyProblems(rowsOf(item(5, { alsoKeys: ["h6"] }), item(6, { anchor: { hash: "h6" } }))), /key h6 also names/);
none("one key in two books", magicItemKeyProblems(rowsOf(item(5, { alsoKeys: ["k1"] }), { ...item(6), id: "yy.item6", book: "yy", alsoKeys: ["k1"] })));

/* --- a magic item a later book reprints: meta.revisedBy --- */

const core = (c) => ({ swords: "weapon", weapons: "weapon", armors: "armor" })[c] ?? "item";
const jjItem = (n, extra = {}) => ({ ...item(n), id: `jj.item${n}`, book: "jj", ...extra });
const ttItem = (n, extra = {}) => ({ ...item(n), id: `tt.item${n}`, book: "tt", ...extra });
const withBy = (n, to, extra = {}) => jjItem(n, { meta: { category: "rings", revisedBy: to, ...extra } });
none("an item naming a later book's item of its own kind", magicItemPairProblems(rowsOf(withBy(1, "tt.item9"), ttItem(9)), core));
none("rings and potions are both plain items", magicItemPairProblems(rowsOf(withBy(1, "tt.item9"), ttItem(9, { meta: { category: "potions" } })), core));
none("a row with no revisedBy", magicItemPairProblems(rowsOf(jjItem(1), ttItem(9)), core));
flags("a target no row defines", magicItemPairProblems(rowsOf(withBy(1, "tt.item9")), core), /tt\.item9, which no row defines/);
flags("a target that is no magic item", magicItemPairProblems(rowsOf(withBy(1, "tt.item9"), ttItem(9, { kind: "kind.prose" })), core), /which is no magic item/);
flags("a target built as another core type", magicItemPairProblems(rowsOf(withBy(1, "tt.item9"), ttItem(9, { meta: { category: "swords" } })), core), /another core type \(weapon, not item\)/);
flags("a later row named by two rows", magicItemPairProblems(rowsOf(withBy(1, "tt.item9"), withBy(2, "tt.item9"), ttItem(9)), core), /already named by jj\.item1/);
none("the same number in two earlier books is two rows", magicItemPairProblems(rowsOf(withBy(1, "tt.item9"), { ...withBy(2, "tt.item9"), id: "xx.item2", book: "xx" }, ttItem(9)), core));
flags("an item whose revisedBy names an earlier printing", rowMetaProblems(ttItem(9, { meta: { category: "rings", revisedBy: "jj.item1" } })), /not a later printing/);
none("the Tome is the later printing of the Journal", rowMetaProblems(withBy(1, "tt.item9")));

/* --- a compiled entry against the register row it came from --- */

const LOCATED = { from: { pattern: "(\\d+)" } };
const source = { kind: "kind.power", book: "hfh", pages: [24], effects: [{ ...LOCATED, condition: "for an ally" }], rolls: [{ key: "dig" }] };
const compiled = { fields: { effects: { op: "effects", specs: [{ ...LOCATED, condition: "for an ally (HFH p.24)" }] }, rolls: { op: "rolls", specs: [{ key: "dig" }] } } };
none("an entry as its row compiles", staleProblems("zz.a", source, compiled));
none("an alias with its target's effects", staleProblems("zz.a", { ...source, effects: undefined }, { ...compiled, aliasOf: "zz.b" }));
flags("an entry citing another page", staleProblems("zz.a", { ...source, pages: [22] }, compiled), /effects is not what its register row compiles to/u);
flags("rolls no row holds, on an alias too", staleProblems("zz.a", { ...source, rolls: undefined }, { ...compiled, aliasOf: "zz.b" }), /rolls compiled from nothing/u);
flags("rolls the entry lacks", staleProblems("zz.a", source, { fields: { effects: compiled.fields.effects } }), /rolls is not what/u);
flags("fields in another order", staleProblems("zz.a", source, { fields: { rolls: compiled.fields.rolls, effects: compiled.fields.effects } }), /another order/u);
flags("a menu figure typed in the entry", staleProblems("zz.a", { template: { menu: { rows: [{ cost: { at: 6 } }] } } }, { template: { menu: { rows: [{ cost: 6 }] } } }), /the menu is not what/u);

console.log(`test-register-rules: all ${pass} checks passed`);
