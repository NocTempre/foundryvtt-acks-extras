/* global game */
/**
 * The Stats tab's data: what is not a throw. The six attributes (checks are
 * not rolls in ACKS II, so no die), the training as the most explicit list
 * the grammar allows — every style, every weapon of the equipment table as
 * its own pill under whichever organisation the viewer chose, every armour
 * rung and the shield — each pill saying where it came from and whether a hand
 * moved it off what the class prints; movement by mode, vision light by
 * light, the vitals, and the throw targets and roll modifiers the Rolls tab
 * reads (this is the pen; Rolls is the gauge).
 */
import { LANG, SAVE_KEYS, ADVENTURING_KEYS, MOVE_MODES, LIGHT_ICONS } from "../constants.mjs";
import { makeLoc, numOrNull, toNum as num } from "../../lib/util.mjs";
import { inService } from "../../lib/actor-read.mjs";
import { getPath } from "../../lib/dotted-path.mjs";
import { profileStrips, SLOT_VOCAB } from "../../lib/proficiency-strip.mjs";
import { EFFECT_DOMAINS } from "../../equipment/constants.mjs";
import { weaponProficiency, isWeaponProficient, armorMax } from "../../equipment/proficiency.mjs";
import { grantMatches } from "../../equipment/grant-tokens.mjs";
import { focusGroup } from "../../equipment/profiles.mjs";
import { buildLoadoutParts, collectStringFlags, findLoadoutEffect, loadoutPart, partSource } from "../../equipment/effects.mjs";
import { acReadings, getLoadout } from "../../equipment/loadout.mjs";
import { armourTrainingRows } from "../../equipment/abilities-bridge.mjs";
import { standingModifiers } from "../../lib/typed-modifiers.mjs";
import { SHORTCUT_LISTS, TRAINING_VIEWS, arrangeUnits, coverageOf, coveredUnits, shortcuts } from "../../equipment/training-view.mjs";
import { WEAPON_LISTS_DOC, categoryOptions, optionFindings, weaponOptions } from "../../lib/weapons.mjs";
import { citeOf } from "../../lib/tables.mjs";
import { healRate, restDieCite } from "../../lib/heal-rate.mjs";
import { trainingSourceName, trainingProvenance, editedSlots, editedWeaponTokens, classTraining, hasBoundClass, hasTraining, trainingClassItem } from "../../classes/training.mjs";
import { hitPointAuditText } from "../../classes/hitpoints.mjs";
import { isZeroLevel } from "../../classes/zero-level.mjs";
import { LIGHT_SOURCES, lightTableFigures, lightCite } from "../../lib/light.mjs";
import { senseCite, senseProfile, VISION_MODES } from "../../lib/senses.mjs";
import { engagementFeet } from "../../lib/distance-units.mjs";
import { itemCite } from "../../lib/item-run-logic.mjs";
import { ATTRIBUTES, slug } from "../../lib/vocab.mjs";
import { carriesMorale, signed, storedSystem } from "../view-model.mjs";
import { blankLoyaltyCite } from "../../lib/score-bounds.mjs";
import { saveSystemKey, saveLabel, saveModifiers } from "../snapshot.mjs";
import { effectLines, kindWords, lineLabel } from "../../lib/roll-mods.mjs";

const loc = makeLoc(LANG);
const norm = (s) => String(s ?? "").toLowerCase().replaceAll(/[^a-z]/g, "");

/**
 * The names a pill's tooltip lists as its sources, class first. A flag has
 * no name; it reads as the sheet's own profile.
 */
function sourceNames(contributions) {
  const names = [];
  for (const c of contributions) {
    const name = c.source === "flag" ? loc("stats.sourceFlag") : c.name || loc(`stats.source.${c.source}`);
    if (!names.includes(name)) names.push(name);
  }
  return names;
}

/**
 * Decorate one pill with its provenance and its edit state. `covering` tests
 * whether a contribution's token reaches this pill.
 */
function annotate(pill, contributions, covering, { editing, edited }) {
  const mine = contributions.filter((c) => c.tokens.some(covering));
  const fromClass = mine.some((c) => c.source === "class");
  const others = sourceNames(mine.filter((c) => c.source !== "class"));
  const locked = editing && pill.on && !fromClass && others.length > 0;
  const tip = [pill.label];
  if (locked) tip.push(loc("stats.lockedTip", { names: others.join(", ") }));
  else if (others.length) tip.push(loc("stats.sourceTip", { names: others.join(", ") }));
  if (edited) tip.push(loc("stats.editedTip"));
  return { ...pill, fromClass, others, locked, edited, editing, tooltip: tip.join(" · ") };
}

/**
 * Where a printed option or Weapon Focus was read, as its tooltip names it:
 * its list, its marker where it has one, and its page. A Judge's override
 * carries no page (`citeOf` answers null), and says so.
 */
function optionWhere(option) {
  const where = [loc(`stats.optionList.${option.list}`), option.marker].filter(Boolean).join(" ");
  const table = option.list === "focus" ? "focus" : "options";
  const page = citeOf(WEAPON_LISTS_DOC, table);
  const cite = page ? option.cite || page : null;
  return cite ? loc("stats.optionWhereCited", { where, cite }) : loc("stats.optionWhereJudge", { where });
}

/** What every category header's tooltip reads, once: the options, which hold each category, the predicates and the findings. */
function tipContext() {
  return { options: weaponOptions(), held: categoryOptions(), predicates: shortcuts().filter((s) => s.kind === "predicate"), found: optionFindings() };
}

