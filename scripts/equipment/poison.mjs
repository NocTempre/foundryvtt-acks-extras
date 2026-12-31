// @ts-check
/* global game, foundry */
/**
 * Poison in play: a dose given to the targeted creatures or put on a weapon,
 * the save card a poisoned attack posts, and what a failed save writes, each
 * effect due after its own onset (`lib/delayed-damage.mjs`) or written at once.
 *
 * A click posts the card with the item's figures; a right click opens them on a
 * board first. The card keeps the figures it was posted with, and the Judge may
 * change them there until the save is made.
 *
 * What a creature's attack or ability forces besides a poison (a grab, a gaze, a
 * breath, a dread: the item's `strike`) runs on the same card and board, with
 * its own save, damage type and words.
 */
import { MODULE_ID, LANG } from "./constants.mjs";
import { addSizePart } from "./maneuver-leaves.mjs";
import { installThrownBack, postThrownBack } from "./thrown-back.mjs";
import { setOffBy } from "./triggered-strikes.mjs";
import { gearFigures } from "./rules.mjs";
import { gearCite, gearRule, GEAR_TABLES } from "./gear-rules-figure.mjs";
import { RULEDATA_DOC } from "./overlays/scavenged.mjs";
import { classifyWeapon } from "./profiles.mjs";
import { launcherAmmoPattern, roundsOf, shotStack } from "./ammo.mjs";
import { daysApplied, defaultRoute, effectsLeft, effectsOn, isDealtRight, isSpared, isTooLarge, NO_SAVE, passShare, poisonUse, poisonedBy, readPoison, readStrike, ROUTES } from "./poison-logic.mjs";
import { poisonFieldsView, poisonOf, strikeOf } from "./item-sheet/poison-fields.mjs";
import { makeLoc, numOrNull } from "../lib/util.mjs";
import { signed } from "../lib/frame-model.mjs";
import { optTable, citeOf } from "../lib/tables.mjs";
import { secondsPerDay } from "../lib/world-time.mjs";
import { cookbookId } from "../lib/library.mjs";
import { divideStack, isNaturalAttack, referredName } from "../lib/item-model.mjs";
import { DAMAGE_TYPES, ITEM_TYPE } from "../lib/vocab.mjs";
import { conditionLabel } from "../lib/conditions.mjs";
import { naturalOf } from "../lib/throws.mjs";
import { askBoard, asksBoard, mayEditThrows } from "../lib/throw-dialog.mjs";
import { delayedDamageEffectData } from "../lib/delayed-damage.mjs";
import { lengthSeconds, rolledCount, timedConditionData } from "../lib/timed-condition.mjs";
import { actorDefenses, defenseFigures, defenseStage } from "../lib/defenses.mjs";
import { amountAfter, HP_MODE } from "../lib/hp-logic.mjs";
import { fightOf, hitDiceOrLevel, sizeRank } from "../lib/actor-read.mjs";
import { throwsAsDamage } from "../lib/dice-parts.mjs";
import { immunityRecordData } from "../lib/item-run-logic.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

/** @typedef {import("./poison-logic.mjs").Poison} Poison */
/** @typedef {import("./poison-logic.mjs").PoisonEffect} PoisonEffect */
/** @typedef {import("./poison-logic.mjs").Span} Span */
/** @typedef {import("../lib/card-area-logic.mjs").CardArea} CardArea */
/** @typedef {{uuid: string, name?: string|null, actor?: Actor.Implementation|null}} Subject */
/** @typedef {{poison: Poison, route: string, saveMod: number|null}} BoardAnswer */
/** @typedef {{poison: Poison, route: string, share?: number, source: string, cite: string, struckAt: number, made: string, saveMod?: number|null, strike?: boolean, dealt?: number|null, actorUuid?: string}} PoisonCard What a poison's card holds of its own, `dealt` what the blow behind it did. */

const loc = makeLoc(LANG);

/** The card kind of a poison's or a strike's save. */
export const POISON_KIND = "poison";

/** The proficiency whose holder never pricks a hand (RR p. 116), by its imported id. */
const TRAINED_ID = "def.prof.poisoning";

/** What a passed save leaves of the damage where it halves it. */

/**
 * The damage types a defense is read against.
 * @param {Poison} poison
 */
const typesOf = ({ type }) => (type ? [type] : []);

const TEMPLATE = `modules/${MODULE_ID}/templates/equipment/item-sheet/poison.hbs`;

/** The imported figures of a dose and a coat, or null. */
const useFigures = () => /** @type {Record<string, unknown>|null} */ (optTable(RULEDATA_DOC, "poisonUse") ?? null);

/** @param {{items: Iterable<Item.Implementation>}} actor */
const isTrained = (actor) => [...actor.items].some((item) => item.type === "ability" && cookbookId(item) === TRAINED_ID);

/**
 * The body an actor stands as: its own token, else its first on the scene, else itself.
 * @param {Actor.Implementation} actor
 * @returns {Subject}
 */
const bodyOf = (actor) => /** @type {Subject} */ (actor.token ?? actor.getActiveTokens(false, true)[0] ?? actor);

/**
 * A count or dice and its unit in words, one of a unit in the singular.
 * @param {string|number} count
 * @param {string} unit
 */
