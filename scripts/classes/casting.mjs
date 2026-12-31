/* global game, foundry, Hooks, Actor, ui */
/**
 * The casting framework: kind-typed traditions with extras-owned resource
 * pools, rendered as a per-tradition strip on the character sheet. The class
 * document is authoritative for capacity; the actor stores only what is
 * SPENT, under `flags["acks-extras"].classes.pools[traditionKey]`. The strip also hosts magic's power-ledger
 * chip (`power-chip.mjs`), which a rest does not clear.
 */
import { MODULE_ID, LANG_PREFIX, FLAG_CLASSES } from "./constants.mjs";
import { classForActor, classForActorAsync } from "./registry.mjs";
import { elementOf, ownsSheet, unset } from "../lib/util.mjs";
import { ACTOR_TYPE, ITEM_TYPE } from "../lib/vocab.mjs";
import { dayOfWorldTime, secondsPerDay } from "../lib/world-time.mjs";
import { foldName } from "../lib/name-match.mjs";
import { sourcePageOf } from "../lib/source-stamp.mjs";
import { forgetPowerSwitch, powerSectionHtml, powerSwitchOf, wirePowerChip } from "./power-chip.mjs";
import { ceremonySectionHtml, paintStigmaStep, stigmaStepOf, wireCeremonyChip } from "../magic/ceremony-chip.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { regainHtml, wireRegain } from "./regain.mjs";
import { weighSleep } from "./sleep-logic.mjs";
import { asksBoard } from "../lib/throw-dialog.mjs";
import { optTable } from "../lib/tables.mjs";
import { SECONDS_PER_HOUR } from "../lib/time-unit.mjs";
import { costsByLevel, gridOfRow, isFormulaList, namedList } from "./pool-entry.mjs";

/**
 * The tradition whose vancian grid stands for the class's slots: the sole
 * tradition, or the arcane one of several (per-tradition pools are the casting
 * strip's surface, not one grid's). Null where no tradition is picked, or the
 * picked one has a kind other than vancian; a blank kind reads as the schema's
 * default, vancian.
 * @param {object[]} casting a class document's `system.casting`
 */
export function slotGridSource(casting) {
  const traditions = casting ?? [];
  const source = traditions.length === 1 ? traditions[0] : traditions.find((t) => foldName(t.key) === "arcane");
  return source && (!source.kind || source.kind === "vancian") ? source : null;
}

/** The vancian slot row for `level`: exact rung, else the highest below it. */
export function slotRowAt(tradition, level) {
  const rows = (tradition?.slots ?? []).filter((r) => r.atLevel <= level);
  if (!rows.length) return null;
  return rows.reduce((best, r) => (r.atLevel > best.atLevel ? r : best));
}

/** The pool value for `level` on a points-like tradition. */
export function poolValueAt(tradition, level) {
  const rows = (tradition?.pool ?? []).filter((r) => r.atLevel <= level);
  if (!rows.length) return null;
  return rows.reduce((best, r) => (r.atLevel > best.atLevel ? r : best)).value;
}

/** The class's ladder a casting row's `levelCap` names, or undefined where the row names none or the class has no such ladder. */
function capLadderOf(classItem, tradition) {
  if (!tradition?.levelCap) return undefined;
  return (classItem?.system?.ladders ?? []).find((l) => l.key === tradition.levelCap);
}

/**
 * The rung of the ladder a tradition's `levelCap` names, at `level`: exact
 * rung, else the highest below it. Null where the row names no ladder, the
 * class has no such ladder, or no rung is at or below `level`.
 */
function capRungAt(classItem, tradition, level) {
  const ladder = capLadderOf(classItem, tradition);
  const rungs = (ladder?.values ?? []).filter((v) => v.atLevel <= level);
  return rungs.length ? rungs.reduce((b, r) => (r.atLevel > b.atLevel ? r : b)) : null;
}

/**
 * The number a tradition's level cap gives at class `level`: the rung of the
 * ladder its casting row's `levelCap` names. `tradition` is the casting row
 * or its key. Null where the row has no `levelCap`, the class has no such
 * ladder, or the rung is not a number.
 */