/**
 * The printed options a category group's tooltip names as holding its weapons:
 * the noun-list options the placement put a weapon of the group on
 * (`categoryOptions`) and the size-and-use options one of them satisfies, in
 * the order the import lists them, each by its printed words and where it was
 * read. The restricted list's single picks are the weapons themselves and are
 * not named. With no option list imported the tooltip is the label alone.
 * With options imported it also says where the options fall short: that none
 * holds any of the group's weapons, that no single option holds all of them,
 * and how many of its weapons are in no option at all.
 *
 * @param {{token: string}} group the category group, by its slugged token
 * @param {string} label the group's own name, the tooltip's first part
 * @param {{key: string}[]} members the group's weapons
 * @param {object} [context] `tipContext()`, read once for every group of a build
 */
export function categoryTip(group, label, members, context = tipContext()) {
  const { options, held, predicates, found } = context;
  if (!options.length) return label;
  const keys = new Set(members.map((m) => m.key));
  const token = Object.keys(held).find((t) => slug(t) === group.token);
  const named = new Set((held[token] ?? []).filter((id) => options.find((o) => o.id === id)?.list !== "restricted"));
  for (const s of predicates) if (s.units.some((k) => keys.has(k))) named.add(s.id);
  const holding = options.filter((o) => named.has(o.id)).map((o) => loc("stats.optionHeld", { label: o.label, where: optionWhere(o) }));
  const parts = [label, holding.length ? loc("stats.optionsHolding", { options: holding.join("; ") }) : loc("stats.optionsNoneHold")];
  if (found.notWhole.some((t) => slug(t) === group.token)) parts.push(loc("stats.optionsNotWhole"));
  const loose = members.filter((m) => found.unplaced.includes(m.key)).length;
  if (loose) parts.push(loc("stats.optionsLoose", { count: loose }));
  return parts.join(" · ");
}

/** The face and the `aria-pressed` of each coverage a shortcut can show. */
const SHORTCUT_FACE = Object.freeze({
  all: { icon: "fa-solid fa-circle", pressed: "true" },
  some: { icon: "fa-solid fa-circle-half-stroke", pressed: "mixed" },
  none: { icon: "fa-regular fa-circle", pressed: "false" },
});

/**
 * The quick-select rows under the Weapons heading: one per imported list that
 * holds a group (narrow, broad, martial, Weapon Focus), one button per group
 * by its printed words. A button's state is how much of its weapons the
 * weapons grant a press rewrites covers (`editedWeaponTokens`), so the face and
 * the press read one list. Its tooltip names the list, the marker, the page and
 * how many of its weapons are in the grant; a group no weapon is placed on is
 * `aria-disabled` and says so. With no list imported there are no rows and
 * `imported` is false; the template then draws one caption row carrying the
 * pages that print the groups, with no buttons.
 *
 * @returns {{imported: boolean, rows: {key: string, caption: string, buttons: object[]}[]}}
 */
export function trainingShortcuts(actor) {
  const all = shortcuts();
  if (!all.length) return { imported: false, rows: [] };
  const { units: covered } = coveredUnits(editedWeaponTokens(actor));
  const rows = [];
  for (const list of SHORTCUT_LISTS) {
    const buttons = all
      .filter((s) => s.list === list)
      .map((s) => {
        const state = coverageOf(s.units, covered);
        const held = s.units.filter((k) => covered.has(k)).length;
        const figures = { label: s.label, where: optionWhere(s), held, total: s.units.length };
        return {
          id: s.id,
          label: s.label,
          state,
          on: state === "all",
          partial: state === "some",
          icon: SHORTCUT_FACE[state].icon,
          pressed: SHORTCUT_FACE[state].pressed,
          count: `${held}/${s.units.length}`,
          empty: !s.units.length,
          aria: loc("stats.shortcutAria", { label: s.label, state: loc(`stats.shortcutState.${state}`), held, total: s.units.length }),
          tip: loc(s.units.length ? "stats.shortcutTip" : "stats.shortcutTipEmpty", figures),
        };
      });
    if (buttons.length) rows.push({ key: list, caption: loc(`stats.optionList.${list}`), buttons });
  }
  return { imported: true, rows };
}

/** The shortcut rows, or none when reading them throws: a convenience never kills the tab. */
function shortcutsOrNone(actor) {
  try {
    return trainingShortcuts(actor);
  } catch (error) {
    console.error("acks-extras | the training shortcuts could not be read; the pills stand alone", error);
    return { imported: true, rows: [] };
  }
}

/** The weapon list: every unit once, under the view's groups. */
function weaponGroups(actor, strips, { view, openBuckets, editing, prov, edited }) {
  const prof = weaponProficiency(actor);
  const focus = new Set([...collectStringFlags(actor, EFFECT_DOMAINS.WEAPON_FOCUS)].map(norm));
  const configured = strips.weapons.some((w) => !w.unset);
  const unitOn = (u) => (configured && !prof.all ? isWeaponProficient(actor, u.profile, prof, { grantsOnly: true }) : configured && prof.all);
  // The option tooltips are a convenience: a throw in reading them leaves the header's own name.
  let tips = null;
  if (view === "category") {
    try {
      tips = tipContext();
    } catch (error) {
      console.error("acks-extras | the printed options could not be read; the headers stand unannotated", error);
    }
  }
  const tipFor = (g, label, members) => {
    if (!tips || !g.token) return label;
    try {
      return categoryTip(g, label, members, tips);
    } catch (error) {
      console.error("acks-extras | a category header's printed options could not be named", error);
      return label;
    }
  };
  return arrangeUnits(view).map((g) => {
    const members = g.members.map((u) => {
      const group = focusGroup(u.profile);
      const pill = { key: u.key, token: u.token, label: u.name, icon: u.icon, on: unitOn(u), gold: Boolean(group) && focus.has(norm(group)), unset: !configured };
      return annotate(pill, prov.weapons, (t) => grantMatches(t, u.profile), { editing, edited: edited.weapons.has(u.key) });
    });
    const lit = members.filter((m) => m.on);
    const label = game.i18n.localize(g.label);
    const head = {
      key: g.key,
      token: g.token,
      label,
      // A category group says which printed options hold its weapons; another organisation's group is not one.
      tip: tipFor(g, label, members),
      tier: g.tier ? loc(`stats.tier.${g.tier}`) : "",
      on: members.length > 0 && lit.length === members.length,
      partial: lit.length > 0 && lit.length < members.length,
      unset: !configured,
      edited: members.some((m) => m.edited),
      locked: editing && lit.length > 0 && lit.every((m) => m.locked),
      open: view === "flat" || openBuckets.has(g.key),
      editing,
    };
    return { ...head, members };
  });
}

