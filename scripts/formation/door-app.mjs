/* global game, canvas, ui, foundry, Hooks */
/**
 * The Judge's door window: pick the door on the scene, see what standing in
 * front of it is actually worth, and do one of the things the book allows.
 *
 * The throw is shown BEFORE it is rolled, broken into its parts, because the
 * interesting decision at a stuck door is whether to heave at all — a party
 * that can see what the door needs, alone and with two pushing, will spike it
 * and walk away instead of burning rounds finding out.
 *
 * One window stands per door (`doorWindowId`). The basher is the token selected
 * when the window last drew; it draws again when the selection changes, so the
 * name shown is the actor the press acts for. The footer is its own part, pinned
 * under the scrolling body.
 */
import { MODULE_ID, FORMATION_DOC, formationValue } from "./constants.mjs";
import { citeOf } from "../lib/tables.mjs";
import { makeLoc } from "../lib/util.mjs";
import { formationSets } from "./rules.mjs";
import { getFormationForActor, getMemberActor, memberCanWork, realMembers } from "./formation-model.mjs";
import { BASH_THROW, askBash, bashPlan, bashDoor, bashHands, bashThrow, doorTerms, spikeDoor, unspikeDoor, batterPlan, batterDoor, setDoorTraits, setDoorKeys, setFailedPick, doorLock, doorState, selectedDoor, maxSpikes, standsOpenChance, throwStandsOpen } from "./doors.mjs";
import { DOOR_IMG, doorTypeReady, helperLimit } from "./door-types.mjs";
import { bindDoorSocket, doorSocketView } from "./door-socket.mjs";
import { opensFreely, openFreely } from "./door-evil.mjs";
import { RulesMixin } from "../lib/rules/rules-mixin.mjs";
import { RenderMemo } from "../lib/rules/render-memo.mjs";
import { keySourceOf, sameKey } from "../equipment/containers.mjs";
import { WatchMixin } from "../lib/watch-mixin.mjs";
import { iconFor } from "../lib/icons.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { rollAction, savedChange } from "../lib/throw-dialog.mjs";

const LANG_PREFIX = "ACKS-FORMATION.doors";
const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/** The id every door window takes before its wall's ids are added. */
const WINDOW_ID_ROOT = "acks-extras-door";

/**
 * The window id of one door's window. Core keeps one element per id, so a
 * shared id would let a second door's window replace the first's element and
 * leave the first instance's actions dead; an id of the wall's own lets two
 * doors stand open together and a second opening of one find the first.
 *
 * @param {WallDocument|null} wall
 * @returns {string}
 */
export function doorWindowId(wall) {
  return [WINDOW_ID_ROOT, wall?.parent?.id, wall?.id].filter(Boolean).join("-");
}

/**
 * The actors the basher may heave beside: the other members of the party that
 * holds them, who can work now, when that party is on the door's scene. A basher
 * no party holds has no partner, and neither has one whose party is on another
 * scene. A party with no scene recorded is read as present: nothing says it is
 * elsewhere.
 *
 * @param {WallDocument} wall
 * @param {Actor|null} basher
 * @returns {Actor[]}
 */
export function partnerActors(wall, basher) {
  const formation = basher?.id ? getFormationForActor(basher.id) : null;
  if (!formation) return [];
  const here = wall?.parent?.id ?? canvas?.scene?.id ?? null;
  if (formation.sceneId && here && formation.sceneId !== here) return [];
  const seen = new Set([basher.id]);
  const out = [];
  for (const member of realMembers(formation)) {
    const actor = getMemberActor(member);
    if (!actor || seen.has(actor.id) || !memberCanWork(member, actor)) continue;
    seen.add(actor.id);
    out.push(actor);
  }
  return out;
}

/** The door glyph's path where the icon module is active, else null: no glyph is shown without it. */
const doorGlyph = () => iconFor("wooden-door")?.src ?? null;

const loc = makeLoc(LANG_PREFIX);

/** A number field as the wall keeps it, nought for a blank. */
const wholeField = (/** @type {unknown} */ value) => Number(value) || 0;

/** What the battering figure points at: the grid's row, or the type by name. */
const rowTip = (/** @type {{ordinal?: number, name?: string}} */ row, /** @type {string} */ page) => (row.ordinal ? loc("tip.row", { ordinal: row.ordinal, page }) : row.name);

/** The door a window or one of its handlers stands on. */
const wallOf = (/** @type {unknown} */ app) => {
  const { wall } = /** @type {{wall: WallDocument}} */ (app);
  return wall;
};

