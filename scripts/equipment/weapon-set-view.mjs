/* global game */
/**
 * What the weapon-set surfaces say: the rows of the Equipment tab's Weapon sets
 * rule, the grip-cell menu's entries, an away weapon's Pick up, and the words a
 * switch reports with (a card in a fight, a notice out of one, a refusal, a
 * Judge's warning). Every function reads the model (`weapon-sets.mjs`,
 * `switch-costs.mjs`) and returns plain data, and takes the localizer as `t` (a
 * `makeLoc(LANG)` formatter by default), so the suite pins the wording without a
 * Foundry.
 *
 * A figure here is a plan's own: a step's cost word is the `access` label its
 * `ACCESS_COSTS` id already has, a total counts the steps that cost an action,
 * and a total or a step with nothing read is empty beside the page reference its
 * tooltip carries. No cost, page wording or number is written in this file.
 */
import { MODULE_ID, ITEM_FLAGS, LANG } from "./constants.mjs";
import { SET_KEYS, GESTURES, DROPPED, weaponSets, activeSet, slotChoices, planSwitch } from "./weapon-sets.mjs";
import { switchCost, switchCostSource } from "./switch-costs.mjs";
import { isThrownAway } from "./ammo.mjs";
import { conditionLabel } from "../lib/conditions.mjs";
import { countKey, makeLoc } from "../lib/util.mjs";

/** The localizer every function here takes by default: keys under `ACKS-EQUIPMENT`. */
export const say = makeLoc(LANG);

const w = (key) => `weaponSwitch.${key}`;

/**
 * A plan's total as a figure: "1 action" or "N actions" through the lang plural,
 * the `free` label for a total of `"free"`, and the empty string for a null total
 * (a step whose cost nothing read), which is shown as an empty cell.
 * @param {number|"free"|null} total a plan's `total`
 * @param {Function} [t]
 * @param {string} [lang] the language whose plural rule picks the form
 */
export function totalText(total, t = say, lang) {
  if (total === "free") return t("access.free");
  if (!Number.isFinite(total)) return "";
  return t(countKey(w("total"), total, lang), { n: total });
}

/** The label an `ACCESS_COSTS` id already has (`action`, `free`), empty for any other. */
export function costWord(cost, t = say) {
  return cost === "action" || cost === "free" ? t(`access.${cost}`) : "";
}

/**
 * A step's words: sheatheDraw "Sheathe X, draw Y"; a drop that carries a draw
 * (two items) "Drop X, draw Y" and a lone drop "Drop X"; draw "Draw Y" (naming
 * the container it comes out of); sheathe "Sheathe X"; pickUp "Pick up X";
 * readyShield "Sling X" when `direction` is `"out"` and "Ready X" otherwise.
 * @param {{step: string, items: {name: string}[], container?: string|null, direction?: string|null}} step a plan step
 * @param {Function} [t]
 */
export function stepLabel(step, t = say) {
  const [first, second] = step.items ?? [];
  const name = first?.name ?? "";
  switch (step.step) {
    case "sheatheDraw":
      return t(w("step.sheatheDraw"), { out: name, in: second?.name ?? "" });
    case "drop":
      return second ? t(w("step.drop"), { out: name, in: second.name }) : t(w("step.dropOnly"), { name });
    case "draw":
      return step.container ? t(w("step.drawFrom"), { name, container: step.container }) : t(w("step.draw"), { name });
    case "sheathe":
      return t(w("step.sheathe"), { name });
    case "pickUp":
      return t(w("step.pickUp"), { name });
    case "readyShield":
      return t(w(step.direction === "out" ? "step.sling" : "step.ready"), { name });
    default:
      return name;
  }
}

/**
 * One step as a tooltip line: its label and cost word and the page it was read
 * from; a waived step names each ability that waives it with that ability's page
 * (the waiver's own reference where the ability carries none); a step with no
 * cost read is its label and a page reference alone. `fallbackCite` stands in
 * for the page of a blank step that carries none (a draw with nothing printed
 * on it, or any step under a Judge's table), and the page this feature ships
 * stands in last. A Judge's table has no page, so a step with a figure carries
 * the figure alone.
 * @param {object} step a plan step
 * @param {Function} [t]
 * @param {string|null} [fallbackCite]
 */
