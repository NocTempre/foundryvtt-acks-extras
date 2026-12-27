// @ts-check
/**
 * Every page reference a window or a chat card of this module shows is a link
 * to that page of the reader's own PDF. One named in the text becomes the link
 * where it stands. A tooltip cannot be pressed, so one named there leaves it for
 * the line of pages under the group the figure stands in, whose links say what
 * each explains. Only the module's own citations are read: a page that stands
 * inside one of its language strings, and one a template shows from a stored
 * reference, which its element repeats in `data-cited`. The strings themselves
 * are never changed, since what is built from them is saved and compared. The
 * press is `onCiteClick`'s (module.mjs).
 */
import { CITED_JOIN } from "../lib/tables.mjs";
import { elementOf, el } from "../lib/util.mjs";
import { isModuleWindow } from "../lib/window-resize.mjs";
import { isMarked, markedRefs, markOwn, ownPages, withoutRefs } from "./page-refs.mjs";
import { CITE_CLASS, CITE_LINK_CLASS } from "./prose.mjs";

/** @typedef {import("./page-refs.mjs").PageRef} PageRef */

/** `NodeFilter.SHOW_TEXT`. */
const SHOW_TEXT = 4;

/** The line of pages under a group. */
const LINE_CLASS = "acks-extras-pages";

/** What a user writes in, prose a document holds (`data-prose`), and what is already a link: its words stay as they are. */
const WRITTEN = `a, input, textarea, select, code-mirror, prose-mirror, .editor-content, [contenteditable="true"], [data-prose], .${CITE_CLASS}, .${LINE_CLASS}`;

/** A control whose words cannot hold a link of their own. */
const PRESSED = "button, [role='button'], summary";

/** The groups a figure can stand in, the nearest of which carries its line of pages. */
const GROUP = "fieldset, details, article, section, table, .acks-extras-frame__group, .acks-extras-frame__stack, .acks-extras-frame__prose-body, .acks-extras-domain-sheet__block, [class*='__fields'], .acks-extras-item-sheet__group, .acks-extras-item-sheet__stack, .tab, .dialog-content, .standard-form, [data-application-part], .acks-chat, .card-content, .message-content, .window-content";

/** The row of a framed sheet's portrait and rails, which stands over the tabs: its line stands under the description, on that tab. */
const ART_ROW = ".acks-extras-frame__art-row";
const ART_WORDS = ":is(.acks-extras-frame__prose-body, .acks-extras-item-sheet__prose-body)";

/** @type {WeakMap<Element, {refs: PageRef[], tip: string}>} the pages of a figure of that row, for a description drawn after it */
const artPages = new WeakMap();

/** The attributes a tooltip's words stand in. */
const TIPS = ["data-tooltip", "data-tooltip-text", "aria-label"];
const TIPPED = TIPS.map((name) => `[${name}]`).join(", ");

/** The pages a figure's tooltip named, kept on the figure. */
const PAGES = "data-pages";

/** The longest name a link gives of a figure it explains. */
const NAME_LENGTH = 40;

/** The stored references an element shows, as a template says them, a `CITED_JOIN` between two. */
const CITED = "data-cited";

/** @type {(element: Element) => string[]} */
const citedBy = (element) => element.getAttribute(CITED)?.split(CITED_JOIN) ?? [];

/** @type {import("./page-refs.mjs").OwnPages} where the module's strings name a page, read once the links are hooked up */
let own = { written: new Map(), slots: [] };

/** @type {(book: string) => boolean} whether this seat can open a book, or bring it in */
let reaches = (book) => book === "";

/**
 * @param {PageRef} ref
 * @returns {HTMLElement} the link, or plain words for a seat with no PDF to open
 */
function linkOf({ book, page, label }) {
  if (!reaches(book)) return el("span", "", label);
  const link = el("a", CITE_LINK_CLASS, label);
  link.setAttribute("href", "#");
  Object.assign(link.dataset, { book, page: String(page) });
  return link;
}