export function traditionCapAt(classItem, tradition, level) {
  const row = typeof tradition === "string" ? (classItem?.system?.casting ?? []).find((t) => t.key === tradition) : tradition;
  const value = capRungAt(classItem, row, level)?.value;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * The ladder a tradition's `levelCap` names, as the cast dialog's invocation-level
 * menu reads it: `{key, label, top}` where `top` is the highest whole level any
 * rung gives. Null where the row names no ladder, the class has none by that key,
 * or no rung is a whole number from one up. `tradition` is the casting row or its key.
 */
export function traditionCapLadder(classItem, tradition) {
  const row = typeof tradition === "string" ? (classItem?.system?.casting ?? []).find((t) => t.key === tradition) : tradition;
  if (!row?.levelCap) return null;
  const ladder = (classItem?.system?.ladders ?? []).find((l) => l.key === row.levelCap);
  const rungs = (ladder?.values ?? []).map((v) => Number(v.value)).filter((n) => Number.isInteger(n) && n >= 1);
  return rungs.length ? { key: ladder.key, label: String(ladder.label || ladder.key), top: Math.max(...rungs) } : null;
}

/** Spent state for one actor: `{ [traditionKey]: {s1..s6 | points} }`. */
const spentFor = (actor) => actor.getFlag(MODULE_ID, FLAG_CLASSES)?.pools ?? {};

/**
 * The live pool state a sheet renders, at the actor's class level or at `atLevel`: per tradition, per spell level, max
 * from the class document and used from the actor. Empty when the actor has
 * no bound class or the class has no casting. A list that spends no slots still
 * gives its slot rows as `grid`, which its repertoire is counted by, and a points
 * pool the `costs` its class states for each spell level.
 */
export function poolState(actor, atLevel = actor.system?.details?.level) {
  const classItem = classForActor(actor);
  if (!classItem) return [];
  const level = Math.max(1, Number(atLevel) || 1);
  const spent = spentFor(actor);
  const out = [];
  for (const t of classItem.system.casting ?? []) {
    const used = spent[t.key] ?? {};
    if (t.kind === "vancian") {
      const row = slotRowAt(t, level);
      if (!row) continue;
      const slots = [];
      for (let n = 1; n <= 6; n++) {
        const max = row[`s${n}`];
        if (typeof max === "number" && max > 0) slots.push({ n, max, used: Math.min(Number(used[`s${n}`]) || 0, max) });
      }
      if (slots.length) out.push({ key: t.key, label: t.label || t.key, kind: t.kind, slots });
      continue;
    }
    const grid = gridOfRow(slotRowAt(t, level));
    const max = poolValueAt(t, level);
    if (typeof max === "number" && max > 0) {
      const { key, label, kind } = namedList(t);
      out.push({ key, label, kind, pool: { max, used: Math.min(Number(used.points) || 0, max) }, grid, costs: costsByLevel(t) });
      continue;
    }
    if (isFormulaList(t)) {
      const { key, label, kind } = namedList(t);
      if (grid.length) out.push({ key, label, kind, grid });
      continue;
    }
    // No slots and no pool schedule: a tradition whose capacity is a LADDER
    // rung (the gnostic classes' maximum invocation level, named by the row's
    // `levelCap`) still shows what the character can reach — the
    // slot-equivalent, without a spend.
    const rung = capRungAt(classItem, t, level);
    const cap = rung ? (rung.text || (rung.value != null ? String(rung.value) : "")) : "";
    if (cap) {
      // The parts of the capacity figure, for its tooltip: the ladder the row names, the class and
      // level the rung was read at, and the page the class records.
      const ladder = capLadderOf(classItem, t);
      out.push({
        key: t.key,
        label: t.label || t.key,
        kind: t.kind,
        capacity: cap,
        ladder: String(ladder?.label || ladder?.key || ""),
        level,
        className: classItem.name ?? "",
        cite: sourcePageOf(classItem),
      });
    }
  }
  return out;
}

/**
 * The tooltip text for a capacity-only tradition's figure, from a `poolState` entry:
 * the ladder, the rung, the class and level it was read at, and the class's page
 * where one is recorded. Plain text; the markup escapes it.
 */
function capacityTipOf(t) {
  const data = { ladder: t.ladder, rung: t.capacity, class: t.className, level: t.level };
  return t.cite ? game.i18n.format(`${LANG_PREFIX}.casting.capacityTipCite`, { ...data, cite: t.cite }) : game.i18n.format(`${LANG_PREFIX}.casting.capacityTip`, data);
}

/**
 * Spend (delta +1) or refund (delta −1) one slot / pool point. The stored
 * count is the figure `poolState` shows: it is held to the maximum the class
 * gives that slot (`slotKey` `s1`..`s6`) or points pool (`"points"`) before
 * `delta` applies, then kept within 0..maximum, so a count stored above the
 * maximum refunds from the maximum and a spend at the maximum changes nothing.
 * Where no maximum is known (no bound class, a capacity-only tradition, an
 * unknown slot) the count has a floor of 0 and no ceiling. Nothing is written
 * when the stored count would not change.
 */
export async function adjustPool(actor, traditionKey, slotKey, delta) {
  const tradition = poolState(actor).find((t) => t.key === traditionKey);
  const max = slotKey === "points" ? tradition?.pool?.max : tradition?.slots?.find((s) => `s${s.n}` === slotKey)?.max;
  const pools = foundry.utils.deepClone(spentFor(actor));
  const t = (pools[traditionKey] ??= {});
  const stored = Number(t[slotKey]) || 0;
  const held = typeof max === "number" ? Math.min(stored, max) : stored;
  const next = Math.max(0, typeof max === "number" ? Math.min(held + delta, max) : held + delta);
  if (next === stored) return;
  t[slotKey] = next;
  await actor.update({ [`flags.${MODULE_ID}.${FLAG_CLASSES}.pools`]: pools });
}

/** The spell items an actor holds. */
const spellsOf = (actor) => (actor.items ?? []).filter((i) => i.type === ITEM_TYPE.spell);

/** @typedef {{day?: number|null, by?: "night"|"bed", time?: number, sleep?: import("./sleep-logic.mjs").Span[]|null}} Rested when castings last returned, and the counted sleep of the last day's length */

/** When an actor's castings last returned, or null. */
const restedOf = (/** @type {Actor.Implementation} */ actor) => /** @type {{getFlag?: (scope: string, key: string) => {rested?: Rested}|undefined}} */ (/** @type {unknown} */ (actor)).getFlag?.(MODULE_ID, FLAG_CLASSES)?.rested ?? null;

/**
 * The sleep that brings castings back and the day it is counted in (RR p. 179), in seconds; null where the hours are not imported.
 * @returns {import("./sleep-logic.mjs").SleepRule | null}
 */
export function sleepNeed() {
  const { sleepHours } = /** @type {{sleepHours?: number}} */ (optTable("survival", "fatigue") ?? {});
  const hours = Number(sleepHours);
  return hours > 0 ? { need: hours * SECONDS_PER_HOUR, day: secondsPerDay() } : null;
}

/**
 * The sleep a body has behind it. Castings that came back with no hours counted stand for one whole sleep before them.
 * @param {Actor.Implementation} actor
 * @param {number} need
 * @returns {{counted: import("./sleep-logic.mjs").Span[], restoredAt: number|null}}
 */
export function sleepOf(actor, need) {
  const last = restedOf(actor);
  const now = /** @type {{worldTime: number}} */ (/** @type {unknown} */ (game.time)).worldTime;
  // A clock set back leaves sleep that has yet to happen, which holds nobody.
  const restoredAt = last?.time !== undefined && last.time <= now ? last.time : null;
  return { counted: last?.sleep?.filter(({ to }) => to <= now) ?? (restoredAt === null ? [] : [{ from: restoredAt - need, to: restoredAt }]), restoredAt };
}

/**
 * Whether the actor has castings to restore: a casting tradition on its bound
 * class, or spells on its sheet. Waits for the bound class to load, so a cold
 * pack does not read as a body with none.
 */
export async function holdsCastings(actor) {
  await classForActorAsync(actor);
  return poolState(actor).length > 0 || spellsOf(actor).length > 0;
}

/**
 * The one place castings return (RR ch. 5): every tradition's spent count and
 * the system's per-spell counts (`system.cast`, `system.memorized`) go to zero,
 * and the moment is stamped on the actor. A day's castings return once: a second
 * return the same world-clock day, or from the bed within a day's length of the last
 * (RR p. 179), is refused (`already`), except that a Judge's
 * press of the bed goes through (`again`) and the caller says so. A body with
 * nothing to restore is left alone (`none`). Where the table counted the hours (`slept`), the sleep decides in place of
 * the last return: too little of it brings nothing back (`short`), and is kept toward the next.
 *
 * @param {Actor} actor
 * @param {{by?: "night"|"bed", slept?: import("./sleep-logic.mjs").Span[]|null, rule?: import("./sleep-logic.mjs").SleepRule|null}} [opts]  who restores: the journey's night or the bed; `rule` (`sleepNeed`) goes with `slept`
 * @returns {Promise<{status: "restored"|"already"|"short"|"none", again?: boolean, last?: object|null}>}
 */
export async function restCastings(actor, { by = "bed", slept = null, rule = null } = {}) {
  if (!(await holdsCastings(actor))) return { status: "none" };
  const time = game.time?.worldTime;
  const day = dayOfWorldTime(time);
  const last = restedOf(actor);
  if (slept && rule) return sleptCastings(actor, { by, slept, rule, day, last });
  // A night is stamped as its day is closed, at no fixed hour, so only the bed is held to the hour.
  const since = by === "bed" && Number.isFinite(last?.time) ? time - last.time : NaN;
  const again = day != null && (last?.day === day || (since >= 0 && since < secondsPerDay()));
  if (again && !(by === "bed" && game.user?.isGM === true)) return { status: "already", last };
  await actor.update({ [`flags.${MODULE_ID}.${FLAG_CLASSES}.rested`]: { day, by, time, sleep: null } });
  await clearSpent(actor);
  return { status: "restored", again, last };
}

/**
 * The return the counted hours decide.
 * @param {Actor.Implementation} actor
 * @param {{by: "night"|"bed", slept: import("./sleep-logic.mjs").Span[], rule: import("./sleep-logic.mjs").SleepRule, day: number|null, last: Rested|null}} night
 * @returns {Promise<{status: "restored"|"short", last: Rested|null}>}
 */
async function sleptCastings(actor, { by, slept, rule, day, last }) {
  const { counted, restoredAt } = weighSleep(sleepOf(actor, rule.need), slept, rule);
  const back = restoredAt !== null;
  const stamp = back ? { day, by, time: restoredAt, sleep: counted } : { ...last, sleep: counted };
  await actor.update({ [`flags.${MODULE_ID}.${FLAG_CLASSES}.rested`]: stamp });
  if (back) await clearSpent(actor);
  return { status: back ? "restored" : "short", last };
}

/**
 * Put every tradition's spent count and the system's per-spell counts back to nothing.
 * @param {Actor.Implementation} actor
 */
async function clearSpent(actor) {
  // `update` MERGES objects — an empty object merged into pools changes
  // nothing, so the key must be deleted for the spend to reset.
  await actor.update({ [`flags.${MODULE_ID}.${FLAG_CLASSES}.pools`]: unset() });
  const counts = spellsOf(actor)
    .filter((i) => Number(i.system?.cast) || Number(i.system?.memorized))
    .map((i) => ({ "_id": i.id, "system.cast": 0, "system.memorized": 0 }));
  if (counts.length) await actor.updateEmbeddedDocuments("Item", counts);
}

/** @typedef {(actor: Actor.Implementation) => Promise<boolean>} RestAsker */
/**
 * What asks the table before a sheet's Rest (`formation/rest-ask.mjs`); it answers false where castings return at once.
 * @type {RestAsker | null}
 */
let restAsker = null;
export const setRestAsker = (/** @type {RestAsker} */ ask) => {
  restAsker = ask;
};

/**
 * The bed's press. The table is asked for the hours of sleep first; a Judge's right click restores at once.
 * @param {unknown} body the actor
 * @param {Event} event
 */
export async function pressBed(body, event) {
  const actor = /** @type {Actor.Implementation} */ (body);
  const atOnce = asksBoard(event) && game.user.isGM;
  if (atOnce || !(await restAsker?.(actor))) await bedRest(actor);
}

/**
 * The bed's own restoring, with no hours counted: restore the actor's castings and tell the seat what
 * happened. A Player's second press in a day is blocked; a Judge's is warned
 * and goes through.
 */
export async function bedRest(actor) {
  const result = await restCastings(actor, { by: "bed" });
  const say = (key) => notifyGuidance("warn", game.i18n.format(`${LANG_PREFIX}.casting.${key}`, { name: actor.name }));
  if (result.status === "already") say("restBlocked");
  else if (result.again) say("restAgain");
  return result;
}

/** The bed's tooltip: what it does and when it last did (`restedOf`). */
function restTipOf(actor) {
  const last = restedOf(actor);
  const tail = last?.day != null
    ? game.i18n.format(`${LANG_PREFIX}.casting.restTipLast`, { day: last.day, by: game.i18n.localize(`${LANG_PREFIX}.casting.restBy.${last.by === "night" ? "night" : "bed"}`) })
    : game.i18n.localize(`${LANG_PREFIX}.casting.restTipNever`);
  return `${game.i18n.localize(`${LANG_PREFIX}.casting.restTip`)} ${tail}`;
}

/** Render the strip markup for one actor (empty string when nothing casts and no power is held). */
export function stripHtml(actor, switches, { traditions = true, ceremonies = true } = {}) {
  const state = poolState(actor);
  const power = powerSectionHtml(actor, state.length > 0, switches);
  const ceremony = ceremonies ? ceremonySectionHtml(actor, { classItem: classForActor(actor), capAt: traditionCapAt }) : "";
  if (!state.length && !power && !ceremony) return "";
  const parts = (traditions ? state : []).map((t) => {
    if (t.slots) {
      const cells = t.slots
        .map((s) => {
          const pips = Array.from({ length: s.max }, (_, i) =>
            `<a class="acks-extras-classes-pip ${i < s.used ? "spent" : ""}" data-tradition="${t.key}" data-slot="s${s.n}" data-tooltip="${game.i18n.localize(`${LANG_PREFIX}.casting.pipTip`)}"></a>`,
          ).join("");
          return `<span class="acks-extras-classes-slotgroup"><label>${s.n}</label>${pips}</span>`;
        })
        .join("");
      return `<div class="acks-extras-classes-tradition"><label>${foundry.utils.escapeHTML(t.label)}</label>${cells}</div>`;
    }
    if (t.pool) {
      // A points pool spends by count, not by pip — the +/− pair adjusts the
      // spent total and rest clears it like any other tradition.
      return `<div class="acks-extras-classes-tradition"><label>${foundry.utils.escapeHTML(t.label)}</label><span class="acks-extras-classes-slotgroup acks-extras-classes-pool">
        <a class="acks-extras-classes-ptbtn" data-tradition="${t.key}" data-delta="-1" data-tooltip="${game.i18n.localize(`${LANG_PREFIX}.casting.refundTip`)}"><i class="fa-solid fa-minus"></i></a>
        <span class="acks-extras-classes-poolcount">${t.pool.used}/${t.pool.max}</span>
        <a class="acks-extras-classes-ptbtn" data-tradition="${t.key}" data-delta="1" data-tooltip="${game.i18n.localize(`${LANG_PREFIX}.casting.spendTip`)}"><i class="fa-solid fa-plus"></i></a>
      </span></div>`;
    }
    if (!t.capacity) return "";
    // Capacity-only (the gnostic invocation level): shown, never spent. Its tooltip is assembled
    // at render, so it goes in `data-tooltip-text`, which core writes as text.
    return `<div class="acks-extras-classes-tradition"><label>${foundry.utils.escapeHTML(t.label)}</label><span class="acks-extras-classes-slotgroup" data-tooltip-text="${foundry.utils.escapeHTML(capacityTipOf(t))}">${foundry.utils.escapeHTML(t.capacity ?? "")}</span></div>`;
  });
  // The rest control is drawn for a seat that owns the character; any other seat reads the strip.
  const restTip = foundry.utils.escapeHTML(restTipOf(actor));
  const rest = traditions && actor.isOwner === true ? `<a class="acks-extras-classes-rest" aria-label="${restTip}" data-tooltip-text="${restTip}"><i class="fa-solid fa-bed"></i></a>` : "";
  return `<div class="acks-extras-classes-strip">${parts.join("")}${rest}${regainHtml(actor, state)}${ceremony}${power}</div>`;
}

/**
 * The strip as an element with its controls wired — a pip spends or refunds
 * a slot, the +/− pair adjusts a points pool, the bed rests — for a seat that
 * owns the character (`actor.isOwner`); any other seat reads it. Null when nothing
 * casts. The core-sheet injector below and the module's own character sheet
 * mount exactly this, so the two cannot drift. `app` is the window that hosts
 * the strip: it keys the power ledger's record (Fades / Stays, which panels are
 * open, the typed amounts, the panel ids), which each render of the strip reads
 * back (`power-chip.mjs`). With `traditions: false` the strip draws no
 * per-tradition pips or points pair, which a host that groups spells under
 * each tradition's heading draws there instead, with a rest control of its own;
 * the power section stays. With `ceremonies: false` it leaves the ceremony section to the list's own page (`ceremonyElement`).
 */
export function castingStripElement(actor, app, { traditions = true, ceremonies = true } = {}) {
  const switches = powerSwitchOf(app);
  const html = stripHtml(actor, switches, { traditions, ceremonies });
  if (!html) return null;
  const holder = document.createElement("div");
  holder.innerHTML = html;
  const strip = holder.firstElementChild;
  wirePowerChip(strip, actor, switches);
  wireCeremonyChip(strip, actor, { classFor: classForActor, capAt: traditionCapAt });
  strip.addEventListener("click", (event) => {
    // A pip, the points pair and the rest write the actor, so they answer only a seat that owns it.
    if (actor.isOwner !== true) return;
    const pip = event.target.closest(".acks-extras-classes-pip");
    if (pip) {
      event.preventDefault();
      void adjustPool(actor, pip.dataset.tradition, pip.dataset.slot, pip.classList.contains("spent") ? -1 : 1);
      return;
    }
    const pt = event.target.closest(".acks-extras-classes-ptbtn");
    if (pt) {
      event.preventDefault();
      void adjustPool(actor, pt.dataset.tradition, "points", Number(pt.dataset.delta) || 0);
      return;
    }
    if (event.target.closest(".acks-extras-classes-rest")) {
      event.preventDefault();
      void pressBed(actor, event);
    }
  });
  strip.addEventListener("contextmenu", (/** @type {Event} */ event) => {
    if (!actor.isOwner || !(/** @type {Element} */ (event.target)).closest(".acks-extras-classes-rest")) return;
    event.preventDefault();
    event.stopPropagation();
    void pressBed(actor, event);
  });
  wireRegain(strip, actor, { poolsOf: poolState, adjust: adjustPool });
  return strip;
}

/**
 * The ceremony section alone, its controls wired, for a host that draws it on the ceremonial list's own page; null where it is not shown.
 * @param {Actor} actor
 * @returns {Element | null}
 */
export function ceremonyElement(actor) {
  const html = ceremonySectionHtml(actor, { classItem: classForActor(actor), capAt: traditionCapAt });
  const section = html ? foundry.utils.parseHTML(html) : null;
  if (section) wireCeremonyChip(section, actor, { classFor: classForActor, capAt: traditionCapAt });
  return section;
}

/** The portrait frame of each character sheet this module hosts the strip on: the module's own sheet's art frame, core's portrait. */
const PORTRAIT_SELECTOR = ".acks-extras-frame__art, .actor-portrait";

/**
 * Put the stigma step class on a sheet's portrait frame, or take it off. The
 * step is `stigmaStepOf`, the strip badge's own split, read for the same class
 * and cap the strip reads; a portrait of an actor the ceremony section is not
 * drawn for carries no class.
 */
export function paintPortraitStep(root, actor) {
  const portrait = root?.querySelector?.(PORTRAIT_SELECTOR);
  if (!portrait) return;
  let step = 0;
  try {
    step = stigmaStepOf(actor, { classItem: classForActor(actor), capAt: traditionCapAt });
  } catch (error) {
    console.error("acks-extras | the stigma step could not be read", error);
  }
  paintStigmaStep(portrait, step);
}

function onRenderCharacterSheet(app, element) {
  const root = elementOf(element);
  if (!root) return;
  const doc = app.document;
  if (!(doc instanceof Actor) || doc.type !== ACTOR_TYPE.character) return;
  // The portrait takes its step on every render, on either sheet, before the strip's own placement.
  paintPortraitStep(root, doc);
  // A sheet this module draws itself places the strip where its own Magic
  // tab wants it; this injector dresses the system's sheet alone.
  if (ownsSheet(app)) return;
  root.querySelector(".acks-extras-classes-strip")?.remove();
  const strip = castingStripElement(doc, app);
  if (!strip) return;
  // Core's class field, else core's own header SECTION — never a bare
  // `header`, which matches the window frame's header on every sheet and put
  // the strip between the frame and the content of any non-core one.
  const anchor = root.querySelector('input[name="system.details.class"]')?.closest(".form-group") ?? root.querySelector(".sheet-header");
  if (!anchor) return;
  anchor.insertAdjacentElement("afterend", strip);
}

/** Register the strip's render hook and the close hook that ends a window's power record (called once from classes/module.mjs). */
export function registerCastingUi() {
  Hooks.on("renderApplicationV2", onRenderCharacterSheet);
  Hooks.on("closeApplicationV2", (app) => forgetPowerSwitch(app));
}
