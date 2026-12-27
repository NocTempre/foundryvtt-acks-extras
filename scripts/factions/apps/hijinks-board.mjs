// @ts-check
/* global game, foundry */
/**
 * The Hijinks tab of an organisation: what it draws, the fields it writes, and
 * its presses. A click runs a press with what the tab shows; a right click opens
 * the figures of it first.
 */
import { HIJINK_KINDS, LANG_PREFIX } from "../constants.mjs";
import { BRIBES, PHASES, daysLeft, totalOf } from "../hijinks-logic.mjs";
import {
  beginHijink, classOf, collectTribute, crewOf, hijinksSet, isImported, kindName, limitsOf, orderOf, partsText, plain, pleadGuilty, rollTakeover, standTrial, tablesNow,
  takeoverOf, throwHijink, throwRows, trialOf, tributeOf,
} from "../hijinks.mjs";
import { hitDiceOrLevel } from "../../lib/actor-read.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { inTurn } from "../../lib/record-delete.mjs";
import { askBoard, askThrow, askThrows, asksBoard, rollAction } from "../../lib/throw-dialog.mjs";
import { withSwap } from "../../lib/table-swaps.mjs";
import { docOf, escape as esc, makeLoc, numOrNull, wholeDoc } from "../../lib/util.mjs";
import { monthStart, secondsPerDay } from "../../lib/world-time.mjs";

/** @typedef {import("../hijinks.mjs").Syndicate} Syndicate */
/** @typedef {import("../hijinks-logic.mjs").Hijink} Hijink */
/** @typedef {import("../hijinks-logic.mjs").Arrest} Arrest */
/** @typedef {import("../hijinks-logic.mjs").Hand} Hand */
/** @typedef {{actor: Syndicate, element: HTMLElement, isEditable: boolean}} Sheet */
/** @typedef {{value: string, label: string, selected: boolean}} Option */

const HIJINKS_PREFIX = `${LANG_PREFIX}.hijinks`;
const loc = makeLoc(HIJINKS_PREFIX);
const ROMAN = Object.freeze(["I", "II", "III", "IV", "V", "VI"]);
/** The value of the crew picker's line for somebody nobody wrote down. */
const UNNAMED = "ruffian";
const LAWYERS = Object.freeze(["0", "1", "2", "3"]);

/**
 * @param {string} value
 * @param {string} label
 * @param {string | number | null | undefined} chosen
 * @returns {Option}
 */
const option = (value, label, chosen) => ({ value, label, selected: value === String(chosen ?? "") });

const daysSince = (/** @type {number | null} */ since) => (since === null ? "" : String(Math.floor((game.time.worldTime - since) / secondsPerDay())));

/* ------------------------- what the tab draws ------------------------- */

/**
 * What a hijink is waiting on, in words. Only the Judge is told how long is left.
 * @param {Hijink} row
 */
function standing(row) {
  if (row.phase === "ordered" || row.phase === "done") return "";
  const left = daysLeft(row, game.time.worldTime, secondsPerDay());
  return game.user.isGM ? loc(left > 0 ? "left" : "ready", { n: String(left) }) : "";
}

/** @param {Hijink} row */
function hijinkView(row) {
  const kind = tablesNow().kinds.find((k) => k.id === row.kind);
  const crew = kind ? crewOf(kind, row) : [];
  return {
    ...row,
    name: kindName(row.kind),
    outcome: kind ? kind.outcome : loc("noKind"),
    note: standing(row),
    phaseLabel: loc(`phase.${row.phase}`),
    phaseOptions: PHASES.map((phase) => option(phase, loc(`phase.${phase}`), row.phase)),
    hotOptions: ["", "yes", "no"].map((hot) => option(hot, loc(`hot.${hot || "auto"}`), row.hot)),
    spent: daysSince(row.since),
    victim: kind?.per === "victim",
    haul: Boolean(kind?.extraPenalty),
    mayHaste: Boolean(kind?.hasty),
    pays: kind !== undefined && kind.per !== "none",
    mayBegin: row.phase === "ordered" && row.crew.length > 0,
    mayThrow: row.phase !== "ordered" && row.crew.length > 0,
    crew: row.crew.map((hand, index) => {
      const { name = hand.name, source = "", target = null } = crew[index] ?? {};
      return { index, uuid: hand.uuid, name, level: hand.level, target: hand.target, worked: target ?? "", source };
    }),
  };
}

