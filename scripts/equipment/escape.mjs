/* global game, ui, ChatMessage, Hooks */
/**
 * Escaping a grabbed, restrained, webbed or wrestled creature: the presses that
 * slip free (core's Paralysis save), break free (a Dungeonbashing throw), cut
 * free (damage dealt to a restraint, or an attack on a web) and burn a web, the
 * result card that names every part with its page, and the write a throw makes
 * (RR pp. 303, 507, 514). The procedure is `lib/escape.mjs`; this file reads the
 * actor, rolls, posts and writes.
 *
 * One press is one cause of one condition on one creature: two webs are two
 * rows, and a success ends that cause alone. The creature's owner or a Judge
 * presses (Foundry's own ownership test), and a press writes only that
 * creature, so no seat needs another's client. A part whose figure is not
 * imported or not known is shown pending with its page and left out of the
 * figure the throw is made against; nothing is gated on it.
 *
 * A press has a KIND, the word the lang keys, the card and the tooltip share:
 * `slip`, `break`, `cutFree` (a restraint, by damage dealt, tallied on its
 * effect), `cutWeb` (an attack on the web's cut Armor Class) and `burn` (an
 * attack on its burn Armor Class; a hit sets that web alight). An attack is
 * built from the parts core's own builder reads off the attacker's data
 * (`attack.throw`, the model's and the weapon's throw modifiers), against a
 * fixed Armor Class, because core's attack entry reads the user's target only.
 * A web alight holds one delayed-damage record per round it burns, each
 * flagged with the web's effect id (`ESCAPE_FLAG` `fireOf`); the web burns out
 * at the end of the round the last lands in (`burnsOut`), and a web that goes by any other way (deleted, disabled or stripped of
 * its status) takes its pending fire with it.
 * Webs at the count add one Grabbed (`ESCAPE_FLAG` `fromWebs`), kept in step by
 * the client that changed the webs (`installEscape`).
 *
 * A press is named by a roll id, `esc:<effectId>:<condition>:<option>`, so the
 * Effects tab, the Rolls tab, the rail menu, the monster sheet and the Follower
 * Card's Escape chip share the one path (`rollEscapeId`).
 */
import { actorOfUuid, actorTokens, countKey, isPrimaryGM, makeLoc, numOrNull } from "../lib/util.mjs";
import { MODULE_ID } from "../lib/constants.mjs";
import { fightOf, sizeKeyOf, sizeRank } from "../lib/actor-read.mjs";
import { ESCAPE_CONDITIONS, ESCAPE_FLAG, breakParts, causesOf, cutFreeStep, cutsWeb, escapeFigures, escapeOptions, escapeOutcome, fireSchedule, holderOf, sizeShift, slipParts, websForGrabbed, websMove } from "../lib/escape.mjs";
import { sizeStep, attackDie, attackHits, autoVerdict, naturalDecidedLine, naturalOf, rollThrow } from "../lib/throws.mjs";
import { attackThrowRowsOf, attackTypeOfRow, modifiedFormula, weaponThrowRowsOf } from "../lib/patches/attack-throw.mjs";
import { rollDetailsDialog, situationalLabel, skipDialogFor } from "../lib/roll-dialog.mjs";
import { delayedDamageEffectData } from "../lib/delayed-damage.mjs";
import { roundSeconds } from "../lib/time-unit.mjs";
import { statusEffectData } from "../lib/held-condition.mjs";
import { keyedLanes } from "../lib/lanes.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { PROFICIENCY_QUERIES, proficiencyTerm, proficiencyTermsReady } from "../lib/typed-modifiers.mjs";
import { withShift } from "../lib/status-effects.mjs";
import { saveSpec } from "../lib/saves.mjs";
import { conditionLabel } from "../lib/conditions.mjs";
import { impliedStatuses } from "../lib/held-condition.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { signed } from "../lib/frame-model.mjs";
import { FOLLOWER_CARD_HOOK } from "../lib/follower-card.mjs";
import { PARTY_CHECKS, citedSource, conditionBonus, resolveCheck } from "../formation/party-rolls.mjs";
import { holdsContortionism } from "../formation/squeezing.mjs";
/** The lang keys of the escape presses and their card. */
const ESCAPE_PREFIX = "ACKS-EQUIPMENT.escape";

const loc = makeLoc(ESCAPE_PREFIX);

/** The icon of an escape control: the rail menu's rows, and the Follower Card's chip. */
const ESCAPE_ICON = "fa-solid fa-link-slash";

/** The system's key for the Paralysis save, the one a slip free is thrown on. */
const SAVE = "paralysis";

