/* global game, foundry, ui */
/**
 * Binding a character to a class: one window, the Scores Generator's own
 * layout with the attribute column replaced by the level being set and its
 * picks. A package is opt-in here and defaults to none — binding never
 * wipes what a character already owns.
 */
import { MODULE_ID, LANG_PREFIX, FLAG_CLASSES } from "./constants.mjs";
import { classItems, classDocuments, classForActor, byBookOrder, refsReady, withoutAlternates } from "./registry.mjs";
import { PACKAGE_MARK, applyClass, rebindsHeldClass } from "./apply.mjs";
import { clampLevel, levelCap } from "./level-cap.mjs";
import { applyTemplate, netBonusPicks, templateShortfall } from "./chargen.mjs";
import { awardsThrough, choiceLists, choosableGenerals, grantAbility, grantDependents, refOf } from "./grants.mjs";
import { classPanelHtml, picksPanelHtml, templatePanelHtml } from "./panels.mjs";
import { comingWith, grantableRefs, isGranted, leftByTemplate, rungLabel, rungOptions } from "./picks.mjs";
import { readTemplates, templateGrantKeys } from "./starting-templates.mjs";
import { unmetRequirements } from "./attributes.mjs";
import { keyAttributeFloor } from "./xp-bonus.mjs";
import { heldProficiencies, isZeroLevel, settleAdvance } from "./zero-level.mjs";
import { classesSets } from "./rules.mjs";
import { escape as esc, makeLoc, perfMark } from "../lib/util.mjs";
import { drawnOnce } from "../lib/press-safe-change.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

const loc = makeLoc(LANG_PREFIX);

/**
 * The pickers OFFER core classes (plus whatever the actor is already bound
 *  to); everything else waits behind the show-all toggle, and so does the
 *  version of an ACKS I class the world's setting does not prefer (a class the
 *  actor is bound to stays). Listed as the books print them, which is the order
 *  a reader looks a class up in.
 */
export function offeredClasses(actor, showAll = false) {
  const bound = classForActor(actor);
  const all = classItems();
  return (showAll ? all : withoutAlternates(all, [bound?.uuid]))
    .filter((i) => showAll || i.system.core || i.uuid === bound?.uuid)
    .sort(byBookOrder);
}

/** Draw every open class picker again: the world's ACKS I setting changes which versions it offers. */
export function redrawClassPickers() {
  for (const app of ClassAssignApp.instances()) app.render();
}

/**
 * The class picker: one window, three columns, no second dialog.
 *
 * Every question is asked here and answered here, and `applyClass` is called
 * with the answers rather than being asked to collect them again — which is
 * what stopped the same rung being put to a player twice on one binding.
 */
export class ClassAssignApp extends HandlebarsApplicationMixin(ApplicationV2) {
  /** @param {object} options @param {Actor} options.actor the character bound */
  constructor({ actor, ...options } = {}) {
    super({ id: `acks-classes-assign-${actor.id}`, ...options });
    this.actor = actor;
    const bound = classForActor(actor);
    /**
     * Everything the window has been told, rebuilt into markup on every change.
     *
     * NEVER call this `state`: ApplicationV2 defines `state` as a getter for
     * its own render lifecycle, so assigning one throws in the constructor and
     * the window never opens at all.
     */
    this.binding = {
      classUuid: bound?.uuid ?? offeredClasses(actor)[0]?.uuid ?? "",
      showAll: false,
      level: Math.max(1, Number(actor.system?.details?.level) || 1),
      templateMin: /** @type {number | null} */ (null),
      /**
       * Rung answers keyed by award key, so a rung keeps its answer when the
       *  level changes and the list of rungs on screen changes with it.
       */
      answers: {},
      bonusPicks: [],
      /** What the last render actually offered; the write reads these. */
      offeredRungKeys: [],
      offeredBonus: 0,
    };
  }