const countText = (count, unit) => `${count} ${loc(`poison.${String(count) === "1" ? "one" : "unit"}.${unit}`)}`;

/**
 * A length in words.
 * @param {Span|null} span
 */
function spanText(span) {
  if (!span) return loc("poison.blank");
  return span.unit === "instant" ? loc("poison.unit.instant") : countText(span.time || loc("poison.blank"), span.unit);
}

/**
 * What an effect does, in words: the damage by its type, or the condition.
 * @param {string} kind
 * @param {string} type
 */
function kindText(kind, type) {
  if (kind === "damage") {
    const { label = "" } = Object.entries(DAMAGE_TYPES).find(([key]) => key === type)?.[1] ?? {};
    return label ? loc("strike.damageOf", { type: label }) : loc("strike.effect.damage");
  }
  return kind === "dead" || kind === "regain" ? loc(`strike.effect.${kind}`) : conditionLabel(kind);
}

/**
 * An effect in words, with its own onset where it keeps one.
 * @param {PoisonEffect} effect
 * @param {number} share
 * @param {string} type
 */
function effectText(effect, share, type) {
  const amount = effect.kind === "damage" && share !== 1 ? `${effect.amount} × ${share}` : effect.amount;
  const what = [kindText(effect.kind, type), effect.unit ? countText(amount || loc("poison.blank"), effect.unit) : amount].filter(Boolean).join(" ");
  return effect.after ? loc("poison.card.own", { effect: what, after: spanText(effect.after) }) : what;
}

/**
 * What the two sizes put on a save that counts them (RR p. 303): nothing where
 * it does not, null where a size is not known, so the Judge calls the save.
 * @param {Poison} poison
 * @param {Subject} attacker
 * @param {Subject|undefined} subject
 * @returns {{mod: number|null}}
 */
function sizeMod({ sized }, attacker, subject) {
  if (!sized) return { mod: 0 };
  if (!attacker.actor || !subject?.actor) return { mod: null };
  /** @type {import("./maneuver-leaves.mjs").SaveMods} */
  const mods = { targetSaveMod: 0, saveParts: [] };
  return { mod: addSizePart(mods, { actor: attacker.actor, target: subject.actor, maneuver: {} }) ? mods.targetSaveMod : null };
}

/**
 * The parts a card's save modifier was made of, in words.
 * @param {{poison: Poison, strike: boolean, used: ReturnType<typeof poisonUse>, size: number|null}} from
 */
function madeText({ poison, strike, used, size }) {
  return [
    poison.saveMod === null ? "" : loc(strike ? "strike.card.printed" : "poison.card.printed", { mod: signed(poison.saveMod) }),
    used.bonus ? loc("poison.card.aged", { mod: signed(used.bonus), days: used.days ?? 0, cite: citeOf(RULEDATA_DOC, "poisonUse") ?? loc("poison.useCite") }) : "",
    used.agedBlank ? loc("poison.card.agedBlank", { days: used.days ?? 0 }) : "",
    size ? loc("strike.card.size", { mod: signed(size) }) : "",
    size === null ? loc("strike.card.sizeBlank") : "",
  ].filter(Boolean).join(" · ");
}

/**
 * The card of one use: whose save it is, and the figures it was made from.
 * @param {{poison: Poison, strike?: boolean, route?: string, item: object, speaker: Subject, subjects: Subject[], saveMod?: number|null, dealt?: number|null, area?: CardArea|null}} use
 */
function cardOfUse({ poison, strike = false, route = defaultRoute(poison), item, speaker, subjects, saveMod, dealt = null, area = null }) {
  const now = game.time.worldTime;
  const used = poisonUse(poison, { route, days: daysApplied(poison, now, secondsPerDay()), figures: useFigures() });
  const { mod: size } = sizeMod(poison, speaker, subjects[0]);
  const base = saveMod === undefined ? used.saveMod : saveMod;
  const made = madeText({ poison, strike, used, size });
  const source = poison.source || referredName(item);
  return {
    kind: POISON_KIND,
    itemUuid: String(Reflect.get(item, "uuid") ?? ""),
    title: strike ? source : loc("poison.card.title", { source }),
    subtitle: speaker.name ?? "",
    subjects: subjects.map((subject) => ({ key: subject.uuid, name: subject.name ?? "" })),
    // A size-adjusted save between sizes that are not known has no figure to throw against: the Judge calls it.
    saveName: size === null || poison.save === NO_SAVE ? "" : poison.save,
    saveMod: size ? (base ?? 0) + size : base,
    facts: { poison: { ...poison, effects: used.effects, appliedAt: null }, route: used.route, share: used.share, source, cite: poison.cite, struckAt: now, made, saveMagical: false, ...(strike ? { strike, dealt } : {}) },
    area,
    speakerActorUuid: speaker.uuid,
  };
}

/** @param {ReturnType<typeof cardOfUse>} card */
async function post(card) {
  const { postOutcomeCard } = await import("../lib/item-run.mjs");
  const done = /** @type {{ok?: boolean}|undefined} */ (await postOutcomeCard(card));
  if (!done?.ok) notifyGuidance("warn", loc("poison.notPosted"));
  return done?.ok === true;
}

