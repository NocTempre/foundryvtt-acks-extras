/* global game, foundry, ui, Roll, CONST, Hooks, Actor */
/**
 * The occupants window: one place's roster rows and stacks as a table to tick, count and press
 * Place on, over the viewed scene, with Recall beside it. It stores nothing: ticks, counts and
 * hit points live on the instance until a press reads them, and every press redraws from
 * `occupantsState`, so what the window shows is what the documents hold. The rules and the
 * writes are `../occupants.mjs`; this file asks for them and says what they answered. One window
 * per place, following the scene in view.
 */
import { LANG_PREFIX, LOCATION_TYPE, MODULE_ID } from "../constants.mjs";
import { placeRefusal } from "../occupants-logic.mjs";
import { SIDE_OWN, anchorsOf, freeSquares, hpFigures, occupantsState, pinScenes, placeOccupants, recallOccupants, stackWords } from "../occupants.mjs";
import { countKey, makeLoc } from "../../lib/util.mjs";
import { writeOnChange } from "../../lib/press-safe-change.mjs";
import { notifyFault, notifyGuidance } from "../../lib/notify.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

const OUT_PREFIX = `${LANG_PREFIX}.out`;
const say = makeLoc(OUT_PREFIX);

/** One window per place: its id. */
const idOf = (place) => `acks-extras-occupants-${place.id}`;

/** How many whole bodies a count field holds: no fewer than none, no more than `max`. */
const wholeCount = (value, max = Infinity) => Math.min(max, Math.max(0, Math.floor(Number(value) || 0)));