/** @param {Arrest} row */
function arrestView(row) {
  const { crimes, figures } = tablesNow();
  const { parts, costGp } = trialOf(row);
  const left = daysLeft(row, game.time.worldTime, secondsPerDay());
  const cost = (/** @type {string} */ key) => {
    const gp = figures[key];
    return typeof gp === "number" ? ` (${gpText(gp)} gp)` : "";
  };
  return {
    ...row,
    note: row.sentence ? "" : loc(left > 0 ? "left" : "ready", { n: String(left) }),
    crimeOptions: [option("", "—", row.crime), ...crimes.map((crime) => option(crime.id, crime.name, row.crime))],
    lawyerOptions: LAWYERS.map((rank) => option(rank, `${loc(`lawyer.${rank}`)}${cost(`lawyer${rank}Gp`)}`, row.lawyer)),
    bribeOptions: BRIBES.map((bribe, i) => option(String(i), `${loc(`bribe.${bribe}`)}${cost(`${bribe}Gp`)}`, row.bribe)),
    markOptions: ["briber", "branded", "maimed", "proscribed"].map((key) => ({ key, label: loc(`field.${key}`), tip: loc(`tip.${key}`), on: Reflect.get(row, key) === true })),
    trialTip: loc("tip.trial", { parts: partsText(parts) || "0", gp: gpText(costGp) }),
  };
}

/**
 * Whether an organisation's sheet shows the tab.
 * @param {Syndicate} syndicate
 * @returns {boolean}
 */
export const worksHijinks = ({ system }) => HIJINK_KINDS.has(system.kind) || system.hijinks.length > 0 || system.arrests.length > 0;

/**
 * What the tab draws, once its tables have been asked for.
 * @param {Syndicate} syndicate
 * @param {boolean} editable
 */
export async function hijinksView(syndicate, editable) {
  await hijinksSet.load();
  const { system } = syndicate;
  const { syndicate: base } = system;
  const { kinds, tribute } = tablesNow();
  const seat = docOf(system.seatUuid);
  const { members, level } = limitsOf(syndicate);
  const here = classOf(syndicate);
  const collected = base.tributeAt !== null && monthStart(base.tributeAt) === monthStart(game.time.worldTime);
  const people = system.affiliation.filter((row) => game.user.isGM || !row.hidden);
  return {
    lock: editable ? "" : "disabled",
    base,
    blank: isImported() ? "" : loc("blank"),
    tip: { marketClass: loc("tip.marketClass", { seat: seat?.name ?? "—" }) },
    classOptions: [option("", loc("fromSeat", { class: base.marketClass === null && here ? ROMAN[here - 1] ?? "—" : "—" }), base.marketClass), ...ROMAN.map((roman, i) => option(String(i + 1), roman, base.marketClass))],
    members: loc("membersOf", { now: String(people.length + system.strengthTotal), most: members === null ? "—" : gpText(members) }),
    level: level ?? "—",
    tribute: tribute.length > 0 ? loc(collected ? "tributeDone" : "tributeDue", { gp: gpText(tributeOf(syndicate).gp) }) : "",
    rows: system.hijinks.map((row) => hijinkView(row)),
    arrests: system.arrests.map((row) => arrestView(row)),
    kindOptions: kinds.map(({ id, name }) => ({ value: id, label: name })),
    memberOptions: [{ value: UNNAMED, label: loc("crew.unnamed") }, ...people.map((row) => ({ value: row.uuid, label: docOf(row.uuid)?.name ?? row.name }))],
  };
}

/* ------------------------- the fields ------------------------- */

