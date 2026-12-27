// @ts-check
/* global foundry, game */
/**
 * The Standing tab of a faction: the rows of its ledger that players may read,
 * and the totals per subject. The hidden rows are a Judge's, on the Tracker
 * page (`tracker-tab.mjs`). Every row carries its index in the STORED list, so
 * a press on a list with fewer rows still names the right one.
 */
import { LANG_PREFIX, STANDING_SOURCES, SUBJECT_SCOPES } from "../constants.mjs";
import { addStanding, editStanding, removeStanding } from "../ledger.mjs";
import { allFactions, mayCurate } from "../standing.mjs";
import { partyName, readFormations } from "../../formation/formation-model.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { docOf, escape as esc, makeLoc } from "../../lib/util.mjs";
import { dateLabel } from "../../lib/world-time.mjs";

/** @typedef {import("../ledger.mjs").Ledger} Ledger */
/** @typedef {import("../ledger.mjs").StatedRow} StatedRow */
/** @typedef {import("../ledger.mjs").Subject} Subject */
/** @typedef {{actor: Ledger, isEditable: boolean, element: HTMLElement}} Sheet */
/** @typedef {{uuid: string, name: string}} Choice */
/** @typedef {{label: string, scopeLabel: string, value: number, wanted: boolean}} Total */

const loc = makeLoc(LANG_PREFIX);

/** @param {string} uuid */
const nameOf = (uuid) => /** @type {{name?: string} | null} */ (uuid ? docOf(uuid) : null)?.name ?? "";

/** @param {Subject} subject */
export const subjectLabel = ({ scope, uuid, name }) => (scope === "all" ? loc("subject.all") : [nameOf(uuid), name, uuid].find(Boolean) ?? loc(`subject.${scope}`));

/**
 * @param {number} value
 * @returns {string}
 */
export function valueClass(value) {
  if (!value) return "";
  return value > 0 ? "is-good" : "is-bad";
}

/**
 * A row as its table draws it.
 * @template {import("../ledger.mjs").StandingRow} R
 * @param {R} row
 */
export const rowView = (row) => ({
  ...row,
  subjectLabel: subjectLabel(row.subject),
  scopeLabel: loc(`subject.${row.subject.scope}`),
  valueClass: valueClass(row.value),
  signed: signed(row.value),
  sourceLabel: loc(`source.${row.source}`),
  wanted: row.source === "wanted",
  day: dateLabel(row.time),
});

/**
 * What the sheet draws of the ledger for this seat: every row it may read, the
 * open ones for the tab, and a total per subject of those.
 * @param {Ledger} faction
 */
export function standingView(faction) {
  const { system } = faction.toObject();
  const judge = game.user.isGM;
  const rows = system.standing.map((row, index) => ({ ...row, index })).filter((row) => judge || !row.hidden);
  /** @type {Map<string, Total>} */
  const totals = new Map();
  const open = rows.filter(({ hidden }) => !hidden);
  for (const row of open) {
    const key = `${row.subject.scope}:${row.subject.uuid}`;
    const sum = totals.get(key) ?? { label: subjectLabel(row.subject), scopeLabel: loc(`subject.${row.subject.scope}`), value: 0, wanted: false };
    totals.set(key, { ...sum, value: sum.value + row.value, wanted: sum.wanted || row.source === "wanted" });
  }
  return {
    standing: rows.map((row) => rowView(row)),
    openStanding: open.map((row) => rowView(row)),
    totals: [...totals.values()].map((total) => ({
      ...total,
      signed: signed(total.value),
      valueClass: valueClass(total.value),
    })),
  };
}

/** @returns {Choice[]} every party the world's formations name */
export const partyChoices = () =>
  Object.values(/** @type {Record<string, {actorId?: string}>} */ (readFormations())).flatMap((formation) => {
    const uuid = formation.actorId ? `Actor.${formation.actorId}` : "";
    return uuid ? [{ uuid, name: [String(partyName(formation)), nameOf(uuid), uuid].find(Boolean) ?? uuid }] : [];
  });

/**
 * A question's line: its label and its control.
 * @param {string} label
 * @param {string} control
 */
export const group = (label, control) => `<div class="form-group"><label>${esc(label)} ${control}</label></div>`;

/**
 * @param {string} name
 * @param {Choice[]} choices
 * @param {string} chosen
 */
const picker = (name, choices, chosen) =>
  `<select name="${name}">${choices.map((c) => `<option value="${esc(c.uuid)}"${c.uuid === chosen ? " selected" : ""}>${esc(c.name)}</option>`).join("")}</select>`;

/**
 * Offer the row's own subject where the world no longer lists it.
 * @param {Choice[] | undefined} list
 * @param {Subject | undefined} subject
 */
function keepChosen(list, subject) {
  const uuid = subject?.uuid ?? "";
  if (uuid && list?.every((c) => c.uuid !== uuid)) list.unshift({ uuid, name: [subject?.name, nameOf(uuid), uuid].find(Boolean) ?? uuid });
}