/** The window over one place's occupants. */
export class OccupantsWindow extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-holder", "acks-extras-scroll", "acks-extras-occupants", "acks-extras-flush", "acks-extras-win--form", "acks-extras-win--tall"],
    window: { icon: "fa-solid fa-people-group", resizable: true },
    actions: {
      placeOut: OccupantsWindow.#onPlace,
      recallOut: OccupantsWindow.#onRecall,
      rollCount: OccupantsWindow.#onRollCount,
      viewScene: OccupantsWindow.#onViewScene,
    },
  };

  // The body is its own scroller; the footer is a second part so Place and Recall never scroll away.
  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/location/occupants.hbs`, scrollable: [""] },
    footer: { template: `modules/${MODULE_ID}/templates/location/occupants-footer.hbs` },
  };

  #place;
  #scene = null;
  #anchor = null;
  #hidden = true;
  #side = SIDE_OWN;
  /** Key of a line → what the seat set on it: `{tick, count, hp}`. Cleared after a press and when the scene or the anchor changes. */
  #rows = new Map();
  /** The lines the last draw made, which a press reads picks from. */
  #lines = [];
  #busy = false;

  /**
   * @param {object} options
   * @param {Actor} options.place a place; an unlinked token's actor stands for the world place it is a copy of
   * @param {Scene|null} [options.scene] the scene it opens on; the scene in view where none
   */
  constructor({ place, scene = null, ...options } = {}) {
    const world = place?.isToken ? (place.token?.baseActor ?? place) : place;
    super({ ...options, id: idOf(world) });
    this.#place = world;
    this.#scene = scene;
  }

  /** The place this window is for. */
  get place() {
    return this.#place;
  }

  /** @override */
  get title() {
    return say("title", { place: this.#place.name });
  }

  /** Point the window at another scene; its anchor and what was set on its rows are dropped. */
  setScene(scene) {
    if (scene?.id === this.#scene?.id) return;
    this.#scene = scene;
    this.#anchor = null;
    this.#rows.clear();
  }

  /** Redraw from the documents, as a press does; a press in progress redraws when it settles. */
  refresh() {
    return this.rendered && !this.#busy ? this.render() : Promise.resolve(this);
  }

  /** The scene in use: the one set, while it stands, else the one in view. */
  #sceneNow() {
    const scene = this.#scene && game.scenes.has(this.#scene.id) ? this.#scene : (game.scenes.viewed ?? null);
    if (scene?.id !== this.#scene?.id) this.setScene(scene);
    return scene;
  }

  /** What the seat has set on a line, made from its defaults the first time the line is seen. */
  #entry(key, defaults, live) {
    live.add(key);
    let entry = this.#rows.get(key);
    if (!entry) {
      entry = defaults();
      this.#rows.set(key, entry);
    }
    return entry;
  }

  /** @override */
  async _prepareContext() {
    const place = this.#place;
    const scene = this.#sceneNow();
    const isGM = game.user.isGM;
    const ownedUuids = isGM ? [] : game.actors.filter((a) => a.isOwner).map((a) => a.uuid);
    const canCreate = Actor.canUserCreate(game.user);
    const state = await occupantsState(place, { scene, isGM, ownedUuids });

    const anchors = scene ? anchorsOf(place, scene) : [];
    if (anchors.every((a) => !(a.key === this.#anchor))) this.#anchor = anchors[0]?.key ?? null;
    const pins = anchors.filter((a) => a.kind === "pin");
    const anchorLabel = (a) => (a.kind === "pin" ? say("pinHere") + (pins.length > 1 ? ` (${pins.indexOf(a) + 1})` : "") : say({ region: "region", map: "wholeMap", view: "myView" }[a.kind]));
    const free = scene && this.#anchor ? freeSquares(place, scene, this.#anchor) : null;

    // Counts start at what the room's squares hold, in table order; the rest stays in the group.
    let budget = free ? free.free : Infinity;
    const live = new Set();
    const lines = [];
    for (const row of state.rows) {
      const first = lines.length;
      if (row.kind === "group") {
        for (const s of row.stacks) {
          const key = `s:${s.group}:${s.key}`;
          const entry = this.#entry(key, () => {
            const count = s.ticked ? wholeCount(s.available, Math.max(0, budget)) : s.available;
            return { tick: s.ticked, count, hp: "" };
          }, live);
          if (entry.tick) budget -= entry.count;
          lines.push({
            key,
            pick: { group: s.group, stack: s.key },
            kind: "stack",
            name: s.label,
            img: s.img || row.img,
            sub: say("ofGroup", { group: row.name }),
            tick: entry.tick && s.available > 0,
            disabled: s.available <= 0,
            showCount: true,
            count: wholeCount(entry.count, s.available),
            max: s.available,
            countTip: say("countTipStack"),
            status: stackWords(s),
            notes: "",
          });
        }
      } else if (row.kind === "missing") {
        lines.push({ key: `r:${row.index}:${row.uuid}`, kind: "missing", name: row.name, img: row.img, sub: "", tick: false, disabled: true, status: say("missing"), notes: "" });
      } else {
        const key = `r:${row.index}:${row.uuid}`;
        const person = row.kind === "person";
        const barred = !person && !canCreate;
        const entry = this.#entry(key, () => {
          const tick = row.ticked && !barred;
          const count = person ? 1 : wholeCount(row.quantity, Math.max(0, budget));
          return { tick, count, hp: row.hp.join(", ") };
        }, live);
        if (entry.tick) budget -= person ? 1 : entry.count;
        lines.push({
          key,
          pick: { row: row.index, uuid: row.uuid },
          kind: row.kind,
          name: row.name,
          img: row.img,
          sub: say(person ? "kindPerson" : "kindCreature"),
          tick: entry.tick && !barred,
          disabled: barred,
          showCount: !person,
          count: entry.count,
          countTip: say("countTip"),
          dice: !person && row.formula ? row.formula : "",
          showHp: !person,
          hp: entry.hp,
          status: barred ? say("noActorCreate") : row.onScene ? say("onScene", { scene: row.onScene }) : "",
          notes: "",
        });
      }
      if (row.notes && lines.length > first) lines[first].notes = row.notes;
    }
    for (const key of [...this.#rows.keys()]) if (!live.has(key)) this.#rows.delete(key);
    this.#lines = lines;

    const tokens = lines.reduce((n, l) => (l.tick && !l.disabled ? n + (l.kind === "person" ? 1 : l.count) : n), 0);
    const shared = free ? Math.max(0, tokens - free.free) : 0;
    const refusal = placeRefusal({ shelved: state.shelved, scene: Boolean(scene), owner: Boolean(place.isOwner), tokenCreate: Boolean(game.user.can("TOKEN_CREATE")) });
    const refusalWords = { shelved: say("shelved"), noScene: game.i18n.localize("ACKS-LIB.group.warn.noScene"), notOwner: say("noOwner"), noTokenCreate: say("noTokenCreate") }[refusal] ?? "";
    const reason = refusalWords || (tokens ? "" : say("placeNone"));
    const noPin = Boolean(scene) && anchors.every((a) => a.kind === "view");
    const pinScene = noPin ? (pinScenes(place).find((s) => s.id !== scene?.id && s.testUserPermission(game.user, "OBSERVER")) ?? null) : null;
    const dispositions = Object.entries(CONST.TOKEN_DISPOSITIONS)
      .filter(([name]) => name !== "SECRET")
      .map(([name, value]) => ({ value: String(value), label: game.i18n.localize(`TOKEN.DISPOSITION.${name}`), selected: this.#side === String(value) }));

    return {
      shelved: state.shelved,
      scene: scene ? { id: scene.id, name: scene.name } : null,
      noScene: !scene,
      anchors: anchors.map((a) => ({ key: a.key, label: anchorLabel(a), selected: a.key === this.#anchor })),
      noPin,
      pinScene: pinScene ? { id: pinScene.id, label: say("viewScene", { scene: pinScene.name }) } : null,
      hidden: this.#hidden,
      sideOwn: this.#side === SIDE_OWN,
      dispositions,
      lines,
      empty: !lines.length,
      busy: this.#busy,
      tokens,
      placeLabel: say(countKey("place", tokens), { n: tokens }),
      placeOff: Boolean(refusalWords) || !tokens || this.#busy,
      reason,
      freeLine: free ? say(free.bound ? "freeMore" : "free", { n: free.free }) : "",
      freeTip: say("freeTip", { where: anchors.find((a) => a.key === this.#anchor) ? anchorLabel(anchors.find((a) => a.key === this.#anchor)) : "" }),
      shareLine: shared ? say("share", { n: shared }) : "",
      downLine: state.down ? say("downWarn", { n: state.down }) : "",
      recallOff: !scene || !state.out || this.#busy,
      hint: say("hpTip"),
    };
  }

  /** @override */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    // A change made under a pressed button is written after the press, so a count typed and then Place clicked still presses Place.
    writeOnChange(this.element, (field) => this.#onChange(field));
    /** @type {HTMLElement} */ (this.element).addEventListener("input", (event) => {
      this.#onType(/** @type {HTMLInputElement} */ (event.target));
    });
  }

  /**
   * A count or hit points half typed are kept, so a redraw a token's move brings leaves them.
   * @param {HTMLInputElement} control
   */
  #onType(control) {
    const row = /** @type {HTMLElement | null} */ (control.closest("[data-key]"));
    const entry = /** @type {Map<string | undefined, {count: number, hp: string}>} */ (this.#rows).get(row?.dataset.key);
    if (!entry || control.value === "") return;
    if (control.dataset.field === "count") entry.count = /** @type {number} */ (wholeCount(control.value, control.max === "" ? Infinity : Number(control.max)));
    else if (control.dataset.field === "hp") entry.hp = control.value;
  }

  /** A control changed: the model takes it, and the footer reads it again. */
  #onChange(control) {
    const field = control?.dataset?.field;
    if (!field) return;
    if (field === "anchor") {
      this.#anchor = control.value;
      this.#rows.clear();
      this.render();
      return;
    }
    if (field === "hidden") {
      this.#hidden = control.checked;
      return;
    }
    if (field === "side") {
      this.#side = control.value;
      return;
    }
    const entry = this.#rows.get(control.closest("[data-key]")?.dataset.key);
    if (!entry) return;
    if (field === "tick") entry.tick = control.checked;
    else if (field === "count") {
      entry.count = wholeCount(control.value, control.max === "" ? Infinity : Number(control.max));
      control.value = String(entry.count);
    } else if (field === "hp") entry.hp = control.value;
    this.render({ parts: ["footer"] });
  }

  /** What a press reads: the ticked lines as `placeOccupants` takes them. */
  #picks() {
    const picks = [];
    for (const line of this.#lines) {
      const entry = this.#rows.get(line.key);
      if (!entry?.tick || line.disabled || !line.pick) continue;
      if (line.kind === "person") picks.push(line.pick);
      else if (line.kind === "stack") picks.push({ ...line.pick, count: entry.count });
      else picks.push({ ...line.pick, count: entry.count, hp: hpFigures(entry.hp) });
    }
    return picks;
  }

  /** The name a skipped pick had on its line. */
  #nameOf(pick) {
    const line = this.#lines.find((l) => (pick.row != null ? l.pick?.row === pick.row && l.pick?.uuid === pick.uuid : l.pick?.group === pick.group && l.pick?.stack === pick.stack));
    return line?.name ?? "";
  }

  /** Redraw after a write, and the place's own sheet beside it, whose Recall and tags read the same documents. */
  async #settle() {
    this.#rows.clear();
    this.#busy = false;
    await this.render();
    const sheet = this.#place.sheet;
    if (sheet?.rendered) sheet.render();
  }

  static async #onPlace() {
    if (this.#busy) return;
    const picks = this.#picks();
    const scene = this.#sceneNow();
    if (!picks.length || !scene) return;
    this.#busy = true;
    await this.render({ parts: ["footer"] });
    try {
      const result = await placeOccupants(this.#place, { scene, picks, anchor: this.#anchor, hidden: this.#hidden, side: this.#side === SIDE_OWN ? SIDE_OWN : Number(this.#side) });
      if (!result.ok) {
        const words = { stale: say("stale"), anchor: say("noAnchor"), nothing: say("placeNone") }[result.reason];
        if (words) notifyGuidance("warn", words);
      }
      const names = (result.skipped ?? []).map((s) => this.#nameOf(s.pick)).filter(Boolean);
      if (names.length) notifyGuidance("warn", say("skipped", { names: names.join(", ") }));
    } finally {
      await this.#settle();
    }
  }

  static async #onRecall() {
    if (this.#busy) return;
    const scene = this.#sceneNow();
    if (!scene) return;
    this.#busy = true;
    await this.render({ parts: ["footer"] });
    try {
      await recallOccupants(this.#place, { scene });
    } finally {
      await this.#settle();
    }
  }

  /** The die button: the row's printed dice thrown here and written into its count, posting nothing. */
  static async #onRollCount(_event, target) {
    const entry = this.#rows.get(target.closest("[data-key]")?.dataset.key);
    if (!entry) return;
    try {
      const roll = await new Roll(target.dataset.formula).evaluate();
      entry.count = wholeCount(roll.total);
      entry.tick = true;
    } catch {
      notifyFault("warn", say("rollFail"));
      return;
    }
    this.render();
  }

  static async #onViewScene(_event, target) {
    const scene = game.scenes.get(target.dataset.sceneId);
    if (!scene) return;
    await scene.view();
    this.setScene(game.scenes.viewed ?? scene);
    this.render();
  }
}

/**
 * Open the occupants window for a place, or raise the one already open for it.
 * @param {Actor} place a world place
 * @param {Scene|null} [scene] the scene to open on; the scene in view where none
 * @returns {OccupantsWindow|null}
 */
export function openOccupants(place, scene = null) {
  if (!place) return null;
  place = place.isToken ? (place.token?.baseActor ?? place) : place;
  const open = foundry.applications.instances.get(idOf(place));
  if (open?.rendered && typeof open.setScene === "function") {
    open.setScene(scene ?? game.scenes.viewed ?? null);
    open.render();
    open.bringToFront();
    return open;
  }
  const win = new OccupantsWindow({ place, scene });
  win.render(true);
  return win;
}

/** The occupants windows now open. */
const openWindows = () => [...foundry.applications.instances.values()].filter((app) => app.rendered && typeof app.setScene === "function" && app.place?.type === LOCATION_TYPE);

let flush = null;
let sheetsDue = false;

/** Redraw the open windows after a burst of changes settles, and the place sheets too where tokens came or went in it. */
function schedule({ sheets = false } = {}) {
  sheetsDue ||= sheets;
  flush ??= foundry.utils.debounce(() => {
    for (const win of openWindows()) win.refresh();
    if (!sheetsDue) return;
    sheetsDue = false;
    for (const app of foundry.applications.instances.values()) if (app.rendered && app.actor?.type === LOCATION_TYPE && app.actor.system?.roster?.length) app.render();
  }, 150);
  flush();
}

/**
 * Keep the open windows honest while bodies are placed, die, are deleted by hand or are recalled
 * elsewhere, and follow the scene in view. Registered once at `init`.
 */
export function installOccupantsRefresh() {
  Hooks.on("createToken", () => schedule({ sheets: true }));
  Hooks.on("deleteToken", () => schedule({ sheets: true }));
  Hooks.on("updateToken", () => schedule());
  Hooks.on("updateActor", () => schedule());
  Hooks.on("canvasReady", () => {
    for (const win of openWindows()) win.setScene(game.scenes.viewed ?? null);
    schedule({ sheets: true });
  });
}