/**
 * @param {Element} from
 * @returns {Element | null} the element a figure's line of pages goes at the end of
 */
function groupOf(from) {
  const row = from.closest(ART_ROW);
  if (row) return row.closest(".window-content")?.querySelector(ART_WORDS) ?? null;
  const group = from.closest(GROUP);
  // A table takes no line inside it, so its own group does.
  return group?.matches("table") ? group.parentElement && groupOf(group.parentElement) : group;
}

/**
 * @param {Element} figure
 * @param {string} tip its tooltip without the pages
 * @returns {string} what a link calls the figure it explains
 */
function nameOf(figure, tip) {
  // A picker's text is its options, and a bare figure names nothing.
  const words = /** @type {Element} */ (figure.cloneNode(true));
  if (words.matches("select, textarea")) words.replaceChildren();
  for (const field of words.querySelectorAll("select, textarea")) field.remove();
  const said = words.textContent.trim() || (figure.getAttribute("aria-label") ?? "");
  const name = (/\p{L}{2}/u.test(said) ? said : tip).replaceAll(/\s+/gu, " ");
  return name.length > NAME_LENGTH ? `${name.slice(0, NAME_LENGTH - 1).trimEnd()}…` : name;
}

/**
 * Put references on the line of pages of a figure's group, each page once.
 * @param {Element} figure
 * @param {PageRef[]} refs
 * @param {string} tip
 */
function addToLine(figure, refs, tip) {
  const group = groupOf(figure);
  if (!group) return;
  let line = group.querySelector(`:scope > .${LINE_CLASS}`);
  if (!line) {
    line = el("p", LINE_CLASS);
    line.setAttribute("data-page-links", "");
    const mark = el("i", "fa-solid fa-book-bookmark");
    mark.setAttribute("aria-hidden", "true");
    line.append(mark);
    group.insertBefore(line, group.querySelector(":scope > :is(footer, .form-footer)"));
  }
  const name = nameOf(figure, tip);
  for (const ref of refs) {
    let link = [...line.children].find((each) => each.textContent === ref.name);
    if (!link) {
      link = linkOf({ ...ref, label: ref.name });
      const later = [...line.children].find((each) => each.getAttribute("data-book") === ref.book && Number(each.getAttribute("data-page")) > ref.page);
      line.insertBefore(link, later ?? null);
    }
    const named = link.getAttribute("data-tooltip-text")?.split(" · ") ?? [];
    if (name && !named.includes(name)) link.setAttribute("data-tooltip-text", [...named, name].join(" · "));
  }
}

/** @param {Element} figure an element with a tooltip, whose pages go on its group's line */
function readTips(figure) {
  if (figure.closest(`[data-prose], .${LINE_CLASS}, .${CITE_LINK_CLASS}`)) return;
  /** @type {Map<string, PageRef>} */
  const refs = new Map();
  let tip = "";
  for (const name of TIPS) {
    const raw = figure.getAttribute(name);
    if (!raw) continue;
    const said = markOwn(game.i18n.has(raw) ? game.i18n.localize(raw) : raw, own, citedBy(figure));
    if (!isMarked(said)) continue;
    const found = markedRefs(said);
    tip = withoutRefs(said);
    for (const ref of found.refs) refs.set(`${ref.book} ${ref.page}`, ref);
    if (tip || name === "aria-label") figure.setAttribute(name, tip || found.words);
    else figure.removeAttribute(name);
  }
  if (refs.size === 0) return;
  figure.setAttribute(PAGES, [...refs.values()].map((ref) => ref.name).join("; "));
  if (figure.closest(ART_ROW)) artPages.set(figure, { refs: [...refs.values()], tip });
  addToLine(figure, [...refs.values()], tip);
}