  static DEFAULT_OPTIONS = {
    tag: "form",
    classes: ["acks-ui", "acks", "acks-extras", "acks-extras-scroll", "acks-extras-classes-assign", "acks-extras-win--sheet", "acks-extras-least--page"],
    position: { height: "auto" },
    window: { icon: "fa-solid fa-staff acks-extras-gi--spears", contentClasses: ["standard-form"], resizable: true },
    form: { handler: ClassAssignApp.#onSubmit, submitOnChange: true, closeOnSubmit: false },
  };

  // Two parts because a part renders into ONE root element, and the three
  // columns already are one — the Apply button cannot live beside them.
  static PARTS = {
    columns: { template: `modules/${MODULE_ID}/templates/classes/assign.hbs`, scrollable: [""] },
    footer: { template: "templates/generic/form-footer.hbs" },
  };

  /** @override */
  get title() {
    return loc("pick.title", { name: this.actor.name });
  }

  /**
   * The rung answers the page was actually ASKING for when it closed.
   *
   * `binding.answers` keeps every answer ever given, so that changing level or
   * package and changing back does not lose one. What applies is the narrower
   * set the last render offered — see where `offeredRungKeys` is recorded.
   */
  #offeredAnswers() {
    const offered = new Set(this.binding.offeredRungKeys);
    return Object.fromEntries(Object.entries(this.binding.answers ?? {}).filter(([key]) => offered.has(key)));
  }

