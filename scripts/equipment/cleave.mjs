// @ts-check
/* global ChatMessage, document, foundry, fromUuidSync, game, Hooks, ui */
/**
 * The cleave on the attack card (RR 302). An attack's card is stamped with who
 * made it, with what and how (`CLEAVE_FLAG`). When its Apply fells the target,
 * the card offers whoever owns the attacker a cleave, which attacks the seat's
 * current target with the same weapon and choices, and the other things a cleave
 * may be spent on.
 *
 * The round's count is on the attacker's combatant (`COUNT_FLAG`) and starts
 * again with the round; outside a fight it rides the cards of the chain. Both
 * of its figures are open to change in the count's own window. A spent count or
 * a wrong target refuses a player and warns a Judge.
 */
import { automationOn, unswitched } from "../lib/automations.mjs";
import { MODULE_ID, LANG, SETTINGS } from "./constants.mjs";
import { allowedCleaves, chargeAfterCleave, CLEAVE_FLAG, countNow, felledBy, wholeCount } from "./cleave-logic.mjs";
import { chargeOf, choicesOf, rangeRowOf } from "./charge.mjs";
import { SIZE } from "./config.mjs";
import { classifyWeapon } from "./profiles.mjs";
import { sweepFelled } from "./sweep.mjs";
import { attackBonusOf } from "./properties.mjs";
import { setting } from "./settings.mjs";
import { engineShotOf } from "./engine-carrier.mjs";
import { noticeCard } from "../lib/roll-card.mjs";
import { addAttackContributor, ATTACK_APPLY_FLAG, firstTargetDoc } from "../lib/patches/attack-throw.mjs";
import { CARRY_KEY } from "../lib/attack-retarget.mjs";
import { cardFooter } from "../lib/attack-card-target-ac.mjs";
import { bindCardButton } from "../lib/card-buttons.mjs";
import { asksBoard } from "../lib/throw-dialog.mjs";
import { lift } from "../lib/status-effects.mjs";
import { ensure, optTable } from "../lib/tables.mjs";
import { abilityMod, fightOf, hitDiceOrLevel, isMonsterChassis } from "../lib/actor-read.mjs";
import { isMagical } from "../lib/item-model.mjs";
import { executeAsGM, registerHandler, senderOwns } from "../lib/sockets.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { getPath } from "../lib/dotted-path.mjs";
import { storedPosition } from "../lib/token-centre.mjs";
import { el, elementOf, escape as esc, makeLoc } from "../lib/util.mjs";

/** @typedef {import("./charge.mjs").AttackCtx} AttackCtx */
/** @typedef {import("./charge.mjs").Charge} Charge */
/** @typedef {import("./charge.mjs").Row} Row */
/** @typedef {import("./cleave-logic.mjs").SavedCount} SavedCount */

/**
 * What an attack card holds for the cleave it may lead to.
 * @typedef {object} CleaveStamp
 * @property {string} attacker  the token's uuid, or the actor's where it has none
 * @property {string | null} itemId
 * @property {string | null} target
 * @property {string} targetName
 * @property {Record<string, string>} fields  the attack window's choices
 * @property {Row | null} rangeRow
 * @property {Charge} charge
 * @property {boolean} [lostCharge]  this cleave lost the charge behind it
 * @property {{x: number, y: number} | null} at  where the attacker's token stood
 * @property {number} n  which cleave this attack was, 0 for an attack that was none
 * @property {number} [used]  the count outside a fight
 * @property {number | null} [allowed]  the count's other figure outside a fight, where it was changed by hand
 * @property {boolean} [taken]  the cleave this card offered was spent
 */

/** @typedef {ChatMessage.Stored | ChatMessage.Implementation} Card a chat message, as the log holds it or as a hook passes it */

/** @typedef {{message: Card, stamp: CleaveStamp, actor: Actor.Stored, token: TokenDocument.Implementation | null, item: Item.Stored | null, fight: ReturnType<typeof fightOf>, parts: ReturnType<typeof partsOf>, worked: number | null, count: ReturnType<typeof countNow>}} Chain  a card's stamp read against the world as it stands */

