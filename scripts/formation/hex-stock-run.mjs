/* global game, ui, foundry, Hooks, Roll */
/**
 * A hex's stock, read and written: the half of the hex stock that touches the
 * map, the dice and the Judge. The procedure is [hex-stock.mjs](./hex-stock.mjs);
 * this file finds the hex, keeps the record on the scene, rolls the survey and
 * talks through dialogs and chat cards.
 *
 * The stock lives in one scene flag, `flags["acks-extras"].hexStock`, keyed by
 * `hexStockKey`. Every write names exactly one key of it, so two hexes never
 * share an update. The record under a key is written as a forced replacement
 * and cleared with a forced deletion: an ordinary update merges, which keeps a
 * restocked hex's old finds and search credit standing.
 *
 * The hex is the TRUE hex: the position comes from the party's true-position
 * token when a lost episode keeps one, else from its own token. The one reader
 * that takes the BELIEVED hex (the party token's) is `foundPointsView`, since a
 * player is shown only what the party believes.
 */
import { MODULE_ID } from "./constants.mjs";
import { makeLoc, docOf, elementOf, escape as esc, unset } from "../lib/util.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { tokenCentre } from "../lib/token-centre.mjs";
import { calendarDayOf, clockReading, dayOfWorldTime } from "../lib/world-time.mjs";
import { hexLabelFromOffset, isHexScene } from "../battlemap/terrain-paint.mjs";
import { optTable } from "../lib/tables.mjs";
import { getFormation, getMemberActor, getPartyScene, getPartyToken, realMembers } from "./formation-model.mjs";
import { holdsAbility } from "./ability-bridge.mjs";
import { TERRITORY_KEYS } from "./travel.mjs";
import { travelOf, trueTravelOf } from "./travel-state.mjs";
import { lostOf } from "./lost.mjs";
import { episodeScene } from "./lost-episode.mjs";
import { truePositionToken } from "./shadow.mjs";
import { ENCOUNTERS_DOC, ENCOUNTER_TERRAINS } from "./encounters.mjs";
import { formationSets, refuseAnswer, sayUnloaded } from "./rules.mjs";
import { encounterTerrainOf } from "../lib/encounter-terrains.mjs";
import { surveyOutcome, surveySpec } from "./searching.mjs";
import { autoVerdict, naturalDecidedLine, rollThrow } from "../lib/throws.mjs";
import { signed } from "../lib/frame-model.mjs";
import { traceLine } from "../lib/roll-dialog.mjs";
import { askThrow, editedThrow, savedChange } from "../lib/throw-dialog.mjs";
import { isParty } from "./party-record.mjs";
import { tableTip } from "./figure-tip.mjs";
import { conditionsOf } from "./weather.mjs";
import { weatherEffects, throwPenalty } from "./weather-effects.mjs";
import { announce } from "./announce.mjs";
import { addSighting, closeSurveySighting, surveySightingFor } from "./sighting-store.mjs";
import { placeTokenAt } from "./place-token.mjs";
import {
  creditSearch, falseCount, hexStockKey, markFound, recordAssessment, stockHex, stockSummary, unfoundPoints,
} from "./hex-stock.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

const loc = makeLoc("ACKS-FORMATION");

/** The scene flag every hex's stock is kept under. */
export const STOCK_FLAG = "hexStock";

/** The template the stocking dialog renders. */
const DIALOG_TEMPLATE = `modules/${MODULE_ID}/templates/formation/hex-stock-dialog.hbs`;

const worldNow = () => Number(game.time?.worldTime) || 0;
const hasOwn = (obj, key) => Boolean(obj) && Object.hasOwn(obj, key);
const flagPath = (key) => `flags.${MODULE_ID}.${STOCK_FLAG}.${key}`;

/* -------------------------------------------- */
/*  Where the party really is                   */
/* -------------------------------------------- */

/**
 * The hex the party really stands in: `{ scene, key, label, center, offset,
 * astray }`, or null when there is no scene or no key to file a stock under.
 *
 * On a hex scene the cell comes from the true-position token's centre — the
 * shadow's while a lost episode is open, the party token's otherwise, as every
 * other reader of the truth has it; on any other scene, or with no token, the
 * key is the journey's typed hex label and `center` and `offset` are null.
 * `astray` is true while a lost episode is walking the party somewhere its
 * marker does not say.
 */