export function stepLine(step, t = say, fallbackCite = null) {
  const label = stepLabel(step, t);
  const cite = (text, page) => (page ? t(w("withCite"), { text, cite: page }) : text);
  if (step.cost === null || step.cost === undefined) return cite(label, step.cite ?? fallbackCite ?? t(w("cite")));
  const base = t(w("line"), { step: label, cost: costWord(step.cost, t) });
  if (step.waived) {
    const by = (step.waivedBy ?? []).map((b) => cite(b.name, b.cite || t(w("waiverCite")))).join(", ");
    return t(w("waivedBy"), { text: base, by });
  }
  return cite(base, step.cite);
}

/**
 * A plan's tooltip: the gesture with its total, then every step with its cost
 * and page, joined by " · ". With the total blank the gesture's name is left
 * out and the steps stand alone.
 * @param {{gesture: string, total: number|"free"|null, steps: object[]}} plan
 * @param {Function} [t]
 * @param {string|null} [fallbackCite]
 */
export function planTip(plan, t = say, fallbackCite = null) {
  const total = totalText(plan.total, t);
  const head = total ? t(w("headTotal"), { gesture: t(w(`gesture.${plan.gesture}`)), total }) : "";
  return [head, ...plan.steps.map((s) => stepLine(s, t, fallbackCite))].filter(Boolean).join(" · ");
}

/**
 * The page the switch costs were read from for a tooltip, null where a Judge's table holds them.
 * @param {unknown} holder the actor (or its item) whose stamp names the page
 */
export function sourceCite(holder) {
  const source = switchCostSource(holder);
  return source.judge ? null : source.cite;
}

/** One gesture of one set as a button: its label, its total figure, its tooltip and accessible name; null for a plan that is none or names nothing. */
function gestureView(plan, gesture, t, cite) {
  if (!plan.valid || plan.empty) return null;
  const label = t(w(`gesture.${gesture}`));
  const total = totalText(plan.total, t);
  return { gesture, label, total, tip: planTip(plan, t, cite), aria: total ? t(w("gestureTotal"), { gesture: label, total }) : label, plan };
}

/** The options of a slot's select: an empty choice, then each item, the stored one selected. */
function optionsOf(items, current, t) {
  return [{ id: "", name: t(w("emptySlot")), selected: !current }, ...items.map((/** @type {{id: string, uuid: string, name: string}} */ i) => ({ id: i.id, uuid: i.uuid, name: i.name, selected: i.id === current }))];
}

/**
 * The Weapon sets rows, one per set: `{key, label, active, empty, main, off,
 * grip, aria, rememberAria, rememberTip, gestures}`. `main` and `off` carry their `options` (`off` is
 * `{both: true}` and no options where the main weapon takes both hands), `grip`
 * is null unless a grip may be chosen, and `gestures` lists the two switches
 * (each with its total and tooltip) for a set that is neither in hand nor empty.
 * @param {Actor.Stored} actor
 * @param {object} [options]
 * @param {Function} [options.t]
 * @param {Function} [options.planner] stand-in for `planSwitch`, for the suite
 */
export function setRows(actor, { t = say, planner = planSwitch } = {}) {
  const sets = weaponSets(actor);
  const active = activeSet(actor);
  const cite = sourceCite(actor);
  return SET_KEYS.map((key) => {
    const set = sets[key];
    const choices = slotChoices(actor, key);
    const empty = !set.main && !set.off;
    const label = t(w(`set.${key}`));
    const gestures = active === key || empty ? [] : Object.keys(GESTURES).map((g) => gestureView(planner(actor, key, g), g, t, cite)).filter(Boolean);
    return {
      key,
      label,
      active: active === key,
      empty,
      main: { options: optionsOf(choices.main, set.main, t) },
      off: choices.offBoth ? { both: true, options: [] } : { both: false, options: optionsOf(choices.off, set.off, t) },
      grip: choices.gripOffered
        ? { value: set.grip ?? "", options: ["", "1h", "2h"].map((v) => ({ value: v, label: t(`grip.${v || "auto"}`), selected: (set.grip ?? "") === v })) }
        : null,
      aria: Object.fromEntries(["main", "off", "grip"].map((slot) => [slot, t(w("slotAria"), { set: label, slot: t(w(slot)) })])),
      rememberAria: t(w("rememberNamed"), { set: label }),
      rememberTip: t(w("rememberHint"), { set: label }),
      gestures: gestures.map(({ plan, ...rest }) => rest),
    };
  });
}