/**
 * The figure Rolls uses for one modifier row, as a signed note and the tooltip
 * that names where it comes from: the stored value the input holds, then the
 * effects that move it. `stored` and `inForce` are numbers. With `lines`
 * (`effectBreakdown`, empty or not) the tip states the stored value alone
 * wherever an effect moves the figure, and the caller appends the lines and
 * the loadout's parts, which carry the effects' share.
 */
function inForceFigure(stored, inForce, lines = null) {
  const value = signed(inForce);
  const effects = inForce - stored;
  if (lines && (lines.length || effects)) return { value, tip: loc("stats.modifierTipListed", { stored: signed(stored), value }) };
  const tip = effects
    ? loc("stats.modifierTip", { stored: signed(stored), effects: signed(effects), value })
    : loc("stats.modifierTipPlain", { value });
  return { value, tip };
}

/**
 * The lines under a figure an actor's effects move, in the shape of the
 * system's own attack-card breakdown: one line per active effect that changes
 * `key`, named by the effect (`effectLines`) and, where the effect sets,
 * multiplies or bounds the figure, saying the change's type in Foundry's word
 * (`kindWords`), then one for what the effects do
 * that the lines do not account for, so the lines and the stored value add up
 * to the prepared one. The loadout effect is counted in that sum and listed by
 * its own parts (`typedLines`), never twice. A record whose effects cannot be
 * read has no lines.
 * @param {Actor} actor
 * @param {string} key  the change key (`system.ac.mod`)
 * @param {number} stored  the stored value, which the effects replay from
 * @param {number} prepared  the value in force
 * @param {{phase?: string, skip?: Set<string>}} [only]  `phase` keeps only the changes written in that phase (`effectLines`); `skip` holds ids of items whose own effects are left unlisted (their change still counts in the figure the lines add up to)
 * @returns {string[]}
 */
function effectBreakdown(actor, key, stored, prepared, { phase, skip = new Set() } = {}) {
  let lines = [];
  try {
    lines = effectLines(actor, key, { base: stored, phase });
  } catch {
    return [];
  }
  const loadout = findLoadoutEffect(actor);
  const out = lines
    .filter((line) => !loadout || line.effect !== loadout)
    .filter((line) => {
      const parent = /** @type {{parent?: {documentName?: string, id?: string} | null}} */ (line.effect).parent;
      return !(parent?.documentName === "Item" && skip.has(String(parent.id)));
    })
    .map((line) =>
      line.kinds.length
        ? loc("stats.partKind", { label: lineLabel(line), kind: kindWords(line.kinds), value: signed(line.value) })
        : loc("stats.part", { label: lineLabel(line), value: signed(line.value) }),
    );
  const other = prepared - stored - lines.reduce((sum, line) => sum + line.value, 0);
  if (other) out.push(loc("stats.part", { label: game.i18n.localize("ACKS.throw.modifier.otherEffects"), value: signed(other) }));
  return out;
}

/** Why a typed modifier is listed and not applied, as `loc` keys; a figure not imported states none. */
const NOT_APPLIED_REASONS = {
  gateOff: "stats.reason.gateOff",
  covered: "stats.reason.covered",
  gate: "stats.reason.gate",
  condition: "stats.reason.condition",
  scope: "stats.reason.scope",
  narrowed: "stats.reason.narrowed",
  standAside: "stats.reason.standAside",
  notStacking: "stats.reason.notStacking",
};

/**
 * The typed modifiers resolved for this actor, or none: characters only, and
 * an actor with no items (a mock, a bare record) has none.
 */
function typedFor(actor, held) {
  if (actor?.type !== "character" || !actor.items) return { parts: [], listed: [] };
  let loadout = held ?? null;
  try {
    loadout ??= getLoadout(actor);
  } catch {
    loadout = null; // a gate with no loadout answers undecided, which lists it
  }
  return standingModifiers(actor, { ctx: { loadout } });
}

/**
 * The lines a modifier's tooltip adds under its total: each part the loadout
 * effect wrote to one of `paths`, named, with "unverified" on a scan's; then
 * the typed modifiers an ability carries for `target` that are not applied,
 * each with why. A change that lowers a save target is stated as the help it
 * gives, the way the row reads. `written` is the loadout effect's changes with
 * the part naming each, the stored effect's by default; a reading of another
 * loadout passes what that loadout would write.
 */
