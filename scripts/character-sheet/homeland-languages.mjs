/* global foundry, game, ui */
/**
 * The Judge's Homeland languages form: one row per imported people with a
 * select of the language items the world and core's own pack hold, and a State
 * cell that says whether the row is the import's pairing, has none, or is the
 * Judge's own. Settings tab → Game Settings → ACKS II — Extras → Homeland
 * languages, a restricted menu, so only a seat that may change world settings
 * is offered it.
 *
 * Save writes the Judge's `people.homelandLanguages` entries (culture id to
 * `uuid:<uuid>`, `""` for "no language") through the `ruledata-import`
 * provider's `setOverride`, which replaces the whole table, so the map written
 * is built from every row and carries only the rows that differ from the import.
 * What the import pairs is read as `lib/vitals.mjs` reads it
 * (`importedLanguageKey`) and resolved as `classes/languages.mjs` resolves it
 * (`resolveHomelandLanguage`); a row is the import's when the language it holds
 * has the imported one's name, whichever document carries it.
 *
 * The window loads the `homeland` set (the people document) as it opens and
 * reads the Judge's table from it once, so the draft holds what the table held
 * then; a Save writes the table, which the figure keeper takes as a write of the
 * people and answers by storing each character's homeland again. The draft lives
 * on the window and nothing is written until Save. With no people imported the
 * body is one line naming the book to import from.
 */
import { LANG, MODULE_ID } from "./constants.mjs";
import { makeLoc } from "../lib/util.mjs";
import { raiseOpenSibling } from "../lib/open-window.mjs";
import { citeOf } from "../lib/tables.mjs";
import { importedLanguageKey, judgedHomelandLanguages, peopleRows } from "../lib/vitals.mjs";
import { offeredLanguages, resolveHomelandLanguage } from "../classes/languages.mjs";
import { notifyFault } from "../lib/notify.mjs";
import { RulesMixin } from "../lib/rules/rules-mixin.mjs";
import { RenderMemo } from "../lib/rules/render-memo.mjs";
import { characterSheetSets } from "./rules.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const loc = makeLoc(LANG);

/** The people document and the Judge's table of homeland languages in it. */
const PEOPLE_DOC = "people";
const HOMELAND_TABLE = "homelandLanguages";

/** A row's State: what the select holds against what the import pairs. */
export const HOMELAND_STATE = Object.freeze({
  IMPORTED: "imported",
  NOT_PAIRED: "notPaired",
  NOT_FOUND: "notFound",
  OVERRIDE: "override",
});

/**
 * The form's rows, from plain data.
 *
 * `imported` holds, per people id, the key the import pairs it with and the name
 * of the language that key resolved to (empty where it resolved to none).
 * `draft` holds the value a row's select was set to, by people id; a row with no
 * entry follows the import. A value is `uuid:<uuid>` or `""` for None. A value
 * that names the imported language through another document counts as the
 * import; a value no option carries is kept as it stands under `goneLabel`, so
 * a Judge's entry whose language left the world survives a Save.
 *
 * @param {object} opts
 * @param {{id: string, label: string}[]} opts.peoples
 * @param {{uuid: string, name: string}[]} opts.options the languages offered, one per name
 * @param {Map<string, {key: string, name: string}>} opts.imported
 * @param {Map<string, string>} opts.draft
 * @param {string} opts.noneLabel the first option's label
 * @param {string} opts.goneLabel the label of a held value no option carries
 * @returns {{id: string, label: string, value: string, baseValue: string, baseName: string,
 *   state: string, override: boolean, choices: {value: string, name: string, selected: boolean}[]}[]}
 */
