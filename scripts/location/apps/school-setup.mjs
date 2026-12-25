// @ts-check
/* global game, foundry */
/**
 * The plain form a Judge sets a gladiator school up on: who keeps it, its
 * picture, and the terms its prices, costs and throws are worked out from. It
 * saves as it is typed in, and an import fills the same fields.
 */
import { LANG_PREFIX, MODULE_ID } from "../constants.mjs";
import { TERM_DICE, TERM_GROUPS } from "../school/fields.mjs";
import { storedSchool, writeSchool } from "../school/store.mjs";
import { bindSockets, socketView } from "../../lib/document-socket.mjs";
import { makeLoc } from "../../lib/util.mjs";

/** @typedef {import("../school/fields.mjs").School} School */
/** @typedef {import("../school/fields.mjs").SchoolPlace} SchoolPlace */
/** @typedef {foundry.applications.api.ApplicationV2.RenderContext} RenderContext */
/** @typedef {foundry.applications.api.ApplicationV2.RenderOptions} RenderOptions */

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const SCHOOL_PREFIX = `${LANG_PREFIX}.school`;
const loc = makeLoc(SCHOOL_PREFIX);

/**
 * The heads of the form, each with its terms.
 * @param {School["terms"]} terms
 */
const groupViews = (terms) => Object.entries(TERM_GROUPS).map(([group, keys]) => {
  const dice = /** @type {Record<string, string | undefined>} */ (TERM_DICE)[group];
  const field = (/** @type {string} */ key, /** @type {boolean} */ text) => {
    const hint = `${SCHOOL_PREFIX}.termHint.${key}`;
    return { key, text, label: loc(`term.${key}`), hint: game.i18n.has(hint) ? game.i18n.localize(hint) : "", value: terms[/** @type {"rent"} */ (key)] };
  };
  return { group, legend: loc(`termHead.${group}`), fields: [...(dice ? [field(dice, true)] : []), ...keys.map((key) => field(key, false))] };
});

/** The heads that stand on each tab. */
const PAGES = Object.freeze({ place: ["town"], fighters: ["taking", "training"], costs: ["month", "staff"], contests: ["renting", "fate"] });

/**
 * Each tab's heads and terms.
 * @param {School["terms"]} terms
 */
function pageViews(terms) {
  const groups = groupViews(terms);
  return Object.fromEntries(Object.entries(PAGES).map(([page, heads]) => [page, groups.filter(({ group }) => heads.includes(group))]));
}

/** The setup form of one place's school. */
export class SchoolSetup extends HandlebarsApplicationMixin(ApplicationV2) {
  /** @override */
  static DEFAULT_OPTIONS = {
    tag: "form",
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-win--form", "acks-extras-win--tall"],
    window: { icon: "fa-solid fa-gear", resizable: true, contentClasses: ["standard-form"] },
    form: { handler: SchoolSetup.#onSubmit, submitOnChange: true, closeOnSubmit: false },
  };

  /** @override */
  static TABS = {
    primary: {
      tabs: [{ id: "place", icon: "fa-solid fa-house" }, { id: "fighters", icon: "fa-solid fa-hand-fist" }, { id: "costs", icon: "fa-solid fa-coins" }, { id: "contests", icon: "fa-solid fa-dice" }],
      initial: "place",
      labelPrefix: `${SCHOOL_PREFIX}.setupTab`,
    },
  };

  /** @override */
  static PARTS = { tabs: { template: "templates/generic/tab-navigation.hbs" }, form: { template: `modules/${MODULE_ID}/templates/location/school-setup.hbs`, templates: [`modules/${MODULE_ID}/templates/lib/bucket.hbs`], scrollable: [".tab.active"] } };

  /** @type {SchoolPlace} */
  #place;

  /** @param {SchoolPlace} place */
  constructor(place) {
    super({ id: `acks-extras-school-setup-${place.id}` });
    this.#place = place;
  }

  /** @override */
  get title() {
    return loc("setupTitle", { place: this.#place.name });
  }

  /**
   * @override
   * @param {RenderOptions} options
   */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const { keeper, art, terms } = storedSchool(this.#place);
    return Object.assign(context, { art, tabs: this._prepareTabs("primary"), pages: pageViews(terms), keeper: socketView({ key: "keeper", legend: loc("keeper"), icon: "fa-user", hint: loc("dropActor"), uuid: keeper, listed: true }) });
  }

  /**
   * @override
   * @param {RenderContext} context
   * @param {RenderOptions} options
   */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    /** @type {Record<string, unknown>} */ (this.#place.apps)[this.id] = this;
  }

  /**
   * @override
   * @param {string} partId
   * @param {HTMLElement} element
   * @param {RenderOptions} options
   */
  _attachPartListeners(partId, element, options) {
    super._attachPartListeners(partId, element, options);
    bindSockets(element, { keeper: {
      takes: (/** @type {{documentName?: string, type?: string}} */ doc) => doc.documentName === "Actor" && ["character", "monster"].includes(doc.type ?? ""),
      refusal: loc("dropActor"),
      choices: () => game.actors.filter((actor) => ["character", "monster"].includes(actor.type)).map(({ uuid, name, img }) => ({ uuid, name, img })),
      write: (/** @type {string} */ uuid) => writeSchool(this.#place, { keeper: uuid }),
    } });
  }

  /**
   * @override
   * @param {RenderOptions} options
   */
  _onClose(options) {
    void super._onClose(options);
    Reflect.deleteProperty(this.#place.apps, this.id);
  }

  /**
   * @this {SchoolSetup}
   * @param {Event} _event
   * @param {HTMLFormElement} _form
   * @param {{object: Record<string, unknown>}} typedIn
   */
  static async #onSubmit(_event, _form, typedIn) {
    const { object } = typedIn;
    if (game.user.isGM) await writeSchool(this.#place, /** @type {Partial<School>} */ (foundry.utils.expandObject(object)));
  }
}

/**
 * Open the setup form of a place's school, or bring it forward.
 * @param {SchoolPlace} place
 */
export function openSchoolSetup(place) {
  const open = foundry.applications.instances.get(`acks-extras-school-setup-${place.id}`);
  if (open?.rendered) open.bringToFront();
  else void new SchoolSetup(place).render({ force: true });
}