function typedLines(actor, paths, target, typed, written = storedLoadoutParts(actor)) {
  const lines = [];
  for (const { change, part } of written) {
    if (!paths.includes(change.key)) continue;
    if (!part) continue;
    const raw = Number(change.value);
    const n = change.type === "subtract" && !change.key.startsWith("system.saves.") ? -raw : raw;
    if (!Number.isFinite(n) || !n) continue;
    const label = part.label || (part.labelKey ? game.i18n.localize(part.labelKey) : loc("stats.partLoadout"));
    // A rule whose figure is an imported table names where it was read, at render.
    const source = partSource(part, actor);
    const key = part.unverified ? "stats.partUnverified" : source?.cite ? "stats.partCited" : source?.judge ? "stats.partJudge" : "stats.part";
    lines.push(loc(key, { label, value: signed(n), ...(source?.cite ? { cite: source.cite } : {}) }));
  }
  const seen = new Set();
  const left = [];
  for (const l of typed.listed) {
    if (l.target !== target || seen.has(`${l.itemId}:${l.index}`)) continue;
    seen.add(`${l.itemId}:${l.index}`);
    // A figure not imported has no reason to state: the row is listed by name.
    if (l.reason === "unresolved") {
      left.push(l.label);
      continue;
    }
    const reason = loc(NOT_APPLIED_REASONS[l.reason] ?? NOT_APPLIED_REASONS.condition);
    left.push(loc("stats.notAppliedPart", { label: l.label, reason }));
  }
  if (left.length) lines.push(loc("stats.notApplied", { names: left.join(", ") }));
  return lines;
}

/** The stored loadout effect's changes, each with the part that names it. */
function storedLoadoutParts(actor) {
  const effect = findLoadoutEffect(actor);
  return (effect?.changes ?? []).map((change) => ({ change, part: loadoutPart(effect, change) }));
}

/** A tooltip's total followed by its typed lines, one string. */
const withLines = (tip, lines) => [tip, ...lines].join(" · ");

/**
 * The equipped armour core's AC sums into its base: every equipped armour not
 * typed "shield", each with its own AC figure (`ac.value ?? 0`, as core reads
 * it). The loadout's suits (`extraArmor` and `armor`) and its helmets are
 * exactly that set. A record with no items, or a loadout that cannot be read,
 * has none.
 * @param {Actor} actor
 * @param {object} [held] the actor's loadout, when the caller holds one for this read
 * @returns {{name: string, value: number}[]}
 */
export function summedArmour(actor, held) {
  if (actor?.type !== "character" || !actor.items) return [];
  try {
    const { extraArmor, armor, helmets } = held ?? getLoadout(actor);
    return [...extraArmor, ...(armor ? [armor] : []), ...helmets].map((item) => ({ name: item.name, value: num(item.system?.ac?.value) }));
  } catch {
    return []; // no loadout to read: the base is stated without its names
  }
}

/**
 * The AC rows' tooltips: core's sum in its parts with the actor's numbers —
 * the armour it sums, each piece by name with its own figure and the total,
 * Dexterity, the shield and the stored bonus — then one line per effect that
 * changes `system.ac.mod` or `system.ac.value` (`effectBreakdown`) and each part
 * the loadout effect wrote to the first. The reading without the shield takes
 * the shield's whole share off the value (`shieldACInForce`) and names the
 * parts the loadout without the shield would write, so its parts sum to it.
 * @param {Actor} actor
 * @param {object} sys the prepared system data
 * @param {object} stored the stored system data
 * @param {object} typed the typed modifiers (`standingModifiers`)
 * @param {{name: string, value: number}[]} [armour] the armour core sums, read from the actor by default
 * @param {{share?: number, loadout?: object|null, shieldIds?: string[], unarmoured?: number, unarmouredLoadout?: import("../../equipment/loadout.mjs").Loadout|null}} [bare] the shield's share of the
 *   value and the loadout without the shields (null where none is equipped); by
 *   default core's shield figure and the stored loadout effect's parts. The
 *   shields' item ids leave their own effects' lines out of the reading without
 *   them (the share already takes those changes off). The
 *   unarmoured reading's figure and the loadout without any armour, by default
 *   core's Dexterity-only figure and the stored loadout effect's parts
 * @returns {{shield: string, armour: string, naked: string}}
 */
export function acTips(actor, sys, stored, typed, armour = summedArmour(actor), bare = {}) {
  const dex = actor?.type === "character" ? num(sys.scores?.dex?.mod) : 0;
  const shield = num(sys.ac?.shield);
  const share = bare.share ?? shield;
  const storedMod = num(stored.ac?.mod);
  const total = num(sys.ac?.value);
  const parts = {
    armour: armour.length
      ? loc("stats.acBaseNamed", {
          value: armour.reduce((n, a) => n + a.value, 0),
          items: armour.map((a) => loc("stats.acBaseItem", { name: a.name, value: a.value })).join(", "),
        })
      : loc("stats.acBaseNone"),
    dex: signed(dex),
    stored: signed(storedMod),
  };
  // A final-phase change on `ac.value` itself (a worn item's bonus, written after derived data) is part of core's
  // total that its sum does not name; `effectBreakdown` takes the value before it as its stored figure. A change
  // in the first phase is not listed: core's own sum overwrites the field of a character.
  const effectParts = (/** @type {Set<string>} */ skip) => {
    let valueLines = /** @type {string[]} */ ([]);
    try {
      const net = effectLines(actor, "system.ac.value", { base: total, phase: "final" }).reduce((sum, line) => sum + line.value, 0);
      valueLines = net ? effectBreakdown(actor, "system.ac.value", total - net, total, { phase: "final", skip }) : [];
    } catch {
      valueLines = []; // a record whose effects cannot be read has no lines
    }
    return [...effectBreakdown(actor, "system.ac.mod", storedMod, num(sys.ac?.mod), { skip }), ...valueLines];
  };
  const others = effectParts(new Set());
  const lines = [...others, ...typedLines(actor, ["system.ac.mod"], "ac", typed)];
  let bareLines = lines;
  if (bare.loadout) {
    const { changes, parts: written } = buildLoadoutParts(actor, bare.loadout);
    bareLines = [...effectParts(new Set(bare.shieldIds)), ...typedLines(actor, ["system.ac.mod"], "ac", typedFor(actor, bare.loadout), changes.map((change, i) => ({ change, part: written[i] })))];
  }
  let nakedLines = lines;
  if (bare.unarmouredLoadout) {
    const { changes, parts: written } = buildLoadoutParts(actor, bare.unarmouredLoadout);
    nakedLines = typedLines(actor, ["system.ac.mod"], "ac", typedFor(actor, bare.unarmouredLoadout), changes.map((change, i) => ({ change, part: written[i] })));
  }
  return {
    shield: withLines(loc("stats.acTip", { ...parts, shield: signed(shield), value: total }), lines),
    armour: withLines(loc("stats.acTipNoShield", { ...parts, value: total - share }), bareLines),
    naked: withLines(loc("stats.acNakedTip", { dex: signed(dex), stored: signed(storedMod), value: bare.unarmoured ?? num(sys.ac?.naked) }), nakedLines),
  };
}

