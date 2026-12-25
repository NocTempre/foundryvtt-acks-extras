// @ts-check
/* global game, foundry */
/**
 * The vagaries of peace (VOP 1-9), an optional article's: what befalls a ruler
 * who neither raises troops nor has an army out. It is thrown for the month a
 * domain opens as the one before it is run, and by a press at any time. The
 * throw, the card and the record are the ones every vagary shares
 * (`vagary-throw.mjs`); what a result does is `peace-acts.mjs`.
 */
import { domainMonth, openDomainMonth, periodsLater, realmFamilies, tablesNow } from "./month.mjs";
import { levelOfAuthority, sharedOut } from "./month-logic.mjs";
import { wornBy } from "./land-logic.mjs";
import { courtOfDomain, ledgerFamilies } from "./peace-court.mjs";
import { carryPeace } from "./peace-acts.mjs";
import { choiceAt, choicesIn, entryNamed, foretells, foretold, leadsOn, settledBy } from "./peace-logic.mjs";
import { kindOf } from "./realm-plan-logic.mjs";
import { realmSet, realmTables } from "./realm-plan.mjs";
import { armyOfDomain, atWar, realmKindOf } from "./vagary-army.mjs";
import { tierOf } from "./vagary-logic.mjs";
import { VAGARY_PREFIX, addForces, askVagary, diceBox, drawVagary, drawnRow, entriesOf, figuresNow, postVagary, recordOf, vagarySet, writeRecord } from "./vagary-throw.mjs";
import { shiftButtons } from "./vagaries.mjs";
import { automationOn } from "../lib/automations.mjs";
import { inTurn } from "../lib/record-delete.mjs";
import { withSwap } from "../lib/table-swaps.mjs";
import { optTable } from "../lib/tables.mjs";
import { asksBoard } from "../lib/throw-dialog.mjs";
import { makeLoc } from "../lib/util.mjs";

/** @typedef {import("./month.mjs").DomainActor} DomainActor */
/** @typedef {import("./vagary-logic.mjs").Vagary} Vagary */
/** @typedef {import("./vagary-logic.mjs").Force} Force */
/** @typedef {import("./vagary-throw.mjs").Said} Said */
/** @typedef {import("./peace-acts.mjs").MonthChange} MonthChange */
/** @typedef {(formula: string) => Promise<number>} ThrowOne */
/**
 * @typedef {{families?: number, tract?: string, gp?: number, damage?: number, landValue?: number, nextMorale?: number, baseMorale?: number, hijinks?: number, ends?: string, pause?: number, worse?: number, months?: number, every?: string, entry?: string, name?: string, does?: string}} DomainChange
 * What a button changes: `tract` is where the families are, `ends` the kind of vagary that is over, `pause` the months until it returns,
 * `months` when the entry's own follow-up comes, and `every` the period a follow-up repeats by.
 */

const loc = makeLoc(VAGARY_PREFIX);

/** The kind these are thrown and kept under. */
const PEACE = "peace";

/** The result that is no vagary at all, thrown past where two are asked for. */
const NOTHING = "nothing";
/** Past this many throws the two are left to the Judge. */
const TRIES = 100;

/** @type {(domain: DomainActor) => Actor.Stored} */
const actorOf = (domain) => /** @type {Actor.Stored} */ (/** @type {unknown} */ (domain));

/** @type {(domain: DomainActor) => number} When the month a domain has open began, now where no calendar bounds it. */
const monthOpened = (domain) => openDomainMonth(domain).since ?? game.time.worldTime;

/* ------------------------- what is written ------------------------- */

/** @type {(families: number, change: number) => number} families that never fall below none */
const moved = (families, change) => Math.max(0, families + change);

/**
 * The tracts with a change in families made: in the one named, or over them all by the families each holds.
 * @template {{id: string, families: number}} T
 * @param {T[]} territory
 * @param {number} change
 * @param {string} [tract]
 * @returns {T[]}
 */
function resettled(territory, change, tract) {
  if (tract) return territory.map((row) => (row.id === tract ? { ...row, families: moved(row.families, change) } : row));
  const held = territory.reduce((n, { families }) => n + families, 0);
  const shares = territory.length > 0 ? sharedOut(Math.max(change, 0 - held), territory.map(({ families }) => families)) : [];
  return territory.map((row, i) => ({ ...row, families: shares[i] ?? row.families }));
}

/**
 * Write what a vagary changes of the domain's own record: its people, its buildings, its coin and its open month.
 * @param {DomainActor} domain
 * @param {DomainChange} change
 */