export function trueHexOf(formation) {
  const scene = episodeScene(formation) ?? getPartyScene(formation);
  if (!scene) return null;
  const lost = lostOf(travelOf(formation));
  const astray = lost.active;
  const token = truePositionToken(scene, formation, { open: Boolean(lost.phase) });
  if (token && isHexScene(scene)) {
    const center = tokenCentre(token, scene);
    const offset = scene.grid.getOffset(center);
    const key = hexStockKey({ offset });
    if (key) return { scene, key, label: hexLabelFromOffset(offset), center, offset, astray };
  }
  const label = travelOf(formation).hex.label;
  const key = hexStockKey({ label });
  return key ? { scene, key, label, center: null, offset: null, astray } : null;
}

/* -------------------------------------------- */
/*  The record on the scene                     */
/* -------------------------------------------- */

/** The stock record under `key` on `scene`, or null. */
export function readStock(scene, key) {
  return scene?.getFlag?.(MODULE_ID, STOCK_FLAG)?.[key] ?? null;
}

/** Write one hex's record, replacing whatever stood under its key. */
export function writeStock(scene, key, record) {
  return scene.update({ [flagPath(key)]: foundry.data.operators.ForcedReplacement.create(record) });
}

/** Delete one hex's record and nothing else under the flag. */
export function clearStock(scene, key) {
  return scene.update({ [flagPath(key)]: unset() });
}

/** Read the record, run `edit` over it, write the result back; null when the hex is not stocked. */
async function amendStock(formation, edit) {
  const here = trueHexOf(formation);
  const record = here ? readStock(here.scene, here.key) : null;
  if (!record?.stocked) return null;
  const next = edit(record, here);
  if (!next) return null;
  await writeStock(here.scene, here.key, next);
  return next;
}

/* -------------------------------------------- */
/*  Stocking                                    */
/* -------------------------------------------- */

/**
 * Roll a stock for the formation's true hex from dialog inputs and keep it.
 * `terrain` is an encounter-terrain pick (its lairs row is resolved here),
 * `judgeCount` a count typed by the Judge, and `rng` an optional [0, 1)
 * source. Resolves `{ ok: true, record, key }` once written, `{ ok: false,
 * noScene: true }` with no hex to file it under, or the pure procedure's
 * refusal untouched (`needsCount`, `needsSubstitution`), or `{ ok: false,
 * refused: "tablesUnloaded" }` where the encounter tables did not load. A
 * party with no hex to file it under loads nothing.
 */
export async function stockFromInputs(formation, inputs = {}) {
  const here = trueHexOf(formation);
  if (!here) return { ok: false, noScene: true };
  return stockWithTables(formation, here, inputs);
}

/** The stocking with the lairs and the encounter chain's tables in hand (the `stock` set). */
const stockWithTables = formationSets.stock.command(async (formation, here, { terrain, territory, substitute, judgeCount, rng } = {}) => {
  const result = stockHex({
    row: ENCOUNTER_TERRAINS[terrain]?.lairs ?? null,
    terrain, territory, substitute, judgeCount,
    ...(rng ? { rng } : {}),
    now: worldNow(),
    mintId: foundry.utils.randomID,
    label: here.label,
  });
  if (!result.ok) return result;
  await writeStock(here.scene, here.key, result.record);
  return { ok: true, record: result.record, key: here.key };
}, { refuse: refuseAnswer });

/** The dialog's template context for the given field values. */
function dialogContext(values, needs) {
  const dice = optTable(ENCOUNTERS_DOC, "lairsPerHex");
  const rowDice = (key) => {
    const row = ENCOUNTER_TERRAINS[key]?.lairs ?? null;
    return row == null ? null : (dice?.[row] ?? null);
  };
  const dicePicked = rowDice(values.terrain);
  return {
    seed: foundry.utils.randomID(),
    terrains: Object.entries(ENCOUNTER_TERRAINS).map(([key, cfg]) => ({
      key,
      label: rowDice(key) ? `${game.i18n.localize(cfg.label)} (${rowDice(key)})` : game.i18n.localize(cfg.label),
      selected: key === values.terrain,
    })),
    territories: TERRITORY_KEYS.map((key) => ({
      key, label: loc(`travel.territory.${key}`), selected: key === values.territory,
    })),
    substitute: Boolean(values.substitute),
    count: values.judgeCount ?? "",
    dice: dicePicked,
    countRequired: Boolean(needs) || dicePicked == null,
    needsCount: Boolean(needs?.needsCount),
  };
}