/**
 * The Healing Rate field: the figure `healRate` answers (typed, else imported,
 * else the system's, else blank) with its source in the tooltip. A typed rate
 * is marked and names what lies under it, which is what clearing it returns
 * to: the imported rest die with its page (RR ch. 6, Healing), the system's
 * figure, or none.
 * @param {Actor} actor
 * @returns {{value: string, typed: boolean, tip: string, resetTip: string}}
 */
function healingRow(actor) {
  const cite = restDieCite();
  const imported = (die) => (cite ? loc("stats.healImported", { die, cite }) : loc("stats.healImportedJudge", { die }));
  const sourceTip = (rate) => (rate.source === "imported" ? imported(rate.die) : loc("stats.healSystem", { die: rate.die }));
  const rate = healRate(actor);
  if (!rate) return { value: "", typed: false, tip: loc("stats.healNone"), resetTip: "" };
  if (rate.source !== "typed") return { value: rate.die, typed: false, tip: sourceTip(rate), resetTip: "" };
  const under = healRate({ type: actor.type, system: actor.system, getFlag: () => null });
  return {
    value: rate.die,
    typed: true,
    tip: loc("stats.healTyped", { under: under ? sourceTip(under) : loc("stats.healUnderNone") }),
    resetTip: loc("stats.healReset"),
  };
}

/**
 * The Stats tab's throw group: the targets (attack throw, saves, adventuring)
 * and the four modifiers. Every input renders the STORED value; each modifier
 * that Rolls also shows carries the signed figure in force beside it and a
 * tooltip saying how that figure is made. Initiative reads the prepared
 * total, which the system makes from the modifier and, on a character, the
 * Dexterity modifier; what is left over is the effects'. Each tooltip then
 * names the typed modifiers the loadout applied to that field and those an
 * ability carries for it and does not apply. The save row's figure is the
 * shared modifier in force, its effects named a line each (`effectBreakdown`); a save that a narrower modifier or a condition
 * moves further is named beside it.
 * @param {Actor} actor
 * @param {object} [opts] what the caller already read for this render
 * @param {object} [opts.loadout] the actor's loadout
 * @param {object} [opts.typed] `typedFor`'s answer for the same loadout
 */
export function buildThrows(actor, { loadout, typed: held } = {}) {
  const sys = actor.system ?? {};
  const stored = storedSystem(actor);
  const typed = held ?? typedFor(actor, loadout);
  const surpriseOthers = num(stored.surprise?.surpriseothers);
  const avoidSurprise = num(stored.surprise?.avoidsurprise);
  const initiativeTotal = num(sys.initiative?.value);
  const initiative = signed(initiativeTotal);
  const initiativeStored = num(stored.initiative?.mod);
  const dex = actor.type === "character" ? num(sys.scores?.dex?.mod) : 0;
  const initiativeTip = withLines(
    loc("stats.initiativeTip", {
      stored: signed(initiativeStored),
      dex: signed(dex),
      effects: signed(initiativeTotal - initiativeStored - dex),
      value: initiative,
    }),
    typedLines(actor, ["system.initiative.mod"], "initiative", typed),
  );
  const saveModStored = num(stored.save?.mod);
  const saveModInForce = num(sys.save?.mod, saveModStored);
  const saveEffects = effectBreakdown(actor, "system.save.mod", saveModStored, saveModInForce);
  const saveFigure = inForceFigure(saveModStored, saveModInForce, saveEffects);
  // The page that prints the saving throw rides the head of the tip, ahead of the lines that name its parts.
  saveFigure.tip = `${saveFigure.tip} ${loc("stats.saveCite")}`;
  let perSave = {};
  try {
    perSave = actor.items ? saveModifiers(actor) : {};
  } catch {
    perSave = {}; // a record with no effects to read has no per-save figure
  }
  // `saveModifiers` answers the effects' shift alone; the stored modifier sits under every save, so a save's own
  // total is the stored figure plus that shift, and it is named only where it departs from the figure in force.
  const saveTotal = (k) => saveModStored + perSave[k];
  const further = SAVE_KEYS.filter((k) => Number.isFinite(perSave[k]) && saveTotal(k) !== saveModInForce).map((k) =>
    loc("stats.saveFor", { save: saveLabel(k), value: signed(saveTotal(k)) }),
  );
  const savePaths = ["system.save.mod", ...SAVE_KEYS.map((k) => `system.saves.${saveSystemKey(k)}.value`)];
  const surpriseOthersNow = inForceFigure(surpriseOthers, num(sys.surprise?.surpriseothers));
  const avoidSurpriseNow = inForceFigure(avoidSurprise, num(sys.surprise?.avoidsurprise));
  return {
    saves: SAVE_KEYS.map((k) => ({ key: k, label: saveLabel(k), value: num(stored.saves?.[saveSystemKey(k)]?.value), path: `system.saves.${saveSystemKey(k)}.value` })),
    saveMod: saveModStored,
    saveModNow: { value: saveFigure.value, tip: withLines(saveFigure.tip, [...saveEffects, ...further, ...typedLines(actor, savePaths, "save", typed)]) },
    adventuring: ADVENTURING_KEYS.map((k) => ({ key: k, label: game.i18n.localize(`ACKS.adventuring.${k}`), value: num(stored.adventuring?.[k]), path: `system.adventuring.${k}` })),
    initiativeMod: num(stored.initiative?.mod),
    initiative,
    initiativeTip,
    surpriseOthers,
    surpriseOthersNow,
    avoidSurprise,
    avoidSurpriseNow: { ...avoidSurpriseNow, tip: withLines(avoidSurpriseNow.tip, typedLines(actor, ["system.surprise.avoidsurprise"], "surprise", typed)) },
    healing: healingRow(actor),
    morale: carriesMorale(actor) ? { value: num(stored.details?.morale) } : null,
  };
}

