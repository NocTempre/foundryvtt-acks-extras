// @ts-check
/* global game, foundry */
/**
 * The window games are put on from: who pays and how much, what it goes on,
 * and the contests it buys. The town's schools fill it for the sum, or the
 * sponsor picks each side. What does not fit the printed custom is marked and
 * refuses nothing. The plan is kept on the place (`system.games.sponsoring`)
 * until it is paid for, and only a Judge may name a price.
 */
import { LANG_PREFIX, MODULE_ID } from "../constants.mjs";
import { storedGames } from "../games/acts.mjs";
import { ENDS, KINDS, SIDES } from "../games/logic.mjs";
import { fighterAt } from "../games/record.mjs";
import { askSponsor, entrantOf, pricedPlan, schoolsFor } from "../games/sponsor.mjs";
import { kindOfLevel } from "../games/sponsor-logic.mjs";
import { awaits, storedSchool } from "../school/store.mjs";
import { classLevel } from "../../lib/actor-read.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { bindSockets, drawSocket, socketView } from "../../lib/document-socket.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { spendableGp } from "../../lib/money.mjs";
import { fieldHtml } from "../../lib/roll-dialog.mjs";
import { askBoard, asksBoard, rollAction } from "../../lib/throw-dialog.mjs";
import { makeLoc, numOrNull } from "../../lib/util.mjs";

/** @typedef {import("../games/fields.mjs").GamesPlace} GamesPlace */
/** @typedef {import("../games/fields.mjs").Entrant} Entrant */
/** @typedef {import("../games/fields.mjs").Plan} Plan */
/** @typedef {import("../games/sponsor.mjs").Priced} Priced */
/** @typedef {import("../games/sponsor.mjs").PricedMatch} PricedMatch */
/** @typedef {foundry.applications.api.ApplicationV2.RenderContext} RenderContext */
/** @typedef {foundry.applications.api.ApplicationV2.RenderOptions} RenderOptions */
/** @typedef {{handler: (this: SponsorWindow, event: Event, target: HTMLElement) => Promise<void>, buttons: number[]}} RollPress */

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const SPONSOR_PREFIX = `${LANG_PREFIX}.sponsor`;
const loc = makeLoc(SPONSOR_PREFIX);
const PARTS_FOLDER = `modules/${MODULE_ID}/templates/location`;
const WHOLE = 100;

/** @param {number | null} gp */
const orDash = (gp) => (gp === null ? "–" : gpText(gp));

/** Whether a dropped document may stand in a contest. */
const isActor = (/** @type {{documentName?: string, type?: string}} */ doc) => doc.documentName === "Actor" && ["character", "monster"].includes(doc.type ?? "");

/** The world's people and creatures a socket offers. */
const actorChoices = () => game.actors.filter((actor) => ["character", "monster"].includes(actor.type) && actor.isOwner).map(({ uuid, name, img }) => ({ uuid, name, img }));

/**
 * One entrant as a side's row draws it.
 * @param {Priced} entrant
 */
const entrantView = ({ id, kind, count, name, uuid, price, coin }) => ({
  id, img: fighterAt(uuid)?.img ?? "",
  name: count > 1 ? `${count} ${name}` : fighterAt(uuid)?.name ?? name,
  kind: loc(`${count > 1 ? "kind" : "one"}.${kind}`),
  price: orDash(price), own: !coin,
});

/**
 * One planned contest as the window draws it.
 * @param {PricedMatch} match
 * @param {number} index
 */
const matchView = (match, index) => ({
  id: match.id, index, ends: match.ends, cost: orDash(match.cost), n: index + 1,
  sides: SIDES.map((side) => ({ side, label: loc(`side.${side}`), value: match[side].length > 0 ? orDash(match.values[side]) : "", people: match[side].map(entrantView) })),
  warnings: match.warnings.map((key) => ({ text: loc(`warn.${key}`), tip: loc(`warnTip.${key}`) })),
});

