// @ts-check
/* global game, foundry */
/**
 * The Senate tab of an organisation that is one (RR 355-359): what it draws, the
 * fields it writes, and its presses. A click runs a press with what the tab
 * shows; a right click opens the figures of it first.
 */
import { LANG_PREFIX } from "../constants.mjs";
import { allDomains, vassalsOf } from "../../domains/domains.mjs";
import { realmFamilies } from "../../domains/month.mjs";
import { plain } from "../hijinks.mjs";
import { BRIBE_TERMS, PETITION_KINDS, SENATE_STATES, partiesOf, rowFor, seatsOf } from "../senate-logic.mjs";
import {
  daysTo, endSenate, foundSenate, freshSenator, holdVote, leadersOf, minimumLevelOf, realmOf, rollSenators, rulerActorOf, senateSet, senatorName, servesRuler, tablesNow, voteRows,
} from "../senate.mjs";
import { SENATE_KIND } from "../senate-realm.mjs";
import { hitDiceOrLevel } from "../../lib/actor-read.mjs";
import { actorSocket, isBeing, makeActorLabel } from "../../lib/actor-socket.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { bindSockets, socketView } from "../../lib/document-socket.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { inTurn } from "../../lib/record-delete.mjs";
import { askBoard, askThrows, asksBoard, rollAction } from "../../lib/throw-dialog.mjs";
import { escape as esc, makeLoc, numOrNull, wholeDoc } from "../../lib/util.mjs";
import { secondsPerDay } from "../../lib/world-time.mjs";

/** @typedef {import("../senate.mjs").Senate} Senate */
/** @typedef {import("../senate-logic.mjs").Senator} Senator */
/** @typedef {import("../senate-logic.mjs").Petition} Petition */
/** @typedef {{actor: Senate, element: HTMLElement, isEditable: boolean}} Sheet */
/** @typedef {{value: string, label: string, selected: boolean}} Option */
/** @typedef {{uuid: string, name: string, system: {rulerUuid: string}}} DomainLike */

const SENATE_PREFIX = `${LANG_PREFIX}.senate`;
const loc = makeLoc(SENATE_PREFIX);
/** The steps of a rival's bribe, none first. */
const RIVAL_BRIBES = Object.freeze(["0", "1", "2", "3"]);
const SIDES = Object.freeze(["", "ruler", "rivals"]);

/**
 * The senators each open sheet shows whole, so that a redraw folds none of them.
 * @type {WeakMap<object, Set<string>>}
 */
const unfolded = new WeakMap();

/**
 * @param {readonly string[]} values
 * @param {(value: string) => string} label
 * @param {string | number | null} chosen
 * @returns {Option[]}
 */
const options = (values, label, chosen) => values.map((value) => ({ value, label: label(value), selected: value === String(chosen ?? "") }));

/** @param {Senate} senate */
export const isSenate = ({ system }) => system.kind === SENATE_KIND;

/* ------------------------- what the tab draws ------------------------- */

/**
 * The least and most seats a realm of this many families may have, "" where it is not known.
 * @param {Senate} senate
 */
function sizeTip(senate) {
  const realm = realmOf(senate);
  const families = realm ? realmFamilies(/** @type {never} */ (realm)) : null;
  const row = families === null ? null : rowFor(tablesNow().sizes, families);
  return row ? loc("tip.seatsFor", { families: gpText(families ?? 0), least: gpText(row.least ?? 0), most: gpText(row.most ?? 0) }) : loc("tip.seats");
}

/**
 * What a sitting senate brings the realm, in lines.
 * @param {Senate} senate
 * @returns {string[]}
 */
function benefitsOf({ system }) {
  if (system.senate.state !== "sitting") return [];
  const { figures } = tablesNow();
  const lines = /** @type {const} */ (["baseMorale", "vassalLoyalty"]).flatMap((key) => (typeof figures[key] === "number" ? [loc(`benefit.${key}`, { n: key === "baseMorale" ? signed(figures[key]) : String(figures[key]) })] : []));
  return [...lines, loc("benefit.duty"), loc("benefit.levy")];
}

/** @param {string[]} held */
const aimsLeft = (held) => tablesNow().objectives.map(({ name }) => name).filter((name) => !held.includes(name));

/**
 * @param {Senator} senator
 * @param {{senate: Senate, open: Set<string>, editable: boolean}} on
 */
