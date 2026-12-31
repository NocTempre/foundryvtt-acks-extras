/* global game, ui, Hooks, foundry, document, console, Roll */
/**
 * Character generation, injected into the system's Scores Generator page in
 * three columns: the attributes and the rule they are rolled under, the class
 * and the template die it is read against, then what is left to choose. See
 * docs/classes/DECISIONS.md, "Chargen lives on the Scores Generator, not in a
 * window of its own".
 *
 * Core's submit handler is a private static, so nothing here subclasses it. Its
 * roll actions hang off the instance's own options and are wrapped there: a roll
 * writes its result onto a readonly input after awaiting the dice, so no event
 * fires and a fixed delay would race the animation. Each injected box is
 * written only when its markup differs from what is on screen, so nothing
 * flickers or loses focus.
 *
 * The picks are read off the form on submit and applied when the window closes,
 * the point at which core's own write of the scores has landed: Intellect has to
 * be on the actor before the bonus proficiencies are counted against it.
 *
 * The page root carries `acks2 stat-gen-app acks-ui`, no `.acks`, so the
 * vendored `.acks-ui` field rule applies to selects at (0,2,1). The block's own
 * select rule leads with its module class to clear it; never weaken that selector.
 */
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { CHARGEN_DOC, STANDARD_KEY, allowanceOf, attributeRule, methodKeys, offeredVariants, poolOf } from "./chargen-values.mjs";
import { classesSets } from "./rules.mjs";
import { resolveKeyAttributes, unmetRequirements } from "./attributes.mjs";
import { ADJUST, adjustHtml, adjusted, freeScore, newAdjusting, rollBonus, ruleOn } from "./score-adjust.mjs";
import { keyAttributeFloor } from "./xp-bonus.mjs";
import { classItems, classDocuments, byBookOrder, refsReady, withoutAlternates } from "./registry.mjs";
import { legalTemplates, netBonusPicks, templateShortfall, applyChargen } from "./chargen.mjs";
import { choiceLists, choosableGenerals, refOf } from "./grants.mjs";
import { classPanelHtml, picksPanelHtml, templatePanelHtml } from "./panels.mjs";
import { startingAgeOf } from "./starting-age.mjs";
import { comingWith, isGranted, leftByTemplate, rungLabel, rungOptions } from "./picks.mjs";
import { readTemplates, templateGrantKeys } from "./starting-templates.mjs";
import { elementOf, escape as esc, makeLoc } from "../lib/util.mjs";
import { associateLabels } from "../lib/a11y.mjs";
import { citeOf } from "../lib/tables.mjs";
import { notifyFault } from "../lib/notify.mjs";
import { afterPress } from "../lib/press-safe-change.mjs";
import { withLegacyRollModes } from "../lib/legacy-roll-modes.mjs";

const PAGE_CLASS = "acks-extras-classes-statgen";
const COLUMN = "acks-extras-classes-col";
const RESET = "acks-extras-classes-reset";
const SPENT = "acks-extras-classes-spent";
const SCOREROW = "acks-extras-classes-scorerow";
const STATS = "acks-extras-classes-rollstats";

/** The four injected boxes, one per thing the page has to say. */
const RULES = "acks-extras-classes-rules";
const CLASSBOX = "acks-extras-classes-chargen";
const TPLBOX = "acks-extras-classes-tplbox";
const PICKS = "acks-extras-classes-picks";

/** The module's scroll contract (styles/lib.css). */
const SCROLL_CLASS = "acks-extras-scroll";

/** Where the Judge unlock is remembered, on the Judge's own user document. */
const JUDGE_FLAG = "chargenJudgeUnlock";

/** The campaign's attribute-generation rule (a Judge's call, so world-scoped). */
export const METHOD_SETTING = "chargenAttributeMethod";

/** The fields this page rolls — freed by the Judge unlock. */
const ROLLED = 'input[data-kind="score"], input[name="scores.template"], input[name="scores.gold"]';

/**
 * How a campaign rolls attributes: the printed method and the variants the
 * imported `chargen` document holds (`methodKeys`), each read through
 * `attributeRule`. The printed method
 * (RR ch. 1, Attributes) is an allowance of rolls per pool with a floor under
 * some; the Judges Journal's options (JJ ch. 16, Generating Attributes) are one
 * pool for every attribute. A pool is matched to core's own roll buttons by the
 * dice term their `data-formula` opens with; nothing here decides how dice are
 * thrown, only how many times. With no rule imported every button stays core's.
 */

/**
 * The options the attribute-rule list and the world setting offer, each
 * `{key, label}`: the printed method under the module's own word, then every
 * imported variant under the page's name.
 */
export function methodOptions() {
  return [
    { key: STANDARD_KEY, label: loc(`chargen.methods.${STANDARD_KEY}`) },
    ...offeredVariants(),
  ];
}