/** The window over one place's sponsored games. */
class SponsorWindow extends HandlebarsApplicationMixin(ApplicationV2) {
  /** @override */
  static DEFAULT_OPTIONS = {
    tag: "form",
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-sponsor", "acks-extras-win--board", "acks-extras-least--page"],
    window: { icon: "fa-solid fa-crown", resizable: true, contentClasses: ["standard-form"] },
    form: { handler: SponsorWindow.#onSubmit, submitOnChange: true, closeOnSubmit: false },
    actions: {
      schoolsChoose: SponsorWindow.#schoolsChoose,
      addMatch: SponsorWindow.#addMatch,
      dropMatch: SponsorWindow.#dropMatch,
      addEntrant: SponsorWindow.#editEntrant,
      editEntrant: SponsorWindow.#editEntrant,
      dropEntrant: SponsorWindow.#dropEntrant,
      holdGames: /** @type {RollPress} */ (rollAction(SponsorWindow.#hold)),
    },
  };

  /** @override */
  static TABS = {
    primary: { tabs: [{ id: "budget", icon: "fa-solid fa-coins" }, { id: "matches", icon: "fa-solid fa-hand-fist" }], initial: "budget", labelPrefix: `${SPONSOR_PREFIX}.tab` },
  };

  /** @override */
  static PARTS = {
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    budget: { template: `${PARTS_FOLDER}/sponsor-budget.hbs`, templates: [`modules/${MODULE_ID}/templates/lib/bucket.hbs`], scrollable: [""] },
    matches: { template: `${PARTS_FOLDER}/sponsor-matches.hbs`, scrollable: [""] },
    foot: { template: `${PARTS_FOLDER}/sponsor-foot.hbs` },
  };

  /** @type {GamesPlace} */
  #place;

  /** @param {GamesPlace} place */
  constructor(place) {
    super({ id: `acks-extras-sponsor-${place.id}` });
    this.#place = place;
  }

  /** @override */
  get title() {
    return loc("title", { place: this.#place.name });
  }

  /**
   * @override
   * @param {RenderOptions} options
   */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const priced = pricedPlan(this.#place);
    const { plan, matches, known, cost, coin, least, families, days } = priced;
    const purse = fighterAt(plan.who);
    const left = (plan.budget ?? 0) - known;
    return Object.assign(context, {
      tabs: this._prepareTabs("primary"), plan,
      judge: game.user.isGM,
      who: socketView({ key: "who", legend: loc("who"), icon: "fa-user", hint: loc("dropActor"), uuid: plan.who, listed: true }),
      purse: purse?.isOwner ? loc("purse", { gp: gpText(spendableGp(/** @type {never} */ (purse))) }) : "",
      least: least === null ? "" : loc("least", { gp: gpText(least), families }),
      belowLeast: least !== null && plan.budget !== null && plan.budget < least,
      kinds: KINDS.map((kind) => ({ kind, label: loc(`kind.${kind}`), share: plan.shares[kind], spent: gpText(priced.spentOn(kind)), part: known > 0 ? `${Math.round((priced.spentOn(kind) * WHOLE) / known)}%` : "" })),
      endsChoices: Object.fromEntries(ENDS.filter((one) => one !== "").map((one) => [one, game.i18n.localize(`${LANG_PREFIX}.games.endsIs.${one}`)])),
      matches: matches.map(matchView),
      schools: schoolsFor(this.#place).length,
      days: days > 1 ? loc("daysLine", { n: days }) : "",
      cost: loc("costLine", { gp: orDash(cost), coin: orDash(coin) }),
      left: plan.budget === null ? "" : loc(left < 0 ? "over" : "left", { gp: gpText(Math.abs(left)) }),
      over: left < 0 && plan.budget !== null,
      ready: matches.length > 0,
    });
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
    bindSockets(element, { who: { takes: isActor, refusal: loc("dropActor"), choices: actorChoices, write: (/** @type {string} */ uuid) => this.#write({ who: uuid }) } });
  }

  /**
   * @override
   * @param {RenderOptions} options
   */
  _onClose(options) {
    void super._onClose(options);
    Reflect.deleteProperty(this.#place.apps, this.id);
  }

  /** The plan as it is kept now. */
  get #plan() {
    return storedGames(this.#place).sponsoring.plan;
  }

  /** @param {Partial<Plan>} patch */
  #write(patch) {
    return askSponsor(this.#place, "plan", { plan: { ...this.#plan, ...patch } });
  }

  /**
   * Which contest, side and entrant a control stands in.
   * @param {HTMLElement} target
   */
  #at(target) {
    const near = (/** @type {string} */ key) => /** @type {HTMLElement | null} */ (target.closest(`[data-${key}]`))?.dataset[key] ?? "";
    const match = this.#plan.matches.find(({ id }) => id === near("match"));
    const side = near("side") === "b" ? /** @type {const} */ ("b") : /** @type {const} */ ("a");
    return { match, side, entrant: match?.[side].find(({ id }) => id === near("entrant")) ?? null };
  }

  /**
   * @this {SponsorWindow}
   * @param {Event} _event
   * @param {HTMLFormElement} _form
   * @param {{object: Record<string, unknown>}} typedIn
   */
  static async #onSubmit(_event, _form, typedIn) {
    const { matchEnds = {}, ...typed } = /** @type {Partial<Plan> & {matchEnds?: Record<string, string>}} */ (foundry.utils.expandObject(typedIn.object));
    const plan = this.#plan;
    await this.#write({ ...typed, shares: { ...plan.shares, ...typed.shares }, matches: plan.matches.map((match) => ({ ...match, ends: matchEnds[match.id] ?? match.ends })) });
  }

  /** @this {SponsorWindow} */
  static async #schoolsChoose() {
    if (this.#plan.matches.length > 0 && !(await confirmDelete({ text: loc("replace") }))) return;
    if (await askSponsor(this.#place, "draw")) this.changeTab("matches", "primary");
  }

  /** @this {SponsorWindow} */
  static async #addMatch() {
    const { matches, ends } = this.#plan;
    await this.#write({ matches: [...matches, { id: foundry.utils.randomID(), ends, a: [], b: [] }] });
  }

  /**
   * @this {SponsorWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #dropMatch(_event, target) {
    const { match } = this.#at(target);
    if (match) await this.#write({ matches: this.#plan.matches.filter(({ id }) => id !== match.id) });
  }

  /**
   * @this {SponsorWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #editEntrant(_event, target) {
    const { match, side, entrant } = this.#at(target);
    if (!match) return;
    const made = await askEntrant(this.#place, entrant);
    if (!made) return;
    const put = (/** @type {Entrant[]} */ rows) => (entrant ? rows.map((one) => (one.id === made.id ? made : one)) : [...rows, made]);
    // A creature's or a prisoner's contest starts as one to the death (AXIOMS 4); the choice beside it still changes that.
    const deadly = (/** @type {Entrant | null} */ one) => one?.kind === "creature" || one?.kind === "prisoner";
    const ends = deadly(made) && !deadly(entrant) ? "death" : match.ends;
    await this.#write({ matches: this.#plan.matches.map((one) => (one.id === match.id ? { ...one, ends, [side]: put(one[side]) } : one)) });
  }

  /**
   * @this {SponsorWindow}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #dropEntrant(_event, target) {
    const { match, side, entrant } = this.#at(target);
    if (match && entrant) await this.#write({ matches: this.#plan.matches.map((one) => (one.id === match.id ? { ...one, [side]: one[side].filter(({ id }) => id !== entrant.id) } : one)) });
  }

  /**
   * @this {SponsorWindow}
   * @param {Event} event
   */
  static async #hold(event) {
    const { coin } = pricedPlan(this.#place);
    const asks = game.user.isGM && (asksBoard(event) || coin === null);
    if (asksBoard(event) && !asks) return;
    const said = asks ? /** @type {{cost: number} | null} */ (await askBoard({
      title: loc("holdTitle"),
      content: fieldHtml({ name: "cost", label: loc("coin"), value: coin ?? "", hint: loc("coinHint") }),
      read: (valueOf) => ({ cost: Math.max(0, numOrNull(valueOf("cost")) ?? 0) }),
      once: { icon: "fa-solid fa-coins", label: loc("hold") },
      cancel: true,
    })) : {};
    if (said && await askSponsor(this.#place, "hold", said)) await this.close();
  }
}

/** The choice of somebody who is no school's fighter. */
const NO_SCHOOL = "";

/**
 * The town's fighters who may still be sent, as entrants; one already in the plan is left out.
 * @param {GamesPlace} place
 * @param {Entrant | null} held the entrant being changed, who stays among them
 */
function toRent(place, held) {
  const { plan, championAt } = storedGames(place).sponsoring;
  const taken = new Set(plan.matches.flatMap(({ a, b }) => [...a, ...b]).filter(({ id }) => id !== held?.id).map(({ uuid }) => uuid));
  return schoolsFor(place).flatMap((one) => {
    const school = storedSchool(one);
    return school.fighters.filter((row) => row.state === "ready" && fighterAt(row.uuid) && !awaits(row) && !taken.has(row.uuid)).map((row) => {
      const entrant = entrantOf(one.uuid, row, school.terms, championAt);
      return { entrant, label: loc("fighterOf", { name: entrant.name, kind: loc(`one.${entrant.kind}`), school: one.name }) };
    });
  });
}

/** Somebody new, before anything is said of them. */
const NOBODY = Object.freeze({ id: "", kind: "ordinary", count: 1, name: "", uuid: "", school: "", worth: null, rent: null, own: false });

/**
 * One of a side's people: a school's fighter, an actor, or so many of a name.
 * @param {GamesPlace} place
 * @param {Entrant | null} held
 * @returns {Promise<Entrant | null>}
 */
function askEntrant(place, held) {
  const { championAt } = storedGames(place).sponsoring;
  const rented = toRent(place, held);
  const judge = game.user.isGM;
  const was = held ?? NOBODY;
  const start = was.school ? was.uuid : NO_SCHOOL;
  let uuid = was.school ? "" : was.uuid;
  return askBoard({
    title: loc(held ? "editEntrant" : "addEntrant"),
    content: [
      fieldHtml({ name: "fighter", kind: "select", label: loc("fromSchool"), value: start, options: [{ value: NO_SCHOOL, label: loc("noSchool") }, ...rented.map(({ entrant, label }) => ({ value: entrant.uuid, label }))] }),
      `<fieldset data-others${start === NO_SCHOOL ? "" : " hidden"}><legend>${loc("someoneElse")}</legend><div data-actor></div>`,
      fieldHtml({ name: "name", kind: "text", label: loc("name"), value: was.name }),
      fieldHtml({ name: "count", label: loc("count"), value: was.count }),
      fieldHtml({ name: "kind", kind: "select", label: loc("what"), value: was.kind, options: KINDS.map((kind) => ({ value: kind, label: loc(`one.${kind}`) })) }),
      fieldHtml({ name: "own", kind: "checkbox", label: loc("own"), value: was.own, hint: loc("ownHint") }),
      ...(judge ? [fieldHtml({ name: "worth", label: loc("worth"), value: was.worth ?? "", hint: loc("worthHint") })] : []),
      "</fieldset>",
      ...(judge ? [fieldHtml({ name: "rent", label: loc("rent"), value: was.rent ?? "", hint: loc("rentHint") })] : []),
    ].join(""),
    read: (valueOf) => {
      const id = was.id || foundry.utils.randomID();
      const figure = (/** @type {"worth" | "rent"} */ key) => {
        const typed = judge ? numOrNull(valueOf(key)) : was[key];
        return typed === null ? null : Math.max(0, typed);
      };
      const picked = rented.find(({ entrant }) => entrant.uuid === valueOf("fighter"));
      if (picked) return { ...picked.entrant, id, rent: figure("rent") };
      const name = [valueOf("name")?.trim(), fighterAt(uuid)?.name].find(Boolean) ?? loc("nameless");
      const count = uuid ? 1 : Math.max(1, Math.round(numOrNull(valueOf("count")) ?? 1));
      return { id, kind: valueOf("kind") ?? "ordinary", count, name, uuid, school: "", worth: figure("worth"), rent: figure("rent"), own: Boolean(valueOf("own")) };
    },
    once: { icon: "fa-solid fa-check", label: loc("keep") },
    cancel: true,
    render: (_event, { element }) => {
      const box = /** @type {HTMLElement | null} */ (element.querySelector("[data-actor]"));
      const put = (/** @type {string} */ key, /** @type {string} */ value) => {
        const field = /** @type {HTMLInputElement | null} */ (element.querySelector(`[name="${key}"]`));
        if (field) field.value = value;
      };
      const draw = async () => {
        if (!box) return;
        await drawSocket(box, socketView({ key: "entrant", legend: loc("actor"), icon: "fa-user", hint: loc("dropActor"), uuid, listed: true }), {
          takes: isActor, refusal: loc("dropActor"), choices: actorChoices,
          write: async (to, doc) => {
            uuid = to;
            const actor = /** @type {Actor.Stored | null} */ (/** @type {unknown} */ (doc ?? null));
            if (actor) put("name", actor.name);
            if (actor) put("kind", actor.type === "monster" ? "creature" : kindOfLevel(classLevel(/** @type {never} */ (actor)) || 0, championAt));
            await draw();
          },
        });
      };
      draw().catch(console.error);
      element.querySelector('[name="fighter"]')?.addEventListener("change", (event) => {
        element.querySelector("[data-others]")?.toggleAttribute("hidden", /** @type {HTMLSelectElement} */ (event.target).value !== NO_SCHOOL);
      });
    },
  });
}

/**
 * Open the window a place's games are sponsored from, or bring it forward.
 * @param {GamesPlace} place
 */
export function openSponsor(place) {
  const open = foundry.applications.instances.get(`acks-extras-sponsor-${place.id}`);
  if (open?.rendered) open.bringToFront();
  else void new SponsorWindow(place).render({ force: true });
}
