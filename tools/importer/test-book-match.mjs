/** Matching picked files to books, and telling a book by its fingerprint. No PDFs, no Foundry. */
import { matchFilesToBooks, saysSpreads, spreadsAmong } from "../../scripts/importer/book-match.mjs";
import { BOOKS, REGISTRY, identifyBook, keptBook, laterBook } from "../../scripts/importer/books.mjs";
import { holds as check, passed as pass, sameAs } from "../suite.mjs";

const file = (name, size = 0) => ({ name, size });
const NONE = new Map();
const named = ({ matched }) => Object.fromEntries([...matched].map(([id, f]) => [id, f.name]));

/* The reported failure that shaped this matcher: four stock DTRPG downloads
 * picked in one go. The OS picker returns files in its own order, so anything
 * pairing on POSITION gave each book somebody else's PDF — each one warning it
 * was a "different printing" of the book it was not. Position is not evidence,
 * and since the Books tab puts a control on every book's own row, nothing
 * asks this matcher to guess any more: it places a file or it names it. */
const stock = [
  file("ACKS II Judges Journal.pdf"),
  file("ACKS II Monstrous Manual.pdf"),
  file("ACKS II Revised Rulebook.pdf"),
  file("By This Axe The Cyclopedia of Dwarven Civilization.pdf"),
];
const all = matchFilesToBooks(stock, ["rr", "jj", "bta", "mm"], NONE);
sameAs(named(all), {
  rr: "ACKS II Revised Rulebook.pdf",
  jj: "ACKS II Judges Journal.pdf",
  bta: "By This Axe The Cyclopedia of Dwarven Civilization.pdf",
  mm: "ACKS II Monstrous Manual.pdf",
});
check("every file placed, none left over", !all.unmatched.length);

// Separators a real download uses, and the reverse pick order, change nothing.
const renamed = matchFilesToBooks(
  [file("acks_ii_judges_journal.pdf"), file("ACKS-II-Revised-Rulebook.pdf")],
  ["rr", "jj"],
  NONE,
);
check("underscores/hyphens still name the book", named(renamed).rr === "ACKS-II-Revised-Rulebook.pdf");
check("pick order is not pairing order", named(renamed).jj === "acks_ii_judges_journal.pdf");

// What this seat called the file last time outranks what the filename says.
const remembered = new Map([["jj", { name: "book2.pdf" }], ["rr", { size: 4242 }]]);
const byRecord = matchFilesToBooks([file("book2.pdf"), file("book1.pdf", 4242)], ["rr", "jj"], remembered);
check("remembered name claims its file", named(byRecord).jj === "book2.pdf");
check("remembered size claims its file", named(byRecord).rr === "book1.pdf");

/* Nothing to go on: NAMED, never guessed. A book filled from the wrong PDF is
 * far worse than a book left closed, and the remedy is that book's own row —
 * whose picker names the book, so no guessing is left to do. */
const blind = matchFilesToBooks([file("book-a.pdf"), file("book-b.pdf")], ["rr", "jj"], NONE);
check("an unnameable file claims no book", blind.matched.size === 0);
check("every unnameable file is reported back", blind.unmatched.length === 2);

// Fewer files than books, and more files than books, are both handled.
const short = matchFilesToBooks([file("ACKS II Judges Journal.pdf")], ["rr", "jj"], NONE);
check("a book with no file is simply absent", !short.matched.has("rr"));
check("short never means mispaired", named(short).jj === "ACKS II Judges Journal.pdf");
const over = matchFilesToBooks(
  [file("ACKS II Revised Rulebook.pdf"), file("ACKS II Judges Journal.pdf")],
  ["rr"],
  NONE,
);
check("a file no candidate book claims is unmatched", over.unmatched.length === 1);
check("the unmatched file is the one with no candidate", over.unmatched[0].name === "ACKS II Judges Journal.pdf");
check("the candidate book still got its own file", named(over).rr === "ACKS II Revised Rulebook.pdf");

// The shelf scan runs the same matcher with sizes it cannot know (browse gives
// paths, not sizes), so the name and title passes have to carry it alone.
const shelf = matchFilesToBooks(
  [file("ACKS II Monstrous Manual.pdf"), file("holiday-photos.pdf")],
  ["mm", "tt"],
  NONE,
);
check("a shelved file is matched with no size to go on", named(shelf).mm === "ACKS II Monstrous Manual.pdf");
check("a stray PDF on the shelf claims nothing", shelf.unmatched.length === 1 && !shelf.matched.has("tt"));

/* The AX adventures carry no metadata title, so their stock filenames are the
 * only name a hand-picked file has. Each pattern must claim its own download
 * — one of them is welded and misspelt as sold — and no other book's. */