/**
 * One light's vision row: how far it reaches, from the imported light table,
 * with the page it was read from as the value's tooltip. Until the table is
 * imported the value is blank, and an empty span has no area for a pointer, so
 * the row's page reference is `labelTip`, set on the label.
 */
export function lightRow(key) {
  const icon = LIGHT_ICONS[key] ?? LIGHT_ICONS.torch;
  const label = loc(`vision.${key}`);
  const dim = lightTableFigures(key).dim;
  if (dim == null) return { icon, label, value: "", note: "", labelTip: loc("vision.lightPage") };
  const cite = lightCite();
  return { icon, label, value: `${dim}′`, tip: cite ? loc("vision.lightTip", { cite }) : loc("vision.lightTipJudge") };
}

/**
 * The Vision block of a blinded character: every sight row reads 0′ and
 * Daylight says why, the shadowy senses keep their reach where they are the
 * view, touch has its own row at the engagement reach, and beholding is
 * immune. The tooltips name the field and cite Appendix B, nothing more.
 */
export function blindedVisionRows(profile, reach) {
  const shadowy = profile.visionMode === VISION_MODES.SHADOWY;
  return [
    { icon: LIGHT_ICONS.blind, label: loc("vision.daylight"), value: "0′", note: loc("vision.blindedNote") },
    { icon: LIGHT_ICONS.dark, label: loc("vision.dark"), value: "0′" },
    ...Object.keys(LIGHT_SOURCES).map((key) => ({ icon: LIGHT_ICONS[key] ?? LIGHT_ICONS.torch, label: loc(`vision.${key}`), value: "0′" })),
    { icon: LIGHT_ICONS.shadowy, label: loc("vision.shadowy"), ...(shadowy ? reach : { value: "0′" }) },
    { icon: LIGHT_ICONS.lightless, label: loc("vision.lightless"), value: "0′" },
    { icon: LIGHT_ICONS.touch, label: loc("vision.touch"), value: `${engagementFeet()}′`, tip: loc("vision.touchTip") },
    { icon: LIGHT_ICONS.beholding, label: loc("vision.beholding"), value: loc("vision.beholdingValue"), tip: loc("vision.beholdingTip") },
  ];
}

/**
 * The reach cell of the dark sense a character sees by: its radius with the
 * page the shadowy senses' radius was read from as the value's tooltip, or,
 * with no radius imported, a blank value and the kind's page reference alone as
 * `labelTip`, for the row's label (a character with no dark sense has no kind
 * and no `labelTip`). `statCite` is the page a stat line's own reach is tipped
 * with, "" when none is recorded.
 */
export function senseReach(profile, kind, statCite = "") {
  if (profile.sightRange == null) {
    const page = kind === "shadowy" ? "vision.shadowyPage" : kind === "lightless" ? "vision.lightlessPage" : null;
    return { value: "", note: "", ...(page ? { labelTip: loc(page) } : {}) };
  }
  const value = `${num(profile.sightRange)}′`;
  if (kind === "lightless" && profile.rangeSource === "stat") {
    return { value, note: "", tip: statCite ? loc("vision.senseTipStat", { cite: statCite }) : loc("vision.senseTipStatLine") };
  }
  if (kind !== "shadowy" && kind !== "lightless") return { value, note: "" };
  const cite = senseCite(kind);
  return { value, note: "", tip: cite ? loc("vision.senseTip", { cite }) : loc("vision.senseTipJudge") };
}

/**
 * One armour-training ability's line under the armour rungs: the rungs it
 * adds, its step times its rank, with the parts and the page the import read
 * as the value's tooltip. With no step imported the value is blank and the
 * line's page reference alone is `labelTip`, for the label: the ability's own
 * recorded page when it has one, else the page that prints armour training.
 */
export function armourStepRow({ name, step, rank, steps, cite }) {
  if (step == null) return { label: name, value: "", note: "", labelTip: cite || loc("stats.armourStepPage") };
  const parts = { step: num(step), rank: num(rank), steps: signed(num(steps)) };
  return { label: name, value: signed(num(steps)), tip: cite ? loc("stats.armourStepTip", { ...parts, cite }) : loc("stats.armourStepTipRow", parts) };
}

/**
 * The Adjustments group's rows, in the order the system's own Actor Tweaks
 * listed them: each a path the system stores, its label the system's own.
 * `judge` rows are the two Tweaks disables for a seat that is not the
 * Judge's. A path the actor's data model does not declare is no row, so the
 * forced maximum load appears only where the system has it.
 */