const COUNT_FLAG = "cleaves";
/** The imported figures of a cleave made in formation. */
const FIGHT_DOC = "fightTables";
const UNIT_TABLE = "unitCleaves";
/** The relay a card's stamp is changed through by a seat that did not write the card. */
const STAMP_HANDLER = "equipmentCleaveStamp";
const STRIP_CLASS = "acks-extras-cleave";
const CLEAVE_PREFIX = `${LANG}.cleave`;
const loc = makeLoc(CLEAVE_PREFIX);

/** Another use of a cleave, by the kind of attack it follows, and the condition that marks it. */
const USES = Object.freeze([
  { key: "hurl", melee: true, mark: null },
  { key: "defend", melee: true, mark: "defending" },
  { key: "ready", melee: true, missile: true, mark: "readied" },
  { key: "prone", missile: true, mark: "prone" },
  { key: "hide", missile: true, mark: "hidden" },
  { key: "coverWaist", missile: true, mark: "cover-waist-high" },
  { key: "coverChest", missile: true, mark: "cover-chest-high" },
]);

/** Load the figures of a cleave made in formation. */
const unitTable = () => ensure(FIGHT_DOC, [UNIT_TABLE]);

/**
 * What fighting as part of a unit does to a cleave count, where the campaign's fights are fought so (RR 302).
 * @param {boolean} [always] whether it is a unit that fights, whatever the campaign's fights are
 * @returns {{fewer: number, least: number} | null}
 */
function unitCleaves(always = false) {
  if (!always && !setting(SETTINGS.UNIT_CLEAVES)) return null;
  const { fewer, least } = /** @type {{fewer?: unknown, least?: unknown}} */ (optTable(FIGHT_DOC, UNIT_TABLE) ?? {});
  const [gone, kept] = [wholeCount(fewer), wholeCount(least)];
  return gone === null || kept === null ? null : { fewer: gone, least: kept };
}

/**
 * The figures behind an attacker's allowance: its own, a large magic melee
 * weapon's that cuts or crushes, and a missile weapon's own limit.
 * @param {Actor.Stored} actor
 * @param {Item.Stored | null} item
 * @param {string | undefined} attackType
 * @returns {{own: number | null, magic: number, limit: number | null, unit: ReturnType<typeof unitCleaves>}}
 */
function partsOf(actor, item, attackType) {
  const own = wholeCount(isMonsterChassis(actor) ? hitDiceOrLevel(actor) : getPath(actor, "system.fight.cleaves"));
  const unit = unitCleaves();
  if (!item) return { own, magic: 0, limit: null, unit };
  const profile = /** @type {{size: unknown}} */ (/** @type {unknown} */ (classifyWeapon(item)));
  const types = [...(/** @type {Iterable<string>} */ (getPath(item, "system.damage.base.types") ?? []))];
  const great = profile.size === SIZE.LARGE && types.some((type) => type === "bludgeoning" || type === "slashing");
  const magic = attackType === "melee" && great && isMagical(item) ? Math.max(0, attackBonusOf(item)) : 0;
  const numeric = wholeCount(getPath(item, "system.cleaveLimit.numeric"));
  if (attackType !== "missile" || numeric === null || getPath(item, "system.special.cleave") !== true) return { own, magic, limit: null, unit };
  const strength = getPath(item, "system.cleaveLimit.addStrMod") === true ? abilityMod(actor, "str") : 0;
  return { own, magic, limit: Math.max(0, numeric + strength), unit };
}

/**
 * How many times one body of a unit may cleave, null where its own count is not known.
 * @param {Actor.Stored} actor
 * @param {Item.Stored | null} item
 * @param {string} attackType
 */
export const cleavesInUnit = (actor, item, attackType) => allowedCleaves({ ...partsOf(actor, item, attackType), unit: unitCleaves(true) });

/**
 * The document a uuid names, where this seat holds it.
 * @param {string} uuid
 * @returns {{actor: Actor.Stored | null, token: TokenDocument.Implementation | null}}
 */
function bodyOf(uuid) {
  const doc = /** @type {TokenDocument.Implementation | Actor.Stored | null} */ (fromUuidSync(uuid));
  if (!doc) return { actor: null, token: null };
  return doc.documentName === "Token" ? { actor: /** @type {Actor.Stored | null} */ (doc.actor), token: doc } : { actor: doc, token: null };
}