/**
 * The override board over a poison's or a strike's figures.
 * @param {{title: string, poison: Poison, strike?: boolean, route: string, saveMod?: number|null, save?: ((said: BoardAnswer) => Promise<void>)|null}} opts
 * @returns {Promise<BoardAnswer|null>} null when the board was closed or saved
 */
async function askPoison({ title, poison, strike = false, route, saveMod = poison.saveMod, save = null }) {
  const view = poisonFieldsView({ ...poison, saveMod }, loc, { strike });
  const fields = await foundry.applications.handlebars.renderTemplate(TEMPLATE, { poison: view, path: "poison", editing: true });
  const esc = foundry.utils.escapeHTML;
  const routes = ROUTES.map((key) => `<option value="${key}"${key === route ? " selected" : ""}>${esc(loc(`poison.way.${key}`))}</option>`).join("");
  const way = strike ? "" : `<label>${esc(loc("poison.way.label"))} <select name="route">${routes}</select></label>`;
  return askBoard({
    title,
    content: `<p class="hint">${esc(loc(save ? "poison.boardHint" : "poison.boardHintOnce"))}</p>${way}${fields}`,
    read: (valueOf) => {
      /** @param {string} at */
      const span = (at) => ({ time: valueOf(`poison.${at}.time`), unit: valueOf(`poison.${at}.unit`) });
      const own = Object.fromEntries((strike ? ["save", "type", "pass", "sized", "from", "when", "within", "deepens", "spares", "smaller", "blunt", "flings", "follows"] : []).map((key) => [key, valueOf(`poison.${key}`)]));
      const said = (strike ? readStrike : readPoison)({
        ...poison, ...own, saveMod: valueOf("poison.saveMod"), injury: span("injury"), ...(strike ? { rest: span("rest") } : { ingestion: span("ingestion") }),
        effects: view.effects.map(({ index }) => ({ kind: valueOf(`poison.effects.${index}.kind`), amount: valueOf(`poison.effects.${index}.amount`), unit: valueOf(`poison.effects.${index}.unit`), after: span(`effects.${index}.after`) })),
      }) ?? poison;
      const chosen = valueOf("route");
      return { poison: said, route: typeof chosen === "string" ? chosen : route, saveMod: said.saveMod };
    },
    save,
  });
}

/**
 * One dose fewer.
 * @param {Item.Implementation} item
 */
async function spendDose(item) {
  const left = numOrNull(Reflect.get(item.system, "quantity"));
  if (item.type === ITEM_TYPE.item && left !== null && left > 0) await item.update(/** @type {Item.UpdateData} */ ({ "system.quantity": left - 1 }));
}

/**
 * Whether a dose is left to use, saying so where none is.
 * @param {Item.Implementation} item
 */
function hasDose(item) {
  const left = item.type === ITEM_TYPE.item ? numOrNull(Reflect.get(item.system, "quantity")) : null;
  if (left === null || left > 0) return true;
  notifyGuidance("warn", loc("poison.noDose", { name: referredName(item) }));
  return false;
}

/**
 * The board over an item's poison or strike, which can save its figures on the item. It
 * opens on the figures a coat's age leaves, so what it shows is what is thrown.
 * @param {Item.Implementation} item
 * @param {Poison} poison
 * @param {boolean} strike
 */
function askItem(item, poison, strike) {
  const opened = poisonUse(poison, { days: daysApplied(poison, game.time.worldTime, secondsPerDay()), figures: useFigures() });
  const save = async (/** @type {BoardAnswer} */ answer) => {
    // The age's own bonus is worked out at each use, so it is not saved into the printed figure.
    const typed = answer.saveMod === null ? null : answer.saveMod - opened.bonus;
    await item.setFlag(MODULE_ID, strike ? "strike" : "poison", { ...answer.poison, saveMod: answer.saveMod === opened.saveMod ? poison.saveMod : typed });
  };
  return askPoison({ title: strike ? referredName(item) : loc("poison.boardTitle", { name: referredName(item) }), poison, strike, route: opened.route, saveMod: opened.saveMod, save: item.isOwner ? save : null });
}

/**
 * Whether a target is too strong or too large for what an item forces.
 * @param {Poison} poison
 * @param {{actor: Actor.Implementation|null}} item its bearer
 * @param {Actor.Implementation|null|undefined} target
 */
export function isSafeFrom(poison, { actor }, target) {
  if (!actor || !target) return false;
  return isSpared(poison, numOrNull(hitDiceOrLevel(target)), numOrNull(hitDiceOrLevel(actor))) || isTooLarge(poison, sizeRank(target), sizeRank(actor));
}

/**
 * The targets a use asks, those it does not affect left out and named to the user.
 * @param {Poison} poison
 * @param {Item.Implementation} item
 * @param {Subject[]} targets
 */
function askedOf(poison, item, targets) {
  const safe = targets.filter(({ actor }) => isSafeFrom(poison, item, actor));
  if (safe.length > 0) notifyGuidance("info", loc("strike.spared", { names: safe.map(({ name }) => name ?? "").join(", "), source: poison.source || referredName(item) }));
  return targets.filter((target) => !safe.includes(target));
}

/**
 * Post the card of a use, or one for each target where the save counts sizes.
 * @param {{poison: Poison, strike: boolean, said?: BoardAnswer|null, item: Item.Implementation, targets: Subject[], area?: CardArea|null}} use
 */