const ADJUSTMENT_ROWS = Object.freeze([
  { path: "system.spells.enabled", label: "ACKS.Spellcaster", check: true },
  { path: "system.retainer.enabled", label: "ACKS.Hireling", check: true },
  { path: "system.details.xp.bonus", label: "ACKS.details.experience.bonus" },
  { path: "system.details.xp.share", label: "ACKS.details.experience.share", tip: "stats.adjust.shareTip" },
  { path: "system.attack.mod.melee", label: "ACKS.MeleeBonus" },
  { path: "system.attack.mod.missile", label: "ACKS.MissileBonus" },
  { path: "system.damage.mod.melee", label: "ACKS.MeleeDamageBonus" },
  { path: "system.damage.mod.missile", label: "ACKS.MissileDamageBonus" },
  { path: "system.movement.mod", label: "ACKS.movement.bonus" },
  { path: "system.config.movementAuto", label: "ACKS.Setting.MovementAuto", check: true, judge: true },
  { path: "system.encumbrance.forcemax", label: "ACKS.EncumbranceStone", judge: true },
]);

/**
 * The figure a stored field starts on, 0 where the schema states none.
 * @param {Actor} actor
 * @param {string} path  from `system.` down
 * @returns {number}
 */
function startsAt(actor, path) {
  const schema = actor.system.schema;
  return (schema?.getField ? numOrNull(getPath(schema.getField(path.slice("system.".length)), "initial")) : null) ?? 0;
}

/**
 * What a character its owner holds still lacks to start, which its sheet
 * offers with the edit switch off: scores while none was rolled or typed, a
 * class while none is named. A 0th-level character wants no class. Null once
 * nothing is missing.
 * @param {Actor} actor
 * @returns {{scores: boolean, class: boolean} | null}
 */
export function startOf(actor) {
  if (!actor.isOwner) return null;
  const scores = Boolean(getPath(actor, "system.isNew")) && Object.keys(ATTRIBUTES).map((key) => `system.scores.${key}.value`).every((path) => num(getPath(actor, path)) === startsAt(actor, path));
  const noClass = !getPath(actor, "system.details.class") && !isZeroLevel(actor);
  return scores || noClass ? { scores, class: noClass } : null;
}

/**
 * The Adjustments group: the hand-set figures the system's Actor Tweaks held,
 * read from the stored data so an effect's result is never written back. Shown
 * to an owner, as the system shows its Tweaks entry; null to anyone else.
 * `locked` is a Judge-only row for a seat that is not a Judge. Outside edit
 * mode only the figures moved off their start stand.
 * @param {Actor} actor
 * @param {unknown} stored
 * @param {boolean} editing
 */
function adjustmentsOf(actor, stored, editing) {
  if (!actor.isOwner) return null;
  const schema = actor.system.schema;
  /** @type {(path: string) => boolean} */
  const declared = (path) => !schema?.getField || Boolean(schema.getField(path.slice("system.".length)));
  /** @type {(path: string) => unknown} */
  const read = (path) => getPath(stored, path.slice("system.".length));
  /** @type {(row: {path: string, check?: boolean}) => boolean} */
  const moved = ({ path, check }) => !check && (numOrNull(read(path)) ?? startsAt(actor, path)) !== startsAt(actor, path);
  const rows = ADJUSTMENT_ROWS.filter((r) => declared(r.path) && (editing || moved(r))).map((r) => {
    const locked = Boolean(r.judge) && !game.user.isGM;
    const value = read(r.path);
    return {
      path: r.path,
      label: game.i18n.localize(r.label),
      check: Boolean(r.check),
      value: r.check ? Boolean(value) : numOrNull(value),
      locked,
      tip: locked ? loc("stats.adjust.judgeTip") : r.tip ? loc(r.tip) : loc("stats.adjust.tip"),
    };
  });
  return { rows };
}

/**
 * Build the tab's data. `opts.loadout` is the actor's loadout, when the caller
 * holds one for this read.
 * @param {Actor} actor
 */
