/**
 * How the importer's boot file looks after a book is opened, shelved, cited and
 * forgotten: the shape of each seam, read from source, because the module
 * needs Foundry and a PDF engine to run. What the seams DO is the live walk's.
 * No PDFs, no Foundry.
 */
import { readFileSync } from "node:fs";
import { holds as ok, passed as pass } from "../suite.mjs";

const src = readFileSync(new URL("../../scripts/importer/module.mjs", import.meta.url), "utf8");
const adapter = readFileSync(new URL("../../scripts/importer/open-books.mjs", import.meta.url), "utf8");
const seat = readFileSync(new URL("../../scripts/lib/seat-books.mjs", import.meta.url), "utf8");
const links = readFileSync(new URL("../../scripts/lib/book-links.mjs", import.meta.url), "utf8");
const stub = readFileSync(new URL("../../scripts/importer-stub/module.mjs", import.meta.url), "utf8");
const fn = (head) => (new RegExp(`${head}[\\s\\S]*?\\n\\}`).exec(src + adapter + seat + links))?.[0] ?? "";

// "Add to server" on an open book works with the refresh bridge off.
{
  const open = fn("async function shelveOpen\\(");
  ok("shelveOpen is found", open.length > 0);
  ok("shelveOpen reads the bridge first", open.includes("bytesGet(bookId)"));
  ok("shelveOpen falls back to the open document", open.includes("?? (await openBookBytes(bookId)"));
  ok("shelveOpen still refuses when neither holds bytes", open.includes("shelfNoBytes"));
  ok("the bytes it uploads are marked already fingerprinted", open.includes("{ verified: true }"));
  const cache = fn("async function cacheBytes\\(");
  ok("the bridge still stores nothing when its window is 0", cache.includes("!cacheWindowMs()) return"));
}

// A connect or a staging opens through the one checked open and leaves the handle verified.
{
  const checked = fn("async function openChecked\\(");
  ok("openChecked is found", checked.length > 0);
  ok("it refuses a file that fingerprints as another book", checked.includes("actualId !== bookId") && checked.includes("err.wrongBook = actualId"));
  ok("it refuses a form with no fields", checked.includes("bookIsForm(bookId)") && checked.includes("connectNotForm"));
  ok("it refuses the two-page-spread copy of a single-page book", checked.includes("bookIsSinglePage(bookId)") && checked.includes("connectSpreads"));
  ok("a refused file's document is released", /catch \(error\) \{\s*await releaseDoc\(doc\);\s*throw error;/.test(checked));
  ok("no importer site releases a document with doc.destroy, a silent no-op on a pdf.js proxy", !/\bdoc\??\.destroy\?\./.test(src + adapter));
  ok("it tags the document before any page is read", checked.indexOf("useTypography(doc, bookId)") > Math.max(checked.indexOf("readForm"), checked.indexOf("isSpreads(")));
  const ingest = fn("async function ingestBook\\(");
  const connect = fn("async function connectBytes\\(");
  ok("ingestBook opens through connectBytes, and that through openChecked", ingest.includes("await connectBytes(bookId, buffer, src, bookWires)") && connect.includes("await openChecked(bookId, buffer)"));
  ok("connectBytes keeps a registered handle and adopts the open document into it", connect.includes("held?.isBookHandle ? held : bookHandle(bookId, src, wires);") && connect.includes("handle.adopt("));
  ok("the session record's document is the handle", connect.includes("sessions().set(bookId, { doc: handle, title })"));
  ok("a book opened by hand reaches the handle with no path", src.includes("async function ingestBook(bookId, buffer, { silent = false, cache = null, src = null, save = true } = {})"));
}

// The character sheet's export reads the file when Export is pressed, never at join.
{
  const blank = readFileSync(new URL("../../scripts/character-sheet/pdf/blank.mjs", import.meta.url), "utf8");
  ok("the blank sheet is read through the importer's bookBytes on demand", blank.includes("importer.bookBytes?.(SHEET_BOOK)"));
}

// A citation clicked in a detached window reaches the handler.
{
  const listen = fn("function listenForCites\\(");
  ok("listenForCites is found", listen.length > 0);
  ok("it walks every page the client draws in", listen.includes("for (const page of clientPages())"));
  ok("it wires each page once", listen.includes("citeListening.has(page)) continue") && listen.includes("citeListening.add(page)"));
  ok("the guard is a WeakSet", links.includes("const citeListening = new WeakSet()"));
  ok("the listener is the capture-phase handler", listen.includes('page.addEventListener("click", onCiteClick, { capture: true })'));
  ok("it is wired at ready and as each detached window opens", /listenForCites\(\);\s*Hooks\.on\("openDetachedWindow", listenForCites\)/.test(stub));
  ok("the main page alone is never the listener's target", !(links + stub).includes('document.addEventListener("click", onCiteClick'));
  const cite = fn("function onCiteClick\\(");
  ok("the handler tells an element by closest, never instanceof", cite.length > 0 && !(cite + listen).includes("instanceof"));
}

// Forgetting books releases each open document's worker.
{
  const forget = fn("async function forgetBooks\\(");
  ok("forgetBooks is found", forget.length > 0);
  ok("it takes the open documents before clearing", forget.includes("[...sessionDocs]") && forget.indexOf("[...sessionDocs]") < forget.indexOf("sessionDocs.clear()"));
  const release = fn("async function releaseBook\\(");
  ok("it releases each one through the loading task", forget.includes("await releaseBook(bookId, doc)") && release.includes("await releaseDoc(doc)"));
  ok("a document that refuses to be released is a console warning", /catch \(error\) \{\s*console\.warn\(/.test(release.slice(release.indexOf("releaseDoc"))));
}

// Apply Stats names the monsters whose page no longer matches.
{
  const apply = fn("async function applyStats\\(");
  ok("applyStats is found", apply.length > 0);
  ok("a no-match is collected", /reason === "no-match"\) \{\s*noMatch\.push\(actor\.name\)/.test(apply));
  ok("the collected names are warned through the lang string", apply.includes("applyStatsNoMatch"));
  const lang = JSON.parse(readFileSync(new URL("../../lang/en.json", import.meta.url), "utf8"));
  ok("the lang string exists and takes the names", /\{names\}/.test(lang["ACKS-IMPORTER.ui.applyStatsNoMatch"] ?? ""));
}

// Reconnect all counts a book once.
{
  ok(
    "a book the folder opened and the waiting list holds is counted once",
    src.includes("const opened = new Set([...folderOpened, ...gained]).size;")
    && src.includes("for (const id of waiting) if (sessionDocs.has(id) && (await pdfHere(id))) gained.push(id);"),
  );
  // The count's arithmetic, on the shapes the bulk button produces.
  const count = (folderOpened, pending, open) => new Set([...folderOpened, ...pending.filter((id) => open.has(id))]).size;
  ok("a folder-opened pending book is one", count(["a"], ["a", "b"], new Set(["a"])) === 1);
  ok("a folder book with no record and a restored one are two", count(["a"], ["b"], new Set(["a", "b"])) === 2);
  ok("nothing opened is zero", count([], ["a"], new Set()) === 0);
}

console.log(`test-book-lifecycle: ${pass} checks passed`);
