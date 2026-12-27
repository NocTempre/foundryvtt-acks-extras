/* global foundry, game */
/**
 * The roll editor — one window per throw, and the four sheet actions that add,
 * remove, roll and open them.
 *
 * The Rolls tab is an INVENTORY of throws: add a row, delete a row, open a row
 * to edit it. Everything about a throw is edited in this window, its level
 * table included.
 *
 * Edits apply as they are made, the way an item sheet applies them; there is no
 * Save button. Every write goes through `writeRolls()`, so this window has no
 * privileged access to the store.
 *
 * A table is INTERNAL (its rungs live on the roll) or a `progression`, which
 * NAMES a published table — one of the four chassis or any class document the
 * world holds — resolved through the classes registry at roll time.
 */
import { bindClassSocket, classSocketView } from "./class-socket.mjs";
import { MODULE_ID } from "./constants.mjs";
import { autoText, blankRoll, citeOf, durationOf, keyOf, labelOf, measures, readRolls, rollAbility, rollsOf, scoreApplies, scoreTerm, scoreText, throwOutcome, writeRolls, scalesFor } from "./ability-rolls.mjs";
import {
  ATTRIBUTES,
  choicesOf,
  THROW_TYPES,
  VALUE_KINDS,
  VALUE_ROUNDING,
  VALUE_SCALES,
  valueScalesFor,
  ROLL_SECRECY,
  RUNG_OUTCOMES,
  vocabChoices,
} from "../lib/vocab.mjs";
import { classDocuments, laddersOf } from "../classes/registry.mjs";
import { rollAction } from "../lib/throw-dialog.mjs";
import { escape } from "../lib/util.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

/**
 * The kinds a roll's TARGET may take, in the order they are offered.
 *
 * `conditional` is not offered: it names its own scale, which the roll already
 * declares. A roll carrying one still resolves (resolveLevelValue honours it)
 * and opens here as a table keyed on the roll's scale.
 */
const TARGET_KINDS = ["flat", "perLevel", "breakpoints", "progression"];

/** The kinds whose value is a table of rungs rather than a single number. */
const isLadder = (kind) => kind === "breakpoints" || kind === "conditional";

/**
 * A throw with the window's fields laid over what is stored. `target`, `score`
 * and `duration` merge field by field, so the shape not currently on screen
 * keeps what was typed into it — switching to Flat and back must not cost the
 * table, an unnamed score's absent multiplier is not read as a deletion, and a
 * time's amount survives an edit of its unit.
 *
 * @param {object} stored the throw as written
 * @param {object} form the window's fields, expanded
 * @returns {object} a new throw
 */
export function mergeThrow(stored, form) {
  return {
    ...stored,
    ...form,
    target: { ...stored?.target, ...form.target },
    score: { ...stored?.score, ...form.score },
    duration: { ...stored?.duration, ...form.duration },
  };
}

/**
 * One throw of one ability, in a window of its own.
 *
 * Identified by KEY rather than by index, so a roll deleted elsewhere closes
 * this window instead of silently editing whichever throw slid into its place.
 */
export class AbilityRollEditor extends HandlebarsApplicationMixin(ApplicationV2) {
  /**
   * @param {object} options
   * @param {Item} options.item the ability whose roll this is
   * @param {string} options.rollKey the roll's handle (see `keyOf`)
   */
  constructor({ item, rollKey, ...options } = {}) {
    super({ id: `acks-abilities-roll-${item.id}-${foundry.utils.randomID(8)}`, ...options });
    this.item = item;
    this.rollKey = rollKey;
  }