/** One pass of the stocking dialog; the picked inputs, or `false` on cancel. */
async function askStockInputs(values, needs) {
  const content = await foundry.applications.handlebars.renderTemplate(DIALOG_TEMPLATE, dialogContext(values, needs));
  return foundry.applications.api.DialogV2.wait({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title: loc("hexStock.dialog.title"), icon: "fa-solid fa-map-location-dot" },
    content,
    buttons: [
      {
        action: "stock", label: loc("hexStock.dialog.submit"), default: true,
        callback: (_event, button) => {
          const f = button.form.elements;
          const typed = String(f.judgeCount?.value ?? "").trim();
          return {
            terrain: f.terrain.value,
            territory: f.territory.value,
            substitute: Boolean(f.substitute?.checked),
            judgeCount: typed === "" ? null : Number(typed),
          };
        },
      },
      // `false`, never null: core resolves a nullish callback result to the button's action string.
      { action: "cancel", label: game.i18n.localize("COMMON.Cancel"), callback: () => false },
    ],
  });
}

/**
 * The Judge stocks the party's hex: a confirm first when it is already
 * stocked, then the dialog, asked again for a count when the table cannot give
 * one. Resolves the `stockFromInputs` result, or null on a cancel.
 */
export async function openStockDialog(formation) {
  if (!game.user?.isGM) return null;
  const here = trueHexOf(formation);
  if (!here) {
    notifyGuidance("warn", loc("hexStock.noScene"));
    return null;
  }
  if (readStock(here.scene, here.key)?.stocked) {
    const replace = await foundry.applications.api.DialogV2.confirm({
      classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
      window: { title: loc("hexStock.restock") },
      content: `<p>${esc(loc("hexStock.restockConfirm", { hex: here.label }))}</p>`,
    });
    if (!replace) return null;
  }
  // The dialog is a console: it draws the lairs' dice from the stocking tables, loaded as it opens.
  await formationSets.stock.load();
  if (!formationSets.stock.inHand()) {
    sayUnloaded();
    return null;
  }
  // The dialog opens on the country the party really stands in, as the encounter throws read it.
  const t = trueTravelOf(formation);
  let values = { terrain: encounterTerrainOf(t), territory: t.territory, substitute: false, judgeCount: null };
  let needs = null;
  for (;;) {
    const picked = await askStockInputs(values, needs);
    if (!picked) return null;
    const result = await stockFromInputs(formation, picked);
    if (result.refused) sayUnloaded();
    if (result.ok || result.refused || !(result.needsCount || result.needsSubstitution)) return result;
    if (result.needsCount) notifyGuidance("warn", loc("hexStock.dialog.needsCount"));
    values = picked;
    needs = result;
  }
}

/* -------------------------------------------- */
/*  Points                                      */
/* -------------------------------------------- */

/** Add a point the Judge placed by hand to the party's stocked hex. Resolves the record, or null. */
export function addPlacedPoint(formation, { name = "", note = "" } = {}) {
  return amendStock(formation, (record) => ({
    ...record,
    points: [...record.points, {
      id: foundry.utils.randomID(), kind: "placed", name: String(name ?? ""), sub: null, rarity: null,
      creature: null, draw: null, found: {}, placeUuid: null, note: String(note ?? ""),
    }],
  }));
}

/** Take one point out of the party's stocked hex. Resolves the record, or null. */
export function removePoint(formation, pointId) {
  return amendStock(formation, (record) => ({ ...record, points: record.points.filter((p) => p.id !== pointId) }));
}

/** Mark a point found by this formation, now. Resolves the record, or null. */
export function markPointFound(formation, pointId) {
  return amendStock(formation, (record) => markFound(record, pointId, formation.id, worldNow()));
}

