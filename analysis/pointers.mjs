// @ts-check
/**
 * A pointer reaches what it names: a repository path written in a document or a
 * comment is a file that is there, and a section quoted after a document's path
 * is a heading or a bold lead in it. The default export is markdownlint's rule
 * and `pointerResolves` ESLint's; both read the one list `broken` gives.
 *
 * Not read: a history (DECISIONS, a changelog, a rolled log), which names what
 * was there when it was written, and a ROADMAP or a `wip/` plan, which names
 * what is not built. A path that stands for any file is written with a
 * placeholder (`<name>`, `*`) and passes.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const UNREAD = /(?:^|\/)(?:DECISIONS|CHANGELOG|ROADMAP)[^/]*\.md$|\/wip\//u;
/** A path from the root into a folder that is tracked, by a kind of file that is written by hand. */
const PATH = /(?<![\w/.<>*~$}-])(?:\.\w+|analysis|docs|scripts|styles|templates|tools)\/[\w./<>*{},-]*\.(?<kind>[a-z]+)(?![\w*])/gu;
const FOLDERS = /^(?:\.claude|\.github|\.githooks|[a-z]+)\//u;
const KINDS = new Set(["css", "hbs", "json", "jsonc", "jsonl", "md", "mjs", "py", "yml"]);
const PLACEHOLDER = /[<>*{}]|(?:^|\/)(?:foo|x)[-.]/u;
/** What stands between a document's path and the section quoted from it. A comment's wrapped line opens with a mark. */
const SECTION = /^`?,[\s*/]+"(?<title>[^"]{3,120})"/u;

/** @type {Map<string, string>} every title read so far, by its document */
const titles = new Map();

/**
 * Text with its marks, its wrapping and an entry's date taken out, for one title to be found in another.
 *
 * @param {string} text
 */
const plain = (text) => text.replaceAll(/[`*_]|\n\s*(?:\/\/|\*)?/gu, " ").replaceAll(/\s+/gu, " ").replace(/^\d{4}-\d{2}-\d{2} — | \(\d{4}-\d{2}-\d{2}\)$/u, "").replace(/[.\s]+$/u, "").trim().toLowerCase();

/**
 * A document's headings and bold leads, as one text. A decision log's are its
 * rolled volumes' too, since a roll moves an entry and not its pointers.
 *
 * @param {string} file
 */
function titlesOf(file) {
  const known = titles.get(file);
  if (known !== undefined) return known;
  const folder = path.join(ROOT, path.dirname(file));
  const volumes = file.endsWith("/DECISIONS.md") ? fs.readdirSync(folder).filter((name) => name.startsWith("DECISIONS-through-")).map((name) => path.join(folder, name)) : [];
  const text = [path.join(ROOT, file), ...volumes].map((volume) => fs.readFileSync(volume, "utf8")).join("\n");
  const found = [...text.matchAll(/^#+ (?<title>.+)$|(?<![^\s(])\*\*(?=\S)(?<lead>[^*]+)\*\*/gmu)].map((match) => plain(match.groups?.["title"] ?? match.groups?.["lead"] ?? "")).join("\n");
  titles.set(file, found);
  return found;
}

/**
 * The pointers in a text that reach nothing.
 *
 * @param {string} text
 * @returns {{ at: number, message: string }[]} each by its offset
 */
function broken(text) {
  const found = [];
  for (const match of text.matchAll(PATH)) {
    const [file] = match;
    if (PLACEHOLDER.test(file) || !FOLDERS.test(file) || !KINDS.has(match.groups?.["kind"] ?? "")) continue;
    if (!fs.existsSync(path.join(ROOT, file))) {
      found.push({ at: match.index, message: `${file} is not there` });
      continue;
    }
    const title = file.endsWith(".md") ? SECTION.exec(text.slice(match.index + file.length))?.groups?.["title"] : undefined;
    if (title !== undefined && !titlesOf(file).includes(plain(title))) found.push({ at: match.index, message: `${file} has no heading or bold lead "${title.replaceAll(/\s*\n[\s*/]*/gu, " ")}"` });
  }
  return found;
}

/** @typedef {(text: string) => { at: number, message: string }[]} Find What is wrong in a text, each by its offset. */

/**
 * markdownlint's rule for what `find` says of a whole document.
 *
 * @param {{ name: string, description: string, unread: RegExp, find: Find }} rule `unread` matches the files it passes over
 * @returns {import("markdownlint").Rule}
 */
export const documentRule = ({ name: rule, description, unread, find }) => ({
  names: [rule],
  description,
  tags: ["links"],
  parser: "none",
  function: ({ frontMatterLines, lines, name }, onError) => {
    if (unread.test(name.replaceAll("\\", "/"))) return;
    // A finding can span lines, so the text is read whole and the line counted back.
    const text = [...frontMatterLines, ...lines].join("\n");
    for (const { at, message } of find(text)) onError({ lineNumber: Math.max(1, text.slice(0, at).split("\n").length - frontMatterLines.length), detail: message });
  },
});

/**
 * ESLint's rule for what `find` says of a comment. Line comments that follow one another are one text.
 *
 * @param {Find} find
 * @returns {import("eslint").Rule.RuleModule}
 */
export const commentRule = (find) => ({
  meta: { type: "problem", schema: [] },
  create: ({ report, sourceCode }) => ({
    Program: () => {
      /** @type {{ from: number, to: number, line: boolean }[]} */
      const texts = [];
      for (const { range: [from, to] = [0, 0], type } of sourceCode.getAllComments()) {
        const line = type === "Line";
        const last = texts.at(-1);
        if (last?.line && line && /^\s*$/u.test(sourceCode.text.slice(last.to, from))) last.to = to;
        else texts.push({ from, to, line });
      }
      for (const { from, to } of texts) {
        for (const { at, message } of find(sourceCode.text.slice(from, to))) {
          const start = sourceCode.getLocFromIndex(from + at);
          report({ loc: { start, end: start }, message });
        }
      }
    },
  }),
});

export default documentRule({ name: "pointer-resolves", description: "A path or a section a document names is there", unread: UNREAD, find: broken });

export const pointerResolves = commentRule(broken);
