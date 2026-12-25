/**
 * The shape imported book text takes, and the ownership test built on it.
 *
 * Three things are pinned here because each fails invisibly. Escaping: a page
 * that prints an angle bracket must not put a tag in a description field.
 * Attribution: the page reference closes the block, so it travels with the
 * words rather than living in a field beside them. And the stamp: it is the
 * ONLY thing telling a re-import "this is my writing, not the Judge's", and
 * getting that wrong means either clobbering someone's notes or never
 * repairing anything again. The live world cannot gate the third — proving it
 * there means running the update pass over every ability a world holds.
 */
import { bookText, bookTable, entryText, entryTable, nodeParagraphs, nodeTablePairs, nodeText, stripBookText, escapeText } from "../../scripts/importer/prose.mjs";
import { parseCite } from "../../scripts/importer/books.mjs";
import { failed, softHolds as ok } from "../suite.mjs";

/** @type {(name: string, got: unknown, want: unknown) => void} */
const eq = (name, got, want) => ok(name, got === want, `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);

const node = {
  fields: {
    description: [
      { text: "A griffon is <fierce> & swift.", section: "appearance" },
      { text: "It strikes twice.", section: "combat" },
      { text: "It nests high.", section: "combat" },
    ],
  },
};

/* --- the block --- */
const full = entryText(node, "mm.griffon", "MM p.171");
ok("every paragraph lands", (full.match(/<p>/g) ?? []).length === 3);
ok("in printed order", full.indexOf("griffon") < full.indexOf("strikes") && full.indexOf("strikes") < full.indexOf("nests"));
ok("markup characters are escaped, never parsed", full.includes("&lt;fierce&gt; &amp; swift"));
ok("no raw angle bracket survives from the page", !full.includes("<fierce>"));
ok("the page reference closes the block", full.endsWith("<p class=\"acks-extras-importer-cite\">MM p.171</p></div>"));
ok("exactly one page reference", (full.match(/acks-extras-importer-cite/g) ?? []).length === 1);
ok("the block is stamped with its entry", full.includes('data-acks-entry="mm.griffon"'));

eq("reading the same node twice writes the same text, so a refresh finds nothing to change", entryText(node, "mm.griffon", "MM p.171"), full);
ok("a passage with no reference writes its paragraphs and no reference line", !entryText(node, "mm.griffon", "").includes("acks-extras-importer-cite") && (entryText(node, "mm.griffon", "").match(/<p>/g) ?? []).length === 3);
ok("a node of blank paragraphs reads as no paragraph at all", nodeParagraphs({ fields: { description: [{ text: "" }, { text: "" }] } }).length === 0);

/* --- sections --- */
const combat = entryText(node, "mm.griffon", "MM p.171", { section: "combat" });
ok("a section keeps only its own paragraphs", (combat.match(/<p>/g) ?? []).length === 2 && !combat.includes("griffon is"));
eq("unsectioned paragraphs count as appearance", nodeParagraphs({ fields: { description: [{ text: "x" }] } }, "appearance").length, 1);
eq("a node with no description yields nothing", nodeParagraphs(null).length, 0);
eq("plain text joins a section for inline use", nodeText(node, "combat"), "It strikes twice. It nests high.");

/* --- degenerate inputs --- */
ok("a page that yielded no prose still says where it was read", bookText([], "RR p.128", { id: "def.weapon.staff" }).includes('cite">RR p.128<'));
eq("nothing to say and nowhere to cite is empty, not an empty block", bookText([], ""), "");
ok("blank paragraphs are dropped, not rendered", !bookText(["", "  ", "real"], "c").includes("<p></p>"));
ok("an id with a quote cannot break out of the attribute", !/data-acks-entry="[^"]*"(?! class="[^"]*">)/.test(bookText([], "c", { id: 'a"b' })));
eq("escapeText leaves ordinary text alone", escapeText("plain text"), "plain text");

/* --- the ownership test --- */
eq("a generated block is not the Judge's writing", stripBookText(full).trim(), "");
ok("but a Judge's own paragraph survives the strip", stripBookText(`${full}<p>My table's ghouls are worse.</p>`).includes("ghouls are worse"));
ok("and so does writing that precedes the block", stripBookText(`<p>Note.</p>${full}`).includes("Note."));
ok("two generated blocks both strip", stripBookText(full + entryText(node, "x", "c")).trim() === "");

/* --- the reference as a link --- */
const linked = bookText(["A line."], "RR p.111", { id: "def.prof.familiar", book: "rr", page: 113 });
ok("with a book and a PDF page the reference is a link carrying both", linked.endsWith("<p class=\"acks-extras-importer-cite\"><a href=\"#\" data-book=\"rr\" data-page=\"113\" class=\"acks-extras-importer-cite-link\">RR p.111</a></p></div>"));
ok("the link names the PDF page, not the printed folio", linked.includes('data-page="113"') && !linked.includes('data-page="111"'));
ok("without a page the reference stays plain text", !bookText(["A line."], "RR p.111", { id: "x", book: "rr" }).includes("cite-link"));
ok("without a book the reference stays plain text", !bookText(["A line."], "RR p.111", { id: "x", page: 113 }).includes("cite-link"));
ok("a book id with a quote cannot break out of the attribute", bookText([], "RR p.1", { book: 'r"r', page: 1 }).includes('data-book="r&quot;r"'));
const fromNode = entryText({ ...node, book: "mm", page: 171 }, "mm.griffon", "MM p.169");
ok("an executed node carries its book and page into the link", fromNode.includes('data-book="mm"') && fromNode.includes('data-page="171"'));
eq("a linked block is still not the Judge's writing", stripBookText(linked).trim(), "");

/* --- a table --- */
const tableNode = {
  book: "rr",
  page: 113,
  fields: {
    labels: [{ section: "r1", text: "First" }, { section: "r2", text: "Second & third" }],
    rows: [{ section: "r2", text: "Two <b>" }, { section: "r1", text: "One" }],
  },
};
const pairs = nodeTablePairs(tableNode);
ok("rows pair with their labels by section, in label order", JSON.stringify(pairs) === JSON.stringify([["First", "One"], ["Second & third", "Two <b>"]]));
const wide = { fields: { labels: [{ section: "r1", text: "A" }], rows: [{ section: "r1", text: "1" }, { section: "r1.3", text: "2" }, { section: "r1.4", text: "3" }] } };
eq("a row of a wider table holds every further cell in its column", JSON.stringify(nodeTablePairs(wide)), JSON.stringify([["A", "1", "2", "3"]]));
const table = entryTable(tableNode, "rr.games", "RR p.111", ["Game", "Description"]);
ok("the header words are the register's, the cells the page's, escaped", table.includes("<thead><tr><th>Game</th><th>Description</th></tr></thead>") && table.includes("<td>Second &amp; third</td><td>Two &lt;b&gt;</td>"));
ok("the table is stamped and closes with the linked reference", table.includes('data-acks-entry="rr.games"') && table.endsWith("data-page=\"113\" class=\"acks-extras-importer-cite-link\">RR p.111</a></p></div>"));
ok("a row with nothing in it is not rendered", !bookTable([], [["", ""], ["a", "b"]], "c").includes("<tr><td></td><td></td></tr>"));
eq("no rows and nowhere to cite is empty, not an empty table", bookTable(["x"], [], ""), "");
eq("a table block is not the Judge's writing either", stripBookText(table).trim(), "");

/* --- reading a reference back --- */
ok("a citation names its book and PDF page again", JSON.stringify(parseCite("RR p.111")) === JSON.stringify({ book: "rr", page: 113 }));
ok("a PoC citation names the PDF page itself", JSON.stringify(parseCite("MM PDF p. 171")) === JSON.stringify({ book: "mm", page: 171 }));
ok("case and spacing do not matter", parseCite("rr p 5")?.book === "rr");
eq("a reference to no known book names nobody", parseCite("XYZ p.4"), null);
eq("prose is not a reference", parseCite("See page 4 of the book"), null);

if (failed) { console.error(`\ntest-prose: ${failed} failure(s)`); process.exit(1); }
console.log("test-prose: all checks passed");