/**
 * Point the world setting's choices at the variants in hand; a stored key
 * no longer offered reads as the printed method (`currentMethod`).
 * @returns {boolean} whether the choices changed
 */
export function syncMethodChoices() {
  const setting = game.settings?.settings?.get?.(`${MODULE_ID}.${METHOD_SETTING}`);
  if (!setting) return false;
  const choices = Object.fromEntries(methodOptions().map((o) => [o.key, o.label]));
  const changed = JSON.stringify(choices) !== JSON.stringify(setting.choices);
  setting.choices = choices;
  return changed;
}

/**
 * The `renderSettingsConfig` hook: load the `chargen` set, fill the method select's choices in place and render the window once more where they changed.
 * @param {{render: (options?: object) => unknown}} app the settings window
 * @returns {Promise<void>}
 */
export async function fillMethodChoices(app) {
  try {
    await classesSets.chargen.load();
    if (syncMethodChoices()) app.render();
  } catch (error) {
    console.warn(`${MODULE_ID} | the method choices could not be filled`, error);
  }
}

const loc = makeLoc(LANG_PREFIX);

/* -------------------------------------------- */
/*  Reading the page                             */
/* -------------------------------------------- */

/** Is this the system's Scores Generator? Recognised by what it DOES. */
const isStatPage = (root) =>
  Boolean(root.querySelector('button[data-action="rollTemplate"]')) && Boolean(root.querySelector('input[name="scores.template"]'));

/** @typedef {import("./score-adjust.mjs").Scores} Scores */
/**
 * What one open page holds between redraws.
 * @typedef {{actor: Actor.Stored, cls?: ClassRead|null, classUuid: string, templateMin: number|null,
 *   bonusPicks: string[], awardPicks: string[], rolledWith: Record<string, string>,
 *   adjust: import("./score-adjust.mjs").Adjusting, judge: boolean, keep: boolean, manual: boolean, manualInForce: boolean,
 *   submitted?: boolean, roll?: number|null, gold?: number|null, template?: unknown, redraw?: () => void}} PageState
 * @typedef {{system: {keyAttributes?: string[]}}} ClassRead
 */

/**
 * The attribute scores as currently entered, keyed by their score key.
 * @param {HTMLElement} root
 * @returns {Scores}
 */
function scoresOn(root) {
  const out = {};
  for (const input of root.querySelectorAll('input[data-kind="score"]')) {
    const key = (input.name ?? "").split(".", 2)[1];
    if (key) out[key] = Number.isNaN(input.valueAsNumber) ? null : input.valueAsNumber;
  }
  return out;
}

/** The template die as rolled, or null while it has not been. */
function templateRollOn(root) {
  const value = root.querySelector('input[name="scores.template"]')?.valueAsNumber;
  return Number.isNaN(value) ? null : value;
}

/**
 * The dice formula core's own button for `action` carries, or "" where the page
 * has no such button. Core's template names every die the page rolls, so the
 * module reads them from it rather than holding a copy.
 */
export const formulaOf = (root, action) => root.querySelector(`button[data-action="${action}"]`)?.dataset?.formula ?? "";

/** The campaign's generation rule, falling back to the printed one. */
const currentMethod = () => {
  const key = game.settings?.get?.(MODULE_ID, METHOD_SETTING);
  return methodKeys().includes(key) ? key : STANDARD_KEY;
};

/**
 * Throw the template die for a character who left it unthrown, and take the
 * best package it reaches.
 *
 * The page defaults an unanswered selector to the highest band the die
 * legalises, so this only supplies the die that default is read against. A die
 * that reaches no printed band yields the lowest, never an empty package.
 *
 * @param {object} cls - the chosen class item
 * @param {string} formula - the template die, as core's roll button carried it
 *   (`state.templateFormula`); nothing is rolled where the page held none
 * @returns {Promise<{template: object|null, roll: number|null}>} null when the
 *   class prints no packages at all, which is not a skipped step.
 */
async function autoTemplate(cls, formula) {
  const templates = formula ? await readTemplates(cls) : [];
  if (!templates.length) return { template: null, roll: null };
  const roll = await new Roll(formula).evaluate();
  const legal = legalTemplates(templates, roll.total);
  return { template: legal.at(-1) ?? templates[0] ?? null, roll: roll.total };
}

/* -------------------------------------------- */
/*  The generation rule                          */
/* -------------------------------------------- */

/**
 * Offer only the dice the campaign's rule still allows.
 *
 * Under the printed method each pool has an allowance, and a row that has
 * claimed one gives it back when it claims another. Under a Judges Journal
 * option there is one pool and no limit. A Judge override lifts all of it, and
 * so does a rule the world has not imported: every button stays core's.
 */
