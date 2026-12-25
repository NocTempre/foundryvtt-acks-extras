/* global game, ui, ChatMessage, Hooks, foundry, fromUuid */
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
 * presses (Foundry's own ownership test). A web is also cut or burnt from
 * outside: the owner of ANOTHER creature (the freer) presses Cut or Burn on a
 * web of a creature they target, the attack is the freer's own, and the held
 * creature is what is written. The pressing client writes it where it owns the
 * held creature; otherwise the Judge's client does, over `executeAsUser`, and
 * re-derives what it can from its own world before writing (`freeWebRelay`). A
 * part whose figure is not imported or not known is shown pending with its
 * page and left out of the figure the throw is made against; nothing is gated
 * on it.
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
 * the client that changed the webs (`installEscape`). A creature a failed slip
 * left Helpless carries that Helpless (also marked `fromWebs`) until its last
 * web goes.
 *
 * A press is named by a roll id, `esc:<effectId>:<condition>:<option>`, so the
 * Effects tab, the Rolls tab, the rail menu, the monster sheet and the Follower
 * Card's Escape chip share the one path (`rollEscapeId`). Freeing another
 * creature is `free:<tokenUuid>:<effectId>:<option>` (`rollFreeId`), built at
 * the click from the freer's targets (`freeMenuItems`) and opened from the Free
 * chip (`freeChip`) beside the "In reach of" strip of the character and the
 * monster sheet and in the Follower Card's band.
 */
import { actorAt, actorOfUuid, actorTokens, countKey, docOf, isPrimaryGM, makeLoc, numOrNull } from "../lib/util.mjs";
import { executeAsUser, gmReachable, registerHandler, requesterOf, senderOwns } from "../lib/sockets.mjs";
import { holdOnce } from "../lib/hold-once.mjs";
import { FRAME_CLASS } from "../lib/frame.mjs";
import { MODULE_ID } from "../lib/constants.mjs";
import { fightOf, sizeKeyOf, sizeRank } from "../lib/actor-read.mjs";
import { ESCAPE_CONDITIONS, ESCAPE_FLAG, breakParts, causesOf, cutFreeStep, cutsWeb, escapeFigures, escapeOptions, escapeOutcome, fireSchedule, holderOf, sizeShift, slipParts, websForGrabbed, websMove } from "../lib/escape.mjs";
import { sizeStep, attackDie, attackHits, autoVerdict, explodesTwenties, naturalDecidedLine, rollThrow } from "../lib/throws.mjs";
import { attackThrowRowsOf, attackTypeOfRow, modifiedFormula, weaponThrowRowsOf } from "../lib/patches/attack-throw.mjs";
import { rollDetailsDialog, situationalLabel, skipDialogFor } from "../lib/roll-dialog.mjs";
import { delayedDamageEffectData } from "../lib/delayed-damage.mjs";
import { roundSeconds } from "../lib/time-unit.mjs";
import { statusEffectData } from "../lib/held-condition.mjs";
import { keyedLanes } from "../lib/lanes.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { PROFICIENCY_QUERIES, proficiencyTerm, proficiencyTermsReady } from "../lib/typed-modifiers.mjs";
import { attackBarVerdict, withShift } from "../lib/status-effects.mjs";
import { readSave, saveSpec } from "../lib/saves.mjs";
import { ATTACK_KINDS, conditionLabel } from "../lib/conditions.mjs";
import { impliedStatuses } from "../lib/held-condition.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { postInChatMode } from "../lib/roll-audience.mjs";
import { signed } from "../lib/frame-model.mjs";
import { FOLLOWER_CARD_HOOK } from "../lib/follower-card.mjs";
import { PARTY_CHECKS, citedSource, conditionBonus, resolveCheck } from "../formation/party-rolls.mjs";
import { warmBorrowedClasses } from "../abilities/ability-rolls.mjs";
import { holdsContortionism } from "../formation/squeezing.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { equipmentSets, refuseItems, refuseQuiet, refuseRelay } from "./rules.mjs";
import { referredName } from "../lib/item-model.mjs";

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
  return { key: part.key, label, cite, pending: Boolean(part.pending), held: Boolean(part.held), valueText, value: part.value };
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
 * own. A press is drawn without its figure and tooltip, which read the escape
 * tables, unless `figures` is set by a caller that loaded them (the menus,
 * which are opened by the press that loads them); Cut free's running count is
 * the cause's own and is always drawn.
 */
export function escapePresses(actor, entry, refs = targetRefs(), { figures = false } = {}) {
  if (!actor?.isOwner) return [];
  const presses = [];
  for (const option of entry.options) {
    try {
      const kind = kindOf(entry.condition, option);
      const plan = figures || kind === "cutFree" ? escapePlan(actor, entry, option, refs) : null;
      presses.push({
        id: escapeRollId(entry, option),
        option,
        label: plan ? pressLabel(entry, plan) : loc(`press.${kind}`),
        name: loc("row", { option: optionName(kind), cause: entry.name }),
        figure: plan ? figureText(plan) : "",
        tip: plan ? pressTip(plan) : "",
        plan,
      });
    } catch (error) {
      console.error("acks-extras | an escape press could not be read", error);
    }
  }
  return presses;
}

/**
 * The menu items of the causes on a creature, one per way out, for the rail's
 * Paralysis cell (every cause, each named) and for a condition's own Escape
 * button on the monster sheet (`effectId` names the cause, so an item says what
 * the throw is): the roll id, the label, the figure and the tooltip. The figures
 * read the escape tables, so a menu that shows them is built by an entry of the
 * escape set (`figures`); without it the items are listed with no figure, which
 * is enough to say whether there are any.
 *
 * @param {Actor} actor
 * @param {{effectId?: string|null, figures?: boolean}} [o]
 */
export function escapeMenuItems(actor, { effectId = null, figures = false } = {}) {
  const refs = targetRefs();
  const entries = escapeEntries(actor).filter((entry) => !effectId || entry.id === effectId);
  return entries.flatMap((entry) => escapePresses(actor, entry, refs, { figures }).map((press) => {
    const kind = press.plan?.kind ?? kindOf(entry.condition, press.option);
    const bare = press.option === "break" && press.plan?.target == null && Boolean(effectId);
    return {
      kind: "escape",
      id: press.id,
      icon: ESCAPE_ICON,
      label: bare
        ? loc("menu.breakNoFigure", { option: optionName("break") })
        : loc("row", { option: optionName(kind), cause: effectId ? loc(`menu.${kind}`) : entry.name }),
      value: bare ? null : press.figure,
      tip: press.tip,
    };
  }));
}

/** Notify with a lang key of this feature. */
const warn = (key, data) => notifyGuidance("warn", loc(`notify.${key}`, data));

/**
 * What an outside freer's conditions say of one kind of attack for a seat: a
 * Player's seat is blocked and a Judge's warned (`attackBarVerdict`). The bar is
 * read before anything rolls, and only for another creature's press: the held
 * creature's own escape is never barred here.
 *
 * @param {Actor} freer
 * @param {string} kind `melee`, `missile` or `thrown`
 * @param {boolean} isGM whether the seat that presses is a Judge's
 * @returns {{conditions: string[], severity: "block"|"warn"|null}}
 */
const freerBar = (freer, kind, isGM) => attackBarVerdict(freer, { kind, isGM });

/** Tell a Player's seat that its freer's conditions bar the attack: a notice, since no card posts for a press that is refused. */
const tellBar = (freer, held, bar) => warn("barred", { name: freer.name, held, conditions: bar.conditions.map(conditionName).join(", ") });

/** The card line a Judge's barred press carries, naming the conditions and the kind of attack they rule out. */
const barLine = (freer, kind, bar) => loc("card.barred", { name: freer.name, kind: game.i18n.localize(`ACKS-LIB.rollMods.kind.${kind}`), conditions: bar.conditions.map(conditionName).join(", ") });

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

/**
 * What `escapeOutcome` names, and what the throw carried, written to the held
 * creature. A status it adds is a web's Helpless (a failed slip from a web),
 * created marked `fromWebs` so that it ends with the webs (`settle`), and not
 * added to a creature that already carries it.
 *
 * @returns {Promise<{ignited: boolean}>} whether the web was set alight; false for a fire that could not be written (no clock) and for an outcome that lights none
 */
async function writeOutcome(actor, effect, condition, outcome, thrown) {
  if (outcome.ends) await endCause(effect, condition);
  else if (thrown.cutFree) await effect.update({ [flagPath("cutFree")]: { needed: thrown.cutFree.needed, dealt: thrown.cutFree.dealt } });
  for (const status of outcome.adds) {
    if (actor.statuses?.has(status)) continue;
    const data = await statusEffectData(status);
    await actor.createEmbeddedDocuments("ActiveEffect", [{ ...data, flags: { ...data.flags, [MODULE_ID]: { ...data.flags?.[MODULE_ID], [ESCAPE_FLAG]: { fromWebs: true } } } }]);
  }
  const ignited = outcome.ignites && thrown.fire ? await ignite(actor, effect, thrown.fire) : false;
  return { ignited };
}

/**
 * `writeOutcome` for a throw already made, against the creature as it stands
 * NOW: the cause is read again, and a cause that is gone, a way out it no longer
 * offers or a burn on a web already alight (fire records pending) changed
 * nothing and answers `gone` rather than writing a second set of fire records or
 * deleting what is already deleted. Nothing awaits between the read and the
 * first write. Run it under `freeing`, the web's own hold, so two presses on one
 * client write once; a press on another client is covered by this read alone.
 *
 * @param {Actor} held
 * @param {{effectId: string, condition: string, option: string, outcome: object, thrown: object}} write
 * @returns {Promise<{ok: true, ignited: boolean}|{ok: false, reason: "gone"}>}
 */
async function writeFresh(held, { effectId, condition, option, outcome, thrown }) {
  const web = held.effects.get(effectId);
  const entry = escapeEntries(held).find((e) => e.id === effectId && e.condition === condition);
  const alight = option === "burn" && fireOf(held, effectId).length > 0;
  if (!web || !entry || !entry.options.includes(option) || alight) return { ok: false, reason: "gone" };
  try {
    return { ok: true, ...(await writeOutcome(held, web, condition, outcome, thrown)) };
  } catch (error) {
    if (!held.effects.has(effectId)) return { ok: false, reason: "gone" };
    throw error;
  }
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

/**
 * Post the result card: every part with its page, then the throw and the
 * verdict. The `speaker` is whose throw it is (the held creature, or the freer
 * who made it from outside), and the subtitle says who frees whom then, by the
 * held token's own name (`heldName`: a disguise writes the token's name, never
 * the actor's). `unwritten` is why a write that failed after the roll did not
 * land, as the line the card says it in (`unwrittenLine`).
 */
async function postCard(entry, plan, { speaker, held, heldName, outsider, unwritten = "", total, target, face, success, outcome, rolled, note, mode, cutFree }) {
  const part = (p) => ({ name: p.label, detail: p.cite, total: p.valueText, ...(p.cite ? { tooltipText: p.cite } : {}), ...(p.pending ? { emphasis: "muted" } : {}) });
  const from = plan.check && !plan.typed && !plan.check.missing && !plan.check.auto ? citedSource(plan.check) : "";
  const baseText = plan.baseText ?? `${plan.base}+`;
  const base = plan.base == null ? [] : [{ name: plan.baseLabel, total: baseText, ...(from ? { tooltipText: from } : {}) }];
  const sources = [plan.base == null ? "" : `${plan.baseLabel} ${baseText}`, from, ...plan.parts.map(partText)].filter(Boolean).join(" · ");
  const holdLine = plan.holder ? loc("holder.held", { name: plan.holder.name }) : holderLine(held, entry);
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
    subtitle: outsider ? loc("card.freer", { freer: ChatMessage.getSpeaker({ actor: speaker }).alias ?? speaker.name, held: heldName }) : `${speaker.name} · ${holdLine}`,
    sections: [{ rows: [...base, ...plan.parts.map(part), verdict] }],
    ...(plan.pending.length ? { footnote: loc("card.pendingNote") } : {}),
    ...(note || plan.note || unwritten ? { lines: [plan.note, note, unwritten].filter(Boolean) } : {}),
    labels: { name: loc("card.colPart"), total: loc("card.colFigure"), target: loc("card.colNeeds"), result: loc("card.colResult") },
  });
  const data = { content, speaker: ChatMessage.getSpeaker({ actor: speaker }), ...(rolled ? { rolls: [rolled] } : {}) };
  await postInChatMode(data, mode);
}

