/* global game, ui, foundry, ChatMessage */
/**
 * Escaping a grabbed, restrained, webbed or wrestled creature: the presses that
 * slip free (core's Paralysis save) and break free (a Dungeonbashing throw), the
 * result card that names every part with its page, and the write a success makes
 * (RR pp. 303, 507, 514). The procedure is `lib/escape.mjs`; this file reads the
 * actor, rolls, posts and writes.
 *
 * One press is one cause of one condition on one creature: two webs are two
 * rows, and a success ends that cause alone. The creature's owner or a Judge
 * presses (Foundry's own ownership test), and a press writes only that
 * creature, so no seat needs another's client. A part whose figure is not
 * imported or not known is shown pending with its page and left out of the
 * figure the throw is made against; nothing is gated on it. Cut and burn are
 * not offered here.
 *
 * A press is named by a roll id, `esc:<effectId>:<condition>:<option>`, so the
 * Effects tab, the Rolls tab, the rail menu and the monster sheet share the one
 * path (`rollEscapeId`).
 */
import { actorOfUuid, makeLoc, numOrNull } from "../lib/util.mjs";
import { sizeKeyOf, sizeRank } from "../lib/actor-read.mjs";
import { ESCAPE_CONDITIONS, breakParts, causesOf, escapeOptions, escapeOutcome, holderOf, sizeShift, slipParts } from "../lib/escape.mjs";
import { sizeStep, autoVerdict, naturalDecidedLine, naturalOf, rollThrow } from "../lib/throws.mjs";
import { PROFICIENCY_QUERIES, proficiencyTerm, proficiencyTermsReady } from "../lib/typed-modifiers.mjs";
import { withShift } from "../lib/status-effects.mjs";
import { saveSpec } from "../lib/saves.mjs";
import { conditionLabel } from "../lib/conditions.mjs";
import { impliedStatuses } from "../lib/held-condition.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { signed } from "../lib/frame-model.mjs";
import { PARTY_CHECKS, citedSource, conditionBonus, resolveCheck } from "../formation/party-rolls.mjs";
import { holdsContortionism } from "../formation/squeezing.mjs";
/** The lang keys of the escape presses and their card. */
const ESCAPE_PREFIX = "ACKS-EQUIPMENT.escape";

const loc = makeLoc(ESCAPE_PREFIX);

/** The system's key for the Paralysis save, the one a slip free is thrown on. */
const SAVE = "paralysis";

/** The ways out this file builds, in page order; cut and burn are not among them. */
const BUILT = Object.freeze(["slip", "break"]);

/** The prefix of an escape press's roll id. */
export const ESCAPE_ROLL = "esc";

/** The name of a condition as the module's catalogue spells it. */
const conditionName = conditionLabel;

/** The word of a way out ("Slip free"). */
const optionName = (option) => loc(`option.${option}`);

/** A size key as the monsters feature words it, else the key; blank for none. */
function sizeLabel(key) {
  const label = globalThis.acksExtras?.monsters?.config?.SIZES?.[key]?.label;
  return label ? game.i18n.localize(label) : String(key ?? "");
}

/** The page a part falls back on while nothing imported names one. */
const page = (key) => loc(`page.${key}`);

/** The references of the tokens the user has targeted. */
export function targetRefs() {
  return [...(game.user?.targets ?? [])].map((token) => token.document?.uuid ?? token.uuid).filter(Boolean);
}

/**
 * The creature holding one cause: the cause's origin where it resolves to
 * another creature, else the one token the user has targeted, else none. A
 * webbed creature has no holder.
 *
 * @param {Actor} actor the escaper
 * @param {{condition: string, cause: {origin: string|null}}} entry
 * @param {string[]} [refs] the targeted tokens' references
 * @returns {Actor|null}
 */
export function holderActor(actor, { condition, cause }, refs = targetRefs()) {
  if (condition === "webbed") return null;
  const other = (found) => {
    const held = found ? actorOfUuid(found.ref) : null;
    return held && held.uuid !== actor.uuid ? held : null;
  };
  const first = holderOf(cause, refs);
  const held = other(first);
  if (held || first?.source !== "origin") return held;
  return other(holderOf({ ...cause, origin: null }, refs));
}