/** The kind of press an option is on a condition: a restraint's cut is by damage, a web's is an attack. */
const kindOf = (condition, option) => (option === "cut" ? (condition === "restrained" ? "cutFree" : "cutWeb") : option);

/** The prefix of an escape press's roll id. */
export const ESCAPE_ROLL = "esc";

/** The name of a condition as the module's catalogue spells it. */
const conditionName = conditionLabel;

/** The word of a kind of press ("Slip free"). */
const optionName = (kind) => loc(`option.${kind}`);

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
 * webbed creature has no holder, and nor has a Grabbed the webs added.
 *
 * @param {Actor} actor the escaper
 * @param {{condition: string, cause: {origin: string|null}}} entry
 * @param {string[]} [refs] the targeted tokens' references
 * @returns {Actor|null}
 */
export function holderActor(actor, { condition, cause }, refs = targetRefs()) {
  if (condition === "webbed" || cause?.state?.fromWebs) return null;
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
 * Effects tab), what an escape has done to it (`state`, the escape flag) and the
 * ways out it offers now (`options`; a web already alight offers no Burn).
 *
 * @param {Actor} actor
 * @returns {Array<{id: string, condition: string, cause: object, ordinal: number, count: number, name: string, title: string, state: object, options: string[]}>}
 */
export function escapeEntries(actor) {
  const effects = [...(actor?.effects ?? [])];
  const entries = [];
  for (const condition of ESCAPE_CONDITIONS) {
    const causes = causesOf(effects, condition).filter((cause) => cause.id);
    const options = escapeOptions(condition);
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
        state: cause.state,
        options: options.filter((option) => !(option === "burn" && cause.state?.ablaze)),
      });
    });
  }
  return entries;
}

/** The roll id of one press. */
export const escapeRollId = (entry, option) => `${ESCAPE_ROLL}:${entry.id}:${entry.condition}:${option}`;

/** The fire records of one web still pending on the creature. */
const fireOf = (actor, webId) => [...(actor?.effects ?? [])].filter((e) => e.flags?.[MODULE_ID]?.[ESCAPE_FLAG]?.fireOf === webId);