/** The ids ticked in a group of boxes. */
const tickedIds = (/** @type {unknown} */ boxes) => Object.entries(/** @type {Record<string, boolean>} */ (boxes ?? {})).filter(([, ticked]) => ticked).map(([id]) => id);

/** What the window says of helpers: how many, and what each lends. */
function helpersHint(/** @type {import("./door-types.mjs").DoorType|null} */ type, /** @type {number} */ limit) {
  if (!limit) return loc("helpersNone");
  return loc(type?.helpersAdd ? "helpersAdd" : "helpersPair", { n: limit });
}

/** The page a registered door figure was read from, else the page the module cites for it. */
const pageOf = (tableId, fallbackKey) => citeOf(FORMATION_DOC, tableId) ?? loc(fallbackKey);

/**
 * What a term with no registered figure of its own is worth, in words.
 * @param {string} key
 * @param {{type: {name: string, forceMod: number}|null, bashMod: number}} state
 */
function termTip(/** @type {string} */ key, { type, bashMod }) {
  if (key === "door") return [type?.forceMod ? `${type.name} ${type.forceMod}` : "", bashMod ? loc("tip.own", { n: bashMod }) : ""].filter(Boolean).join(" · ");
  return loc({ help: "tip.help", saved: "tip.saved" }[key] ?? "tip.judge");
}

/** Which registered figure each term of a bash reads, and the count it multiplies. */
function termSource(key, { strMod, steps, spikes }) {
  switch (key) {
    case "str": return { table: "bashStrengthFactor", count: strMod };
    case "pair": return { table: "bashPairBonus", count: 1 };
    case "crowbar": return { table: "bashCrowbarBonus", count: 1 };
    case "size": return steps < 0 ? { table: "bashSizePenalty", count: -steps } : { table: "bashSizeBonus", count: steps };
    case "spikes": return { table: "bashSpikePenalty", count: Math.max(0, spikes - 1) };
    default: return null;
  }
}

/** The class a section part's root takes, so the outline and the section stand in the same slot. */
const SECTION_SLOT = "acks-extras-door-part";

/**
 * One part of the door window.
 * @param {string} file the template's name under `templates/formation`
 * @param {string} slot the class its root takes
 */
// no-scroll: a part's classes, not a window's; the window scrolls at its content box.
const doorPart = (file, slot) => ({ template: `modules/${MODULE_ID}/templates/formation/${file}.hbs`, classes: [slot] });

/** The two columns the sections stand in, over the pinned footer. */
// no-scroll: a container inside the window; the window scrolls at its content box.
const BODY = Object.freeze({ id: "body", classes: ["acks-extras-door-body"] });

/**
 * A section of the window, in its columns.
 * @param {string} file the template's name
 * @returns {foundry.applications.api.HandlebarsApplicationMixin.HandlebarsTemplatePart} the part
 */
const doorSection = (file) => ({ ...doorPart(file, SECTION_SLOT), container: BODY });

/**
 * What a part of the door window draws from: the shared pass's stored fields, and what the table parts add once their figures land.
 * @typedef {import("../lib/rules/rules-mixin.mjs").RulesContext & Record<string, unknown>} PartContext
 */

