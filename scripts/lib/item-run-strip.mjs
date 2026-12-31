// @ts-check
/* global game, Hooks, fromUuidSync, foundry, CONST */
/**
 * The "In reach of" strip a body reads on its own sheet (canvas 4, board 4c),
 * for the character sheet and the monster sheet alike. One row per reach an
 * item's bearer holds over the body's token on the scene this window views:
 * the item, its state (a save owed, one waiting for the body's moment, a
 * failed one, always on, or immune with the turns left), the source token's
 * name as core shows it to the viewer, the distance between the two tokens'
 * nearest edges, the reach, and the save's press; an engaged row also reads
 * "and n more" where other bearers of its kind cover the body, the tooltip
 * naming them as the viewer is shown them. The strip is absent where
 * nothing reaches the body, and for a seat that does not own the body.
 *
 * - `reachStripFor(actor)` is the sheet's context entry; the template is
 *   `templates/lib/item-reach-strip.hbs`.
 * - An always-on engaged reach (T10) has no raised card: its row reads the open
 *   entry the engaged card holds for this body and kind (owed, with the Save
 *   press on that card's entry), else the failed save's `lasts` record on the
 *   body (failed, with the turns left), else the immunity window (immune), else
 *   waits. Bearers of one kind collapse to one row, the nearest bearer's, with
 *   the count of the others (`more`); only engaged reaches collapse.
 * - A Save press is offered by ownership of the body's token (Foundry's own
 *   test, no role read), writes through the carrier's `pressRoll` onto the same
 *   moment-keyed entry the cards write, and is checked again by the primary
 *   GM's window on the relayed seat.
 * - A card change re-renders the open sheets of the bodies it lists. A token's
 *   move on a scene that holds a reach, or a reach Region's change, re-renders
 *   once per burst the character and monster sheets whose body has a token on
 *   that scene, which are the sheets that read the strip and the gear rows'
 *   ring counts (`installItemRunStrip`).
 */
import { FLAG_ITEM_RUN, FLAG_ROLL_MODS, FLAG_TURN_LIFE, LANG_PREFIX, MODULE_ID, AURA_BEHAVIOR_TYPE, FLAG_ITEM_RUN_CARD } from "./constants.mjs";
import { figureNumber, isEngagedActivation, readAuraConfig, readReach, reachAdmits } from "./aura-reach-logic.mjs";
import { attachedToken, behaviorsUnder } from "./regions.mjs";
import { itemCite, itemRunRowsOf, kindKeyOf, lastsRecordId } from "./item-run-logic.mjs";
import { admittedWithCount, blankTip, cardSubjectUuids, importTip, openEngagedEntryFor, rowStateOf, safeKey, stripModel, windowLeft } from "./item-run-card-logic.mjs";
import { shownTokenName } from "./engagement.mjs";
import { cardOf, pressRoll } from "./item-run.mjs";
import { messageIdFor, refusal, saveFigureOf } from "./item-run-presenter.mjs";
import { tokenEdgeGapFeet } from "./distance-units.mjs";
import { citeOf } from "./tables.mjs";
import { isMarkerActor } from "./place.mjs";
import { itemRunCards } from "./item-run-card-index.mjs";
import { roundSeconds, turnSeconds } from "./time-unit.mjs";
import { makeLoc, numOrNull, viewedTokenOf } from "./util.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { signed } from "./frame-model.mjs";
// reach-glyph.mjs imports this file back; the binding is read only inside hook callbacks, after both modules have loaded.
import { referredName } from "./item-model.mjs";

/** @typedef {import("./library.mjs").LibraryDoc} LibraryDoc */
/** @typedef {NonNullable<ReturnType<typeof readReach>>} Reach */
/** @typedef {LibraryDoc & {uuid: string, name: string, actor?: Actor.Implementation|null}} ReachItem An item as this strip reads it. */
/** @typedef {{key?: string, reach?: unknown}} ReachItemRow */
/** @typedef {"owed"|"waiting"|"failed"|"always"|"immune"} StripTag */
/** @typedef {{itemUuid: string, rowKey: string, activationId: string, subject: string, messageId: string|null, entryKey: string}} StripPress What a Save press names. */
/** @typedef {{left: number|null, leftTip: string, leftUnit?: "rounds"}} StripWindow */