/**
 * Mark a point found in the hex a search card names, wherever the party
 * stands now. Resolves the record, or null when the scene, the stock or the
 * point is gone.
 */
export async function markPointFoundAt(sceneId, key, formationId, pointId) {
  const scene = game.scenes?.get(sceneId);
  const record = scene ? readStock(scene, key) : null;
  if (!record?.stocked || !record.points?.some((p) => p.id === pointId)) return null;
  const next = markFound(record, pointId, formationId, worldNow());
  await writeStock(scene, key, next);
  return next;
}

/** Credit this formation with a search throw that beat the target in the party's hex. Resolves the record, or null. */
export function creditSearchHere(formation) {
  return amendStock(formation, (record) => creditSearch(record, formation.id));
}

/**
 * Make a point a place: a location actor with its token at the hex centre,
 * hidden while no formation has found the point. Refused while the party is
 * astray (a place made at the true hex would reveal where the party really
 * is) and when the hex has no centre.
 * Resolves the actor, or null.
 */
export async function placeFromPoint(formation, pointId) {
  if (!game.user?.isGM) return null;
  const here = trueHexOf(formation);
  const record = here ? readStock(here.scene, here.key) : null;
  const point = record?.points?.find((p) => p.id === pointId);
  if (!point) return null;
  if (here.astray) {
    notifyGuidance("warn", loc("hexStock.astray"));
    return null;
  }
  if (!here.center) {
    notifyGuidance("warn", loc("hexStock.noScene"));
    return null;
  }
  if (docOf(point.placeUuid)) {
    notifyGuidance("warn", loc("hexStock.alreadyPlaced"));
    return null;
  }
  const parent = globalThis.acksExtras?.location?.scenes?.locationOfScene?.(here.scene) ?? null;
  const actor = await placeTokenAt({
    scene: here.scene, x: here.center.x, y: here.center.y,
    name: point.name || loc(`hexStock.kinds.${point.kind}`),
    text: point.note ?? "",
    parentUuid: parent?.uuid ?? "",
    hidden: !Object.keys(point.found ?? {}).length,
  });
  if (!actor) return null;
  await writeStock(here.scene, here.key, {
    ...record, points: record.points.map((p) => (p.id === pointId ? { ...p, placeUuid: actor.uuid } : p)),
  });
  return actor;
}

/* -------------------------------------------- */
/*  Land surveying                              */
/* -------------------------------------------- */

/** The first member of the order whose actor holds Land Surveying, or null. */
export function surveyorOf(formation) {
  for (const member of realMembers(formation)) {
    const actor = getMemberActor(member);
    if (holdsAbility(actor, "kw:landsurveying", /land\s*surveying/i)) return actor;
  }
  return null;
}

/** A whispered Judge card: a heading, bullet lines, and trailing markup (already escaped). Resolves the message. */
function whisperCard(lines, tail = "") {
  return postToJudges({
    speaker: { alias: loc("hexStock.survey.speaker") },
    content: `<div class="acks-extras-search-card"><h3>${esc(loc("hexStock.survey.title"))}</h3>`
      + `<ul>${lines.map((l) => (l?.hint ? `<li><span class="hint">${esc(l.hint)}</span></li>` : `<li>${esc(l)}</li>`)).join("")}</ul>${tail}</div>`,
  });
}

/** @typedef {{stocked?: boolean, searches?: Record<string, number>, points?: unknown, count?: unknown}} StockRecord What a survey reads of a hex's record. */

/**
 * The surveying throw priced on the party's true hex as its record stands: this formation's own successful searches there and the sky.
 */
function surveySpecOf(formation, record) {
  const t = travelOf(formation);
  const fx = weatherEffects(conditionsOf(t.weather), { terrain: t.ground });
  return surveySpec({
    priorSuccesses: Number(record.searches?.[formation.id]) || 0,
    weather: throwPenalty(fx, "landSurveying"),
  });
}

/**
 * What a surveying throw's bonus is made of, a line each: the searches made here and the sky.
 * @param {{bonus: number, parts?: {key: string, value: number}[]}} spec
 * @returns {string[]}
 */
