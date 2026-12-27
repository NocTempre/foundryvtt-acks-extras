// @ts-check
/**
 * html-validate's recommended set over every template, with six of the
 * module's own rules: nothing a visitor operates stands inside a `<summary>`,
 * an id is never a literal, a table is drawn from the shared part and the
 * roll's face means a roll, all stated through its element metadata, and a
 * template writes no word a reader sees (`Words`). `Stacked` refuses a page with too
 * many subjects, and `TypedObject` a document typed where a socket holds it. `Documents` refuses a drop down of documents.
 *
 * html-validate reads HTML, so the transformer answers each template with its
 * Handlebars tags replaced, each by text of the same length: every line and
 * column stays the template's own. `gate.mjs` holds the findings to
 * `template-suppressions.json`.
 */
import { defineConfig, definePlugin, DynamicValue, Rule, TextNode } from "html-validate";
import * as published from "html-validate/elements/html5";
import { Documents } from "./documents-rule.mjs";
import { BLANK, toHtml } from "./handlebars-html.mjs";
import { AboveTabs } from "./above-tabs-rule.mjs";
import { IconNames } from "./icon-names.mjs";
import { OneHead } from "./one-head-rule.mjs";
import { Stacked } from "./stacked-rule.mjs";
import { TypedObject } from "./typed-object-rule.mjs";

/** @typedef {import("html-validate").AttributeData} AttributeData */

/**
 * An attribute as the checks see it: one the template computes has a value they cannot read.
 *
 * @param {AttributeData} attr
 * @yields {AttributeData}
 */
function* computed(attr) {
  if (attr.key.includes(BLANK)) return;
  const dynamic = typeof attr.value === "string" && attr.value.includes(BLANK);
  yield dynamic ? { ...attr, value: new DynamicValue(String(attr.value)) } : attr;
}

/** The HTML5 entries, whose own types name the module and not its default. */
const html5 = /** @type {{ default: import("html-validate").MetaDataTable }} */ (/** @type {unknown} */ (published)).default;

/** The presses that throw dice: a button wears the roll's face when its action is one of these, and only then. A new one is named here once its press does. */
const ROLLS = new Set([
  "makeNoise", "encounterThrow", "rollMeeting", "onlyReaction", "rollDawn", "doorsOpen", "clearNext", "clearOne", "readRunes", "giveBlood",
  "roll", "rollOne", "rollA", "rollPicks", "rollEncounter", "rollLair", "rollHitPoints", "workOutBody", "workBody", "moveBody", "gainDie", "takeInHand", "tellParts", "drawVenom", "orgRoll", "generate", "stackControl",
  "bash", "standsOpen", "rearm", "attempt", "dealRun", "dealConfirm", "tableDeal", "finishResearchProject", "reachStripSave", "examineCraft", "disguiseMake", "disguiseTest", "ventureHaggle", "ventureAssess",
  "crossingThrowAll", "crossingThrow", "crossingHook", "crossingEscape", "crossingAttempt", "crossingClimbUp", "crossingLand", "crossingBalance",
  "navigationThrowNow", "exposeDisease", "sludgeSave", "sludgeSaveAll", "treasureAsk", "makeNpcParty", "hexSurvey", "searchHour", "forageDay", "travelWeatherRoll", "seaWindRoll", "seaFish", "runMonth", "vagaryRoll", "domainPeace", "landFollowers", "landValue", "landSurvey", "roomStock", "roomAgain", "roomArrive", "masteryAttune", "devoteRoll", "buildingMeet", "buildingAgain", "buildingPerson", "buildingShow", "townWork", "battleNext", "battleForay", "battlePursue", "siegeDay", "siegeFire", "siegeStrike", "siegeHijink", "workMud", "rollFavor", "vassalLoyalty", "throwIncursions", "incursionReaction", "incursionRecon", "senateRoll", "senateVote", "incursionPillage", "realmFavors", "realmVagaries", "realmEncounters", "realmMonths", "planRealm", "hijinkThrow", "arrestTrial", "syndicateTakeover", "sinkStart", "seaNavigation", "seaHazard", "acks-extras-encounter-evade", "acks-extras-terrain-roll", "sceneRound",
  "fightRoll", "giveOrder", "fightSplit", "fightEvade", "fightWound", "fightLoyalty", "fightHoard", "fightMagic", "sceneTurn", "keySpring", "keyUse", "forayGo", "forayScout", "forayRoll", "forayRestock", "foraySplit", "carouse", "fireBlame", "fireCause", "fireThrow", "decideBout", "askCrowd", "rollGames", "skillAll", "skillOne", "regardMorale", "baseEncounter", "rentOut", "finishTraining", "joiningFace", "caravanDay",
]);
/** The same presses where a listener finds the button by an attribute of its own. */
const ROLL_KEYS = ["data-shop-ask", "data-stock-roll", "data-spell-roll", "data-carriage-contract", "data-holding-roll"];
/** The face itself, then the glyph and figure forms of a roll, which hold no words. */
const ROLL_LOOKS = /\b(?:acks-btn--roll|acks-extras-frame__mini|acks-extras-ctl|acks-extras-item-sheet__cell|is-roll)\b/u;

/** @typedef {import("html-validate").HtmlElementLike} Button */