/**
 * One reach's row, as the strip and the canvas readout read it.
 * @typedef {object} ReachRow
 * @property {string} key  the activation and the item row
 * @property {string} engagedKind  the item kind of an engaged reach, blank for any other
 * @property {string|null} bearerId
 * @property {string} name  the item's
 * @property {StripTag} tag
 * @property {string} source
 * @property {number|null} feet
 * @property {string} feetTip
 * @property {number|null} radius
 * @property {string} radiusTip
 * @property {string} cite
 * @property {number|null} [target]
 * @property {string} [targetTip]
 * @property {number|null} [left]
 * @property {"rounds"} [leftUnit]
 * @property {string} [leftTip]
 * @property {boolean} [timed]
 * @property {{value: string, rolls: string, tip: string}|null} [part]
 * @property {StripPress|null} [press]
 * @property {number} [more]
 * @property {string[]} [moreNames]
 */

/** @typedef {{region: RegionDocument.Implementation, behavior: RegionBehavior.Implementation}} ReachPair A Region and the aura behavior that holds the token. */

const loc = makeLoc(LANG_PREFIX);

/**
 * The tag words and the variant each wears, by state.
 * @type {Readonly<Record<string, string>>}
 */
const TAGS = Object.freeze({ owed: "danger", waiting: "ghost", failed: "danger", always: "ghost", immune: "solid" });

/**
 * The effect on an actor that grants immunity to an item kind, with its `itemRun.dueAt` and its turn-life flag, or null.
 * @param {Actor.Implementation|null|undefined} actor
 * @param {string} kindKey
 * @returns {{dueAt: number|null, turnLife: unknown}|null}
 */
function immunityOf(actor, kindKey) {
  for (const effect of actor?.effects ?? []) {
    const rollMods = scopedFlag(effect, FLAG_ROLL_MODS);
    const parts = isRecord(rollMods) ? rollMods["parts"] : undefined;
    if (effect.disabled || !Array.isArray(parts)) continue;
    if (parts.some((/** @type {unknown} */ p) => isRecord(p) && p["on"] === "immune" && Array.isArray(p["spells"]) && p["spells"].includes(kindKey))) {
      const run = scopedFlag(effect, FLAG_ITEM_RUN);
      return { dueAt: numOrNull(isRecord(run) ? run["dueAt"] : null), turnLife: scopedFlag(effect, FLAG_TURN_LIFE) ?? null };
    }
  }
  return null;
}

/**
 * The clock and fights this file reads of the game, each absent early or in a stand-in.
 * @returns {{time?: {worldTime?: number}, combats?: {get?: (id: string) => {started?: boolean}|undefined}}}
 */
function clockGame() {
  return game;
}

/**
 * The window figure a timed record's row carries: `left` and its `leftTip`, and
 * `leftUnit` where the window is counted in rounds. The record's fight is live
 * when the combat its turn-life names has started; a record outside one reads in
 * turns on the world clock. The tip names where the figure came from: the world
 * clock, or the body's own turns and what they have counted.
 *
 * @param {{dueAt: number|null, turnLife: unknown, item: ReachItem, cite: string, name: string}} p
 * @returns {StripWindow}
 */
function windowOf({ dueAt, turnLife, item, cite, name }) {
  const combatId = isRecord(turnLife) ? turnLife["combatId"] : null;
  const fightLive = typeof combatId === "string" && combatId ? clockGame().combats?.get?.(combatId)?.started === true : false;
  const win = windowLeft({ dueAt, worldTime: clockGame().time?.worldTime ?? null, turnSeconds: turnSeconds(), roundSeconds: roundSeconds(), ...(isRecord(turnLife) ? { turnLife } : {}), fightLive });
  if (!win) return { left: null, leftTip: "" };
  const tip = (/** @type {string} */ words) => [referredName(item), words, cite].filter(Boolean).join(" · ");
  if (win.unit === "turns") return { left: win.left, leftTip: tip(loc("itemRun.strip.tip.window", { turns: win.left })) };
  const words = win.by === "clock" ? loc("itemRun.strip.tip.windowClock", { rounds: win.left, name }) : loc("itemRun.strip.tip.windowTurns", { rounds: win.left, name, count: win.count, seen: win.seen });
  return { left: win.left, leftUnit: "rounds", leftTip: tip(words) };
}

