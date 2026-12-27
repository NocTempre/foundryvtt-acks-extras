// @ts-check
/* global game, Roll, foundry, ChatMessage */
/**
 * The senate of a live realm (RR 355-359): its leading senators rolled up, its
 * votes, its founding and its end. The arithmetic is `senate-logic.mjs`. Every
 * figure a press works out lands in a field of the Senate tab, and each press
 * writes the senate once.
 */
import { LANG_PREFIX } from "./constants.mjs";
import DEFINITIONS from "./rule-sets.mjs";
import { counted, fitted, freshTally, isSettled, outcomeOf, rowFor, seatsOf, speechParts, voteOf, voteParts, votersOf } from "./senate-logic.mjs";
import { plain } from "./hijinks.mjs";
import { classLevel, inService } from "../lib/actor-read.mjs";
import { signed } from "../lib/frame-model.mjs";
import { inTurn } from "../lib/record-delete.mjs";
import { postInChatMode, postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { ruleSets } from "../lib/rules/rule-set.mjs";
import { optTable } from "../lib/tables.mjs";
import { editedThrow, savedChange } from "../lib/throw-dialog.mjs";
import { rollThrow } from "../lib/throws.mjs";
import { proficiencyRows } from "../lib/typed-modifiers.mjs";
import { docOf, makeLoc, wholeDoc } from "../lib/util.mjs";
import { alignmentKey, slug } from "../lib/vocab.mjs";
import { monthsToDays, secondsPerDay } from "../lib/world-time.mjs";

/** @typedef {import("./senate-logic.mjs").Senator} Senator */
/** @typedef {import("./senate-logic.mjs").Petition} Petition */
/** @typedef {import("./senate-logic.mjs").Voter} Voter */
/** @typedef {import("./senate-logic.mjs").Part} Part */
/** @typedef {import("./senate-logic.mjs").Ruler} Ruler */
/** @typedef {import("./senate-logic.mjs").Tally} Tally */
/** @typedef {import("./senate-logic.mjs").Vote} Vote */
/** @typedef {import("./senate-logic.mjs").Figures} Figures */
/** @typedef {import("../lib/throw-dialog.mjs").ThrowEdits} ThrowEdits */
/** @typedef {import("../lib/throw-dialog.mjs").ThrowRow} ThrowRow */
/** @typedef {import("../lib/roll-card.mjs").RollCardRow} RollCardRow */
/** @typedef {import("../lib/roll-card.mjs").RollCardAction} RollCardAction */
/** @typedef {import("./senate-logic.mjs").Standing & {realmUuid: string, seats: number | null, minimumLevel: number | null, state: string, loyalUntil: number | null, againAt: number | null}} Base */
/** @typedef {Actor.Stored & {system: {kind: string, senate: Base, senators: Senator[], petitions: Petition[], leaderUuid: string}}} Senate */
/** @typedef {Actor.Stored & {system: {rulerUuid: string, morale: {current: number | null, base: number | null}, month: {calamity: number | null}}}} Realm */
/** @typedef {Roll.Evaluated<Roll<Record<string, unknown>>>[]} Dice */
/** @typedef {{voter: Voter, band: string, vote: Vote, name: string, total: number | null, natural: number | null, parts: Part[], changed: string}} Cast */

const SENATE_PREFIX = `${LANG_PREFIX}.senate`;
const loc = makeLoc(SENATE_PREFIX);

/** The tables the tab reads, loaded as a press begins. */
export const senateSet = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (ruleSets(DEFINITIONS)["senate"]);

/** @param {string} id */
const rows = (id) => /** @type {{rows?: unknown[]} | null} */ (optTable("senate", id))?.rows ?? [];

/** The document's tables as the tab reads them, each empty where it is not imported. */
export const tablesNow = () => ({
  sizes: /** @type {{min: number | null, max: number | null, least: number | null, most: number | null}[]} */ (rows("sizes")),
  seats: /** @type {{min: number | null, max: number | null, below: number | null, leaders: string, votes: string}[]} */ (rows("seats")),
  offices: /** @type {{level: number, title: string, worth: string, land: string, families: string, dayGp: number | null, weekGp: number | null, monthGp: number | null, yearGp: number | null}[]} */ (rows("offices")),
  objectives: /** @type {{roll: number, name: string}[]} */ (rows("objectives")),
  votes: /** @type {{id: string, name: string, min: number | null, max: number | null}[]} */ (rows("votes")),
  modifiers: /** @type {import("./senate-logic.mjs").Modifier[]} */ (rows("modifiers")),
  figures: /** @type {Figures} */ (optTable("senate", "figures") ?? {}),
});

const wordOf = (/** @type {unknown} */ value) => (typeof value === "string" ? value : "");
const numberOf = (/** @type {unknown} */ value) => (typeof value === "number" ? value : null);

/**
 * The parts of a roll in words, each with its sign.
 * @param {Part[]} parts
 * @returns {string}
 */
export const partsText = (parts) => parts.map(({ key, value }) => `${loc(`part.${key}`)} ${signed(value)}`).join(", ");

/**
 * The aim of a senator who wants another ruler, by the name the page gives it.
 * @returns {string}
 */
function unseatAim() {
  const { objectives, figures } = tablesNow();
  const named = wordOf(figures["unseatAim"]).toLowerCase();
  return objectives.find((row) => named !== "" && row.name.toLowerCase() === named)?.name ?? loc("unseat");
}

const totalOf = (/** @type {Part[]} */ parts) => parts.reduce((n, { value }) => n + value, 0);

/** @param {Senate} senate */
export const realmOf = ({ system }) => /** @type {Realm | null} */ (wholeDoc(system.senate.realmUuid));

/**
 * Who the senate answers: the realm's ruler, or the leader the organisation names.
 * @param {Senate} senate
 * @returns {Actor.Stored | null}
 */
export const rulerActorOf = (senate) => /** @type {Actor.Stored | null} */ (wholeDoc(realmOf(senate)?.system.rulerUuid ?? "") ?? wholeDoc(senate.system.leaderUuid));

/**
 * What of the ruler sways a vote, null with nobody to read.
 * @param {Senate} senate
 * @returns {Ruler | null}
 */
export function rulerOf(senate) {
  const actor = rulerActorOf(senate);
  if (!actor) return null;
  const { alignment = "" } = /** @type {{details?: {alignment?: string}}} */ (/** @type {unknown} */ (actor.system)).details ?? {};
  const holds = (/** @type {string} */ token, /** @type {RegExp} */ pattern) => proficiencyRows(actor, { token, pattern }) !== null;
  const { current = null, base = null } = realmOf(senate)?.system.morale ?? {};
  return { morale: current ?? base, diplomacy: holds("diplomacy", /^diplomacy/iu), mysticAura: holds("mysticaura", /^mystic aura/iu), lawful: alignmentKey(alignment) === "lawful", briber: holds("bribery", /^bribery/iu) };
}

const managerOf = (/** @type {Actor.Stored} */ actor) => (inService(actor) ? game.actors.get(/** @type {{system: {retainer: {managerid: string}}}} */ (/** @type {unknown} */ (actor)).system.retainer.managerid) ?? null : null);

/**
 * Whether a senator serves the ruler, or one who does, as a hand set it or as the actors say.
 * @param {Senator} senator
 * @param {Actor.Stored | null} ruler
 * @returns {boolean}
 */
export function servesRuler({ henchman, uuid }, ruler) {
  if (henchman) return henchman === "yes";
  const actor = /** @type {Actor.Stored | null} */ (wholeDoc(uuid));
  if (actor === null || ruler === null) return false;
  const lord = managerOf(actor);
  return lord !== null && (lord.id === ruler.id || managerOf(lord)?.id === ruler.id);
}

/**
 * What a senator is called: their actor's name, or the one written down.
 * @param {Senator} senator
 * @returns {string}
 */
export const senatorName = ({ uuid, name }) => /** @type {Actor.Stored | null} */ (docOf(uuid))?.name ?? (name || loc("nobody"));

/** The days a time in the world is still off, 0 once it is past, null for none. */
export const daysTo = (/** @type {number | null} */ until) => (until === null ? null : Math.max(0, Math.ceil((until - game.time.worldTime) / secondsPerDay())));

/**
 * Who votes on a petition, in the order they vote, and what each roll is made with before anyone has spoken.
 * @param {Senate} senate
 * @param {Petition} petition
 * @returns {{voter: Voter, name: string, parts: Part[]}[]}
 */
export function electorate(senate, petition) {
  const { modifiers, figures } = tablesNow();
  const actor = rulerActorOf(senate);
  const vote = { ruler: rulerOf(senate), standing: senate.system.senate, petition, modifiers, figures, serves: (/** @type {Senator} */ senator) => servesRuler(senator, actor) };
  return votersOf(plain(senate.system.senators), petition.byParty).map((voter) => {
    const [first] = voter.members;
    return { voter, name: first?.id === voter.key ? senatorName(first) : voter.name, parts: voteParts(voter, vote) };
  });
}

/** The name a voter's saved change is kept under on the senate. */
const savedId = (/** @type {Voter} */ { key }) => `senate-${slug(key)}`;

/**
 * The rows of a petition's board, one for each who will roll.
 * @param {Senate} senate
 * @param {Petition} petition
 * @returns {ThrowRow[]}
 */
export const voteRows = (senate, petition) => electorate(senate, petition)
  .filter(({ voter }) => toldVote(senate, voter) === null)
  .map(({ voter, name, parts }) => ({ key: voter.key, name, source: partsText(parts), modifier: totalOf(parts), holder: senate, id: savedId(voter) }));

/**
 * The vote of one who does not roll: a senator under somebody's word, or any of them while a new senate still follows its founder.
 * @param {Senate} senate
 * @param {Voter} voter
 * @returns {Vote | null}
 */
function toldVote({ system }, { members }) {
  const [alone] = members;
  if (members.length === 1 && alone?.directed) return alone.directed;
  return (daysTo(system.senate.loyalUntil) ?? 0) > 0 ? "for" : null;
}

/* ------------------------- the vote ------------------------- */

/**
 * One voter's vote, rolled unless it is told.
 * @param {Senate} senate
 * @param {{voter: Voter, name: string, parts: Part[]}} elector
 * @param {{tally: Tally, edits: ThrowEdits, dice: Dice}} vote every die thrown is added to `dice`
 * @returns {Promise<Cast>}
 */
async function castVote(senate, { voter, name, parts }, { tally, edits, dice }) {
  const told = toldVote(senate, voter);
  if (told) return { voter, name, band: "", vote: told, total: null, natural: null, parts: [], changed: "" };
  const { votes, modifiers, figures } = tablesNow();
  const all = [...parts, ...speechParts(tally, voter.party, modifiers)];
  // The board shows the roll before the speeches, so what a hand sets there stands beside them.
  const { asked, changed } = editedThrow({ modifier: totalOf(parts), target: null }, edits[voter.key] ?? null, savedChange(senate, savedId(voter)));
  const { roll, total } = await rollThrow({ formula: wordOf(figures["voteDice"]), parts: all.map(({ key, value }) => ({ value, label: loc(`part.${key}`) })), asked });
  dice.push(roll);
  const band = rowFor(votes, total)?.id ?? "";
  return { voter, name, band, vote: voteOf(band, tally), total, natural: roll.dice[0]?.total ?? null, parts: all, changed };
}

const VOTE_LOOKS = Object.freeze(/** @type {const} */ ({ for: "success", against: "failure", abstain: "neutral" }));

/**
 * @param {Cast} cast
 * @returns {RollCardRow}
 */
const castRow = ({ voter, name, band, vote, total, natural, parts, changed }) => ({
  name: `${name} (${voter.votes})`,
  detail: total === null ? loc("card.told") : partsText(parts),
  total: total ?? "—",
  tooltipText: natural === null ? "" : loc("card.die", { n: String(natural) }),
  outcome: loc(band === "endorses" || band === "condemns" ? `ballot.${band}` : `ballot.${vote}`),
  emphasis: VOTE_LOOKS[vote],
  changed,
});

/**
 * Whoever let slip what the ruler did to them, by the lowest rolls (RR 358).
 * @param {Cast[]} cast
 * @param {boolean} byParty
 * @returns {{name: string, how: string}[]}
 */
function reveals(cast, byParty) {
  const on = numberOf(tablesNow().figures["revealedOn"]);
  if (on === null || byParty) return [];
  return cast.flatMap(({ name, natural, voter: { members: [senator] } }) => {
    if (!senator || natural === null || natural > on) return [];
    return [senator.bribe ? "bribed" : "", senator.pressed === "ruler" ? "pressed" : ""].filter(Boolean).map((how) => ({ name, how }));
  });
}

/**
 * The senators after a vote on amends has failed: each who voted against wants another ruler.
 * @param {Senate} senate
 * @param {Cast[]} cast
 * @returns {Senator[]}
 */
function hardened({ system }, cast) {
  const aim = unseatAim();
  const against = new Set(cast.filter(({ vote }) => vote === "against").flatMap(({ voter }) => voter.members.map((senator) => senator.id)));
  return plain(system.senators).map((senator) => (against.has(senator.id) && !senator.aims.includes(aim) ? { ...plainSenator(senator), aims: [...senator.aims, aim] } : senator));
}

const plainSenator = (/** @type {Senator} */ senator) => ({ ...senator, aims: [...senator.aims] });

/** The card's lines of how a vote ended. */
function voteLines(/** @type {{tally: Tally, seats: number, left: number, outcome: string, petition: Petition, state: string}} */ { tally, seats, left, outcome, petition, state }) {
  const { kind } = petition;
  return [
    loc("card.tally", { for: String(tally.for), against: String(tally.against), seats: String(seats) }),
    petition.minorFor + petition.minorAgainst > 0 ? loc("card.minors", { for: String(petition.minorFor), against: String(petition.minorAgainst) }) : "",
    left > 0 ? loc("card.uncalled", { n: String(left) }) : "",
    outcome === "undecided" ? loc(kind === "amends" ? "card.amendsUndecided" : "card.noMajority") : "",
    kind === "amends" && state === "dispute" && outcome !== "undecided" ? loc(outcome === "passed" ? "card.settled" : "card.goesOn") : "",
    kind !== "amends" && outcome === "failed" ? loc("card.defy") : "",
  ];
}

/**
 * Put a petition to the senate: each votes in turn, the most influential first, until one side has more than half the seats.
 * @param {Senate} senate
 * @param {Petition} petition
 * @param {ThrowEdits} [edits]
 */
export async function holdVote(senate, petition, edits = {}) {
  const { system } = senate;
  const seats = seatsOf(system.senate.seats, system.senators);
  const electors = electorate(senate, petition);
  /** @type {Dice} */
  const dice = [];
  /** @type {Cast[]} */
  const cast = [];
  let tally = freshTally();
  for (const elector of electors) {
    if (isSettled(tally, seats)) break;
    const one = await castVote(senate, elector, { tally, edits, dice });
    cast.push(one);
    tally = counted(tally, { party: one.voter.party, votes: one.voter.votes, vote: one.vote, band: one.band });
  }
  if (!isSettled(tally, seats)) tally = { ...tally, for: tally.for + petition.minorFor, against: tally.against + petition.minorAgainst };
  const outcome = outcomeOf(tally, seats);
  const passed = outcome === "passed";
  const told = reveals(cast, petition.byParty);
  const amended = petition.kind === "amends" && system.senate.state === "dispute";
  await inTurn(senate, async () => {
    await senate.update(/** @type {never} */ ({
      "system.petitions": plain(senate.system.petitions).map((row) => (row.id === petition.id
        ? { ...row, outcome, at: game.time.worldTime, ballots: cast.map(({ voter, name, vote }) => ({ id: voter.key, name, votes: voter.votes, vote })) } : row)),
      ...(told.length > 0 ? { "system.senate.untainted": false } : {}),
      ...(amended && passed ? { "system.senate.state": "sitting" } : {}),
      ...(amended && outcome === "failed" ? { "system.senators": hardened(senate, cast) } : {}),
    }));
  });
  await postInChatMode(/** @type {never} */ ({
    speaker: ChatMessage.getSpeaker({ actor: senate }),
    rolls: dice,
    content: renderRollCard({
      title: loc("card.vote"), subtitle: senate.name, note: `${petition.title || loc(`petition.${petition.kind}`)}: ${loc(`outcome.${outcome}`)}`,
      sections: [{ rows: cast.map((one) => castRow(one)) }],
      empty: loc("card.noSenators"),
      lines: [...voteLines({ tally, seats, left: electors.length - cast.length, outcome, petition, state: system.senate.state }), ...told.map(({ name, how }) => loc(`card.${how}`, { name })), loc("card.voteCite")].filter(Boolean),
    }),
  }));
}

/* ------------------------- the senators ------------------------- */

/**
 * One roll, 0 for a formula the page did not give.
 * @param {string} formula
 * @param {Dice} dice
 * @returns {Promise<number>}
 */
async function throwDice(formula, dice) {
  if (!formula) return 0;
  const roll = await new Roll(formula).evaluate();
  dice.push(roll);
  return roll.total;
}

/**
 * Aims rolled for one senator; an aim already held is rolled again.
 * @param {Dice} dice
 * @returns {Promise<string[]>}
 */
async function rollAims(dice) {
  const { objectives, figures } = tablesNow();
  const wanted = Math.min(new Set(objectives.map((row) => row.name)).size, await throwDice(wordOf(figures["objectiveDice"]), dice));
  const last = Math.max(0, ...objectives.map((row) => row.roll));
  /** @type {Set<string>} */
  const aims = new Set();
  while (aims.size < wanted) {
    const thrown = await throwDice(`1d${last}`, dice);
    const row = objectives.find(({ roll }) => roll === thrown);
    if (row) aims.add(row.name);
  }
  return [...aims];
}

/** A senator with nothing said of them. */
export const freshSenator = (/** @type {Partial<Senator>} */ more = {}) => /** @type {Senator} */ ({
  id: foundry.utils.randomID(), uuid: "", name: "", level: null, votes: null, party: "", aims: [], bribe: "", rivalBribe: 0, pressed: "", escaped: "", favors: 0, directed: "", henchman: "", modifier: 0, revealed: false, ...more,
});

/**
 * The least level of a senator: the one typed, or what the ruler's level and the seats give.
 * @param {Senate} senate
 * @returns {number | null}
 */
export function minimumLevelOf(senate) {
  const { minimumLevel, seats } = senate.system.senate;
  if (minimumLevel !== null) return minimumLevel;
  const ruler = rulerActorOf(senate);
  const below = seats === null ? null : rowFor(tablesNow().seats, seats)?.below ?? null;
  return ruler && below !== null ? Math.max(0, classLevel(ruler) - below) : null;
}

/** The dice of how many lead a senate of this size, and of the votes each holds. */
export const leadersOf = (/** @type {number | null} */ seats) => (seats === null ? null : rowFor(tablesNow().seats, seats));

/**
 * Roll the leading senators: their number, then the votes and the aims of each. One already listed keeps what is written and has only the blanks filled.
 * @param {Senate} senate
 * @param {{count?: number}} [edit]
 */
export async function rollSenators(senate, edit = {}) {
  const { system } = senate;
  const { seats } = system.senate;
  const row = leadersOf(seats);
  if (!row || seats === null) return;
  /** @type {Dice} */
  const dice = [];
  const count = edit.count ?? (await throwDice(row.leaders, dice));
  const level = minimumLevelOf(senate);
  /** @type {Senator[]} */
  const listed = [];
  for (const senator of plain(system.senators)) {
    listed.push({ ...plainSenator(senator), votes: senator.votes ?? (await throwDice(row.votes, dice)), aims: senator.aims.length > 0 ? [...senator.aims] : await rollAims(dice) });
  }
  /** @type {Senator[]} */
  const fresh = [];
  for (let n = listed.length + 1; n <= count; n += 1) fresh.push(freshSenator({ name: loc("numbered", { n: String(n) }), level, votes: await throwDice(row.votes, dice), aims: await rollAims(dice) }));
  const kept = fitted(listed, fresh, seats);
  await senate.update(/** @type {never} */ ({ "system.senators": kept }));
  const held = kept.reduce((n, senator) => n + (senator.votes ?? 0), 0);
  // Votes and aims are secret until play brings them out.
  await postToJudges(/** @type {never} */ ({
    speaker: ChatMessage.getSpeaker({ actor: senate }),
    rolls: dice,
    content: renderRollCard({
      title: loc("card.senators"), subtitle: senate.name, note: loc("card.leading", { n: String(kept.length), dice: edit.count === undefined ? row.leaders : loc("card.set") }),
      sections: [{ rows: kept.map((senator) => ({ name: senatorName(senator), detail: senator.aims.join("; "), total: senator.votes ?? 0 })) }],
      lines: [loc("card.held", { held: String(held), seats: String(seats), rest: String(Math.max(0, seats - held)) }), listed.length + fresh.length > kept.length ? loc("card.cut", { n: String(listed.length + fresh.length - kept.length) }) : "", loc("card.senatorsCite")].filter(Boolean),
    }),
  }));
}

/* ------------------------- its founding and its end ------------------------- */

/**
 * The months a founding or an ending lasts, rolled unless a hand set them, as world time from now.
 * @param {"loyalDice" | "againDice"} key
 * @param {number | undefined} set
 * @param {Dice} dice
 */
async function monthsFrom(key, set, dice) {
  const months = set ?? (await throwDice(wordOf(tablesNow().figures[key]), dice));
  return { months, until: game.time.worldTime + (monthsToDays(months) ?? 0) * secondsPerDay() };
}

/**
 * Found the senate: for its first months it votes as its founder asks.
 * @param {Senate} senate
 * @param {{months?: number}} [edit]
 */
export async function foundSenate(senate, edit = {}) {
  /** @type {Dice} */
  const dice = [];
  const { months, until } = await monthsFrom("loyalDice", edit.months, dice);
  await senate.update(/** @type {never} */ ({ "system.senate.state": "sitting", "system.senate.loyalUntil": until, "system.senate.againAt": null }));
  await postInChatMode(/** @type {never} */ ({
    speaker: ChatMessage.getSpeaker({ actor: senate }),
    rolls: dice,
    content: renderRollCard({ title: loc("card.founded"), subtitle: senate.name, bare: true, note: loc("card.loyal", { n: String(months) }), lines: [loc("card.foundedCite")] }),
  }));
}

/**
 * Who must be asked for loyalty when the senate is given up: the ruler's henchmen among the senators, and the rulers of the vassal domains who are not henchmen.
 * @param {Senate} senate
 * @param {Actor.Stored[]} vassalRulers
 * @returns {{actor: Actor.Stored, key: "endSenators" | "endVassals"}[]}
 */
function shaken(senate, vassalRulers) {
  const ruler = rulerActorOf(senate);
  const senators = senate.system.senators.flatMap((senator) => {
    const actor = /** @type {Actor.Stored | null} */ (wholeDoc(senator.uuid));
    return actor && ruler && managerOf(actor)?.id === ruler.id ? [{ actor, key: /** @type {const} */ ("endSenators") }] : [];
  });
  const vassals = vassalRulers.filter((actor) => actor.id !== ruler?.id && managerOf(actor)?.id !== ruler?.id).map((actor) => ({ actor, key: /** @type {const} */ ("endVassals") }));
  return [...senators, ...vassals];
}

/**
 * Give the senate up: what it brought is gone, the ruler's own domain takes it ill, and those it touches are asked for loyalty.
 * @param {Senate} senate
 * @param {{vassalRulers: Actor.Stored[], months?: number | undefined}} how
 */
export async function endSenate(senate, { vassalRulers, months: set }) {
  const { figures } = tablesNow();
  /** @type {Dice} */
  const dice = [];
  const { months, until } = await monthsFrom("againDice", set, dice);
  const realm = realmOf(senate);
  const penalty = numberOf(figures["endMorale"]);
  await senate.update(/** @type {never} */ ({ "system.senate.state": "ended", "system.senate.againAt": until, "system.senate.loyalUntil": null }));
  if (realm?.isOwner && penalty !== null) await realm.update(/** @type {never} */ ({ "system.month.calamity": (realm.system.month.calamity ?? 0) - penalty }));
  const aim = unseatAim();
  const enemies = senate.system.senators.filter((senator) => senator.aims.includes(aim)).map((senator) => senatorName(senator));
  const asked = shaken(senate, vassalRulers);
  /** @type {RollCardAction[]} */
  const buttons = asked.filter(({ actor }) => inService(actor)).map(({ actor, key }) => ({
    action: "rollLoyaltySecret", label: `${game.i18n.localize("ACKS-HENCHMEN.card.rollLoyalty")}: ${actor.name}`, icon: "fas fa-eye-slash acks-extras-gi--hooded-figure",
    data: { acksExtrasAction: "rollLoyaltySecret", payload: JSON.stringify({ actorUuid: actor.uuid, reason: loc("card.endReason", { n: signed(0 - (numberOf(figures[key]) ?? 0)) }) }) },
  }));
  await postInChatMode(/** @type {never} */ ({
    speaker: ChatMessage.getSpeaker({ actor: senate }),
    rolls: dice,
    content: renderRollCard({
      title: loc("card.ended"), subtitle: senate.name, bare: true, note: loc("card.again", { n: String(months) }), buttons,
      lines: [
        realm && penalty !== null ? loc("card.endMorale", { name: realm.name, n: signed(0 - penalty) }) : "",
        ...asked.map(({ actor, key }) => loc("card.endLoyalty", { name: actor.name, n: signed(0 - (numberOf(figures[key]) ?? 0)) })),
        enemies.length > 0 ? loc("card.enemies", { names: enemies.join(", ") }) : "",
        loc("card.endedCite"),
      ].filter(Boolean),
    }),
  }));
}