function senatorView(senator, { senate, open, editable }) {
  const { offices } = tablesNow();
  const office = offices.findLast((row) => senator.level !== null && row.level <= senator.level);
  const price = (/** @type {string} */ term) => {
    const gp = office ? /** @type {unknown} */ (Reflect.get(office, `${term}Gp`)) : null;
    return typeof gp === "number" ? ` (${gpText(gp)} gp)` : "";
  };
  // Another seat is told a senator's votes and aims once the Judge has shown them.
  const known = game.user.isGM || senator.revealed;
  return {
    ...senator,
    known,
    open: open.has(senator.id),
    name: senatorName(senator),
    socket: socketView({ key: `senator-${senator.id}`, legend: loc("field.name"), uuid: senator.uuid, word: senator.name || loc("nobody"), editable, removable: false, listed: true, makeLabel: makeActorLabel(loc("field.name")) }),
    office: office?.title ?? "",
    votesText: known ? String(senator.votes ?? "—") : "?",
    aims: known ? senator.aims : [],
    aimOptions: aimsLeft(senator.aims),
    bribeOptions: options(BRIBE_TERMS, (term) => `${loc(`bribe.${term || "none"}`)}${price(term)}`, senator.bribe),
    rivalBribeOptions: options(RIVAL_BRIBES, (n) => loc(`rivalBribe.${n}`), senator.rivalBribe),
    pressedOptions: options(SIDES, (side) => loc(`side.${side || "none"}`), senator.pressed),
    escapedOptions: options(SIDES, (side) => loc(`side.${side || "none"}`), senator.escaped),
    directedOptions: options(["", "for", "against"], (vote) => loc(`directed.${vote || "none"}`), senator.directed),
    henchmanOptions: options(["", "yes", "no"], (said) => (said ? loc(`henchman.${said}`) : loc("henchman.auto", { said: loc(`henchman.${servesRuler({ ...senator, henchman: "" }, rulerActorOf(senate)) ? "yes" : "no"}`) })), senator.henchman),
  };
}

/**
 * @param {Petition} petition
 */
function petitionView(petition) {
  return {
    ...petition,
    name: petition.title || loc(`petition.${petition.kind}`),
    outcomeLabel: petition.outcome ? loc(`outcome.${petition.outcome}`) : "",
    kindOptions: options(PETITION_KINDS, (kind) => loc(`petition.${kind}`), petition.kind),
    outcomeOptions: options(["", "passed", "failed", "undecided"], (said) => loc(`outcome.${said || "none"}`), petition.outcome),
    lists: /** @type {const} */ (["helps", "hinders"]).map((key) => ({ key, label: loc(`field.${key}`), tip: loc(`tip.${key}`), held: petition[key], left: aimsLeft(petition[key]) })),
    ballots: petition.ballots.map(({ name, votes, vote }) => `${name} (${votes}): ${loc(`ballot.${vote}`)}`).join(", "),
  };
}

/**
 * What the tab draws, once its tables have been asked for.
 * @param {Sheet} sheet
 */
export async function senateView(sheet) {
  await senateSet.load();
  const { actor: senate, isEditable } = sheet;
  const { system } = senate;
  const { senate: base, senators } = system;
  const leaders = leadersOf(base.seats);
  const ruler = rulerActorOf(senate);
  /** @type {Set<string>} */
  const open = unfolded.get(sheet) ?? new Set();
  const held = seatsOf(null, senators);
  const domains = new Map(/** @type {DomainLike[]} */ (/** @type {unknown} */ (allDomains())).map(({ uuid, name }) => [uuid, name]));
  return {
    lock: isEditable ? "" : "disabled",
    base,
    blank: tablesNow().votes.length > 0 ? "" : loc("blank"),
    realmOptions: options(["", ...domains.keys()], (uuid) => domains.get(uuid) ?? "—", base.realmUuid),
    stateOptions: options(SENATE_STATES, (state) => loc(`state.${state}`), base.state),
    troopOptions: options(["", "some", "all"], (said) => loc(`troops.${said || "none"}`), base.troops),
    ruler: ruler ? { uuid: ruler.uuid, name: ruler.name } : null,
    seatsTip: sizeTip(senate),
    level: minimumLevelOf(senate) ?? "—",
    loyalDays: daysTo(base.loyalUntil),
    againDays: daysTo(base.againAt),
    benefits: benefitsOf(senate),
    mayRoll: game.user.isGM && isEditable && leaders !== null,
    parties: partiesOf(senators),
    partiesText: game.user.isGM ? partiesOf(senators).map(({ name, votes }) => `${name} ${votes}`).join(", ") : "",
    heldText: game.user.isGM ? loc("held", { held: gpText(held), seats: base.seats === null ? "—" : gpText(base.seats) }) : "",
    senators: senators.map((senator) => senatorView(senator, { senate, open, editable: isEditable })),
    petitions: system.petitions.map((petition) => petitionView(petition)),
    adds: isEditable ? socketView({ key: "senatorAdd", legend: loc("senatorAdd"), icon: "fa-user-plus", hint: loc("senatorDrop"), listed: true, makeLabel: makeActorLabel(loc("field.name")) }) : null,
    kindOptions: options(PETITION_KINDS, (kind) => loc(`petition.${kind}`), PETITION_KINDS[0] ?? ""),
  };
}

