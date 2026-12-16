// @ts-check
/**
 * A Handlebars template as the HTML its published linters can read. It judges
 * nothing: html-validate and Biome do, over what it answers.
 */

/** Stands for one character the template computes. It is a private-use character, so no template writes it. */
export const BLANK = "";

const TAG = /\{\{!--[\s\S]*?--\}\}|\{\{\{[\s\S]*?\}\}\}|\{\{[\s\S]*?\}\}/gu;
/** A block's opening, middle and close, a comment and a partial: none prints a value where it stands. */
const SILENT = /^\{\{~?\s*(?:[!#/>^]|else\b)/u;

/**
 * The template with each Handlebars tag replaced, character for character and
 * its line ends kept: a tag that prints a value by `BLANK`, any other by spaces.
 * Both branches of a condition stay.
 *
 * @param {string} template
 */
export function toHtml(template) {
  return template.replaceAll(TAG, (tag) => tag.replaceAll(/[^\r\n]/gu, SILENT.test(tag) ? " " : BLANK));
}
