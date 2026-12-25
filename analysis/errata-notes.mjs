// @ts-check
/**
 * A place where a book is misprinted or disagrees with itself is an entry in
 * `docs/importer/ERRATA.md`, a typo a line of its Typo section. A paragraph of a document, or a comment, that says
 * so of a page names the entry's id beside it. The default export is
 * markdownlint's rule and `errataNamed` ESLint's.
 *
 * It knows the wordings below and no others: a note that says it in another
 * way passes. Not read: the errata file itself, the changelog and its
 * fragments, which speak to a reader who has no entry ids.
 */
import fs from "node:fs";
import path from "node:path";
import { commentRule, documentRule } from "./pointers.mjs";

const UNREAD = /(?:^|\/)(?:CHANGELOG[^/]*|ERRATA)\.md$|(?:^|\/)changelog\.d\//u;
/** A document's paragraph, list item or table row. */
const PARAGRAPH = /(?:(?!\n\s*(?:\n|[-*|] |\d+\. ))[\s\S])+/gu;
const PAGE = /\b(?:AX\d|B[Tt]A|CAT|DTC|HFH|JJ|LE|MM|RR|TT) (?:pp?\. ?)?\d/u;
/** What says a book is at odds with itself, on any page. */
const PLAIN = [
  /\b(?:book|page|print) misspells\b|\b(?:book|page|print)(?:'s|’s|ed) typos?\b/iu,
  /\b(?:book|example|page|sentence|table)\b[^.;:]{1,40}\b(?:contradict|disagree)(?:ing|s)?(?: with)? (?:its|itself)\b/iu,
  /\b(?:figures?|totals?) (?:contradict|disagree)(?:ing|s)? with its\b/iu,
];
/** What says it once a page is named beside it. */
const OF_A_PAGE = [
  /(?<!\bnot? (?:a )?)\bmisprint/iu,
  /\bprinting error|(?<!\bassuming a )\btypos?\b|\bmisnumber|(?<!\blooks )\bmisspel[lt]/iu,
  /\d (?:give|name|print|state) different\b/u,
  /\bexamples?\b[^.;]{1,60}\b(?:contradicts?|differs?|disagrees?|does not(?=[.,;)]))/iu,
  /\b(?:book|pages?|sentence|tables?)\b[^.;:]{1,40}\b(?:clash(?:es)?|contradicts?|disagrees?)\b/iu,
  /\bdiffer between its\b|\btwo differ\b/iu,
];

const ENTRIES = new Set([...fs.readFileSync(path.join(import.meta.dirname, "../docs/importer/ERRATA.md"), "utf8").matchAll(/^(?:## (?=\S+$)|- \*\*(?=\S+:\*\*))(?<id>[a-z\d]+(?:-[a-z\d]+)+)/gmu)].map((match) => match.groups?.["id"] ?? ""));

/**
 * What is wrong with one note: it tells of an erratum and names no entry. With
 * no page beside it, naming the errata file is enough.
 *
 * @param {string} note
 * @param {number} at where it stands in its text
 * @returns {{ at: number, message: string }[]}
 */
function unnamed(note, at) {
  // A line's break and a comment's mark can part the words of a phrase.
  const line = note.replaceAll(/[\s*/]+/gu, " ");
  const paged = PAGE.test(line);
  const told = [...PLAIN, ...(paged ? OF_A_PAGE : [])].some((wording) => wording.test(line));
  const named = (!paged && note.includes("ERRATA.md")) || (note.match(/[a-z\d]+(?:-[a-z\d]+)+/gu) ?? []).some((word) => ENTRIES.has(word));
  return told && !named ? [{ at, message: "This says a book is misprinted, has a typo or disagrees with itself. Name its entry in docs/importer/ERRATA.md, and write the entry if there is none" }] : [];
}

export default documentRule({
  name: "errata-named",
  description: "A note of a book's error names its errata entry",
  unread: UNREAD,
  find: (text) => [...text.matchAll(PARAGRAPH)].flatMap(({ 0: note, index }) => unnamed(note, index + note.search(/\S/u))),
});

export const errataNamed = commentRule((text) => unnamed(text, 0));