/**
 * Ask for a ledger row: who it is about, how much, where it came from and why;
 * a Judge is asked whether it is hidden.
 * @param {string} title
 * @param {Ledger} faction
 * @param {StatedRow} given what the boxes open with
 * @returns {Promise<StatedRow | null>}
 */
async function askRow(title, faction, given) {
  const parties = partyChoices();
  const chosen = given.subject?.uuid ?? "";
  const characters = game.actors.filter((a) => a.type === "character").map(({ uuid, name }) => ({ uuid, name }));
  const factions = /** @type {Choice[]} */ (allFactions()).filter((f) => f.uuid !== faction.uuid).map(({ uuid, name }) => ({ uuid, name }));
  const scope = given.subject?.scope ?? (parties.length ? "party" : "character");
  const lists = { party: parties, character: characters, faction: factions };
  keepChosen(Object.entries(lists).find(([key]) => key === scope)?.[1], given.subject);
  const named = (/** @type {readonly string[]} */ keys, /** @type {string} */ at) => keys.map((key) => ({ uuid: key, name: loc(`${at}.${key}`) }));
  const content = [
    group(loc("standing.about"), picker("scope", named(SUBJECT_SCOPES, "subject"), scope)),
    ...Object.entries(lists).map(([key, choices]) => group(loc(`subject.${key}`), picker(key, choices, chosen))),
    group(loc("standing.value"), `<input type="number" name="value" value="${esc(given.value ?? 0)}" step="1">`),
    group(loc("standing.source"), picker("source", named(STANDING_SOURCES, "source"), given.source ?? "manual")),
    group(loc("standing.reason"), `<input type="text" name="reason" value="${esc(given.reason ?? "")}">`),
    game.user.isGM ? `<label class="acks-check"><input type="checkbox" name="hidden"${given.hidden ? " checked" : ""}> ${esc(loc("standing.hidden"))}</label>` : "",
  ].join("");
  const answer = /** @type {unknown} */ (await foundry.applications.api.DialogV2.prompt(/** @type {never} */ ({
    window: { title },
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    content,
    ok: {
      callback: (/** @type {Event} */ _event, /** @type {{form: HTMLFormElement}} */ { form }) => {
        const data = new FormData(form);
        const read = (/** @type {string} */ name) => /** @type {string | null} */ (data.get(name))?.trim() ?? "";
        const about = read("scope");
        return { subject: { scope: about, uuid: read(about) }, value: read("value"), source: read("source"), reason: read("reason"), hidden: data.has("hidden") };
      },
    },
    rejectClose: false,
  })));
  const row = /** @type {StatedRow | null} */ (answer);
  if (!row?.subject) return null;
  if (row.subject.scope === "all" || row.subject.uuid) return row;
  notifyGuidance("warn", loc("standing.noSubject"));
  return null;
}

/**
 * Ask for a row and write it on the ledger.
 * @param {Ledger} faction
 * @param {StatedRow} [given]
 */
export async function recordRow(faction, given = {}) {
  if (!mayCurate(faction)) return;
  const row = await askRow(loc("standing.addTitle", { name: faction.name }), faction, given);
  if (row) await addStanding(faction, row);
}

/**
 * An actor as a row is about them: a party, an organisation or a character.
 * @param {Choice} actor
 * @returns {Subject}
 */
export function subjectOf({ uuid, name }) {
  const choices = /** @type {Choice[]} */ (allFactions());
  let scope = "character";
  if (partyChoices().some((party) => party.uuid === uuid)) scope = "party";
  else if (choices.some((f) => f.uuid === uuid)) scope = "faction";
  return { scope, uuid, name };
}

/**
 * Ask for a row about an actor dropped on the tab.
 * @param {Ledger} faction
 * @param {Choice} actor
 */
export const recordAbout = (faction, actor) => recordRow(faction, { subject: subjectOf(actor) });

/** @param {HTMLElement} target */
export const indexIn = (target) => Number(/** @type {HTMLElement | null} */ (target.closest("[data-index]"))?.dataset["index"]);

/**
 * A press on the sheet, for a seat Foundry lets write the faction.
 * @template {object} [F=Ledger]
 * @param {(faction: F, index: number, event: Event) => unknown} press
 * @returns {(this: {actor: F, isEditable: boolean}, event: Event, target: HTMLElement) => Promise<void>}
 */
export const owned = (press) => async function pressed(event, target) {
  if (this.isEditable) await press(this.actor, indexIn(target), event);
};

/** The tab's presses, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const STANDING_ACTIONS = {
  addStanding: owned((faction) => recordRow(faction)),
  removeStanding: owned(removeStanding),
  editStanding: owned(async (faction, index) => {
    const given = faction.toObject().system.standing[index];
    const row = given && (await askRow(loc("standing.editTitle", { name: faction.name }), faction, given));
    if (row) await editStanding(faction, index, row);
  }),
  toggleStandingHidden: owned((faction, index) => {
    const row = faction.toObject().system.standing[index];
    return row && game.user.isGM ? editStanding(faction, index, { hidden: !row.hidden }) : null;
  }),
};