export async function postUses({ poison, strike, said, item, targets: aimed, area = null }) {
  await gearFigures();
  const used = said?.poison ?? poison;
  const targets = askedOf(used, item, aimed);
  const [first] = targets;
  if (!first) return false;
  const { uuid, name } = item.actor ?? first.actor ?? first;
  const speaker = { uuid: uuid ?? first.uuid, name: name ?? "", actor: item.actor };
  for (const subjects of used.sized ? targets.map((target) => [target]) : [targets]) {
    if (!(await post(cardOfUse({ poison: used, strike, ...(said ? { route: said.route, saveMod: said.saveMod } : {}), item, speaker, subjects, area })))) return false;
  }
  return true;
}

/** The herb a lycanthrope flees (RR p. 143), by its name. */
const WOLFSBANE = /\bwolf(?:'s)?\s?bane\b/iu;

/**
 * What an item forces when it is used on a target: what its fields say, or for
 * wolfsbane with none the flight it is known for, on the imported save and
 * for the imported rounds; the Judge calls each while none is imported.
 * @param {unknown} thing an item
 * @returns {Poison|null}
 */
export function strikeUsed(thing) {
  const item = /** @type {Item.Implementation} */ (thing);
  const held = strikeOf(item);
  if (held || item.type !== ITEM_TYPE.item || poisonOf(item) || !WOLFSBANE.test(item.name)) return held;
  const { save, rounds } = gearRule("wolfsbane", item) ?? {};
  return readStrike({ save: save ?? "", effects: [{ kind: "frightened", ...(rounds ? { amount: String(rounds), unit: "round" } : {}) }], source: item.name, cite: gearCite(GEAR_TABLES.wolfsbane, item) ?? loc("wolfsbane.cite") });
}

/**
 * Use a poison, or with `strike` what the item forces, on the targeted
 * creatures: post the save card, and spend a dose. A right click opens the
 * figures first, to use once or to save on the item. A save that counts sizes
 * has a card for each target.
 * @param {Item.Implementation} item
 * @param {{event?: unknown, strike?: boolean}} [opts]
 * @returns {Promise<boolean>} whether a card was posted
 */
export async function applyPoison(item, { event = null, strike = false } = {}) {
  await gearFigures();
  const poison = strike ? strikeUsed(item) : poisonOf(item);
  if (!poison || (!strike && !hasDose(item))) return false;
  const own = poison.when === "own" && item.actor;
  const targets = own ? [bodyOf(own)] : Array.from(game.user.targets, (token) => ({ uuid: token.document.uuid ?? "", name: token.document.name, actor: token.actor }));
  const [first] = targets;
  const board = asksBoard(event) && mayEditThrows(game.user);
  const said = board ? await askItem(item, poison, strike) : null;
  if (board && !said) return false;
  if (!first) {
    notifyGuidance("warn", loc(strike ? "strike.noTarget" : "poison.noTarget"));
    return false;
  }
  if (!(await postUses({ poison, strike, said, item, targets }))) return false;
  if (!strike) await spendDose(item);
  return true;
}

/**
 * What a dose may go on among its bearer's things: a weapon in the hand, or
 * arrows and bolts (JJ p. 92).
 * @param {Item.Implementation} item
 */
const takesCoat = (item) => (item.type === ITEM_TYPE.weapon ? !isNaturalAttack(item) && !launcherAmmoPattern(item, classifyWeapon(item)) : item.type === ITEM_TYPE.item && !poisonOf(item) && /arrow|bolt|quarrel/iu.test(item.name));

/**
 * How many of a stack one dose treats, null where no figure is imported.
 * @param {{type: string, name: string}} item
 */
function treated(item) {
  if (item.type === ITEM_TYPE.weapon && !/dart/iu.test(item.name)) return 1;
  return numOrNull(useFigures()?.[item.type === ITEM_TYPE.weapon ? "darts" : "missiles"]);
}

/**
 * Put a dose on a weapon or on ammunition its bearer carries. A stack larger
 * than the count is divided, so the treated ones stand apart.
 * @param {Item.Implementation} item  the dose
 * @returns {Promise<boolean>}
 */
export async function coatWith(item) {
  await gearFigures();
  const poison = poisonOf(item);
  if (!poison || !hasDose(item)) return false;
  const choices = [...(item.actor?.items ?? [])].filter(takesCoat);
  if (choices.length === 0) {
    notifyGuidance("warn", loc("poison.nothingToCoat"));
    return false;
  }
  const esc = foundry.utils.escapeHTML;
  const options = choices.map((choice) => `<option value="${choice.id}" data-uuid="${choice.uuid}">${esc(`${referredName(choice)} (${roundsOf(choice)})`)}</option>`).join("");
  const figures = useFigures();
  const shown = (/** @type {unknown} */ figure) => String(numOrNull(figure) ?? loc("poison.blank"));
  const hint = figures ? loc("poison.coat.hint", { missiles: shown(figures["missiles"]), darts: shown(figures["darts"]), cite: citeOf(RULEDATA_DOC, "poisonUse") ?? loc("poison.doseCite") }) : loc("poison.coat.hintBlank");
  const answer = /** @type {{id: string, count: number|null}|null} */ (/** @type {unknown} */ (await foundry.applications.api.DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title: loc("poison.coat.title", { name: referredName(item) }), resizable: true },
    content: `<label>${esc(loc("poison.coat.on"))} <select name="id">${options}</select></label><label>${esc(loc("poison.coat.count"))} <input type="number" name="count" min="1" step="1"></label><p class="hint">${esc(hint)}</p>`,
    ok: {
      label: loc("poison.coat.do"),
      callback: (/** @type {Event} */ _event, /** @type {HTMLButtonElement} */ button) => {
        const fields = button.form?.elements;
        const count = numOrNull(Reflect.get(fields?.namedItem("count") ?? {}, "value"));
        return { id: String(Reflect.get(fields?.namedItem("id") ?? {}, "value") ?? ""), count };
      },
    },
    rejectClose: false,
  })));
  const chosen = choices.find((choice) => choice.id === answer?.id);
  if (!chosen) return false;
  const held = roundsOf(chosen);
  const count = Math.min(held, answer?.count ?? treated(chosen) ?? held);
  const coated = count < held ? await divideStack(/** @type {Item.Stored} */ (chosen), count) : chosen;
  if (!coated) return false;
  await coated.setFlag(MODULE_ID, "poison", { ...poison, source: poison.source || referredName(item), forage: null, appliedAt: game.time.worldTime });
  await spendDose(item);
  notifyGuidance("info", loc("poison.coat.done", { name: referredName(coated), source: poison.source || referredName(item) }));
  return true;
}

