// @ts-check
/** html-validate's `acks/above-tabs` rule (`html-validate.config.mjs`): what may stand over a window's tabs. */
import { Rule } from "html-validate";

/** The heads over a window's tabs. */
const HEADS = /\/(?:lib\/window-head|domains\/domain-band|equipment\/item-sheet\/band|formation\/formation-band|formation\/sludge-scene)\.hbs$/u;
/** What else stays in view: the figures used in play, and `lib/frame/band`, whose chips are the Follower Card's, which has no tabs. */
const PLAY = /\/(?:lib\/frame\/band|character-sheet\/art|formation\/formation-frame|screen\/bar)\.hbs$/u;

/**
 * Whether a template may be drawn before a window's tabs (`eslint.tree.config.mjs`).
 * @param {string} template
 */
export const overTabs = (template) => HEADS.test(template) || PLAY.test(template);

/** The fields a name is typed in, and the presses that change the picture. */
const NAMED = new Set(["name", "system.title"]);
const PICTURE = new Set(["editHeraldry", "editImage"]);

/**
 * Refuses anything but the picture and the name over a window's tabs: a line, a list, a press, a field or a tag belongs
 * to the tab it is about. It reads a template named as a head, and the header of one that draws its tabs itself.
 */
export class AboveTabs extends Rule {
  setup() {
    this.on("dom:ready", ({ document }) => {
      const heads = HEADS.test(document.querySelector("*")?.location.filename ?? "") ? [document] : document.querySelectorAll("header").filter((head) => !head.closest("[data-tab]") && document.querySelector('[data-tab][data-group="primary"]'));
      for (const head of heads) {
        for (const node of head.querySelectorAll("p, ul, ol, dl, table, select, textarea, input, button, a, small, strong")) {
          if (NAMED.has(node.getAttributeValue("name") ?? "") || /__(?:name|switch)\b/u.test(node.getAttributeValue("class") ?? "")) continue;
          // A press that is the picture itself.
          if (PICTURE.has(node.getAttributeValue("data-action") ?? "") || node.querySelector("img")) continue;
          this.report({ node, message: "stands over the tabs, where only the picture and the name do: move it onto the tab it belongs to" });
        }
      }
    });
  }
}
