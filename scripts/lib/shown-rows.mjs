// @ts-check
/**
 * A list beside the one row it shows, for a sheet whose rows are each too long to stand in a column.
 * Every row stays in the form and the others are hidden: a submit writes a list whole, so a row left out of
 * the DOM would be dropped. The template draws `lib/row-list.hbs` and marks each row's page `data-row-page`.
 */

/**
 * @param {string | null | undefined} caption
 * @param {number} at
 * @returns {string} the caption, or the row's number where it has none
 */
function named(caption, at) {
  return caption === undefined || caption === null || caption === "" ? `#${at + 1}` : caption;
}

/** @typedef {{index: number, count: number}} Shown */

/** The row each list of one sheet shows, kept while the sheet object lives. */
export class ShownRows {
  /** @type {Map<string, Shown>} */
  #shown = new Map();

  /**
   * Mark each row with whether it is shown and with its caption, a blank one standing as its number. A row just added is the one shown.
   * @template {object} T
   * @param {string} list
   * @param {T[]} rows
   * @param {(row: T) => string | null | undefined} caption
   * @returns {(T & {shown: boolean, caption: string})[]}
   */
  mark(list, rows, caption) {
    const was = this.#shown.get(list);
    const grown = was !== undefined && rows.length > was.count;
    const index = Math.max(0, grown ? rows.length - 1 : Math.min(was?.index ?? 0, rows.length - 1));
    this.#shown.set(list, { index, count: rows.length });
    return rows.map((row, at) => ({ ...row, shown: at === index, caption: named(caption(row), at) }));
  }

  /**
   * Show the row a press names and hide the others, with no redraw.
   * @param {HTMLElement} root the sheet's element
   * @param {HTMLElement} target the pressed row of the list
   */
  show(root, target) {
    const list = target.dataset["listOf"] ?? "";
    const index = Number(target.dataset["index"]);
    const was = this.#shown.get(list);
    if (!was) return;
    this.#shown.set(list, { ...was, index });
    /** @type {NodeListOf<HTMLElement>} */
    const pages = root.querySelectorAll(`[data-row-page="${list}"]`);
    for (const page of pages) page.hidden = Number(page.dataset["index"]) !== index;
    /** @type {NodeListOf<HTMLElement>} */
    const rows = root.querySelectorAll(`[data-list-of="${list}"]`);
    for (const row of rows) {
      const on = Number(row.dataset["index"]) === index;
      row.classList.toggle("is-on", on);
      row.setAttribute("aria-current", String(on));
    }
  }
}