/**
 * One row per cause of the four conditions on an actor, in page order: its
 * effect's id, the condition, the cause, which of the condition's causes it is
 * (`ordinal` of `count`), its words (`name` for a card and `title` for the
 * Effects tab) and the ways out built here (`options`).
 *
 * @param {Actor} actor
 * @returns {Array<{id: string, condition: string, cause: object, ordinal: number, count: number, name: string, title: string, options: string[]}>}
 */
export function escapeEntries(actor) {
  const effects = [...(actor?.effects ?? [])];
  const entries = [];
  for (const condition of ESCAPE_CONDITIONS) {
    const causes = causesOf(effects, condition).filter((cause) => cause.id);
    const options = escapeOptions(condition).filter((option) => BUILT.includes(option));
    causes.forEach((cause, i) => {
      const data = { condition: conditionName(condition), n: i + 1, of: causes.length };
      const many = causes.length > 1;
      const web = condition === "webbed" ? "Web" : "";
      entries.push({
        id: cause.id,
        condition,
        cause,
        ordinal: i + 1,
        count: causes.length,
        name: many ? loc(`cause.many${web}`, data) : data.condition,
        title: many ? loc(`title.many${web}`, data) : data.condition,
        options,
      });
    });
  }
  return entries;
}

/** The roll id of one press. */
export const escapeRollId = (entry, option) => `${ESCAPE_ROLL}:${entry.id}:${entry.condition}:${option}`;

/** The cause line under an Effects row: who holds the creature. */
export function holderLine(actor, entry, refs = targetRefs()) {
  if (entry.condition === "webbed") return loc("holder.none");
  const holder = holderActor(actor, entry, refs);
  return holder ? loc("holder.held", { name: holder.name }) : loc("holder.pending");
}

/** One part as a card and a tooltip print it. */
function shown(part, label, cite, valueText) {
  return { key: part.key, label, cite, pending: !!part.pending, held: !!part.held, valueText, value: part.value };
}

/** The sum of a throw's parts that carry a figure and are not already on the roll. */
const known = (built) => built.parts.filter((p) => !p.pending && !p.held).reduce((sum, p) => sum + p.value, 0);

/**
 * One option on one cause, read for a press: its parts as shown, the figure the
 * throw is made against (`target`, null where the sheet states none) and the
 * `shift` it takes off the number rolled against.
 *
 * - `slip`: core's Paralysis save. Contortionism's own imported row rides the
 *   save through `contortion` (held on the figure core rolls against; zero where
 *   an effect of the creature's own already writes it), and size moves it for a
 *   held creature (the holder pending leaves it out and says so). A webbed
 *   creature has no holder and no size part.
 * - `break`: the Dungeonbashing throw the party check resolves, or none (`check`
 *   null, or one missing a figure) where the Judge types the target.
 *
 * @param {Actor} actor
 * @param {{condition: string, cause: object}} entry
 * @param {"slip"|"break"} option
 * @param {string[]} [refs]
 * @returns {{option: string, holder: Actor|null, parts: object[], pending: string[], shift: number, contortion: number, target: number|null, base: number|null, baseLabel: string, check: object|null}}
 */
export function escapePlan(actor, entry, option, refs = targetRefs()) {
  const { condition } = entry;
  const holder = holderActor(actor, entry, refs);
  if (option === "slip") {
    const term = proficiencyTerm(actor, PROFICIENCY_QUERIES.contortionism);
    const shift = condition === "webbed" ? 0 : sizeShift({ escaperRank: sizeRank(actor), holderRank: holder ? sizeRank(holder) : null, step: sizeStep().step });
    const built = slipParts({ sizeShift: shift, contortionism: term, holder });
    const parts = built.parts.map((part) => {
      if (part.key === "size") {
        const text = part.pending
          ? loc(part.reason === "holder" ? "part.sizeHolder" : "part.sizeUnknown")
          : loc("part.size", { escaper: sizeLabel(sizeKeyOf(actor)), holder: sizeLabel(sizeKeyOf(holder)) });
        return shown(part, text, part.cite || page("size"), part.pending ? loc("part.pending") : signed(part.value));
      }
      return shown(part, loc("part.contortionism"), part.cite || page("contortionism"), part.pending ? loc("part.pending") : signed(part.value));
    });
    if (!term) parts.push({ key: "contortionism", label: loc("part.contortionism"), cite: page("contortionism"), pending: false, held: false, valueText: loc("part.none"), value: 0 });
    const contortion = term && !term.standAside && numOrNull(term.value) != null ? term.value : 0;
    const base = saveSpec(actor, SAVE, { magical: false }).target;
    const take = known(built) + contortion;
    return { option, holder, parts, pending: built.pending, shift: take, contortion, target: base == null ? null : base - take, base, baseLabel: loc("part.sheetSlip"), check: null };
  }
  const check = resolveCheck(actor, PARTY_CHECKS.dungeonbashing);
  const built = breakParts({ condition, escaperSize: sizeKeyOf(actor), contortionism: condition !== "webbed" && holdsContortionism(actor) });
  const parts = built.parts.map((part) => {
    const text = loc(part.pending && part.key === "sizeBonus" ? "part.sizeBonusUnknown" : `part.${part.key}`, { size: sizeLabel(sizeKeyOf(actor)) });
    const cite = part.cite || page(part.key === "contortionism" ? "escape" : "web");
    return shown(part, text, cite, part.pending ? loc("part.pending") : signed(part.value));
  });
  const figure = check && !check.missing && !check.auto ? numOrNull(check.target) : null;
  const take = known(built);
  return { option, holder, parts, pending: built.pending, shift: take, contortion: 0, target: figure == null ? null : figure - take, base: figure, baseLabel: loc("part.sheetBreak"), check };
}