function applyRule(root, state, judge) {
  const rule = attributeRule(currentMethod());
  const buttons = [...root.querySelectorAll('button[data-action="rollScore"]')];
  const allowance = rule?.groups ? allowanceOf(rule, new Set(buttons.map((b) => b.dataset.score)).size) : null;
  for (const button of buttons) {
    const { score, formula } = button.dataset;
    const pool = poolOf(formula);
    let allowed = true;
    if (!judge && rule) {
      if (rule.only) allowed = pool === rule.only;
      else {
        const spent = Object.entries(state.rolledWith).filter(([k, f]) => poolOf(f) === pool && k !== score).length;
        allowed = spent < (allowance.get(pool) ?? 0);
      }
    }
    button.disabled = !allowed;
    button.classList.toggle(SPENT, !allowed);
  }
}

/**
 * Write a score onto the page. The modifier beside it is re-derived from the
 * actor's own data model, never a copied table; if that cannot be reached the
 * box is left blank. See docs/classes/DECISIONS.md, "The
 * page is three columns, and it enforces the campaign's dice".
 * @param {HTMLElement} root
 * @param {unknown} actor
 * @param {string} key
 * @param {number|null} score
 */
function writeScore(root, actor, key, score) {
  /** @type {HTMLInputElement|null} */
  const input = root.querySelector(`input[name="scores.${key}"]`);
  if (!input) return;
  input.value = score ?? "";
  /** @type {HTMLInputElement|null} */
  const mod = root.querySelector(`input[name="scores.${key}.mod"]`);
  if (mod) {
    let derived = "";
    try {
      // The system's static reader answers for a score the actor does not hold yet.
      const model = /** @type {{system?: {constructor?: {getAttributeModifier?: (score: number|null) => unknown}}}} */ (actor).system?.constructor;
      const value = model?.getAttributeModifier?.(score);
      // Written unsigned: a leading "+" fails a number input's sanitisation and lands empty.
      if (Number.isFinite(value)) derived = String(value);
    } catch {
      derived = "";
    }
    mod.value = derived;
  }
}

/**
 * Raise a score the printed method sets a floor under; whether it was below it.
 * @param {HTMLElement} root
 * @param {unknown} actor
 * @param {string} key
 * @param {number} minimum
 * @returns {boolean}
 */
function raiseToMinimum(root, actor, key, minimum) {
  /** @type {HTMLInputElement|null} */
  const input = root.querySelector(`input[name="scores.${key}"]`);
  const held = input?.valueAsNumber ?? Number.NaN;
  if (Number.isNaN(held) || held >= minimum) return false;
  writeScore(root, actor, key, minimum);
  return true;
}

/**
 * A press in the box that changes rolled scores (`score-adjust.mjs`), written to the page.
 * @param {HTMLElement} root
 * @param {PageState} state
 * @param {string} act
 * @returns {Promise<void>}
 */
async function pressAdjust(root, state, act) {
  if (act === "roll") await rollBonus(state.adjust, state.actor);
  else {
    const scores = scoresOn(root);
    const next = adjusted(act, state.adjust, scores, resolveKeyAttributes(state.cls?.system.keyAttributes, scores));
    if (!next) return;
    for (const [key, score] of Object.entries(next)) if (score !== scores[key]) writeScore(root, state.actor, key, score);
    recomputeStats(root);
  }
  refresh(root, state);
}

/**
 * A score cleared or set by hand gives back the dice it claimed.
 * @param {PageState} state
 * @param {string} key
 */
function unclaim(state, key) {
  delete state.rolledWith[key];
  freeScore(state.adjust, key);
}

/* -------------------------------------------- */
/*  Rebuilding the injected boxes                */
/* -------------------------------------------- */

/**
 * Write markup into a box only when it differs from what is on screen.
 * @param {HTMLElement} root
 * @param {string} cls
 * @param {PageState} state
 * @param {string} html
 */
function put(root, cls, state, html) {
  const box = root.querySelector(`.${cls}`);
  if (!box || state.html[cls] === html) return;
  state.html[cls] = html;
  box.innerHTML = html;
  // The injector lands after the render hook that binds this module's own
  // windows, so the markup written here is bound here.
  associateLabels(box);
}

/**
 * Rebuild every injected box, and every pick the class and template imply.
 *
 * Called on every change the page can make: the classes qualified for, the
 * bonus proficiencies Intellect buys and the templates the die reaches all
 * follow the scores.
 * @param {HTMLElement} root
 * @param {PageState} state
 */
