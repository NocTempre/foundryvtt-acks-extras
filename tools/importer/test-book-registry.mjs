/** The registry split: what the module offers (`BOOKS`) against what it knows (`REGISTRY`). No PDFs, no Foundry. */
import fs from "node:fs";
import { bookLabel } from "../../scripts/importer/importing/state.mjs";
import { BOOK_CODE } from "../../scripts/importer/books/index.mjs";
import { BOOKS, REGISTRY, bookIsJudges, bookLine, bookTag, citeFor, fingerprintProblems, fingerprintWarning, offeredBookFiles, parseCite, registryBookOf } from "../../scripts/importer/books.mjs";
import { bookOfCite } from "../../scripts/lib/cites.mjs";
import { holds as check, passed as pass } from "../suite.mjs";

const KEPT = ["cat", "mm", "rr", "jj", "ax1", "scg"];

check("the module offers every book it knows, less those switched off", Object.keys(BOOKS).join() === Object.keys(REGISTRY).filter((id) => !("off" in REGISTRY[id])).join());
check("a switched-off book keeps its name for what a world holds of it", Object.entries(REGISTRY).every(([id, book]) => bookLabel(id) === book.label && bookTag(id) === `(${book.short})`));
check("the offered entries are the registry's own", Object.keys(BOOKS).every((id) => BOOKS[id] === REGISTRY[id]));
check("the books the module keeps are registered", KEPT.every((id) => id in REGISTRY));
{
  const folders = fs.readdirSync(new URL("../../scripts/importer/books/", import.meta.url), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  check("every book folder is in `BOOK_CODE`, and only those", folders.join() === Object.keys(BOOK_CODE).sort().join());
  check("every book folder is a registered book's", folders.every((id) => id in REGISTRY));
}
check("no entry declares a stat system of another game", Object.values(REGISTRY).every((b) => b.stats === undefined));
check("a book from a line of its own is ACKS-native", REGISTRY.cat.line && REGISTRY.cat.stats === undefined);

for (const id of Object.keys(REGISTRY)) {
  check(`${id} answers its line`, bookLine(id) === (REGISTRY[id].line ?? null));
  check(`${id} answers whether it is the Judge's`, bookIsJudges(id) === (REGISTRY[id].judge === true));
  check(`${id} cites`, citeFor(id, 5).startsWith(REGISTRY[id].short));
  check(`${id} parses from its citation`, parseCite(citeFor(id, 5))?.book === id);
  check(`${id} is the one book of its joined citations`, bookOfCite(`${citeFor(id, 5)}; ${citeFor(id, 9)}`) === id);
}
{
  const [a, b] = Object.keys(REGISTRY);
  check("a citation naming two books names no one book", bookOfCite(`${citeFor(a, 5)}; ${citeFor(b, 5)}`) === null);
  check("a citation with no page form names no book", bookOfCite("not a citation") === null && bookOfCite(undefined) === null);
}

/* The offered-set reads, on invented ids so the result owes nothing to which
 * real books are switched on: a registry of three, one of them withdrawn. */
{
  const invented = { zza: {}, zzb: {}, zzc: {} };
  const { zza: _withdrawn, ...offered } = invented;
  check("the invented offered set lacks exactly the withdrawn book", !("zza" in offered) && "zzb" in offered && "zzc" in offered);

  const listed = ["zza", "zzb", "zzc", "zzb"];
  check("a listed book the registry knows and the offered set lacks is not a file to fetch", offeredBookFiles(listed, offered, invented).join() === "zzb,zzc,zzb");
  check("an index's order is kept", offeredBookFiles(["zzc", "zzb"], offered, invented).join() === "zzc,zzb");
  check("with everything offered every listed file is fetched", offeredBookFiles(listed, invented, invented).join() === listed.join());
  check("with nothing offered no known book is fetched", offeredBookFiles(listed, {}, invented).length === 0);
  check("a listed id the registry does not know is kept, as a claim naming no known book is offered", offeredBookFiles(["zzx", "zza"], offered, invented).join() === "zzx");
  check("with no index every offered book is probed", offeredBookFiles(null, offered, invented).join() === "zzb,zzc");
  check("an absent index is no index", offeredBookFiles(undefined, offered, invented).join() === "zzb,zzc");
  check("an empty index lists nothing", offeredBookFiles([], offered, invented).length === 0);

  check("an id names its book by its first segment", registryBookOf("zza.entry.7", invented) === "zza");
  check("a bare book id names that book", registryBookOf("zzb", invented) === "zzb");
  check("an id of a book the registry lacks names none", registryBookOf("zzx.entry", invented) === null);
  check("a content id names no book", registryBookOf("def.thing", invented) === null);
  check("a prototype key names no book", registryBookOf("constructor.x", invented) === null);
  check("an empty or missing id names no book", registryBookOf("", invented) === null && registryBookOf(undefined, invented) === null && registryBookOf(".x", invented) === null);
  check("a book the offered set withdrew is still named", registryBookOf("zza.entry", invented) === "zza" && !("zza" in offered));
  check("the default registry is the real one", registryBookOf(`${Object.keys(REGISTRY)[0]}.x`) === Object.keys(REGISTRY)[0]);
  check("the real registry's ids filter down to the offered books, in order", offeredBookFiles(Object.keys(REGISTRY), BOOKS).join() === Object.keys(BOOKS).join());
}

/* The fingerprint check answers as data, and its English wrapper is built from that. */
{
  const { rr } = REGISTRY;
  check("a file that fits is no problem", fingerprintProblems("rr", rr.pages, "") === null && fingerprintWarning("rr", rr.pages, "") === null);
  const pagesOnly = fingerprintProblems("rr", rr.pages + 1, "");
  check("a page count that differs is reported with both counts", pagesOnly?.book === rr.label && pagesOnly.pages === rr.pages + 1 && pagesOnly.expected === rr.pages && !("title" in pagesOnly));
  const titleOnly = fingerprintProblems("rr", rr.pages, "zzz");
  check("a title that does not match is reported by itself", titleOnly?.book === rr.label && titleOnly.title === "zzz" && !("pages" in titleOnly));
  const both = fingerprintProblems("rr", rr.pages + 1, "zzz");
  check("both findings share one object", both?.pages === rr.pages + 1 && both.title === "zzz");
  const unknown = fingerprintProblems("zzx", 1, "");
  check("an unknown book id is flagged, never thrown", unknown?.unknown === true && unknown.book === "zzx");
  check("the English wrapper names both findings", fingerprintWarning("rr", rr.pages + 1, "zzz") === `${rr.label}: page count ${rr.pages + 1} (expected ${rr.pages}), title "zzz" — different edition/printing? Extraction may miss.`);
  check("the English wrapper names an unknown id", fingerprintWarning("zzx", 1, "") === 'unknown book id "zzx"');
}

// A citation names the printed folio, so it is composed by `citeFor` alone: an
// importer that interpolates a table's page into "<short> p. <page>" cites the
// PDF page, past the folio by the book's offset, and one that hands `citeFor` a
// folio takes the offset off twice.
{
  const { readFileSync, readdirSync } = await import("node:fs");
  const { dirname, join } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "scripts", "importer");
  const raw = /\.short \?\? "[A-Za-z0-9]+"\} p\. \$\{|citeFor\([^;\n]*\.cite\b/;
  const offenders = readdirSync(dir, { recursive: true }).filter((f) => f.endsWith(".mjs") && raw.test(readFileSync(join(dir, f), "utf8")));
  check(`no importer file composes a citation from a raw page or hands citeFor a folio (${offenders.join(", ") || "none"})`, offenders.length === 0);
  check("a citation names the folio, not the PDF page", citeFor("rr", 10) === `${REGISTRY.rr.short} p.${10 - (REGISTRY.rr.printedOffset ?? 0)}`);
}

console.log(`\ntest-book-registry: all ${pass} checks passed`);
