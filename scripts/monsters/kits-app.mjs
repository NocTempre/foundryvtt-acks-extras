/* global foundry, game, ui, fromUuid */
/**
 * The Kits window: one window onto a group, with two tools and no tabs. Pick at
 * random draws a kit for every stack (or the one body) the chosen scope reaches
 * from the kits that suit it, each as likely as the next; Choose a kit gives one
 * kit the Judge picked, suiting the scope or not (a kit that does not suit is
 * given and its row is marked). The scope is the whole group (its own stacks
 * and those of every group nested in it, each nested group's stacks listed under
 * its name), one stack, one body of a stack, or the group's officer where this seat owns the actor
 * (things only, dressed as the officer is). Nothing is given until the primary
 * press. What a kit holds and what it suits are read from the bundle
 * (`kit-logic.mjs`); the writes are `kit-give.mjs`'s.
 *
 * The body is its own scroller (`scrollable: [""]`) and the footer a second part,
 * so the primary press stays pinned. A seat Foundry's ownership does not allow to
 * write the group gets the window read-only.
 */
import { MODULE_ID } from "./constants.mjs";
import { countKey, makeLoc } from "../lib/util.mjs";
import { WatchMixin } from "../lib/watch-mixin.mjs";
import { GROUP_STATE } from "../lib/data/group-data.mjs";
import { memberName } from "../lib/group-logic.mjs";
import { BOOKS } from "../importer/books.mjs";
import { heldKit, heldOfficerKit, kitBook, kitGroups, kitOf, officerCandidates, reach, suitReading } from "./kit-logic.mjs";
import { drawKits, giveKit, holdsOf, kitBundles, officerFacts, officerOf, suitingOf, takeKitOff } from "./kit-give.mjs";
import { nestedClauses, tellResults } from "./kit-service.mjs";
import { rankChoices } from "./kit-suits.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

const T = `modules/${MODULE_ID}/templates/monsters`;
const say = makeLoc("ACKS-MONSTERS");

/** The two tools, the first the window opens on. */
const TOOLS = ["random", "choose"];

/** Open windows by group uuid, so a second press brings the first to the front. */
const OPEN = new Map();

/**
 * What a kit suits, as the list's line words it: each group that lists something, joined, the ranks by the
 * labels of the Ranks vocabulary (a stored rank it lacks as written), then the kinds of unit it is not for.
 */
function suitsLine(kit) {
  const s = kit?.suits ?? {};
  const ranks = new Map(rankChoices().map(({ value, label }) => [value.toLowerCase(), label]));
  const named = (list, labels) => (Array.isArray(list) ? list.filter(Boolean).map((v) => labels?.get(String(v).toLowerCase()) ?? v).join(", ") : "");
  const parts = [named(s.variants), named(s.roles, ranks), named(s.troops)].filter(Boolean);
  if (!parts.length) return say("kits.list.says");
  const not = named(s.notUnits);
  if (not) parts.push(say("kits.list.notUnits", { units: not }));
  return say("kits.list.suits", { what: parts.join(" · ") });
}