function surveyLines(spec) {
  const sky = spec.parts?.find((p) => p.key === "weather")?.value ?? 0;
  const earned = spec.bonus - sky;
  return [
    earned === 0 ? "" : loc("hexStock.survey.earned", { value: signed(earned) }),
    sky === 0 ? "" : loc("hexStock.weather", { value: signed(sky) }),
  ].filter(Boolean);
}

/**
 * The Judge's override board for a surveying throw, a saved change kept on the surveyor. With
 * nothing to throw it asks nothing, and the press says why (`surveyHex`).
 * @param {unknown} formation
 * @param {unknown} [event]
 * @returns {Promise<import("../lib/throw-dialog.mjs").ThrowEdit|null>} null when the board was closed or saved
 */
export async function askSurvey(formation, event = null) {
  if (!isParty(formation)) return {};
  const here = trueHexOf(formation);
  /** @type {StockRecord|null} */
  const record = here ? readStock(here.scene, here.key) : null;
  const surveyor = surveyorOf(formation);
  const spec = record?.stocked && surveyor ? surveySpecOf(formation, record) : null;
  if (!spec?.ok) return {};
  return askThrow({ title: loc("hexStock.survey.title"), name: surveyor.name, source: surveyLines(spec).join(" "), modifier: spec.bonus, target: spec.target, holder: surveyor, id: "survey", event });
}

/**
 * One Land Surveying attempt on the party's stocked hex, whispered to the
 * Judge. The surveyor is the first member of the order with the proficiency
 * and the throw carries the bonus earned by this formation's own successful
 * searches here. An unmodified die at or under the imported misread edge
 * reads wrong (`falseCount`; the card asks the Judge when no false count can
 * be rolled; RR ch. 6, "Land Surveying"), a success reads true, anything
 * else tells nothing and leaves no assessment, so a later hour tries again.
 * With `auto` the attempt is skipped when this formation already holds an
 * assessment. `edit` is what a hand changed before the throw. Resolves `{ outcome, told, trustworthy }`, or null when nothing
 * was thrown.
 */
export async function surveyHex(formation, { auto = false, edit = null } = {}) {
  if (!game.user?.isGM) return null;
  const here = trueHexOf(formation);
  const record = here ? readStock(here.scene, here.key) : null;
  if (!record?.stocked) return null;
  if (auto && record.assessments?.[formation.id]) return null;

  if (!surveyorOf(formation)) {
    await whisperCard([loc("hexStock.noSurveyor")]);
    return null;
  }
  const spec = surveySpecOf(formation, record);
  if (!spec.ok) {
    // A press that throws nothing still answers the Judge; an hourly attempt stays quiet.
    if (!auto) await whisperCard([loc("hexStock.survey.notImported")]);
    return null;
  }

  const { asked, target, changed } = editedThrow({ modifier: spec.bonus, target: spec.target }, edit, savedChange(surveyorOf(formation), "survey"));
  const { roll, natural, total } = await rollThrow({ parts: [spec.bonus], asked });
  // Only a Land Surveying holder throws, so the throw is a proficient one.
  const outcome = surveyOutcome({
    natural, total, target, misread: spec.misread, auto: autoVerdict(natural, { proficient: true }),
  });
  const truth = Array.isArray(record.points) ? record.points.length : (Number(record.count) || 0);

  let told = null;
  let trustworthy = null;
  if (outcome.state === "assessed") {
    told = truth;
    trustworthy = true;
  } else if (outcome.state === "misread") {
    told = falseCount({ record, truth }).n ?? null;
    trustworthy = false;
  }

  const lines = [loc("hexStock.survey.throw", { total: roll.total, target })];
  lines.push({ hint: traceLine(roll) });
  if (changed) lines.push({ hint: changed });
  // A misread is the band's own verdict, not the general rule's, so it takes no line.
  const decided = outcome.state === "misread"
    ? null
    : naturalDecidedLine({ natural, total: roll.total, target, success: outcome.state === "assessed" });
  if (decided) lines.push({ hint: decided });
  lines.push(...surveyLines(spec));
  lines.push(loc(`hexStock.survey.${outcome.state}`));
  let tail = "";
  if (outcome.reveals) {
    lines.push(loc("hexStock.survey.truth", { count: truth }));
    if (told == null) {
      lines.push(loc("hexStock.survey.askJudge"));
    } else {
      lines.push(loc("hexStock.survey.told", { count: told }));
      tail = `<button type="button" class="acks-extras-hex-tell" data-formation-id="${esc(formation.id)}" data-told="${esc(told)}">`
        + `${esc(loc("hexStock.survey.tell"))}</button>`;
    }
    await writeStock(here.scene, here.key, recordAssessment(record, formation.id, { told, trustworthy, at: worldNow() }));
  }
  const message = await whisperCard(lines, tail);
  await addSighting(formation, {
    kind: "search",
    summary: "survey",
    secret: true,
    messageId: message?.id ?? null,
    data: { state: outcome.state, reveals: Boolean(outcome.reveals), told },
  });
  return { outcome: outcome.state, told, trustworthy };
}

