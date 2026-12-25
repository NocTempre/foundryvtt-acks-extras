// @ts-check
/** html-validate's `acks/one-head` rule (`html-validate.config.mjs`): a window has one header, the title bar. */
import { Rule } from "html-validate";

/** Prompts whose `name` field names another thing than the window: the group to make, the status in the row. */
const NAMES_ANOTHER = /\/(?:monsters\/group-generator-where|lib\/status-palette-edit)\.hbs$/u;

/**
 * Refuses a second header under a window's title bar: the name and the picture stand in the bar itself, drawn once by a
 * `acks-extras-window-head`. `windowMeasure` (`tools/e2e/shot.mjs`) finds a heading that repeats the bar's words.
 */
export class OneHead extends Rule {
  setup() {
    this.on("dom:ready", ({ document }) => {
      const file = document.querySelector("*")?.location.filename ?? "";
      const [, ...more] = document.querySelectorAll(".acks-extras-window-head");
      const names = NAMES_ANOTHER.test(file) ? [] : document.querySelectorAll('input[name="name"]');
      const titled = document.querySelectorAll("header").filter((head) => !head.closest("[data-tab], section, article, aside, li") && head.querySelector("h1, h2"));
      for (const node of [...more, ...[...names, ...titled].filter((each) => !each.closest(".acks-extras-window-head"))]) {
        this.report({ node, message: "is a second header: the picture and the name stand in the title bar, drawn by templates/lib/window-head.hbs" });
      }
    });
  }
}