/**
 * A card's stamp read against the world as it stands, or null for a card with none or whose attacker is gone.
 * @param {Card | undefined} message
 * @returns {Chain | null}
 */
function chainOf(message) {
  const stamp = /** @type {CleaveStamp | undefined} */ (message?.flags[MODULE_ID]?.[CLEAVE_FLAG]);
  if (!message || !stamp) return null;
  const { actor, token } = bodyOf(stamp.attacker);
  if (!actor) return null;
  const item = actor.items.get(stamp.itemId ?? "") ?? null;
  const fight = fightOf(token);
  const parts = partsOf(actor, item, stamp.fields["attackType"]);
  const worked = allowedCleaves(parts);
  return { message, stamp, actor, token, item, fight, parts, worked, count: countFor(fight, stamp, worked) };
}

/**
 * @param {ReturnType<typeof fightOf>} fight
 * @param {{used?: number, allowed?: number | null}} card
 * @param {number | null} worked
 */
function countFor(fight, card, worked) {
  const saved = /** @type {SavedCount | null} */ (fight?.combatant.flags[MODULE_ID]?.[COUNT_FLAG] ?? null);
  return countNow({ round: fight ? fight.combat.round : null, saved, card, worked });
}

/**
 * A document's text at a path, blank for no document.
 * @param {unknown} doc
 * @param {string} path
 * @returns {string}
 */
const getText = (doc, path) => {
  const value = getPath(doc, path);
  return typeof value === "string" ? value : "";
};

/**
 * The stamp an attack's card is made with.
 * @param {AttackCtx} ctx
 * @param {string | null} type
 * @param {[string, unknown][]} pairs
 * @returns {[string, unknown][]}
 */
function cardFlags(ctx, type, pairs) {
  const { token, item, target, targetName } = ctx;
  const order = ctx.options.acksLib?.cleave ?? null;
  const n = order?.n ?? 0;
  const charge = chargeOf(ctx);
  /** @type {CleaveStamp} */
  const stamp = {
    attacker: (token ?? ctx.actor).uuid ?? "",
    itemId: getText(item, "id") || null,
    target: getText(target, "uuid") || null,
    targetName: targetName ?? "",
    fields: choicesOf(ctx, type),
    rangeRow: rangeRowOf(ctx) ?? order?.rangeRow ?? null,
    charge: type === "melee" ? { ...charge } : { kind: "none", impact: null },
    ...(order?.hadCharge && charge.kind === "none" ? { lostCharge: true } : {}),
    at: token && storedPosition(token),
    n,
    used: n,
    allowed: order?.allowed ?? null,
  };
  return [...pairs, [CLEAVE_FLAG, stamp]];
}

/**
 * Change a card's stamp: here where this seat may, else through the Judge's client.
 * @param {Card} message
 * @param {{taken?: boolean, used?: number, allowed?: number | null}} patch
 */
async function patchStamp(message, patch) {
  if (message.isOwner) {
    /** @type {Record<string, unknown>} */
    const update = { [`flags.${MODULE_ID}.${CLEAVE_FLAG}`]: patch };
    await message.update(update);
  } else await executeAsGM(STAMP_HANDLER, { messageId: message.id, patch });
}

/**
 * The Judge's half of `patchStamp`: for a seat that owns the attacker, and for the count and the spent mark alone.
 * @param {{requestUserId?: string | null, messageId: string, patch: {taken?: unknown, used?: unknown, allowed?: unknown}}} request
 */
async function stampRelay({ requestUserId = null, messageId, patch }) {
  const chain = chainOf(game.messages.get(messageId));
  if (!chain || !senderOwns(requestUserId, chain.actor)) return;
  await patchStamp(chain.message, {
    ...(patch.taken === undefined ? {} : { taken: patch.taken === true }),
    ...(patch.used === undefined ? {} : { used: wholeCount(patch.used) ?? 0 }),
    ...(patch.allowed === undefined ? {} : { allowed: wholeCount(patch.allowed) }),
  });
}

/**
 * Keep a count: on the combatant for this round, or on the card outside a fight.
 * @param {Chain} chain
 * @param {{used: number, allowed: number | null}} count  `allowed` null leaves the worked-out figure
 */
async function keepCount({ message, fight }, { used, allowed }) {
  if (fight) await fight.combatant.setFlag(MODULE_ID, COUNT_FLAG, { round: fight.combat.round, used, allowed });
  else await patchStamp(message, { used, allowed });
}