const axStock = [
  file("AX1Sinister_Stone_of_Sakkara_(hirez).pdf"),
  file("AX4_Ruined_City_of_Cyfandir.pdf"),
  file("Autarch_EyrireDreadEye_ACKS_March2019_digital.pdf"),
  file("AX6_Sepulcher_of_the_Sorceress-Queen.pdf"),
  file("AX3_Capital_of_the_Borderlands.pdf"),
];
const ax = matchFilesToBooks(axStock, ["ax1", "ax3", "ax4", "ax5", "ax6"], NONE);
sameAs(named(ax), {
  ax1: "AX1Sinister_Stone_of_Sakkara_(hirez).pdf",
  ax3: "AX3_Capital_of_the_Borderlands.pdf",
  ax4: "AX4_Ruined_City_of_Cyfandir.pdf",
  ax5: "Autarch_EyrireDreadEye_ACKS_March2019_digital.pdf",
  ax6: "AX6_Sepulcher_of_the_Sorceress-Queen.pdf",
});
check("every AX download placed, none left over", !ax.unmatched.length);
check("the printed AX5 title also names the book", REGISTRY.ax5.titleRe.test("Eyrie of the Dread Eye"));

/* The ACKS I supplement carries no metadata title either: its stock filename
 * names it, and no AX book's. */
const supplement = matchFilesToBooks([file("AUT_1013_Lairs_and_Encounters_-_Bookmarked.pdf"), ...axStock], ["le", "ax1", "ax3", "ax4", "ax5", "ax6"], NONE);
check("the stock supplement download names its book", named(supplement).le === "AUT_1013_Lairs_and_Encounters_-_Bookmarked.pdf");
check("the supplement takes none of the adventures' files", named(supplement).ax1 === "AX1Sinister_Stone_of_Sakkara_(hirez).pdf" && !supplement.unmatched.length);

/* The character sheet carries no metadata title in either printing, so its
 * downloads are named by their filenames: colour, monochrome and welded. */
const sheets = matchFilesToBooks(
  [file("ACKSII Character Sheet 5 pages 2024-10-21 MONO Form.pdf"), file("ACKS II Revised Rulebook.pdf")],
  ["sheet", "rr"],
  NONE,
);
check("the monochrome form download names the sheet", named(sheets).sheet === "ACKSII Character Sheet 5 pages 2024-10-21 MONO Form.pdf");
check("the sheet leaves the rulebook its own file", named(sheets).rr === "ACKS II Revised Rulebook.pdf");
check("a welded sheet download names the sheet", matchFilesToBooks([file("ACKSII_Character_Sheet_5_pages.pdf")], ["sheet"], NONE).matched.has("sheet"));

/* Fingerprints: a title, where the printing carries one, must agree. */
check("page count + title names the book", identifyBook(BOOKS.jj.pages, "ACKS II Judges Journal") === "jj");
check("an untitled printing is named by count alone", identifyBook(BOOKS.ax2.pages, "") === "ax2");
// Page counts were once distinct across the whole registry, which made every
// printing identifiable with or without a title. Third-party titles ended that
// — two Quick Delves both run to 20 pages — so what has to hold is the safety
// property underneath: a count shared by two books identifies NEITHER unless a
// title separates them, and a count belonging to one book still names it when
// the printing carries no metadata title at all, as every AX book does.
{
  // `identifyBook` reads the registry, so the shared counts are the registry's.
  const counts = Object.values(REGISTRY).map((b) => b.pages);
  const shared = new Set(counts.filter((c, i) => counts.indexOf(c) !== i));
  for (const [id, book] of Object.entries(REGISTRY)) {
    const untitled = identifyBook(book.pages, "");
    if (shared.has(book.pages)) check(`a shared page count names nobody untitled (${id})`, untitled === null);
    else check(`a unique page count names its book untitled (${id})`, untitled === id);
  }
}
// A short printing of a book this build has never seen names nobody, which is
// what keeps edition drift a warning rather than a refusal.
check("an unknown page count names nobody", identifyBook(9999, "ACKS II Revised Rulebook") === null);
check("a count collision with a foreign title names nobody", identifyBook(BOOKS.jj.pages, "ACKS II Revised Rulebook") === null);

