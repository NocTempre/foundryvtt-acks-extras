// @ts-check
/* global foundry, game */
/**
 * The front page of a faction: whom to talk to, what it wants, where it is
 * strong and what lies between it and the party, under a banner every tab
 * shares; and the faction's own colour, worn by its window. A hidden aim is
 * drawn for a Judge alone. An aim carries its index in the STORED list.
 */
import { LANG_PREFIX } from "../constants.mjs";
import { mayCurate, subjectsOfFormation } from "../standing.mjs";
import { matchesSubject, sumStanding } from "../standing-logic.mjs";
import { partyName, readFormations } from "../../formation/formation-model.mjs";
import { DIALOG_CLASSES } from "../../lib/ask.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { newestFirst } from "../../lib/ledger-logic.mjs";
import { escape as esc, makeLoc } from "../../lib/util.mjs";
import { group, owned, valueClass } from "./standing-tab.mjs";

/** @typedef {{text: string, when: string, page: string, hidden: boolean}} Aim */
/** @typedef {{uuid: string, name: string, system: {aims: Aim[]}, toObject: () => {system: {aims: Aim[]}}, update: (changes: object) => Promise<unknown>}} Wanting a faction, as its aims' writers use it */
/** @typedef {import("../ledger.mjs").StandingRow} StandingRow */
/** @typedef {{uuid: string, title?: string, hidden?: boolean}} Person a member's row, as the sheet draws it */
/** @typedef {{label: string, value: string, valueClass: string, secret: string}} Toward */

const loc = makeLoc(LANG_PREFIX);

/** How many of the newest ledger rows the page shows; the rest stand on the Standing tab. */
const NEWEST = 5;

/** The class of a window that wears a colour (styles/lib-parts.css), and the property that holds it. */
const HOUSED_CLASS = "acks-extras-housed";
const HOUSE_COLOR = "--acks-extras-house";

/**
 * Dress a window in a faction's colour, or in the module's own where it has none.
 * @param {HTMLElement} element the window
 * @param {{system: {color?: {toString: () => string} | null}}} faction
 */
export function wearColor(element, { system: { color } }) {
  element.classList.toggle(HOUSED_CLASS, Boolean(color));
  if (color) element.style.setProperty(HOUSE_COLOR, String(color));
  else element.style.removeProperty(HOUSE_COLOR);
}

/**
 * What the page draws for this seat, for the sheet's context.
 * @template {Person} P
 * @template {StandingRow} R
 * @param {Wanting} faction
 * @param {{leaderUuid: string, members: P[], standing: R[]}} drawn what the sheet already reads for this seat
 */
export function frontView(faction, { leaderUuid, members, standing }) {
  const judge = game.user.isGM;
  const parties = Object.values(readFormations()).map((/** @type {{name?: string, actorId?: string | null}} */ formation) => ({ name: String(partyName(formation)), subjects: subjectsOfFormation(formation) }));
  const total = (/** @type {object} */ subjects, /** @type {boolean} */ hidden) => sumStanding(standing, subjects, { hidden });
  /** @type {Toward[]} */
  const toward = parties.map(({ name, subjects }) => {
    const secret = total(subjects, true);
    const value = total(subjects, false);
    return {
      label: parties.length > 1 ? loc("front.towardNamed", { name }) : loc("front.toward"),
      value: signed(value), valueClass: valueClass(value),
      secret: secret ? loc("front.towardHidden", { n: signed(secret) }) : "",
    };
  });
  const between = parties.length ? standing.filter((row) => parties.some(({ subjects }) => matchesSubject(row.subject, subjects))) : standing;
  return {
    aims: faction.toObject().system.aims.map((aim, index) => ({ ...aim, index, raised: index > 0 })).filter((aim) => judge || !aim.hidden),
    leading: members.find(({ uuid }) => uuid === leaderUuid) ?? null,
    titled: members.filter(({ uuid, title }) => title && uuid !== leaderUuid),
    toward,
    between: newestFirst(between).slice(0, NEWEST),
  };
}

/**
 * Ask for an aim: what is wanted, when it comes up, its page, and for a Judge whether it is hidden.
 * @param {string} title
 * @param {Partial<Aim>} given what the boxes open with
 * @returns {Promise<Aim | null>}
 */
async function askAim(title, given) {
  const line = (/** @type {"when" | "page"} */ name) => group(loc(`aims.${name}`), `<input type="text" name="${name}" value="${esc(given[name] ?? "")}">`);
  const content = [
    group(loc("aims.text"), `<textarea name="text" rows="3">${esc(given.text ?? "")}</textarea>`),
    line("when"),
    line("page"),
    game.user.isGM ? `<label class="acks-check"><input type="checkbox" name="hidden"${given.hidden ? " checked" : ""}> ${esc(loc("standing.hidden"))}</label>` : "",
  ].join("");
  const answer = /** @type {unknown} */ (await foundry.applications.api.DialogV2.prompt(/** @type {never} */ ({
    window: { title },
    classes: [...DIALOG_CLASSES, "acks-extras-scroll", "acks-extras-win--prompt"],
    content,
    ok: {
      callback: (/** @type {Event} */ _event, /** @type {{form: HTMLFormElement}} */ { form }) => {
        const data = new FormData(form);
        const read = (/** @type {string} */ name) => /** @type {string | null} */ (data.get(name))?.trim() ?? "";
        return { text: read("text"), when: read("when"), page: read("page"), hidden: data.has("hidden") };
      },
    },
    rejectClose: false,
  })));
  const aim = /** @type {Aim | null} */ (answer);
  return aim?.text ? aim : null;
}

/**
 * Write the aims against the stored list. A hidden one is a Judge's alone to change.
 * @param {Wanting} faction
 * @param {number} index the aim pressed
 * @param {(aims: Aim[], aim: Aim) => Aim[] | Promise<Aim[]>} change the list after it
 */
async function changeAim(faction, index, change) {
  const { aims } = faction.toObject().system;
  const aim = aims[index];
  if (aim && mayCurate(faction) && (game.user.isGM || !aim.hidden)) await faction.update({ "system.aims": await change(aims, aim) });
}

/** The page's presses, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const FRONT_ACTIONS = {
  addAim: owned(async (/** @type {Wanting} */ faction) => {
    const aim = await askAim(loc("aims.addTitle", { name: faction.name }), {});
    if (aim) await faction.update({ "system.aims": [...faction.toObject().system.aims, aim] });
  }),
  editAim: owned((/** @type {Wanting} */ faction, index) => changeAim(faction, index, async (aims, aim) => {
    const next = await askAim(loc("aims.editTitle", { name: faction.name }), aim);
    return next ? aims.with(index, next) : aims;
  })),
  raiseAim: owned((/** @type {Wanting} */ faction, index) => changeAim(faction, index, (aims, aim) => (index > 0 ? aims.toSpliced(index, 1).toSpliced(index - 1, 0, aim) : aims))),
  removeAim: owned((/** @type {Wanting} */ faction, index) => changeAim(faction, index, (aims) => aims.toSpliced(index, 1))),
};