/** The cause line under an Effects row: who holds the creature, or that the web is alight with the rounds it has left. */
export function holderLine(actor, entry, refs = targetRefs()) {
  if (entry.condition === "webbed") {
    if (!entry.state?.ablaze) return loc("holder.none");
    const left = fireOf(actor, entry.id).length;
    return left ? loc(countKey("holder.ablaze", left), { n: left }) : loc("holder.ablazeBare");
  }
  if (entry.state?.fromWebs) return loc("holder.webs");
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
 * One option on one cause, read for a press: its `kind`, its parts as shown, the
 * figure the throw is made against (`target`, null where the sheet states none)
 * and the `shift` it takes off the number rolled against.
 *
 * - `slip`: core's Paralysis save. Contortionism's own imported row rides the
 *   save through `contortion` (held on the figure core rolls against; zero where
 *   an effect of the creature's own already writes it), and size moves it for a
 *   held creature (the holder pending leaves it out and says so). A webbed
 *   creature, and a Grabbed the webs added, has no holder and no size part.
 * - `break`: the Dungeonbashing throw the party check resolves, or none (`check`
 *   null, or one missing a figure) where the Judge types the target. `judge` is
 *   the Judge's modifier, its own part.
 * - `cutWeb` and `burn`: an attack against the web's imported Armor Class (`ac`,
 *   null where not imported, a pending part), whose bonus is read at the press
 *   from the weapon picked.
 * - `cutFree`: the damage dealt to what restrains, tallied against the figure
 *   needed that the presser typed and the cause keeps (`cutFree`).
 *
 * @param {Actor} actor
 * @param {{condition: string, cause: object}} entry
 * @param {"slip"|"break"|"cut"|"burn"} option
 * @param {string[]} [refs]
 * @param {{judge?: number}} [o]
 * @returns {{kind: string, option: string, holder: Actor|null, parts: object[], pending: string[], shift: number, contortion: number, target: number|null, base: number|null, baseLabel: string, check: object|null, figure?: string, ac?: number|null, cutFree?: {needed: number|null, dealt: number}}}
 */
export function escapePlan(actor, entry, option, refs = targetRefs(), { judge = 0 } = {}) {
  const { condition } = entry;
  const kind = kindOf(condition, option);
  if (kind === "cutFree") return damagePlan(entry);
  if (kind === "cutWeb" || kind === "burn") return attackPlan(kind);
  const holder = holderActor(actor, entry, refs);
  if (option === "slip") {
    const term = proficiencyTerm(actor, PROFICIENCY_QUERIES.contortionism);
    const shift = condition === "webbed" || entry.state?.fromWebs ? 0 : sizeShift({ escaperRank: sizeRank(actor), holderRank: holder ? sizeRank(holder) : null, step: sizeStep().step });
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
    return { kind, option, holder, parts, pending: built.pending, shift: take, contortion, target: base == null ? null : base - take, base, baseLabel: loc("part.sheetSlip"), check: null };
  }
  const check = resolveCheck(actor, PARTY_CHECKS.dungeonbashing);
  const built = breakParts({ condition, escaperSize: sizeKeyOf(actor), contortionism: condition !== "webbed" && holdsContortionism(actor), judge });
  const parts = built.parts.map((part) => {
    const text = loc(part.pending && part.key === "sizeBonus" ? "part.sizeBonusUnknown" : `part.${part.key}`, { size: sizeLabel(sizeKeyOf(actor)) });
    const cite = part.key === "judge" ? "" : part.cite || page(part.key === "contortionism" ? "escape" : "web");
    return shown(part, text, cite, part.pending ? loc("part.pending") : signed(part.value));
  });
  const figure = check && !check.missing && !check.auto ? numOrNull(check.target) : null;
  const take = known(built);
  return { kind, option, holder, parts, pending: built.pending, shift: take, contortion: 0, target: figure == null ? null : figure - take, base: figure, baseLabel: loc("part.sheetBreak"), check };
}

/** An attack on a web: the imported Armor Class of the web for this kind, and nothing else the press knows before the weapon is picked. */
function attackPlan(kind) {
  const figures = escapeFigures();
  const ac = figures.web[kind === "burn" ? "burnAc" : "cutAc"];
  const part = { key: "ac", label: loc("part.ac"), cite: figures.cite || page("web"), pending: ac == null, held: false, valueText: ac == null ? loc("part.pending") : String(ac), value: ac };
  return { kind, option: kind === "burn" ? "burn" : "cut", holder: null, parts: [part], pending: ac == null ? ["ac"] : [], shift: 0, contortion: 0, target: null, base: null, baseLabel: "", check: null, ac, figure: ac == null ? "—" : loc("figure.ac", { ac }) };
}

/** Cutting a restraint by damage: the figure needed, as typed and kept on the cause, and the damage dealt so far. */
function damagePlan(entry) {
  const kept = entry.state?.cutFree ?? {};
  const needed = cutFreeStep({ needed: kept.needed, dealt: 0, damage: 0 })?.needed ?? null;
  const dealt = cutFreeStep({ needed: needed ?? 1, dealt: kept.dealt ?? 0, damage: 0 })?.dealt ?? 0;
  const part = { key: "needed", label: loc("part.needed"), cite: page("escape"), pending: needed == null, held: false, valueText: needed == null ? loc("part.pending") : String(needed), value: needed };
  return { kind: "cutFree", option: "cut", holder: null, parts: [part], pending: needed == null ? ["needed"] : [], shift: 0, contortion: 0, target: null, base: null, baseLabel: "", check: null, cutFree: { needed, dealt }, figure: needed == null ? "—" : `${dealt} / ${needed}` };
}

/** A part as a tooltip prints it: its words, figure and page. */
const partText = (part) => `${part.label} ${part.valueText}${part.cite ? ` (${part.cite})` : ""}`;

/** The figure a press shows: the number to roll against with its plus, the Armor Class or the tally, or a dash. */
export const figureText = (plan) => plan.figure ?? (plan.target == null ? "—" : `${plan.target}+`);

/**
 * The tooltip of one press: the throw, the figure it needs, where the sheet's
 * figure came from and every part with its page.
 */
export function pressTip(plan) {
  const from = plan.kind === "break" && plan.check && !plan.check.missing && !plan.check.auto ? citedSource(plan.check) : "";
  const sheet = plan.base == null ? "" : `${plan.baseLabel} ${plan.base}+`;
  const parts = [sheet, from, ...plan.parts.map(partText)].filter(Boolean).join(" · ");
  return loc(`tip.${plan.kind}`, { target: figureText(plan), parts: parts || loc("part.none") });
}

/** The face of a press: Cut free carries the running count. */
function pressLabel(entry, plan) {
  if (plan.kind !== "cutFree") return loc(`press.${plan.kind}`);
  const { needed, dealt } = plan.cutFree;
  return needed == null ? loc("press.cutFree") : loc("press.cutFreeCount", { dealt, needed });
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
      presses.push({ id: escapeRollId(entry, option), option, label: pressLabel(entry, plan), name: loc("row", { option: optionName(plan.kind), cause: entry.name }), figure: figureText(plan), tip: pressTip(plan), plan });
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
      icon: ESCAPE_ICON,
      label: bare
        ? loc("menu.breakNoFigure", { option: optionName("break") })
        : loc("row", { option: optionName(press.plan.kind), cause: effectId ? loc(`menu.${press.plan.kind}`) : entry.name }),
      value: bare ? null : press.figure,
      tip: press.tip,
    };
  }));
}

