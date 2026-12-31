/* global game, ui, foundry, Roll */
/**
 * DemandGenerator: the Judge's window for generating a market's base demand
 * (JJ 199-202, Step 7 A-D) for every good in the merchandise catalogue.
 *
 * The window keeps its working state on the instance and writes nothing until
 * Apply. Step A's roll per good is stored so a regeneration repeats, and the
 * Judge may edit any cell; Step C's picks come from the imported land-revenue
 * table's counts, drawn on the merchandise items' random bands or chosen by
 * hand. B and D read the environment and racial columns of the merchandise
 * items themselves. The preview shows each step per good and the base that
 * Apply writes through `applyGenerated`, which never touches the Judge's pinned
 * overrides.
 *
 * The state form submits on change and re-renders. Each step is a page, and the
 * footer stays pinned outside them.
 */
import { MODULE_ID, LANG } from "../constants.mjs";
import { DEMAND_AGE_HEADERS_SETTING } from "../merchandise-keys.mjs";
import { merchandiseCatalog } from "../engine/merchandise.mjs";
import { baseDemandRoll } from "../engine/printed.mjs";
import { marketSets, refuseSay } from "../rules.mjs";
import { applyGenerated } from "../engine/demand.mjs";
import { refusalText } from "../engine/refusal.mjs";
import {
  RANDOM_GOOD_DIE,
  AGE_BANDS,
  DEMAND_WATER,
  DEMAND_BIOMES,
  DEMAND_ELEVATIONS,
  baseDemand,
  demandGoods,
  racesOf,
  landRevenueCounts,
  drawLandPicks,
  hasRandomBands,
} from "../rules/demand.mjs";
import { optTable } from "../../lib/tables.mjs";
import { PicksMixin } from "../../lib/picks.mjs";
import { RulesMixin } from "../../lib/rules/rules-mixin.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

const DEMAND_PREFIX = `${LANG}.demand`;
const t = makeLoc(DEMAND_PREFIX);
const TEMPLATES = `modules/${MODULE_ID}/templates/markets`;
const envLabel = (key) => game.i18n.localize(`${LANG}.merchandise.env.${key}`);

/** The age-band header text the merchandise import wrote, by column key; empty before an import. */
function ageHeaders() {
  try {
    return game.settings.get(MODULE_ID, DEMAND_AGE_HEADERS_SETTING) ?? {};
  } catch {
    return {};
  }
}

/** A whole-number input's value, or null when it is blank or not a number. */
function wholeOrNull(value) {
  if (value === "" || value == null) return null;
  const n = Math.trunc(Number(value));
  return Number.isFinite(n) ? n : null;
}

/** The land-revenue counts for a revenue, or null when the table is unread or names no such row. */
function countsFor(revenueGp) {
  if (revenueGp == null) return null;
  const rows = optTable("demand", "landRevenueProse")?.rows;
  return typeof rows === "string" ? landRevenueCounts(rows, revenueGp) : null;
}

/** One d100 for a random-merchandise draw. */
const rollGood = async () => (await new Roll(`1d${RANDOM_GOOD_DIE}`).evaluate()).total;

/** The Judge's window for generating a market's base demand; see the file header. */
export class DemandGenerator extends RulesMixin(PicksMixin(HandlebarsApplicationMixin(ApplicationV2))) {
  /**
   * @param {object} o
   * @param {Actor} o.location  The market location the result is written to.
   * @param {Application} [o.sheet]  The sheet to re-render after Apply.
   */
  constructor({ location, sheet = null, ...options } = {}) {
    super(options);
    this.location = location;
    this.sheet = sheet;
    // Never `this.state`: ApplicationV2 defines `state` as a getter, and the
    // assignment throws before the window can open.
    this.draft = DemandGenerator.#initialState(location);
    /** Race keys as last listed, so a checkbox index names the same race on submit. */
    this.raceKeys = [];
    /** Catalogue keys as last listed, so a roll cell's index names the same good on submit. */
    this.goodKeys = [];
  }