function refresh(root, state) {
  if (!root.querySelector(`.${CLASSBOX}`)) return;
  const scores = scoresOn(root);
  const rolled = templateRollOn(root);
  const isGM = game.user.isGM;
  const judge = isGM && state.judge;
  // Building without a package at all (JJ 387): the Judge override's, or any player's where the campaign allows it.
  const packageOptional = judge || ruleOn("noPackage");
  const manual = packageOptional && state.manual;
  const method = currentMethod();
  state.templateFormula = formulaOf(root, "rollTemplate");

  // The version of an ACKS I class the world's setting does not prefer is the Judge override's to offer.
  const all = (judge ? classItems() : withoutAlternates(classItems())).sort(byBookOrder);
  const floor = keyAttributeFloor();
  const qualified = all.filter((c) => !unmetRequirements(c, scores, floor).length);
  const offered = judge ? all : qualified;

  // A class the scores no longer qualify for stops being the selection.
  if (offered.every((c) => !(c.uuid === state.classUuid))) state.classUuid = offered[0]?.uuid ?? "";
  const cls = offered.find((c) => c.uuid === state.classUuid) ?? null;

  // A refresh cannot wait: a class's templates load once, then the page draws again.
  state.kits ??= new Map();
  const kits = /** @type {Map<string, import("./starting-templates.mjs").StartingTemplate[]>} */ (state.kits);
  if (cls && !kits.has(cls.uuid)) {
    kits.set(cls.uuid, []);
    readTemplates(cls)
      .then((loaded) => {
        kits.set(cls.uuid, loaded);
        if (loaded.length) refresh(root, state);
      })
      .catch((error) => console.warn(`${MODULE_ID} | the chargen page did not redraw once a class's templates loaded`, error));
  }
  const templates = (manual ? null : kits.get(cls?.uuid ?? "")) ?? [];
  const legal = judge ? templates : legalTemplates(templates, rolled ?? -1);
  if (legal.every((t) => !(t.rollMin === state.templateMin))) state.templateMin = legal.at(-1)?.rollMin ?? null;
  const template = legal.find((t) => t.rollMin === state.templateMin) ?? null;

  const intScore = scores.int ?? 0;
  const assumed = cls?.system?.templatesAssumeIntBonus ?? 0;
  const picks = netBonusPicks(intScore, assumed);
  const short = templateShortfall(intScore, assumed, null, cls?.system);
  const unmet = cls ? unmetRequirements(cls, scores, floor) : [];

  /* --- column one: the rule the attributes are rolled under --- */

  const rule = attributeRule(method);
  const remaining = rule?.groups
    ? [...allowanceOf(rule, root.querySelectorAll('input[data-kind="score"]').length)]
        .map(([pool, cap]) => {
          const spent = Object.values(state.rolledWith).filter((f) => poolOf(f) === pool).length;
          return `${pool}×${Math.max(0, cap - spent)}`;
        })
        .join("  ")
    : "";

  // The page the read came from; with nothing imported the hint itself names the pages.
  const cite = rule ? (citeOf(CHARGEN_DOC, method === STANDARD_KEY ? "standard" : "variants") ?? "") : "";

  put(
    root,
    RULES,
    state,
    `<div class="form-group">
       <label>${esc(loc("chargen.method"))}</label>
       <div class="form-fields">
         <select name="acks-method"${isGM ? "" : " disabled"}>${methodOptions()
            .map((o) => `<option value="${esc(o.key)}"${o.key === method ? " selected" : ""}>${esc(o.label)}</option>`)
            .join("")}</select>
       </div>
       <p class="hint"${cite ? ` data-tooltip="${esc(cite)}"` : ""}>${esc(loc(`chargen.methodHint.${!rule ? "none" : method === STANDARD_KEY ? "standard" : "variant"}`))}${
          remaining && !judge ? ` — ${esc(loc("chargen.remaining", { parts: remaining }))}` : ""
        }</p>
     </div>`,
  );

  put(root, ADJUST, state, adjustHtml(state.adjust, scores, resolveKeyAttributes(cls?.system?.keyAttributes, scores)));

  /* --- column two: the class, then the die read against it --- */

  // The class and template boxes are the picker's (panels.mjs); this page adds
  // the Judge's row above them.
  put(
    root,
    CLASSBOX,
    state,
    classPanelHtml({
      offered,
      selectedUuid: state.classUuid,
      unmet,
      // The age the apply will roll, said before it is applied.
      hint: startingAgeOf(cls) ? loc("chargen.startingAge", { formula: startingAgeOf(cls) }) : "",
      controls: isGM || packageOptional
        ? `<div class="form-group">
             ${isGM ? `<label class="checkbox" data-tooltip="${esc(loc("chargen.judgeUnlockHint"))}"><input type="checkbox" name="acks-judge"${state.judge ? " checked" : ""} /> ${esc(loc("chargen.judgeUnlock"))}</label>` : ""}
             ${
                packageOptional
                  ? `<label class="checkbox" data-tooltip="${esc(loc("chargen.manualHint"))}"><input type="checkbox" name="acks-manual"${
                    state.manual ? " checked" : ""
                  } /> ${esc(loc("chargen.manual"))}</label>`
                  : ""
              }
             ${
                judge
                  ? `<label class="checkbox" data-tooltip="${esc(loc("chargen.keepHint"))}"><input type="checkbox" name="acks-keep"${state.keep ? " checked" : ""} /> ${esc(loc("chargen.keep"))}</label>`
                  : ""
              }
           </div>`
        : "",
    }),
  );

  put(
    root,
    TPLBOX,
    state,
    templatePanelHtml({
      legal,
      selectedMin: state.templateMin,
      template,
      // A class that prints no packages is answered before the die: the box has
      // nothing to put in it, and the Judge override reaches the same empty array.
      ruleHint: manual
        ? loc("chargen.manualRule")
        : cls && !cls.system.templateTable
          ? loc("chargen.noTemplates")
          : rolled == null
            ? loc("chargen.rollFirst")
            : loc("chargen.rule"),
      shortfall: short,
    }),
  );

  /* --- column three: what is left to choose --- */

  // The Intellect picks are in addition to the template's own list (RR p. 23),
  // but exclude an ability the package hands over.
  const granted = template ? templateGrantKeys(template) : null;
  // A pick that rests on another shows once that other is picked, below the
  // rest so no answer changes place.
  const coming = comingWith(state.awardPicks, granted);
  const awards = (cls?.system?.awards ?? [])
    .filter((a) => a.atLevel === 1 && a.kind === "choice" && (!a.needs || coming(a.needs)))
    .sort((a, b) => Number(Boolean(a.needs)) - Number(Boolean(b.needs)));
  const asked = leftByTemplate(awards, granted);
  const generalOptions = choosableGenerals(state.lists?.abilities)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((i) => ({ ref: refOf(i), name: i.name }))
    .filter((o) => !isGranted(granted, o));

  // No rung here is offered the "already on the sheet" answer; the picker
  // binding a played character passes true (assign-app.mjs).
  put(
    root,
    PICKS,
    state,
    picksPanelHtml({
      rungs: asked.map((a, i) => ({
        name: `acks-award-${i}`,
        label: rungLabel(a, "levelup.pick"),
        options: rungOptions(a.choice, cls, null, null, { lists: state.lists }),
        selected: state.awardPicks[i] ?? "",
      })),
      bonus: Array.from({ length: picks }, (_, i) => ({
        name: `acks-bonus-${i}`,
        label: loc("chargen.bonusPick", { n: i + 1 }),
        options: generalOptions,
        selected: state.bonusPicks[i] ?? "",
      })),
    }),
  );

  // The gold row shows what the chosen package pays, written only when the
  // chosen template changes so a Judge's own number stands.
  const stamp = manual ? "manual" : template ? `${cls?.uuid}|${template.rollMin}` : "";
  if (stamp !== state.templateStamp) {
    state.templateStamp = stamp;
    const gold = root.querySelector('input[name="scores.gold"]');
    if (gold) gold.value = template ? (template.gp ?? "") : "";
  }

  // Coin is the package's to pay; only building without a package rolls for it
  // (RR ch. 1), with the formula core's own button carries.
  const goldButton = root.querySelector('button[data-action="rollGold"]');
  if (goldButton) {
    const rollsGold = judge || manual;
    goldButton.disabled = !rollsGold;
    goldButton.classList.toggle(SPENT, !rollsGold);
    const goldFormula = goldButton.dataset.formula ?? "";
    goldButton.dataset.tooltip = !rollsGold
      ? loc("chargen.goldFromTemplate")
      : goldFormula
        ? loc("chargen.goldRoll", { formula: goldFormula })
        : loc("chargen.goldRollPlain");
  }

  applyRule(root, state, judge);
  applyUnlock(root, judge);
  state.cls = cls;
  state.template = template;
  // What the page is offering: the manual tick counts only while the override
  // is up. Never read `state.manual` outside this function.
  state.manualInForce = manual;
}