  static DEFAULT_OPTIONS = {
    tag: "form",
    classes: ["acks-ui", "acks", "acks-extras", "acks-extras-scroll", "acks-abilities-roll-editor", "acks-extras-win--board", "acks-extras-least--page"],
    position: { height: "auto" },
    window: { icon: "fa-solid fa-dice-d20", contentClasses: ["standard-form"], resizable: true },
    form: { handler: AbilityRollEditor.#onChange, submitOnChange: true, closeOnSubmit: false },
    actions: { addStep: AbilityRollEditor.#onAddStep, removeStep: AbilityRollEditor.#onRemoveStep },
  };

  static PARTS = {
    form: { template: `modules/${MODULE_ID}/templates/abilities/roll-editor.hbs`, scrollable: ["", ".acks-abilities-step-rows"] },
  };

  /**
   * The target kind the window rendered with — not the picker's current
   * value, since a change event fires while the old layout is still on screen.
   * @type {string | null}
   */
  #shownKind = null;

  /** Whether a Judge's right click has opened the target of a measure in this window. */
  #targetOpened = false;

  /** @override */
  get title() {
    const roll = this.#find().roll;
    return `${this.item.name} — ${labelOf(roll)}`;
  }

  /** This window's roll and where it sits, re-resolved from the store on demand. */
  #find() {
    const rolls = rollsOf(this.item);
    const index = rolls.findIndex((r, i) => keyOf(r, i) === this.rollKey);
    return { rolls, index, roll: index === -1 ? null : rolls[index] };
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const { roll } = this.#find();
    // The roll went away underneath us — another window deleted it, or the item
    // was rebuilt. Close rather than render an editor over nothing.
    if (!roll) {
      this.close();
      return context;
    }
    // The rows every throw has, a measure's included: who reads the result and
    // the time it takes. A blank Time row carries the page its card cites.
    const common = {
      secrecy: choicesOf(ROLL_SECRECY),
      unit: vocabChoices("timeUnit"),
    };
    context.secrecyDefault = game.i18n.localize(
      this.item.system?.blindroll ? "ACKS-ABILITIES.roll.field.secrecyDefaultOn" : "ACKS-ABILITIES.roll.field.secrecyDefaultOff",
    );
    context.timeTip = durationOf(roll) ? "" : citeOf(this.item);
    // A measure has no target: its fields stand locked, and `#shownKind` is
    // withheld so that #fromForm reads nothing from them.
    context.isMeasure = measures(roll) && !this.#targetOpened;
    const stored = roll.target?.kind;
    // An unrecognised kind is either `conditional` — a table, shown as one — or
    // data written around the schema, which is read by what it actually holds.
    const kind = TARGET_KINDS.includes(stored)
      ? stored
      : stored === "conditional" || roll.target?.breakpoints?.length
        ? "breakpoints"
        : "flat";
    // One scale on screen: `conditional` names its own inside the target;
    // every other shape reads the roll's — a converted table must arrive with
    // its scale already set, or the first edit silently re-keys it.
    const scale = (stored === "conditional" ? roll.target?.on : roll.scale) || "level";
    context.roll = { ...roll, scale };
    context.kind = kind;
    this.#shownKind = context.isMeasure ? null : kind;
    context.isFlat = kind === "flat";
    context.isPerLevel = kind === "perLevel";
    context.isLadder = isLadder(kind);
    context.isProgression = kind === "progression";
    context.steps = context.isLadder ? (roll.target?.breakpoints ?? []) : [];
    context.scaleLabel = VALUE_SCALES[scale]?.label ?? scale;
    // The multiplier only exists once a score is named, so the window has to
    // know which state it rendered in — the same reason `#shownKind` exists.
    context.hasScore = Boolean(roll.score?.key);
    // The classes are read whole before the socket names what it holds: a class
    // its shelf has let go would otherwise read as a bare key.
    await classDocuments();
    context.asSocket = classSocketView(String(roll.target?.as ?? ""));
    context.choices = {
      ...common,
      rollType: choicesOf(THROW_TYPES),
      score: choicesOf(ATTRIBUTES),
      // Only the kinds this window authors. A roll carrying `conditional` is
      // shown as the table it is; it is not offered as something to choose.
      kind: Object.fromEntries(TARGET_KINDS.map((k) => [k, VALUE_KINDS[k].label])),
      // An ability's roll has no cast to supply a spell-domain scale; a stored
      // one stays selectable, or the select would fall to its first option.
      scale: { ...choicesOf(valueScalesFor("ability")), ...(VALUE_SCALES[scale] ? { [scale]: VALUE_SCALES[scale].label } : {}) },
      round: choicesOf(VALUE_ROUNDING),
      outcome: choicesOf(RUNG_OUTCOMES),
      // The ladders the NAMED class publishes. Blank means its attack bands.
      table: Object.fromEntries(
        (() => {
          try {
            return laddersOf(roll.target?.as).map((k) => [k, k]);
          } catch {
            return [];
          }
        })(),
      ),
    };
    context.preview = this.#preview(context.roll);
    return context;
  }

  /**
   * @override
   * @param {object} context
   * @param {object} options
   */
  async _onRender(context, options) {
    await super._onRender(context, options);
    if (context.isMeasure) this.#lockTarget();
    else bindClassSocket(this.element, (as) => this.#lend(as));
  }

  /** Grey a measure's target; a Judge's right click opens it. */
  #lockTarget() {
    const box = this.element.querySelector("[data-target-fields]");
    if (!box) return;
    for (const field of /** @type {NodeListOf<HTMLInputElement>} */ (box.querySelectorAll("input, select, button"))) field.disabled = true;
    if (!game.user.isGM) return;
    box.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      this.#targetOpened = true;
      void this.render();
    });
  }

  /**
   * Read the throw off another class's table; a ladder that class does not publish goes with the class that did.
   * @param {string} as
   */
  #lend(as) {
    return this.#apply((/** @type {{target: {as: string, table: string}}} */ { target }) => {
      target.as = as;
      if (!laddersOf(as).includes(target.table)) target.table = "";
    });
  }

  /**
   * What this throw reads as for the character holding it. A definition with no
   * owner has no rung to stand on and says so instead.
   */
  #preview(roll) {
    const actor = this.item.actor;
    // A measure has no target to resolve against a character, so it previews
    // on the shared definition too.
    if (measures(roll)) {
      // The score is folded into the dice string, as `measuredFormula` rolls
      // it, rather than named as a separate inclusion.
      const bonus = (actor ? scoreTerm(roll, actor)?.bonus : 0) || 0;
      const dice = roll.formula || "1d20";
      return game.i18n.format("ACKS-ABILITIES.roll.previewMeasure", {
        formula: bonus ? `${dice} ${bonus >= 0 ? "+" : "-"} ${Math.abs(bonus)}` : dice,
      });
    }
    if (!actor) return game.i18n.localize("ACKS-ABILITIES.roll.previewUnowned");
    const scaleKey = roll.scale || "level";
    const at = scalesFor(actor, this.item)[scaleKey];
    const verdict = throwOutcome(roll, actor, this.item);
    const target = verdict.target;
    const suffix = roll.rollType === "below" ? "-" : roll.rollType === "result" ? "" : "+";
    const where = { scale: VALUE_SCALES[scaleKey]?.label ?? scaleKey, at: at ?? "?", formula: roll.formula || "1d20" };
    // An automatic or unavailable rung previews as such, not as an unresolved
    // target.
    if (verdict.outcome === "auto" && verdict.record?.auto) return autoText(verdict);
    if (verdict.outcome !== "throw") {
      return game.i18n.format(
        verdict.outcome === "auto" ? "ACKS-ABILITIES.roll.previewAuto" : "ACKS-ABILITIES.roll.previewNone",
        { ...where, cell: verdict.text || "—" },
      );
    }
    if (target == null) return game.i18n.format("ACKS-ABILITIES.roll.previewNoTarget", where);
    const line = game.i18n.format("ACKS-ABILITIES.roll.preview", { ...where, target: `${target}${suffix}` });
    // The score is already folded into the target, so it is named alongside
    // it; where the term does not reach, `scoreText` says so instead.
    const term = scoreTerm(roll, actor);
    if (!term) return line;
    return scoreApplies(roll)
      ? `${line} ${game.i18n.format("ACKS-ABILITIES.roll.previewScore", { term: scoreText(term) })}`
      : `${line} ${scoreText(term, roll)}`;
  }

  /* -------------------------------------------- */

  /** The window's fields as a roll object, with the table rebuilt as an array. */
  #fromForm() {
    const form = this.element;
    if (!form) return null;
    const data = foundry.utils.expandObject(new foundry.applications.ux.FormDataExtended(form).object);
    if (!this.#shownKind) {
      delete data.target;
      delete data.scale;
    }
    const target = data.target ?? {};
    // Rungs are authoritative only when the window rendered as a table — read
    // from `#shownKind`, never the picker's current value, since a change
    // event fires with the new kind selected while the old layout is still on
    // screen.
    if (isLadder(this.#shownKind)) target.breakpoints = Object.values(target.breakpoints ?? {});
    else delete target.breakpoints;
    return { ...data, target };
  }

  /**
   * Write the window's current state back to the roll and re-render.
   *
   * Everything routes through here — the change handler and both table actions —
   * so a click on "add a rung" cannot discard the field the user was editing
   * when they reached for it.
   */
  async #apply(mutate) {
    const { index } = this.#find();
    if (index < 0) return this.close();
    const rolls = readRolls(this.item);
    const form = this.#fromForm() ?? {};
    const next = mergeThrow(rolls[index], form);
    mutate?.(next);
    // A `conditional`'s own scale is dropped once the target section was
    // rendered — the rule the rungs follow, so an untouched ladder (or a
    // measure, which renders neither) is never re-keyed.
    if (this.#shownKind && next.target.kind !== "conditional") next.target.on = "";
    rolls[index] = next;
    const written = await writeRolls(this.item, rolls);
    // Keys are stable once assigned, but re-read it rather than assume: a
    // collision elsewhere in the list can still have suffixed this one.
    this.rollKey = keyOf(written[index], index);
    this.render();
  }

  /** @override */
  static async #onChange(_event, _form, _formData) {
    await this.#apply();
  }

  /** A rung: "at this much of the scale, the target becomes this". */
  static async #onAddStep() {
    await this.#apply((roll) => {
      const steps = roll.target.breakpoints ?? [];
      const last = steps.at(-1);
      // Each rung continues one step past the last, so typing a ladder means
      // typing values, not levels.
      steps.push({ atLevel: last ? Number(last.atLevel ?? 0) + 1 : 1, value: last?.value ?? null, outcome: "", text: "" });
      roll.target.breakpoints = steps;
    });
  }

  static async #onRemoveStep(_event, target) {
    const at = Number(target.dataset.index);
    await this.#apply((roll) => {
      const steps = roll.target.breakpoints ?? [];
      if (at >= 0 && at < steps.length) steps.splice(at, 1);
      roll.target.breakpoints = steps;
    });
  }
}