  /** The class document currently selected, or null while the world has none. */
  get #classItem() {
    const offered = offeredClasses(this.actor, this.binding.showAll);
    if (offered.every((c) => !(c.uuid === this.binding.classUuid))) this.binding.classUuid = offered[0]?.uuid ?? "";
    return offered.find((c) => c.uuid === this.binding.classUuid) ?? null;
  }

  /**
   * Every rung this binding leaves open, split the way the columns are.
   *
   * A rung already recorded as answered — by the level-up wizard, by chargen,
   * or by a previous binding — is not asked again; that record is what stops a
   * played character meeting every choice they ever made a second time.
   */
  #rungs(cls, level, template = null, lists = null) {
    if (!cls) return { opening: [], ladder: [] };
    const held = this.actor.getFlag(MODULE_ID, FLAG_CLASSES);
    // A rung answered under another class does not close this class's rung.
    const taken = held?.key === (cls.system?.key || cls.name?.toLowerCase()) ? (held?.awardsTaken ?? []) : [];
    const granted = template ? templateGrantKeys(template) : null;
    const { choices } = awardsThrough(this.actor, cls, level, taken, comingWith(Object.values(this.binding.answers), granted));
    const row = (a) => ({
      name: `rung-${a.key}`,
      label: rungLabel(a),
      atLevel: a.atLevel ?? 1,
      // Only the opening picks can be answered by a package; a rung the
      // character climbed to at 4th is theirs whatever they start with.
      options: rungOptions(a.choice, cls, this.actor, (a.atLevel ?? 1) <= 1 ? granted : null, { level, lists }),
      selected: this.binding.answers[a.key] ?? "",
    });
    const opening = choices.filter((a) => (a.atLevel ?? 1) <= 1);
    return {
      // The opening picks belong with the package that may answer them; the
      // rest are the ladder a played character climbed. A chosen package makes
      // the level-1 proficiency picks itself (picks.mjs), so they come off the
      // page rather than being asked beside the package that answered them.
      opening: leftByTemplate(opening, granted).map(row),
      ladder: choices.filter((a) => (a.atLevel ?? 1) > 1).map(row),
    };
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    // The rung options name and count off the index, which a window with no redraw of its own reads whole.
    // The experience set holds the least a key attribute may be.
    await Promise.all([refsReady(), classesSets.experience.load()]);
    // The pick lists are read before the options are, since a shelf may have
    // let its documents go.
    const lists = await choiceLists();
    const actor = this.actor;
    const cls = this.#classItem;
    const level = clampLevel(cls?.system, this.binding.level);
    this.binding.level = level;

    // Every package the class prints is on offer: the template die band rule governs a
    // character being GENERATED, and nobody is rolling a template die here.
    const legal = await readTemplates(cls);
    if (this.binding.templateMin != null && legal.every((t) => !(t.rollMin === this.binding.templateMin))) {
      this.binding.templateMin = null;
    }
    const template = legal.find((t) => t.rollMin === this.binding.templateMin) ?? null;

    const intScore = Number(actor.system?.scores?.int?.value) || 0;
    const assumed = cls?.system?.templatesAssumeIntBonus ?? 0;
    const bonusCount = template ? netBonusPicks(intScore, assumed) : 0;
    const { opening, ladder } = this.#rungs(cls, level, template, lists);
    const granted = template ? templateGrantKeys(template) : null;

    // What the page is OFFERING, recorded for the write: both lists shrink
    // when a package is chosen, and stale answers in `binding` must not be
    // read past this filter, or a proficiency is granted twice.
    this.binding.offeredRungKeys = [...opening, ...ladder].map((r) => r.name.slice("rung-".length));
    this.binding.offeredBonus = bonusCount;

    context.levelColumn = this.#levelColumnHtml(cls, level, ladder);
    const classPanel = classPanelHtml({
      offered: offeredClasses(actor, this.binding.showAll),
      selectedUuid: this.binding.classUuid,
      unmet: cls ? unmetRequirements(cls, this.#scores(), keyAttributeFloor()) : [],
    });
    context.classColumn = `${classPanel}<div class="form-group">
          <label class="checkbox"><input type="checkbox" name="acks-showall"${
            this.binding.showAll ? " checked" : ""
          } /> ${esc(loc("pick.showAll"))}</label>
        </div>`;
    context.templateColumn = templatePanelHtml({
      legal,
      selectedMin: this.binding.templateMin,
      template,
      noneLabel: loc("assign.noPackage"),
      // A package on this window ADDS; it never replaces. Said where the choice
      // is made, because the character it is being added to already owns things.
      // A class holding no template rows says so: the empty list belongs to the
      // class document, not to this window.
      ruleHint: template ? loc("assign.packageAdds") : legal.length ? loc("assign.packageHint") : loc("chargen.noTemplates"),
      shortfall: template ? templateShortfall(intScore, assumed, null, cls?.system) : null,
    });
    context.picksColumn = picksPanelHtml({
      rungs: opening,
      bonus: Array.from({ length: bonusCount }, (_, i) => ({
        name: `bonus-${i}`,
        label: loc("chargen.bonusPick", { n: i + 1 }),
        // Chosen in addition to the template's own grants (RR Ch. 2), minus
        // the abilities the package is already handing over.
        options: choosableGenerals(lists.abilities)
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((item) => ({ ref: refOf(item), name: item.name }))
          .filter((o) => !isGranted(granted, o)),
        selected: this.binding.bonusPicks[i] ?? "",
      })),
      offerAnswered: true,
    });
    context.buttons = [{ type: "submit", action: "ok", icon: "fa-solid fa-staff acks-extras-gi--spears", label: "ACKS-CLASSES.pick.apply" }];
    return context;
  }

  /**
   * The character's own scores, which is what a class's minimums are read
   *  against here — they are set, not being rolled.
   */
  #scores() {
    const out = {};
    for (const [key, score] of Object.entries(this.actor.system?.scores ?? {})) {
      out[key] = Number(score?.value) || 0;
    }
    return out;
  }

  /**
   * Column one: the level being set, and the picks the ladder owes above 1st.
   *
   * This is the column the generator spends on attribute dice. A character
   * bound from their sheet is not being rolled, so what stands here is the one
   * number this window actually decides and everything that follows from it.
   */
  #levelColumnHtml(cls, level, ladder) {
    const max = levelCap(cls?.system);
    return `<div class="form-group">
        <label>${esc(game.i18n.localize("ACKS.details.level"))}</label>
        <div class="form-fields">
          <input type="number" name="acks-level" value="${level}" min="1"${max == null ? "" : ` max="${max}"`} step="1" />
        </div>
        <p class="hint">${esc(loc("assign.levelHint"))}</p>
      </div>
      ${
        ladder.length
          ? `<p><strong>${esc(loc("assign.ladder"))}</strong></p>${picksPanelHtml({
            rungs: ladder,
            offerAnswered: true,
          })}`
          : `<p class="hint">${esc(loc("assign.ladderNone"))}</p>`
      }`;
  }

  /**
   * One handler for both jobs the form does.
   *
   * `submitOnChange` means every control fires this, so the event's own type is
   * what separates "the player changed something, redraw" from "the player
   * pressed Apply, write it". Nothing is written on a change.
   */
  static async #onSubmit(event, form, formData) {
    const data = formData.object ?? {};
    this.binding.showAll = Boolean(data["acks-showall"]);
    if (data["acks-class"]) this.binding.classUuid = String(data["acks-class"]);
    if (data["acks-level"] != null && data["acks-level"] !== "") this.binding.level = Number(data["acks-level"]) || 1;
    this.binding.templateMin = data["acks-template"] === "" || data["acks-template"] == null ? null : Number(data["acks-template"]);
    for (const [name, value] of Object.entries(data)) {
      if (name.startsWith("rung-")) this.binding.answers[name.slice(5)] = String(value ?? "");
      else if (name.startsWith("bonus-")) this.binding.bonusPicks[Number(name.slice(6))] = String(value ?? "");
    }
    if (event.type !== "submit") return this.render();
    // Refused, the window stays with every answer in it.
    if (await drawnOnce(this.actor, async () => (await this.#apply()) === true)) await this.close();
  }

  /**
   * Write what the window was told: the class at its level with the ladder's
   *  awards, then the package if one was chosen.
   * @returns {Promise<boolean>} whether the class was applied
   */
  async #apply() {
    const cls = this.#classItem;
    if (!cls) return false;
    const template = (await readTemplates(cls)).find((t) => t.rollMin === this.binding.templateMin) ?? null;
    // A character leaving 0th level settles the proficiencies they held once
    // the class lands, so what they held is read before it does.
    const fromZero = isZeroLevel(this.actor) ? heldProficiencies(this.actor) : null;
    // The questions were asked HERE, so the apply is told the answers rather
    // than asked to collect them a second time in a dialog of its own.
    const applied = await applyClass(this.actor, cls, {
      level: this.binding.level,
      confirm: false,
      rebuildVitals: !rebindsHeldClass(this.actor, cls, this.binding.level),
      grantAwards: true,
      answers: this.#offeredAnswers(),
    });
    if (!applied?.applied) return false;
    const intScore = Number(this.actor.system?.scores?.int?.value) || 0;
    const bonus = grantableRefs(this.binding.bonusPicks.slice(0, this.binding.offeredBonus ?? 0));
    if (template) {
      // The merging half of chargen — no wipe, so what the character already
      // owns stays. `applyTemplate` grants a printed rank as N copies by
      // design, so a package added to a character who already holds its
      // proficiencies doubles them; that is why the package is opt-in and the
      // panel says it adds.
      await applyTemplate(this.actor, cls, template, { generalRefs: bonus, intScore });
      // A rung may rest on an ability the package handed over.
      await grantDependents(this.actor, cls, this.binding.level, []);
      perfMark(`${PACKAGE_MARK}dependent awards written`);
    } else if (bonus.length) {
      // No package, so the Intellect picks land on their own. Deduped by ref
      // like every other grant, so one the character already holds costs
      // nothing.
      const stray = [];
      for (const ref of bonus) await grantAbility(this.actor, String(ref), stray);
    }
    if (fromZero) await settleAdvance(this.actor, cls, fromZero);
    ui.notifications?.info(loc("assign.done", { name: this.actor.name, class: cls.name, level: this.binding.level }));
    return true;
  }
}