/** The Judge's door window. */
export default class DoorApp extends WatchMixin(RulesMixin(HandlebarsApplicationMixin(ApplicationV2))) {
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks", "acks2", "acks-extras", "acks-extras-scroll", "acks-extras-door-window", "acks-extras-flush", "acks-extras-win--sheet", "acks-extras-least--page"],
    tag: "form",
    window: { title: `${LANG_PREFIX}.title`, icon: "fa-solid fa-door-closed" },
    form: { handler: formationSets.party.command(DoorApp.#submit), submitOnChange: true, closeOnSubmit: false },
    actions: formationSets.party.actions({
      bash: rollAction(DoorApp.#onBash),
      spike: DoorApp.#onSpike,
      unspike: DoorApp.#onUnspike,
      batter: DoorApp.#onBatter,
      standsOpen: rollAction(DoorApp.#onStandsOpen),
      removeKey: DoorApp.#onRemoveKey,
      removeTry: DoorApp.#onRemoveTry,
    }),
  };

  // The window scrolls at its content box and each section is a part of its own, so a
  // draw after a table lands replaces one section; the footer sticks under them so Batter
  // and Bash never scroll away.
  static PARTS = {
    record: doorSection("door-record"),
    lock: doorSection("door-lock"),
    heave: doorSection("door-heave"),
    batter: doorSection("door-batter"),
    footer: doorPart("door-footer", "acks-extras-door-footer-slot"),
  };

  /**
   * The figures every table part draws from, built once for a render.
   * @type {RenderMemo<Promise<Record<string, unknown>>>}
   */
  #figures = new RenderMemo();

  /**
   * The token selected when the window last drew: what a press acts for.
   * @type {Token | null}
   */
  #token = null;

  /**
   * The actor of that token.
   * @type {Actor | null}
   */
  #actor = null;

  /** @type {WallDocument} */
  wall;

  /** How long the selection settles before the window draws again: a switch of tokens releases one and controls the next. */
  static WATCH_SETTLE_MS = 60;

  /** @param {WallDocument} wall */
  constructor(wall, options = {}) {
    super({ ...options, id: options.id ?? doorWindowId(wall) });
    this.wall = wall;
    this.opts = { crowbar: false, sizeSteps: 0, extra: 0, helperIds: [] };
  }

  /** The actor of the token the Judge had selected at the last draw. */
  get basher() {
    return this.#actor;
  }

  /**
   * Watch the selection: a different token at the door is a different basher,
   * and the window follows it.
   *
   * @override
   */
  _watchList() {
    return [["controlToken"]];
  }

  /**
   * The selection is compared once it has settled: a token released and controlled again draws nothing.
   * @override
   */
  _watchDraw() {
    if ((canvas?.tokens?.controlled?.[0]?.id ?? null) !== (this.#token?.id ?? null)) return this.render();
  }

  /**
   * An application has no drop handler of its own: the key row takes an item
   * dropped on it, listed as a key to this door.
   *
   * @override
   */
  async _onRender(context, options) {
    await super._onRender(context, options);
    bindDoorSocket(this.element, this.wall, () => this.render());
    for (const zone of this.element.querySelectorAll("[data-drop='keys']")) {
      if (zone.dataset.wired) continue;
      zone.dataset.wired = "1";
      zone.addEventListener("dragover", (event) => event.preventDefault());
      zone.addEventListener("drop", (event) => this.#onDropKey(event));
    }
  }

  /** List a dropped item as a key to this door, once however many times it is dropped. */
  async #onDropKey(event) {
    event.preventDefault();
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    if (data?.type !== "Item" || !data.uuid) return;
    const dropped = await foundry.utils.fromUuid(data.uuid);
    if (!dropped) return;
    const keys = doorState(this.wall).keys;
    if (keys.some((k) => sameKey(k, dropped))) return;
    await setDoorKeys(this.wall, [...keys, { uuid: dropped.uuid, name: dropped.name, source: keySourceOf(dropped) }]);
    this.render();
  }

  /** The helpers ticked, of those the basher still has among their party's members here, up to what the door allows. */
  #helpers(/** @type {Actor|null} */ basher) {
    const { type, double } = doorState(this.wall);
    return partnerActors(this.wall, basher).filter((a) => this.opts.helperIds.includes(a.id)).slice(0, helperLimit(type, double));
  }

  static async #submit(_event, _form, formData) {
    const d = foundry.utils.expandObject(formData.object);
    // The door's own record lives on the wall; only a field that differs from
    // what is stored is written, so a crowbar tick never touches the wall.
    // A part still loading draws no field, so a record or heave field absent from the form is left as it is.
    const state = doorState(this.wall);
    const traits = {};
    const recordDrawn = d.bashMod !== undefined;
    for (const [key, drawn, read] of [
      ["bashMod", recordDrawn, wholeField], ["double", recordDrawn, Boolean], ["evil", recordDrawn, Boolean], ["jammed", recordDrawn, Boolean],
      ["stuck", d.stuck !== undefined, Boolean], ["wedged", d.wedged !== undefined, Boolean], ["lockMod", d.lockMod !== undefined, wholeField],
    ]) if (drawn && read(d[key]) !== state[key]) traits[key] = read(d[key]);
    if (Object.keys(traits).length) await setDoorTraits(this.wall, traits);
    if (d.sizeSteps !== undefined) {
      this.opts = {
        crowbar: Boolean(d.crowbar),
        sizeSteps: Number(d.sizeSteps) || 0,
        extra: Number(d.extra) || 0,
        helperIds: tickedIds(d.helpers),
      };
    }
    this.render();
  }

  /**
   * The selected token and the lock, which the wall and the table hold without a load; the other parts read tables in `_prepareRulesPart`.
   * @override
   * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
   * @returns {Promise<PartContext>}
   */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const token = canvas?.tokens?.controlled?.[0] ?? null;
    this.#token = token;
    this.#actor = token?.actor ?? null;
    const { keys, lockMod, pickLock } = doorLock(this.wall);
    return Object.assign(context, {
      keys,
      lockMod,
      stuck: doorState(this.wall).stuck,
      tries: Object.entries(pickLock).map(([id, level]) => ({ id, text: loc("failedTry", { name: game.actors.get(id)?.name ?? id, level }) })),
    });
  }

  /**
   * Build a part whose figures have landed; the lock is the wall's record and needs none.
   * @override
   * @param {string} partId
   * @param {PartContext} context
   * @returns {Promise<PartContext>}
   */
  async _prepareRulesPart(partId, context) {
    if (partId === "lock") return context;
    return Object.assign(context, await this._rulesShared(this.#figures, () => this.#readFigures()));
  }

  /**
   * What the door's table parts draw: the door's record against its figures, the bash plan and the batter.
   * @returns {Promise<Record<string, unknown>>}
   */
  async #readFigures() {
    const token = this.#token;
    const actor = this.#actor;
    await doorTypeReady(this.wall);
    const state = doorState(this.wall);
    const limit = helperLimit(state.type, state.double);
    const team = this.#helpers(actor);
    const hands = bashHands(actor, team, state.type);
    const { strMod } = hands;
    const thrown = await bashThrow(actor);
    const saved = savedChange(actor, BASH_THROW);
    const plan = bashPlan({
      crowbar: this.opts.crowbar, sizeSteps: this.opts.sizeSteps, extra: this.opts.extra, saved: saved?.modifier ?? 0,
      target: thrown ? thrown.target + (saved?.target ?? 0) : null, proficient: thrown?.proficient ?? false, ...hands, ...doorTerms(this.wall),
    });
    const free = opensFreely(this.wall, actor);
    const batter = batterPlan(this.wall);
    const cap = maxSpikes();
    const name = actor?.name ?? token?.name ?? loc("noToken");

    // A figure the plan cannot give leaves the needs blank and the tooltip the
    // page alone; nothing is said about what is missing.
    const bashPage = loc("page.bash");
    const sources = { strMod, steps: Math.trunc(this.opts.sizeSteps) || 0, spikes: state.spikes };
    const termParts = plan.ready ? plan.parts.map((p) => {
      const label = loc(`mod.${p.key}`);
      // A term is shown as what it does to the number needed: a bonus to the roll lowers it.
      const effect = -p.value;
      const sign = effect > 0 ? "+" : "";
      const src = termSource(p.key, sources);
      const tip = src
        ? loc("tip.term", { what: loc(`tipWhat.${p.key}`), count: src.count, unit: formationValue(src.table), page: pageOf(src.table, "page.bash") })
        : termTip(p.key, state);
      return { label, display: `${sign}${effect}`, tip, bit: src ? `${label} ${sign}${effect} (${pageOf(src.table, "page.bash")})` : `${label} ${sign}${effect}` };
    }) : [];
    const throwPage = loc("page.throw");
    const throwPart = plan.ready ? { label: loc("throw"), display: `${plan.target}+`, tip: loc("tip.throw", { name, page: throwPage }) } : null;
    const needsTip = plan.ready
      ? [loc("tip.needsThrow", { name, target: plan.target, page: throwPage }), ...termParts.map((p) => p.bit)].join(" · ")
      : bashPage;

    const gridPage = pageOf("doors", "page.grid");
    const batterTip = batter.ok ? rowTip(batter.row, gridPage) : gridPage;

    return {
      state,
      openChance: standsOpenChance(this.wall),
      actor,
      // Naming the basher matters: the throw below is THEIR Strength, and a
      // Judge with three tokens selected should see which one it used.
      actorName: name,
      // A selected token whose actor cannot throw a Dungeonbashing throw (none, or a creature)
      // is refused on the window; with nothing selected the name says so and nothing more.
      free,
      refusal: plan.noThrow && token && !free ? loc("refuse.noThrow") : null,
      plan,
      // What the die must show, which is what a player actually asks for; null
      // (left blank) while the throw is not ready.
      needs: plan.needs,
      needsTip,
      // A bash is thrown only from a ready plan that is not hopeless; a door that opens for the token needs none.
      canBash: free || (plan.ready && !plan.hopeless),
      parts: throwPart ? [throwPart, ...termParts] : [],
      batter: batter.ok
        ? { ok: true, line: game.i18n.format(`${LANG_PREFIX}.batterLine`, { count: batter.count, unit: game.i18n.localize(`${LANG_PREFIX}.unit.${batter.unit}`), tool: batter.tool }) }
        : { ok: false, tooSolid: batter.reason === "tooSolid" },
      batterTip,
      typeSocket: doorSocketView(this.wall),
      helpers: partnerActors(this.wall, actor).map((a) => ({ id: a.id, name: a.name, picked: team.includes(a), full: team.length >= limit && !team.includes(a) })),
      helpersHint: helpersHint(state.type, limit),
      opts: this.opts,
      canSpike: cap != null && state.spikes < cap,
      maxSpikes: cap ?? "—",
      spikeTip: cap == null ? loc("page.bash") : loc("spikeHint", { page: pageOf("doorSpikeMax", "page.bash") }),
      picture: state.type?.img === DOOR_IMG ? "" : state.type?.img ?? "",
      glyph: doorGlyph(),
    };
  }

  static async #onRemoveKey(_event, target) {
    await setDoorKeys(this.wall, doorState(this.wall).keys.filter((k) => k.uuid !== target.dataset.uuid));
    this.render();
  }

  static async #onRemoveTry(_event, target) {
    await setFailedPick(this.wall, target.dataset.actorId);
    this.render();
  }

  /** A click bashes at once; a right click opens the throw's board first. */
  static async #onBash(event) {
    const actor = this.#actor;
    if (!actor) return;
    const wall = wallOf(this);
    const free = opensFreely(wall, actor);
    if (free) await openFreely(wall, actor);
    const { crowbar, sizeSteps, extra } = this.opts;
    await doorTypeReady(wall);
    const bash = { actor, helpers: this.#helpers(actor), crowbar, sizeSteps, extra };
    const edit = free ? null : await askBash({ ...bash, ...doorTerms(wall), title: loc("bashFlavor"), event });
    if (!edit) {
      this.render();
      return;
    }
    const r = await bashDoor(wall, { ...bash, edit });
    // A bash missing an imported term is not thrown and the window already shows it blank; no message says so.
    if (!r.ok && r.reason !== "missing") notifyGuidance("warn", game.i18n.localize(`${LANG_PREFIX}.refuse.${r.reason}`));
    this.render();
  }

  static async #onSpike() {
    const r = await spikeDoor(this.wall, this.#actor);
    if (!r.ok) notifyGuidance("warn", game.i18n.localize(`${LANG_PREFIX}.refuse.${r.reason}`));
    this.render();
  }

  static async #onUnspike() {
    await unspikeDoor(this.wall);
    this.render();
  }