/** A part as a tooltip prints it: its words, figure and page. */
const partText = (part) => `${part.label} ${part.valueText}${part.cite ? ` (${part.cite})` : ""}`;

/** The figure a press shows: the number to roll against with its plus, or a dash. */
export const figureText = (plan) => (plan.target == null ? "—" : `${plan.target}+`);

/**
 * The tooltip of one press: the throw, the figure it needs, where the sheet's
 * figure came from and every part with its page.
 */
export function pressTip(plan) {
  const key = plan.option === "slip" ? "tip.slip" : "tip.break";
  const from = plan.option === "break" && plan.check && !plan.check.missing && !plan.check.auto ? citedSource(plan.check) : "";
  const sheet = plan.base == null ? "" : `${plan.baseLabel} ${plan.base}+`;
  const parts = [sheet, from, ...plan.parts.map(partText)].filter(Boolean).join(" · ");
  return loc(key, { target: figureText(plan), parts: parts || loc("part.none") });
}

/**
 * The presses of one cause, for a control to draw: one per way out, each with
 * its roll id, word, figure and tooltip. None for a creature the user does not
 * own.
 */
export function escapePresses(actor, entry, refs = targetRefs()) {
  if (!actor?.isOwner) return [];
  const presses = [];
  for (const option of entry.options) {
    try {
      const plan = escapePlan(actor, entry, option, refs);
      presses.push({ id: escapeRollId(entry, option), option, label: loc(`press.${option}`), name: loc("row", { option: optionName(option), cause: entry.name }), figure: figureText(plan), tip: pressTip(plan), plan });
    } catch (err) {
      console.error("acks-extras | an escape press could not be read", err);
    }
  }
  return presses;
}

/**
 * The menu items of the causes on a creature, one per way out, for the rail's
 * Paralysis cell (every cause, each named) and for a condition's own Escape
 * button on the monster sheet (`effectId` names the cause, so an item says what
 * the throw is): the roll id, the label, the figure and the tooltip.
 *
 * @param {Actor} actor
 * @param {{effectId?: string|null}} [o]
 */
export function escapeMenuItems(actor, { effectId = null } = {}) {
  const refs = targetRefs();
  const entries = escapeEntries(actor).filter((entry) => !effectId || entry.id === effectId);
  return entries.flatMap((entry) => escapePresses(actor, entry, refs).map((press) => {
    const bare = press.option === "break" && press.plan.target == null && !!effectId;
    return {
      kind: "escape",
      id: press.id,
      icon: "fa-solid fa-link-slash",
      label: bare
        ? loc("menu.breakNoFigure", { option: optionName("break") })
        : loc("row", { option: optionName(press.option), cause: effectId ? loc(`menu.${press.option}`) : entry.name }),
      value: bare ? null : press.figure,
      tip: press.tip,
    };
  }));
}

/** Notify with a lang key of this feature. */
const warn = (key, data) => ui.notifications?.warn(loc(`notify.${key}`, data));

/**
 * Ask the Judge for the target a throw with no figure of its own is made
 * against. Resolves a whole number, or false for a blank answer or a dismissed
 * dialog, which rolls nothing.
 */