/* -------------------------------------------- */

/** Open (or focus) the editor for one of an item's rolls. */
function openEditor(item, rollKey) {
  for (const app of AbilityRollEditor.instances()) {
    if (app.item?.id === item.id && app.rollKey === rollKey) {
      app.bringToFront?.();
      return app;
    }
  }
  const editor = new AbilityRollEditor({ item, rollKey });
  editor.render(true);
  return editor;
}

/** Append a blank throw and open its editor. */
async function addRoll() {
  const rolls = readRolls(this.item);
  rolls.push(blankRoll());
  const written = await writeRolls(this.item, rolls);
  const index = written.length - 1;
  openEditor(this.item, keyOf(written[index], index));
}

function editRoll(event, target) {
  openEditor(this.item, target.dataset.rollKey);
}

/** Delete a throw, on confirmation — it is the only copy of what was typed. */
async function deleteRoll(event, target) {
  const rolls = readRolls(this.item);
  const index = rolls.findIndex((r, i) => keyOf(r, i) === target.dataset.rollKey);
  if (index === -1) return;
  const name = labelOf(rolls[index]);
  const ok = await foundry.applications.api.DialogV2.confirm({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title: game.i18n.localize("ACKS-ABILITIES.roll.deleteTitle") },
    content: `<p>${game.i18n.format("ACKS-ABILITIES.roll.deleteConfirm", { name: escape(name) })}</p>`,
  });
  if (!ok) return;
  rolls.splice(index, 1);
  await writeRolls(this.item, rolls);
}