/* Publication order. A year is carried only by the ACKS line's books, as a
 * whole year; `laterBook` answers the same whichever way round it is asked.
 * A year tie is ordered by `seriesOrder` where both books carry one (the AX
 * series), and otherwise, like a missing year, answers nobody rather than
 * falling back to the order this file declares. */
{
  const dated = Object.entries(BOOKS).filter(([, b]) => b.published !== undefined);
  for (const [id, b] of dated) {
    check(`${id} carries a whole year`, Number.isInteger(b.published) && b.published > 2000);
    check(`${id} is an ACKS book, not another line's or a form`, !b.line && !b.form);
  }
  const ordered = (ba, bb) => Number.isInteger(ba.seriesOrder) && Number.isInteger(bb.seriesOrder) && ba.seriesOrder !== bb.seriesOrder;
  for (const [a, ba] of dated) {
    for (const [b, bb] of dated) {
      const got = laterBook(a, b);
      check(`laterBook(${a}, ${b}) is symmetric`, got === laterBook(b, a));
      if (ba.published !== bb.published) check(`the later year wins (${a}, ${b})`, got === (ba.published > bb.published ? a : b));
      else if (ordered(ba, bb)) check(`a tie goes to the later series number (${a}, ${b})`, got === (ba.seriesOrder > bb.seriesOrder ? a : b));
      else if (ba.supersedes?.includes(b) !== bb.supersedes?.includes(a) && (ba.supersedes?.includes(b) || bb.supersedes?.includes(a))) {
        check(`a tie the year and series leave goes to the book that supersedes (${a}, ${b})`, got === (ba.supersedes?.includes(b) ? a : b));
      } else check(`a tie nobody ordered names nobody (${a}, ${b})`, got === null);
    }
  }
  // Owner ruling C, "The Tome's": when both books print an item, the library keeps the Tome's.
  check("the Tome is later than the Journal, whichever way round", laterBook("jj", "tt") === "tt" && laterBook("tt", "jj") === "tt");
  check("the Tome's entry is kept whichever book arrives first", keptBook("jj", "tt") === "tt" && keptBook("tt", "jj") === "tt");
  check("the RR and the MM still tie against the Tome", laterBook("rr", "tt") === null && laterBook("tt", "mm") === null);
  for (const [id, b] of Object.entries(BOOKS)) {
    if (b.seriesOrder !== undefined) check(`${id} carries a whole series number, and only an AX book does`, Number.isInteger(b.seriesOrder) && /^ax\d+$/.test(id) && b.seriesOrder === Number(id.slice(2)));
  }
  // The ruled order: ACKS II over AX6 over AX5 and down the series.
  check("AX6 is later than AX5, whichever way round", laterBook("ax5", "ax6") === "ax6" && laterBook("ax6", "ax5") === "ax6");
  check("AX6 is later than AX2, whichever way round", laterBook("ax2", "ax6") === "ax6" && laterBook("ax6", "ax2") === "ax6");
  check("AX3 is later than AX2 and earlier than AX4", laterBook("ax2", "ax3") === "ax3" && laterBook("ax3", "ax4") === "ax4");
  check("ACKS II is later than AX6", laterBook("ax6", "rr") === "rr" && laterBook("rr", "ax6") === "rr");
  // What the ruling does not place stays unordered.
  check("the AXIOMS Compendium is placed against no AX book", laterBook("axc", "ax3") === null && laterBook("ax3", "axc") === null && laterBook("ax6", "axc") === null);
  check("two ACKS II books tie", laterBook("rr", "jj") === null);
  check("a book is not later than itself", laterBook("ax3", "ax3") === null && laterBook("rr", "rr") === null);
  // The pair the 2026-10-17 ruling was made over.
  check("AX3 supersedes AX1", laterBook("ax1", "ax3") === "ax3");
  check("a book with no year names nobody", laterBook("ax1", "cat") === null);
  check("an unknown book names nobody", laterBook("ax1", "nope") === null);

  // An item's kept printing: the later printing, else the earlier declaration, else the held one.
  // `keptBook` ranks by the registry, which still holds a book `BOOKS` has withdrawn.
  const declared = Object.keys(REGISTRY);
  for (const [a, ba] of dated) {
    for (const [b, bb] of dated) {
      if (a === b) continue;
      const want = laterBook(a, b) ?? (declared.indexOf(a) < declared.indexOf(b) ? a : b);
      check(`keptBook(${a}, ${b}) keeps ${want}`, keptBook(a, b) === want);
    }
  }
  check("an item AX3 prints too is AX3's, whichever arrives first", keptBook("ax1", "ax3") === "ax3" && keptBook("ax3", "ax1") === "ax3");
  check("an item AX2 and AX6 both print is AX6's, whichever arrives first", keptBook("ax2", "ax6") === "ax6" && keptBook("ax6", "ax2") === "ax6");
  check("an item the Compendium and AX3 both print keeps the book declared first", keptBook("axc", "ax3") === (declared.indexOf("axc") < declared.indexOf("ax3") ? "axc" : "ax3"));
  check("a book with no year yields to the one declared first", keptBook("cat", "rr") === (declared.indexOf("cat") < declared.indexOf("rr") ? "cat" : "rr"));
  check("between two undeclared books the held one stays", keptBook("nope", "nada") === "nada");
  check("a declared book outranks an undeclared one either way", keptBook("nope", "rr") === "rr" && keptBook("rr", "nope") === "rr");
}

// A two-page-spread copy is claimed by no book, and is told from a file that names none.
{
  const single = file("The-Shucked-Oyster-Single-Page-Layout.pdf");
  const spreads = file("The-Shucked-Oyster-Spreads-Layout.pdf");
  const other = file("Spreads for a picnic.pdf");
  const { matched, unmatched } = matchFilesToBooks([spreads, other, single], ["rr", "oys"], new Map());
  check("the single-page copy is matched beside a spreads one", matched.get("oys") === single);
  sameAs(unmatched, [spreads, other], "the spreads copy is left over");
  sameAs(spreadsAmong(unmatched, ["rr", "oys"]), [{ bookId: "oys", name: "The-Shucked-Oyster-Spreads-Layout.pdf" }], "it is told apart by its name");
  sameAs(spreadsAmong(unmatched, ["rr"]), [], "a book no longer waiting has nothing told");
  sameAs([spreads, spreads, single].map(({ name }) => saysSpreads(name)), [true, true, false], "asked twice, a name answers the same");
}

console.log(`\ntest-book-match: all ${pass} checks passed`);