/** The fields that may stand empty; any other cleared one goes back to nothing added. */
const MAY_BE_BLANK = new Set(["marketClass", "hideoutGp", "treasuryGp", "formerLevel", "days", "victimLevel", "takingsGp", "target"]);
/** The fields that hold words. */
const WORDS = new Set(["phase", "hot", "crime", "sentence"]);

/**
 * What a field holds, as the document stores it.
 * @param {HTMLInputElement | HTMLSelectElement} input
 * @param {string} field
 */
function valueOf(input, field) {
  const blank = MAY_BE_BLANK.has(field) ? null : 0;
  /** @type {string | number | boolean | null} */
  let value = WORDS.has(field) ? input.value : numOrNull(input.value) ?? blank;
  if (input.type === "checkbox") value = /** @type {HTMLInputElement} */ (input).checked;
  return value;
}

/** Write a list anew in its turn, so each write changes what the one before it left. */
export const storeHijinks = (/** @type {Syndicate} */ syndicate, /** @type {(rows: Hijink[]) => Hijink[]} */ change) => inTurn(syndicate, async () => syndicate.update(/** @type {never} */ ({ "system.hijinks": change(plain(syndicate.system.hijinks)) })));
/**
 * A hijink just thought of, with nobody sent on it.
 * @param {string} kind
 * @param {Hand[]} [crew]
 */
export const freshHijink = (kind, crew = []) => ({ id: foundry.utils.randomID(), kind, phase: "ordered", crew, victimLevel: null, extra: 0, particular: false, hasty: false, hot: "", modifier: 0, since: null, days: null, takingsGp: null });

/**
 * An actor as one of a crew, or with none somebody nobody wrote down.
 * @param {Actor.Stored | null} actor
 * @returns {Hand}
 */
export const handOf = (actor) => ({ uuid: actor?.uuid ?? "", name: actor?.name ?? "", level: actor ? Math.floor(hitDiceOrLevel(actor) || 0) : 1, target: null, lowDays: null });

const storeArrests = (/** @type {Syndicate} */ syndicate, /** @type {(rows: Arrest[]) => Arrest[]} */ change) => inTurn(syndicate, async () => syndicate.update(/** @type {never} */ ({ "system.arrests": change(plain(syndicate.system.arrests)) })));

/**
 * Store one field of the tab. The list it stands in is written whole, in its turn.
 * @param {Syndicate} syndicate
 * @param {HTMLInputElement | HTMLSelectElement} input
 */
async function keepField(syndicate, input) {
  const [list = "", field = ""] = (input.dataset["syndicate"] ?? "").split(".", 2);
  const value = valueOf(input, field);
  if (list === "base") return syndicate.update(/** @type {never} */ ({ [`system.syndicate.${field}`]: value }));
  if (list === "arrests") {
    const id = /** @type {HTMLElement | null} */ (input.closest("[data-arrest]"))?.dataset["arrest"];
    return storeArrests(syndicate, (rows) => rows.map((row) => (row.id === id ? { ...row, [field]: value } : row)));
  }
  const id = /** @type {HTMLElement | null} */ (input.closest("[data-id]"))?.dataset["id"];
  const at = Number(/** @type {HTMLElement | null} */ (input.closest("[data-index]"))?.dataset["index"]);
  return storeHijinks(syndicate, (rows) => rows.map((row) => {
    if (row.id !== id) return row;
    if (list === "crew") return { ...row, crew: plain(row.crew).map((hand, i) => (i === at ? { ...hand, [field]: value } : hand)) };
    return field === "spent" ? { ...row, since: game.time.worldTime - Number(value) * secondsPerDay() } : { ...row, [field]: value };
  }));
}

/**
 * Listen to the tab's fields; the event stops here, so the form's own submit writes no stale list beside it.
 * @param {Sheet} sheet
 */
export function bindHijinks({ actor, element }) {
  for (const input of /** @type {NodeListOf<HTMLInputElement>} */ (element.querySelectorAll("[data-syndicate]"))) {
    input.addEventListener("change", (event) => {
      event.stopPropagation();
      void keepField(actor, input);
    });
  }
}