export function formRows({ peoples, options, imported, draft, noneLabel, goneLabel }) {
  const choices = options.map((o) => ({ value: `uuid:${o.uuid}`, name: o.name, folded: o.name.toLowerCase() }));
  const byValue = new Map(choices.map((c) => [c.value, c]));
  const byName = new Map(choices.map((c) => [c.folded, c]));
  return peoples.map(({ id, label }) => {
    const paired = imported.get(id) ?? { key: "", name: "" };
    const base = paired.name ? byName.get(paired.name.toLowerCase()) : undefined;
    const baseValue = base?.value ?? "";
    let value = draft.has(id) ? draft.get(id) : baseValue;
    if (value && base && byValue.get(value)?.folded === base.folded) value = baseValue;
    const override = value !== baseValue;
    const state = override
      ? HOMELAND_STATE.OVERRIDE
      : baseValue ? HOMELAND_STATE.IMPORTED : paired.key ? HOMELAND_STATE.NOT_FOUND : HOMELAND_STATE.NOT_PAIRED;
    const shown = [{ value: "", name: noneLabel }, ...choices];
    if (value && !byValue.has(value)) shown.push({ value, name: goneLabel });
    return {
      id,
      label,
      value,
      baseValue,
      baseName: base?.name ?? "",
      state,
      override,
      choices: shown.map((c) => ({ value: c.value, name: c.name, selected: c.value === value })),
    };
  });
}

/**
 * The table Save writes: the Judge's stored entries for a people the form does
 * not list, kept as they are, and one entry for each listed row that differs
 * from the import. A row set back to the import, or to None where the import
 * pairs nothing, has no entry.
 * @param {{id: string, value: string, override: boolean}[]} rows `formRows`' rows
 * @param {Object<string, string>} stored the table as it stands
 * @returns {Object<string, string>}
 */
export function overrideMap(rows, stored) {
  const listed = new Set(rows.map((row) => row.id));
  const out = {};
  for (const [id, entry] of Object.entries(stored)) if (!listed.has(id)) out[id] = entry;
  for (const row of rows) if (row.override) out[row.id] = row.value;
  return out;
}

/** Whether two tables hold the same entries, in any order. */
const sameTable = (a, b) => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((id) => Object.hasOwn(b, id) && a[id] === b[id]);
};

/** The window itself; Foundry builds its own instance for the settings menu, which hands off to the open one. */
export class HomelandLanguagesMenu extends RulesMixin(HandlebarsApplicationMixin(ApplicationV2)) {
  /** Every row, tooltip and the Save state read the people document, so both parts wait on it and no part draws before it lands. */
  static RULE_PARTS = { body: [characterSheetSets.homeland], footer: [characterSheetSets.homeland] };

  static DEFAULT_OPTIONS = {
    id: "acks-extras-homeland-languages",
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-homeland"],
    position: { width: 480 },
    window: { title: `${LANG}.homeland.title`, icon: "fa-solid fa-language", resizable: true },
    actions: {
      revert: HomelandLanguagesMenu.#onRevert,
      save: HomelandLanguagesMenu.#onSave,
    },
  };