/**
 * The label of a row's window: its rounds or its turns left, empty where it has none.
 * @param {{left?: number|null, leftUnit?: string}} row
 * @returns {string}
 */
function leftLabelOf(row) {
  if (row.left === null || row.left === undefined) return "";
  return row.leftUnit === "rounds" ? loc("itemRun.strip.leftRounds", { rounds: row.left }) : loc("itemRun.strip.left", { turns: row.left });
}

/**
 * The tooltip and page of a reach's radius: the imported table's row where it read one, else the item's own page alone.
 * @param {Reach} reach
 * @param {ReachItem} item
 * @returns {{radius: number|null, tip: string}}
 */
export function radiusFigure(reach, item) {
  const radius = figureNumber(reach.radius);
  /** @type {unknown} */
  const ref = reach.radius;
  const doc = isRecord(ref) ? ref["doc"] : null;
  const table = isRecord(ref) ? ref["table"] : null;
  const cite = (typeof doc === "string" && doc && typeof table === "string" && table ? citeOf(doc, table) : null) ?? itemCite(item);
  const tip = radius === null ? blankTip({ cite }) : importTip({ label: referredName(item), figure: `${radius}′`, cite });
  return { radius, tip: tip ?? "" };
}

/**
 * A raised card as the strip reads it: who it lists and what each one's latest entry came to.
 * @typedef {{subjects?: Record<string, {latest?: string}>, entries?: Record<string, {saved?: boolean}>}} StripCard
 */

/**
 * What one reach holds over one body, read once for its row.
 * @typedef {object} ReachCtx
 * @property {TokenDocument} token
 * @property {Actor.Implementation} actor
 * @property {{activationId: string, rowKey: string}} config
 * @property {ReachItem} item
 * @property {ReachItemRow} row
 * @property {Reach} reach
 * @property {boolean} engaged
 * @property {string} subject  the body's token uuid
 * @property {string|null} messageId  the raised card's, null for an engaged reach
 * @property {StripCard|null} card
 * @property {string} kindKey
 * @property {string} source  the bearer's name as the viewer is shown it
 * @property {string} cite
 * @property {ReachRow} out  the waiting row every state starts from
 */

/**
 * The item a uuid names, or null.
 * @param {string} uuid
 * @returns {ReachItem|null}
 */
function itemAt(uuid) {
  /** @type {unknown} */
  const doc = fromUuidSync(uuid);
  return isRecord(doc) ? /** @type {ReachItem} */ (doc) : null;
}

/**
 * The raised card of a message, or null.
 * @param {string} messageId
 * @returns {StripCard|null}
 */
function stripCardOf(messageId) {
  /** @type {unknown} */
  const card = cardOf(messageId).card;
  return isRecord(card) ? /** @type {StripCard} */ (card) : null;
}

/**
 * One key of this module's flag scope on an effect.
 * @param {{flags?: Record<string, unknown>}} effect
 * @param {string} key
 * @returns {unknown}
 */
function scopedFlag(effect, key) {
  const scope = effect.flags?.[MODULE_ID];
  return isRecord(scope) ? scope[key] : undefined;
}

/**
 * The reach a Region's aura behavior holds over a body's token, with what its row reads, or null where it does not name the body.
 *
 * @param {ReachPair} pair
 * @param {TokenDocument} token
 * @param {Actor.Implementation} actor
 * @returns {ReachCtx|null}
 */