/**
 * The Judge unlock frees the fields a Judge SETS.
 *
 * Core marks every input readonly in its template and never clears it, so this
 * is a DOM edit. The derived boxes stay locked: `stats.*` are recomputed, and
 * freeing `scores.<k>.mod`, a path under a field that submits, would put both
 * `scores.str` and `scores.str.mod` into the form data core expands.
 */
function applyUnlock(root, on) {
  for (const el of root.querySelectorAll(ROLLED)) el.toggleAttribute("readonly", !on);
}

/* -------------------------------------------- */
/*  Injection                                    */
/* -------------------------------------------- */

/**
 * Lay the page out in the order a character is built.
 *
 * Core prints the six attribute rows, then a stack holding the summary and the
 * template and gold dice. A middle column is opened between them and the
 * template row moved into it beneath the class it is read against; what is
 * left to choose stays on the right.
 *
 * Idempotent: the columns are built once, and the moved row is recognised by
 * where it now lives.
 */
function layout(root) {
  if (root.querySelector(`.${COLUMN}`)) return true;
  const scoresPanel = root.querySelector('input[data-kind="score"]')?.closest(".panel");
  const templateGroup = root.querySelector('input[name="scores.template"]')?.closest(".form-group");
  const statsPanel = root.querySelector('input[name="stats.sum"]')?.closest(".panel");
  if (!scoresPanel || !templateGroup || !statsPanel) return false;

  const box = (cls, tag = "div") => {
    const el = document.createElement(tag);
    el.className = cls;
    return el;
  };

  const middle = box(`standard-form ${COLUMN}`);
  const panel = box("standard-form panel");
  // The die row is relabelled, since the package box beside it is the Template.
  const dieLabel = templateGroup.querySelector("label");
  if (dieLabel) dieLabel.textContent = loc("chargen.templateDie");
  panel.append(box(CLASSBOX), templateGroup, box(TPLBOX));
  middle.appendChild(panel);
  scoresPanel.insertAdjacentElement("afterend", middle);

  scoresPanel.prepend(box(RULES));
  scoresPanel.append(box(ADJUST));
  statsPanel.parentElement.prepend(box(`standard-form panel ${PICKS}`));
  // The summary panel is hidden, not removed: core writes into its three boxes
  // after every score without checking they exist.
  statsPanel.classList.add(STATS);
  return true;
}