const writeDomain = (domain, { families = 0, tract, gp = 0, damage = 0, landValue = 0, nextMorale = 0 }) => inTurn(domain, async () => {
  const { territory, structures, month, treasuryGp } = /** @type {import("./month.mjs").DomainSystem} */ (/** @type {unknown} */ (domain.system.toObject()));
  const changes = {
    ...(families === 0 ? {} : { "system.territory": resettled(/** @type {{id: string, families: number}[]} */ (/** @type {unknown} */ (territory)), families, tract) }),
    ...(damage > 0 ? { "system.structures": wornBy(/** @type {import("./land-logic.mjs").Worth[]} */ (structures), damage) } : {}),
    ...(gp === 0 ? {} : { "system.treasuryGp": (treasuryGp ?? 0) + gp }),
    ...(landValue === 0 ? {} : { "system.month.blessedGp": (month.blessedGp ?? 0) + landValue }),
    ...(nextMorale === 0 ? {} : { "system.month.vagaryMorale": (month.vagaryMorale ?? 0) + nextMorale }),
  };
  if (Object.keys(changes).length > 0) await domain.update(/** @type {never} */ (changes));
});

/** @type {(fields: Partial<Force>) => Force} */
const forceOf = (fields) => ({ id: foundry.utils.randomID(), kind: PEACE, does: "", name: "", from: game.time.worldTime, until: null, note: "", effects: {}, then: null, ...fields });

/**
 * Do what a card's button says to a domain.
 * @param {DomainActor} domain
 * @param {DomainChange} change
 */
export async function changeDomain(domain, change) {
  const { gp = 0, baseMorale = 0, hijinks = 0, ends, pause = 0, worse = 0, months = 0, every = "", entry = "", name = "", does = "" } = change;
  const actor = actorOf(domain);
  const from = monthOpened(domain);
  await writeDomain(domain, change);
  // A loss counts against the domain's income toward campaign experience, as a gift counts for it.
  if (gp !== 0) await writeRecord(actor, ({ tributes }) => ({ tributes: [...tributes, { at: game.time.worldTime, gp }] }));
  if (ends) await writeRecord(actor, ({ rows }) => ({ rows: settledBy(rows, ends, { back: pause > 0 ? periodsLater(from, "month", pause) : null, worse }) }));
  const effects = Object.fromEntries(Object.entries({ baseMorale, hijinks }).filter(([, value]) => value !== 0));
  const span = every || (months > 0 ? "month" : "");
  await addForces(actor, [
    ...(Object.keys(effects).length > 0 ? [forceOf({ does, name, from, effects })] : []),
    ...(span ? [forceOf({ does: "later", name, until: periodsLater(from, span, months || 1), then: { act: PEACE, group: actor.uuid, stack: entry, count: 0, name, ...(every ? { every } : {}) } })] : []),
  ]);
}

/* ------------------------- the throw ------------------------- */

/** The imported figures the results are carried out by, those of the other vagaries among them. */
const figuresOfPeace = () => ({ ...figuresNow(), .../** @type {import("./vagary-logic.mjs").Figures | null} */ (optTable("vagaries", "peaceFigures")) });

/**
 * Everything a result reads of a domain.
 * @param {DomainActor} domain
 * @param {Said} said
 * @param {ReturnType<typeof diceBox>} box
 * @returns {import("./peace-acts.mjs").PeaceCtx}
 */
function contextOf(domain, said, { rolls, throwOne }) {
  const realm = realmFamilies(domain);
  const realmKind = kindOf(/** @type {never} */ ({ kind: realmKindOf(domain), families: realm, hexes: null }), realmTables().kinds);
  const court = courtOfDomain(domain);
  return {
    kind: PEACE, domain, group: null, leader: court.ruler, army: armyOfDomain(domain), foe: null, foeGroup: null, engines: recordOf(actorOf(domain)).engines,
    figures: figuresOfPeace(), tier: tierOf(realmKind), realmKind, now: monthOpened(domain), saves: said.saves ?? 0, throwOne, rolls,
    level: levelOfAuthority(domainMonth(domain).income, 0, tablesNow()), families: ledgerFamilies(domain).peasant, realm, court,
  };
}

/** @type {(throwOne: ThrowOne) => Promise<Vagary | null>} A vagary that is one: thrown until something comes. */
async function drawSome(throwOne) {
  for (let i = 0; i < TRIES; i += 1) {
    const { entry } = await drawVagary(PEACE, {}, { parts: [], keep: null, throwOne });
    if (entry?.does !== NOTHING) return entry;
  }
  return null;
}

/**
 * An entry that stands for two others (VOP 4-5): both come, or the first is only what it looks like. Each that comes has a card of its own.
 * @param {Vagary} entry
 * @param {ThrowOne} throwOne
 * @returns {Promise<{rows: import("../lib/roll-card.mjs").RollCardRow[], come: Vagary[]}>}
 */
async function twoFor({ does }, throwOne) {
  const drawn = [await drawSome(throwOne), await drawSome(throwOne)].filter((one) => one !== null);
  const hides = does === "deceptive";
  return { rows: drawn.map(({ name, text }, i) => ({ name, detail: text, total: "", outcome: loc(hides && i === 0 ? "peace.seems" : "peace.truly") })), come: hides ? drawn.slice(1) : drawn };
}