async function askTarget(title, note) {
  const label = loc("dialog.target");
  const answer = await foundry.applications.api.DialogV2.wait({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title, icon: "fa-solid fa-link-slash" },
    content: `<label class="acks-extras-escape-target"><span>${foundry.utils.escapeHTML(label)}</span><input type="number" name="target" step="1" autofocus></label><p class="hint">${foundry.utils.escapeHTML(note)}</p>`,
    buttons: [{
      action: "roll",
      label: loc("dialog.roll"),
      icon: "fa-solid fa-dice-d20",
      default: true,
      callback: (_event, button) => {
        const raw = button.form?.elements?.target?.value;
        const n = raw === "" || raw == null ? NaN : Number(raw);
        return Number.isInteger(n) ? n : false;
      },
    }],
    rejectClose: false,
  });
  return Number.isInteger(answer) ? answer : false;
}

/**
 * Take the cause off the creature: its effect is deleted, or, where it carries
 * statuses other than the condition and what the condition brings, only the
 * condition and what it brings come off.
 */
async function endCause(effect, condition) {
  const brought = new Set([condition, ...impliedStatuses(condition)]);
  const rest = [...(effect.statuses ?? [])].filter((status) => !brought.has(status));
  if (!rest.length) await effect.delete();
  else await effect.update({ statuses: rest });
}

/** What `escapeOutcome` names, written to the escaper's own actor. */
async function writeOutcome(actor, effect, condition, outcome) {
  if (outcome.ends) await endCause(effect, condition);
  for (const status of outcome.adds) await actor.toggleStatusEffect(status, { active: true });
}

/**
 * The verdict line of a card: the cause ended, the creature Helpless, or the
 * cause standing. `success` null is a throw nothing could decide.
 */
function verdictLine(entry, outcome, success) {
  if (success === null) return loc("outcome.undecided");
  if (success) return loc("outcome.ended", { cause: entry.name });
  if (outcome.adds.length) return loc("outcome.helpless", { page: page("web") });
  return loc("outcome.still", { condition: conditionName(entry.condition) });
}

/** Post the result card as the escaper: every part with its page, then the throw and the verdict. */
async function postCard(actor, entry, plan, { total, target, face, success, outcome, rolled, note }) {
  const part = (p) => ({ name: p.label, detail: p.cite, total: p.valueText, ...(p.cite ? { tooltipText: p.cite } : {}), ...(p.pending ? { emphasis: "muted" } : {}) });
  const from = plan.check && !plan.typed && !plan.check.missing && !plan.check.auto ? citedSource(plan.check) : "";
  const base = plan.base == null ? [] : [{ name: plan.baseLabel, total: `${plan.base}+`, ...(from ? { tooltipText: from } : {}) }];
  const sources = [plan.base == null ? "" : `${plan.baseLabel} ${plan.base}+`, from, ...plan.parts.map(partText)].filter(Boolean).join(" · ");
  const held = plan.holder ? loc("holder.held", { name: plan.holder.name }) : holderLineFor(entry);
  const verdict = {
    name: face != null ? loc("card.roll", { n: face }) : total == null ? loc("card.auto") : loc("card.rolled"),
    total: total ?? "",
    ...(target == null ? {} : { target, targetTooltip: sources }),
    outcome: verdictLine(entry, outcome, success),
    ...(success === null ? {} : { emphasis: success ? "success" : "failure" }),
  };
  const content = renderRollCard({
    title: loc("card.title", { option: optionName(plan.option), cause: entry.name }),
    subtitle: `${actor.name} · ${held}`,
    sections: [{ rows: [...base, ...plan.parts.map(part), verdict] }],
    ...(plan.pending.length ? { footnote: loc("card.pendingNote") } : {}),
    ...(note ? { lines: [note] } : {}),
    labels: { name: loc("card.colPart"), total: loc("card.colFigure"), target: loc("card.colNeeds"), result: loc("card.colResult") },
  });
  await ChatMessage.create({ content, speaker: ChatMessage.getSpeaker({ actor }), ...(rolled ? { rolls: [rolled] } : {}) });
}

/** The holder line of a card whose cause has no holder resolved. */
const holderLineFor = (entry) => (entry.condition === "webbed" ? loc("holder.none") : loc("holder.pending"));