/** A reset beside one rollable field: clears it and anything derived from it. */
function addReset(fields, onReset) {
  if (!fields || fields.querySelector(`.${RESET}`)) return;
  const button = document.createElement("button");
  button.type = "button";
  button.className = `plain ${RESET}`;
  button.dataset.tooltip = loc("chargen.reset");
  button.innerHTML = '<i class="fa-solid fa-rotate-left"></i>';
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    onReset();
  });
  fields.appendChild(button);
}

/**
 * Recompute the page's own sum / average / spread.
 *
 * Core does this inside a private method reachable only from its own roll
 * actions.
 */
function recomputeStats(root) {
  const values = Array.from(root.querySelectorAll('input[data-kind="score"]'), (el) =>
    Number.isNaN(el.valueAsNumber) ? 0 : el.valueAsNumber,
  );
  if (!values.length) return;
  const sum = values.reduce((a, b) => a + b, 0);
  const mean = sum / values.length;
  const std = Math.sqrt(values.map((x) => (x - mean) ** 2).reduce((a, b) => a + b, 0) / values.length);
  const put = (name, value) => {
    const el = root.querySelector(`input[name="stats.${name}"]`);
    if (el) el.value = value;
  };
  put("sum", sum);
  put("mean", mean.toFixed(2));
  put("std", std.toFixed(2));
}

/**
 * Wrap the instance's roll actions so each roll is recorded and the injected
 * boxes rebuilt once it lands.
 *
 * Core writes a rolled value onto a readonly input after awaiting the dice and
 * fires no event, so the instance's own action handlers are wrapped: one
 * rebuild, after the write has landed. The handlers live on the instance's
 * options, frozen only at the top level.
 *
 * Core's handler is called inside `withLegacyRollModes`: the roll it posts
 * reads `core.rollMode`, which core 14 answers with a deprecation warning. The
 * handlers are private statics of a class this module cannot reach, so the
 * instance's options are the one place a wrapper can stand, and this is the one
 * owner of that wrap. It is made for every seat's page, whoever owns the actor;
 * the chargen bookkeeping after the roll runs only where the page has a state
 * (`states`, made for an owner). Remove the span when the system reads
 * `core.messageMode` (see `lib/legacy-roll-modes.mjs`).
 *
 * Runs on the first render, ahead of the library wait, so a roll thrown before
 * the injected controls arrive still counts against the dice allowance; until
 * `inject` has built the boxes, `refresh` does nothing. Idempotent per page.
 * @param {object} app
 * @param {HTMLElement} root
 */
function wrapRolls(app, root) {
  if (wrappedPages.has(app)) return;
  wrappedPages.add(app);
  try {
    for (const action of ["rollScore", "rollGold", "rollTemplate"]) {
      const original = app.options?.actions?.[action];
      if (typeof original !== "function") continue;
      app.options.actions[action] = async function wrapped(event, target) {
        // Counted at the press: a second one made before the dice land finds them spent.
        const held = action === "rollScore" ? states.get(app) : undefined;
        if (held) {
          held.rolledWith[target.dataset.score] = target.dataset.formula;
          applyRule(root, held, game.user.isGM && held.judge);
        }
        await withLegacyRollModes(() => original.call(this, event, target));
        const state = states.get(app);
        if (!state) return;
        await Promise.all([classesSets.chargen.load(), classesSets.experience.load()]);
        if (action === "rollScore") {
          const { score, formula } = target.dataset;
          state.rolledWith[score] = formula;
          freeScore(state.adjust, score);
          const floor = attributeRule(currentMethod())?.groups?.find((g) => g.pool === poolOf(formula))?.floor;
          const judge = game.user.isGM && state.judge;
          if (floor && !judge && raiseToMinimum(root, state.actor, score, floor)) recomputeStats(root);
        }
        refresh(root, state);
      };
    }
  } catch (error) {
    console.warn(`${MODULE_ID} | rolls will not refresh the chargen block`, error);
  }
}