function openReach({ behavior, region }, token, actor) {
  const config = readAuraConfig(behavior.system);
  const item = config ? itemAt(config.sourceUuid) : null;
  /** @type {Array<ReachItemRow|null|undefined>} */
  const rows = itemRunRowsOf(item);
  const row = rows.find((r) => r?.key === config?.rowKey);
  const reach = readReach(row?.reach);
  const bearerToken = attachedToken(region);
  const subject = token.uuid;
  if (!config || !item || !row || !reach || !bearerToken || !subject || bearerToken.id === token.id || isMarkerActor(actor)) return null;
  const engaged = isEngagedActivation(config.activationId);
  // An always-on engaged reach raises no card: its prompts live on the engaged card of the subject's moment, found by subject and kind below.
  /** @type {unknown} */
  const raisedId = engaged ? null : messageIdFor(config.activationId);
  const messageId = typeof raisedId === "string" ? raisedId : null;
  const card = messageId ? stripCardOf(messageId) : null;
  /** @type {unknown} */
  const admitted = admittedWithCount(reachAdmits({ token: bearerToken, actor: bearerToken.actor }, { token, actor }, reach.filter, { isMarker: isMarkerActor }), card, subject);
  if (admitted !== true) return null;
  const kindKey = kindKeyOf(item, row);
  const shown = shownTokenName(
    { name: bearerToken.name, displayName: bearerToken.displayName, isOwner: bearerToken.isOwner, isSecret: bearerToken.isSecret },
    CONST.TOKEN_DISPLAY_MODES,
  );
  const source = shown ?? loc("itemRun.strip.unseen");
  const gap = tokenEdgeGapFeet(bearerToken, token);
  const feet = gap === null ? null : Math.round(gap);
  const { radius, tip: radiusTip } = radiusFigure(reach, item);
  const cite = itemCite(item);
  /** @type {ReachRow} */
  const out = { key: `${config.activationId}:${config.rowKey}`, engagedKind: engaged ? kindKey : "", bearerId: bearerToken.id, name: referredName(item), tag: "waiting", source, feet, radius, radiusTip, cite, feetTip: feet === null ? "" : loc("itemRun.card.tip.distance", { feet, name: source }) };
  return { token, actor, config, item, row, reach, engaged, subject, messageId, card, kindKey, source, cite, out };
}

/**
 * The window a row carries for a record's clock.
 * @param {ReachCtx} ctx
 * @param {number|null} dueAt
 * @param {unknown} turnLife
 * @returns {StripWindow}
 */
const windowFor = ({ item, cite, token }, dueAt, turnLife) => windowOf({ dueAt, turnLife, item, cite, name: token.name });

/**
 * The row of an always-on engaged reach: the engaged card's open entry for this body and kind (owed, with the press), else the failed save's record (failed), else waiting.
 *
 * @param {ReachCtx} ctx
 * @returns {ReachRow}
 */
function engagedRow(ctx) {
  const { token, actor, item, row, config, kindKey, subject, out } = ctx;
  /** @type {{entry: unknown, messageId: unknown, entryKey: unknown}|null} */
  const asked = openEngagedEntryFor(itemRunCards(), { subjectUuid: subject, kindKey });
  if (asked) {
    // The entry names the item, row and activation it was asked of (the nearest bearer's may be another bearer's of the same kind), and the carrier's press accepts an engaged card only on the entry's own item.
    const named = isRecord(asked.entry) ? asked.entry : {};
    const itemUuid = typeof named["itemUuid"] === "string" ? named["itemUuid"] : item.uuid;
    const rowKey = typeof named["rowKey"] === "string" ? named["rowKey"] : config.rowKey;
    const activationId = typeof named["activationId"] === "string" ? named["activationId"] : config.activationId;
    const askedItem = itemAt(itemUuid) ?? item;
    /** @type {Array<ReachItemRow|null|undefined>} */
    const askedRows = itemRunRowsOf(askedItem);
    const figure = saveFigureOf(actor, askedRows.find((r) => r?.key === rowKey) ?? row, askedItem);
    const messageId = typeof asked.messageId === "string" ? asked.messageId : null;
    const entryKey = typeof asked.entryKey === "string" ? asked.entryKey : "";
    return {
      ...out,
      tag: "owed",
      target: figure.target,
      targetTip: figure.tip ?? "",
      press: token.isOwner ? { itemUuid, rowKey, activationId, subject, messageId, entryKey } : null,
    };
  }
  /** @type {{effects?: {get?: (id: string) => {flags?: Record<string, unknown>}|undefined}|null}} */
  const holder = actor;
  const lasts = holder.effects?.get?.(lastsRecordId(kindKey)) ?? null;
  if (!lasts) return out;
  const run = scopedFlag(lasts, FLAG_ITEM_RUN);
  return { ...out, tag: "failed", timed: true, ...windowFor(ctx, numOrNull(isRecord(run) ? run["dueAt"] : null), scopedFlag(lasts, FLAG_TURN_LIFE)) };
}

