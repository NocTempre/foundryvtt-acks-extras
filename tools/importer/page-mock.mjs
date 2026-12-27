// @ts-check
/** A PDF as the importer reads one through pdf.js: pages of invented text runs, for the suites that open no book. */

/** The size of an invented page, in points. */
const PAGE = { width: 612, height: 792 };

/** @typedef {{str: string, transform: number[], width: number, height: number, fontName: string}} Run */
/** @typedef {{fnArray: unknown[], argsArray: unknown[]}} Ops */

/**
 * A text run by its left edge and its distance from the page's top.
 * @param {string} str
 * @param {number} x
 * @param {number} top
 * @param {number} width
 * @param {number} height
 * @returns {Run}
 */
export const textRun = (str, x, top, width, height) => ({ str, transform: [1, 0, 0, 1, x, PAGE.height - top], width, height, fontName: "F1" });

/**
 * One page: its text runs, and the operators that paint it.
 * @param {Run[] | (() => Run[])} items  a function is asked at every read of the text
 * @param {Ops} [ops]
 */
export const bookPage = (items, ops = { fnArray: [], argsArray: [] }) => ({
  getViewport: () => ({ ...PAGE }),
  getTextContent: () => Promise.resolve().then(() => ({ items: typeof items === "function" ? items() : items })),
  getOperatorList: () => Promise.resolve(ops),
});

/**
 * A document of `numPages` pages.
 * @param {number} numPages
 * @param {(n: number) => unknown} pageOf  the page of a number, from 1
 */
export const bookDoc = (numPages, pageOf) => ({
  numPages,
  /** @param {number} n */
  getPage: (n) => Promise.resolve(pageOf(n)),
  destroy: () => Promise.resolve(),
});