/**
 * Draw the module's boxes into a page and listen to them.
 * @param {object} app
 * @param {HTMLElement} root
 * @param {PageState} state
 */
function inject(app, root, state) {
  // The module's own marker on the page root; its styles hang off this, since
  // CSS here is namespaced `acks-extras-`.
  root.classList.add(PAGE_CLASS);
  if (!layout(root)) return;

  // Resets: one per score row, plus the template and gold rows. Clearing a
  // score also returns the dice it claimed to the campaign's allowance.
  for (const input of root.querySelectorAll('input[data-kind="score"]')) {
    const fields = input.closest(".form-fields");
    const key = (input.name ?? "").split(".", 2)[1];
    // Marked so the score-row styles reach it and nothing else.
    fields?.parentElement?.classList.add(SCOREROW);
    addReset(fields, () => {
      input.value = "";
      const mod = fields.querySelector(`input[name="${input.name}.mod"]`);
      if (mod) mod.value = "";
      unclaim(state, key);
      recomputeStats(root);
      refresh(root, state);
    });
  }
  for (const name of ["scores.template", "scores.gold"]) {
    const input = root.querySelector(`input[name="${name}"]`);
    if (!input) continue;
    addReset(input.closest(".form-fields"), () => {
      input.value = "";
      refresh(root, state);
    });
  }

  state.redraw = () => refresh(root, state);

  if (!root.dataset.acksChargenBound) {
    root.dataset.acksChargenBound = "1";
    /** @param {string} act */
    const press = (act) => {
      pressAdjust(root, state, act).catch((/** @type {unknown} */ error) => {
        console.error(`${MODULE_ID} | the scores could not be changed`, error);
      });
    };

    const calm = afterPress(root);
    root.addEventListener("change", (event) => {
      const name = event.target?.name ?? "";
      if (name === "acks-class") state.classUuid = event.target.value;
      else if (name === "acks-template") state.templateMin = Number(event.target.value);
      else if (name === "acks-keep") state.keep = event.target.checked;
      else if (name === "acks-manual") state.manual = event.target.checked;
      else if (name === "acks-method") {
        // The campaign's rule, written to the world setting; only a Judge can.
        game.settings
          .set(MODULE_ID, METHOD_SETTING, event.target.value)
          .catch((error) => console.warn(`${MODULE_ID} | generation rule not saved`, error));
      } else if (name === "acks-judge") {
        state.judge = event.target.checked;
        // Remembered on the Judge's user; a failed write costs the memory, not the toggle.
        game.user
          .setFlag(MODULE_ID, JUDGE_FLAG, state.judge)
          .catch((error) => console.warn(`${MODULE_ID} | judge unlock not remembered`, error));
      } else if (name.startsWith("acks-award-")) state.awardPicks[Number(name.slice(11))] = event.target.value;
      else if (name.startsWith("acks-bonus-")) state.bonusPicks[Number(name.slice(11))] = event.target.value;
      else if (name.startsWith("acks-adjust-die:")) {
        press(`${name.replace("acks-adjust-", "")}:${event.target.value}`);
        return;
      } else if (name.startsWith("acks-adjust-")) state.adjust[name.replace("acks-adjust-", "")] = event.target.value;
      else if (name.startsWith("scores.")) {
        // A score set by hand clears its modifier box and frees its dice allowance.
        const mod = root.querySelector(`input[name="${name}.mod"]`);
        if (mod) mod.value = "";
        unclaim(state, name.split(".", 2)[1]);
        recomputeStats(root);
      }
      calm(() => {
        refresh(root, state);
      });
    });

    root.addEventListener("click", (event) => {
      /** @type {HTMLElement|null} */
      const button = event.target.closest("[data-adjust]");
      if (button) press(button.dataset.adjust ?? "");
    });

    // Picks are read at submit and applied at close, once core's score write has
    // finished. The application's own element is the form (`tag: "form"`).
    const form = root.querySelector("form") ?? (root.tagName === "FORM" ? root : null);
    form?.addEventListener(
      "submit",
      () => {
        // Set before anything that could throw.
        state.submitted = true;
        // The page as submitted is the authority on what was chosen.
        try {
          refresh(root, state);
        } catch (error) {
          console.error(`${MODULE_ID} | reading the chargen page at submit failed`, error);
        }
        state.bonusPicks = Array.from(root.querySelectorAll('select[name^="acks-bonus-"]'), (el) => el.value).filter(Boolean);
        state.awardPicks = Array.from(root.querySelectorAll('select[name^="acks-award-"]'), (el) => el.value).filter(Boolean);
        state.roll = templateRollOn(root);
        const field = root.querySelector('input[name="scores.gold"]');
        const gold = field?.valueAsNumber;
        state.gold = Number.isNaN(gold) ? null : gold;
        // Core's submit hands the gold field to the system's coin bookkeeping,
        // which would pay twice beside a package or gold roll; chargen stays
        // the single writer.
        if (field && state.cls && (state.template || state.manualInForce)) field.value = "";
      },
      { capture: true },
    );
  }

  refresh(root, state);
}