export function buildStatsTab(actor, { openBuckets = new Set(), editing = false, view = TRAINING_VIEWS[0].key, loadout } = {}) {
  const sys = actor.system;
  // Every input below renders `stored`; every figure it does not edit, `sys`.
  const stored = storedSystem(actor);
  const strips = profileStrips(actor);
  const scores = Object.keys(ATTRIBUTES).map((key) => ({
    key,
    label: ATTRIBUTES[key].label,
    long: game.i18n.localize(`ACKS.scores.${key}.long`),
    value: num(stored.scores?.[key]?.value),
    // Not `mod`: the system registers a Handlebars helper of that name, and a
    // bare `{{mod}}` in a template calls the helper instead of reading the field.
    modLabel: signed(num(sys.scores?.[key]?.mod)),
  }));

  const editable = actor.isOwner;
  editing = editable && editing;
  // The explainers never decide, so they never get to kill the sheet: a throw
  // in either leaves the pills lit by the profile's own answer, unannotated.
  let prov = { weapons: [], armour: [], styles: [] };
  let edited = { weapons: new Set(), armour: new Set(), styles: new Set(), known: false };
  try {
    prov = trainingProvenance(actor);
    edited = editedSlots(actor);
  } catch (error) {
    console.error("acks-extras | training provenance failed; the pills stand unannotated", error);
  }
  const styleKey = (t) => norm(String(t).split(":", 1)[0]);
  const styles = strips.styles.map((s) =>
    annotate({ ...s, token: s.key }, prov.styles, (t) => styleKey(t) === s.key, { editing, edited: edited.styles.has(s.key) }),
  );

  const rank = (t) => SLOT_VOCAB.armour.findIndex((a) => a.key === norm(t));
  const classCeiling = rank(classTraining(actor).armour);
  const rungs = strips.armour
    .filter((a) => a.key !== "shield")
    .map((a, i) =>
      annotate(
        { ...a, token: a.key },
        prov.armour,
        (t) => (/^[+-]?\d+$/.test(String(t).trim()) ? i > classCeiling : rank(t) >= i),
        { editing, edited: edited.armour.has(a.key) },
      ),
    );
  const shieldStrip = strips.armour.find((a) => a.key === "shield");
  const shield = shieldStrip
    ? {
        ...annotate({ ...shieldStrip, token: "shield" }, prov.styles, (t) => styleKey(t) === "weaponshield", { editing, edited: edited.styles.has("weaponshield") }),
        tooltip: [shieldStrip.label, loc("stats.shieldTip")].join(" · "),
      }
    : null;

  const unarmed = strips.weapons.find((w) => w.key === "unarmed") ?? null;
  const currentView = TRAINING_VIEWS.find((v) => v.key === view) ?? TRAINING_VIEWS[0];
  const training = {
    any: strips.any,
    editable,
    editing,
    hasEffect: hasTraining(actor),
    view: currentView.key,
    viewLabel: game.i18n.localize(currentView.label),
    styles,
    unarmed: unarmed ? { ...unarmed, tooltip: unarmed.label } : null,
    groups: weaponGroups(actor, strips, { view: currentView.key, openBuckets, editing, prov, edited }),
    shortcuts: editing ? shortcutsOrNone(actor) : { imported: true, rows: [] },
    rungs,
    shield,
    armourSteps: armourTrainingRows(actor).map(armourStepRow),
    armourMaxLabel: (() => {
      const max = armorMax(actor);
      return max ? game.i18n.localize(`ACKS-LIB.armour.${max}`) : "";
    })(),
    source: trainingSourceName(actor),
    // The class a reset writes from, which is the bound class where the character holds no class-stamped training.
    resetSource: (edited.known && trainingClassItem(actor)?.name) || trainingSourceName(actor),
    hasPrinted: edited.known,
    classBound: hasBoundClass(actor),
    anyEdited: edited.weapons.size + edited.armour.size + edited.styles.size > 0,
  };

  // Computed speeds render disabled and submit nothing; typed ones are inputs.
  const moveAuto = Boolean(sys.config?.movementAuto);
  const movement = {
    auto: moveAuto,
    rows: MOVE_MODES.map((m) => ({
      key: m.key,
      icon: m.icon,
      label: game.i18n.localize(`ACKS.movement.${m.key}`),
      value: num((moveAuto ? sys : stored).movementacks?.[m.key]),
      unit: loc(`unit.${m.unit}`),
      path: `system.movementacks.${m.key}`,
    })),
  };

  const profile = senseProfile(actor);
  const senseKind = profile.seesInDark ? (profile.visionMode === VISION_MODES.SHADOWY ? "shadowy" : "lightless") : null;
  const reach = senseReach(profile, senseKind, itemCite(actor));
  const vision = profile.blinded ? blindedVisionRows(profile, reach) : [
    { icon: LIGHT_ICONS.day, label: loc("vision.daylight"), value: "∞" },
    { icon: LIGHT_ICONS.dark, label: loc("vision.dark"), ...(profile.seesInDark ? reach : { value: "0′", note: loc("vision.darkNote") }) },
    ...Object.keys(LIGHT_SOURCES).map((key) => lightRow(key)),
    { icon: LIGHT_ICONS.shadowy, label: loc("vision.shadowy"), ...(senseKind === "shadowy" ? reach : { value: "0′" }) },
    { icon: LIGHT_ICONS.lightless, label: loc("vision.lightless"), ...(senseKind === "lightless" ? reach : { value: "0′", note: loc("vision.lightlessNote") }) },
  ];

  const typed = typedFor(actor, loadout);
  const { shield: shieldShare, shieldIds, shieldless, unarmoured: unarmouredAC, bare } = acReadings(actor, loadout);
  const acTip = acTips(actor, sys, stored, typed, summedArmour(actor, loadout), {
    share: shieldShare,
    loadout: shieldless,
    shieldIds,
    unarmoured: unarmouredAC,
    unarmouredLoadout: bare,
  });
  // The maximum's provenance (classes `hitPointAuditText`); a throw there leaves
  // the field without it rather than the tab unrendered.
  let hpAudit = null;
  try {
    hpAudit = hitPointAuditText(actor);
  } catch (error) {
    console.error("acks-extras | hit point record could not be read; the maximum stands without it", error);
  }
  const vitals = {
    hp: { value: num(stored.hp?.value), max: num(stored.hp?.max), audit: hpAudit },
    hd: String(stored.hp?.hd ?? ""),
    ac: [
      { icon: "fa-solid fa-shield-halved", label: loc("vitals.acShield"), value: num(sys.ac?.value), tip: acTip.shield, shown: num(sys.ac?.shield) > 0 },
      { icon: "fa-solid fa-shirt", label: loc("vitals.acArmour"), value: num(sys.ac?.value) - shieldShare, tip: acTip.armour, shown: true },
      { icon: "fa-regular fa-square", label: loc("vitals.acNaked"), value: unarmouredAC, tip: acTip.naked, shown: true },
    ].filter((r) => r.shown),
    acMod: num(stored.ac?.mod),
    cleaves: num(stored.fight?.cleaves),
    mortalWounds: num(stored.fight?.mortalwounds),
    attackThrow: numOrNull(stored.attack?.throw),
  };

  const throws = buildThrows(actor, { loadout, typed });

  // An empty Loyalty field stays empty and names the page that prints the
  // figure; a blank read as zero would be written back on the next save.
  const storedLoyalty = numOrNull(stored.retainer?.loyalty);
  const retainer = inService(actor)
    ? {
        wage: String(stored.retainer?.wage ?? ""),
        loyalty: storedLoyalty,
        loyaltyTip: storedLoyalty === null ? blankLoyaltyCite() : "",
        category: String(sys.retainer.category ?? ""),
        employer: actor.getManagerName?.() ?? "",
      }
    : null;

  return { scores, training, movement, vision, vitals, throws, retainer, adjustments: adjustmentsOf(actor, stored, editing), editable, start: startOf(actor) };
}