/** Notify with a lang key of this feature. */
const warn = (key, data) => ui.notifications?.warn(loc(`notify.${key}`, data));

/**
 * Ask the one window a press has: the figures it needs typed, the Judge's
 * modifier (a bonus the throw adds), and the message's visibility. A held skip
 * key skips it unless `required`, a figure the press cannot go on without.
 * Null for a dismissed window, which rolls nothing.
 *
 * @param {{title: string, fields?: object[], required?: boolean, event?: Event, bonusField?: boolean, okLabel?: string}} o
 * @returns {Promise<{bonus: number, messageMode: string|null, fields: Record<string, string>}|null>}
 */
async function askPress({ title, fields = [], required = false, event, bonusField = true, okLabel = "" }) {
  if (!required && skipDialogFor(event)) return { bonus: 0, messageMode: null, fields: {} };
  try {
    return (await rollDetailsDialog({ title, formula: "", fields, bonusField, okLabel })) ?? null;
  } catch {
    return null;
  }
}

/** A typed answer as a whole number, else null. */
const typedInt = (raw) => {
  const text = String(raw ?? "").trim();
  return text === "" || !Number.isInteger(Number(text)) ? null : Number(text);
};

/** A field asking for a figure the world lacks, its page beside it. */
const missingField = (name, label, hintKey, kind = "number") => ({ name, label, kind, hint: loc(hintKey, { page: page("web") }) });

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

/** The dotted path of a key of the escape flag on an effect. */
const flagPath = (key) => `flags.${MODULE_ID}.${ESCAPE_FLAG}.${key}`;

/**
 * Set a web alight: one delayed-damage record per round it burns on the
 * creature itself, on the fight's clock where it stands in one and the world's
 * otherwise, and the web marked ablaze. Nothing is written for a clock that
 * cannot be built.
 *
 * @returns {Promise<boolean>} whether the fire was written
 */
async function ignite(actor, effect, { damage, rounds }) {
  // The fight is found from the creature's token documents on any scene, never
  // from the canvas, which holds only the scene this client is viewing.
  const tokens = actor.token ? [actor.token] : actorTokens(actor, { linked: true });
  const found = tokens.map((token) => fightOf(token)).find(Boolean) ?? null;
  const clocks = fireSchedule({ rounds, fight: found ? { combatId: found.combat.id, combatantId: found.combatant.id } : null, now: game.time?.worldTime, roundSeconds: roundSeconds() });
  if (!clocks) return false;
  const cite = escapeFigures().cite || page("web");
  const records = clocks.map((clock, i) => {
    const data = delayedDamageEffectData({ formula: damage, source: loc("fire.source"), cite, ...clock });
    if (!data) return null;
    data.flags[MODULE_ID][ESCAPE_FLAG] = { fireOf: effect.id, ...(i === clocks.length - 1 ? { last: true, ...(found ? { combatId: found.combat.id } : {}) } : {}) };
    return data;
  });
  if (records.some((r) => !r)) return false;
  await actor.createEmbeddedDocuments("ActiveEffect", records);
  await effect.update({ [flagPath("ablaze")]: rounds });
  return true;
}

/** What `escapeOutcome` names, and what the throw carried, written to the escaper's own actor. */
async function writeOutcome(actor, effect, condition, outcome, thrown) {
  if (outcome.ends) await endCause(effect, condition);
  else if (thrown.cutFree) await effect.update({ [flagPath("cutFree")]: { needed: thrown.cutFree.needed, dealt: thrown.cutFree.dealt } });
  for (const status of outcome.adds) await actor.toggleStatusEffect(status, { active: true });
  if (outcome.ignites && thrown.fire && !(await ignite(actor, effect, thrown.fire))) warn("noClock");
}

/**
 * The verdict line of a card: the cause ended or standing, the web cut or
 * alight, the creature Helpless, or the tally of a cut. `success` null is a
 * throw nothing could decide.
 */