function rollOne(event, target) {
  return rollAbility(this.item, target.dataset.rollKey, { event });
}

/**
 * Move a throw one place through the printed order (a splice on the array).
 * Stamps every unkeyed throw with its current key first, so an implicit
 * `roll<index>` key — which other records may point at — is not silently
 * renamed by the reorder.
 */
async function moveRoll(item, rollKey, delta) {
  const rolls = readRolls(item);
  const index = rolls.findIndex((r, i) => keyOf(r, i) === rollKey);
  const to = index + delta;
  if (index === -1 || to < 0 || to >= rolls.length) return;
  for (let i = 0; i < rolls.length; i++) if (!rolls[i].key) rolls[i].key = keyOf(rolls[i], i);
  const [moved] = rolls.splice(index, 1);
  rolls.splice(to, 0, moved);
  await writeRolls(item, rolls);
}

const moveRollUp = function (event, target) {
  return moveRoll(this.item, target.dataset.rollKey, -1);
};
const moveRollDown = function (event, target) {
  return moveRoll(this.item, target.dataset.rollKey, 1);
};

/** The Rolls tab's actions, mixed into the ability sheet. */
export const ROLL_ACTIONS = { rollOne: rollAction(rollOne), addRoll, editRoll, deleteRoll, moveRollUp, moveRollDown };