/**
 * The compact strip core's sheet draws under Worn & Wielded, one row per set:
 * `{key, label, active, inHand, holds, gestures}`. `holds` is the names the set
 * puts in hand joined by " · " (the main weapon's name then "(both hands)" where
 * it takes both, the empty-slot word for a set naming nothing), `inHand` is the
 * mark's word, and `gestures` is `setRows`' list (empty for a set in hand or a
 * set naming nothing). Null while no set names anything, which is when the strip
 * is not drawn at all.
 * @param {Actor.Stored} actor
 * @param {object} [options]
 * @param {Function} [options.t]
 * @param {Function} [options.planner] stand-in for `planSwitch`, for the suite
 */
export function stripRows(actor, { t = say, planner = planSwitch } = {}) {
  const rows = setRows(actor, { t, planner });
  if (rows.every((r) => r.empty)) return null;
  const sets = weaponSets(actor);
  return rows.map((r) => {
    const names = [sets[r.key].main, sets[r.key].off].map((id) => (id ? actor.items.get(id)?.name : null)).filter(Boolean).join(" · ");
    const holds = !names ? t(w("emptySlot")) : r.off.both ? t(w("heldBoth"), { names }) : names;
    return { key: r.key, label: r.label, active: r.active, inHand: t(w("inHand")), holds, gestures: r.gestures };
  });
}

/** The names a switch brings to hand: the incoming items, else the ones already there, main hand first. */
function namesOf(plan) {
  const items = plan.incoming.length ? plan.incoming : plan.stays;
  return [...items].sort((a, b) => (a.slot === "main" ? 0 : 1) - (b.slot === "main" ? 0 : 1)).map((x) => x.item.name).join(", ");
}

/**
 * The grip-cell menu's entries for switching: one per gesture of each set that
 * is neither in hand nor empty, `{kind: "switch", key, gesture, label, value,
 * tip}`. `value` is the total's figure, null (nothing shown) where it is blank.
 * @param {Actor.Stored} actor
 * @param {object} [options]
 * @param {Function} [options.t]
 * @param {Function} [options.planner] stand-in for `planSwitch`, for the suite
 */
export function menuEntries(actor, { t = say, planner = planSwitch } = {}) {
  const active = activeSet(actor);
  const sets = weaponSets(actor);
  const cite = sourceCite(actor);
  const out = [];
  for (const key of SET_KEYS) {
    if (active === key || (!sets[key].main && !sets[key].off)) continue;
    for (const gesture of Object.keys(GESTURES)) {
      const plan = planner(actor, key, gesture);
      const view = gestureView(plan, gesture, t, cite);
      if (!view) continue;
      out.push({
        kind: "switch",
        key,
        gesture,
        icon: "fa-solid fa-right-left",
        label: t(w("menuEntry"), { set: t(w(`set.${key}`)), gesture: view.label, names: namesOf(plan) }),
        value: view.total || null,
        tip: view.tip,
      });
    }
  }
  return out;
}

/**
 * An away weapon's words, or null for a weapon that is not away: its tag
 * (`On the ground` for a dropped one, `Thrown` for a thrown one), the note that
 * it is not counted, and its Pick up with the cost the table gives that step
 * (empty where nothing was read) and a tooltip naming the step and its page.
 * @param {Item.Stored} item
 * @param {Function} [t]
 */
