// @ts-check
/* global game, console, fromUuid */
/**
 * What pressing a page reference does, on every seat and with no importer: the
 * imported entry it names, or that page of the staged book.
 */
import { MODULE_ID } from "./constants.mjs";
import { CITE_CLASS, CITE_LINK_CLASS, REF_ENTRY_ATTR } from "./book-prose.mjs";
import { REGISTRY } from "./books.mjs";
import { parseCite } from "./cites.mjs";
import { clientPages } from "./client-pins.mjs";
import { importedAs } from "./imported-items.mjs";
import { notifyGuidance } from "./notify.mjs";
import { familyOf } from "./play-lookups.mjs";
import { shelfJournal, shelfPage } from "./shelf-records.mjs";
import { makeLoc } from "./util.mjs";

const UI_PREFIX = "ACKS-IMPORTER.ui";
const loc = makeLoc(UI_PREFIX);

/** @type {(key: string, data?: Record<string, unknown>) => string} a notice, led by the module id */
const say = (key, data) => `${MODULE_ID} | ${loc(key, data)}`;

/** @type {(bookId: string) => string} */
const bookLabel = (bookId) => /** @type {Record<string, {label: string}>} */ (REGISTRY)[bookId]?.label ?? bookId;

/** @type {(notice: string) => unknown} shows a Judge where a missing book is added */
let bringIn = (notice) => notifyGuidance("warn", notice);

/**
 * What a Judge is shown when a page of a book the world has no copy of is pressed.
 * @param {(notice: string) => unknown} ask
 */
export function onMissingBook(ask) {
  bringIn = ask;
}

/**
 * The document an entry was imported as. The family list is asked for only
 * where no document carries the entry's own id.
 * @param {string} entry
 * @returns {Promise<string | null>}
 */
async function importedUuid(entry) {
  const own = importedAs([entry]).get(entry)?.uuid;
  if (own) return own;
  const folded = await familyOf(entry);
  return folded ? importedAs([folded.family]).get(folded.family)?.uuid ?? null : null;
}

/**
 * Open the shelved copy of a book at one PDF page — what a citation does when
 * it is pressed.
 *
 * The shelf journal's PDF page is rendered by core's own sheet. A viewer not
 * yet loaded is opened by pressing that page's own Load PDF button, so core
 * builds the frame, and this puts the page fragment on it; a viewer already
 * open turns by its hash. A book not on the shelf, or one this user may not
 * observe, is refused with a notice.
 *
 * @param {unknown} bookId register book id ("rr")
 * @param {unknown} pdfPage 1-based PDF page — the register's page, not the printed folio
 * @returns {Promise<boolean>} whether a viewer was opened at the page
 */
export async function openBookPage(bookId, pdfPage) {
  const label = bookLabel(String(bookId));
  const journal = shelfJournal(bookId);
  const page = shelfPage(journal);
  if (!page?.src) {
    if (game.user.isGM) bringIn(say("citeNoBook", { book: label }));
    else notifyGuidance("warn", say("citeNoBook", { book: label }));
    return false;
  }
  if (!page.testUserPermission(game.user, "OBSERVER")) {
    notifyGuidance("warn", say("citeNoAccess", { book: label }));
    return false;
  }
  const n = Math.max(1, Math.trunc(Number(pdfPage) || 1));
  const sheet = /** @type {{rendered: boolean, element?: HTMLElement, goToPage?: (id: string | null) => Promise<unknown>, render: (options: object) => Promise<unknown>} | null | undefined} */ (/** @type {unknown} */ (journal?.sheet));
  if (!sheet) return false;
  // A viewer already open turns to the page; a closed one opens on it.
  if (sheet.rendered && typeof sheet.goToPage === "function") await sheet.goToPage(page.id);
  else await sheet.render({ force: true, pageId: page.id });
  const view = sheet.element?.querySelector(`.journal-entry-page[data-page-id="${page.id}"]`);
  let frame = view?.querySelector("iframe");
  if (frame) {
    try {
      /** @type {Window} */ (frame.contentWindow).location.hash = `page=${n}`;
      return true;
    } catch {
      // A frame whose document this window cannot reach falls through and is turned by its URL.
    }
  } else {
    const press = /** @type {HTMLElement | null | undefined} */ (view?.querySelector('.load-pdf [data-action="loadPDF"]'));
    if (!view || !press) return false;
    // Never await between the press and the src below: core's frame has not
    // committed its first navigation yet, so setting src replaces it.
    press.click();
    frame = view.querySelector("iframe");
    if (!frame) return false;
  }
  frame.src = `${frame.src.replace(/#.*$/u, "")}#page=${n}`;
  return true;
}

/**
 * The book and PDF page a citation element names: a link carries its own
 * target; a plain reference names the book and folio only, which `parseCite`
 * turns back into a page.
 * @param {HTMLElement} el
 */
function citeTarget(el) {
  const book = el.dataset["book"];
  const page = Number(el.dataset["page"]);
  if (book && Number.isInteger(page) && page > 0) return { book, page };
  return parseCite(el.textContent);
}

/**
 * Opens what a reference stands for: the entry it names (`REF_ENTRY_ATTR`),
 * where that is imported and this seat may see it, else the page itself.
 * @param {string | null} entry
 * @param {{book: string, page: number}} target
 * @returns {Promise<unknown>}
 */
async function openReference(entry, { book, page }) {
  const uuid = entry ? await importedUuid(entry) : null;
  const doc = uuid ? /** @type {Actor | Item | RollTable | null} */ (await fromUuid(/** @type {never} */ (uuid))) : null;
  if (doc?.visible) return /** @type {{render: (options: object) => unknown} | null} */ (/** @type {unknown} */ (doc.sheet))?.render({ force: true });
  return openBookPage(book, page);
}

/**
 * Opens the cited page for every citation this module wrote. One listener on
 * each page of the client (`listenForCites`), because the references live in sheets, journal pages and chat
 * cards this module does not render; in the capture phase, so core's own
 * `a[href]` listener never sees the click. A reference naming no shelvable
 * book, or one inside an open editor, is left alone.
 * See docs/importer/DECISIONS.md, "A citation click runs before core's hyperlink handler (2026-09-11)".
 * @param {Event} event
 */
function onCiteClick(event) {
  const el = /** @type {HTMLElement | null | undefined} */ (/** @type {Element | null} */ (event.target)?.closest(`a.${CITE_LINK_CLASS}, p.${CITE_CLASS}`));
  if (!el || el.closest(".editor-content.ProseMirror")) return;
  const target = citeTarget(el);
  if (!target) return;
  event.preventDefault();
  event.stopPropagation();
  openReference(el.getAttribute(REF_ENTRY_ATTR), target).catch((/** @type {unknown} */ error) => {
    console.error(`${MODULE_ID} | could not open the cited page`, error);
  });
}

/** Each page already carrying the citation listener. */
const citeListening = new WeakSet();

/**
 * Puts the citation listener on every page this client draws in. A detached
 * browser window is a document of its own, so a listener on the main page
 * never sees a click inside it; each page is wired once, when it opens.
 */
export function listenForCites() {
  for (const page of clientPages()) {
    if (citeListening.has(page)) continue;
    citeListening.add(page);
    page.addEventListener("click", onCiteClick, { capture: true });
  }
}