/**
 * Slip free: core's Paralysis save with the plan's figure held on what it rolls
 * against, so core's dialog and card carry it. The verdict is the natural die's, else
 * the total against the target the plan names; a cancelled dialog is no attempt.
 *
 * @returns {Promise<{total: number, target: number|null, face: number|null, success: boolean|null, rolled: object}|null>}
 */
async function throwSlip(actor, plan, event) {
  const cell = actor.system?.saves?.[SAVE];
  const rolled = await withShift(cell, "value", -plan.shift, () => actor.rollSave(SAVE, { event }));
  if (!rolled) return null;
  const { natural, success, decided } = readSave(rolled, plan.target);
  return { total: numOrNull(rolled.total), target: plan.target, face: natural, success, rolled: null, note: decided };
}

/**
 * Break free: the Dungeonbashing figure the party check resolves, lowered by the
 * plan's parts, or a target the Judge types where the creature has none. The one
 * window also takes the Judge's modifier, which the plan then carries as its own
 * part (`breakParts` `judge`). An automatic throw succeeds without a die.
 */
async function throwBreak(actor, entry, plan, event) {
  await warmBorrowedClasses(actor);
  const check = resolveCheck(actor, PARTY_CHECKS.dungeonbashing, { auto: true });
  if (check?.auto) return { total: null, target: null, face: null, success: true, rolled: null };
  let figure = check && !check.missing ? numOrNull(check.target) : null;
  let proficient = Boolean(check?.proficient);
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
  // The typed modifier is in the plan already (`judge`), which lowers the target.
  const { roll, natural, total } = await rollThrow({ parts: [numOrNull(check?.bonus) ?? 0], asked: null });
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
 * dice and rounds) is typed in the same window, and the Armor Class is handed
 * back as `typed` for the Judge's client to take where it has none imported (the
 * fire's figures are never sent: a burn from outside needs them imported,
 * `pressEscape`). `attacker` is whoever
 * makes the attack: the held creature, or another creature freeing it.
 *
 * `outside` is set for another creature's press (`{held}`, the held creature's
 * name) and bars that attack by the freer's conditions: a cut is melee, a burn is
 * the kind picked, a missile burn is not offered a Player's seat where the
 * conditions rule it out, and the bar of the kind the throw is made with is
 * checked before the die: a Player's seat is refused with a notice and nothing
 * is rolled, a Judge's press goes ahead and its card carries the bar as a line
 * (the returned `note`).
 */