/* ------------------------- the fields ------------------------- */

/** The number fields that may stand empty; any other cleared one goes back to nothing added. */
const MAY_BE_BLANK = new Set(["seats", "minimumLevel", "level", "votes", "loyalDays", "againDays"]);
/** The base fields given as days from now, and the time each is stored as. */
const AS_DAYS = Object.freeze(/** @type {Record<string, string>} */ ({ loyalDays: "loyalUntil", againDays: "againAt" }));

/**
 * What a field holds, as the document stores it.
 * @param {HTMLInputElement | HTMLSelectElement} input
 * @param {string} field
 * @returns {string | number | boolean | null}
 */
function valueOf(input, field) {
  if (input.type === "checkbox") return /** @type {HTMLInputElement} */ (input).checked;
  if (input.type !== "number" && input.dataset["dtype"] !== "Number") return input.value;
  return numOrNull(input.value) ?? (MAY_BE_BLANK.has(field) ? null : 0);
}

/**
 * The senator or petition a control stands in.
 * @param {HTMLElement} target
 * @returns {{list: "senators" | "petitions", id: string}}
 */
function rowOf(target) {
  const row = /** @type {HTMLElement | null} */ (target.closest("[data-row]"));
  return { list: row?.dataset["list"] === "senators" ? "senators" : "petitions", id: row?.dataset["row"] ?? "" };
}

/** @typedef {Record<string, unknown> & {id: string}} SenateRow */

/**
 * Write the senators or the petitions anew in their turn, so each write changes what the one before it left.
 * @param {Senate} senate
 * @param {"senators" | "petitions"} list
 * @param {(rows: SenateRow[]) => object[]} change
 */
const storeList = (senate, list, change) => inTurn(senate, async () => {
  const rows = /** @type {SenateRow[]} */ (/** @type {unknown} */ (plain(/** @type {never[]} */ (senate.system[list]))));
  await senate.update(/** @type {never} */ ({ [`system.${list}`]: change(rows) }));
});

/**
 * Write one senator or petition anew; the list it stands in is written whole.
 * @param {Senate} senate
 * @param {{list: "senators" | "petitions", id: string}} row
 * @param {(held: Record<string, unknown>) => Record<string, unknown>} change
 */
const rewrite = (senate, { list, id }, change) => storeList(senate, list, (rows) => rows.map((held) => (held.id === id ? { ...held, ...change(held) } : held)));

/**
 * Store one field of the tab.
 * @param {Senate} senate
 * @param {HTMLInputElement | HTMLSelectElement} input
 */
function keepField(senate, input) {
  const field = input.dataset["senate"] ?? "";
  const value = valueOf(input, field);
  if (input.closest("[data-row]")) return rewrite(senate, rowOf(input), () => ({ [field]: value, ...(field === "outcome" ? { at: value ? game.time.worldTime : null } : {}) }));
  const stored = AS_DAYS[field];
  if (stored) return senate.update(/** @type {never} */ ({ [`system.senate.${stored}`]: value === null ? null : game.time.worldTime + Number(value) * secondsPerDay() }));
  return senate.update(/** @type {never} */ ({ [`system.senate.${field}`]: value }));
}