/**
 * The row of a standing reach: its modifier as a part, tipped with where it comes from.
 *
 * @param {ReachCtx} ctx
 * @returns {ReachRow}
 */
function standingRow({ reach, item, source, cite, out }) {
  const { feet, radius } = out;
  const value = figureNumber(reach.modifier);
  const rolls = reach.on.map((/** @type {string} */ key) => loc(`itemRun.strip.on.${key}`)).join(", ");
  const pieces = [referredName(item), loc("itemRun.strip.tip.from", { source }), feet === null ? "" : loc("itemRun.strip.tip.away", { feet }), radius === null ? "" : loc("itemRun.strip.tip.reach", { radius }), value === null ? "" : `${rolls} ${signed(value)}`, cite];
  return { ...out, tag: "always", part: value === null ? null : { value: signed(value), rolls, tip: pieces.filter(Boolean).join(" · ") } };
}

/**
 * The row of a raised reach: owed while its card holds the body's moment open, failed once a save failed there, else waiting.
 *
 * @param {ReachCtx} ctx
 * @returns {ReachRow}
 */
function raisedRow({ token, actor, item, row, config, subject, messageId, card, out }) {
  const state = card ? rowStateOf(card, subject) : "waiting";
  const entryKey = card?.subjects?.[safeKey(subject)]?.latest ?? "";
  const entry = card?.entries?.[entryKey] ?? null;
  if (state === "applied" && entry?.saved === false) return { ...out, tag: "failed" };
  if (state !== "open") return out;
  const figure = saveFigureOf(actor, row, item);
  return {
    ...out,
    tag: "owed",
    target: figure.target,
    targetTip: figure.tip ?? "",
    press: token.isOwner ? { itemUuid: item.uuid, rowKey: config.rowKey, activationId: config.activationId, subject, messageId, entryKey } : null,
  };
}

/**
 * The state, press and figures one reach holds over the body's token, or null where the reach does not name it.
 *
 * @param {ReachPair} pair
 * @param {TokenDocument} token
 * @param {Actor.Implementation} actor
 * @returns {ReachRow|null}
 */
function readReachOn(pair, token, actor) {
  const ctx = openReach(pair, token, actor);
  if (!ctx) return null;
  const immune = immunityOf(actor, ctx.kindKey);
  if (immune) return { ...ctx.out, tag: "immune", ...windowFor(ctx, immune.dueAt, immune.turnLife) };
  if (ctx.engaged) return engagedRow(ctx);
  return ctx.reach.pulse === "standing" ? standingRow(ctx) : raisedRow(ctx);
}

/**
 * One engaged kind's rows as the single row the body reads: the nearest bearer's
 * (the first on a tie), carrying `more` and `moreNames` where other bearers of
 * the kind cover the body too. A bearer counts once however many Regions or items
 * of the kind it holds, and the nearest bearer is never counted among the rest.
 *
 * @param {ReachRow[]} group  one engaged kind's rows, at least one
 * @returns {ReachRow}
 */
function collapsedKind(group) {
  const nearest = group.reduce((best, r) => ((r.feet ?? Infinity) < (best.feet ?? Infinity) ? r : best));
  /** @type {Map<string|null, string>} */
  const others = new Map();
  for (const r of [...group].sort((a, b) => (a.feet ?? Infinity) - (b.feet ?? Infinity))) {
    if (r.bearerId !== nearest.bearerId && !others.has(r.bearerId)) others.set(r.bearerId, r.source);
  }
  return others.size ? { ...nearest, more: others.size, moreNames: [...others.values()] } : nearest;
}

