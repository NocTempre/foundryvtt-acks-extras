// @ts-check
/* global game */
/**
 * The Tracker of a faction, a Judge's page alone: the hidden half of its
 * standing ledger, a total for each party, and the deeds the Judge watches for,
 * offered by when they may be done. In edit mode it is what sets that up. A
 * player's seat has neither the page nor its name.
 */
import { LANG_PREFIX } from "../constants.mjs";
import { addStanding, removeStanding, writeDeeds } from "../ledger.mjs";
import { sumStanding } from "../standing-logic.mjs";
import { subjectsOfFormation } from "../standing.mjs";
import { readFormations } from "../../formation/formation-model.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { pictureOf } from "../../lib/portrait-board.mjs";
import { fieldHtml } from "../../lib/roll-dialog.mjs";
import { askBoard, asksBoard, rollAction } from "../../lib/throw-dialog.mjs";
import { docOf, makeLoc, numOrNull } from "../../lib/util.mjs";
import { dateLabel, secondsPerWeek } from "../../lib/world-time.mjs";
import { accusedName, factionOf } from "../../location/fire/choices.mjs";
import { FIRE } from "../../location/fire/fields.mjs";
import { isDown } from "../../location/fire/logic.mjs";
import { lastFire, places } from "../../location/fire/store.mjs";
import { resultsAt } from "../../location/table-result.mjs";
import { indexIn, partyChoices, recordRow, rowView, subjectLabel, subjectOf, valueClass } from "./standing-tab.mjs";

/** @typedef {import("../ledger.mjs").Ledger} Ledger */
/** @typedef {import("../ledger.mjs").Deed} Deed */
/** @typedef {import("../ledger.mjs").Subject} Subject */
/** @typedef {import("../ledger.mjs").StandingRow & {index: number}} Row */
/** @typedef {{actor: Ledger, element: HTMLElement, editing: boolean, editSwitch: object | null, tabGroups: Record<string, string>, render: () => unknown, _prepareTabs: (group: string) => Record<string, object>}} Sheet */

const TRACKER_PREFIX = `${LANG_PREFIX}.tracker`;
const loc = makeLoc(TRACKER_PREFIX);

/** The pages beside the parties: the deeds by when they are offered, and what is written down. */
export const TRACKER_PAGES = Object.freeze({ tabs: [{ id: "fire" }, { id: "week" }, { id: "all" }, { id: "recorded" }], initial: "fire", labelPrefix: `${LANG_PREFIX}.tracker.page` });

/**
 * Whom each window has picked, and whoever was dropped on it with nothing written about them yet.
 * @type {WeakMap<object, {picked: string, dropped: Subject[]}>}
 */
const windows = new WeakMap();
const stateOf = (/** @type {object} */ sheet) => windows.get(sheet) ?? { picked: "", dropped: [] };

/** The stage, the choice and the row a choice's key may name. */
const ACT_PARTS = 3;

const keyOf = (/** @type {Subject} */ { scope, uuid }) => `${scope}:${uuid}`;

/**
 * When a deed is offered: at any time, at any fire, once a week, or while the
 * row it names of the table of causes or of blame is the last fire's. One that never says so is offered
 * by the choice it is tied to.
 * @param {Pick<Deed, "act" | "offer">} deed
 * @returns {string}
 */
export function offerOf({ act = "", offer = "" }) {
  if (offer) return offer;
  const [stage, , row] = act.split(".", ACT_PARTS);
  if (!stage) return "any";
  return row ? `blame.${row}` : "fire";
}

/** The place whose fires move a faction's hidden standing: the one that is down, else the first. */
function burnedOf(/** @type {Ledger} */ { uuid }) {
  const own = places().filter((place) => factionOf(place)?.uuid === uuid);
  return own.find(({ system }) => isDown(system.fire)) ?? own[0] ?? null;
}

/**
 * Everyone the page lists: each party, whoever a hidden row is about, and whoever was dropped here.
 * @param {Sheet} sheet
 * @param {Row[]} rows
 * @returns {Subject[]}
 */
