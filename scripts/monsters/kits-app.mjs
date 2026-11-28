/* global foundry, game, ui, Hooks, fromUuid */
/**
 * The Kits window: one window onto a group, with two tools and no tabs. Pick at
 * random draws a kit for every stack (or the one body) the chosen scope reaches
 * from the kits that suit it, each as likely as the next; Choose a kit gives one
 * kit the Judge picked, suiting the scope or not (a kit that does not suit is
 * given and its row is marked). The scope is the whole group (its own stacks
 * alone), one stack, or one body of a stack. Nothing is given until the primary
 * press. What a kit holds and what it suits are read from the bundle
 * (`kit-logic.mjs`); the writes are `kit-give.mjs`'s.
 *
 * The body is its own scroller (`scrollable: [""]`) and the footer a second part,
 * so the primary press stays pinned. A seat Foundry's ownership does not allow to
 * write the group gets the window read-only.
 */
import { MODULE_ID } from "./constants.mjs";
import { makeLoc } from "../lib/util.mjs";
import { GROUP_STATE } from "../lib/data/group-data.mjs";
import { memberName } from "../lib/group-logic.mjs";
import { heldKit, kitOf, reach } from "./kit-logic.mjs";
import { drawKits, giveKit, holdsOf, kitBundles, suitingOf, takeKitOff } from "./kit-give.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

const T = `modules/${MODULE_ID}/templates/monsters`;
const say = makeLoc("ACKS-MONSTERS.kits");

/** The two tools, the first the window opens on. */
const TOOLS = ["random", "choose"];

/** Open windows by group uuid, so a second press brings the first to the front. */
const OPEN = new Map();

/** What a kit suits, as the list's line words it: each group that lists something, joined. */
function suitsLine(kit) {
  const s = kit?.suits ?? {};
  const parts = [s.variants, s.roles, s.troops].map((list) => (Array.isArray(list) ? list.filter(Boolean).join(", ") : "")).filter(Boolean);
  return parts.length ? say("list.suits", { what: parts.join(" · ") }) : say("list.says");
}