/**
 * Each bearer of an engaged kind holds a Region of its own over the body, but the body is asked once per kind: those rows collapse to the nearest bearer's, and every other row stands (a raised or standing reach is one row per reach, never collapsed).
 *
 * @param {ReachRow[]} rows
 * @returns {ReachRow[]}
 */
function oneRowPerEngagedKind(rows) {
  /** @type {Map<string, ReachRow[]>} */
  const groups = new Map();
  for (const r of rows) if (r.engagedKind) groups.set(r.engagedKind, [...(groups.get(r.engagedKind) ?? []), r]);
  /** @type {ReachRow[]} */
  const out = [];
  /** @type {Set<string>} */
  const placed = new Set();
  for (const r of rows) {
    if (!r.engagedKind) {
      out.push(r);
      continue;
    }
    if (placed.has(r.engagedKind)) continue;
    placed.add(r.engagedKind);
    out.push(collapsedKind(groups.get(r.engagedKind) ?? [r]));
  }
  return out;
}

/**
 * The rows of the reaches that name a body's token, one per reach and one per
 * engaged kind, with no seat test: the strip and the canvas glyph's readout
 * both read them. `select` narrows the `{region, behavior}` pairs the token
 * stands in before any row is read, so a collapse to the nearest engaged bearer
 * never lets a pair the seat is not shown hide one it is.
 *
 * @param {TokenDocument} token  The body's token.
 * @param {Actor.Implementation} actor  The body.
 * @param {(found: Array<{region: object, behavior: object}>) => Array<{region: object, behavior: object}>} [select]
 * @returns {ReachRow[]}
 */
export function reachRowsOn(token, actor, select = (found) => found) {
  const found = /** @type {ReachPair[]} */ (select(behaviorsUnder(token, AURA_BEHAVIOR_TYPE)));
  /** @type {ReachRow[]} */
  const rows = [];
  for (const pair of found) {
    const row = readReachOn(pair, token, actor);
    if (row) rows.push(row);
  }
  return oneRowPerEngagedKind(rows);
}

/**
 * One reach's row as the single line the canvas readout shows: the item (and
 * its state, where `withTag`), the source and its distance, the reach and the
 * page, the standing figure. A radius left blank drops out and the page stays.
 *
 * @param {ReachRow} row
 * @param {{withTag?: boolean}} [opts]  `withTag` adds the state and the turns left.
 * @returns {string}
 */
export function reachLineOf(row, { withTag = false } = {}) {
  const left = leftLabelOf(row);
  const state = withTag ? [loc(`itemRun.strip.tag.${row.tag}`), left].filter(Boolean).join(" · ") : "";
  const pieces = [
    state ? `${row.name} (${state})` : row.name,
    `${row.source}${row.feet === null ? "" : `, ${row.feet}′ ${loc("itemRun.strip.away")}`}`,
    row.radius === null ? "" : `${loc("itemRun.strip.reach")} ${row.radius}′`,
    row.cite,
    row.part ? `${row.part.rolls} ${row.part.value}` : "",
    row.more !== undefined && row.more > 0 ? loc("itemRun.strip.more", { n: row.more }) : "",
  ];
  return pieces.filter(Boolean).join(" · ");
}

/**
 * The strip model for a body, localized, or null where the strip is absent: the
 * seat does not own the body, the body has no token on the viewed scene, or no
 * reach names it.
 *
 * @param {Actor.Implementation|null|undefined} actor
 * @returns {{title: string, hint: string, count: number, saveLabel: string, saveTip: string, rows: object[]}|null}
 */
