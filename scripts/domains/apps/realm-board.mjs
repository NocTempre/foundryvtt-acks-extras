// @ts-check
/* global game */
/**
 * The realm's month on the Realm tab, which only the Judge is shown: a row for
 * the domain and each one under it, and the month's throws in the order the
 * campaign takes them (JJ 97-99). A press on a row is that domain's own press,
 * its board on a right click; a press under a column runs it for every row
 * that still owes it.
 */
import { LANG_PREFIX } from "../constants.mjs";
import { vassalsOf } from "../domains.mjs";
import { daysOwed, incursionSet, throwIncursions } from "../incursions.mjs";
import { domainMonth, openDomainMonth, runMonths } from "../month.mjs";
import { pressPeace } from "../peace.mjs";
import { pressVagary } from "../vagaries.mjs";
import { rolledThisMonth, pressFavor } from "./favor-board.mjs";
import { pressThrow } from "./incursion-board.mjs";
import { pressMonth } from "./month-board.mjs";
import { openVagaries } from "./vagaries-window.mjs";
import { rollAction } from "../../lib/throw-dialog.mjs";
import { docOf, makeLoc, wholeDoc } from "../../lib/util.mjs";

/** @typedef {import("../month.mjs").DomainActor} DomainActor */

const REALM_PREFIX = `${LANG_PREFIX}.realmMonth`;
const loc = makeLoc(REALM_PREFIX);

/**
 * A domain and every one under it, the lowest morale first, as the campaign rolls them (JJ 99).
 * @param {DomainActor} domain
 * @returns {DomainActor[]}
 */
function realmOf(domain) {
  /** @type {Map<string, DomainActor>} */
  const found = new Map();
  const walk = (/** @type {DomainActor} */ at) => {
    if (found.has(at.uuid)) return;
    found.set(at.uuid, at);
    for (const vassal of /** @type {DomainActor[]} */ (vassalsOf(at))) walk(vassal);
  };
  walk(domain);
  return [...found.values()].toSorted((a, b) => moraleOf(a) - moraleOf(b));
}

/** @param {DomainActor} domain */
const moraleOf = (domain) => domainMonth(domain).before;

/**
 * Whether the domain answers to a lord, linked or only named.
 * @param {DomainActor} domain
 */
const hasLord = ({ system: { parentUuid, liegeName } }) => Boolean(parentUuid || liegeName);

/**
 * The words under a domain's encounters press.
 * @param {DomainActor} domain
 */
const owedText = (domain) => (domain.system.incursions.method === "periodic" ? loc("periodic") : loc("days", { n: String(daysOwed(domain)) }));

/**
 * What the tab draws of the realm's month.
 * @param {DomainActor} domain
 */
export function realmMonthView(domain) {
  return realmOf(domain).map((row) => {
    const { month } = row.system;
    const { run, behind } = openDomainMonth(row);
    return {
      uuid: row.uuid,
      name: row.name,
      morale: moraleOf(row),
      lord: hasLord(row),
      favor: loc(rolledThisMonth(row) ? "done" : "owed"),
      recruiting: month.recruiting,
      vagary: month.vagary,
      owed: owedText(row),
      month: run ? loc("done") : loc("behind", { n: String(behind) }),
    };
  });
}

/** What each column runs for a whole realm: the rows that still owe it, and the press. */
const COLUMNS = Object.freeze({
  /** @param {DomainActor[]} realm */
  async favors(realm) {
    for (const row of realm.filter((d) => hasLord(d) && !rolledThisMonth(d))) await pressFavor(row, null);
  },
  /** @param {DomainActor[]} realm */
  async vagaries(realm) {
    for (const row of realm.filter(({ system: { month } }) => month.recruiting && !month.vagary)) await pressVagary(row, null);
  },
  /** @param {DomainActor[]} realm */
  async encounters(realm) {
    await incursionSet.load();
    for (const row of realm) await throwIncursions(row);
  },
  /** @param {DomainActor[]} realm */
  async months(realm) {
    await runMonths(realm.filter((row) => !openDomainMonth(row).run));
  },
});

/** Each column's press on one row. */
const ROWS = Object.freeze({ favors: pressFavor, vagaries: pressVagary, encounters: pressThrow, months: pressMonth });

/**
 * A press of one column: on its row's domain, or for the realm where it stands under the column.
 * @param {keyof typeof COLUMNS} column
 */
const onColumn = (column) => rollAction(/** @type {(this: {actor: DomainActor, submit: () => Promise<unknown>}, event: Event, target: HTMLElement) => Promise<void>} */ (async function realmPress(event, target) {
  if (!game.user.isGM) return;
  await this.submit();
  const { uuid } = target.dataset;
  if (!uuid) await COLUMNS[column](realmOf(this.actor));
  const row = uuid ? /** @type {DomainActor | null} */ (wholeDoc(uuid)) : null;
  if (row) await ROWS[column](row, event);
}));

/** The presses of the realm's month, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const REALM_ACTIONS = {
  realmFavors: onColumn("favors"),
  realmVagaries: onColumn("vagaries"),
  domainPeace: rollAction(/** @type {(this: {actor: DomainActor, submit: () => Promise<unknown>}, event: Event) => Promise<void>} */ (async function peacePress(event) {
    if (!game.user.isGM) return;
    await this.submit();
    await pressPeace(this.actor, event);
  })),
  /** @type {(this: {actor: DomainActor}, event: Event, target: HTMLElement) => Promise<void>} */
  async realmForces(_event, target) {
    const row = target.dataset["uuid"] ? docOf(target.dataset["uuid"]) : this.actor;
    if (game.user.isGM && row) await openVagaries(/** @type {Actor.Stored} */ (row));
  },
  realmEncounters: onColumn("encounters"),
  realmMonths: onColumn("months"),
  /**
   * Say whether a row's ruler raises troops this month.
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  async realmRecruiting(_event, target) {
    const row = game.user.isGM && target.dataset["uuid"] ? /** @type {DomainActor | null} */ (wholeDoc(target.dataset["uuid"])) : null;
    await row?.update(/** @type {never} */ ({ "system.month.recruiting": !row.system.month.recruiting }));
  },
};