  static DEFAULT_OPTIONS = {
    id: "acks-extras-markets-demand-generator-{id}",
    tag: "form",
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-markets-generator", "acks-extras-win--board", "acks-extras-win--tall", "acks-extras-least--page"],
    window: { resizable: true, icon: "fas fa-dice", contentClasses: ["standard-form"] },
    form: { handler: DemandGenerator.#onForm, submitOnChange: true, closeOnSubmit: false },
    actions: {
      addPick: DemandGenerator.#onAddPick,
      removePick: DemandGenerator.#onRemovePick,
      clearPicks: DemandGenerator.#onClearPicks,
      // The presses that read the catalogue are entries of its set, refused while it loads.
      ...marketSets.generator.actions({ rollA: DemandGenerator.#onRollA, rollPicks: DemandGenerator.#onRollPicks, apply: DemandGenerator.#onApply }, { refuse: refuseSay }),
    },
  };

  static TABS = {
    primary: {
      tabs: [
        { id: "settlement", icon: "fa-solid fa-city" },
        { id: "races", icon: "fa-solid fa-people-group" },
        { id: "land", icon: "fa-solid fa-mountain-sun" },
        { id: "goods", icon: "fa-solid fa-boxes-stacked" },
      ],
      initial: "settlement",
      labelPrefix: `${DEMAND_PREFIX}.tab`,
    },
  };

  static PARTS = {
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    settlement: { template: `${TEMPLATES}/demand-generator.hbs`, scrollable: [""] },
    races: { template: `${TEMPLATES}/demand-generator-races.hbs`, scrollable: [""] },
    land: { template: `${TEMPLATES}/demand-generator-land.hbs`, scrollable: [".acks-extras-page__list"] },
    goods: { template: `${TEMPLATES}/demand-generator-goods.hbs`, scrollable: [".acks-extras-page__list"] },
    foot: { template: `${TEMPLATES}/demand-generator-foot.hbs` },
  };

  get title() {
    return t("title", { location: this.location.name });
  }

  /** The window's starting inputs: the market's stored profile, so a regeneration repeats its rolls and picks. */
  static #initialState(location) {
    const profile = location.system.market.goods.dmProfile;
    const a = {};
    for (const row of profile?.rolls ?? []) a[row.category] = Number(row.a) || 0;
    return {
      ageBand: profile?.ageBand ?? null,
      water: new Set(profile?.water),
      biome: new Set(profile?.biome),
      elevation: profile?.elevation ?? null,
      landRevenueGp: profile?.landRevenueGp ?? null,
      races: new Set(profile?.races),
      a,
      picks: (profile?.landPicks ?? []).map((p) => ({ category: p.category, delta: Number(p.delta) || 0 })),
      pickDelta: null,
    };
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const s = this.draft;
    context.tabs = this._prepareTabs("primary");
    const headers = ageHeaders();
    context.ageOptions = [
      { value: "", label: t("none"), selected: s.ageBand == null },
      ...AGE_BANDS.map((n) => ({ value: n, label: headers[`age${n}`] || game.i18n.format(`${LANG}.merchandise.env.age`, { n }), selected: s.ageBand === n })),
    ];
    context.waterBoxes = DEMAND_WATER.map((key) => ({ key, label: envLabel(key), checked: s.water.has(key) }));
    context.biomeBoxes = DEMAND_BIOMES.map((key) => ({ key, label: envLabel(key), checked: s.biome.has(key) }));
    context.elevationOptions = [
      { value: "", label: t("none"), selected: !s.elevation },
      ...DEMAND_ELEVATIONS.map((key) => ({ value: key, label: envLabel(key), selected: s.elevation === key })),
    ];
    return context;
  }

  /**
   * The races, the land picks, the goods and Apply, once the catalogue and the land-revenue table have settled.
   * @override
   * @param {string} partId
   * @param {object} shared
   */
  _prepareRulesPart(partId, shared) {
    const build = /** @type {((catalog: object[]) => object) | undefined} */ ({ races: this.#racesContext, land: this.#landContext, goods: this.#goodsContext, foot: DemandGenerator.#footContext }[partId]);
    if (!build) return Promise.resolve(shared);
    const catalog = demandGoods(merchandiseCatalog());
    return Promise.resolve({ ...shared, ...build.call(this, catalog) });
  }

  /** @param {object[]} catalog */
  static #footContext(catalog) {
    return { hasCatalog: catalog.length > 0 };
  }

  /** @param {object[]} catalog */
  #racesContext(catalog) {
    this.raceKeys = racesOf(catalog);
    return { raceBoxes: this.raceKeys.map((key, index) => ({ index, label: key, checked: this.draft.races.has(key) })) };
  }

  /** @param {object[]} catalog */
  #landContext(catalog) {
    const s = this.draft;
    const counts = countsFor(s.landRevenueGp);
    const labelOf = new Map(catalog.map((row) => [row.key, row.label]));
    return {
      landRevenueGp: s.landRevenueGp ?? "",
      countsLine: counts
        ? t("counts", { plus: counts.plus, plusDelta: signed(counts.plusDelta), minus: counts.minus, minusDelta: signed(counts.minusDelta) })
        : "",
      canRollPicks: Boolean(counts) && hasRandomBands(catalog),
      picks: s.picks.map((p, index) => ({ index, label: labelOf.get(p.category) ?? p.category, delta: signed(p.delta) })),
      goodOptions: catalog.map((row) => ({ value: row.key, label: row.label })),
      pickDelta: s.pickDelta ?? "",
    };
  }

  /** @param {object[]} catalog */
  #goodsContext(catalog) {
    const s = this.draft;
    this.goodKeys = catalog.map((row) => row.key);
    const landDeltas = new Map();
    for (const p of s.picks) landDeltas.set(p.category, (landDeltas.get(p.category) ?? 0) + p.delta);
    const rows = catalog.map((row, index) => {
      const step = baseDemand({
        environment: row.environment,
        ageBand: s.ageBand,
        water: [...s.water],
        biome: [...s.biome],
        elevation: s.elevation,
        racial: row.racial,
        races: [...s.races],
        a: s.a[row.key] ?? 0,
        landDelta: landDeltas.get(row.key) ?? 0,
      });
      return {
        index,
        label: row.label,
        a: step.a,
        b: step.b == null ? t("noEnvironment") : signed(step.b),
        c: signed(step.c),
        d: signed(step.d),
        base: signed(step.base),
      };
    });
    return { rows, stepARoll: baseDemandRoll() };
  }