export function reachStripFor(actor) {
  if (!actor?.isOwner) return null;
  /** @type {unknown} */
  const viewed = viewedTokenOf(actor);
  if (!viewed) return null;

  const token = /** @type {TokenDocument} */ (viewed);
  const strip = stripModel(reachRowsOn(token, actor));
  if (!strip.count) return null;
  return {
    title: loc("itemRun.strip.title"),
    hint: loc("itemRun.strip.hint", { count: strip.count }),
    count: strip.count,
    saveLabel: loc("itemRun.card.save"),
    saveTip: loc("itemRun.card.saveTip"),
    rows: strip.rows.map((r) => ({
      ...r,
      tagLabel: loc(`itemRun.strip.tag.${r.tag}`),
      tagVariant: TAGS[r.tag],
      tagTip: loc(`itemRun.strip.tagTip.${r.timed ? "failedTimed" : r.tag}`),
      leftLabel: leftLabelOf(r),
      hasFeet: r.feet !== null,
      hasRadius: r.radius !== null,
      hasTarget: r.target !== null,
      ...(r.more !== undefined && r.more > 0 ? { moreLabel: loc("itemRun.strip.more", { n: r.more }), moreTip: (r.moreNames ?? []).join(", ") } : {}),
    })),
  };
}

/**
 * The strip's Save press, from the sheet: the seat must own the body's token, and the carrier checks again on the relayed seat.
 * @param {{dataset?: DOMStringMap}|null|undefined} button
 * @param {Event|null} [event] the press
 */
export async function pressStripSave(button, event = null) {
  const d = button?.dataset ?? {};
  /** @type {unknown} */
  const token = fromUuidSync(d["subject"] ?? "");
  if (!isRecord(token) || token["isOwner"] !== true) {
    refusal("notOwner");
    return undefined;
  }
  const out = await pressRoll({ itemUuid: d["itemUuid"] ?? "", rowKey: d["rowKey"] ?? "", activationId: d["activationId"] ?? "", subject: d["subject"] ?? "", messageId: d["messageId"] ?? "", entryKey: d["entryKey"] ?? "" }, { ask: true, event });
  if (!out.ok) {
    if (out.reason !== "closed") refusal(out.reason);
    return undefined;
  }
  return out;
}

/** @typedef {{uuid?: string, parent?: {id?: string}|null}} BodyToken */
/** @typedef {{isToken?: boolean, token?: BodyToken|null, getActiveTokens?: (linked?: boolean, document?: boolean) => BodyToken[]}} SheetBody The actor a sheet shows, as this file reads it. */

/**
 * The body a window shows, or null where it shows no actor.
 * @param {{document?: unknown}} app
 * @returns {SheetBody|null}
 */
function actorOf(app) {
  const doc = app.document;
  return isRecord(doc) && doc["documentName"] === "Actor" ? /** @type {SheetBody} */ (doc) : null;
}

/** @typedef {{rendered?: boolean, document?: unknown, options?: {classes?: string[]}, render: () => unknown}} OpenApp */

/**
 * The open app windows, as the registry holds them.
 * @returns {Iterable<OpenApp>}
 */
function openApps() {
  return appsIn(foundry.applications.instances);
}

/**
 * The windows of a registry that may be absent or bare.
 * @param {{values?: () => Iterable<OpenApp>}|undefined} registry
 * @returns {Iterable<OpenApp>}
 */
function appsIn(registry) {
  return registry?.values?.() ?? [];
}

/**
 * Re-render the open actor sheets whose body stands among `tokenUuids`.
 * @param {Set<unknown>} tokenUuids
 */
function refreshSheets(tokenUuids) {
  for (const app of openApps()) {
    const doc = actorOf(app);
    if (!app.rendered || !doc) continue;
    const mine = doc.isToken ? [doc.token?.uuid] : (doc.getActiveTokens?.(false, true) ?? []).map((t) => t.uuid);
    if (mine.every((uuid) => !(uuid !== undefined && tokenUuids.has(uuid)))) continue;
    app.render();
  }
}

/** The window classes of the sheets that read a body's reach: the strip, and the gear rows' ring counts. */
const READER_SHEET_CLASSES = Object.freeze(["acks-extras-character-sheet", "acks-extras-monster"]);

/** The milliseconds a burst of token moves and Region writes is gathered for before the sheets are re-rendered. */
const REACH_SETTLE_MS = 100;

/**
 * The scenes whose reach readers wait to be re-rendered, and the timer that runs them.
 * @type {Set<string>}
 */
const pendingScenes = new Set();
/** @type {ReturnType<typeof setTimeout>|null} */
let settleTimer = null;