async function throwAttack(attacker, entry, plan, event, outside = null) {
  const burn = plan.kind === "burn";
  const figures = escapeFigures();
  const weapons = weaponsOf(attacker);
  const options = [
    ...weapons.map((/** @type {{id: string, uuid: string, name: string, system?: {damage?: {base?: string}}}} */ item) => ({ value: item.id, uuid: item.uuid, label: !burn && cutsWeb(item.system?.damage?.base) ? loc("dialog.qualifies", { name: referredName(item) }) : referredName(item) })),
    { value: "", label: loc("dialog.none") },
  ];
  const ask = [];
  if (burn) {
    const kinds = [{ value: "melee", label: loc("dialog.melee") }, { value: "missile", label: loc("dialog.missile") }]
      .filter((kind) => !outside || kind.value === "melee" || freerBar(attacker, kind.value, game.user?.isGM === true).severity !== "block");
    ask.push({ name: "attackKind", label: loc("dialog.attackKind"), kind: "select", value: "melee", options: kinds });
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
  const item = attacker.items.get(picked || "") ?? null;
  const ac = plan.ac ?? typedInt(asked.fields.ac);
  const damage = burn ? figures.web.burnDamage ?? String(asked.fields.fireDamage ?? "").trim().toLowerCase() : null;
  const rounds = burn ? figures.web.burnRounds ?? typedInt(asked.fields.fireRounds) : null;
  if (ac == null || (burn && (!/^\d+d\d+$/.test(damage) || rounds == null || rounds < 1))) {
    warn("figure");
    return null;
  }
  const typedFigures = {};
  if (plan.ac == null) {
    typedFigures.ac = ac;
    plan.ac = ac;
    plan.typed = true;
    plan.pending = [];
    plan.parts[0] = { ...plan.parts[0], label: loc("part.acTyped"), pending: false, valueText: String(ac), value: ac };
  }
  if (burn && figures.web.burnDamage == null) typedFigures.fireDamage = damage;
  if (burn && figures.web.burnRounds == null) typedFigures.fireRounds = rounds;
  const type = attackTypeOfRow(item, burn && asked.fields.attackKind === "missile" ? "missile" : "melee");
  let barNote = "";
  if (outside) {
    const bar = freerBar(attacker, type, game.user?.isGM === true);
    if (bar.severity === "block") {
      tellBar(attacker, outside.held, bar);
      return null;
    }
    if (bar.severity === "warn") barNote = barLine(attacker, type, bar);
  }
  const rows = (item ? await weaponThrowRowsOf(attacker, item, type) : await attackThrowRowsOf(attacker, type)) ?? [];
  const made = modifiedFormula(attackDie(), rows);
  const judge = asked.bonus;
  const sheet = numOrNull(attacker.system?.attack?.throw);
  const target = sheet == null ? null : sheet + ac;
  const { roll, natural, total } = await rollThrow({ formula: made.formula, asked: judge ? { value: judge, label: situationalLabel() } : null, data: attacker.getRollData?.() ?? {} });
  const success = target == null ? null : attackHits({ natural, total, target });
  const bonus = made.modifiers.reduce((sum, m) => sum + (Number(m.value) || 0), 0);
  const who = item ? loc("part.attackWith", { weapon: referredName(item) }) : loc("part.attackBare");
  const listed = made.modifiers.map((m) => `${m.label} ${m.value}`).join(" · ");
  plan.parts.unshift({ key: "attack", label: who, cite: listed, pending: false, held: false, valueText: signed(bonus), value: bonus });
  if (judge) plan.parts.splice(1, 0, { key: "judge", label: loc("part.judge"), cite: "", pending: false, held: false, valueText: signed(judge), value: judge });
  if (sheet != null) {
    plan.base = sheet;
    plan.baseText = String(sheet);
    plan.baseLabel = loc("part.sheetAttack");
  }
  if (!burn && !cutsWeb(item?.system?.damage?.base)) plan.note = loc("card.weaponWarn", { weapon: referredName(item) || loc("card.ownAttack"), page: page("web") });
  return { total, target, face: natural, success, rolled: roll, mode: asked.messageMode, fire: burn ? { damage, rounds } : null, typed: typedFigures, kind: type, note: barNote };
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

/** The ways out of a web another creature may press: an attack on it. */
const FREE_OPTIONS = Object.freeze(["cut", "burn"]);

/** The registered name of the Judge-side handler that writes a web another creature cut or burnt. */
export const FREE_HANDLER = "equipmentEscapeFree";

/** The reasons a relayed write is refused or fails; the ones the card says in a line of their own are `card.*` keys (`unwrittenLine`), the rest `why.*`. */
const WHY = Object.freeze(["noGm", "relay", "gone", "notOwner", "barred", "verdict", "fire", "inFlight"]);

/**
 * The card's line for a write that did not land, or "" for one that did. A web
 * that was gone or under another press, and a write the Judge's client refused
 * on purpose (`REFUSED`), have changed nothing and leave nothing for the Judge
 * to apply; a write that failed names why and says the Judge applies it.
 *
 * @param {{ok: boolean, reason?: string}} wrote
 */
function unwrittenLine(wrote) {
  if (wrote.ok) return "";
  if (wrote.reason === "gone" || wrote.reason === "inFlight") return loc(`card.${wrote.reason}`);
  if (REFUSED.includes(wrote.reason)) return loc("card.refused", { why: loc(`why.${wrote.reason}`) });
  return loc("card.notWritten", { why: loc(`why.${wrote.reason}`) });
}

/** The reasons the relay refuses a write on purpose: the request is not the Judge's to apply by hand. */
const REFUSED = Object.freeze(["barred", "notOwner", "verdict"]);

/** How long the freer's seat waits for the Judge's client to answer a relayed write, in milliseconds. */
const RELAY_TIMEOUT_MS = 30_000;

/**
 * Ask the Judge's client to write what a freer's throw did to a web it does not
 * own: only a hit changes anything. A throw in the handler, a Judge who leaves
 * and a Judge who cannot be queried answer a refusal, never a rejection, and
 * so does a Judge's window that stays silent for `RELAY_TIMEOUT_MS`. A window
 * that answers after that has still written, which `writeFresh` makes safe (it
 * finds the web changed and writes nothing twice); the card's line then says the
 * Judge's client did not answer (`sockets.mjs`, `ask`).
 *
 * @returns {Promise<{ok: boolean, reason?: string, ignited?: boolean}>}
 */
async function relayFree({ token, freer, effectId, option, thrown }) {
  // Only an Armor Class is typed through the relay: a burn needs the imported fire (`pressEscape`).
  const typed = thrown.typed?.ac == null ? {} : { ac: thrown.typed.ac };
  const payload = { tokenUuid: token.uuid, freerUuid: freer.uuid, effectId, option, kind: thrown.kind, natural: thrown.face, total: thrown.total, success: thrown.success, typed };
  if (!game.users?.activeGM) return { ok: false, reason: "noGm" };
  try {
    const answer = (await executeAsUser(FREE_HANDLER, game.users.activeGM.id, payload, { timeout: RELAY_TIMEOUT_MS })) ?? { ok: false, reason: "relay" };
    if (answer.ok) return { ok: true, ignited: answer.ignited };
    return { ok: false, reason: WHY.includes(answer.reason) ? answer.reason : "relay" };
  } catch (error) {
    console.error(`${MODULE_ID} | a web another creature freed could not be written`, error);
    return { ok: false, reason: "relay" };
  }
}

/**
 * Press one way out of one cause: roll it, write what a made throw or a missed
 * one does to the held creature, and post the card. Refused with a notice, and
 * nothing rolled, for a user who does not own the attacker, for a cause that
 * is gone and, on a Player's seat, for an outside freer whose conditions rule its
 * attack out (`throwAttack`; a Judge's seat's card names the bar and the press
 * goes ahead). What a throw writes is read against the web as it stands after the
 * dialog (`writeFresh`): a web gone or already alight by then answers `card.gone`.
 *
 * A `freer` is another creature cutting or burning a web of this one: the throw
 * is its own, built from its data, and only a web's Cut and Burn are offered.
 * Where the user owns the held creature the write is made here; otherwise the
 * Judge's client makes it (`freeWebRelay`), and with no Judge connected nothing
 * is rolled. A miss from outside writes nothing. A burn the Judge's client would
 * write needs the fire's figures imported: it never takes ones the presser typed,
 * so with none imported the press is refused before the roll.
 *
 * @param {Actor} held the held creature
 * @param {{effectId: string, condition: string, option: string}} press
 * @param {{event?: Event, freer?: Actor|null, token?: TokenDocument|null}} [o] `token` is the held creature's token, whose own name the card and notices use
 * @returns {Promise<boolean>} whether a throw was made
 */
export async function pressEscape(held, { effectId, condition, option }, { event, freer = null, token = null } = {}) {
  const outsider = freer && freer.uuid !== held?.uuid ? freer : null;
  const attacker = outsider ?? held;
  if (!attacker?.isOwner) {
    warn("notOwner", { name: attacker?.name ?? "" });
    return false;
  }
  if (outsider && (!token || condition !== "webbed" || !FREE_OPTIONS.includes(option))) return false;
  return (await throwEscape(held, { effectId, condition, option }, { event, outsider, attacker, token })) ?? false;
}

/**
 * The rest of `pressEscape`, once the press is the user's to make: an entry of
 * the escape set, since the plan, the bar and the throw read the escape figures,
 * the conditions' rows, the size step and the Dungeonbashing figure. A press
 * whose tables did not load says so once and answers nothing.
 */
const throwEscape = equipmentSets.escape.command(async (held, { effectId, condition, option }, { event, outsider, attacker, token }) => {
  const heldName = token?.name ?? held?.name ?? "";
  const entry = escapeEntries(held).find((e) => e.id === effectId && e.condition === condition);
  const effect = held.effects.get(effectId);
  if (!entry || !effect || !entry.options.includes(option)) {
    warn("gone", { name: heldName });
    return false;
  }
  // Cutting a web is a melee attack, so a freer a Player's seat may not attack with at all is refused here, before any window, roll or relay; a burn's own kind is read once it is picked (`throwAttack`).
  if (outsider) {
    const bar = freerBar(outsider, "melee", game.user?.isGM === true);
    if (bar.severity === "block") {
      tellBar(outsider, heldName, bar);
      return false;
    }
  }
  const relayed = Boolean(outsider) && !held.isOwner;
  if (relayed && !gmReachable()) return false;
  if (relayed && option === "burn") {
    const fire = escapeFigures().web;
    if (fire.burnDamage == null || fire.burnRounds == null) {
      warn("burnRelay", { name: heldName });
      return false;
    }
  }
  await proficiencyTermsReady();
  const plan = escapePlan(held, entry, option);
  const thrown = plan.kind === "slip" ? await throwSlip(held, plan, event)
    : plan.kind === "break" ? await throwBreak(held, entry, plan, event)
      : plan.kind === "cutFree" ? await throwCutFree(held, entry, plan, event)
        : await throwAttack(attacker, entry, plan, event, outsider ? { held: heldName } : null);
  if (!thrown) return false;
  const outcome = thrown.success === null ? { ends: false, adds: [], ignites: false } : escapeOutcome({ condition, option, success: thrown.success });
  let wrote = { ok: true, ignited: null };
  if (!relayed) {
    // The dialog and the die took time: the web is read again at the write, under the web's own hold, never taken from before them.
    if (outcome.ends || outcome.ignites || outcome.adds.length || thrown.cutFree) {
      wrote = await holdOnce(freeing, effect.uuid, { ok: false, reason: "inFlight" }, async () => {
        try {
          return await writeFresh(held, { effectId, condition, option, outcome, thrown });
        } catch (error) {
          console.error("acks-extras | an escape's outcome could not be written", error);
          return { ok: false, reason: "write" };
        }
      });
    }
  } else if (outcome.ends || outcome.ignites) {
    wrote = await relayFree({ token, freer: outsider, effectId, option, thrown });
  }
  if (wrote.ok && outcome.ignites && wrote.ignited === false) warn("noClock");
  await postCard(entry, plan, { ...thrown, outcome, speaker: attacker, held, heldName, outsider, unwritten: unwrittenLine(wrote) });
  return true;
});

/**
 * Press the escape a roll id names (`escapeRollId`); false where it names none.
 *
 * @param {Actor} actor
 * @param {string} rest `<effectId>:<condition>:<option>`, with or without the leading `esc:`
 */
export async function rollEscapeId(actor, rest, { event } = {}) {
  const [effectId, condition, option] = String(rest).replace(new RegExp(`^${ESCAPE_ROLL}:`), "").split(":", 3);
  if (!effectId || !ESCAPE_CONDITIONS.includes(condition) || !escapeOptions(condition).includes(option)) return false;
  return pressEscape(actor, { effectId, condition, option }, { event });
}

/* -------------------------------------------- */
/*  Freeing another creature's web                */
/* -------------------------------------------- */

/** The prefix of a free press's roll id. */
const FREE_ROLL = "free";

/** The webs of a creature a freer may press, each with the ways out the freer is offered: its entry as `escapeEntries` reads it, `options` cut to Cut and Burn. */
const freeWebs = (held) => escapeEntries(held)
  .filter((entry) => entry.condition === "webbed")
  .map((entry) => ({ ...entry, options: entry.options.filter((option) => FREE_OPTIONS.includes(option)) }))
  .filter((entry) => entry.options.length);

/**
 * The creatures this user targets that hold a web the freer could cut or burn:
 * each target's token document, its actor and its webs. The freer's own token is
 * no target of its own press (compared by actor uuid).
 *
 * @param {Actor} freer
 * @param {Iterable<Token>} [tokens] the user's targets
 * @returns {Array<{token: TokenDocument, held: Actor, webs: object[]}>}
 */
export function freeTargets(freer, tokens = game.user?.targets ?? []) {
  const found = [];
  for (const placed of tokens) {
    const token = placed?.document ?? placed;
    const held = token?.actor ?? placed?.actor;
    if (!held || held.uuid === freer?.uuid) continue;
    const webs = freeWebs(held);
    if (webs.length) found.push({ token, held, webs });
  }
  return found;
}

/**
 * The menu items of the Free chip, built from the targets as they stand: one per
 * web and way out, each naming the targeted token (its own name, which a
 * disguise writes; never the actor's). The roll id is `free:<tokenUuid>:<effectId>:<option>`.
 *
 * @param {Actor} freer
 */
export function freeMenuItems(freer) {
  if (!freer?.isOwner) return [];
  return freeTargets(freer).flatMap(({ token, held, webs }) => webs.flatMap((entry) => entry.options.map((option) => {
    const plan = escapePlan(held, entry, option);
    return {
      kind: "free",
      id: `${FREE_ROLL}:${token.uuid}:${entry.id}:${option}`,
      icon: ESCAPE_ICON,
      label: loc("free.row", { option: optionName(plan.kind), cause: entry.name, held: token.name }),
      value: figureText(plan),
      tip: pressTip(plan),
    };
  })));
}

/**
 * Press the free a roll id names (`freeMenuItems`): resolve the token and its
 * creature, and press that web's way out for `freer`. False for an id that
 * names none, or a token whose creature is gone.
 *
 * @param {Actor} freer
 * @param {string} rest `<tokenUuid>:<effectId>:<option>`, with or without the leading `free:`; a token's uuid holds no colon
 */
export async function rollFreeId(freer, rest, { event } = {}) {
  const [tokenUuid, effectId, option] = String(rest).replace(new RegExp(`^${FREE_ROLL}:`), "").split(":", 3);
  if (!tokenUuid || !effectId || !FREE_OPTIONS.includes(option)) return false;
  const token = docOf(tokenUuid);
  const held = token?.documentName === "Token" ? token.actor : null;
  if (!held) {
    const name = token?.name ?? "";
    if (name) warn("gone", { name });
    else warn("goneUnnamed");
    return false;
  }
  return pressEscape(held, { effectId, condition: "webbed", option }, { event, freer, token });
}

/**
 * The Free chip, or null: shown to a seat that owns the freer while a
 * token it targets holds a web it could cut or burn. One object serves a frame
 * sheet's "In reach of" strip (`action`, opened by `freeMenuAction`) and the Follower Card's
 * (`id`, `menu`, `onPick`).
 *
 * @param {Actor} freer
 */
export function freeChip(freer) {
  if (!freer?.isOwner) return null;
  const targets = freeTargets(freer);
  if (!targets.length) return null;
  return {
    id: "free",
    action: "freeMenu",
    icon: ESCAPE_ICON,
    label: loc("free.chip"),
    title: loc("free.chipTip", { names: targets.map(({ token }) => token.name).join(", "), page: page("web") }),
    tone: "gold",
    menu: () => freeMenuOf(freer),
    onPick: (pick, event) => rollFreeId(freer, pick.id, { event }),
  };
}

/** The Free chip's menu: an entry of the escape set, since each item names the figure of its throw. */
const freeMenuOf = equipmentSets.escape.command(async (freer) => {
  const items = freeMenuItems(freer);
  if (!items.length) ui.notifications?.info(loc("free.none"));
  return items;
}, { refuse: refuseItems });

/**
 * The `freeMenu` action of a frame sheet's band chip, bound with `this` as the
 * sheet. The menu is built at the click, from the targets as they stand, and
 * hangs under the chip from the window (the header clips what overflows it). A
 * render that re-runs the action to keep an open menu passes no event, and
 * says nothing when no web is left to free. It enters the escape set, since
 * each item names the figure of its throw.
 */
export function freeMenuAction(event, target) {
  return openFreeMenu.call(this, event, target);
}

/** The body of `freeMenuAction`, an entry of the escape set. */
const openFreeMenu = equipmentSets.escape.command(async function openFreeMenu(event, target) {
  const items = freeMenuItems(this.actor);
  if (!items.length) {
    if (event) ui.notifications?.info(loc("free.none"));
    return;
  }
  this._frameMenu(target, items, (pick, ev) => rollFreeId(this.actor, pick.id, { event: ev ?? event }), { placement: "under", host: this.element });
});

/**
 * The refusal, or the outcome to write, for a relayed free: pure, on the
 * request and the Judge's own facts about it (`freeWebRelay` gathers them), as
 * `checkApplyRequest` is for a cast. The sender's word is only the dice and an
 * Armor Class a world with no import lacks; everything else is read again here,
 * the fire's figures included: a typed one is never taken, since it would be
 * written on a creature the sender does not own.
 *
 * @param {{requestUserId?: string|null, option: string, natural: number, total: number, success: boolean, typed?: {ac?: number}}} req
 * @param {{ownsFreer: boolean, held: object|null, freer: object|null, offered: boolean, onScene: boolean, hidden?: boolean, bar?: {severity: "block"|"warn"|null}, ac: number|null, sheet: number|null, fire: {damage: string|null, rounds: number|null}, exploding?: boolean}} world `onScene` is the held creature's token standing on the scene the sender views (the only scene the sender's targets come from), true for a Judge's own press; `hidden` is the held creature's token being hidden from the sender, who is no Judge; `bar` is the freer's conditions' verdict on the attack, read for the sender's seat, and a `block` is refused
 * @returns {{refused: string}|{outcome: object, fire: {damage: string, rounds: number}|null}}
 */
export function checkFreeRequest(req, world) {
  if (req.requestUserId && !world.ownsFreer) return { refused: "notOwner" };
  if (!world.held || !world.freer || world.held.uuid === world.freer.uuid || !world.offered || !FREE_OPTIONS.includes(req.option)) return { refused: "gone" };
  if (world.hidden || !world.onScene) return { refused: "gone" };
  if (world.bar?.severity === "block") return { refused: "barred" };
  const whole = (n) => typeof n === "number" && Number.isInteger(n);
  if (!whole(req.natural) || req.natural < 1 || req.natural > 20 || !Number.isFinite(req.total) || typeof req.success !== "boolean") return { refused: "verdict" };
  const ac = world.ac ?? (whole(req.typed?.ac) ? req.typed.ac : null);
  if (ac == null || !whole(world.sheet) || attackHits({ natural: req.natural, total: req.total, target: world.sheet + ac, exploding: world.exploding }) !== req.success) return { refused: "verdict" };
  let fire = null;
  if (req.option === "burn" && req.success) {
    const { damage, rounds } = world.fire;
    if (!/^\d+d\d+$/.test(damage ?? "") || !whole(rounds) || rounds < 1) return { refused: "fire" };
    fire = { damage, rounds };
  }
  return { outcome: escapeOutcome({ condition: "webbed", option: req.option, success: req.success }), fire };
}

/** The webs under a relayed write, by the web effect's uuid (two tokens of one linked creature share it): a second free of one web answers `inFlight`. */
const freeing = new Set();

/**
 * The Judge's client's half of a web freed from outside: re-read the held
 * creature, the freer and the web from this world, check the request
 * (`checkFreeRequest`: the sender owns the freer, the web is still there and
 * the way out still offered, the token is on the scene the sender views and is not hidden from a Player, the freer's
 * conditions do not bar a Player's attack, the verdict is the one the figures give), then write the outcome
 * against the web as it stands at the write (`writeFresh`). Answers
 * `{ok, reason?, ignited?}`; two freers of one web make one write. It acts only
 * on a Judge's client: a query aimed at any other seat answers a refusal and does nothing.
 *
 * @param {object} payload `{requestUserId, tokenUuid, freerUuid, effectId, option, kind, natural, total, success, typed}`
 */
export function freeWebRelay(payload = {}) {
  if (!game.user?.isGM) return Promise.resolve({ ok: false, reason: "relay" });
  return writeFreedWeb(payload);
}

/** The write of `freeWebRelay`, once the seat is a Judge's: an entry of the escape set, since the verdict reads the web's printed figures. A write whose tables did not load answers the refusal a failed relay does and changes nothing. */
const writeFreedWeb = equipmentSets.escape.command(async (payload) => {
  const token = typeof payload.tokenUuid === "string" ? await fromUuid(payload.tokenUuid).catch(() => null) : null;
  const held = token?.documentName === "Token" ? token.actor : null;
  const web = held?.effects.get(payload.effectId);
  return holdOnce(freeing, web?.uuid ?? `${payload.tokenUuid}:${payload.effectId}`, { ok: false, reason: "inFlight" }, async () => {
    const freer = await actorAt(payload.freerUuid);
    const entry = held ? freeWebs(held).find((e) => e.id === payload.effectId) : null;
    const figures = escapeFigures();
    const verdict = checkFreeRequest(payload, {
      ownsFreer: Boolean(freer) && senderOwns(payload.requestUserId, freer),
      held,
      freer,
      offered: Boolean(entry?.options.includes(payload.option)),
      // A Player's targets are on the scene that Player views; a Judge's own press names any token.
      // A sender whose viewed scene this client has not heard yet (a Judge's reload) is not refused for it.
      onScene: !payload.requestUserId || ((viewed) => !viewed || token?.parent?.id === viewed)(game.users.get(payload.requestUserId)?.viewedScene),
      hidden: Boolean(token?.hidden) && !requesterOf(payload.requestUserId)?.isGM,
      // The sender's own seat decides block or warn, never this client's: a Player's request is refused here as it is where it was made. A cut is melee; a burn names its kind, and an unnamed or unknown one is judged as melee, the kind every press shares.
      bar: freer ? attackBarVerdict(freer, { kind: payload.option === "burn" && ATTACK_KINDS.includes(payload.kind) ? payload.kind : "melee", isGM: requesterOf(payload.requestUserId)?.isGM === true }) : null,
      ac: figures.web[payload.option === "burn" ? "burnAc" : "cutAc"],
      sheet: numOrNull(freer?.system?.attack?.throw),
      fire: { damage: figures.web.burnDamage, rounds: figures.web.burnRounds },
      exploding: explodesTwenties(),
    });
    if (verdict.refused) return { ok: false, reason: verdict.refused };
    return writeFresh(held, { effectId: payload.effectId, condition: "webbed", option: payload.option, outcome: verdict.outcome, thrown: { fire: verdict.fire } });
  });
}, { refuse: refuseRelay });

/**
 * Redraw the part of every open window that carries the Free chip (the
 * character sheet, the monster sheet and the Follower Card: frame windows on an
 * actor this user owns) when what the chip depends on changes: the user's
 * targets, or a web on a creature they target. A key of the targeted creatures
 * that hold a web is kept, and the parts are drawn again only when it changes.
 */
function installFreeChips() {
  const held = () => (game.user?.targets ?? []);
  const keyOf = () => [...new Set([...held()].map((t) => t.actor ?? t.document?.actor).filter((a) => a && freeWebs(a).length).map((a) => a.uuid))].sort().join("|");
  let last = keyOf();
  let timer = null;
  const settle = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      const key = keyOf();
      if (key === last) return;
      last = key;
      for (const app of [...foundry.applications.instances.values()]) {
        if (!app?.rendered || !app.options?.classes?.includes(FRAME_CLASS) || !app.actor?.isOwner || !app.constructor?.PARTS?.band) continue;
        // The Follower Card binds its card's inputs on every render, so it is drawn whole; a frame sheet draws only the tab the chip stands on (`REACH_PART`).
        const options = app.constructor.PARTS.card ? {} : { parts: [app.constructor.REACH_PART] };
        Promise.resolve(app.render(options)).catch((error) => console.error(`${MODULE_ID} | the Free chip could not be redrawn`, error));
      }
    }, FREE_SETTLE_MS);
  };
  Hooks.on("targetToken", (user) => {
    if (user?.id === game.user?.id) settle();
  });
  const onWeb = (effect, changes) => {
    const actor = effect?.parent?.documentName === "Actor" ? effect.parent : null;
    if (!actor || !(isWeb(effect) || (changes && ("statuses" in changes || "disabled" in changes)))) return;
    if ([...held()].some((t) => (t.actor ?? t.document?.actor)?.uuid === actor.uuid)) settle();
  };
  Hooks.on("createActiveEffect", (effect) => onWeb(effect));
  Hooks.on("updateActiveEffect", (effect, changes) => onWeb(effect, changes));
  Hooks.on("deleteActiveEffect", (effect) => onWeb(effect));
}