  /** Copy the form's inputs into the working state, then redraw the preview. */
  static async #onForm(event, _form, formData) {
    const d = foundry.utils.expandObject(formData.object);
    const s = this.draft;
    s.ageBand = wholeOrNull(d.ageBand);
    s.water = new Set(DEMAND_WATER.filter((key) => d.water?.[key]));
    s.biome = new Set(DEMAND_BIOMES.filter((key) => d.biome?.[key]));
    s.elevation = d.elevation || null;
    // A page not built yet sends none of its fields, and its state is left alone.
    if (d.landRevenueGp !== undefined) {
      const revenue = d.landRevenueGp === "" || d.landRevenueGp === null ? null : Number(d.landRevenueGp);
      s.landRevenueGp = Number.isFinite(revenue) ? revenue : null;
    }
    if (d.race) s.races = new Set(this.raceKeys.filter((_, i) => d.race?.[i]));
    for (const [i, key] of this.goodKeys.entries()) {
      const value = d.a?.[i];
      if (value !== undefined) s.a[key] = Math.trunc(Number(value) || 0);
    }
    s.pickDelta = wholeOrNull(d.pickDelta);
    // The typed change is read by Add pick; redrawing on its change would
    // replace the button under the click.
    if (event?.target?.name === "pickDelta") return;
    await this.render();
  }

  /** Roll Step A for every good and store the results. */
  static async #onRollA() {
    const formula = baseDemandRoll();
    if (!formula) return;
    for (const key of this.goodKeys) this.draft.a[key] = (await new Roll(formula).evaluate()).total;
    await this.render();
  }

  /** Draw Step C's picks from the imported counts on the random bands. */
  static async #onRollPicks() {
    const counts = countsFor(this.draft.landRevenueGp);
    if (!counts) return;
    const catalog = demandGoods(merchandiseCatalog());
    if (!hasRandomBands(catalog)) return void notifyGuidance("warn", t("noBands"));
    const { picks, short } = await drawLandPicks(catalog, counts, rollGood);
    this.draft.picks = picks;
    if (short) notifyGuidance("warn", t("drawShort", { n: short }));
    await this.render();
  }

  /** Add one hand-picked good with the signed change typed beside it. */
  static async #onAddPick() {
    const category = this.element.querySelector("[data-pick='pickCategory']")?.value;
    const delta = wholeOrNull(this.element.querySelector("[name='pickDelta']")?.value);
    if (!category || !delta) return void notifyGuidance("warn", t("pickNeeds"));
    this.draft.picks.push({ category, delta });
    this.draft.pickDelta = null;
    await this.render();
  }

  /** Remove one pick by its position. */
  static async #onRemovePick(_event, target) {
    this.draft.picks.splice(Number(target.dataset.index), 1);
    await this.render();
  }

  /** Drop every pick. */
  static async #onClearPicks() {
    this.draft.picks = [];
    await this.render();
  }

  /** Confirm where a base already exists, then write the generated base. */
  static async #onApply() {
    if (!game.user.isGM) return;
    const goods = this.location.system.market.goods;
    const source = goods.dmProfile?.source;
    const hasBase = (goods.demand ?? []).length > 0;
    if (source || hasBase) {
      const escape = foundry.utils.escapeHTML;
      const body = source ? t("confirmSource", { book: escape(source.book ?? ""), page: escape(source.page ?? "") }) : t("confirmBase");
      const ok = await foundry.applications.api.DialogV2.confirm({
        classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
        window: { title: t("confirmTitle") },
        content: `<p>${body}</p><p>${escape(t("confirmOverrides"))}</p>`,
        yes: { default: false },
      });
      if (!ok) return;
    }
    const s = this.draft;
    const landDeltas = new Map();
    for (const p of s.picks) landDeltas.set(p.category, (landDeltas.get(p.category) ?? 0) + p.delta);
    const catalog = demandGoods(merchandiseCatalog());
    const results = catalog.map((row) => ({
      category: row.key,
      base: baseDemand({
        environment: row.environment,
        ageBand: s.ageBand,
        water: [...s.water],
        biome: [...s.biome],
        elevation: s.elevation,
        racial: row.racial,
        races: [...s.races],
        a: s.a[row.key] ?? 0,
        landDelta: landDeltas.get(row.key) ?? 0,
      }).base,
    }));
    const result = await applyGenerated(this.location, {
      profile: {
        ageBand: s.ageBand,
        water: [...s.water],
        biome: [...s.biome],
        elevation: s.elevation,
        landRevenueGp: s.landRevenueGp,
        races: [...s.races],
        rolls: catalog.map((row) => ({ category: row.key, a: s.a[row.key] ?? 0 })),
        landPicks: s.picks,
      },
      results,
    });
    if (result?.error) {
      const text = refusalText(result.error, result);
      if (text) notifyGuidance("warn", text);
      return;
    }
    ui.notifications.info(t("applied", { n: result.written }));
    this.sheet?.render();
    await this.close();
  }
}

/**
 * Open the generator for a market location. GM only.
 * @param {Actor} location
 * @param {Application} [sheet]  Re-rendered after Apply.
 * @returns {DemandGenerator|null}
 */
export function openDemandGenerator(location, sheet = null) {
  if (!game.user.isGM) return null;
  const app = new DemandGenerator({ location, sheet });
  app.render(true);
  return app;
}
