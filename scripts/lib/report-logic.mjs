// @ts-check
/**
 * The pure half of the problem report: the bounded list of this session's
 * errors, the scrub that takes a host, a world and a user's name out of their
 * text, and the report's plain text. Foundry-free; `error-recorder.mjs` fills
 * the list and `report-data.mjs` fills and copies the report. Its
 * labels are the client's own language.
 */

/** @typedef {{phase: string, message: string, stack: string, count: number}} ErrorEntry one error, with how often it came */
/** @typedef {{names: string[], worlds: string[]}} ScrubTerms the user names, and the world's id and title, to take out */
/** @typedef {{label: string, value: string | number | null | undefined}} ReportLine */
/** @typedef {{heading: string, lines: Array<ReportLine | string>}} ReportSection */

/** How many of the first errors are never dropped: the first failure usually causes the rest. */
const KEEP_FIRST = 10;
/** How many errors are held at once. */
const KEEP = 40;
const MESSAGE_LENGTH = 300;
const FRAMES = 6;

/**
 * An error list that keeps the first ten and the latest thirty, and counts a repeat on the entry it repeats.
 * @returns {{add: (phase: string, error: unknown) => void, entries: () => ErrorEntry[], dropped: () => number}}
 */
export function createErrorList() {
  /** @type {ErrorEntry[]} */
  const list = [];
  let dropped = 0;
  return {
    add(phase, error) {
      const { message, stack } = readError(error);
      const same = list.find((e) => e.message === message && e.stack === stack);
      if (same) {
        same.count += 1;
        return;
      }
      list.push({ phase, message, stack, count: 1 });
      if (list.length > KEEP) {
        list.splice(KEEP_FIRST, 1);
        dropped += 1;
      }
    },
    entries: () => list.map((e) => ({ ...e })),
    dropped: () => dropped,
  };
}

/**
 * What a thrown value says, and where it was thrown.
 * @param {unknown} error
 * @returns {{message: string, stack: string}}
 */
function readError(error) {
  const { name, message, stack } = /** @type {{name?: unknown, message?: unknown, stack?: unknown}} */ (error ?? {});
  if (typeof message !== "string") return { message: String(error), stack: "" };
  const frames = typeof stack === "string" ? stack.split("\n").filter((line) => /:\d+:\d+\)?\s*$/u.test(line)) : [];
  return { message: `${typeof name === "string" ? name : "Error"}: ${message}`, stack: frames.slice(0, FRAMES).join("\n") };
}

/**
 * Literal text as a pattern.
 * @param {string} text
 * @returns {string}
 */
const literal = (text) => text.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`);

/**
 * `text` with each of `terms` replaced where it stands as a whole word, the longest first. A term under three characters is left alone.
 * @param {string} text
 * @param {string[]} terms
 * @param {string} mark
 * @returns {string}
 */
function maskTerms(text, terms, mark) {
  const wanted = [...new Set(terms)].filter((t) => t.trim().length > 2).sort((a, b) => b.length - a.length);
  let out = text;
  for (const term of wanted) out = out.replaceAll(new RegExp(String.raw`(?<![\p{L}\p{N}_])${literal(term)}(?![\p{L}\p{N}_])`, "gu"), mark);
  return out;
}

/**
 * A URL as the report shows it: from `modules/`, `systems/`, `scripts/` or
 * `client/` on, with its line and column, or a mark where it names no code.
 * @param {string} url
 * @returns {string}
 */
function codePath(url) {
  const { path, at } = /\/(?<path>(?:modules|systems|scripts|client|common)\/[^\s#:?]*)(?:\?[^\s:]*)?(?<at>(?::\d+){0,2})$/u.exec(url)?.groups ?? {};
  return path === undefined ? "<address>" : `${path}${at}`;
}

/**
 * Error text without what identifies a table: addresses keep only a path to
 * code, a file path on a disk and an email address are dropped, and the world
 * and the users' names are masked.
 * @param {string} text
 * @param {ScrubTerms} terms
 * @returns {string}
 */
function scrub(text, { names, worlds }) {
  const plain = text
    .replaceAll(/\b(?:https?|wss?|file|blob):[^\s"'()<>]+/giu, codePath)
    .replaceAll(/\bworlds\/[^\s"')/]+/gu, "worlds/<world>")
    .replaceAll(/\b[A-Za-z]:\\[^\n"'<>|]*|(?<![\w.])\/(?:home|Users|root|mnt|srv|var|opt)\/[^\s"')]*/gu, "<path>")
    .replaceAll(/[\w+.-]+@[\w-]+\.[\w.-]+/gu, "<email>");
  return maskTerms(maskTerms(plain, worlds, "<world>"), names, "<user>");
}

/**
 * The errors as report lines, scrubbed.
 * @param {ErrorEntry[]} entries
 * @param {ScrubTerms} terms
 * @returns {string[]}
 */
export function errorLines(entries, terms) {
  return entries.flatMap((e, i) => {
    const said = scrub(e.message, terms).replaceAll(/\s+/gu, " ");
    const head = said.length > MESSAGE_LENGTH ? `${said.slice(0, MESSAGE_LENGTH)}…` : said;
    const frames = scrub(e.stack, terms).split("\n").map((line) => line.trim()).filter(Boolean);
    return [`${i + 1}. [${e.phase}] ${head}${e.count > 1 ? ` (${e.count} times)` : ""}`, ...frames.map((f) => `   ${f}`)];
  });
}

/**
 * The report's text: a title, then each section's lines. A line with no value is left out, and so is a section with no lines.
 * @param {string} title
 * @param {ReportSection[]} sections
 * @returns {string}
 */
export function renderReport(title, sections) {
  const blocks = sections.flatMap(({ heading, lines }) => {
    const said = lines.flatMap((line) => {
      if (typeof line === "string") return [line];
      return line.value === null || line.value === undefined || line.value === "" ? [] : [`${line.label}: ${line.value}`];
    });
    return said.length ? [[heading, ...said.map((s) => `  ${s}`)].join("\n")] : [];
  });
  return [title, ...blocks].join("\n\n");
}