/** How long a change of target or web settles before the bands are drawn again: a click on another token releases the first and sets the second in turn (`lib/attack-retarget.mjs`). */
const FREE_SETTLE_MS = 80;

/* -------------------------------------------- */
/*  The webs' own Grabbed and the fire's end      */
/* -------------------------------------------- */

const lanes = keyedLanes();

/** Whether an effect is a web's cause. */
const isWeb = (effect) => new Set(effect?.statuses).has("webbed");

/**
 * Bring a creature's webs and what hangs on them into step: the fire records
 * whose web is gone go, a Grabbed of the webs is added when a web gained brings
 * the count to the printed one (`websForGrabbed`) and dropped when the webs fall
 * below it, and the Helpless a failed slip left goes with the last web. Written
 * by the client that changed the webs (the Judge's, for a web a freer cut), on
 * that creature only, one change at a time for each creature. Everything but
 * the Grabbed's own count is decided from the effects alone, so the tables load
 * (`moveGrabbed`) only where a Grabbed could be added (a web gained, none made
 * yet) or dropped (one made).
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
      const fromWebs = effects.filter((e) => e.flags?.[MODULE_ID]?.[ESCAPE_FLAG]?.fromWebs);
      const marked = fromWebs.filter((e) => new Set(e.statuses).has("grabbed"));
      const helpless = fromWebs.filter((e) => new Set(e.statuses).has("helpless"));
      if (!webs.size && helpless.length) await actor.deleteEmbeddedDocuments("ActiveEffect", helpless.map((e) => e.id));
      if (marked.length || (gained && webs.size)) await moveGrabbed(actor, { webs: webs.size, marked, gained });
    } catch (error) {
      console.error(`${MODULE_ID} | the webs' Grabbed could not be kept in step on ${actor?.name}`, error);
    }
  });
}

/**
 * Add or drop the Grabbed the webs bring, by the printed count of webs
 * (`websForGrabbed`). An entry of the webs set; a pass whose tables did not load
 * changes nothing and the next change of a web decides again.
 */