  // The body is the scroller, so a re-render after each pick keeps its place;
  // the footer is a part of its own so Save never scrolls away.
  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/character-sheet/homeland-languages.hbs`, scrollable: [""] },
    footer: { template: `modules/${MODULE_ID}/templates/character-sheet/homeland-languages-footer.hbs` },
  };

  /** The table as last read or written, and the picks made since, by people id; null until a draw finds the people document in hand. */
  #stored = null;
  #draft = new Map();

  /** The rows the last render drew, which Save writes from. */
  #rows = [];

  /** The languages offered and what the import resolved each people to, read on the first render and held while the window is open. */
  #offered = null;
  #imported = new Map();

  /** The people whose select takes the focus once the next render lands. */
  #focus = null;

  /** @override */
  async render(...args) {
    if (raiseOpenSibling(this)) return this;
    return super.render(...args);
  }

  /** The form both parts draw, built once for a render. */
  /** @type {RenderMemo<Promise<object>>} */
  #form = new RenderMemo();

  /**
   * Build a part once the people document has settled; both parts draw the one form.
   * @override
   * @param {string} _partId
   * @param {object} context
   */
  async _prepareRulesPart(_partId, context) {
    return { ...context, ...(await this._rulesShared(this.#form, () => this.#build(context))) };
  }

  /**
   * The rows and the Save state, or the line that says the people did not load.
   * @param {{rulesUnloaded?: unknown[], rulesNotImported?: string}} context
   */
  async #build(context) {
    if (context.rulesUnloaded?.length) {
      return { empty: true, emptyLine: context.rulesNotImported, clean: true, rows: [] };
    }
    if (this.#stored === null) {
      this.#stored = judgedHomelandLanguages();
      this.#draft = new Map(Object.entries(this.#stored));
    }
    const peoples = peopleRows();
    const peopleCite = citeOf(PEOPLE_DOC, "cultures") ?? loc("vitals.page.people");
    const languageCite = loc("homeland.page.languages");
    if (!peoples.length) {
      return { empty: true, emptyLine: loc("homeland.empty", { cite: peopleCite }), clean: true, rows: [] };
    }

    this.#offered ??= await offeredLanguages();
    for (const { id } of peoples) {
      if (this.#imported.has(id)) continue;
      const key = importedLanguageKey(id);
      const doc = key ? await resolveHomelandLanguage({ entry: "", key }).catch(() => null) : null;
      this.#imported.set(id, { key, name: doc?.name ?? "" });
    }
    this.#rows = formRows({
      peoples,
      options: this.#offered,
      imported: this.#imported,
      draft: this.#draft,
      noneLabel: loc("homeland.none"),
      goneLabel: loc("homeland.gone"),
    });

    const rows = this.#rows.map((row) => ({
      ...row,
      stateText: loc(`homeland.state.${row.state}`),
      tip: this.#tip(row, peopleCite, languageCite),
      revertLabel: row.baseName ? loc("homeland.revert", { language: row.baseName }) : loc("homeland.revertNone"),
    }));
    return {
      empty: false,
      intro: loc("homeland.intro", { cite: loc("vitals.page.homeland") }),
      rows,
      clean: sameTable(overrideMap(this.#rows, this.#stored), this.#stored),
    };
  }

  /** A State cell's tooltip: where the row's pairing comes from. */
  #tip(row, peopleCite, languageCite) {
    switch (row.state) {
      case HOMELAND_STATE.IMPORTED:
        return loc("homeland.tip.imported", { people: row.label, peopleCite, language: row.baseName, languageCite });
      case HOMELAND_STATE.NOT_FOUND:
        return loc("homeland.tip.notFound", { cite: peopleCite });
      case HOMELAND_STATE.OVERRIDE:
        return row.baseName ? loc("homeland.tip.override", { language: row.baseName }) : loc("homeland.tip.overrideNone");
      default:
        return loc("homeland.tip.notPaired", { cite: peopleCite });
    }
  }

  /** @override */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    // One listener for every select; a node is told by `matches`, never `instanceof`.
    this.element.addEventListener("change", (event) => {
      const select = event.target;
      if (select?.nodeType !== 1 || !select.matches("select[data-people]")) return;
      this.#draft.set(select.dataset.people, select.value);
      this.#focus = select.dataset.people;
      void this.render();
    });
  }

  /** @override */
  async _onRender(context, options) {
    await super._onRender(context, options);
    if (this.#focus === null) return;
    const id = this.#focus;
    this.#focus = null;
    [...this.element.querySelectorAll("select[data-people]")].find((el) => el.dataset.people === id)?.focus();
  }

  /** Set a row back to the import. */
  static #onRevert(_event, target) {
    const id = target.closest("[data-people]")?.dataset.people;
    if (!id) return;
    this.#draft.delete(id);
    this.render();
  }

  /** Write the Judge's table; a failure is said and the draft stays. */
  static async #onSave() {
    if (this.#stored === null) return;
    const map = overrideMap(this.#rows, this.#stored);
    const provider = globalThis.acksExtras?.lib?.services?.get?.("ruledata-import");
    try {
      if (typeof provider?.setOverride !== "function") throw new Error("no provider can write an override");
      await provider.setOverride(PEOPLE_DOC, HOMELAND_TABLE, map, { sourceName: "homeland languages form" });
    } catch (error) {
      console.warn(`${MODULE_ID} | the homeland languages were not kept`, error);
      notifyFault("warn", loc("homeland.saveFailed"));
      return;
    }
    this.#stored = map;
    this.#draft = new Map(Object.entries(map));
    ui.notifications?.info(loc("homeland.saved"));
    this.render();
  }
}

/** Register the form as a restricted settings menu. */
export function registerHomelandLanguagesMenu() {
  game.settings.registerMenu(MODULE_ID, "homelandLanguages", {
    name: `${LANG}.homeland.menuName`,
    label: `${LANG}.homeland.menuLabel`,
    hint: `${LANG}.homeland.menuHint`,
    icon: "fa-solid fa-language",
    type: HomelandLanguagesMenu,
    restricted: true,
  });
}