/** What a person brings to their seat: who they are and the level they vote with. */
const seatOf = (/** @type {string} */ uuid) => {
  const actor = /** @type {Actor.Stored | null} */ (wholeDoc(uuid));
  return { uuid, name: actor?.name ?? "", level: Math.floor(hitDiceOrLevel(actor) || 0) };
};

/**
 * Wire each senator's socket and the one that seats another.
 * @param {Sheet} sheet
 */
function bindSenators({ actor: senate, element, isEditable }) {
  const seated = new Set(senate.system.senators.map(({ uuid }) => uuid));
  const fits = (/** @type {Actor.Stored} */ person) => !seated.has(person.uuid);
  const taken = { fits, takes: (/** @type {import("../../lib/actor-socket.mjs").ActorLike} */ doc) => isBeing(doc) && !seated.has(doc.uuid ?? ""), refusal: loc("notSeat") };
  /** @type {[string, import("../../lib/document-socket.mjs").Socket][]} */
  const seats = senate.system.senators.map(({ id, uuid: held, name }) => [`senator-${id}`, actorSocket({
    ...taken, name: held ? "" : name, write: (uuid) => rewrite(senate, { list: "senators", id }, () => (uuid ? seatOf(uuid) : { uuid, name: "" })),
  })]);
  const senatorAdd = actorSocket({ ...taken, write: (uuid) => storeList(senate, "senators", (rows) => [...rows, freshSenator(seatOf(uuid))]) });
  bindSockets(element, { ...Object.fromEntries(seats), senatorAdd }, { editable: isEditable });
}

/**
 * Listen to the tab's fields; the event stops here, so the form's own submit writes no stale list beside it.
 * @param {Sheet} sheet
 */
export function bindSenate(sheet) {
  bindSenators(sheet);
  for (const input of /** @type {NodeListOf<HTMLInputElement>} */ (sheet.element.querySelectorAll("[data-senate]"))) {
    input.addEventListener("change", (event) => {
      event.stopPropagation();
      void keepField(sheet.actor, input);
    });
  }
  for (const row of /** @type {NodeListOf<HTMLDetailsElement>} */ (sheet.element.querySelectorAll('details[data-list="senators"]'))) {
    row.addEventListener("toggle", () => {
      const open = unfolded.get(sheet) ?? new Set();
      if (row.open) open.add(row.dataset["row"] ?? "");
      else open.delete(row.dataset["row"] ?? "");
      unfolded.set(sheet, open);
    });
  }
}

/* ------------------------- the presses ------------------------- */

const pickOf = (/** @type {Sheet} */ { element }, /** @type {string} */ pick) => /** @type {HTMLSelectElement | null} */ (element.querySelector(`[data-pick="${pick}"]`))?.value ?? "";
const petitionAt = (/** @type {Sheet} */ { actor }, /** @type {HTMLElement} */ target) => plain(actor.system.petitions).find((row) => row.id === rowOf(target).id) ?? null;

/**
 * One count, typed on a board or left to the dice.
 * @param {{title: string, label: string, dice: string}} ask
 * @returns {Promise<{typed: number | null} | null>} null when the board was closed
 */
const askCount = ({ title, label, dice }) => askBoard({
  title,
  content: `<div class="form-group"><label for="senate-count">${esc(label)}</label>
  <input type="number" id="senate-count" name="count" min="0" step="1" value=""><p class="hint">${esc(loc("board.dice", { dice: dice || "—" }))}</p></div>`,
  read: (valueAt) => ({ typed: numOrNull(valueAt("count")) }),
});

const diceOf = (/** @type {string} */ key) => String(tablesNow().figures[key] ?? "");

/**
 * @param {Senate} senate
 * @param {Event} event
 */
async function runRoll(senate, event) {
  if (!asksBoard(event)) return rollSenators(senate);
  const said = await askCount({ title: loc("roll"), label: loc("board.count"), dice: leadersOf(senate.system.senate.seats)?.leaders ?? "" });
  return said && rollSenators(senate, said.typed === null ? {} : { count: said.typed });
}
const pressRoll = senateSet.command(runRoll);

/**
 * @param {Senate} senate
 * @param {Event} event
 */
async function runFound(senate, event) {
  if (!asksBoard(event)) return foundSenate(senate);
  const said = await askCount({ title: loc("found"), label: loc("board.months"), dice: diceOf("loyalDice") });
  return said && foundSenate(senate, said.typed === null ? {} : { months: said.typed });
}
const pressFound = senateSet.command(runFound);