/**
 * Tell the party what the surveyor reckons: one public line, the same shape
 * whether the count is true or false, and the feed's public entry for it. The
 * Judge-only entry that held the count is marked told, and that mark is what
 * refuses a second telling: the entry is named by `sightingId`, else by the
 * `messageId` of the card pressed, so one told survey leaves another's card
 * live. A press already in flight for the same entry is refused too. Resolves
 * true once posted, false when the formation is gone or the count was told.
 * @param {string} formationId
 * @param {number|string} told
 * @param {{sightingId?: string|null, messageId?: string|null}} [by]
 */
export async function tellParty(formationId, told, { sightingId = null, messageId = null } = {}) {
  const formation = getFormation(formationId);
  if (!formation) return false;
  const entry = surveySightingFor(formation, { id: sightingId, messageId, told });
  if (entry?.revealed) return false;
  const key = `${formationId}:${entry?.id ?? `told${Number(told)}`}`;
  if (tellsInFlight.has(key)) return false;
  tellsInFlight.add(key);
  try {
    const message = await announce(formation, loc("hexStock.survey.public", { count: Number(told) }));
    await addSighting(formation, { kind: "search", summary: "surveyTold", data: { count: Number(told) }, messageId: message?.id ?? null });
    await closeSurveySighting(formation, entry);
    return true;
  } finally {
    tellsInFlight.delete(key);
  }
}

/** The tellings under way on this client, so a second press before the first has marked its entry posts nothing. */
const tellsInFlight = new Set();

/* -------------------------------------------- */
/*  Chat-card buttons                           */
/* -------------------------------------------- */

/**
 * Bind the survey card's Tell the party button and a candidate list's Found
 * button on render. GM only, because both write the map. Bound on render
 * rather than inline: chat content is markup, and a handler has to be
 * attached to the element core builds from it.
 */
export function installHexStockCardActions() {
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const root = elementOf(html);
    if (!root || !game.user?.isGM) return;
    // The card's own survey entry carries whether it was told; a render draws the button from that.
    for (const button of root.querySelectorAll(".acks-extras-hex-tell")) {
      const formation = getFormation(button.dataset.formationId);
      if (formation && message?.id && surveySightingFor(formation, { messageId: message.id })?.revealed) button.disabled = true;
    }
    bindCardButtons(root, {
      ".acks-extras-hex-tell": (button) => tellParty(button.dataset.formationId, button.dataset.told, { messageId: message?.id }),
      ".acks-extras-hex-found": (button) => {
        const { formationId, pointId, sceneId, hexKey } = button.dataset;
        if (sceneId && hexKey) return markPointFoundAt(sceneId, hexKey, formationId, pointId);
        const formation = getFormation(formationId);
        return formation ? markPointFound(formation, pointId) : null;
      },
    }, { busy: false, spent: (result) => result !== null, failed: "hex stock card action failed" });
  });
}

/* -------------------------------------------- */
/*  The panel's view                            */
/* -------------------------------------------- */