/**
 * The allowance somebody set by hand, or null where the worked-out one stands.
 * @param {Chain} chain
 * @returns {number | null}
 */
const setByHand = ({ count, worked }) => (count.allowed === worked ? null : count.allowed);

/**
 * Count one cleave spent and close the card's offer.
 * @param {Chain} chain
 */
async function spendOne(chain) {
  // Read again: the attack in between may have taken minutes.
  const now = chainOf(chain.message) ?? chain;
  if (now.fight) await keepCount(now, { used: now.count.used + 1, allowed: setByHand(now) });
  await patchStamp(chain.message, { taken: true });
}

/**
 * Whether the round has a cleave left: a player with none is refused, a Judge is told and goes on.
 * @param {Chain} chain
 * @returns {boolean}
 */
function mayCleave({ actor, count }) {
  if (count.left !== 0) return true;
  notifyGuidance("warn", loc("noneLeft", { name: actor.name, allowed: count.allowed ?? 0 }));
  return game.user.isGM;
}

/**
 * Attack the seat's current target as a cleave from a card.
 * @param {Chain} chain
 * @param {{item: Item.Stored | null, fields: Record<string, string>, board: boolean, stepped: boolean, sameWeapon: boolean}} how
 */
async function attackAgain(chain, { item, fields, board, stepped, sameWeapon }) {
  const { actor, stamp, count } = chain;
  const target = firstTargetDoc();
  if (!target || target.uuid === stamp.target) {
    notifyGuidance("warn", loc("targetNext"));
    return;
  }
  const targetCharged = target.actor?.statuses.has("charging") === true;
  /** @type {Charge} */
  const charge = sameWeapon ? { ...stamp.charge, kind: chargeAfterCleave(stamp.charge.kind, { stepped, targetCharged }) } : { kind: "none", impact: null };
  const rangeRow = sameWeapon ? stamp.rangeRow : null;
  const outcome = await /** @type {{makeAttackThrow: (options: object) => Promise<unknown>}} */ (/** @type {unknown} */ (actor)).makeAttackThrow({
    item,
    attackType: fields["attackType"],
    skipDialog: !board,
    acksLib: {
      damageMode: fields["damageMode"] ?? null,
      // The window has a range row of its own; a throw without it is built at the first range.
      terms: !board && rangeRow ? [rangeRow] : [],
      cleave: { n: count.used + 1, allowed: setByHand(chain), charge, hadCharge: sameWeapon && stamp.charge.kind !== "none", fields, rangeRow },
    },
  });
  if (outcome) await spendOne(chain);
}

/**
 * Give the window of a cleave the choices of the attack before it.
 * @param {AttackCtx} ctx
 */
function prepare(ctx) {
  const fields = ctx.options.acksLib?.cleave?.fields;
  if (fields) Object.assign(ctx, { [CARRY_KEY]: { fields } });
}

/**
 * Whether the attacker's token has left the place it attacked from.
 * @param {Chain} chain
 * @returns {boolean}
 */
function hasStepped({ token, stamp }) {
  if (!token || !stamp.at) return false;
  const { x, y } = storedPosition(token);
  return x !== stamp.at.x || y !== stamp.at.y;
}

/**
 * The Cleave press: a click attacks at once, a right click opens the attack window first.
 * @param {string} messageId
 * @param {boolean} board
 * @param {boolean} [stepped]  the card's box, or where the token stands
 */
async function cleaveFrom(messageId, board, stepped) {
  const chain = chainOf(game.messages.get(messageId));
  if (!chain || !mayCleave(chain)) return;
  if (chain.stamp.itemId && !chain.item) {
    notifyGuidance("warn", loc("weaponGone"));
    return;
  }
  await attackAgain(chain, { item: chain.item, fields: chain.stamp.fields, board, stepped: stepped ?? hasStepped(chain), sameWeapon: true });
}

/**
 * Ask in a window of the module's and answer what `read` takes from its form, or null when it is closed.
 * @template T
 * @param {{title: string, content: string, buttons: {action: string, label: string, icon: string, read: (form: HTMLFormElement) => T}[]}} ask
 * @returns {Promise<T | null>}
 */