/**
 * Open the class picker for one character. A world with no class documents
 *  says so rather than opening an empty window.
 */
export async function openClassPicker(actor) {
  // Read the classes before the window, never only when a read came back empty:
  // the world sidebar answers ahead of every pack, so one homebrew class hides
  // a shelf that has let its documents go and the picker opens on that class
  // alone. Emptiness is not absence.
  const classes = await classDocuments();
  if (!classes.length) {
    // This message states what the WORLD holds, so it is answered against the
    // whole library rather than whatever had finished loading.
    ui.notifications?.info(loc("pick.empty"));
    return;
  }
  return new ClassAssignApp({ actor }).render(true);
}

/** Bind a class DROPPED on a sheet: the same window, opened on that class. */
export async function openClassPickerFor(actor, classItem) {
  // The window resolves its binding against the offer list and quietly falls
  // back to the first class when the bound uuid is not in it — so a class
  // dropped from a shelf that is still cold would open the window on a
  // DIFFERENT class than the one dropped. Read the classes before constructing,
  // never after, and never conditionally: finding the dropped class says nothing
  // about the rest of the list, and a class dragged from the sidebar is found
  // on an evicted shelf every time.
  await classDocuments();
  const app = new ClassAssignApp({ actor });
  app.binding.classUuid = classItem.uuid;
  // A dropped class the offer list would have hidden still has to be visible in
  // the selector it lands in.
  app.binding.showAll = true;
  return app.render(true);
}