/**
 * Whether a button's press throws dice. Null where its template computes the action, or it submits a form.
 *
 * @param {Button} node
 * @returns {boolean | null}
 */
function throwsDice(node) {
  if (ROLL_KEYS.some((key) => node.hasAttribute(key))) return true;
  const action = node.getAttribute("data-action");
  if (action instanceof DynamicValue || (!node.hasAttribute("data-action") && node.getAttribute("type") === "submit")) return null;
  // An answer to a roll already made shares the roll's action.
  return ROLLS.has(action ?? "") && !node.hasAttribute("data-answer");
}

/**
 * Refuses the roll's face on a button whose press throws nothing, and a press that throws without a roll's look.
 *
 * @param {Button} node
 * @returns {string | null}
 */
const rollFace = (node) => {
  const look = String(node.getAttribute("class") ?? "");
  const rolls = throwsDice(node);
  if (rolls === false && /\backs-btn--roll\b/u.test(look)) return "wears acks-btn--roll, which means its press throws dice, and its action is not one of ROLLS";
  return rolls && !ROLL_LOOKS.test(look) ? "throws dice when pressed, and wears neither acks-btn--roll nor another look of a roll" : null;
};

/**
 * An element's HTML5 entry with a rule for its class. One restated bare would lose its role and its focus.
 *
 * @param {string} tag
 * @param {import("html-validate").MetaAttribute} rule
 * @returns {import("html-validate").MetaData}
 */
const withClass = (tag, rule) => ({ ...html5[tag], attributes: { ...html5[tag]?.attributes, class: rule } });

/**
 * Refuses an address in a custom property: the browser reads it from the folder of the stylesheet that uses it.
 *
 * @param {Button} node
 * @returns {string | null}
 */
const wholeAddress = (node) => (/--[\w-]+\s*:[^;]*\burl\(/u.test(String(node.getAttribute("style") ?? ""))
  ? "holds an address in a custom property, which is read from the stylesheet's folder: draw an icon with templates/lib/glyph.hbs"
  : null);

/** @type {import("html-validate").Transformer} */
const handlebars = (source) => [{ ...source, data: toHtml(source.data), originalData: source.originalData ?? source.data, hooks: { processAttribute: computed } }];
handlebars.api = 1;

const SEEN = new Set(["alt", "aria-label", "data-tooltip", "placeholder", "title"]);
/** What is no word: a character entity, a lang key, an enricher's opening and a Roman numeral. */
const WORDLESS = /&#?\w+;|@UUID\[|\bACKS-[A-Z][\w.]*|\b[IVX]+\b/gu;

/** Refuses a word written in a template's own text, or in an attribute a reader sees: `lang/en.json` holds it. */
class Words extends Rule {
  setup() {
    this.on("element:ready", ({ target }) => {
      for (const node of target.childNodes) if (node instanceof TextNode) this.judge(node.textContent, node.location);
    });
    this.on("attr", ({ key, value, location }) => {
      if (SEEN.has(key) && typeof value === "string") this.judge(value, location);
    });
  }

  /**
   * Report the words a text writes.
   *
   * @param {string} text
   * @param {import("html-validate").Location} location
   */
  judge(text, location) {
    const words = text.replaceAll(WORDLESS, " ").match(/\p{L}{2,}/gu);
    if (words) this.report({ node: null, location, message: `"${words.join(" ")}" is written in the template: a word a reader sees is a key of lang/en.json` });
  }
}

export default defineConfig({
  root: true,
  extends: ["html-validate:recommended"],
  // A tag that prints nothing leaves spaces behind it.
  rules: {
    "no-trailing-whitespace": "off",
    "acks/documents": "error",
    "acks/words": "error",
    "acks/above-tabs": "error",
    "acks/one-head": "error",
    "acks/stacked": "error",
    "acks/typed-object": "error",
    "acks/icon-names": "error",
    // One glyph and one part for each meaning: a pen edits, a bin deletes, an x takes off a list, the icon button is `acks-extras-ctl`, and a button whose words delete for good is `acks-extras-harm-btn`.
    "class-pattern": ["error", { pattern: "/^(?!(?:fa-(?:edit|pen-to-square|pencil|times|trash-can|trash-alt)|item-control|inline-control|acks-btn--danger)$).+$/" }],
  },
  plugins: [definePlugin({ name: "handlebars", transformer: handlebars, rules: { "acks/documents": Documents, "acks/words": Words, "acks/above-tabs": AboveTabs, "acks/one-head": OneHead, "acks/stacked": Stacked, "acks/typed-object": TypedObject, "acks/icon-names": IconNames } })],
  transform: { [String.raw`^.*\.hbs$`]: "handlebars" },
  elements: [
    "html5",
    {
      "*": { attributes: { id: { enum: ["/(?!)/"] }, style: { allowed: wholeAddress } } },
      "button": withClass("button", { allowed: rollFace, required: rollFace }),
      // Every table has the shared head. The few with none, or with core's own markup, are the ones named.
      "table": withClass("table", { required: true, enum: ["/\\backs-table\\b|^acks-abilities-ladder$|^acks-extras-vehicle-speeds$|^flexcol$/"] }),
      "summary": { permittedDescendants: [{ exclude: ["@interactive", "a"] }] },
    },
  ],
});