async function askForm({ title, content, buttons }) {
  const answer = await foundry.applications.api.DialogV2.wait({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title, resizable: true },
    content,
    buttons: buttons.map(({ action, label, icon, read }, i) => ({
      action, label, icon, default: i === 0,
      callback: (/** @type {Event} */ _event, /** @type {HTMLButtonElement} */ pressed) => (pressed.form ? read(pressed.form) : null),
    })),
    rejectClose: false,
  });
  return /** @type {T | null} */ (answer !== null && typeof answer === "object" ? answer : null);
}

/**
 * The value of a form's field, blank where it has none.
 * @param {HTMLFormElement} form
 * @param {string} name
 * @returns {string}
 */
const fieldOf = (form, name) => {
  const value = new FormData(form).get(name);
  return typeof value === "string" ? value : "";
};

/**
 * The weapons an attacker can hurl.
 * @param {Actor.Stored} actor
 * @returns {Item.Stored[]}
 */
const thrownWeapons = (actor) =>
  actor.items.filter((item) => item.type === "weapon" && (/** @type {{getAttackTypes?: () => string[]}} */ (item.system)).getAttackTypes?.().includes("thrown") === true);

/**
 * Ask what a cleave is spent on, mark it and say so in the chat.
 * @param {string} messageId
 */
async function spendFrom(messageId) {
  const chain = chainOf(game.messages.get(messageId));
  if (!chain || !mayCleave(chain)) return;
  const { actor, stamp, count } = chain;
  const melee = stamp.fields["attackType"] === "melee";
  const weapons = thrownWeapons(actor);
  const uses = USES.filter((use) => (melee ? use.melee : use.missile) && (use.key !== "hurl" || weapons.length));
  const rows = uses.map((use, i) => `<label class="${STRIP_CLASS}__use" data-tooltip-text="${esc(loc(`use.${use.key}.tip`))}"><input type="radio" name="use" value="${use.key}"${i ? "" : " checked"}> <span>${esc(loc(`use.${use.key}.label`))}</span>${
    use.key === "hurl" ? ` <select name="weapon" aria-label="${esc(loc("hurlWeapon"))}">${weapons.map((w) => `<option value="${esc(w.id)}" data-uuid="${esc(w.uuid)}">${esc(w.name)}</option>`).join("")}</select>` : ""
  }</label>`);
  const said = await askForm({
    title: loc("spendTitle", { name: actor.name }),
    content: rows.join(""),
    buttons: [{ action: "spend", label: loc("spendDo"), icon: "fa-solid fa-check", read: (form) => ({ key: fieldOf(form, "use"), weapon: fieldOf(form, "weapon") }) }],
  });
  const use = uses.find((u) => u.key === said?.key);
  if (!said || !use) return;
  if (use.key === "hurl") {
    const item = actor.items.get(said.weapon) ?? null;
    if (item) await attackAgain(chain, { item, fields: { attackType: "thrown" }, board: true, stepped: false, sameWeapon: false });
    return;
  }
  // A charger that defends gives up what the charge cost it and gains nothing more.
  const charged = ["charging", "countercharging"].filter((id) => actor.statuses.has(id));
  if (use.key === "defend" && charged.length) await lift(actor, charged);
  else if (use.mark) await actor.toggleStatusEffect(use.mark, { active: true });
  await spendOne(chain);
  await ChatMessage.create({
    content: noticeCard("cleave", `<p>${esc(loc("spent", { name: actor.name, use: loc(`use.${use.key}.label`), used: count.used + 1, allowed: count.allowed ?? "?" }))}</p>`),
    speaker: ChatMessage.getSpeaker({ actor }),
  });
}

/**
 * The count's window: where the allowance comes from, and both figures open to change.
 * @param {string} messageId
 */