/** @type {(domain: DomainActor, name: string) => Promise<unknown>} Name what came on the month, beside what came before it. */
const nameOnMonth = (domain, name) => inTurn(domain, async () => {
  await domain.update(/** @type {never} */ ({ "system.month.vagary": [domain.system.month.vagary, name].filter(Boolean).join(", ") }));
});

/**
 * Throw for a domain, carry the result out and post it to the Judge.
 * @param {DomainActor} domain
 * @param {Said} said
 * @returns {Promise<void>}
 */
async function throwPeace(domain, said) {
  await Promise.all([vagarySet.load(), realmSet.load()]);
  const actor = actorOf(domain);
  const box = diceBox();
  const { rolls, throwOne } = box;
  const { rows: held } = recordOf(actor);
  // What a prophecy told comes of itself at the next throw, unless the Judge picks or types another.
  const told = said.entry || typeof said.natural === "number" ? undefined : held.find((one) => foretells(one) && one.then?.act === "told");
  const drawn = await drawVagary(PEACE, told ? { ...said, entry: told.then?.stack ?? "" } : said, { parts: [], keep: foretold(held), throwOne });
  if (told) drawn.how = loc("peace.wasForetold", { name: told.name });
  const { entry } = drawn;
  const { row, text } = drawnRow(drawn);
  const title = loc("title.peace");
  if (!entry) {
    await postVagary(actor, { title, rows: [row], lines: [loc("card.blankPeace")] }, rolls);
    return;
  }
  // A prophecy moves one throw of the month and is spent by it; an entry picked by hand is no throw.
  if (told) await writeRecord(actor, ({ rows }) => ({ rows: rows.filter(({ id }) => id !== told.id) }));
  else if (drawn.total !== null) await writeRecord(actor, ({ rows }) => ({ rows: rows.filter((one) => !foretells(one)) }));
  const words = (entry.detail === undefined || entry.detail === "" ? text : entry.detail).split("\n");
  if (entry.does === "double" || entry.does === "deceptive") {
    const { rows, come } = await twoFor(entry, throwOne);
    await postVagary(actor, { title, rows: [row], results: rows, lines: [...words, loc("card.cite.peace")] }, rolls);
    for (const one of come) await throwPeace(domain, { ...said, entry: one.id });
    return;
  }
  const result = await carryPeace(contextOf(domain, said, box), entry);
  if (entry.does !== NOTHING && !result.passes) await nameOnMonth(domain, entry.name);
  await writeDomain(domain, result.month);
  await addForces(actor, result.forces);
  await postVagary(actor, { title, rows: [row], results: result.rows, lines: [...words, ...result.lines, loc("card.cite.peace")], buttons: [...result.buttons, ...(result.shift ? await shiftButtons(domain, { ...entry, ...result.shift }, throwOne) : [])] }, rolls);
}

/** Roll a vagary of peace: a click rolls, a right click asks the board first. */
export const pressPeace = vagarySet.command(
  /**
   * @param {DomainActor} domain
   * @param {Event | null} event
   */
  (domain, event) => withSwap(async (swap) => {
    const said = event && asksBoard(event) ? await askVagary(PEACE, swap, { modifier: 0 }) : {};
    if (said) await throwPeace(domain, said);
  }),
);

/**
 * What an entry brings later: one of the vagaries its own words list, thrown when its time comes.
 * @param {DomainActor} domain
 * @param {string} id the entry it follows from
 * @param {string} [every] the period it comes again by
 * @returns {Promise<boolean>} false where the entry lists none
 */
export async function throwFollowing(domain, id, every = "") {
  await vagarySet.load();
  const entries = entriesOf(PEACE);
  const source = entries.find((entry) => entry.id === id);
  const list = choicesIn(source?.detail ?? "").find((one) => leadsOn(one, entries));
  if (!source || !list) return false;
  const next = entryNamed(choiceAt(list, await diceBox().throwOne(list.die))?.text ?? "", entries);
  if (!next) return false;
  if (every) await changeDomain(domain, { every, entry: id, name: source.name });
  await throwPeace(domain, { entry: next.id });
  return true;
}

/**
 * The vagary owed for the month a domain has just opened (`month-vagary`), none for a ruler who raised troops in the
 * month that closed or has an army out. A failure is logged and leaves the month run.
 * @param {DomainActor} domain
 * @param {{recruited: boolean}} month
 */
export async function owedPeace(domain, { recruited }) {
  if (!automationOn("peaceVagaries") || recruited || atWar(domain)) return;
  try {
    await throwPeace(domain, {});
  } catch (error) {
    console.error("acks-extras | a vagary of peace could not be thrown", error);
  }
}