function verdictLine(entry, plan, outcome, success, thrown) {
  if (success === null) return loc("outcome.undecided");
  if (plan.kind === "cutFree") return loc(success ? "outcome.freed" : "outcome.cutting", { dealt: thrown.cutFree.dealt, needed: thrown.cutFree.needed, condition: conditionName(entry.condition) });
  if (plan.kind === "cutWeb") return loc(success ? "outcome.cutAway" : "outcome.cutMissed", { cause: entry.name });
  if (plan.kind === "burn") return loc(success ? "outcome.ablaze" : "outcome.burnMissed", { cause: entry.name });
  if (success) return loc("outcome.ended", { cause: entry.name });
  if (outcome.adds.length) return loc("outcome.helpless", { page: page("web") });
  return loc("outcome.still", { condition: conditionName(entry.condition) });
}

/** Post the result card as the escaper: every part with its page, then the throw and the verdict. */
async function postCard(actor, entry, plan, { total, target, face, success, outcome, rolled, note, mode, cutFree }) {
  const part = (p) => ({ name: p.label, detail: p.cite, total: p.valueText, ...(p.cite ? { tooltipText: p.cite } : {}), ...(p.pending ? { emphasis: "muted" } : {}) });
  const from = plan.check && !plan.typed && !plan.check.missing && !plan.check.auto ? citedSource(plan.check) : "";
  const baseText = plan.baseText ?? `${plan.base}+`;
  const base = plan.base == null ? [] : [{ name: plan.baseLabel, total: baseText, ...(from ? { tooltipText: from } : {}) }];
  const sources = [plan.base == null ? "" : `${plan.baseLabel} ${baseText}`, from, ...plan.parts.map(partText)].filter(Boolean).join(" · ");
  const held = plan.holder ? loc("holder.held", { name: plan.holder.name }) : holderLine(actor, entry);
  const emphasis = success === null ? {} : plan.kind === "cutFree" && !success ? {} : { emphasis: success ? "success" : "failure" };
  const verdict = plan.kind === "cutFree"
    ? { name: loc("part.dealtRow"), total: `${plan.cutFree.dealt} · ${cutFree.dealt}`, outcome: verdictLine(entry, plan, outcome, success, { cutFree }), ...emphasis }
    : {
        name: face != null ? loc("card.roll", { n: face }) : total == null ? loc("card.auto") : loc("card.rolled"),
        total: total ?? "",
        ...(target == null ? {} : { target, targetTooltip: sources }),
        outcome: verdictLine(entry, plan, outcome, success, {}),
        ...emphasis,
      };
  const content = renderRollCard({
    title: loc("card.title", { option: optionName(plan.kind), cause: entry.name }),
    subtitle: `${actor.name} · ${held}`,
    sections: [{ rows: [...base, ...plan.parts.map(part), verdict] }],
    ...(plan.pending.length ? { footnote: loc("card.pendingNote") } : {}),
    ...(note || plan.note ? { lines: [plan.note, note].filter(Boolean) } : {}),
    labels: { name: loc("card.colPart"), total: loc("card.colFigure"), target: loc("card.colNeeds"), result: loc("card.colResult") },
  });
  const data = { content, speaker: ChatMessage.getSpeaker({ actor }), ...(rolled ? { rolls: [rolled] } : {}) };
  const applied = mode ? ChatMessage.applyMode?.(data, mode) : null;
  await ChatMessage.create(applied && typeof applied === "object" ? applied : data);
}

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
 * plan's parts, or a target the Judge types where the creature has none. The one
 * window also takes the Judge's modifier, which the plan then carries as its own
 * part (`breakParts` `judge`). An automatic throw succeeds without a die.
 */
