// @ts-check
/**
 * Every `fa-` name written in the source is an icon Font Awesome has: one it has not is drawn as nothing at all. The names are
 * read from Font Awesome's own published list, which holds the paid icons Foundry ships as well as the free ones.
 */
import fs from "node:fs";
import path from "node:path";
import { Rule } from "html-validate";

const LIST = path.join(import.meta.dirname, "node_modules/@fortawesome/fontawesome-common-types/index.d.ts");
const NAMES = new Set([...fs.readFileSync(LIST, "utf8").matchAll(/'(?<name>[a-z\d]+(?:-[a-z\d]+)*)'/gu)].map((match) => match.groups?.["name"] ?? ""));
/** The classes that say how an icon is drawn. */
const MANNER = new Set(["solid", "regular", "light", "thin", "duotone", "brands", "sharp", "fw", "lg", "sm", "xs", "xl", "2xs", "2xl", "2x", "3x", "4x", "5x", "spin", "pulse", "beat", "fade", "flip", "inverse", "stack", "stack-1x", "stack-2x", "rotate-90", "rotate-180", "flip-horizontal", "flip-vertical"]);
/** A whole name; one that ends in a dash is finished by code. */
const WRITTEN = /(?<![\w-])fa-(?<name>[a-z\d]+(?:-[a-z\d]+)*)(?![\w-])/gu;

/** @type {(text: string) => string[]} The names in a text that no icon has. */
const unknown = (text) => [...text.matchAll(WRITTEN)].map((match) => match.groups?.["name"] ?? "").filter((name) => !NAMES.has(name) && !MANNER.has(name));
/** @type {(name: string) => string} */
const says = (name) => `Font Awesome has no icon named fa-${name}, so nothing is drawn: look the name up on fontawesome.com`;

/** @type {import("eslint").Rule.RuleModule} */
export const iconNames = {
  meta: { type: "problem", schema: [] },
  create: (context) => {
    /** @type {(node: import("estree").Node, text: string) => void} */
    const judge = (node, text) => {
      for (const name of unknown(text)) context.report({ node, message: says(name) });
    };
    return {
      Literal: (node) => {
        if (typeof node.value === "string") judge(node, node.value);
      },
      TemplateElement: (node) => {
        judge(node, node.value.raw);
      },
    };
  },
};

/** The same of a template's classes: html-validate's `acks/icon-names`. */
export class IconNames extends Rule {
  setup() {
    this.on("attr", ({ value, location }) => {
      if (typeof value === "string") for (const name of unknown(value)) this.report({ node: null, location, message: says(name) });
    });
  }
}