function subjectsHere(sheet, rows) {
  const all = [...partyChoices().map((party) => ({ scope: "party", ...party })), ...rows.map(({ subject }) => subject), ...stateOf(sheet).dropped];
  return [...new Map(all.map((subject) => [keyOf(subject), subject])).values()];
}

/** @type {(faction: Ledger) => Row[]} */
const hiddenRows = (faction) => faction.toObject().system.standing.map((row, index) => ({ ...row, index })).filter(({ hidden }) => hidden);

/** The rows about one subject. */
const about = (/** @type {Row[]} */ rows, /** @type {string} */ key) => rows.filter(({ subject }) => keyOf(subject) === key);

/**
 * The row that records a deed since a moment, or null.
 * @param {Row[]} rows
 * @param {string} text
 * @param {number} since
 */
const recordedOf = (rows, text, since) => rows.findLast((row) => row.source === "deed" && row.reason === text && row.time >= since) ?? null;

/** What the rolls add for a party together with its people, whose own rows count too. */
function withPeople(/** @type {Ledger} */ faction, /** @type {Subject} */ { scope, uuid }) {
  const formation = scope === "party" && Object.values(/** @type {Record<string, {actorId?: string}>} */ (readFormations())).find(({ actorId }) => `Actor.${actorId}` === uuid);
  return formation ? sumStanding(faction.system.standing, subjectsOfFormation(formation), { hidden: true }) : null;
}

/** The moment a page's deeds are counted from: the last fire, a week back, or never. */
function sinceOf(/** @type {string} */ page, /** @type {Ledger} */ faction) {
  if (page === "week") return game.time.worldTime - secondsPerWeek() + 1;
  if (page === "fire") return lastFire(burnedOf(faction)?.system.fire ?? { fires: [] })?.at ?? 0;
  return null;
}

/**
 * The rows of one of a fire's tables as moments a deed is offered, by their words.
 * @param {"cause" | "blame"} key
 * @param {string} [uuid]
 */
function rowOffers(key, uuid = "") {
  const table = /** @type {RollTable.Stored | null} */ (/** @type {unknown} */ (docOf(uuid)));
  return (table?.results.contents ?? []).map(({ range: [first] }) => ({ value: `${key}.${first}`, label: loc(`offer.${key}`, { what: rowWords(table, first) }) }));
}

/**
 * The choices of when a deed is offered.
 * @param {Partial<import("../../location/fire/fields.mjs").Fire>} fire
 * @param {string} now
 */
function offers({ causeUuid, blameUuid }, now) {
  const rows = [...["any", "fire", "week"].map((value) => ({ value, label: loc(`offer.${value}`) })), ...rowOffers("cause", causeUuid), ...rowOffers("blame", blameUuid)];
  const [key = "", what = ""] = now.split(".", 2);
  if (rows.every(({ value }) => value !== now)) rows.push({ value: now, label: loc(`offer.${key}`, { what }) });
  return rows.map((row) => ({ ...row, on: row.value === now }));
}

/** What a row of a table says, in words. */
function rowWords(/** @type {RollTable.Stored | null} */ table, /** @type {number} */ first) {
  const { text, secret, goods } = resultsAt(table, first);
  return [text || secret, ...goods.map(({ name }) => name)].filter(Boolean).join(" ") || String(first);
}

/**
 * One subject with its hidden total and when it last changed.
 * @param {Ledger} faction
 * @param {Subject} subject
 * @param {Row[]} own its rows
 */
function cardOf(faction, subject, own) {
  const total = own.reduce((sum, { value }) => sum + value, 0);
  const whole = withPeople(faction, subject);
  return {
    key: keyOf(subject), name: subjectLabel(subject), signed: signed(total),
    img: pictureOf(/** @type {{img?: string} | null} */ (docOf(subject.uuid))?.img),
    line: [own.length ? loc("count", { n: own.length, date: dateLabel(Math.max(...own.map(({ time }) => time))) }) : loc("none"), whole === null || whole === total ? "" : loc("withPeople", { total: signed(whole) })].filter(Boolean).join(" · "),
  };
}