/**
 * The "This hex" block's view model, or null for a player. `points` carry
 * `found` for THIS formation and `foundByAny` for any; a hex with no scene or
 * no key reads `noScene` and an empty summary. The summary's `stockedDay` is
 * the calendar's (null on a clock that keeps none); `stockedAgo` is how many
 * calendar days ago that was, counted from today, and `stockedLine` says it
 * ("Stocked today", "yesterday", "N days ago"). See docs/formation/DECISIONS.md,
 * "The day is keyed twice, the stock says its age, and the card's Begin is the throw's own opening".
 */
export function hexStockView(formation) {
  if (!game.user?.isGM) return null;
  const here = trueHexOf(formation);
  const record = here ? readStock(here.scene, here.key) : null;
  const clock = clockReading();
  const secondsPerDay = clock ? clock.hoursPerDay * clock.secondsPerHour : null;
  const summary = stockSummary(record, { secondsPerDay });
  const today = calendarDayOf(game.time?.worldTime, secondsPerDay);
  const stockedAgo = summary.stocked && summary.stockedDay != null && today != null ? Math.max(0, today - summary.stockedDay) : null;
  const stockedLine = stockedAgo == null
    ? ""
    : stockedAgo === 0 ? loc("hexStock.stockedToday") : stockedAgo === 1 ? loc("hexStock.stockedYesterday") : loc("hexStock.stockedAgo", { days: stockedAgo });
  const points = (record?.points ?? []).map((p) => ({
    id: p.id,
    kind: p.kind,
    kindLabel: loc(`hexStock.kinds.${p.kind}`),
    name: p.name ?? "",
    found: hasOwn(p.found, formation.id),
    foundByAny: Object.keys(p.found ?? {}).length > 0,
    placeUuid: p.placeUuid ?? null,
    note: p.note ?? "",
  }));
  return {
    key: here?.key ?? null,
    label: here?.label ?? "",
    noScene: !here,
    astray: here?.astray ?? lostOf(travelOf(formation)).active,
    summary,
    countTip: summary.upTo ? tableTip(ENCOUNTERS_DOC, ["lairsPerHex"], [loc("tip.stockCount")]) : loc("tip.stockJudge"),
    stockedAgo,
    stockedLine,
    stocked: record?.stocked === true,
    points,
    unfound: unfoundPoints(record, formation.id).length,
    canSurvey: Boolean(surveyorOf(formation)),
    assessed: record?.assessments?.[formation.id] ?? null,
  };
}

/**
 * What a player's seat is shown of the hex the party BELIEVES it is in: the
 * points this formation has found there, the Survey press where the order holds
 * Land Surveying, and whether a Judge's client is connected to take a press.
 * Every other field of the record (a point nobody found, a count, a note, the
 * stock itself) stays out of the result, so the sheet cannot draw it. The
 * believed hex is the party token's cell, never the shadow's, and a party shown
 * unknown country is shown no points.
 *
 * Each row carries `name` (its own, else its kind's), `meta` (the kind and,
 * where the clock dates the stamp, the day it was found; how it was found is not
 * stored) and `openUuid`, the place actor's uuid only where Foundry lets this
 * seat view that place. The scene's flag still reaches every client that holds
 * the scene; what is withheld here is what the sheet renders.
 */
export function foundPointsView(formation) {
  const t = travelOf(formation);
  const token = getPartyToken(formation);
  const scene = token?.parent ?? getPartyScene(formation);
  let key = null;
  if (scene && token && isHexScene(scene)) key = hexStockKey({ offset: scene.grid.getOffset(tokenCentre(token, scene)) });
  key ??= scene ? hexStockKey({ label: t.hex.label }) : null;
  const record = key && t.shown !== "unknown" ? readStock(scene, key) : null;
  const points = (record?.points ?? [])
    .filter((p) => hasOwn(p.found, formation.id))
    .map((p) => {
      const kind = loc(`hexStock.kinds.${p.kind}`);
      const day = dayOfWorldTime(p.found[formation.id]);
      const place = docOf(p.placeUuid);
      return {
        id: p.id,
        name: p.name || kind,
        meta: day == null ? kind : loc("hexStock.player.meta", { kind, day }),
        openUuid: place?.testUserPermission?.(game.user, "LIMITED") ? p.placeUuid : null,
      };
    });
  return { points, canSurvey: Boolean(surveyorOf(formation)), gmConnected: Boolean(game.users?.activeGM) };
}