async function editCount(messageId) {
  const chain = chainOf(game.messages.get(messageId));
  if (!chain) return;
  const { actor, parts, worked, count, item } = chain;
  /**
   * @param {string} key
   * @param {number | null} value
   * @param {string} [name]
   */
  const part = (key, value, name = "") => `<div class="form-group" data-tooltip-text="${esc(loc(`part.${key}.tip`))}"><span>${esc(loc(`part.${key}.label`, { name }))}</span><span>${value ?? "–"}</span></div>`;
  /**
   * @param {string} name
   * @param {number | null} value
   */
  const field = (name, value) => `<label class="form-group" data-tooltip-text="${esc(loc(`field.${name}.tip`))}"><span>${esc(loc(`field.${name}.label`))}</span><input type="number" name="${name}" min="0" step="1" value="${value ?? ""}"></label>`;
  const said = await askForm({
    title: loc("countTitle", { name: actor.name }),
    content: [
      part(isMonsterChassis(actor) ? "hitDice" : "level", parts.own),
      parts.magic ? part("magic", parts.magic, item?.name) : "",
      parts.limit === null ? "" : part("limit", parts.limit, item?.name),
      parts.unit ? part("unit", worked) : "",
      field("allowed", count.allowed),
      field("used", count.used),
    ].join(""),
    buttons: [
      { action: "save", label: loc("save"), icon: "fa-solid fa-floppy-disk", read: (form) => ({ used: wholeCount(fieldOf(form, "used")) ?? 0, allowed: wholeCount(fieldOf(form, "allowed")) }) },
      { action: "reset", label: loc("reset"), icon: "fa-solid fa-rotate-left", read: () => ({ used: count.used, allowed: null }) },
    ],
  });
  if (!said) return;
  await keepCount(chain, { used: said.used, allowed: said.allowed === worked ? null : said.allowed });
  await /** @type {{updateMessage: (message: unknown) => Promise<unknown>}} */ (/** @type {unknown} */ (ui.chat)).updateMessage(chain.message);
}

/**
 * @param {string} label
 * @param {string} tip
 * @param {string} [icon]
 * @returns {HTMLButtonElement}
 */
function button(label, tip, icon) {
  const node = /** @type {HTMLButtonElement} */ (el("button", "acks-extras-roll-action"));
  node.type = "button";
  node.dataset["tooltipText"] = tip;
  if (icon) {
    const glyph = el("i", icon);
    glyph.setAttribute("inert", "");
    node.append(glyph);
  }
  node.append(el("span", undefined, label));
  return node;
}

/**
 * The offer on a card whose hit felled its target.
 * @param {Chain} chain
 * @returns {HTMLElement}
 */
function stripFor(chain) {
  const { message, stamp, count, item, token } = chain;
  const id = message.id ?? "";
  const strip = el("div", STRIP_CLASS);
  const head = el("div", `${STRIP_CLASS}__head`);
  const figure = button(count.left === null ? loc("countBlank") : loc("count", { left: count.left, allowed: count.allowed ?? 0 }), loc("countTip"));
  bindCardButton(figure, () => editCount(id), { failed: "the cleave count could not be changed" });
  head.append(el("strong", undefined, loc("felled", { name: stamp.targetName })), figure);
  strip.append(head);
  if (count.left === 0 && !game.user.isGM) return strip;

  /** @type {HTMLInputElement | null} */
  let box = null;
  if (stamp.charge.kind === "charge" || stamp.charge.kind === "countercharge") {
    const label = el("label", `${STRIP_CLASS}__step`);
    label.dataset["tooltipText"] = loc("stepTip");
    box = /** @type {HTMLInputElement} */ (el("input"));
    box.type = "checkbox";
    box.checked = hasStepped(chain);
    box.dataset["stepOf"] = token?.uuid ?? "";
    box.dataset["message"] = id;
    box.addEventListener("change", (event) => {
      if (event.isTrusted) box?.removeAttribute("data-step-of");
    });
    label.append(box, el("span", undefined, loc("step")));
    strip.append(label);
  }
  const actions = el("div", "acks-extras-roll-actions");
  const cleave = button(loc("cleave"), loc("cleaveTip", { weapon: item?.name ?? loc("noWeapon") }), "fa-solid fa-swords");
  cleave.classList.add("acks-btn--roll");
  bindCardButton(cleave, (_button, event) => cleaveFrom(id, asksBoard(event), box?.checked), { board: true, failed: "a cleave could not be made" });
  const spend = button(loc("spend"), loc("spendTip"));
  bindCardButton(spend, () => spendFrom(id), { failed: "a cleave could not be spent" });
  actions.append(cleave, spend);
  strip.append(actions);
  return strip;
}

/**
 * Put the offer on a card. A log drawn before a unit's figures are in hand counts without them, and counts again once they are.
 * @param {Element} body
 * @param {Chain} chain
 */