const moveGrabbed = equipmentSets.webs.command(async (actor, { webs, marked, gained }) => {
  const move = websMove({ webs, threshold: websForGrabbed(), marked: marked.length, gained });
  if (move === "add") {
    const data = await statusEffectData("grabbed");
    await actor.createEmbeddedDocuments("ActiveEffect", [{ ...data, flags: { ...data.flags, [MODULE_ID]: { ...data.flags?.[MODULE_ID], [ESCAPE_FLAG]: { fromWebs: true } } } }]);
  } else if (move === "drop") {
    await actor.deleteEmbeddedDocuments("ActiveEffect", marked.map((e) => e.id));
  }
}, { refuse: refuseQuiet });

/** The Follower Card's Escape chip's menu, with each throw's figure: an entry of the escape set. */
export const escapeMenuOf = equipmentSets.escape.command(async (actor, o = {}) => {
  return escapeMenuItems(actor, { ...o, figures: true });
}, { refuse: refuseItems });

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
  registerHandler(FREE_HANDLER, freeWebRelay);
  installFreeChips();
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
    if (fight?.started) void web.update({ [flagPath("burnsOut")]: { combatId: fight.id, round: fight.round } }).catch((error) => console.error(`${MODULE_ID} | a burning web on ${actor.name} could not be marked`, error));
    else void burnOut(actor, web);
  });
  // The Follower Card window's Escape chip: one for every way out of every cause held, while any is.
  // The card re-renders with the creature's effects, so the chip comes and goes with the hold. The
  // Free chip beside it comes and goes with the targets (`installFreeChips` redraws it).
  Hooks.on(FOLLOWER_CARD_HOOK, (actor, ctx) => {
    if (!ctx.interactive || !actor) return;
    const free = freeChip(actor);
    if (free) ctx.bandChips.push(free);
    const entries = escapeEntries(actor);
    if (!actor.isOwner || !entries.flatMap((entry) => entry.options).length) return;
    const held = [...new Set(entries.map((e) => conditionName(e.condition)))].join(", ");
    ctx.bandChips.push({
      id: "escape",
      icon: ESCAPE_ICON,
      label: loc("button"),
      title: loc("buttonTip", { condition: held }),
      tone: "gold",
      menu: () => escapeMenuOf(actor),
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
const burnOut = (actor, web) => endCause(web, "webbed").catch((error) => console.error(`${MODULE_ID} | a burnt-out web could not be removed from ${actor.name}`, error));

/** End every web on the fight's combatants marked to burn out in it, where `due` passes the round it was marked with. */
function burnOutWebs(combat, due) {
  for (const actor of new Set(combat.combatants.map((c) => c.actor).filter(Boolean))) {
    for (const web of [...actor.effects]) {
      const mark = web.flags?.[MODULE_ID]?.[ESCAPE_FLAG]?.burnsOut;
      if (mark?.combatId === combat.id && isWeb(web) && due(mark.round)) void burnOut(actor, web);
    }
  }
}