/* -------------------------------------------- */
/*  Install                                      */
/* -------------------------------------------- */

/** Per-application state, so two open generators do not share a selection. */
/** @type {WeakMap<object, PageState>} */
const states = new WeakMap();
/** The pages whose roll actions are wrapped. */
const wrappedPages = new WeakSet();

/** The chargen state of an open Scores Generator, or undefined when none is tracked for `app`. */
export const chargenStateOf = (app) => states.get(app);

/** Draw every open Scores Generator's class box again: the world's ACKS I setting changes which versions it offers. */
export function redrawChargenPages() {
  for (const app of foundry.applications.instances?.values?.() ?? []) states.get(app)?.redraw?.();
}

/** Register the Scores Generator injection (once, from classes/module.mjs). */
export function registerChargenPage() {
  // Core builds this page fixed-width and not resizable, and creates its resize
  // handle once, while the frame is built from the option; so the option is set
  // in `preRender`, ahead of the frame, in both the options and the render
  // options.
  Hooks.on("preRenderApplicationV2", (app, _context, options) => {
    try {
      if (game.system?.id !== "acks" || !options?.isFirstRender) return;
      if (!app.options?.actions?.rollTemplate || !app.options?.window) return;
      app.options.window.resizable = true;
      if (options.window) options.window.resizable = true;
      // The render options are the live position (`app.options.position` was
      // copied at construction), so the width for three columns is set here.
      // Height stays core's `auto`.
      if (options.position) options.position.width = Math.max(Number(options.position.width) || 0, 1100);
      // `auto` sizes only while the content fits the screen; past it core's
      // `overflow: hidden` clips the third column, so the page takes the
      // module's scroll contract (styles/lib.css).
      if (Array.isArray(app.options.classes) && !app.options.classes.includes(SCROLL_CLASS)) {
        app.options.classes.push(SCROLL_CLASS);
      }
    } catch (error) {
      console.warn(`${MODULE_ID} | could not make the Scores Generator resizable`, error);
    }
  });

  Hooks.on("renderApplicationV2", async (app, element) => {
    try {
      if (game.system?.id !== "acks") return;
      const root = elementOf(element);
      if (!root || !isStatPage(root)) return;
      wrapRolls(app, root);
      const actor = app.options?.actor ?? app.actor ?? null;
      if (!actor?.isOwner) return;
      // The state comes before the wait; `inject` arrives late.
      let state = states.get(app);
      if (!state) {
        state = {
          actor,
          classUuid: "",
          templateMin: null,
          bonusPicks: [],
          awardPicks: [],
          rolledWith: {},
          adjust: newAdjusting(),
          judge: Boolean(game.user.getFlag(MODULE_ID, JUDGE_FLAG)),
          keep: false,
          manual: false,
          manualInForce: false,
          submitted: false,
          roll: null,
          gold: null,
          html: {},
          lists: null,
          templateStamp: "",
          templateFormula: "",
        };
        states.set(app, state);
      }
      // Read the classes unconditionally; never gate it on the library reading
      // empty. See docs/classes/DECISIONS.md, "the library is warmed
      // unconditionally, because emptiness is not coldness".
      const [classes, lists] = await Promise.all([classDocuments(), choiceLists(), classesSets.chargen.load(), classesSets.experience.load()]);
      await refsReady();
      if (!root.isConnected || !classes.length) return;
      // The pick options read these, the page redrawing from the same state.
      state.lists = lists;
      inject(app, root, state);
    } catch (error) {
      console.error("acks-extras | chargen page injection failed", error);
    }
  });

  Hooks.on("closeApplicationV2", async (app) => {
    const state = states.get(app);
    if (!state?.submitted) return;
    states.delete(app);
    try {
      let template = state.template;
      let roll = state.roll;
      // The die is thrown for a character who reached the end of the page
      // without it, since an unthrown die legalises no package.
      if (state.cls && !template && !state.manualInForce) {
        const auto = await autoTemplate(state.cls, state.templateFormula);
        if (auto.template) {
          template = auto.template;
          roll = auto.roll;
          ui.notifications?.info(loc("chargen.templateAutoRolled", { roll: auto.roll, name: auto.template.name }));
        }
      }
      if (!state.cls || (!template && !state.manualInForce)) {
        ui.notifications?.info(loc("chargen.nothingApplied"));
        return;
      }
      await applyChargen(state.actor, state.cls, template, {
        generalRefs: state.bonusPicks,
        awardPicks: state.awardPicks,
        roll,
        gold: state.gold,
        wipe: !state.keep,
      });
    } catch (error) {
      console.error("acks-extras | applying chargen failed", error);
      notifyFault("error", loc("chargen.failed"));
    }
  });
}