/* ------------------------- the presses ------------------------- */

const hijinkAt = (/** @type {Sheet} */ { actor }, /** @type {HTMLElement} */ target) => {
  const id = /** @type {HTMLElement | null} */ (target.closest("[data-id]"))?.dataset["id"];
  return plain(actor.system.hijinks).find((row) => row.id === id) ?? null;
};
const arrestAt = (/** @type {Sheet} */ { actor }, /** @type {HTMLElement} */ target) => {
  const id = /** @type {HTMLElement | null} */ (target.closest("[data-arrest]"))?.dataset["arrest"];
  return plain(actor.system.arrests).find((row) => row.id === id) ?? null;
};
const pickOf = (/** @type {Sheet} */ { element }, /** @type {string} */ pick) => /** @type {HTMLSelectElement | null} */ (element.querySelector(`[data-pick="${pick}"]`))?.value ?? "";

/**
 * One labelled figure of a board.
 * @param {string} name
 * @param {{value: string, hint: string}} field
 */
const boardField = (name, { value, hint }) => `<div class="form-group"><label for="hijinks-${name}">${esc(loc(`board.${name}`))}</label>
  <input type="number" id="hijinks-${name}" name="${name}" step="any" value="${esc(value)}"><p class="hint">${esc(hint)}</p></div>`;

/**
 * @param {Syndicate} syndicate
 * @param {Event} event
 */
async function runTribute(syndicate, event) {
  const { gp, counted } = tributeOf(syndicate);
  if (!asksBoard(event)) return collectTribute(syndicate);
  const hint = counted.map((line) => loc("board.tributeLine", { level: String(line.level), count: String(line.count), gp: gpText(line.gp) })).join(", ");
  const typed = /** @type {number | null} */ (await askBoard({ title: loc("tribute"), content: boardField("tribute", { value: String(gp), hint: `${hint} ${loc("card.tributeCite")}` }), read: (valueAt) => numOrNull(valueAt("tribute")) ?? gp }));
  return typed === null ? null : collectTribute(syndicate, typed);
}
const pressTribute = hijinksSet.command(runTribute);

/**
 * @param {Syndicate} syndicate
 * @param {Hijink} hijink
 * @param {Event} event
 */
async function runBegin(syndicate, hijink, event) {
  if (!asksBoard(event)) return beginHijink(syndicate, hijink);
  const { feeGp, dice } = orderOf(hijink);
  const days = game.user.isGM ? boardField("days", { value: "", hint: loc("board.daysHint", { dice: dice || "—" }) }) : "";
  const edit = /** @type {{feeGp?: number, days?: number} | null} */ (await askBoard({
    title: kindName(hijink.kind),
    content: `${boardField("fee", { value: String(feeGp), hint: loc("board.feeHint") })}${days}`,
    read: (valueAt) => {
      const [fee, typed] = [numOrNull(valueAt("fee")), numOrNull(valueAt("days"))];
      return { ...(fee === null ? {} : { feeGp: fee }), ...(typed === null ? {} : { days: typed }) };
    },
  }));
  return edit === null ? null : beginHijink(syndicate, hijink, edit);
}
const pressBegin = hijinksSet.command(runBegin);

/**
 * @param {Syndicate} syndicate
 * @param {Hijink} hijink
 * @param {Event} event
 */
async function runThrow(syndicate, hijink, event) {
  const edits = await askThrows({ title: kindName(hijink.kind), rows: throwRows(syndicate, hijink), event });
  if (edits) await throwHijink(syndicate, hijink, edits);
}
const pressThrow = hijinksSet.command(runThrow);

/**
 * @param {Syndicate} syndicate
 * @param {Arrest} arrest
 * @param {Event} event
 */
const runTrial = (syndicate, arrest, event) => withSwap(async (swap) => {
  const { parts, actor } = trialOf(arrest);
  const edit = await askThrow({ title: loc("card.trial"), name: arrest.name, source: partsText(parts), modifier: totalOf(parts), holder: actor, id: "trial", tables: { keys: ["hijinks.verdicts"], swap }, event });
  if (edit) await standTrial(syndicate, arrest, edit);
});
const pressTrial = hijinksSet.command(runTrial);