function offerOn(body, chain) {
  const strip = stripFor(chain);
  body.append(strip);
  if (setting(SETTINGS.UNIT_CLEAVES) && !unitCleaves()) {
    void unitTable().then(() => {
      strip.replaceWith(stripFor(chainOf(chain.message) ?? chain));
    });
  }
}

/**
 * Whether a card's stored Apply result felled its target.
 * @param {unknown} result
 * @returns {boolean}
 */
const felled = (result) => felledBy(/** @type {Parameters<typeof felledBy>[0]} */ (result));

/**
 * Write a card's cleave lines: which cleave it was, for every seat, and the offer, for the attacker's owners.
 * @param {Card} message
 * @param {HTMLElement} html
 */
function onRenderMessage(message, html) {
  const chain = chainOf(message);
  const body = elementOf(html)?.querySelector(".message-content");
  const card = body?.querySelector(".attack-throw-card");
  if (!chain || !body) return;
  const { stamp, actor } = chain;
  const hit = getPath(message.flags, `${MODULE_ID}.${ATTACK_APPLY_FLAG}`);
  for (const old of body.querySelectorAll(`.${STRIP_CLASS}, .${STRIP_CLASS}-line`)) old.remove();
  if (card && stamp.n > 0) {
    const footer = cardFooter(card);
    footer.append(el("span", `${STRIP_CLASS}-line`, loc("nth", { n: stamp.n })));
    if (stamp.lostCharge) footer.append(el("span", `${STRIP_CLASS}-line`, loc("chargeLost")));
  }
  // A strike turned on its maker fells nobody it could cleave from.
  if (automationOn("automateCleaves") && actor.isOwner && !stamp.taken && getPath(hit, "turned") !== true && felled(getPath(hit, "result")) && sweepFelled(/** @type {Parameters<typeof sweepFelled>[0]} */ (getPath(hit, "sweep")), felled)) offerOn(body, chain);
}

/**
 * Follow the token in the open cards: a box nobody has touched says whether the attacker has moved since.
 * @param {TokenDocument.Implementation} token
 * @param {{x?: unknown, y?: unknown}} changed
 */
function onUpdateToken(token, changed) {
  if (changed.x === undefined && changed.y === undefined) return;
  for (const box of /** @type {NodeListOf<HTMLInputElement>} */ (document.querySelectorAll(`input[data-step-of="${token.uuid}"]`))) {
    const chain = chainOf(game.messages.get(box.dataset["message"] ?? ""));
    if (chain) box.checked = hasStepped(chain);
  }
}

/**
 * The chat's own menu offers the cleave on any attack card, for a target felled with no Apply.
 * @param {unknown} _app
 * @param {object[]} options
 */
function onContextOptions(_app, options) {
  options.push({
    label: `${CLEAVE_PREFIX}.menu`,
    icon: "fa-solid fa-swords",
    visible: (/** @type {HTMLElement} */ li) => {
      const chain = chainOf(game.messages.get(li.dataset["messageId"] ?? ""));
      return Boolean(chain?.actor.isOwner && !chain.stamp.taken);
    },
    onClick: (/** @type {Event} */ _event, /** @type {HTMLElement} */ li) => cleaveFrom(li.dataset["messageId"] ?? "", true),
  });
}

/** Take the cleave's seat at the attack throw, its card and the chat's menu. */
export function installCleave() {
  const ready = () => (setting(SETTINGS.UNIT_CLEAVES) ? unitTable() : undefined);
  // An engine's crew have no cleave to make.
  addAttackContributor(unswitched(Object.freeze({ prepare, cardFlags: (/** @type {AttackCtx} */ ctx, /** @type {string | null} */ type, /** @type {[string, unknown][]} */ pairs) => (engineShotOf(ctx.item) ? pairs : cardFlags(ctx, type, pairs)), ready })));
  registerHandler(STAMP_HANDLER, stampRelay);
  // At ready, behind the Apply block's own hook, so the offer stands under it.
  Hooks.once("ready", () => {
    Hooks.on("renderChatMessageHTML", onRenderMessage);
  });
  Hooks.on("updateToken", unswitched(onUpdateToken));
  Hooks.on("getChatMessageContextOptions", onContextOptions);
}