/**
 * Use what an ability forces, where it forces a save; a right click opens its board.
 * @param {unknown} held
 * @param {unknown} event
 * @returns {boolean} whether it does
 */
export function useStrike(held, event) {
  const item = /** @type {Item.Implementation} */ (held);
  if (item.type !== ITEM_TYPE.ability || !strikeOf(item)) return false;
  void applyPoison(item, { event, strike: true });
  return true;
}

/** @param {unknown} error */
const tellFailed = (error) => {
  console.error(`${MODULE_ID} | a poison's card could not be posted`, error);
};

/**
 * Whether a hit brings a strike on against the creature it struck.
 * @param {Poison} poison
 * @param {Actor.Implementation} actor its bearer
 * @param {Actor.Implementation|null} struck
 * @param {{damage?: {types?: string[]}|null}|undefined} result
 */
const isBroughtOn = (poison, actor, struck, result) => !isSafeFrom(poison, { actor }, struck) && isDealtRight(poison, result?.damage?.types ?? []);

/**
 * Post the strikes a hit sets off on the creature it struck.
 * @param {{actor: Actor.Implementation, item: Item.Implementation}} attack
 * @param {Subject|null} struck
 */
function postSetOff({ actor, item }, struck) {
  if (!struck?.uuid) return;
  const target = { uuid: struck.uuid, name: struck.name ?? "", actor: struck.actor ?? null };
  for (const each of setOffBy({ actor, item, targetUuid: target.uuid })) postUses({ ...each, strike: true, targets: [target] }).catch(tellFailed);
}

/**
 * Post the card of a creature a strike threw back, where it stands on the map.
 * @param {PoisonCard} card
 * @param {TokenDocument|null} token
 * @param {boolean} isFlung
 */
async function tellFlung({ dealt = null, source, actorUuid = "" }, token, isFlung) {
  if (token && isFlung) await postThrownBack({ feet: dealt, from: source, token, speakerUuid: actorUuid });
}

/**
 * Settle a resolved attack: post the save a poisoned weapon or the ammunition
 * it shot calls for, and those of the strikes its hits set off. Run before the shot is spent, since the spend can empty
 * the stack. An error is logged and never fails the attack.
 * @param {{actor: Actor.Implementation, item: Item.Implementation, ctx?: {target?: Subject|null}, outcome?: {attackRoll?: unknown, damageTotal?: number|null, resolution?: {isHit?: boolean}, result?: {target?: Subject|null, damage?: {types?: string[]}|null}}}} attack
 * @param {{send?: (card: ReturnType<typeof cardOfUse>) => Promise<unknown>}} [deps]
 */
export function settlePoison({ actor, item, ctx, outcome }, { send = post } = {}) {
  try {
    /** @type {unknown} */
    const shot = shotStack(actor, item, classifyWeapon(item));
    const carrier = /** @type {object} */ (shot ?? item);
    const attacker = { uuid: actor.uuid ?? "", name: actor.name, actor };
    const struck = outcome?.result?.target ?? ctx?.target ?? null;
    /** @type {{poison: Poison|null, item: object, strike?: boolean}[]} */
    const forced = [{ poison: poisonOf(carrier), item: carrier }, { poison: strikeOf(item), item, strike: true }];
    /** @type {ReturnType<typeof cardOfUse>[]} */
    const cards = [];
    const build = () => {
      for (const { poison, ...of } of forced) {
        const who = poisonedBy({ poison, isHit: outcome?.resolution?.isHit === true, natural: naturalOf(/** @type {Parameters<typeof naturalOf>[0]} */ (outcome?.attackRoll ?? null)), trained: isTrained(actor) });
        const target = who === "attacker" ? bodyOf(actor) : struck;
        if (!who || !poison || !target?.uuid) continue;
        const body = target.actor ?? /** @type {Subject|null} */ (foundry.utils.fromUuidSync(target.uuid))?.actor ?? null;
        if (of.strike && !isBroughtOn(poison, actor, body, outcome?.result)) continue;
        cards.push(cardOfUse({ ...of, poison, route: "injury", dealt: outcome?.damageTotal ?? null, speaker: attacker, subjects: [{ uuid: target.uuid, name: target.name ?? "", actor: body }] }));
      }
    };
    if (outcome?.resolution?.isHit === true) postSetOff({ actor, item }, struck);
    if (forced.every(({ poison }) => poison === null)) return;
    void gearFigures().then(async () => {
      build();
      for (const card of cards) await send(card);
    })
      .catch(tellFailed);
  } catch (error) {
    console.error(`${MODULE_ID} | a poisoned attack could not be read`, error);
  }
}