export function awayView(item, t = say) {
  if (!isThrownAway(item)) return null;
  const dropped = item.getFlag?.(MODULE_ID, ITEM_FLAGS.THROWN_STATE) === DROPPED;
  const cost = switchCost("pickUp", item);
  const cite = sourceCite(item);
  const step = { step: "pickUp", items: [{ name: item.name }], cost, waived: false, waivedBy: [], cite };
  return {
    tag: t(w(dropped ? "away.ground" : "away.thrown")),
    note: t(w("away.note")),
    pickLabel: t(w("away.pickUp")),
    pickAria: t(w("away.pickUpNamed"), { name: item.name }),
    total: totalText(cost === "action" ? 1 : cost === "free" ? "free" : null, t),
    tip: stepLine(step, t, cite),
  };
}

/**
 * Is this actor a combatant in a combat that has started? A switch is told to
 * the table as a card then, and as a notice otherwise.
 * @param {Actor.Stored} actor
 * @param {Iterable<Combat>} combats `game.combats`
 */
export function inStartedCombat(actor, combats) {
  return [...(combats ?? [])].some((c) => c?.started === true && [...(c.combatants ?? [])].some((cb) => cb.actorId === actor?.id || cb.actor?.id === actor?.id));
}

/** The card a switch posts in a fight: its gesture, who, what is in hand, each step as a line, and the total's strip (null where the total is blank). */
function cardOf(result, { name, t, cite }) {
  const plan = result.plan;
  const set = t(w(`set.${plan.key}`));
  const total = plan.total;
  const n = Number.isFinite(total) ? total : null;
  const strip = total === "free" ? { figure: t(w("card.free")), formula: cite ?? "" } : n !== null ? { figure: String(n), formula: [t(countKey(w("unit"), n)), cite].filter(Boolean).join(" · ") } : null;
  return {
    gesture: t(w(`gesture.${plan.gesture}`)),
    actor: name,
    inHand: t(w("card.inHand"), { set, names: namesOf(plan) }),
    steps: plan.steps.map((s) => ({ text: stepLine(s, t, cite) })),
    total: strip,
  };
}

/**
 * What a `switchWeaponSet` result is told as: `{level, text, card, warnings}`.
 * A refusal is `level: "warn"`, its reason and that nothing was switched, with
 * the hand-budget text a blocking violation already carries (`messages`); a
 * switch done is `level: "info"` with `card` set in a fight and the notice text
 * out of one, and `warnings` the Judge's, one line per condition warning.
 * @param {{done: boolean, refusal: object|null, warnings: object[], plan: object|null}} result
 * @param {object} context
 * @param {unknown} context.actor the character whose stored switch costs name the page
 * @param {string} context.name the character's name
 * @param {boolean} context.inCombat the character is in a started combat
 * @param {Function} [context.t]
 * @param {(id: string) => string} [context.conditionName]
 */
export function outcomeOf(result, { actor, name, inCombat, t = say, conditionName = conditionLabel }) {
  const cost = costWord("action", t).toLowerCase();
  const names = (ids) => ids.map(conditionName).join(", ");
  if (!result.done) {
    const r = result.refusal ?? { kind: "unknown" };
    const set = result.plan?.key ? t(w(`set.${result.plan.key}`)) : "";
    const reason
      = r.kind === "violation"
        ? (r.messages ?? []).join(" ")
        : r.kind === "condition"
          ? t(w("refused.condition"), { name, cost, conditions: names(r.conditions ?? []) })
          : r.kind === "notOwner" || r.kind === "busy"
            ? t(w(`refused.${r.kind}`), { name })
            : t(w("refused.empty"), { name, set });
    return { level: "warn", text: [reason, t(w("refused.tail"))].filter(Boolean).join(" "), card: null, warnings: [] };
  }
  const cite = sourceCite(actor);
  const warnings = (result.warnings ?? []).map((x) => t(w("warned"), { name, cost, conditions: names(x.conditions ?? []) }));
  const total = totalText(result.plan.total, t);
  const set = t(w(`set.${result.plan.key}`));
  const text = total ? t(w("notice.inHand"), { name, set, total }) : t(w("notice.inHandBlank"), { name, set });
  return { level: "info", text, card: inCombat ? cardOf(result, { name, t, cite }) : null, warnings };
}