/**
 * The rulers of the domains that answer straight to a realm, each once.
 * @param {DomainLike | null} realm
 * @returns {Actor.Stored[]}
 */
function vassalRulersOf(realm) {
  if (!realm) return [];
  const rulers = /** @type {DomainLike[]} */ (vassalsOf(realm)).map((vassal) => /** @type {Actor.Stored | null} */ (wholeDoc(vassal.system.rulerUuid)));
  return [...new Set(rulers.filter((ruler) => ruler !== null))];
}

/**
 * @param {Senate} senate
 * @param {Event} event
 */
async function runEnd(senate, event) {
  const said = asksBoard(event) ? await askCount({ title: loc("end"), label: loc("board.again"), dice: diceOf("againDice") }) : { typed: null };
  if (!said || !(await confirmDelete({ title: loc("end"), text: loc("endAsk", { name: senate.name }), yes: loc("end"), always: true }))) return;
  await endSenate(senate, { vassalRulers: vassalRulersOf(realmOf(senate)), months: said.typed ?? undefined });
}
const pressEnd = senateSet.command(runEnd);

/**
 * @param {Senate} senate
 * @param {Petition} petition
 * @param {Event} event
 */
async function runVote(senate, petition, event) {
  const edits = await askThrows({ title: petition.title || loc(`petition.${petition.kind}`), rows: voteRows(senate, petition), event });
  if (edits) await holdVote(senate, petition, edits);
}
const pressVote = senateSet.command(runVote);

/**
 * A press on the sheet, for a seat Foundry lets write the senate.
 * @param {(sheet: Sheet, target: HTMLElement, event: Event) => unknown} press
 * @returns {(this: Sheet, event: Event, target: HTMLElement) => Promise<void>}
 */
const owned = (press) => async function pressed(event, target) {
  if (this.isEditable) await press(this, target, event);
};

/** The list of aims a control writes: a senator's own, or what a petition helps or hinders. */
const aimList = (/** @type {HTMLElement} */ target) => /** @type {HTMLElement | null} */ (target.closest("[data-aims]"))?.dataset["aims"] ?? "aims";

/** The tab's presses, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const SENATE_ACTIONS = {
  senateRoll: rollAction(owned(({ actor }, _target, event) => pressRoll(actor, event))),
  senateFound: rollAction(owned(({ actor }, _target, event) => pressFound(actor, event))),
  senateEnd: rollAction(owned(({ actor }, _target, event) => pressEnd(actor, event))),
  senateVote: rollAction(owned((sheet, target, event) => {
    const petition = petitionAt(sheet, target);
    return petition && pressVote(sheet.actor, petition, event);
  })),
  senateSenatorAdd: owned((sheet) => {
    const more = { name: loc("numbered", { n: String(sheet.actor.system.senators.length + 1) }), level: minimumLevelOf(sheet.actor) };
    return storeList(sheet.actor, "senators", (rows) => [...rows, freshSenator(more)]);
  }),
  senatePetitionAdd: owned((sheet) => {
    const fresh = { id: foundry.utils.randomID(), kind: pickOf(sheet, "petition"), title: "", byParty: false, helps: [], hinders: [], minorFor: 0, minorAgainst: 0, modifier: 0, outcome: "", at: null, ballots: [] };
    return storeList(sheet.actor, "petitions", (rows) => [...rows, fresh]);
  }),
  senateRowDelete: owned(async ({ actor }, target) => {
    const { list, id } = rowOf(target);
    const name = target.dataset["name"] ?? "";
    if (await confirmDelete({ text: loc("remove", { name }) })) await storeList(actor, list, (rows) => rows.filter((row) => row.id !== id));
  }),
  senateAimAdd: owned(({ actor }, target) => {
    const list = aimList(target);
    const aim = /** @type {HTMLSelectElement | null | undefined} */ (target.closest("[data-aims]")?.querySelector("select"))?.value ?? "";
    return aim ? rewrite(actor, rowOf(target), (held) => ({ [list]: [.../** @type {string[]} */ (held[list]), aim] })) : null;
  }),
  senateAimDrop: owned(({ actor }, target) => {
    const list = aimList(target);
    return rewrite(actor, rowOf(target), (held) => ({ [list]: /** @type {string[]} */ (held[list]).filter((aim) => aim !== target.dataset["aim"]) }));
  }),
};