/**
 * The clock an onset runs on. Rounds in a fight count the bearer's own turns, to
 * the end of the round the last is in (JJ p. 92), its turn under way not counted: a record counts
 * only turns that begin after it is made. Anything else is on the world's clock.
 * @param {number} count
 * @param {string} unit
 * @param {TokenDocument|null} token
 * @param {number} from
 */
function clockOf(count, unit, token, from) {
  const fight = unit === "round" && token ? fightOf(token) : null;
  if (fight) return { combatId: fight.combat.id ?? "", combatantId: fight.combatant.id ?? "", edge: "round", count };
  const seconds = lengthSeconds(count, unit);
  return seconds === null ? null : { dueAt: from + seconds };
}

/**
 * Deal a poison's damage now, as the common press's `hp` and amount, or null where it is the Judge's.
 * @param {{formula: string, share: number, types: string[], actor: Actor.Implementation, token: TokenDocument|null}} hit
 */
async function dealNow({ formula, share, types, actor, token }) {
  const rolled = await rolledCount(formula);
  if (rolled === null) return null;
  const { applied } = amountAfter(rolled, { fraction: share, stages: [defenseStage(actorDefenses(actor), { types }, defenseFigures(actor))] });
  const { resolveTargets, adjustHp } = await import("../lib/hp.mjs");
  const [target, more] = resolveTargets(token ? { tokens: [token] } : { actors: [actor] });
  if (applied === null || !target || more || target.reason) return null;
  if (applied === 0) return { hp: [], amount: 0 };
  const [written] = await adjustHp([{ target, amount: applied, multiplier: 1 }], { mode: HP_MODE.damage });
  return written?.ok ? { hp: [{ uuid: target.key, amount: (written.before ?? 0) - (written.after ?? 0) }], amount: applied } : null;
}

/**
 * Give a creature hit points back, as the common press's `hp`, a heal below none so that an Undo takes it back.
 * @param {string} formula
 * @param {Actor.Implementation} actor
 * @param {TokenDocument|null} token
 */
async function healNow(formula, actor, token) {
  const amount = await rolledCount(formula);
  if (amount === null) return null;
  const { resolveTargets, adjustHp } = await import("../lib/hp.mjs");
  const [target, more] = resolveTargets(token ? { tokens: [token] } : { actors: [actor] });
  if (!target || more || target.reason) return null;
  const [written] = await adjustHp([{ target, amount }], { mode: HP_MODE.heal });
  return written?.ok ? { hp: [{ uuid: target.key, amount: (written.before ?? 0) - (written.after ?? 0) }], amount } : null;
}

/** What a card with a blank or refused figure answers: nothing written, the entry the Judge's. */
const NO_FIGURE = Object.freeze({ records: [], names: [], life: "raised", judge: true, why: "figure" });

/**
 * When each effect of a poison falls due, or null where a figure of it is blank or refused.
 * @param {{poison: Poison, onset: Span, token: TokenDocument|null, from: number}} dose
 */
async function planOf({ poison, onset, token, from }) {
  /** @type {{effect: PoisonEffect, clock: ReturnType<typeof clockOf>, when: string}[]} */
  const plan = [];
  for (const effect of poison.effects) {
    if (["damage", "regain"].includes(effect.kind) && !throwsAsDamage(effect.amount)) return null;
    const span = effect.after ?? onset;
    const count = span.unit === "instant" ? 0 : await rolledCount(span.time);
    if (count === null) return null;
    const later = count > 0;
    const clock = later ? clockOf(count, span.unit, token, from) : null;
    if (later && (!clock || effect.kind === "regain")) return null;
    plan.push({ effect, clock, when: later ? countText(count, span.unit) : "" });
  }
  return plan;
}

/**
 * Bring one effect about: a record that falls due on its clock, damage dealt now, or a condition that starts now.
 * @param {{effect: PoisonEffect, clock: ReturnType<typeof clockOf>, when: string}} due
 * @param {{card: PoisonCard & {itemUuid?: string}, actor: Actor.Implementation, token: TokenDocument|null}} on
 * @returns {Promise<{name: string, record?: object|null, dealt?: {hp: {uuid: string, amount: number}[], amount: number}|null}>}
 */