/**
 * Slip free: core's Paralysis save with the plan's figure held on what it rolls
 * against, so core's dialog and card carry it. The verdict is the roll against
 * the target the plan names; a cancelled dialog is no attempt.
 *
 * @returns {Promise<{total: number, target: number|null, face: number|null, success: boolean|null, rolled: object}|null>}
 */
async function throwSlip(actor, plan, event) {
  const cell = actor.system?.saves?.[SAVE];
  const rolled = await withShift(cell, "value", -plan.shift, () => actor.rollSave(SAVE, { event }));
  if (!rolled) return null;
  const total = numOrNull(rolled.total);
  const face = naturalOf(rolled);
  const success = plan.target == null || total == null ? null : total >= plan.target;
  return { total, target: plan.target, face, success, rolled: null };
}

/**
 * Break free: the Dungeonbashing figure the party check resolves, lowered by the
 * plan's parts, or a target the Judge types where the creature has none. An
 * automatic throw succeeds without a die.
 */
async function throwBreak(actor, entry, plan) {
  const check = resolveCheck(actor, PARTY_CHECKS.dungeonbashing, { auto: true });
  if (check?.auto) return { total: null, target: null, face: null, success: true, rolled: null };
  let figure = check && !check.missing ? numOrNull(check.target) : null;
  let proficient = !!check?.skilled;
  const conditions = figure == null ? conditionBonus(actor) : 0;
  if (figure == null) {
    const typed = await askTarget(loc("card.title", { option: optionName("break"), cause: entry.name }), loc("dialog.noFigure", { page: page("escape") }));
    if (typed === false) return null;
    figure = typed;
    proficient = false;
    plan.typed = true;
    plan.baseLabel = loc("part.typed");
    plan.base = typed;
    if (conditions) plan.parts.push({ key: "conditions", label: game.i18n.localize("ACKS-FORMATION.audit.part.conditions"), cite: "", pending: false, held: false, valueText: signed(conditions), value: conditions });
  }
  const target = figure - plan.shift - conditions;
  const { roll, natural, total } = await rollThrow({ parts: [numOrNull(check?.bonus) ?? 0] });
  const success = autoVerdict(natural, { proficient }) ?? total >= target;
  return { total, target, face: natural, success, rolled: roll, note: naturalDecidedLine({ natural, total, target, success }) };
}

/**
 * Press one way out of one cause: roll it, write what a made throw or a missed
 * one does to the escaper, and post the card. Refused with a notice, and nothing
 * rolled, for a user who does not own the creature and for a cause that is gone.
 *
 * @param {Actor} actor the held creature
 * @param {{effectId: string, condition: string, option: string}} press
 * @param {{event?: Event}} [o]
 * @returns {Promise<boolean>} whether a throw was made
 */
export async function pressEscape(actor, { effectId, condition, option }, { event } = {}) {
  if (!actor?.isOwner) {
    warn("notOwner", { name: actor?.name ?? "" });
    return false;
  }
  const entry = escapeEntries(actor).find((e) => e.id === effectId && e.condition === condition);
  const effect = actor.effects.get(effectId);
  if (!entry || !effect || !entry.options.includes(option)) {
    warn("gone", { name: actor.name });
    return false;
  }
  await proficiencyTermsReady();
  const plan = escapePlan(actor, entry, option);
  const thrown = option === "slip" ? await throwSlip(actor, plan, event) : await throwBreak(actor, entry, plan);
  if (!thrown) return false;
  const outcome = thrown.success === null ? { ends: false, adds: [], ignites: false } : escapeOutcome({ condition, option, success: thrown.success });
  try {
    await writeOutcome(actor, effect, condition, outcome);
  } catch (err) {
    console.error("acks-extras | an escape's outcome could not be written", err);
  }
  await postCard(actor, entry, plan, { ...thrown, outcome });
  return true;
}

/**
 * Press the escape a roll id names (`escapeRollId`); false where it names none.
 *
 * @param {Actor} actor
 * @param {string} rest `<effectId>:<condition>:<option>`, with or without the leading `esc:`
 */
export async function rollEscapeId(actor, rest, { event } = {}) {
  const [effectId, condition, option] = String(rest).replace(new RegExp(`^${ESCAPE_ROLL}:`), "").split(":");
  if (!effectId || !ESCAPE_CONDITIONS.includes(condition) || !BUILT.includes(option)) return false;
  return pressEscape(actor, { effectId, condition, option }, { event });
}