/** The Kits window. */
export class KitsWindow extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "acks-extras-kits-{id}",
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-kits"],
    position: { width: 540, height: 640 },
    window: { icon: "fa-solid fa-bag-shopping", resizable: true },
    actions: {
      tool: KitsWindow.#onTool,
      give: KitsWindow.#onGive,
      draw: KitsWindow.#onDraw,
      openKit: KitsWindow.#onOpenKit,
    },
  };

  static PARTS = {
    body: { template: `${T}/kits-window.hbs`, scrollable: [""] },
    footer: { template: `${T}/kits-window-footer.hbs` },
  };

  #group;
  #scope = "group";
  #stackKey = "";
  #memberKey = "";
  #tool = TOOLS[0];
  #onlySuits = true;
  #leaveHand = true;
  #pick = "";
  #status = "";
  #hook = [];

  /** @param {Actor} group */
  constructor(group, options = {}) {
    super(options);
    this.#group = group;
  }

  /** @override */
  get title() {
    return say("window.title", { name: this.#group.name });
  }

  /** Aim the window at a scope, as a press on a strip, a row or a body does. */
  aim({ scope = "group", stackKey = "", memberKey = "" } = {}) {
    this.#scope = scope;
    this.#stackKey = stackKey;
    this.#memberKey = memberKey;
    this.#tool = scope === "group" ? TOOLS[0] : TOOLS[1];
    this.#pick = "";
    this.#status = "";
  }

  /** @override */
  _onFirstRender(context, options) {
    super._onFirstRender?.(context, options);
    this.element.addEventListener("change", (event) => this.#onChange(event));
    const id = this.#group.id;
    this.#hook = [
      ["updateActor", Hooks.on("updateActor", (actor) => { if (actor.id === id) this.render(); })],
      ["deleteActor", Hooks.on("deleteActor", (actor) => { if (actor.id === id) this.close(); })],
    ];
  }

  /** @override */
  _onClose(options) {
    for (const [name, id] of this.#hook) Hooks.off(name, id);
    this.#hook = [];
    OPEN.delete(this.#group.uuid);
    super._onClose?.(options);
  }

  /** What a change in the window's own fields sets; the window draws again from it. */
  #onChange(event) {
    const t = event.target;
    if (!t?.name) return;
    if (t.name === "scope") {
      this.#scope = t.value;
      this.#pick = "";
    } else if (t.name === "stack") {
      this.#stackKey = t.value;
      this.#memberKey = "";
    } else if (t.name === "body") this.#memberKey = t.value;
    else if (t.name === "leaveHand") this.#leaveHand = t.checked;
    else if (t.name === "onlySuits") this.#onlySuits = t.checked;
    else if (t.name === "kit") this.#pick = t.value;
    else return;
    this.render();
  }

  /** The stack the scope names (the first with a creature where none is chosen), or null for the group. */
  #stack() {
    if (this.#scope === "group") return null;
    const stacks = this.#group.system.stacks;
    return stacks.find((s) => s.key === this.#stackKey) ?? stacks.find((s) => s.template?.uuid || s.template?.snapshot?.type) ?? stacks[0] ?? null;
  }

  /** The recorded bodies of a stack a kit may go to, resting. */
  #bodies(stack) {
    return (stack?.roster ?? []).filter((m) => m.state === GROUP_STATE.materialized).sort((a, b) => a.ordinal - b.ordinal);
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const group = this.#group;
    const stacks = group.system.stacks;
    const stack = this.#stack();
    const kits = await kitBundles();
    const label = (s) => s.template?.label || say("random.label");
    const named = this.#scope === "group" ? stacks : stack ? [stack] : [];
    const bodies = this.#scope === "body" && stack ? this.#bodies(stack) : [];
    let member = bodies.find((m) => m.key === this.#memberKey) ?? null;
    // With no pristine body left to make individual, the select shows a recorded one, and that is the one chosen.
    if (!member && bodies.length && stack && group.system.pristineCountOf(stack) === 0) {
      member = bodies[0];
      this.#memberKey = member.key;
    }

    context.canWrite = group.isOwner && !group.compendium?.locked;
    context.scopes = ["group", "stack", "body"].map((value) => ({ value, label: say(`window.scope${value[0].toUpperCase()}${value.slice(1)}`), checked: value === this.#scope }));
    context.stackOptions = this.#scope === "group" ? [] : stacks.map((s) => ({ value: s.key, label: label(s), selected: s.key === stack?.key }));
    context.bodyOptions = this.#scope === "body" && stack
      ? [
          ...(group.system.pristineCountOf(stack) > 0 ? [{ value: "", label: say("window.newBody"), selected: !member }] : []),
          ...this.#bodies(stack).map((m) => ({ value: m.key, label: memberName(stack, m), selected: m.key === member?.key })),
        ]
      : [];
    context.tools = TOOLS.map((key) => ({ key, label: say(`window.tool${key[0].toUpperCase()}${key.slice(1)}`), pressed: key === this.#tool }));
    context.random = this.#tool === "random";
    context.leaveHand = this.#leaveHand;
    context.onlySuits = this.#onlySuits;

    // The random tool: each stack the scope reaches and what it would draw from.
    const reached = reach(stacks, { scope: this.#scope === "body" ? "stack" : this.#scope, stackKey: stack?.key });
    const held = (s) => (this.#scope === "body" ? member?.kit : heldKit(s));
    const rows = reached.map(({ stack: s, reason }) => {
      const suiting = kits.filter((k) => suitingOf(k, s).suits);
      const hand = this.#leaveHand && held(s)?.by === "hand";
      let text;
      let draws = false;
      if (reason) text = say(`random.${reason}`);
      else if (hand) text = say("random.hand", { name: held(s).name });
      else if (!suiting.length) text = say("random.none");
      else {
        text = say("random.suitCount", { n: suiting.length });
        draws = true;
      }
      return {
        label: label(s),
        bodies: s.size?.current ?? 0,
        bodiesTip: say("random.bodiesTip"),
        text,
        tip: suiting.length ? say("random.rowTip", { n: suiting.length, stack: label(s), names: suiting.map((k) => k.name).join(", ") }) : "",
        hand,
        draws,
      };
    });
    context.rows = rows;
    context.canDraw = rows.filter((r) => r.draws).length;
    context.canDrawLine = say("random.canDraw", { n: context.canDraw, m: rows.length });

    // The choose tool: the library's kits, the ones that suit the scope first.
    const suitsAny = (k) => named.some((s) => suitingOf(k, s).suits);
    const shown = kits.filter((k) => !this.#onlySuits || suitsAny(k));
    const givenHere = this.#scope === "body" ? (member?.kit?.ref ? [member.kit] : []) : named.map((s) => heldKit(s)).filter(Boolean);
    const pick = this.#pick === "off" && givenHere.length ? "off" : (kits.find((k) => k.uuid === this.#pick)?.uuid ?? "");
    context.kitCount = say("list.inLibrary", { n: kits.length });
    context.kits = shown.map((k) => {
      const holds = holdsOf(k);
      const data = kitOf(k);
      const fits = suitsAny(k);
      return {
        uuid: k.uuid,
        name: k.name,
        checked: k.uuid === pick,
        line: suitsLine(data),
        notSuit: !fits,
        notSuitLine: say("list.notSuit"),
        items: say("list.items", { n: holds.count }),
        itemsTip: say("list.itemsTip", { n: holds.count, kinds: holds.kinds.map((x) => `${x.n} ${x.type}`).join(", ") }),
        cite: data?.cite ?? "",
        needsSuits: !suitingOf(k, { template: {} }).says,
      };
    });
    context.empty = !shown.length;
    context.emptyLine = say("list.empty");
    context.takeOff = givenHere.length
      ? { checked: pick === "off", label: say("list.takeOff"), line: say("list.takeOffLine", { name: [...new Set(givenHere.map((k) => k.name))].join(", ") }) }
      : null;

    // What a press will change, said before it is pressed.
    const chosen = kits.find((k) => k.uuid === pick) ?? null;
    const steps = [];
    if (pick === "off") steps.push({ left: label(named[0] ?? {}), right: say("change.off", { stack: label(named[0] ?? {}), kit: givenHere[0]?.name ?? "" }) });
    else if (chosen && this.#scope === "group") steps.push({ left: say("random.stacks"), right: say("change.giveGroup", { kit: chosen.name }) });
    else if (chosen && stack && this.#scope === "stack") steps.push({ left: label(stack), tip: say("change.bodiesTip"), right: say("change.give", { n: stack.size?.current ?? 0, stack: label(stack), kit: chosen.name }) });
    else if (chosen && stack) steps.push({ left: label(stack), right: say("change.body", { name: member ? memberName(stack, member) : say("window.newBody"), stack: label(stack), kit: chosen.name }) });
    if (chosen) steps.push({ left: say("change.stats"), right: "" }, { left: say("change.keeps"), right: "" });
    context.steps = steps;

    context.foot = {
      note: this.#status || say(this.#tool === "random" ? "foot.random" : "foot.choose"),
      action: this.#tool === "random" ? "draw" : "give",
      primary: say(this.#tool === "random" ? "foot.draw" : pick === "off" ? "foot.takeOff" : "foot.give"),
      disabled: !context.canWrite || (this.#tool === "random" ? !context.canDraw : !pick),
      cancel: say("foot.cancel"),
    };
    context.pick = pick;
    return context;
  }

  /** The words a batch of results is told in: one line per stack that gave, and a warning for each that could not. */
  #report(results, bundle = null) {
    const said = [];
    let given = 0;
    for (const { label, result, state } of results) {
      if (state === "hand" || state === "none") continue;
      if (result?.ok) {
        given++;
        if (result.off) ui.notifications.warn(say("result.off", { label, kit: result.name }));
        if (result.missing?.length) ui.notifications.warn(say("result.missing", { kit: result.name ?? bundle?.name ?? "", words: result.missing.join(", ") }));
      } else if (result) ui.notifications.warn(say(`refused.${result.reason}`, { label }));
    }
    const rest = results.length - given;
    if (!given) said.push(say("result.nothing"));
    else if (bundle) said.push(given === 1 ? say("result.given", { kit: bundle.name, label: results.find((r) => r.result?.ok)?.label ?? "" }) : say("result.givenMany", { kit: bundle.name, n: given }));
    else said.push(say("result.drawn", { n: given, rest }));
    return said.join(" ");
  }

  /** The target the window's scope names, as the writes take it. */
  #target() {
    const stack = this.#stack();
    return { scope: this.#scope, stackKey: stack?.key ?? "", memberKey: this.#memberKey || null };
  }

  static #onTool(event, target) {
    this.#tool = target.dataset.tool;
    this.#status = "";
    this.render();
  }

  /** The primary press of Choose a kit: the kit given at the scope, or the given kit taken off. */
  static async #onGive() {
    const kits = await kitBundles();
    const pick = this.#pick;
    if (pick === "off") {
      const results = await takeKitOff(this.#group, this.#target());
      for (const { label, result } of results) if (!result.ok) ui.notifications.warn(say(`refused.${result.reason}`, { label }));
      this.#status = say("result.takenOff", { n: results.filter((r) => r.result.ok).length });
    } else {
      const bundle = kits.find((k) => k.uuid === pick);
      if (!bundle) return;
      this.#status = this.#report(await giveKit(this.#group, bundle, { ...this.#target(), by: "hand" }), bundle);
    }
    this.render();
  }

  /** The primary press of Pick at random. */
  static async #onDraw() {
    const results = await drawKits(this.#group, { ...this.#target(), leaveHand: this.#leaveHand });
    this.#status = this.#report(results);
    this.render();
  }

  static async #onOpenKit(event, target) {
    const item = await fromUuid(target.dataset.uuid).catch(() => null);
    item?.sheet?.render(true);
  }
}

/**
 * Open the Kits window onto a group, aimed at a scope. A window already open on the group is brought
 * to the front and re-aimed.
 * @param {Actor} group
 * @param {{scope?: "group"|"stack"|"body", stackKey?: string, memberKey?: string}} [opts]
 * @returns {Promise<KitsWindow|null>}
 */
export async function openKits(group, opts = {}) {
  if (!group?.system?.stacks) return null;
  const held = OPEN.get(group.uuid);
  const app = held ?? new KitsWindow(group);
  app.aim(opts);
  OPEN.set(group.uuid, app);
  await app.render({ force: true });
  return app;
}