async function bringAbout({ effect, clock, when }, { card, actor, token }) {
  const { share = 1, poison } = card;
  const types = typesOf(poison);
  const damage = effect.kind === "damage";
  const state = { status: effect.kind, lasts: effect.amount, unit: effect.unit };
  if (clock) {
    const owed = damage ? { formula: effect.amount, types, share } : { state };
    return {
      name: loc("poison.card.in", { effect: effectText({ ...effect, after: null }, share, poison.type), when }),
      record: delayedDamageEffectData({ ...clock, ...owed, source: card.source, cite: card.cite }),
    };
  }
  if (damage) {
    const dealt = await dealNow({ formula: effect.amount, share, types, actor, token });
    return { name: dealt ? `${dealt.amount} ${kindText("damage", poison.type)}` : loc("poison.card.judge", { effect: effectText(effect, share, poison.type) }), dealt };
  }
  if (effect.kind === "regain") {
    const dealt = await healNow(effect.amount, actor, token);
    return { name: dealt ? `${dealt.amount} ${kindText("regain", "")}` : loc("poison.card.judge", { effect: effectText(effect, 1, "") }), dealt };
  }
  const fight = token ? fightOf(token) : null;
  const at = fight ? { combatId: fight.combat.id ?? "", combatantId: fight.combatant.id ?? "" } : null;
  const made = await timedConditionData({ state, itemUuid: card.itemUuid ?? "", rowKey: POISON_KIND, fight: at });
  // What holds or enslaves a creature is known by who gave it.
  const giver = card.strike ? card.actorUuid : null;
  return { name: made.count === null ? made.name : `${made.name} ${countText(made.count, effect.unit)}`, record: giver ? { ...made.data, origin: giver } : made.data };
}

/**
 * What a card's press answers of the effects it brought about.
 * @param {Awaited<ReturnType<typeof bringAbout>>[]} made
 */
function outcomeOf(made) {
  const hits = made.flatMap(({ dealt }) => dealt ?? []);
  const hp = hits.flatMap((hit) => hit.hp);
  return {
    records: made.flatMap(({ record }) => record ?? []), names: made.map(({ name }) => name), life: "timed",
    ...(hp.length > 0 ? { hp } : {}),
    ...(hits.length > 0 ? { amount: hits.reduce((sum, hit) => sum + hit.amount, 0) } : {}),
  };
}

/** What names a strike to the creatures that have passed its save: every bearer's attack of the name is one. */
export const restKey = (/** @type {string} */ source) => `strike:${source.trim().toLowerCase()}`;

/**
 * The record that keeps a creature that saved from being asked again, where the strike says how long a pass holds.
 * @param {Poison|null} poison
 * @param {PoisonCard & {itemUuid?: string, activationId?: string}} card
 */
async function restOf(poison, card) {
  const { rest } = poison ?? {};
  const count = card.strike && rest ? await rolledCount(rest.time) : null;
  const seconds = count === null || !rest ? null : lengthSeconds(count, rest.unit);
  if (seconds === null) return [];
  return [immunityRecordData({ name: loc("strike.card.safe", { source: card.source }), spellKey: restKey(card.source), source: card.itemUuid ?? "", activationId: card.activationId ?? "", rowKey: POISON_KIND, dueAt: game.time.worldTime + seconds, cite: card.cite })];
}

/**
 * A press's outcome with the record of a pass that holds.
 * @template {{records: object[], life: string}} T
 * @param {T} out
 * @param {object[]} rest
 */
const withRest = (out, rest) => ({ ...out, records: [...out.records, ...rest], life: rest.length > 0 ? "timed" : out.life });

/**
 * A press's subject as the token it is, null for any other document.
 * @param {object|null} subject
 */
const tokenIn = (subject) => (Reflect.get(subject ?? {}, "documentName") === "Token" ? /** @type {TokenDocument} */ (subject) : null);

/**
 * The writer of a poison or strike card's Save press. A failed save writes each
 * effect the card holds: now, or as a record that falls due after its onset. A
 * passed one leaves the share of the damage the card says. Every
 * figure is read before anything is written, so a blank one writes nothing.
 * @param {{phase: string, card: PoisonCard & {itemUuid?: string}, saved: boolean, actor: Actor.Implementation|null, subjectToken: object|null}} press
 */
export async function poisonOutcome({ phase, card, saved, actor, subjectToken }) {
  const poison = readPoison(card.poison);
  if (phase !== "verdict" || !actor) return { records: [], names: [], life: "raised" };
  const left = poison ? effectsOn(poison, effectsLeft(poison, saved), actor.statuses) : [];
  const rest = saved ? await restOf(poison, card) : [];
  if (saved && left.length === 0) return withRest({ records: [], names: [], life: "raised" }, rest);
  const onset = card.route === "ingestion" ? poison?.ingestion : poison?.injury;
  if (!poison || !onset || poison.effects.length === 0) return NO_FIGURE;
  const token = tokenIn(subjectToken);
  const plan = await planOf({ poison: { ...poison, effects: left }, onset, token, from: Number.isFinite(card.struckAt) ? card.struckAt : game.time.worldTime });
  if (!plan) return NO_FIGURE;
  /** @type {Awaited<ReturnType<typeof bringAbout>>[]} */
  const made = [];
  const dealt = { ...card, poison, share: (card.share ?? 1) * (saved ? passShare(poison) : 1) };
  for (const due of plan) made.push(await bringAbout(due, { card: dealt, actor, token }));
  await tellFlung(card, token, !saved && poison.flings);
  return withRest(outcomeOf(made), rest);
}