  /** Throw whether the door is found standing open; a right click opens the board. */
  static async #onStandsOpen(event) {
    await throwStandsOpen(wallOf(this), { event });
    this.render();
  }

  static async #onBatter() {
    const r = await batterDoor(this.wall, this.#actor);
    if (!r.ok) { notifyGuidance("warn", game.i18n.localize(`${LANG_PREFIX}.refuse.${r.reason}`)); return; }
    // The notification says what the clock was charged: the time the grid counts
    // and whose clock, or that no formation held the basher and nothing was spent.
    const time = game.i18n.format(`${LANG_PREFIX}.batterTime`, { count: r.count, unit: game.i18n.localize(`${LANG_PREFIX}.unit.${r.unit}`) });
    ui.notifications?.info(r.formation
      ? game.i18n.format(`${LANG_PREFIX}.batteredDown`, { time, formation: r.formation })
      : game.i18n.format(`${LANG_PREFIX}.batteredNoClock`, { time }));
    this.render();
  }
}

/**
 * Open the window on the door the Judge has selected, or on the wall given. A
 * door whose window is already open has that window fronted instead of a second
 * one made.
 */
export function openDoorApp(wall = null) {
  const target = wall ?? selectedDoor();
  if (!target) return null;
  const open = foundry.applications.instances?.get(doorWindowId(target));
  if (open) return open.render({ force: true });
  return new DoorApp(target).render(true);
}

/**
 * The Walls layer gets a tool for it. A door is a wall, so this is where a
 * Judge already is when they are thinking about one.
 */
export function installDoorControl() {
  Hooks.on("getSceneControlButtons", (controls) => {
    const walls = controls.walls;
    if (!walls) return;
    const tool = {
      name: "acksDoor",
      title: game.i18n.localize(`${LANG_PREFIX}.tool`),
      icon: "fa-solid fa-door-closed",
      // Ahead of the trap tools (20, 21); an absent `order` sorts as NaN.
      order: 19,
      button: true,
      visible: game.user.isGM,
      // One handler only: core calls BOTH `onChange` and `onClick` on a
      // `button: true` tool, so a second dialog opens over the first.
      onChange: () => openDoorApp(),
    };
    walls.tools[tool.name] = tool;
  });
}
