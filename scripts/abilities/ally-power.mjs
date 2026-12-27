// @ts-check
/* global game, Hooks, ChatMessage, Roll, foundry, fromUuidSync */
/**
 * A limited power that helps allies: a press finds who it reaches, writes its
 * bonuses on each as records the clock ends, spends one use and posts a card
 * whose Undo takes all of it back. A right click opens the board over every
 * figure and every ally.
 *
 * The power is a counted `capability` row for an ally with a reach (`range`,
 * `amount`, `notEngaged`, `lastsFor`); its bonuses are the ability's `modifier`
 * rows for an ally. The records are the item runner's timed ones, never a
 * spell's, so nothing that dispels magic ends them.
 */
import { areEnemies } from "../lib/actor-read.mjs";
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { FLAG_ROLL_MODS, STATUS_TEMPORARY } from "../lib/constants.mjs";
import { tokenGapFeet } from "../lib/distance-units.mjs";
import { engages, nameSeen, standingOn } from "../lib/engagement.mjs";
import { signed } from "../lib/frame-model.mjs";
import { statusEffectData } from "../lib/held-condition.mjs";
import { activationRecordIds, conditionRecordData, kindKeyOf, reachParts, recordFlags } from "../lib/item-run-logic.mjs";
import { itemCite } from "../lib/library.mjs";
import { managedDelete } from "../lib/managed-effects.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { actorToken } from "../lib/patches/attack-throw.mjs";
import { deleteRecords } from "../lib/record-delete.mjs";
import { postInChatMode, showDice } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { executeAsGM, registerHandler, requesterOf, senderOwns } from "../lib/sockets.mjs";
import { ensure, optTable } from "../lib/tables.mjs";
import { temporaryFlags } from "../lib/temporary-hp.mjs";
import { askBoard, asksBoard, mayEditThrows } from "../lib/throw-dialog.mjs";
import { modifierValue } from "../lib/typed-modifiers.mjs";
import { escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";
import { MODIFIER_TARGETS } from "../lib/vocab.mjs";
import { durationText } from "./ability-rolls.mjs";
import { FLAG_EXTRAS, LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { countText, giveBackUse, keepCount, lengthOf, spendUse, takeUse, useCounts, wholeOf } from "./uses.mjs";

const ALLY_PREFIX = `${LANG_PREFIX}.ally`;
const loc = makeLoc(ALLY_PREFIX);

/** The message flag that holds a card, and the module's names for its writes. */
const CARD_FLAG = "allyPower";
const HANDLER = Object.freeze({ write: "allyPowerWrite", undo: "allyPowerUndo" });
const UNDO_ACTION = "allyPowerUndo";

/** The key of an `hp` row whose dice the page grades by hit points, and the table that grades them. */
const GRADED_BY_HP = "temporaryByHitPoints";
const HP_TABLE = Object.freeze({ doc: "proficiencyTables", table: "inspireHope" });

/** @type {Record<string, string>} The roll a record's part rides on, by modifier target; a target with none is applied by hand. */
const PART_ON = Object.freeze({ attackThrow: "attack", damage: "damage", ac: "ac", save: "save", morale: "morale", proficiencyThrow: "throw" });

/** @typedef {TokenDocument.Implementation} Token */

/** @typedef {import("./uses.mjs").AbilityItem & {uuid: string, img: string | null, actor: Actor.Implementation | null}} Power */

/** @typedef {{type?: string, target?: string, key?: string, appliesTo?: string, frequency?: string, forWhat?: string, value?: unknown, range?: unknown, amount?: unknown, notEngaged?: boolean, lastsFor?: {value?: number | null, unit?: string}}} Row */

/** @typedef {{at: number, target: string, label: string, value: number | null, saveWhen: {when: string, magical: boolean} | null}} Bonus  One figure of the power, `at` its effect row's place. */

/** @typedef {{bonuses: Bonus[], graded: boolean, reachAt: number, range: number | null, most: number | null, notEngaged: boolean, lasts: number | null, unit: string}} Reading */

/** @typedef {{uuid: string, name: string, feet: number | null, why: string}} Candidate  `why` the reason a click leaves it out, "" for none. */

/** @typedef {{values: (number | null)[], dice: string, lasts: number | null, subjects: string[]}} Said */

/** @typedef {{uuid: string, points: number | null, formula: string}} Written */

/** @typedef {{holder: string, itemId: string, key: string, at: number, activationId: string, subjects: string[], view: Parameters<typeof renderRollCard>[0], undone: boolean}} AllyCard */

/** The uuid of a placed token. */
const uuidOf = (/** @type {{uuid: string | null}} */ { uuid }) => uuid ?? "";

/**
 * An ability's effect rows.
 * @param {Power} item
 * @returns {Row[]}
 */
const rowsOf = (item) => /** @type {{effects?: Row[]} | undefined} */ (item.getFlag(MODULE_ID, FLAG_EXTRAS))?.effects ?? [];

/**
 * The circumstance a save row is narrowed to: its last word, and whether it says magic. Null for a row that names none.
 * @param {string} forWhat
 * @returns {{when: string, magical: boolean} | null}
 */
function narrowingOf(forWhat) {
  const words = forWhat.toLowerCase().split(/\s+/u).filter(Boolean);
  const when = words.at(-1);
  return when ? { when, magical: words.includes("magical") } : null;
}

/**
 * What a power gives its allies, or null for an ability that is not one.
 * @param {Actor.Implementation} actor
 * @param {Power} item
 * @returns {Reading | null}
 */
function allyPowerOf(actor, item) {
  const rows = rowsOf(item);
  const reachAt = rows.findIndex((row) => row.type === "capability" && row.appliesTo === "ally" && Boolean(row.frequency) && numOrNull(row.range) !== null);
  const reach = rows[reachAt];
  if (!reach) return null;
  /** @type {Bonus[]} */
  const bonuses = [];
  let graded = false;
  for (const [at, row] of rows.entries()) {
    if (row.type !== "modifier" || row.appliesTo !== "ally") continue;
    if (row.key === GRADED_BY_HP) {
      graded = true;
      continue;
    }
    const target = row.target ?? "";
    const word = /** @type {Record<string, {label: string} | undefined>} */ (/** @type {unknown} */ (MODIFIER_TARGETS))[target]?.label ?? target;
    const forWhat = target === "save" ? row.forWhat ?? "" : "";
    bonuses.push({ at, target, label: forWhat ? `${word} (${forWhat})` : word, value: modifierValue(actor, item, row).value, saveWhen: narrowingOf(forWhat) });
  }
  return {
    bonuses,
    graded,
    reachAt,
    range: numOrNull(reach.range),
    most: numOrNull(reach.amount),
    notEngaged: reach.notEngaged === true,
    lasts: numOrNull(reach.lastsFor?.value),
    unit: reach.lastsFor?.unit ?? "turns",
  };
}

/**
 * Whether anyone engages a token, or it them.
 * @param {Token} token
 * @param {Token[]} others
 * @returns {boolean}
 */
const inMelee = (token, others) => others.some((other) => other !== token && (engages(token, other) || engages(other, token)));

/**
 * The allies on the holder's scene, nearest first, each with the reason a click
 * leaves it out. With `picked` tokens a click takes those alone.
 * @param {Token} from
 * @param {Reading} reading
 * @param {Set<string>} picked  uuids
 * @returns {Candidate[]}
 */
function candidatesFor(from, reading, picked) {
  const standing = from.parent ? standingOn(from.parent) : [];
  const allies = standing.filter((token) => token !== from && token.actor && (areEnemies(from, token) === false || picked.has(uuidOf(token))));
  const measured = allies.map((token) => ({ token, feet: tokenGapFeet(from, token) })).toSorted((a, b) => (a.feet ?? Infinity) - (b.feet ?? Infinity));
  let taken = 0;
  return measured.map(({ token, feet }) => {
    let why = "";
    if (picked.size > 0 && !picked.has(uuidOf(token))) why = loc("why.untargeted");
    else if (feet === null || (reading.range !== null && feet > reading.range)) why = loc("why.far");
    else if (reading.notEngaged && inMelee(token, standing)) why = loc("why.melee");
    else if (reading.most !== null && taken >= reading.most) why = loc("why.many");
    else taken += 1;
    return { uuid: uuidOf(token), name: nameSeen(token) ?? loc("unnamed"), feet, why };
  });
}

/* -------------------------------------------- */
/*  Temporary hit points                         */
/* -------------------------------------------- */

/** @type {(text: string) => number[]} */
const figuresIn = (text) => (text.match(/\d+/gu) ?? []).map(Number);

/**
 * The dice a hit point total gives by the imported table: the row whose band
 * holds it, and past the last band one more helping for every full step. "" where no table is in hand.
 * @param {unknown} table
 * @param {number | null} hitPoints
 * @returns {string}
 */
function diceForHitPoints(table, hitPoints) {
  if (hitPoints === null || table === null || typeof table !== "object") return "";
  const rows = /** @type {({label?: string, dice?: string} | undefined)[]} */ (Object.values(table));
  const row = rows.findLast((each) => hitPoints >= (figuresIn(each?.label ?? "")[0] ?? Infinity));
  const printed = row?.dice ?? "";
  const [first = "", more = ""] = printed.match(/\d+d\d+/gu) ?? [];
  const [, , , , step, past] = figuresIn(printed);
  const extra = more && step && past !== undefined ? Math.max(0, Math.floor((hitPoints - past) / step)) : 0;
  const [count = 0, faces = 0] = figuresIn(more);
  return extra > 0 ? `${first} + ${extra * count}d${faces}` : first;
}

/** @type {(actor: Actor.Implementation | null) => number | null} */
const mostHitPoints = (actor) => numOrNull(/** @type {{hp?: {max?: unknown}} | undefined} */ (/** @type {unknown} */ (actor?.system))?.hp?.max);

/**
 * The dice one ally rolls: what the board says, else the table's at the lower of the two hit point totals.
 * @param {Actor.Implementation} holder
 * @param {Actor.Implementation} ally
 * @param {string} dice
 * @returns {string}
 */
function diceFor(holder, ally, dice) {
  if (dice) return dice;
  const totals = [mostHitPoints(holder), mostHitPoints(ally)].filter((n) => n !== null);
  return diceForHitPoints(optTable(HP_TABLE.doc, HP_TABLE.table), totals.length > 0 ? Math.min(...totals) : null);
}

/* -------------------------------------------- */
/*  The write (the active Judge's client)        */
/* -------------------------------------------- */

/** @typedef {{holder: string, itemId: string, from: string, activationId: string, said: Said, requestUserId?: string | null}} WriteRequest */

/** @type {(uuid: string) => Token | null} */
const tokenAt = (uuid) => /** @type {Token | null} */ (/** @type {unknown} */ (fromUuidSync(uuid)));

/** @type {(actor: Actor.Implementation) => Token | null} */
const tokenOf = (actor) => {
  /** @type {unknown} */
  const token = actorToken(actor);
  return /** @type {Token | null} */ (token);
};

/** @type {(uuid: string) => Actor.Implementation | null} */
const actorAt = (uuid) => /** @type {Actor.Implementation | null} */ (/** @type {unknown} */ (fromUuidSync(uuid)));

/** @type {(actor: Actor.Implementation, itemId: string) => Power | null} */
const powerIn = (actor, itemId) => /** @type {Power | null} */ (/** @type {unknown} */ (actor.items.get(itemId) ?? null));

/**
 * The effects on an actor that came from an ability.
 * @param {Actor.Implementation} actor
 * @param {string} source  the ability's uuid
 * @returns {ActiveEffect.Implementation[]}
 */
function recordsFrom(actor, source) {
  const effects = /** @type {ActiveEffect.Implementation[]} */ (/** @type {unknown} */ (actor.effects.contents));
  return effects.filter(({ origin }) => origin === source);
}

/**
 * The record that holds a power's bonuses on one ally, or null where none rides a roll.
 * @param {Power} item
 * @param {Bonus[]} bonuses
 * @param {{activationId: string, dueAt: number | null}} life
 * @returns {object | null}
 */
function bonusRecord(item, bonuses, { activationId, dueAt }) {
  const { provides = [] } = /** @type {{provides?: string[]}} */ (item.getFlag(MODULE_ID, FLAG_EXTRAS));
  const parts = bonuses.flatMap(({ target, value, saveWhen }) => {
    const on = PART_ON[target];
    return on ? reachParts([on], value, saveWhen).map((part) => ({ ...part, provides })) : [];
  });
  if (parts.length === 0) return null;
  const kindKey = kindKeyOf(item, null) || item.uuid;
  return {
    name: item.name,
    img: item.img,
    origin: item.uuid,
    flags: { [MODULE_ID]: recordFlags(/** @type {{source: string, activationId: string, rowKey: string}} */ ({ source: item.uuid, activationId, rowKey: CARD_FLAG, dueAt }), { [FLAG_ROLL_MODS]: { id: kindKey, label: item.name, cite: itemCite(/** @type {never} */ (item)), sourceAlignment: null, parts } }) },
  };
}

/**
 * Roll one ally's temporary hit points and make their record. The points an
 * earlier use of the power left are replaced, never added to.
 * @param {Power} item
 * @param {Actor.Implementation} ally
 * @param {string} formula
 * @param {{activationId: string, dueAt: number | null}} life
 * @returns {Promise<{points: number, record: object}>}
 */
async function temporaryRecord(item, ally, formula, { activationId, dueAt }) {
  const roll = await new Roll(formula).evaluate();
  await showDice(roll);
  const points = Math.max(0, Math.floor(roll.total));
  const earlier = recordsFrom(ally, item.uuid).filter(({ statuses }) => statuses.has(STATUS_TEMPORARY)).map(({ id }) => id ?? "");
  if (earlier.length > 0) await deleteRecords(ally, earlier, managedDelete());
  /** @type {object} */
  const temporary = await statusEffectData(STATUS_TEMPORARY);
  const statusData = { ...temporary, name: item.name, flags: temporaryFlags(points) };
  const record = /** @type {(data: object) => object} */ (conditionRecordData)({ statusData, source: item.uuid, activationId, rowKey: GRADED_BY_HP, life: { dueAt } });
  return { points, record };
}

/**
 * What a relayed press may change of a power: every figure where the seat may edit, else the power's own.
 * @param {Reading} reading
 * @param {Said} said
 * @param {boolean} may
 * @returns {Said}
 */
function saidBy(reading, said, may) {
  const own = { values: reading.bonuses.map(({ value }) => value), dice: "", lasts: reading.lasts, subjects: said.subjects };
  if (!may) return own;
  return { values: reading.bonuses.map((_bonus, i) => numOrNull(said.values[i])), dice: Roll.validate(said.dice) ? said.dice : "", lasts: numOrNull(said.lasts), subjects: said.subjects };
}

/**
 * Write a power's records on one ally. The bonuses an earlier use of the power left are replaced, never added to.
 * @param {{holder: Actor.Implementation, item: Power, bonuses: Bonus[], graded: boolean, dice: string, life: {activationId: string, dueAt: number | null}}} use
 * @param {Actor.Implementation} ally
 * @returns {Promise<Omit<Written, "uuid">>}
 */
async function writeAlly({ holder, item, bonuses, graded, dice, life }, ally) {
  const formula = graded ? diceFor(holder, ally, dice) : "";
  const temporary = formula ? await temporaryRecord(item, ally, formula, life) : null;
  const bonus = bonusRecord(item, bonuses, life);
  const earlier = bonus ? recordsFrom(ally, item.uuid).filter(({ statuses }) => !statuses.has(STATUS_TEMPORARY)).map(({ id }) => id ?? "") : [];
  if (earlier.length > 0) await deleteRecords(ally, earlier, managedDelete());
  const records = [bonus, temporary?.record ?? null].filter((record) => record !== null);
  if (records.length > 0) await ally.createEmbeddedDocuments("ActiveEffect", /** @type {ActiveEffect.CreateData[]} */ (/** @type {unknown} */ (records)));
  return { points: temporary?.points ?? null, formula };
}

/**
 * The moment a power used now ends on the world clock, or null for one with no length.
 * @param {number | null} lasts
 * @param {string} unit
 * @returns {number | null}
 */
function endOf(lasts, unit) {
  const seconds = lasts === null ? null : lengthOf(lasts, unit);
  return seconds === null ? null : game.time.worldTime + seconds;
}

/**
 * Write a power's records on each ally it was used on.
 * @param {WriteRequest} request
 * @returns {Promise<Written[] | null>} null where the seat may not use it
 */
async function writeAllies({ holder: holderUuid, itemId, from: fromUuid, activationId, said: asked, requestUserId = null }) {
  const holder = actorAt(holderUuid);
  const from = tokenAt(fromUuid);
  if (!holder || from?.actor?.uuid !== holder.uuid || !senderOwns(requestUserId, holder)) return null;
  const item = powerIn(holder, itemId);
  const reading = item && allyPowerOf(holder, item);
  if (!reading) return null;
  const may = mayEditThrows(requesterOf(requestUserId));
  const said = saidBy(reading, asked, may);
  const open = new Set(candidatesFor(from, reading, new Set(said.subjects)).filter(({ why }) => may || !why).map(({ uuid }) => uuid));
  const bonuses = reading.bonuses.map((bonus, i) => ({ ...bonus, value: said.values[i] ?? null }));
  const use = { holder, item, bonuses, graded: reading.graded, dice: said.dice, life: { activationId, dueAt: endOf(said.lasts, reading.unit) } };
  if (reading.graded && !said.dice) await ensure(HP_TABLE.doc, [HP_TABLE.table]);
  /** @type {Written[]} */
  const written = [];
  for (const uuid of new Set(said.subjects)) {
    const ally = open.has(uuid) ? tokenAt(uuid)?.actor : null;
    if (ally) written.push({ uuid, ...(await writeAlly(use, ally)) });
  }
  return written;
}

/** @type {(message: ChatMessage.Implementation | null | undefined) => AllyCard | null} */
const cardIn = (message) => /** @type {Record<string, Record<string, AllyCard | undefined> | undefined> | undefined} */ (/** @type {unknown} */ (message?.flags))?.[MODULE_ID]?.[CARD_FLAG] ?? null;

/**
 * Take back what a card wrote: that use's own records, whoever still holds them, and the use itself.
 * @param {{messageId: string, requestUserId?: string | null}} request
 */
async function undoAllies({ messageId, requestUserId = null }) {
  const { serialized } = await import("../lib/item-run.mjs");
  await serialized(messageId, async () => {
    const message = /** @type {ChatMessage.Implementation | undefined} */ (/** @type {unknown} */ (game.messages.get(messageId)));
    const card = cardIn(message);
    const holder = card && actorAt(card.holder);
    if (!message || !holder || card.undone || !senderOwns(requestUserId, holder)) return;
    const item = powerIn(holder, card.itemId);
    for (const uuid of card.subjects) {
      const ally = tokenAt(uuid)?.actor;
      /** @type {string[]} */
      const ids = ally ? activationRecordIds(recordsFrom(ally, `${card.holder}.Item.${card.itemId}`), card.activationId) : [];
      if (ally && ids.length > 0) await deleteRecords(ally, ids, managedDelete());
    }
    if (item) await giveBackUse(item, card.key, card.at);
    const content = renderRollCard({ ...card.view, note: loc("undone"), buttons: [] });
    await message.update(/** @type {ChatMessage.UpdateData} */ (/** @type {unknown} */ ({ [`flags.${MODULE_ID}.${CARD_FLAG}.undone`]: true, content })));
  });
}

/* -------------------------------------------- */
/*  The press (any seat)                         */
/* -------------------------------------------- */

/** @type {(feet: number | null) => string} */
const awayText = (feet) => (feet === null ? "" : loc("away", { feet: Math.round(feet) }));

/** @type {(name: string, label: string, value: string | number | null, type?: string) => string} */
const figureRow = (name, label, value, type = "number") =>
  `<tr><td><label for="acks-extras-ally-${name}">${esc(label)}</label></td><td><input type="${type}"${type === "number" ? " step=\"1\"" : ""} id="acks-extras-ally-${name}" name="${name}" value="${esc(value ?? "")}"></td></tr>`;

/** @typedef {Said & {allowed: number | null, used: number}} BoardSaid */

/**
 * Keep the board's figures on the ability: a changed bonus and length on its effect rows, the count beside them.
 * @param {Power} item
 * @param {Reading} reading
 * @param {import("./uses.mjs").UseCount} count
 * @param {BoardSaid} said
 */
async function keepFigures(item, reading, count, said) {
  const rows = [...rowsOf(item)];
  for (const [i, { at, value }] of reading.bonuses.entries()) {
    const flat = said.values[i] ?? null;
    if (flat !== value) rows[at] = { ...rows[at], value: { kind: "flat", flat } };
  }
  if (said.lasts !== reading.lasts) rows[reading.reachAt] = { ...rows[reading.reachAt], lastsFor: { ...rows[reading.reachAt]?.lastsFor, value: said.lasts, unit: reading.unit } };
  await item.update({ [`flags.${MODULE_ID}.${FLAG_EXTRAS}.effects`]: rows });
  await keepCount(item, count, said);
}

/**
 * The board: every figure, the count, and a tick for each ally on the scene.
 * @param {Power} item
 * @param {Reading} reading
 * @param {import("./uses.mjs").UseCount} count
 * @param {Candidate[]} candidates
 * @returns {Promise<BoardSaid | null>}
 */
async function askAllies(item, reading, count, candidates) {
  const figures = [
    ...reading.bonuses.map(({ label, value }, i) => figureRow(`bonus${i}`, label, value)),
    ...(reading.graded ? [figureRow("dice", loc("dice"), "", "text")] : []),
    figureRow("lasts", loc(`lasts.${reading.unit}`), reading.lasts),
    figureRow("allowed", loc("allowed"), count.allowed),
    figureRow("spent", loc("spent"), count.spent.length),
  ];
  const ticks = candidates.map(({ name, feet, why }, i) => `<div class="form-group"><label for="acks-extras-ally-who${i}">${esc(name)} <small>${esc([awayText(feet), why].filter(Boolean).join(", "))}</small></label><input type="checkbox" id="acks-extras-ally-who${i}" name="who${i}" value="1"${why ? "" : " checked"}></div>`);
  return askBoard({
    title: item.name,
    content: `<p class="hint">${esc(loc(reading.graded ? "hintDice" : "hint"))}</p><table class="acks-table acks-table--compact"><thead><tr><th scope="col">${esc(loc("figure"))}</th><th scope="col">${esc(loc("value"))}</th></tr></thead><tbody>${figures.join("")}</tbody></table><h4>${esc(loc("who"))}</h4>${ticks.join("") || `<p class="hint">${esc(loc("nobody"))}</p>`}`,
    once: { icon: "fa-solid fa-hand-sparkles", label: loc("once") },
    read: (valueOf) => ({
      values: reading.bonuses.map((_bonus, i) => numOrNull(valueOf(`bonus${i}`))),
      dice: (valueOf("dice") ?? "").trim(),
      lasts: numOrNull(valueOf("lasts")),
      allowed: wholeOf(valueOf("allowed")),
      used: wholeOf(valueOf("spent")) ?? count.spent.length,
      subjects: candidates.filter((_who, i) => valueOf(`who${i}`) === "1").map(({ uuid }) => uuid),
    }),
    save: (said) => keepFigures(item, reading, count, said),
  });
}

/**
 * What a click uses: the power's own figures on every ally it reaches.
 * @param {Reading} reading
 * @param {import("./uses.mjs").UseCount} count
 * @param {Candidate[]} candidates
 * @returns {BoardSaid}
 */
const ownSaid = (reading, count, candidates) => ({
  values: reading.bonuses.map(({ value }) => value),
  dice: "",
  lasts: reading.lasts,
  subjects: candidates.filter(({ why }) => !why).map(({ uuid }) => uuid),
  allowed: count.allowed,
  used: count.spent.length,
});

/**
 * What an ally's row on the card says it got.
 * @param {Written | undefined} got
 * @param {string} why
 * @param {boolean} graded
 * @returns {string}
 */
function resultText(got, why, graded) {
  if (!got) return loc("left", { why: why || loc("why.unpicked") });
  if (!graded) return loc("helped");
  return got.points === null ? loc("diceBlank") : loc("points", { points: got.points });
}

/**
 * The card as it is drawn.
 * @param {{actor: Actor.Implementation, item: Power, reading: Reading, candidates: Candidate[], said: BoardSaid, written: Written[], count: import("./uses.mjs").UseCount, used: number}} press
 * @returns {Parameters<typeof renderRollCard>[0]}
 */
function cardView({ actor, item, reading, candidates, said, written, count, used }) {
  const got = new Map(written.map((one) => [one.uuid, one]));
  const byHand = reading.bonuses.filter(({ target }) => !PART_ON[target]).map(({ label }) => label);
  const changed = reading.bonuses.flatMap(({ label, value }, i) => (said.values[i] === value ? [] : [loc("changed", { label, from: value ?? "—", to: said.values[i] ?? "—" })]));
  return {
    title: item.name,
    subtitle: actor.name,
    note: [said.lasts === null ? loc("noLength") : loc("length", { time: durationText({ amount: said.lasts, unit: reading.unit }) }), countText({ allowed: said.allowed, used, frequency: count.frequency })].join(" "),
    sections: [
      { rows: reading.bonuses.map(({ label }, i) => ({ name: label, total: said.values[i] === null || said.values[i] === undefined ? "—" : signed(said.values[i]) })), labels: { name: loc("bonus"), total: loc("each") } },
      { rows: candidates.filter(({ uuid, why }) => got.has(uuid) || why !== loc("why.untargeted")).map(({ uuid, name, feet, why }) => ({ name, detail: awayText(feet), trace: got.get(uuid)?.formula ?? "", total: resultText(got.get(uuid), why, reading.graded) })), labels: { name: loc("ally"), total: loc("result") } },
    ],
    lines: [...(byHand.length > 0 ? [loc("byHand", { what: byHand.join(", ") })] : []), ...changed],
    footnote: itemCite(/** @type {never} */ (item)),
    buttons: [{ action: UNDO_ACTION, label: loc("undo"), icon: "fa-solid fa-rotate-left", tooltip: loc("undoTip") }],
  };
}

/**
 * Use a limited ability. One that helps allies runs on those in reach, or on
 * the targeted ones, and opens the board where its dice are in no table; any other, or one whose holder has no token to measure
 * from, only spends its use.
 * @param {unknown} holder  the actor
 * @param {string} itemId
 * @param {string} key  the count's
 * @param {Event | null} [event]
 * @returns {Promise<boolean>} whether a use was spent
 */
export async function pressUse(holder, itemId, key, event = null) {
  const actor = /** @type {Actor.Implementation} */ (holder);
  const item = powerIn(actor, itemId);
  const reading = item?.isOwner ? allyPowerOf(actor, item) : null;
  const count = item && reading ? useCounts(actor, item).find((one) => one.key === key) : undefined;
  if (!item || !reading || !count) return spendUse(holder, itemId, key, event);
  const from = tokenOf(actor);
  if (!from) {
    notifyGuidance("info", loc("noToken", { name: actor.name }));
    return spendUse(holder, itemId, key, event);
  }
  if (reading.graded) await ensure(HP_TABLE.doc, [HP_TABLE.table]);
  const isBlank = reading.graded && !optTable(HP_TABLE.doc, HP_TABLE.table);
  const board = (asksBoard(event) || isBlank) && mayEditThrows(game.user);
  if (!board && count.allowed !== null && count.spent.length >= count.allowed) return spendUse(holder, itemId, key);
  const picked = new Set(Array.from(game.user.targets, ({ document }) => uuidOf(document)).filter((uuid) => uuid !== from.uuid));
  const candidates = candidatesFor(from, reading, picked);
  const said = board ? await askAllies(item, reading, count, candidates) : ownSaid(reading, count, candidates);
  if (!said) return false;
  if (said.subjects.length === 0) {
    const out = candidates.filter(({ uuid, why }) => why && picked.has(uuid)).map(({ name, why }) => `${name}: ${why}`);
    notifyGuidance("warn", [...out, loc("nobody")].join(". "));
    return false;
  }
  return useOn({ actor, item, from, reading, count, candidates, said });
}

/**
 * Write a use on the allies it reaches, spend it and post its card.
 * @param {{actor: Actor.Implementation, item: Power, from: Token, reading: Reading, count: import("./uses.mjs").UseCount, candidates: Candidate[], said: BoardSaid}} press
 * @returns {Promise<boolean>} whether a use was spent
 */
async function useOn({ actor, item, from, reading, count, candidates, said }) {
  const activationId = foundry.utils.randomID();
  const itemId = item.id ?? "";
  const written = /** @type {Written[] | null | undefined} */ (await executeAsGM(HANDLER.write, { holder: actor.uuid, itemId, from: from.uuid, activationId, said }));
  if (!written?.length) return false;
  const { at, used } = await takeUse(item, count, said.used);
  const view = cardView({ actor, item, reading, candidates, said, written, count, used });
  /** @type {AllyCard} */
  const card = { holder: actor.uuid ?? "", itemId, key: count.key, at, activationId, subjects: written.map(({ uuid }) => uuid), view, undone: false };
  await postInChatMode({ content: renderRollCard(view), speaker: ChatMessage.getSpeaker({ actor: /** @type {Actor.Stored} */ (actor) }), flags: { [MODULE_ID]: { [CARD_FLAG]: card } } });
  return true;
}

/** Answer the card's Undo and the writes a press relays. */
export function registerAllyPowers() {
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const card = cardIn(message);
    if (!card) return;
    if (!actorAt(card.holder)?.isOwner) html.querySelector(`[data-action='${UNDO_ACTION}']`)?.remove();
    bindCardButtons(html, { [`[data-action='${UNDO_ACTION}']`]: () => executeAsGM(HANDLER.undo, { messageId: message.id }) }, { failed: "an ally power's Undo failed" });
  });
  registerHandler(HANDLER.write, /** @type {Parameters<typeof registerHandler>[1]} */ (/** @type {unknown} */ (writeAllies)));
  registerHandler(HANDLER.undo, /** @type {Parameters<typeof registerHandler>[1]} */ (/** @type {unknown} */ (undoAllies)));
}