/**
 * The Judge's change to the figures a card holds, before its save is made.
 * @param {ChatMessage.Implementation} message
 */
async function changeCard(message) {
  if (!game.user.isGM) return;
  const { cardOf, patchCard, serialized } = await import("../lib/item-run.mjs");
  const card = /** @type {PoisonCard|null} */ (cardOf(message.id).card);
  const poison = readPoison(card?.poison);
  if (!card || !poison) return;
  const said = await askPoison({ title: card.strike ? card.source : loc("poison.boardTitle", { name: card.source }), poison, strike: card.strike === true, route: card.route, saveMod: card.saveMod ?? null });
  if (!said) return;
  await serialized(message.id, async () => {
    await patchCard(message, { ...(card.strike ? { saveName: said.poison.save } : {}), poison: said.poison, route: said.route, saveMod: said.saveMod, made: loc("poison.card.byHand") });
  });
}

/**
 * The line a settled row reads by.
 * @param {PoisonCard} card
 * @param {boolean} saved
 */
function resultKey(card, saved) {
  if (saved) return "strike.card.passed";
  return readPoison(card.poison)?.save === NO_SAVE ? "strike.card.applied" : "poison.card.failed";
}

/** The words of a card that allows no save: its two presses apply what it does, or let it pass. */
const noSaveWords = () => {
  const [apply, pass] = [loc("strike.card.apply"), loc("strike.card.letPass")];
  return { saved: pass, declarePass: pass, failed: apply, declareFail: apply, noSaveLine: loc("strike.card.noSave"), declareTip: loc("strike.card.noSaveTip") };
};

/** What a poison's card draws beyond the common save card. The figures are the Judge's and the user's of the poison. */
const VIEW = Object.freeze({
  words: (/** @type {PoisonCard} */ card) => (readPoison(card.poison)?.save === NO_SAVE ? noSaveWords() : {}),
  lines: (/** @type {PoisonCard & {actorUuid?: string}} */ card) => {
    const poison = readPoison(card.poison);
    const speaker = foundry.utils.fromUuidSync(card.actorUuid ?? "");
    if (!poison || !(game.user.isGM || Reflect.get(speaker ?? {}, "isOwner") === true)) return [];
    return [
      card.strike && poison.injury?.unit === "instant" ? "" : loc(card.strike ? "strike.card.onset" : "poison.card.onset", { way: loc(`poison.way.${card.route}`), onset: spanText(card.route === "ingestion" ? poison.ingestion : poison.injury) }),
      loc(poison.save === NO_SAVE ? "strike.card.does" : "poison.card.fails", { effects: poison.effects.map((effect) => effectText(effect, card.share ?? 1, poison.type)).join(" · ") }),
      poison.deepens ? loc("strike.card.deepens") : "",
      poison.flings ? loc("strike.card.flings") : "",
      poison.pass && poison.save !== NO_SAVE ? loc(`strike.card.passes.${poison.pass}`) : "",
      card.made ? loc("poison.card.save", { parts: card.made }) : "",
      card.cite,
    ].filter(Boolean);
  },
  result: (/** @type {PoisonCard} */ card, /** @type {{state?: string, saved?: boolean, names?: string[]}} */ entry) => (
    entry.state === "applied" && entry.names?.length ? { text: loc(resultKey(card, entry.saved === true), { effects: entry.names.join(", ") }) } : null),
  extras: (/** @type {PoisonCard} */ _card, /** @type {{state: string}} */ { state }) => (
    game.user.isGM && (state === "open" || state === "undone")
      ? [{ action: "itemRun.kind", label: loc("poison.change"), icon: "fa-solid fa-pen", data: { press: "figures" }, tooltip: loc("poison.changeHint") }]
      : []),
  press: (/** @type {ChatMessage.Implementation} */ message, /** @type {string} */ name) => (name === "figures" ? changeCard(message) : null),
});

/** Register the card kinds, a creature thrown back's among them, and the system's own Use of a dose. */
export async function installPoison() {
  const { addItemUseClaimant } = await import("../lib/patches/item-use.mjs");
  addItemUseClaimant({
    key: "poison",
    claims: (/** @type {Item.Implementation} */ item) => item.type === ITEM_TYPE.item && poisonOf(item) !== null,
    run: (/** @type {Item.Implementation} */ item) => applyPoison(item),
  });
  addItemUseClaimant({
    key: "strike",
    claims: (/** @type {Item.Implementation} */ item) => (item.type === ITEM_TYPE.ability ? strikeOf(item) : strikeUsed(item)) !== null && (item.type === ITEM_TYPE.ability || item.type === ITEM_TYPE.item),
    run: (/** @type {Item.Implementation} */ item) => applyPoison(item, { strike: true }),
  });
  const { registerPressOutcome } = await import("../lib/item-run.mjs");
  const { registerOutcomeView } = await import("../lib/item-run-presenter.mjs");
  registerPressOutcome(POISON_KIND, poisonOutcome);
  registerOutcomeView(POISON_KIND, VIEW);
  await installThrownBack();
}
