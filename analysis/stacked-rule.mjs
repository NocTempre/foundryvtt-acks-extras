// @ts-check
/** html-validate's `acks/stacked` rule (`html-validate.config.mjs`): how many subjects one page may stack. */
import { Rule } from "html-validate";

/** The most subjects one page may hold: a page with more is split into tabs, or into groups of tabs. */
const SUBJECTS = 3;

/**
 * Refuses a page that stacks more subjects than `SUBJECTS`. A subject is what a heading, a legend or a summary opens; it
 * belongs to the tab around it, or to the template where no tab is. The tab is found by its `data-tab` as well, since a
 * class attribute with an expression in it is not read. A subject drawn by a partial counts in the partial alone.
 */
export class Stacked extends Rule {
  setup() {
    this.on("dom:ready", ({ document }) => {
      /** @type {Map<import("html-validate").HtmlElement | null, import("html-validate").HtmlElement[]>} */
      const pages = new Map();
      for (const head of document.querySelectorAll("h1, h2, h3, h4, h5, h6, legend, summary")) {
        const page = head.closest(".tab, [data-tab]");
        pages.set(page, [...(pages.get(page) ?? []), head]);
      }
      for (const [page, heads] of pages) {
        if (heads.length > SUBJECTS) this.report({ node: page ?? heads[SUBJECTS] ?? null, message: `stacks ${heads.length} subjects on one page: more than ${SUBJECTS} are split into tabs` });
      }
    });
  }
}