async function throwBreak(actor, entry, plan, event) {
  const check = resolveCheck(actor, PARTY_CHECKS.dungeonbashing, { auto: true });
  if (check?.auto) return { total: null, target: null, face: null, success: true, rolled: null };
  let figure = check && !check.missing ? numOrNull(check.target) : null;
  let proficient = !!check?.skilled;
  const missing = figure == null;
  const asked = await askPress({
    title: loc("card.title", { option: optionName("break"), cause: entry.name }),
    fields: missing ? [{ name: "target", label: loc("dialog.target"), kind: "number", hint: loc("dialog.noFigure", { page: page("escape") }) }] : [],
    required: missing,
    event,
  });
  if (!asked) return null;
  Object.assign(plan, escapePlan(actor, entry, "break", targetRefs(), { judge: asked.bonus }));
  const conditions = missing ? conditionBonus(actor) : 0;
  if (missing) {
    const typed = typedInt(asked.fields.target);
    if (typed == null) {
      warn("figure");
      return null;
    }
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
  return { total, target, face: natural, success, rolled: roll, note: naturalDecidedLine({ natural, total, target, success }), mode: asked.messageMode };
}

/** The weapons a creature carries on its sheet, those that state extraordinary slashing damage first. */
function weaponsOf(actor) {
  const weapons = [...(actor?.items ?? [])].filter((item) => item.type === ITEM_TYPE.weapon);
  const cuts = (item) => cutsWeb(item.system?.damage?.base);
  return [...weapons.filter(cuts), ...weapons.filter((item) => !cuts(item))];
}

/**
 * Cut or burn a web: an attack throw against the web's Armor Class, built from
 * what core's own builder reads off the attacker (the throw on its sheet, its
 * model's and the weapon's throw modifiers), rolled as one d20 and settled by the
 * system's own hit rule. A cut is made with a weapon the presser picks from the
 * creature's own, those stating extraordinary slashing damage first; any weapon,
 * or none, may be picked, and one that does not state that damage is warned of
 * on the card and never refused. A burn is melee or missile with an optional
 * weapon for its bonus. A figure the world lacks (the Armor Class; the fire's
 * dice and rounds) is typed in the same window.
 */
async function throwAttack(actor, entry, plan, event) {
  const burn = plan.kind === "burn";
  const figures = escapeFigures();
  const weapons = weaponsOf(actor);
  const options = [
    ...weapons.map((item) => ({ value: item.id, label: !burn && cutsWeb(item.system?.damage?.base) ? loc("dialog.qualifies", { name: item.name }) : item.name })),
    { value: "", label: loc("dialog.none") },
  ];
  const ask = [];
  if (burn) {
    ask.push({ name: "attackKind", label: loc("dialog.attackKind"), kind: "select", value: "melee", options: [{ value: "melee", label: loc("dialog.melee") }, { value: "missile", label: loc("dialog.missile") }] });
    ask.push({ name: "item", label: loc("dialog.item"), kind: "select", value: "", options: [options.at(-1), ...options.slice(0, -1)] });
  } else {
    ask.push({ name: "item", label: loc("dialog.weapon"), kind: "select", value: weapons[0]?.id ?? "", options, hint: loc("dialog.weaponHint", { page: page("web") }) });
  }
  const typed = [];
  if (plan.ac == null) typed.push(missingField("ac", loc("dialog.ac"), "dialog.noAc"));
  if (burn && figures.web.burnDamage == null) typed.push(missingField("fireDamage", loc("dialog.fireDamage"), "dialog.noFireDamage", "text"));
  if (burn && figures.web.burnRounds == null) typed.push(missingField("fireRounds", loc("dialog.fireRounds"), "dialog.noFireRounds"));
  const pick = burn ? false : weapons.length > 1;
  const asked = await askPress({
    title: loc("card.title", { option: optionName(plan.kind), cause: entry.name }),
    fields: [...ask, ...typed],
    required: typed.length > 0 || pick,
    event,
  });
  if (!asked) return null;
  // A skipped window answers no field: a cut then takes the first weapon listed, a burn none.
  const picked = "item" in asked.fields ? asked.fields.item : burn ? "" : weapons[0]?.id ?? "";
  const item = actor.items.get(picked || "") ?? null;
  const ac = plan.ac ?? typedInt(asked.fields.ac);
  const damage = burn ? figures.web.burnDamage ?? String(asked.fields.fireDamage ?? "").trim().toLowerCase() : null;
  const rounds = burn ? figures.web.burnRounds ?? typedInt(asked.fields.fireRounds) : null;
  if (ac == null || (burn && (!/^\d+d\d+$/.test(damage) || rounds == null || rounds < 1))) {
    warn("figure");
    return null;
  }
  if (plan.ac == null) {
    plan.ac = ac;
    plan.typed = true;
    plan.pending = [];
    plan.parts[0] = { ...plan.parts[0], label: loc("part.acTyped"), pending: false, valueText: String(ac), value: ac };
  }
  const type = attackTypeOfRow(item, burn && asked.fields.attackKind === "missile" ? "missile" : "melee");
  const rows = (item ? await weaponThrowRowsOf(actor, item, type) : await attackThrowRowsOf(actor, type)) ?? [];
  const made = modifiedFormula(attackDie(), rows);
  const judge = asked.bonus;
  const sheet = numOrNull(actor.system?.attack?.throw);
  const target = sheet == null ? null : sheet + ac;
  const { roll, natural, total } = await rollThrow({ formula: made.formula, parts: judge ? [{ value: judge, label: situationalLabel() }] : [], data: actor.getRollData?.() ?? {} });
  const success = target == null ? null : attackHits({ natural, total, target });
  const bonus = made.modifiers.reduce((sum, m) => sum + (Number(m.value) || 0), 0);
  const who = item ? loc("part.attackWith", { weapon: item.name }) : loc("part.attackBare");
  const listed = made.modifiers.map((m) => `${m.label} ${m.value}`).join(" · ");
  plan.parts.unshift({ key: "attack", label: who, cite: listed, pending: false, held: false, valueText: signed(bonus), value: bonus });
  if (judge) plan.parts.splice(1, 0, { key: "judge", label: loc("part.judge"), cite: "", pending: false, held: false, valueText: signed(judge), value: judge });
  if (sheet != null) {
    plan.base = sheet;
    plan.baseText = String(sheet);
    plan.baseLabel = loc("part.sheetAttack");
  }
  if (!burn && !cutsWeb(item?.system?.damage?.base)) plan.note = loc("card.weaponWarn", { weapon: item?.name ?? loc("card.ownAttack"), page: page("web") });
  return { total, target, face: natural, success, rolled: roll, mode: asked.messageMode, fire: burn ? { damage, rounds } : null };
}

/**
 * Cut free of a restraint: the damage dealt to what restrains and the figure
 * needed (kept on the cause and offered again), tallied on the cause. The cause
 * ends when the tally meets the figure. Nothing is rolled.
 */
async function throwCutFree(actor, entry, plan, event) {
  const kept = plan.cutFree;
  const asked = await askPress({
    title: loc("card.title", { option: optionName("cutFree"), cause: entry.name }),
    fields: [
      { name: "damage", label: loc("dialog.dealt"), kind: "number", hint: loc("dialog.dealtHint", { page: page("escape") }) },
      { name: "needed", label: loc("dialog.needed"), kind: "number", value: kept.needed ?? "", hint: loc("dialog.neededHint", { page: page("escape") }) },
    ],
    required: true,
    bonusField: false,
    okLabel: loc("dialog.cut"),
    event,
  });
  if (!asked) return null;
  const step = cutFreeStep({ needed: typedInt(asked.fields.needed), dealt: kept.dealt, damage: typedInt(asked.fields.damage) });
  if (!step) {
    warn("figure");
    return null;
  }
  plan.parts[0] = { ...plan.parts[0], pending: false, valueText: String(step.needed), value: step.needed, label: loc("part.neededTyped") };
  plan.pending = [];
  return { total: null, target: null, face: null, success: step.ends, rolled: null, cutFree: step, mode: asked.messageMode };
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
  const thrown = plan.kind === "slip" ? await throwSlip(actor, plan, event)
    : plan.kind === "break" ? await throwBreak(actor, entry, plan, event)
      : plan.kind === "cutFree" ? await throwCutFree(actor, entry, plan, event)
        : await throwAttack(actor, entry, plan, event);
  if (!thrown) return false;
  const outcome = thrown.success === null ? { ends: false, adds: [], ignites: false } : escapeOutcome({ condition, option, success: thrown.success });
  try {
    await writeOutcome(actor, effect, condition, outcome, thrown);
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
  if (!effectId || !ESCAPE_CONDITIONS.includes(condition) || !escapeOptions(condition).includes(option)) return false;
  return pressEscape(actor, { effectId, condition, option }, { event });
}

/* -------------------------------------------- */
/*  The webs' own Grabbed and the fire's end      */
/* -------------------------------------------- */

const lanes = keyedLanes();

/** Whether an effect is a web's cause. */
const isWeb = (effect) => new Set(effect?.statuses ?? []).has("webbed");

/**
 * Bring a creature's webs and what hangs on them into step: the fire records
 * whose web is gone go, a Grabbed of the webs is added when a web gained brings
 * the count to the printed one (`websForGrabbed`) and dropped when the webs fall
 * below it. Written by the client that changed the webs, on that creature only,
 * one change at a time for each creature.
 */
function settle(actor, { gained = false } = {}) {
  return lanes(actor.uuid, async () => {
    try {
      const effects = [...actor.effects];
      const webs = new Set(causesOf(effects, "webbed").map((cause) => cause.id));
      const orphans = effects.filter((e) => {
        const fire = e.flags?.[MODULE_ID]?.[ESCAPE_FLAG]?.fireOf;
        return fire && !webs.has(fire);
      });
      if (orphans.length) await actor.deleteEmbeddedDocuments("ActiveEffect", orphans.map((e) => e.id));
      const marked = effects.filter((e) => e.flags?.[MODULE_ID]?.[ESCAPE_FLAG]?.fromWebs && new Set(e.statuses ?? []).has("grabbed"));
      const move = websMove({ webs: webs.size, threshold: websForGrabbed(), marked: marked.length, gained });
      if (move === "add") {
        const data = await statusEffectData("grabbed");
        await actor.createEmbeddedDocuments("ActiveEffect", [{ ...data, flags: { ...(data.flags ?? {}), [MODULE_ID]: { ...(data.flags?.[MODULE_ID] ?? {}), [ESCAPE_FLAG]: { fromWebs: true } } } }]);
      } else if (move === "drop") {
        await actor.deleteEmbeddedDocuments("ActiveEffect", marked.map((e) => e.id));
      }
    } catch (err) {
      console.error(`${MODULE_ID} | the webs' Grabbed could not be kept in step on ${actor?.name}`, err);
    }
  });
}

let installed = false;

/**
 * Listen for the changes the escape writes follow from, once. A web gained,
 * lost, disabled or stripped of its status is settled (`settle`) by the client
 * that made the change; the last fire record of a burning web, once it has
 * landed, ends that web, which the primary GM's client writes, as it is the one
 * that lifts delayed damage.
 */
export function installEscape() {
  if (installed) return;
  installed = true;
  const mine = (userId) => userId === game.user?.id;
  const actorOf = (effect) => (effect?.parent?.documentName === "Actor" ? effect.parent : null);
  Hooks.on("createActiveEffect", (effect, _options, userId) => {
    const actor = actorOf(effect);
    if (actor && mine(userId) && isWeb(effect)) void settle(actor, { gained: true });
  });
  Hooks.on("updateActiveEffect", (effect, changes, _options, userId) => {
    const actor = actorOf(effect);
    if (actor && mine(userId) && ("statuses" in changes || "disabled" in changes)) void settle(actor, { gained: isWeb(effect) && !effect.disabled });
  });
  Hooks.on("deleteActiveEffect", (effect, _options, userId) => {
    const actor = actorOf(effect);
    if (!actor) return;
    if (mine(userId) && isWeb(effect)) void settle(actor);
    const fire = effect.flags?.[MODULE_ID]?.[ESCAPE_FLAG];
    if (!fire?.last || !fire.fireOf || !isPrimaryGM()) return;
    const web = actor.effects.get(fire.fireOf);
    if (!web || !isWeb(web) || web.disabled) return;
    // In a fight the web burns out at the end of the round its last fire lands
    // in, not at that landing: it is marked with the round and ended when the
    // round moves on or the fight ends. On the world clock the last fire lands
    // at the end of the last round, so the web ends with it.
    const fight = fire.combatId ? game.combats?.get(fire.combatId) : null;
    if (fight?.started) void web.update({ [flagPath("burnsOut")]: { combatId: fight.id, round: fight.round } }).catch((err) => console.error(`${MODULE_ID} | a burning web on ${actor.name} could not be marked`, err));
    else void burnOut(actor, web);
  });
  // The Follower Card window's Escape chip: one for every way out of every cause held, while any is.
  // The card re-renders with the creature's effects, so the chip comes and goes with the hold.
  Hooks.on(FOLLOWER_CARD_HOOK, (actor, ctx) => {
    if (!ctx.interactive || !actor) return;
    const entries = escapeEntries(actor);
    if (!entries.length || !escapeMenuItems(actor).length) return;
    const held = [...new Set(entries.map((e) => conditionName(e.condition)))].join(", ");
    ctx.bandChips.push({
      id: "escape",
      icon: ESCAPE_ICON,
      label: loc("button"),
      title: loc("buttonTip", { condition: held }),
      tone: "gold",
      menu: () => escapeMenuItems(actor),
      onPick: (pick, event) => rollEscapeId(actor, pick.id, { event }),
    });
  });
  Hooks.on("updateCombat", (combat, changes) => {
    if ("round" in changes && isPrimaryGM()) burnOutWebs(combat, (round) => combat.round > round);
  });
  Hooks.on("deleteCombat", (combat) => {
    if (isPrimaryGM()) burnOutWebs(combat, () => true);
  });
}

/** End a web its fire has burnt out. */
const burnOut = (actor, web) => endCause(web, "webbed").catch((err) => console.error(`${MODULE_ID} | a burnt-out web could not be removed from ${actor.name}`, err));

/** End every web on the fight's combatants marked to burn out in it, where `due` passes the round it was marked with. */
function burnOutWebs(combat, due) {
  for (const actor of new Set(combat.combatants.map((c) => c.actor).filter(Boolean))) {
    for (const web of [...actor.effects]) {
      const mark = web.flags?.[MODULE_ID]?.[ESCAPE_FLAG]?.burnsOut;
      if (mark?.combatId === combat.id && isWeb(web) && due(mark.round)) void burnOut(actor, web);
    }
  }
}