/**
 * Whether a Region holds an aura behavior, the mark of a reach.
 * @param {{behaviors?: Iterable<{type?: string}>|null}|null|undefined} region
 * @returns {boolean}
 */
const isReachRegion = (region) => [...(region?.behaviors ?? [])].some((behavior) => behavior.type === AURA_BEHAVIOR_TYPE);

/** Re-render the open reader sheets whose body has a token on one of the pending scenes, then forget the scenes. */
function renderReaders() {
  settleTimer = null;
  const sceneIds = new Set(pendingScenes);
  pendingScenes.clear();
  for (const app of openApps()) {
    const doc = actorOf(app);
    if (!app.rendered || !doc || READER_SHEET_CLASSES.every((name) => !app.options?.classes?.includes(name))) continue;
    const tokens = doc.isToken ? [doc.token] : (doc.getActiveTokens?.(false, true) ?? []);
    if (tokens.some((token) => sceneIds.has(token?.parent?.id ?? ""))) app.render();
  }
}

/**
 * Queue the reader sheets of a scene for one render at the end of the settle window.
 * @param {{id?: string|null}|null|undefined} scene
 */
function queueReaders(scene) {
  if (!scene?.id) return;
  pendingScenes.add(scene.id);
  settleTimer ??= setTimeout(renderReaders, REACH_SETTLE_MS);
}

/**
 * Re-render the open sheet of the actor that carries an item, by the item's uuid.
 * @param {string} itemUuid
 */
function refreshItemSheets(itemUuid) {
  const actor = itemAt(itemUuid)?.actor ?? null;
  if (!actor) return;
  for (const app of openApps()) if (app.rendered && app.document === actor) app.render();
}

/**
 * The raised card a chat message stores, or null.
 * @param {{flags?: Record<string, unknown>}|null|undefined} message
 * @returns {{itemUuid?: string}|null}
 */
function raisedCardOf(message) {
  const scope = message?.flags?.[MODULE_ID];
  const card = isRecord(scope) ? scope[FLAG_ITEM_RUN_CARD] : null;
  return isRecord(card) ? /** @type {{itemUuid?: string}} */ (card) : null;
}

let installed = false;

/** Register the hooks that keep an open sheet's strip current: a raised card's change, a token's move and a Region's making or lifting. */
export function installItemRunStrip() {
  if (installed) return;
  installed = true;
  Hooks.on("updateChatMessage", (message) => {
    const card = raisedCardOf(message);
    if (!card) return;
    refreshSheets(new Set(cardSubjectUuids(card)));
    if (card.itemUuid) refreshItemSheets(card.itemUuid);
  });
  // A raised item's row on its bearer's sheet counts the card's listed bodies, and the card is posted after the write that raised the item.
  /** @type {(message: ChatMessage) => void} */
  const onCardPosted = (message) => {
    const card = raisedCardOf(message);
    if (card?.itemUuid) refreshItemSheets(card.itemUuid);
  };
  Hooks.on("createChatMessage", onCardPosted);
  Hooks.on("deleteChatMessage", onCardPosted);
  // A move reaches a sheet only where its scene holds a reach; a reach Region's own change reaches it even when that was the scene's last.
  Hooks.on("updateToken", (token, change) => {
    if (["x", "y", "width", "height", "hidden"].some((key) => key in change) && sceneHasReach(token.parent)) queueReaders(token.parent);
  });
  /** @type {(region: RegionDocument) => void} */
  const onRegionChanged = (region) => {
    if (isReachRegion(region)) queueReaders(region.parent);
  };
  Hooks.on("createRegion", onRegionChanged);
  Hooks.on("deleteRegion", onRegionChanged);
  Hooks.on("updateRegion", onRegionChanged);
}

/** @typedef {import("./reach-glyph.mjs").ReachScene} ReachScene */

/**
 * Whether a scene holds any Region carrying the aura behavior.
 * @param {ReachScene | null | undefined} scene
 * @returns {boolean}
 */
export function sceneHasReach(scene) {
  for (const region of scene?.regions ?? []) {
    for (const behavior of region.behaviors ?? []) if (behavior.type === AURA_BEHAVIOR_TYPE) return true;
  }
  return false;
}