const pressPlead = hijinksSet.command(pleadGuilty);

/**
 * @param {Syndicate} syndicate
 * @param {Event} event
 */
async function runTakeover(syndicate, event) {
  const { boss, parts } = takeoverOf(syndicate);
  const edit = await askThrow({ title: loc("takeover.title"), name: boss?.name ?? syndicate.name, source: partsText(parts), modifier: totalOf(parts), holder: syndicate, id: "takeover", event });
  if (edit) await rollTakeover(syndicate, edit);
}
const pressTakeover = hijinksSet.command(runTakeover);

/**
 * A press on the sheet, for a seat Foundry lets write the syndicate.
 * @param {(sheet: Sheet, target: HTMLElement, event: Event) => unknown} press
 * @returns {(this: Sheet, event: Event, target: HTMLElement) => Promise<void>}
 */
const owned = (press) => async function pressed(event, target) {
  if (this.isEditable) await press(this, target, event);
};

/** The tab's presses, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const HIJINK_ACTIONS = {
  syndicateTribute: rollAction(owned(({ actor }, _target, event) => pressTribute(actor, event))),
  syndicateTakeover: rollAction(owned(({ actor }, _target, event) => pressTakeover(actor, event))),
  hijinkOrder: owned((sheet) => {
    const kind = pickOf(sheet, "hijinkKind");
    return kind ? storeHijinks(sheet.actor, (rows) => [...rows, freshHijink(kind)]) : null;
  }),
  hijinkDelete: owned(async (sheet, target) => {
    const hijink = hijinkAt(sheet, target);
    if (hijink && (await confirmDelete({ text: loc("remove", { name: kindName(hijink.kind) }) }))) await storeHijinks(sheet.actor, (rows) => rows.filter((row) => row.id !== hijink.id));
  }),
  hijinkCrewAdd: owned((sheet, target) => {
    const hijink = hijinkAt(sheet, target);
    if (!hijink) return null;
    const uuid = pickOf(sheet, `crew-${hijink.id}`);
    const actor = uuid === UNNAMED ? null : /** @type {Actor.Stored | null} */ (wholeDoc(uuid));
    return storeHijinks(sheet.actor, (rows) => rows.map((row) => (row.id === hijink.id ? { ...row, crew: [...plain(row.crew), handOf(actor)] } : row)));
  }),
  hijinkCrewDrop: owned((sheet, target) => {
    const hijink = hijinkAt(sheet, target);
    const at = Number(/** @type {HTMLElement | null} */ (target.closest("[data-index]"))?.dataset["index"]);
    return storeHijinks(sheet.actor, (rows) => rows.map((row) => (row.id === hijink?.id ? { ...row, crew: plain(row.crew).filter((_hand, i) => i !== at) } : row)));
  }),
  hijinkBegin: rollAction(owned((sheet, target, event) => {
    const hijink = hijinkAt(sheet, target);
    return hijink && pressBegin(sheet.actor, hijink, event);
  })),
  hijinkThrow: rollAction(owned((sheet, target, event) => {
    const hijink = hijinkAt(sheet, target);
    return hijink && pressThrow(sheet.actor, hijink, event);
  })),
  arrestTrial: rollAction(owned((sheet, target, event) => {
    const arrest = arrestAt(sheet, target);
    return arrest && pressTrial(sheet.actor, arrest, event);
  })),
  arrestPlead: owned((sheet, target) => {
    const arrest = arrestAt(sheet, target);
    return arrest && pressPlead(sheet.actor, arrest);
  }),
  arrestDelete: owned(async (sheet, target) => {
    const arrest = arrestAt(sheet, target);
    if (arrest && (await confirmDelete({ text: loc("remove", { name: arrest.name }) }))) await storeArrests(sheet.actor, (rows) => rows.filter((row) => row.id !== arrest.id));
  }),
};