/** The Kits window. */
export class KitsWindow extends WatchMixin(HandlebarsApplicationMixin(ApplicationV2)) {
  static DEFAULT_OPTIONS = {
    id: "acks-extras-kits-{id}",
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-kits", "acks-extras-flush", "acks-extras-win--form", "acks-extras-win--tall"],
    window: { icon: "fa-solid fa-bag-shopping", resizable: true },
    tag: "form",
    form: { handler: KitsWindow.#onChange, submitOnChange: true, closeOnSubmit: false },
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

  /** @param {Actor} group */
  constructor(group, options = {}) {
    super(options);
    this.#group = group;
  }

  /** @override */
  get title() {
    return say("kits.window.title", { name: this.#group.name });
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

  /** @override — the group, its officer and the groups nested in it: drawn again when one changes, closed when the group is deleted. */
  _watchList() {
    const id = this.#group.id;
    return [
      ["updateActor", (actor) => actor.id === officerOf(this.#group)?.id || kitGroups(this.#group, "group").some((n) => n.group.id === actor.id)],
      ["deleteActor", (actor) => actor.id === id, "close"],
    ];
  }

  /** @override */
  _onClose(options) {
    OPEN.delete(this.#group.uuid);
    return super._onClose?.(options);
  }

  /** What a change in the window's own fields sets; the window draws again from it. */
  static async #onChange(event) {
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
    await /** @type {foundry.applications.api.ApplicationV2} */ (this).render();
  }

  /** The stack the scope names (the first with a creature where none is chosen), or null for the group. */
  #stack() {
    if (this.#scope === "group" || this.#scope === "officer") return null;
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
    // The officer's scope is offered only where this seat owns the actor the group names.
    const officer = officerOf(group)?.isOwner ? officerOf(group) : null;
    if (this.#scope === "officer" && !officer) this.#scope = "group";
    const isOfficer = this.#scope === "officer";
    const officerKit = heldOfficerKit(officer);
    const stack = this.#stack();
    const kits = await kitBundles();
    const label = (s) => s.template?.label || say("kits.random.label");
    const nodes = kitGroups(group, this.#scope);
    const named = this.#scope === "group" ? nodes.filter((n) => n.owned).flatMap((n) => n.group.system.stacks) : stack ? [stack] : [];
    const bodies = this.#scope === "body" && stack ? this.#bodies(stack) : [];
    let member = bodies.find((m) => m.key === this.#memberKey) ?? null;
    // With no pristine body left to make individual, the select shows a recorded one, and that is the one chosen.
    if (!member && bodies.length && stack && group.system.pristineCountOf(stack) === 0) {
      member = bodies[0];
      this.#memberKey = member.key;
    }

    context.canWrite = group.isOwner && !group.compendium?.locked;
    context.scopes = ["group", "stack", "body", ...(officer ? ["officer"] : [])].map((value) => ({ value, label: say(`kits.window.scope${value[0].toUpperCase()}${value.slice(1)}`), checked: value === this.#scope }));
    context.stackOptions = this.#scope === "group" || isOfficer ? [] : stacks.map((s) => ({ value: s.key, label: label(s), selected: s.key === stack?.key }));
    context.bodyOptions = this.#scope === "body" && stack
      ? [
          ...(group.system.pristineCountOf(stack) > 0 ? [{ value: "", label: say("kits.window.newBody"), selected: !member }] : []),
          ...this.#bodies(stack).map((m) => ({ value: m.key, label: memberName(stack, m), selected: m.key === member?.key })),
        ]
      : [];
    context.tools = TOOLS.map((key) => ({ key, label: say(`kits.window.tool${key[0].toUpperCase()}${key.slice(1)}`), pressed: key === this.#tool }));
    context.random = this.#tool === "random";
    context.leaveHand = this.#leaveHand;
    context.onlySuits = this.#onlySuits;

    // The random tool: each stack the scope reaches and what it would draw from.
    const held = (s) => (this.#scope === "body" ? member?.kit : heldKit(s));
    const rows = [];
    if (isOfficer) {
      const suiting = officerCandidates(kits, officerFacts(group));
      const hand = this.#leaveHand && officerKit?.by === "hand";
      rows.push({
        label: officer.name,
        bodies: "",
        bodiesTip: "",
        text: hand ? say("kits.random.hand", { name: officerKit.name }) : suiting.length ? say("kits.random.suitCount", { n: suiting.length }) : say("kits.random.none"),
        tip: suiting.length ? say("kits.random.rowTip", { n: suiting.length, stack: officer.name, names: suiting.map((k) => k.name).join(", ") }) : "",
        hand,
        draws: !hand && suiting.length > 0,
      });
    }
    for (const { group: g, nested, owned } of isOfficer ? [] : nodes) {
      // A nested group's stacks stand under a heading of its name; one this seat does not own is named and left out.
      if (nested) rows.push({ heading: g.name, note: owned ? "" : say("kits.random.notOwner") });
      if (!owned) continue;
      for (const { stack: s, reason } of reach(g.system.stacks, { scope: this.#scope === "body" ? "stack" : this.#scope, stackKey: stack?.key })) {
        const suiting = kits.filter((k) => suitingOf(k, s).suits);
        const hand = this.#leaveHand && held(s)?.by === "hand";
        let text;
        let draws = false;
        if (reason) text = say(`kits.random.${reason}`);
        else if (hand) text = say("kits.random.hand", { name: held(s).name });
        else if (!suiting.length) text = say("kits.random.none");
        else {
          text = say("kits.random.suitCount", { n: suiting.length });
          draws = true;
        }
        rows.push({
          label: label(s),
          bodies: s.size?.current ?? 0,
          bodiesTip: say("kits.random.bodiesTip"),
          text,
          tip: suiting.length ? say("kits.random.rowTip", { n: suiting.length, stack: label(s), names: suiting.map((k) => k.name).join(", ") }) : "",
          hand,
          draws,
        });
      }
    }
    context.rows = rows;
    context.canDraw = rows.filter((r) => r.draws).length;
    context.canDrawLine = say("kits.random.canDraw", { n: context.canDraw, m: rows.filter((r) => !r.heading).length });

    // The choose tool: the library's kits, the ones that suit the scope first.
    const suitsAny = (k) => (isOfficer ? suitReading(kitOf(k)?.suits, officerFacts(group)).suits : named.some((s) => suitingOf(k, s).suits));
    // Grouped by the book each was read from, a kit made by hand last; a heading is drawn only where more than one group shows.
    const bookName = (k) => (kitBook(k) ? (BOOKS[kitBook(k)]?.label ?? kitBook(k)) : say("kits.list.byHand"));
    const shown = kits
      .filter((k) => !this.#onlySuits || suitsAny(k))
      .sort((a, b) => (kitBook(a) ? 0 : 1) - (kitBook(b) ? 0 : 1) || bookName(a).localeCompare(bookName(b)) || a.name.localeCompare(b.name));
    const grouped = new Set(shown.map(kitBook)).size > 1;
    const givenHere = isOfficer ? (officerKit ? [officerKit] : []) : this.#scope === "body" ? (member?.kit?.ref ? [member.kit] : []) : named.map((s) => heldKit(s)).filter(Boolean);
    const pick = this.#pick === "off" && givenHere.length ? "off" : (kits.find((k) => k.uuid === this.#pick)?.uuid ?? "");
    context.kitCount = say("kits.list.inLibrary", { n: kits.length });
    context.kits = shown.map((k, i) => {
      const holds = holdsOf(k);
      const data = kitOf(k);
      const fits = suitsAny(k);
      return {
        heading: grouped && (!i || kitBook(shown[i - 1]) !== kitBook(k)) ? bookName(k) : "",
        uuid: k.uuid,
        name: k.name,
        checked: k.uuid === pick,
        line: suitsLine(data),
        notSuit: !fits,
        notSuitLine: say("kits.list.notSuit"),
        items: say("kits.list.items", { n: holds.count }),
        itemsTip: say("kits.list.itemsTip", { n: holds.count, kinds: holds.kinds.map((x) => `${x.n} ${x.type}`).join(", ") }),
        cite: data?.cite ?? "",
        needsSuits: !suitingOf(k, { template: {} }).says,
      };
    });
    context.empty = !shown.length;
    context.emptyLine = say("kits.list.empty");
    context.takeOff = givenHere.length
      ? { checked: pick === "off", label: say("kits.list.takeOff"), line: say("kits.list.takeOffLine", { name: [...new Set(givenHere.map((k) => k.name))].join(", ") }) }
      : null;

    // What a press will change, said before it is pressed.
    const chosen = kits.find((k) => k.uuid === pick) ?? null;
    const steps = [];
    if (isOfficer) {
      if (pick === "off") steps.push({ left: officer.name, right: say("kits.change.off", { stack: officer.name, kit: givenHere[0]?.name ?? "" }) });
      else if (chosen) steps.push({ left: say("kits.change.officer", { name: officer.name }), right: "" });
    } else if (pick === "off") steps.push({ left: label(named[0] ?? {}), right: say("kits.change.off", { stack: label(named[0] ?? {}), kit: givenHere[0]?.name ?? "" }) });
    else if (chosen && this.#scope === "group") steps.push({ left: say("kits.random.stacks"), right: say("kits.change.giveGroup", { kit: chosen.name }) });
    else if (chosen && stack && this.#scope === "stack") steps.push({ left: label(stack), tip: say("kits.change.bodiesTip"), right: say("kits.change.give", { n: stack.size?.current ?? 0, stack: label(stack), kit: chosen.name }) });
    else if (chosen && stack) steps.push({ left: label(stack), right: say("kits.change.body", { name: member ? memberName(stack, member) : say("kits.window.newBody"), stack: label(stack), kit: chosen.name }) });
    if (chosen && !isOfficer) steps.push({ left: say("kits.change.stats"), right: "" }, { left: say("kits.change.keeps"), right: "" });
    context.steps = steps;

    context.foot = {
      note: this.#status || say(this.#tool === "random" ? "kits.foot.random" : "kits.foot.choose"),
      action: this.#tool === "random" ? "draw" : "give",
      rolls: this.#tool === "random",
      primary: say(this.#tool === "random" ? "kits.foot.draw" : pick === "off" ? "kits.foot.takeOff" : "kits.foot.give"),
      disabled: !context.canWrite || (this.#tool === "random" ? !context.canDraw : !pick),
      cancel: game.i18n.localize("COMMON.Cancel"),
    };
    context.pick = pick;
    return context;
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
      for (const { label, result, skippedGroup } of results) if (!result.ok && !skippedGroup) notifyGuidance("warn", say(`kits.refused.${result.reason}`, { label }));
      const taken = results.filter((r) => r.result.ok).length;
      this.#status = `${say(countKey("kits.result.takenOff", taken), { n: taken })}${nestedClauses(results)}`;
    } else {
      const bundle = kits.find((k) => k.uuid === pick);
      if (!bundle) return;
      this.#status = tellResults(await giveKit(this.#group, bundle, { ...this.#target(), by: "hand" }), bundle);
    }
    this.render();
  }

  /** The primary press of Pick at random. */
  static async #onDraw() {
    const results = await drawKits(this.#group, { ...this.#target(), leaveHand: this.#leaveHand });
    // The officer's one row is told as a kit given to it, as a hand's give is.
    this.#status = this.#scope === "officer" ? tellResults(results, results[0]?.result?.ok ? { name: results[0].result.name } : null) : tellResults(results);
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
 * @param {{scope?: "group"|"stack"|"body"|"officer", stackKey?: string, memberKey?: string}} [opts]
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