/**
 * The fire of the place a faction is seated at: whom the town blames while it is rebuilt, and which moments deeds are offered at now.
 * @param {Ledger} faction
 */
function fireNow(faction) {
  const fire = burnedOf(faction)?.system.fire;
  const last = fire?.state ? lastFire(fire) : null;
  if (!fire || !last) return { fire: fire ?? {}, blamed: "", now: new Set() };
  const blamed = fire.state === FIRE.rebuilding ? accusedName(last) || last.blame : "";
  return { fire, blamed, now: new Set(["fire", `cause.${last.causeRow ?? ""}`, ...(blamed ? [`blame.${last.row ?? ""}`] : [])]) };
}

/**
 * What the page draws.
 * @param {Sheet} sheet
 */
export function trackerView(sheet) {
  const { actor: faction } = sheet;
  const { system } = faction.toObject();
  const rows = hiddenRows(faction);
  const subjects = subjectsHere(sheet, rows);
  const picked = subjects.some((subject) => keyOf(subject) === stateOf(sheet).picked) ? stateOf(sheet).picked : keyOf(subjects[0] ?? { scope: "", uuid: "" });
  const mine = about(rows, picked);
  const { fire, blamed, now } = fireNow(faction);
  const deeds = system.deeds.map((deed, index) => ({ ...deed, index, when: offerOf(deed) }));
  const listed = { fire: deeds.filter(({ when }) => now.has(when)), week: deeds.filter(({ when }) => when === "week"), all: deeds };
  const pages = Object.entries(listed).map(([id, own]) => {
    const since = sinceOf(id, faction);
    return {
      id,
      rows: own.map(({ index, value, text }) => {
        const times = mine.filter((row) => row.source === "deed" && row.reason === text).length;
        const on = since !== null && recordedOf(mine, text, since) !== null;
        return { index, text, signed: signed(value), valueClass: valueClass(value), on, times: since === null && times ? loc("times", { n: times }) : "", tip: loc(on ? "takeBackTip" : "recordTip") };
      }),
    };
  });
  const shown = new Set([...pages.filter((page) => page.rows.length).map(({ id }) => id), ...(mine.length ? ["recorded"] : [])]);
  if (!shown.has(sheet.tabGroups["trackerPages"] ?? "")) sheet.tabGroups["trackerPages"] = [...shown][0] ?? "all";
  const tabs = /** @type {Record<string, {label: string}>} */ (Object.fromEntries(Object.entries(sheet._prepareTabs("trackerPages")).filter(([id]) => shown.has(id))));
  return {
    name: system.trackerLabel || loc("name"), typed: system.trackerLabel, cite: system.trackerCite, editing: sheet.editing, switch: sheet.editSwitch, blamed, tabs,
    pages: pages.filter(({ id }) => shown.has(id)).map((page) => ({ ...page, tab: tabs[page.id] })),
    recorded: shown.has("recorded") ? { tab: tabs["recorded"], rows: mine.toReversed().map((row) => rowView(row)) } : null,
    subjects: subjects.map((subject) => ({ ...cardOf(faction, subject, about(rows, keyOf(subject))), on: keyOf(subject) === picked })),
    deeds: deeds.map((deed) => ({ ...deed, offers: offers(fire, deed.when) })),
  };
}

/** The subject a window has picked, or null where it lists nobody. */
function pickedSubject(/** @type {Sheet} */ sheet) {
  const all = subjectsHere(sheet, hiddenRows(sheet.actor));
  return all.find((subject) => keyOf(subject) === stateOf(sheet).picked) ?? all[0] ?? null;
}

/**
 * List somebody dropped on the page, and pick them.
 * @param {Sheet} sheet
 * @param {{uuid: string, name: string}} actor
 */
export async function trackAbout(sheet, actor) {
  const subject = subjectOf(actor);
  windows.set(sheet, { picked: keyOf(subject), dropped: [...stateOf(sheet).dropped, subject] });
  await sheet.render();
}

/**
 * Pick somebody; a right click sets their total by hand, as one more hidden row that makes up the difference.
 * @param {Sheet} sheet
 * @param {Event} event
 * @param {HTMLElement} target
 */