/** @param {Text} node words on the surface, whose pages become links where they stand */
function readText(node) {
  const parent = node.parentElement;
  if (!parent || !/\d/u.test(node.data) || parent.closest(WRITTEN)) return;
  const said = markOwn(node.data, own, citedBy(parent));
  if (!isMarked(said)) return;
  const { words, refs } = markedRefs(said);
  const pressed = parent.closest(PRESSED);
  if (pressed && refs.length > 0) {
    const bare = withoutRefs(said);
    addToLine(pressed, refs, bare);
    node.data = bare || words;
    return;
  }
  node.data = words;
  for (const ref of refs.toReversed()) {
    node.splitText(ref.end);
    node.splitText(ref.start).replaceWith(linkOf(ref));
  }
}

/** @param {Node} root what was drawn: its words and its tooltips are gone over once */
function linkPages(root) {
  if (root.nodeType === Node.TEXT_NODE) {
    readText(/** @type {Text} */ (root));
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  const element = /** @type {Element} */ (root);
  const walker = element.ownerDocument.createTreeWalker(element, SHOW_TEXT);
  /** @type {Text[]} */
  const texts = [];
  while (walker.nextNode()) texts.push(/** @type {Text} */ (walker.currentNode));
  for (const text of texts) readText(text);
  if (element.matches(TIPPED)) readTips(element);
  for (const figure of element.querySelectorAll(TIPPED)) readTips(figure);
  if (!element.matches(ART_WORDS) && !element.querySelector(ART_WORDS)) return;
  for (const figure of element.closest(".window-content")?.querySelectorAll(`${ART_ROW} [${PAGES}]`) ?? []) {
    const held = artPages.get(figure);
    if (held) addToLine(figure, held.refs, held.tip);
  }
}

/** @type {WeakSet<Element>} the windows whose later changes are followed */
const followed = new WeakSet();

/**
 * Link a window's pages now and whenever a part of it is drawn again.
 * @param {foundry.applications.api.ApplicationV2.Any} app
 */
function followWindow(app) {
  const root = app.element;
  if (!isModuleWindow(app) || !app.hasFrame || followed.has(root)) return;
  const content = root.querySelector(".window-content");
  if (!content) return;
  followed.add(root);
  const watch = { subtree: true, childList: true, attributes: true, attributeFilter: TIPS };
  const observer = new MutationObserver((changes) => {
    for (const { type, target, addedNodes } of changes) {
      if (type === "attributes") readTips(/** @type {Element} */ (target));
      else for (const node of addedNodes) if (node.isConnected) linkPages(node);
    }
    // What this pass wrote holds no page left to link.
    observer.takeRecords();
  });
  linkPages(content);
  observer.observe(content, watch);
}

/** @param {Element | null} html a chat message as it is drawn */
function linkCard(html) {
  const content = html?.querySelector(".message-content");
  if (content?.querySelector("[class*='acks']")) linkPages(content);
}

/**
 * @param {unknown} strings
 * @returns {string[]} every string of a language file, its groups included
 */
const stringsOf = (strings) => (typeof strings === "string" ? [strings] : Object.values(strings ?? {}).flatMap(stringsOf));

/** @returns {string[]} the module's own strings, in the reader's language and in the one it falls back to */
function ownStrings() {
  const { translations, _fallback } = /** @type {{translations: Record<string, unknown>, _fallback: Record<string, unknown>}} */ (/** @type {unknown} */ (game.i18n));
  // ratchet-ok: a language key, never page text
  return [translations, _fallback].flatMap((words) => Object.entries(words).flatMap(([key, value]) => (key.startsWith("ACKS-") ? stringsOf(value) : [])));
}

/**
 * Hook the links up, and go over what was drawn before this.
 * @param {(book: string) => boolean} canReach whether this seat can open a book's PDF, or bring it in
 */
export function installPageLinks(canReach) {
  reaches = canReach;
  own = ownPages(new Set(ownStrings()));
  Hooks.on("renderApplicationV2", followWindow);
  Hooks.on("renderChatMessageHTML", (_message, html) => {
    linkCard(elementOf(html));
  });
  for (const app of foundry.applications.instances.values()) {
    if (app.rendered) followWindow(app);
  }
  for (const card of document.querySelectorAll(".chat-message[data-message-id]")) linkCard(card);
}