async function pressSubject(sheet, event, target) {
  const { key = "" } = target.dataset;
  windows.set(sheet, { ...stateOf(sheet), picked: key });
  if (!asksBoard(event)) {
    await sheet.render();
    return;
  }
  const subject = pickedSubject(sheet);
  if (!subject) return;
  const total = about(hiddenRows(sheet.actor), key).reduce((sum, { value }) => sum + value, 0);
  const said = await askBoard({
    title: loc("setTitle", { name: subjectLabel(subject) }),
    content: fieldHtml({ name: "total", label: loc("total"), value: total }),
    read: (/** @type {(name: string) => string | null} */ valueOf) => Math.round(numOrNull(valueOf("total")) ?? total),
    once: { icon: "fa-solid fa-check", label: loc("set") },
    cancel: true,
  });
  if (said !== null && said !== total) await addStanding(sheet.actor, { subject, value: said - total, reason: loc("byHand"), source: "manual", hidden: true });
  else await sheet.render();
}

/**
 * Record a deed for whoever is picked; pressed again on a page that offers it once, it is taken back. A right click opens the row first.
 * @param {Sheet} sheet
 * @param {Event} event
 * @param {HTMLElement} target
 */
async function pressRecord(sheet, event, target) {
  const { actor: faction } = sheet;
  const deed = faction.toObject().system.deeds[indexIn(target)];
  if (!deed) return;
  const subject = pickedSubject(sheet);
  const row = { value: deed.value, reason: deed.text, source: "deed", hidden: true, ...(subject ? { subject } : {}) };
  if (!subject || asksBoard(event)) {
    await recordRow(faction, row);
    return;
  }
  const since = sinceOf(target.dataset["page"] ?? "", faction);
  const made = since === null ? null : recordedOf(about(hiddenRows(faction), keyOf(subject)), deed.text, since);
  if (made) await removeStanding(faction, made.index);
  else await addStanding(faction, row);
}

/**
 * A press of a Judge's seat.
 * @param {(sheet: Sheet, event: Event, target: HTMLElement) => unknown} press
 * @returns {(this: Sheet, event: Event, target: HTMLElement) => Promise<void>}
 */
const judges = (press) => async function pressed(event, target) {
  if (game.user.isGM) await press(this, event, target);
};

/** The page's presses, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const TRACKER_ACTIONS = {
  trackSubject: rollAction(judges(pressSubject)),
  trackDeed: rollAction(judges(pressRecord)),
  trackAdd: judges(({ actor }) => writeDeeds(actor, (deeds) => [...deeds, { value: 0, text: "", act: "", offer: "any" }])),
  trackRemove: judges(async ({ actor }, _event, target) => {
    const at = indexIn(target);
    const name = actor.toObject().system.deeds[at]?.text ?? "";
    if (await confirmDelete({ name })) await writeDeeds(actor, (deeds) => deeds.toSpliced(at, 1));
  }),
};

/** @type {Record<string, (value: string) => Partial<Deed>>} What each field of a deed writes. */
const DEED_FIELDS = {
  value: (value) => ({ value: Math.trunc(Number(value)) || 0 }),
  text: (value) => ({ text: value.trim() }),
  offer: (value) => ({ offer: value }),
};

/**
 * Wire the page's fields, which write by their own listener.
 * @param {Sheet} sheet
 */
export function bindTracker({ actor, element }) {
  for (const box of /** @type {NodeListOf<HTMLInputElement>} */ (element.querySelectorAll("[data-tracker-field]"))) {
    box.addEventListener("change", (event) => {
      event.stopPropagation();
      const field = box.dataset["trackerField"] ?? "";
      const at = indexIn(box);
      const change = DEED_FIELDS[field]?.(box.value);
      const write = change ? writeDeeds(actor, (deeds) => deeds.map((deed, i) => (i === at ? { ...deed, ...change } : deed))) : actor.update({ [`system.${field}`]: box.value.trim() });
      write.catch(console.error);
    });
  }
}
