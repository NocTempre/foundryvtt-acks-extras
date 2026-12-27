// @ts-check
/* global game, ChatMessage, Roll, foundry */
/**
 * The month of a live domain (RR 338-352, in the order of JJ 97-99): its ledger
 * with the unset lines worked out, and the press that collects, pays, grows the
 * population, rolls for morale and writes all of it at once. The arithmetic is
 * `month-logic.mjs`; what a hand set on the board stands in for a figure, and
 * the figures after it follow.
 */
import { MODULE_ID, EXPENSE_LINES, LANG_PREFIX, REVENUE_LINES } from "./constants.mjs";
import DEFINITIONS from "./rule-sets.mjs";
import { figure, ledgerOf, hexCountOf, strongholdValueOf } from "./domain-logic.mjs";
import { territoryOf } from "./domain-map.mjs";
import { domainOf, domainsRuledBy, seenVassalsOf } from "./domains.mjs";
import {
  PEASANTS, administerDays, banditShare, baseMoraleParts, classEarned, classOfFamilies, growthLimit, growthRolls, heldChange, largest, moraleAfter, moraleModifiers, moraleRung,
  challengerLevel, followerDice, moraleEffects, prestigeShift, settlementLimit, sharedOut, strongholdMinimum, tributeOwed, tributeShare, withinMorale, workedLines,
} from "./month-logic.mjs";
import { abilityMod, classLevel, raceOfCharacter } from "../lib/actor-read.mjs";
import { automationOn } from "../lib/automations.mjs";
import { garrisonOf, duesOf, partsOf, periodFor, settled } from "./favors-logic.mjs";
import { wornBy } from "./land-logic.mjs";
import { writeStructures } from "./structures.mjs";
import { monthSum } from "./peace-logic.mjs";
import { recordOf } from "./vagary-throw.mjs";
import { rowsOf } from "../lib/sheet-rows.mjs";
import { worthOf } from "../magic/devotion-logic.mjs";
import { senateMorale } from "../factions/senate-realm.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { postInChatMode, postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { ruleSets } from "../lib/rules/rule-set.mjs";
import * as services from "../lib/services.mjs";
import { optTable } from "../lib/tables.mjs";
import { proficiencyRows } from "../lib/typed-modifiers.mjs";
import { loadNamed } from "../lib/library.mjs";
import { docOf, makeLoc, replaced, wholeDoc } from "../lib/util.mjs";
import { alignmentKey } from "../lib/vocab.mjs";
import { monthStart, monthsBetween, monthsPerYear, nextMonthStart, secondsPerWeek } from "../lib/world-time.mjs";
import { militiaMorale } from "./levies-logic.mjs";
import { levyFigures, militiaAway } from "./levy-troops.mjs";

/** @typedef {import("./month-logic.mjs").Tables} Tables */
/** @typedef {import("./month-logic.mjs").Settlement} Settlement */
/** @typedef {import("./month-logic.mjs").MonthInputs} MonthInputs */
/** @typedef {import("./month-logic.mjs").Part} Part */
/** @typedef {import("./month-logic.mjs").Tract} Tract */
/** @typedef {Record<string, number>} Edits  The figures a hand set, by their key; an absent one is worked out or rolled. */
/** @typedef {{key: string, value: number | null, worked: number | null, source: string}} Figure  `worked` is what stands before a hand's change; null is a figure still to be rolled or not known. */
/** @typedef {{id: string, uuid: string, name: string, role: string, families: number | null, investmentGp: number | null, hidden: boolean}} HoldingRow */
/** @typedef {{key: string, total: number | null, peasant: number | null, urban: number | null, worked?: boolean}} LedgerLine */
/** @typedef {{revenue: LedgerLine[], expenses: LedgerLine[], otherRevenue: {gp: number | null}[], otherExpenses: {gp: number | null}[], tributeIn: {total: number, paid: number, count: number, unknown: number}, tributeOut: {owed: boolean, gp: number | null, worked: boolean}, duties: Due[], families: {peasant: number | null, urban: number | null}, garrisonOwed: number | null, upkeepOwed: number | null, unset: number, unknown: number, partial: boolean, totals: {revenue: number, expenses: number, income: number}}} DomainLedger */

/** @typedef {import("./favors-logic.mjs").Bond} Bond */
/** @typedef {import("./favors-logic.mjs").Due} Due */
/** @typedef {{id: string, at: number | null, since: number | null, revenueGp: number | null, expensesGp: number | null, spentGp: number | null, administeredXp: number | null, treasuryGp: number | null, peasants: number | null, urban: number | null, base: number | null, morale: number | null}} PastMonth */

/** @typedef {{how: string, kind: string, people: string, gapHexes: number, seaHexes: number, navyGp: number | null, familiesPerHex: number | null, townByRoad: boolean}} Land */
/** @typedef {{id: string, label: string, from: string, kind: "coin" | "troops", gp: number | null, dueAt: number | null}} Arrival */
/** @typedef {{id: string, kind: "conscript" | "militia" | "clanhold" | "mercenary", type: string, troops: number, calledAt: number | null, dueAt: number | null, shift: number, qualify: number, groupUuid: string, stackKey: string}} Levy */

/**
 * A domain actor's fields the month reads.
 * @typedef {{
 *   rulerUuid: string, classification: string, land: Land, arrivals: Arrival[], levies: Levy[], levyDead: {conscript: number, militia: number, clanhold: number}, alignment: string, territory: Tract[], holdings: HoldingRow[], structures: import("./structures.mjs").Structure[],
 *   vassalRows: {tributeGp: number | null, realmFamilies: number | null, families: {peasant: number | null, urban: number | null}}[],
 *   favors: Bond[], duties: Bond[], parentUuid: string, liegeName: string, fealty: import("./fealty-logic.mjs").Typed,
 *   realm: import("./realm-plan-logic.mjs").RealmPlan,
 *   incursions: import("./incursions.mjs").Incursions, encounters: import("./incursions.mjs").Encounter[],
 *   tributeGp: number | null, treasuryGp: number | null, morale: {current: number | null, base: number | null},
 *   month: MonthInputs & {since: number | null, favorAt: number | null, recruiting: boolean, vagary: string, edits: Edits}, months: PastMonth[],
 *   toObject: () => Record<string, unknown>
 * }} DomainSystem
 */
/** @typedef {Actor.Stored & {system: DomainSystem}} DomainActor */

const MONTH_PREFIX = `${LANG_PREFIX}.month`;
const loc = makeLoc(MONTH_PREFIX);

const T = `modules/${MODULE_ID}/templates/domains`;

/** The tables the month reads, loaded as a press begins. */
export const monthSet = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (ruleSets(DEFINITIONS)["month"]);

/** The tables of the `domain` document, null for each not imported. */
const TABLE_IDS = Object.freeze(["strongholdMinimum", "growth", "prestigeImmigration", "revenue", "expenses", "peace", "tribute", "tributeInefficiency", "baseMoraleModifiers", "personalAuthority", "moraleRoll", "moraleLevels", "moraleEffects", "settlementInvestment", "settlementRevenue", "settlementExpenses", "favorsDuties", "dutyLoyalty", "followerFamilies", "classAdvance", "peopleGrowth", "domainKinds", "rulerWork", "foreignRuler", "titles", "musterPeriods", "musterShares", "landRules", "landSurvey"]);

/** @returns {Tables} */
export const tablesNow = () => Object.fromEntries(TABLE_IDS.map((id) => [id, optTable("domain", id)]));

/** Whether the Judge's own words are needed: nothing of the domain chapter is imported. */
export const monthBlank = () => Object.values(tablesNow()).every((table) => !table);

/* ------------------------- what the month reads ------------------------- */

/**
 * The settlements a domain holds, with the families each place's market or row gives.
 * @param {DomainActor} domain
 * @returns {Settlement[]}
 */
function settlementsOf(domain) {
  return /** @type {HoldingRow[]} */ (rowsOf(domain.system.holdings)).flatMap((row) => {
    if (row.hidden && !game.user.isGM) return [];
    const place = /** @type {{name: string, system?: {market?: {urbanFamilies?: number | null} | null}} | null} */ (row.uuid ? docOf(row.uuid) : null);
    const families = figure(place?.system?.market?.urbanFamilies ?? row.families);
    if (families === null) return [];
    return [{ id: row.id, name: row.hidden ? loc("hiddenPlace") : place?.name ?? row.name, uuid: place ? row.uuid : "", families, investmentGp: row.investmentGp ?? 0 }];
  });
}

/**
 * The territory as this seat is shown it: an unrevealed land value is blank to a player.
 * @param {DomainActor} domain
 * @returns {Tract[]}
 */
const tractsOf = (domain) => /** @type {(Tract & {revealed: boolean})[]} */ (rowsOf(domain.system.territory)).map((row) => ({
  families: row.families, count: hexCountOf([row]).total, improvement: row.improvement, landValue: game.user.isGM || row.revealed ? row.landValue : null,
}));

/**
 * The families of a domain and of every vassal under it.
 * @param {DomainActor} domain
 * @param {Set<string>} [seen] the domains already counted
 * @returns {number}
 */
export function realmFamilies(domain, seen = new Set()) {
  if (seen.has(domain.uuid)) return 0;
  seen.add(domain.uuid);
  const own = [...tractsOf(domain), ...settlementsOf(domain)].reduce((n, row) => n + row.families, 0);
  const under = /** @type {DomainActor[]} */ (seenVassalsOf(domain)).reduce((n, vassal) => n + realmFamilies(vassal, seen), 0);
  return own + under + domain.system.vassalRows.reduce((n, row) => n + (rowFamilies(row) ?? 0), 0);
}

/**
 * The realm's families a vassal row records, null where it gives none.
 * @param {DomainSystem["vassalRows"][number]} row
 * @returns {number | null}
 */
function rowFamilies({ realmFamilies: realm, families }) {
  if (realm !== null) return realm;
  return families.peasant === null && families.urban === null ? null : (families.peasant ?? 0) + (families.urban ?? 0);
}

/**
 * A realm's tribute as a figure to use where none was typed.
 * @param {number | null} families
 * @param {Tables} tables
 * @returns {number | null}
 */
const owedBy = (families, tables) => (families === null || families === 0 ? null : tributeOwed(families, tables));

/**
 * What a month's duties cost together.
 * @param {Due[]} duties
 * @returns {number}
 */
const dueTotal = (duties) => duties.reduce((n, due) => n + due.gp, 0);

/**
 * What a worked line asks for the peasants and the settlements together, null where the tables say neither.
 * @param {{peasant?: number | null, urban?: number | null} | undefined} line
 * @returns {number | null}
 */
const askedBy = ({ peasant = null, urban = null } = {}) => (peasant === null && urban === null ? null : (peasant ?? 0) + (urban ?? 0));

/**
 * The domain's ledger with its unset lines worked out from the imported tables.
 * The tables are read as they stand: a caller that can wait loads them first (`monthSet`).
 * @param {DomainActor} domain
 * @returns {DomainLedger}
 */
export function workedLedger(domain) {
  const tables = tablesNow();
  const sys = domain.system;
  const settlements = settlementsOf(domain);
  const territory = tractsOf(domain);
  const vassals = /** @type {DomainActor[]} */ (seenVassalsOf(domain));
  const vassalRows = sys.vassalRows.map((row) => ({ .../** @type {{toObject?: () => object}} */ (row).toObject?.() ?? row, tributeGp: row.tributeGp ?? owedBy(rowFamilies(row), tables) }));
  const counted = new Set(settlements.map((s) => s.id));
  const uncounted = /** @type {HoldingRow[]} */ (rowsOf(sys.holdings)).some((row) => row.role === "settlement" && (game.user.isGM || !row.hidden) && !counted.has(row.id));
  const tributeGp = sys.tributeGp ?? owedBy(realmFamilies(domain), tables);
  const lines = (/** @type {Tract[]} */ tracts) => workedLines({ classification: classOf(domain), territory: tracts, settlements, kind: sys.land.kind, tables, blessed: sys.month.blessedGp ?? 0 });
  // A family whose militiaman is called up pays nothing, and still costs what it costs (RR 432).
  const away = militiaAway(domain);
  const homes = sharedOut(0 - away, territory.map((row) => row.families));
  const paying = away > 0 ? lines(territory.map((row, i) => ({ ...row, families: homes[i] ?? row.families }))) : {};
  const ledger = /** @type {DomainLedger} */ (/** @type {unknown} */ (ledgerOf({ ...sys.toObject(), vassalRows, tributeGp }, {
    families: { peasant: territory.reduce((n, row) => n + row.families, 0), urban: uncounted ? null : settlements.reduce((n, s) => n + s.families, 0) },
    vassalDomains: vassals.map((vassal) => ({ tributeGp: vassal.system.tributeGp ?? owedBy(realmFamilies(vassal), tables) })),
    worked: {
      lines: { ...lines(territory), ...Object.fromEntries(Object.entries(paying).filter(([key]) => REVENUE_LINES.includes(key))) },
      tributeShare: tributeShare(vassals.length + vassalRows.length, tables),
    },
  })));
  const { owed, gp } = ledger.tributeOut;
  const duties = duesOf(sys.duties, gp);
  const { revenue, expenses, income } = ledger.totals;
  const cost = dueTotal(duties);
  // What the garrison and the stronghold's upkeep ask, whatever the record's own lines pay.
  const asks = workedLines({ classification: classOf(domain), territory, settlements, tables });
  return { ...ledger, duties, garrisonOwed: askedBy(asks["garrison"]), upkeepOwed: askedBy(asks["upkeep"]), tributeOut: { owed, gp, worked: owed && gp !== null && sys.tributeGp === null }, totals: { revenue, expenses: expenses + cost, income: income - cost } };
}

/**
 * The ledger as the sheet shows it: what low morale takes (RR 350) counted in its totals as `lost`, and with each
 * worked-out line what it asks of a family, for the fields a hand leaves blank.
 * @param {DomainActor} domain
 */
export function monthLedger(domain) {
  const ledger = workedLedger(domain);
  const { families, totals } = ledger;
  const lost = domainMonth(domain, {}).figures["bandits"]?.value ?? 0;
  const each = (/** @type {number | null | undefined} */ gp, /** @type {number | null} */ n) => (gp && n ? String(Math.round((gp / n) * 100) / 100) : "");
  const rated = (/** @type {LedgerLine[]} */ lines) => lines.map((line) => ({ ...line, rates: line.worked ? { peasant: each(line.peasant, families.peasant), urban: each(line.urban, families.urban) } : {} }));
  return { ...ledger, lost, revenue: rated(ledger.revenue), expenses: rated(ledger.expenses), totals: { ...totals, revenue: totals.revenue + lost, income: totals.income + lost } };
}

/**
 * What the domain is classified as: a clanhold is outlands whatever its record says (RR 353).
 * @param {DomainActor} domain
 * @returns {string}
 */
export const classOf = ({ system: { classification, land } }) => (land.kind === "clanhold" ? "outlands" : classification);

/** The most peasant families so many of the domain's hexes may hold, null with no table. */
const limitOf = (/** @type {DomainActor} */ domain, /** @type {number} */ hexes, /** @type {Tables} */ tables) =>
  growthLimit({ classification: classOf(domain), hexes, kind: domain.system.land.kind, perHex: domain.system.land.familiesPerHex, tables });

/** The families one hex may hold with none typed, for the field a hand may type over. */
export const hexLimitOf = (/** @type {DomainActor} */ domain) => growthLimit({ classification: classOf(domain), hexes: 1, kind: domain.system.land.kind, tables: tablesNow() });

/**
 * What the domain must secure and what secures it: its own hexes, those between its scattered parts and the sea it
 * counts as its own; a navy counts for the sea hexes and no more (RR 339).
 * @param {DomainActor} domain
 * @param {Tables} tables
 * @returns {{hexes: number, strongholdGp: number, minimumGp: number | null}} `hexes` are those families can live by
 */
function securing(domain, tables) {
  const { land, structures } = domain.system;
  const classification = classOf(domain);
  const least = (/** @type {number} */ hexes) => strongholdMinimum({ classification, hexes, tables });
  const hexes = hexCountOf(territoryOf(domain)).total + land.seaHexes;
  return { hexes, strongholdGp: strongholdValueOf(structures).total + Math.min(land.navyGp ?? 0, least(land.seaHexes) ?? 0), minimumGp: least(hexes + land.gapHexes) };
}

/** What the domain's stronghold is worth and the least it must be (RR 338). */
export const strongholdOf = (/** @type {DomainActor} */ domain) => securing(domain, tablesNow());

/** @typedef {import("./month-logic.mjs").MoraleEffects & {rung: number, level: string}} DomainMorale */

/**
 * What the domain's current morale does (RR 350-351), for every feature that throws for its people (the `domain-morale` service).
 * @param {DomainActor} domain
 * @returns {DomainMorale}
 */
export const moraleEffectsOf = (domain) => effectsAt(domainMonth(domain).before);

/**
 * What a score of morale does.
 * @param {number} score
 * @returns {DomainMorale}
 */
function effectsAt(score) {
  const tables = tablesNow();
  const stands = moraleRung(score, tables);
  return { ...stands, ...moraleEffects(stands.rung, tables) };
}

/**
 * The bandits a domain's low morale has made of its peasants (RR 350), and the chance in a hundred that a challenger rises from them this month.
 * @param {DomainActor} domain
 * @returns {{count: number, chance: number}}
 */
export const banditsOf = (domain) => banditsAt(domain, domainMonth(domain).before);

/**
 * The bandits a score of morale makes of the domain's peasants.
 * @param {DomainActor} domain
 * @param {number} score
 * @returns {{count: number, chance: number}}
 */
function banditsAt(domain, score) {
  const { share, challengerPct } = effectsAt(score);
  const families = tractsOf(domain).reduce((n, row) => n + row.families, 0);
  const { banditMonths, challenger } = domain.system.month;
  return { count: Math.floor(families * share), chance: share > 0 && !challenger ? Math.min(100, challengerPct * Math.max(1, banditMonths ?? 0)) : 0 };
}

/**
 * Whether the domain's stronghold and garrison secure its hexes (JJ 102): neither
 * falls short of what the tables ask. One the tables or the record say nothing of falls short of nothing.
 * @param {DomainActor} domain
 * @returns {boolean}
 */
export function isSecured(domain) {
  const tables = tablesNow();
  const classification = classOf(domain);
  const { strongholdGp, minimumGp } = securing(domain, tables);
  const paid = workedLedger(domain).expenses.find((line) => line.key === "garrison")?.total ?? null;
  const { peasant = 0, urban = 0 } = workedLines({ classification, territory: tractsOf(domain), settlements: settlementsOf(domain), tables })["garrison"] ?? {};
  return (paid === null || paid >= (peasant ?? 0) + (urban ?? 0)) && strongholdGp >= (minimumGp ?? 0);
}

/**
 * The share of its own least worth a stronghold keeps, and the peasant families so much of the land may hold (RR 459); null where a figure is missing.
 * @param {DomainActor} domain
 * @param {number} strongholdGp
 * @returns {number | null}
 */
export function familiesSecured(domain, strongholdGp) {
  const tables = tablesNow();
  const { hexes, minimumGp: least } = securing(domain, tables);
  const most = limitOf(domain, hexes, tables);
  return least === null || most === null || least === 0 ? null : Math.floor(most * Math.min(1, strongholdGp / least));
}

/**
 * The families lost to a raid, taken off the tracts and the settlements, as a
 * domain update and the placed settlements' own (`{place, families}`).
 * @param {DomainActor} domain
 * @param {{peasants: number, urban: number}} lost
 */
export function familiesAfter(domain, { peasants, urban }) {
  const sys = /** @type {DomainSystem} */ (/** @type {unknown} */ (domain.system.toObject()));
  const left = sharedOut(0 - peasants, sys.territory.map((row) => row.families));
  const towns = settlementsOf(domain);
  const stay = new Map(sharedOut(0 - urban, towns.map((town) => town.families)).map((families, i) => [towns[i]?.id ?? "", families]));
  return {
    update: {
      "system.territory": sys.territory.map((row, i) => ({ ...row, families: left[i] ?? row.families })),
      "system.holdings": sys.holdings.map((row) => ({ ...row, families: row.families === null ? null : stay.get(row.id) ?? row.families })),
    },
    places: urban === 0 ? [] : towns.flatMap((town) => {
      const place = /** @type {Actor.Stored | null} */ (town.uuid ? wholeDoc(town.uuid) : null);
      return place ? [{ place, families: stay.get(town.id) ?? town.families }] : [];
    }),
  };
}

/**
 * What a line spends or takes for each family it is reckoned on.
 * @param {LedgerLine | undefined} line
 * @param {number | null} total the whole line, as a hand may have changed it
 * @param {DomainLedger["families"]} families
 * @returns {number | null}
 */
function perFamily(line, total, families) {
  const changed = line !== undefined && total !== line.total;
  if (!changed && line?.peasant !== null && line?.peasant !== undefined && families.peasant) return line.peasant / families.peasant;
  const all = (families.peasant ?? 0) + (families.urban ?? 0);
  return total === null || all === 0 ? null : total / all;
}

/* ------------------------- the month's figures ------------------------- */

/** The keys of the board's figures before the settlements', in the order the month takes them. */
export const REVENUE_KEYS = Object.freeze([...REVENUE_LINES, "otherIn", "tributeIn", "bandits"]);
/** The month's costs, in order. */
export const EXPENSE_KEYS = Object.freeze([...EXPENSE_LINES, "otherOut", "tributeOut", "duties"]);

/** Where each worked-out figure is printed. */
const CITES = Object.freeze(/** @type {Record<string, string>} */ ({ land: "RR 341", service: "RR 341", tax: "RR 341", trade: "RR 352", tributeIn: "RR 344, 347", bandits: "RR 350", garrison: "RR 341", liturgy: "RR 341", upkeep: "RR 342", tithe: "RR 342", tributeOut: "RR 344", duties: "RR 345-347", loan: "RR 346", base: "RR 347", modifier: "RR 349", natural: "RR 348", growth: "RR 340", morale: "RR 348", worn: "RR 342", challenger: "RR 350-351" }));

/**
 * The parts of a sum in words, each with its sign.
 * @param {Part[]} parts
 * @returns {string}
 */
export const partsText = (parts) => parts.map(({ key, value }) => `${loc(`part.${key}`)} ${signed(value)}`).join(", ");

/** A word with a capital first letter. */
const capital = (/** @type {string} */ word) => word.charAt(0).toUpperCase() + word.slice(1);

/**
 * A figure with its sign.
 * @param {number} n
 * @returns {string}
 */
const signed = (n) => (n < 0 ? `−${gpText(Math.abs(n))}` : `+${gpText(n)}`);

/** @typedef {(key: string, worked: number | null, source: string) => number | null} Keep  Keeps a figure, a hand's in place of the worked one, and answers what stands. */

/**
 * Where a ledger line's amount comes from.
 * @param {string} key
 * @param {{worked?: boolean}} line
 * @returns {string}
 */
const lineSource = (key, line) => (line.worked ? loc("source.worked", { cite: CITES[key] ?? "" }) : loc("source.typed"));

/**
 * The sum of the lines a hand added to one side of the ledger.
 * @param {{gp: number | null}[]} rows
 * @returns {number}
 */
const othersSum = (rows) => rows.reduce((n, row) => n + (row.gp ?? 0), 0);

/**
 * The month's coin: each line, tribute, and what bandits take at the current morale.
 * @param {DomainLedger} ledger
 * @param {number} current the morale the month opens on
 * @param {Tables} tables
 * @param {Keep} keep
 * @returns {{revenue: number, expenses: number, amounts: Record<string, number | null>}}
 */
function coinFigures(ledger, current, tables, keep) {
  /** @type {Record<string, number | null>} */
  const amounts = {};
  /** @type {Keep} */
  const put = (key, worked, source) => (amounts[key] = keep(key, worked, source));
  const sum = (/** @type {readonly string[]} */ keys) => keys.reduce((n, key) => n + (amounts[key] ?? 0), 0);
  const { tributeIn, tributeOut } = ledger;
  for (const line of ledger.revenue) put(line.key, line.total, lineSource(line.key, line));
  put("otherIn", othersSum(ledger.otherRevenue), loc("source.typed"));
  put("tributeIn", tributeIn.total, loc("source.tributeIn", { paid: gpText(tributeIn.paid), n: String(tributeIn.count), cite: CITES["tributeIn"] ?? "" }));
  const { rung, level } = moraleRung(current, tables);
  put("bandits", 0 - Math.ceil(sum(REVENUE_LINES) * banditShare(rung, tables)), loc("source.bandits", { level: level || signed(current), cite: CITES["bandits"] ?? "" }));
  for (const line of ledger.expenses) put(line.key, line.total, lineSource(line.key, line));
  put("otherOut", othersSum(ledger.otherExpenses), loc("source.typed"));
  put("tributeOut", tributeOut.gp, tributeOut.owed ? lineSource("tributeOut", tributeOut) : loc("source.noLiege"));
  put("duties", dueTotal(ledger.duties), ledger.duties.map((due) => `${due.label} ${gpText(due.gp)}`).join(", ") || loc("source.noDuties", { cite: CITES["duties"] ?? "" }));
  const upkeep = ledger.upkeepOwed === null || !automationOn("automateUnpaidUpkeep") ? 0 : Math.max(0, ledger.upkeepOwed - (amounts["upkeep"] ?? ledger.upkeepOwed));
  put("worn", upkeep, loc("source.worn", { cite: CITES["worn"] ?? "" }));
  return { revenue: sum(REVENUE_KEYS), expenses: sum(EXPENSE_KEYS), amounts };
}

/**
 * What a ruler's consecration adds to the domain's base morale and to the loyalty rolls of its vassals (RR 422), 0 for a ruler who is not consecrated.
 * @param {DomainActor | null} domain
 * @returns {number}
 */
export const sacredOf = (domain) => (domain && domain.system.month.sacredMonths > 0 ? domain.system.month.sacred ?? 0 : 0);

/**
 * What the monsters in the rooms of the domain's places are worth, for a domain whose own figure is blank.
 * @param {DomainActor} domain
 * @returns {number}
 */
function dungeonXpOf(domain) {
  const places = /** @type {({system?: {rooms?: import("../magic/devotion-logic.mjs").Den[]}} | null)[]} */ (/** @type {unknown} */ (/** @type {{uuid: string}[]} */ (rowsOf(domain.system.holdings)).map((row) => (row.uuid ? docOf(row.uuid) : null))));
  return places.reduce((n, place) => n + worthOf(place?.system?.rooms ?? []).all, 0);
}

/**
 * The parts of a domain's base morale this month.
 * @param {DomainActor} domain
 * @param {{income: number, garrisonPer: number | null, tables: Tables}} month
 * @returns {Part[]}
 */
function basePartsOf(domain, { income, garrisonPer, tables }) {
  const { system: sys } = domain;
  const { strongholdGp, minimumGp } = securing(domain, tables);
  const ruler = /** @type {Actor.Stored & {system: {details?: {alignment?: string}}} | null} */ (wholeDoc(sys.rulerUuid));
  const peasants = sys.territory.reduce((n, row) => n + row.families, 0);
  const feared = peasants > 0 ? Math.round((sys.incursions.dungeonXp ?? dungeonXpOf(domain)) / peasants) : 0;
  const owed = (workedLines({ classification: classOf(domain), territory: tractsOf(domain), settlements: [], tables })["garrison"]?.peasant ?? 0) / (peasants || 1);
  // Troops paid beyond what the domain owes stand between the families and the dungeon, gold for gold (RR 387).
  const unguarded = Math.max(0, feared - Math.max(0, Math.floor((garrisonPer ?? 0) - owed)));
  const rulerAlignment = alignmentKey(ruler?.system.details?.alignment ?? "") ?? "";
  const parts = baseMoraleParts({
    level: ruler ? classLevel(ruler) : null,
    cha: ruler ? abilityMod(ruler, "cha") : 0,
    leadership: ruler !== null && proficiencyRows(ruler, { token: "leadership", pattern: /^leadership/iu }) !== null,
    rulerAlignment,
    alignment: sys.alignment || rulerAlignment,
    classification: classOf(domain),
    income,
    garrisonPer,
    strongholdGp,
    minimumGp,
    tables,
  });
  // A sitting senate steadies every domain of its realm (RR 355); the monsters of a dungeon weigh on the families near it (JJ 102).
  const steadied = senateMorale(domain) ?? 0;
  return [...parts, { key: "senate", value: steadied }, { key: "sacred", value: sacredOf(domain) }, { key: "dungeon", value: 0 - unguarded }, { key: "clanLord", value: clanLordMorale(domain, tables) }, { key: "foreigner", value: foreignerMorale(domain, ruler, tables) }, { key: "militia", value: militiaMorale(militiaAway(domain), peasants, levyFigures()) }, { key: "vagary", value: vagariesOn(domain, "baseMorale") }].filter(({ value }) => value !== 0);
}

/**
 * What the vagaries in force add to one figure of the domain's open month (`peace-logic.mjs`).
 * @param {DomainActor} domain
 * @param {Parameters<typeof monthSum>[2]} key
 * @returns {number}
 */
function vagariesOn(domain, key) {
  const now = game.time.worldTime;
  return monthSum(recordOf(domain).rows, { since: openDomainMonth(domain).since ?? now, now }, key);
}

/**
 * What an ordinary domain makes of a clanhold's chieftain over it (RR 354).
 * @param {DomainActor} domain
 * @param {Tables} tables
 * @returns {number}
 */
function clanLordMorale({ system: { land, parentUuid } }, tables) {
  const lord = /** @type {DomainActor | null} */ (wholeDoc(parentUuid));
  if (lord?.system.land.kind !== "clanhold" || land.kind === "clanhold") return 0;
  return /** @type {{lord?: {morale?: number}} | null} */ (tables["domainKinds"])?.lord?.morale ?? 0;
}

/** Whose people each underground or woodland stronghold belongs to. */
const STRONGHOLD_PEOPLE = Object.freeze(/** @type {Record<string, string>} */ ({ vault: "dwarf", fastness: "elf" }));

/**
 * What the dwarves of a vault or the elves of a fastness make of a ruler of another people (JJ 121). A ruler whose people nobody knows costs nothing.
 * @param {DomainActor} domain
 * @param {Actor.Stored | null} ruler
 * @param {Tables} tables
 * @returns {number}
 */
function foreignerMorale({ system: { land } }, ruler, tables) {
  const people = STRONGHOLD_PEOPLE[land.kind];
  const race = ruler ? raceOfCharacter(ruler) : null;
  if (!people || people !== land.people || race === null || race === people) return 0;
  if (ruler && people === "elf" && proficiencyRows(ruler, { token: "elvenbloodline", pattern: /^elven bloodline/iu }) !== null) return 0;
  return 0 - (/** @type {Record<string, number> | null} */ (tables["foreignRuler"])?.[land.kind] ?? 0);
}

/**
 * The parts of a sum as a figure's source, or that there are none.
 * @param {string} key
 * @param {Part[]} parts
 * @returns {string}
 */
const partsSource = (key, parts) => partsText(parts) || loc("source.noParts", { cite: CITES[key] ?? "" });

/**
 * The base morale, the morale the roll starts from, and the roll's modifier. A
 * base worked out anew carries the current morale with it by as much as it moved (`drift`),
 * which a write of the current morale outside the month leaves off.
 * @param {DomainActor} domain
 * @param {Part[]} baseParts
 * @param {Part[]} modifiers
 * @param {Keep} keep
 * @param {Tables} tables
 */
function moraleFigures({ system: { morale, months } }, baseParts, modifiers, keep, tables) {
  const typed = morale.base !== null;
  const base = keep("base", morale.base ?? total(baseParts), typed ? loc("source.typed") : partsSource("base", baseParts)) ?? 0;
  const last = typed ? null : months.at(-1)?.base ?? null;
  const drift = morale.current === null || last === null ? 0 : base - last;
  const before = withinMorale((morale.current ?? base) + drift, tables);
  const modifier = keep("modifier", total(modifiers), partsSource("modifier", modifiers)) ?? 0;
  keep("natural", null, loc("source.natural", { cite: CITES["natural"] ?? "" }));
  keep("morale", null, loc("source.morale", { before: signed(before), base: signed(base), cite: CITES["morale"] ?? "" }));
  return { base, before, drift, modifier };
}

/**
 * Each population with the most families it may hold.
 * @param {DomainActor} domain
 * @param {number} families the peasants
 * @param {number} hexes
 * @param {Tables} tables
 */
function populations(domain, families, hexes, tables) {
  const { land: { kind }, month } = domain.system;
  const settlements = settlementsOf(domain);
  const town = largest(settlements);
  return [
    { id: PEASANTS, name: loc("peasants"), uuid: "", families, limit: limitOf(domain, hexes, tables) },
    ...settlements.map((s) => ({ id: s.id, name: s.name, uuid: s.uuid, families: s.families, limit: settlementLimit(s.investmentGp + (s === town ? month.urbanInvestGp ?? 0 : 0), tables, { kind, peasants: families }) })),
  ];
}

/**
 * What games held in the domain's places since its month began cost, whoever paid for them.
 * @param {DomainActor} domain
 * @returns {number}
 */
function festivalsOf(domain) {
  if (!automationOn("automateSponsoring")) return 0;
  const { since } = openDomainMonth(domain);
  const places = /** @type {{system: {games?: {held?: {time: number, gp: number}[]}}}[]} */ (/** @type {unknown} */ (game.actors.contents));
  return places
    .map((place) => ({ place, gp: (place.system.games?.held ?? []).filter(({ time }) => time >= (since ?? 0)).reduce((n, row) => n + row.gp, 0) }))
    .filter(({ place, gp }) => gp > 0 && domainOf(/** @type {never} */ (place))?.uuid === domain.uuid)
    .reduce((n, { gp }) => n + gp, 0);
}

/**
 * A family's share of the liturgies, with the games held this month among them:
 * they count as the domain's festivals whoever sponsored them (AXIOMS 4), and cost its treasury nothing.
 * @param {number} games
 * @param {number | null} paid
 * @param {{peasant?: number | null, urban?: number | null}} families
 */
const liturgyPer = (games, paid, { peasant, urban }) => (games === 0 ? paid : (paid ?? 0) + games / ((peasant ?? 0) + (urban ?? 0) || 1));

/**
 * A domain's open month: each figure that is known before the dice, and what the dice are thrown for.
 * @param {DomainActor} domain
 * @param {Edits} [edits] what a hand set, the saved ones by default
 */
export function domainMonth(domain, edits = domain.system.month.edits) {
  const tables = tablesNow();
  const { month: inputs, land } = domain.system;
  const ledger = workedLedger(domain);
  /** @type {Record<string, Figure>} */
  const figures = {};
  /** @type {Keep} */
  const keep = (key, worked, source) => {
    const value = figure(edits[key]) ?? worked;
    figures[key] = { key, value, worked, source };
    return value;
  };
  // The ruler's authority is read against the income bandits have not touched, since how many there are follows from the morale it gives.
  const { revenue: whole, expenses, amounts } = coinFigures(ledger, 0, tables, (key, worked) => figure(edits[key]) ?? worked);
  const lines = [...ledger.revenue, ...ledger.expenses];
  const each = (/** @type {string} */ key) => perFamily(lines.find((l) => l.key === key), amounts[key] ?? null, ledger.families);
  const lent = garrisonOf([...domain.system.favors, ...domain.system.duties]) / (realmFamilies(domain) || 1);
  const paid = each("garrison");
  const games = festivalsOf(domain);
  const spent = { garrison: lent > 0 ? (paid ?? 0) + lent : paid, liturgy: liturgyPer(games, each("liturgy"), ledger.families), tax: each("tax"), tithe: each("tithe") };
  const { hexes } = securing(domain, tables);
  const modifiers = moraleModifiers({ ...inputs, vagaryMorale: (inputs.vagaryMorale ?? 0) + vagariesOn(domain, "moraleRoll") }, spent, tables);
  const baseParts = basePartsOf(domain, { income: whole - expenses, garrisonPer: spent.garrison, tables });
  const moraleNow = moraleFigures(domain, baseParts, modifiers, keep, tables);
  const { before } = moraleNow;
  const { revenue } = coinFigures(ledger, before, tables, keep);
  if (games > 0 && figures["liturgy"]) figures["liturgy"].source += `; ${loc("source.games", { gp: gpText(games) })}`;
  const income = revenue - expenses;
  const peasants = ledger.families.peasant ?? 0;
  const rolls = growthRolls({ families: peasants, settlements: settlementsOf(domain), inputs, rung: moraleRung(before, tables).rung, revenue, kind: land.kind, bands: prestigeShift(land, tables), tables });
  const pops = populations(domain, peasants, hexes, tables);
  for (const pop of pops) {
    const thrown = rolls.filter((r) => r.pop === pop.id).map((r) => `${loc(`growth.${r.key}`)} ${r.sign < 0 ? "−" : "+"}${r.formula}`);
    keep(pop.id, null, thrown.join(", ") || loc("source.noGrowth", { cite: CITES["growth"] ?? "" }));
  }
  const { chance } = automationOn("automateBandits") ? banditsAt(domain, before) : { chance: 0 };
  if (chance > 0) keep("challenger", null, loc("source.challenger", { chance: String(chance), cite: CITES["challenger"] ?? "" }));
  const loans = loansOf(domain);
  for (const loan of loans) keep(loan.id, null, loc("source.loan", { chance: String(loan.chance), cite: CITES["loan"] ?? "" }));
  return { tables, figures, revenue, expenses, income, loans, challengers: chance, dues: ledger.duties, invested: (inputs.investGp ?? 0) + (inputs.urbanInvestGp ?? 0), ...moraleNow, baseParts: baseParts.filter(({ value }) => value !== 0), modifiers, rolls, pops, repressed: (inputs.repressGp ?? 0) > 0, left: ledger.unset + ledger.unknown };
}

/**
 * The loans the domain has made its lord, each with the chance in a hundred that it is repaid this month: the ruler's Charisma (RR 346).
 * @param {DomainActor} domain
 */
function loansOf({ system: { duties, rulerUuid } }) {
  const ruler = /** @type {Actor.Stored & {system: {scores?: {cha?: {value?: number}}}} | null} */ (wholeDoc(rulerUuid));
  const chance = ruler?.system.scores?.cha?.value ?? 0;
  return duties.filter((duty) => duty.pays === "loan").map((duty) => ({ id: `loan-${duty.id}`, bond: duty.id, name: loc("figure.loan", { name: duty.label }), gp: duty.gp ?? 0, chance }));
}

/** @typedef {ReturnType<typeof domainMonth>} DomainMonth */

/**
 * The sum of its parts.
 * @param {Part[]} parts
 * @returns {number}
 */
const total = (parts) => parts.reduce((n, part) => n + part.value, 0);

/**
 * Where the open month stands against the calendar: how many month ends have
 * passed since it began, and whether this one was already run.
 * @param {DomainActor} domain
 * @param {number} [time]
 */
export function openDomainMonth(domain, time = game.time.worldTime) {
  const current = monthStart(time);
  const since = domain.system.month.since ?? current;
  const run = since !== null && current !== null && since > current;
  return { since, run, behind: since === null || run ? 0 : monthsBetween(since, time) };
}

/**
 * What the domains an actor rules brought in, a row for each month run (`campaign-income.domains`).
 * @param {Actor.Stored} actor
 * @returns {import("../classes/campaign-xp-logic.mjs").Income[]}
 */
export function domainIncome({ uuid }) {
  return /** @type {DomainActor[]} */ (/** @type {unknown} */ (domainsRuledBy(uuid))).flatMap(({ system: { months } }) =>
    months.flatMap(({ at, since, revenueGp, expensesGp, administeredXp: added }) => (at === null ? [] : [
      { key: "domain", at: since ?? at, gp: (revenueGp ?? 0) - (expensesGp ?? 0) },
      ...(added ? [{ key: "administered", at: since ?? at, gp: added }] : []),
    ])));
}

/* ------------------------- the press ------------------------- */

/**
 * Domains whose month is being run on this seat, so a second press runs no other.
 * @type {Set<string>}
 */
const running = new Set();

/**
 * Run the open month: every die is thrown, one update writes the domain, and
 * each placed settlement's families are written after it. The card names what fed each result.
 */
export const runMonth = monthSet.command(
  /**
   * @param {DomainActor} domain
   * @param {Edits} [edits] the figures a hand set for this once
   * @returns {Promise<boolean>}
   */
  async (domain, edits) => (await runAll([{ domain, edits }])) > 0,
);

/**
 * Run the open month of several domains at once: every one's coin is counted before any is written, so a lord's
 * tribute is what the vassals paid before the month changed them (JJ 98).
 */
export const runMonths = monthSet.command(
  /**
   * @param {DomainActor[]} domains in the order their morale is rolled
   * @returns {Promise<number>} how many were run
   */
  (domains) => runAll(domains.map((domain) => ({ domain }))),
);

/** Who throws what befalls a ruler in the month just opened, null where nobody does. */
const monthVagary = () => /** @type {{due: (domain: DomainActor, month: {recruited: boolean}) => Promise<void>} | null} */ (/** @type {unknown} */ (services.get("month-vagary")));

/**
 * @param {{domain: DomainActor, edits?: Edits | undefined}[]} asked
 * @returns {Promise<number>}
 */
async function runAll(asked) {
  const open = game.user.isGM ? asked.filter(({ domain }) => !running.has(domain.uuid)) : [];
  for (const { domain } of open) running.add(domain.uuid);
  try {
    await loadNamed(open.flatMap(({ domain: { system } }) => [system.rulerUuid, system.parentUuid]));
    for (const { domain, month } of open.map((one) => ({ domain: one.domain, month: domainMonth(one.domain, one.edits) }))) {
      const { recruiting: recruited } = domain.system.month;
      const thrown = await throwMonth(month);
      const told = automationOn("automateLandReveal") ? domain.system.territory.filter((row) => learnt(row)) : [];
      const came = await writeMonth(domain, month, thrown);
      await postMonth(domain, month, thrown, told);
      if (thrown.challenger.die !== null) await postChallenger(domain, month, thrown);
      if (came.length > 0) await postArrivals(domain, came);
      await postClassEarned(domain, month.tables);
      await monthVagary()?.due(domain, { recruited });
    }
    return open.length;
  } finally {
    for (const { domain } of open) running.delete(domain.uuid);
  }
}

/**
 * Throw the month's dice: each population's, then the morale roll. A figure a hand set throws nothing.
 * @param {DomainMonth} month
 */
async function throwMonth({ figures, rolls, pops, tables, modifier, before, base, repressed, loans, challengers }) {
  /** @type {Roll[]} */
  const dice = [];
  const throwOne = async (/** @type {string} */ formula) => {
    const roll = await new Roll(formula).evaluate();
    dice.push(roll);
    return roll.total;
  };
  const grown = [];
  for (const pop of pops) grown.push(await throwGrowth(pop, rolls.filter((r) => r.pop === pop.id), figures[pop.id]?.value ?? null, throwOne));
  const typedAfter = figures["morale"]?.value ?? null;
  const typedDie = figures["natural"]?.value ?? null;
  const natural = typedDie ?? (typedAfter === null && tables["moraleRoll"] ? await throwOne("2d6") : null);
  const after = typedAfter ?? (natural === null ? null : moraleAfter({ natural, modifier, current: before, base, repressed, tables })) ?? before;
  const repaid = [];
  for (const loan of loans) {
    const die = figures[loan.id]?.value ?? (await throwOne("1d100"));
    repaid.push({ ...loan, die, back: die <= loan.chance });
  }
  return { dice, grown, natural, after, repaid, challenger: await throwChallenger(challengers, figures["challenger"]?.value ?? null) };
}

/**
 * One population's month: its dice, or the change a hand set.
 * @param {DomainMonth["pops"][number]} pop
 * @param {DomainMonth["rolls"]} rolls
 * @param {number | null} typed
 * @param {(formula: string) => Promise<number>} throwOne
 */
async function throwGrowth(pop, rolls, typed, throwOne) {
  const thrown = [];
  if (typed === null) for (const roll of rolls) thrown.push({ ...roll, total: await throwOne(roll.formula) });
  const change = thrown.reduce((n, r) => n + r.sign * r.total, 0);
  return { ...pop, thrown, change, moved: typed === null ? heldChange(change, pop.families, pop.limit) : Math.max(-pop.families, typed) };
}

/**
 * Throw for a challenger among the bandits (RR 350-351); the die is the Judge's alone, on a card of its own.
 * @param {number} chance
 * @param {number | null} typed
 * @returns {Promise<{roll: Roll | null, die: number | null, came: boolean}>}
 */
async function throwChallenger(chance, typed) {
  const roll = chance > 0 && typed === null ? await new Roll("1d100").evaluate() : null;
  const die = roll?.total ?? typed;
  return { roll, die, came: die !== null && die <= chance };
}

/** @typedef {Awaited<ReturnType<typeof throwMonth>>} Thrown */

/**
 * Write a month: the domain in one update, then each placed settlement's families.
 * @param {DomainActor} domain
 * @param {DomainMonth} month
 * @param {Thrown} thrown
 * @returns {Promise<Arrival[]>} what reached the domain from its vassals
 */
async function writeMonth(domain, { income, invested, revenue, expenses, base, dues, figures, tables }, { grown, after, repaid, challenger }) {
  const sys = /** @type {DomainSystem} */ (/** @type {unknown} */ (domain.system.toObject()));
  const { month } = sys;
  const moved = new Map(grown.map((pop) => [pop.id, pop.families + pop.moved]));
  const shares = sharedOut(grown.find((pop) => pop.id === PEASANTS)?.moved ?? 0, sys.territory.map((row) => row.families));
  const town = largest(settlementsOf(domain));
  const back = repaid.filter((loan) => loan.back);
  const came = sys.arrivals.filter(({ dueAt }) => dueAt === null || dueAt <= game.time.worldTime);
  const treasury = (sys.treasuryGp ?? 0) + income - invested + coinIn(came) + back.reduce((n, loan) => n + loan.gp, 0);
  const { favors, duties } = settled(sys, { dues, paid: figures["duties"]?.value ?? 0, repaid: new Set(back.map((loan) => loan.bond)) });
  const { since } = openDomainMonth(domain);
  const counts = grown.map((pop) => pop.families + pop.moved);
  const learns = automationOn("automateLandReveal");
  await domain.update(/** @type {never} */ ({
    "system.treasuryGp": treasury,
    "system.morale.current": after,
    "system.favors": favors,
    "system.duties": duties,
    "system.arrivals": sys.arrivals.filter((row) => !came.includes(row)),
    "system.territory": sys.territory.map((row, i) => ({ ...row, families: shares[i] ?? row.families, revealed: row.revealed === true || (learns && learnt(row)) })),
    "system.holdings": sys.holdings.map((row) => ({
      ...row,
      families: row.families === null ? null : moved.get(row.id) ?? row.families,
      investmentGp: row.id === town?.id ? (row.investmentGp ?? 0) + (month.urbanInvestGp ?? 0) : row.investmentGp,
    })),
    "system.months": [...sys.months, {
      id: foundry.utils.randomID(), at: game.time.worldTime, since, revenueGp: revenue, expensesGp: expenses, spentGp: invested, administeredXp: administeredXp(month, income, tables), treasuryGp: treasury,
      peasants: counts[0] ?? 0, urban: counts.slice(1).reduce((a, b) => a + b, 0), base, morale: after,
    }],
    // What the month was told is spent with it; what lasts, the troops and the occupation among it, is carried.
    "system.month": replaced({
      ...month,
      since: since === null ? null : nextMonthStart(since),
      recruiting: false,
      vagary: "",
      adventured: false,
      administered: false,
      oversaw: false,
      pillaged: false,
      calamity: null,
      investGp: null,
      urbanInvestGp: null,
      blessedGp: null,
      vagaryMorale: null,
      sacred: month.sacredMonths > 1 ? month.sacred : null,
      sacredMonths: Math.max(0, month.sacredMonths - 1),
      ...banditsKept(month, moraleEffects(moraleRung(after, tables).rung, tables).share > 0, challenger.came),
      occupiedMonths: month.occupiedMonths > 0 ? month.occupiedMonths + 1 : 0,
      religion: month.religion === "" ? "" : "maintained",
      edits: {},
    }),
  }));
  await writeStructures(domain, wornBy(domain.system.structures, figures["worn"]?.value ?? 0));
  for (const pop of grown) {
    const place = pop.uuid && pop.moved !== 0 ? /** @type {Actor.Stored | null} */ (wholeDoc(pop.uuid)) : null;
    if (place) await place.update(/** @type {never} */ ({ "system.market.urbanFamilies": pop.families + pop.moved }));
  }
  const owed = dues.reduce((n, due) => n + due.gp, 0);
  const sent = sys.duties.flatMap((duty) => {
    const gp = Math.round((dues.find((due) => due.id === duty.id)?.gp ?? 0) * (owed > 0 ? (figures["duties"]?.value ?? 0) / owed : 0));
    return duty.arrives === "coin" && gp > 0 ? [{ duty, gp, first: duty.paidGp === 0 }] : [];
  });
  for (const { duty, gp, first } of sent) await sendToLord(domain, { ...duty, gp }, first);
  return came;
}

/**
 * How long bandits have been about and whether their challenger is still unmet, as the next month opens on them; as they stand while the switch is off.
 * @param {MonthInputs} month
 * @param {boolean} about
 * @param {boolean} came
 */
function banditsKept({ banditMonths = 0, challenger = false }, about, came) {
  return automationOn("automateBandits") ? { banditMonths: about ? banditMonths + 1 : 0, challenger: came || challenger } : {};
}

/** Whether a month's revenue tells a tract's ruler what its land is worth (RR 338). */
const learnt = (/** @type {Tract} */ row) => row.families > 0 && row.landValue !== null && !row.revealed;

/** The coin among what arrived. */
const coinIn = (/** @type {Arrival[]} */ rows) => rows.reduce((n, row) => n + (row.kind === "coin" ? row.gp ?? 0 : 0), 0);

/**
 * The experience administering a domain adds to what its income teaches (RR 352), null where it was not administered or the share is not imported.
 * @param {MonthInputs} month
 * @param {number} income
 * @param {Tables} tables
 * @returns {number | null}
 */
function administeredXp({ administered }, income, tables) {
  const pct = /** @type {{administer?: {xpPct?: number}} | null} */ (tables["rulerWork"])?.administer?.xpPct;
  return administered && pct !== undefined && income > 0 ? (income * pct) / 100 : null;
}

/* ------------------------- what a vassal sends its lord ------------------------- */

/**
 * Put what a duty sends on its way to the lord's domain (RR 346): the first time in parts, by the lord's title, and whole at once after that.
 * @param {DomainActor} domain the vassal
 * @param {Bond} bond
 * @param {boolean} first
 * @returns {Promise<void>}
 */
export async function sendToLord(domain, { label, gp, arrives, at }, first) {
  const lord = /** @type {DomainActor | null} */ (wholeDoc(domain.system.parentUuid));
  if (!lord || !gp || (arrives !== "coin" && arrives !== "troops")) return;
  const tables = tablesNow();
  const now = game.time.worldTime;
  const period = musterPeriodOf(lord);
  const parts = first && period ? partsOf(gp, tables["musterShares"]) : [gp];
  const rows = parts.flatMap((part, i) => (part > 0 ? [{ id: foundry.utils.randomID(), label, from: domain.name, kind: arrives, gp: part, dueAt: first ? periodsLater(at ?? now, period, i + 1) : now }] : []));
  await lord.update(/** @type {never} */ ({ "system.arrivals": [...lord.system.arrivals, ...rows] }));
}

/** How long a ruler's call to arms takes a part of the realm, by its size (RR 346); null where the page is not read. */
export const musterPeriodOf = (/** @type {DomainActor} */ domain) => {
  const { titles, musterPeriods } = /** @type {Record<string, Record<string, unknown> | null>} */ (tablesNow());
  return periodFor(realmFamilies(domain), titles ?? null, musterPeriods ?? null);
};

/** How many seasons a year has. */
const SEASONS = 4;

/**
 * The time so many weeks, months or seasons after another; the same time where the calendar has no such period.
 * @param {number} from
 * @param {string} period
 * @param {number} n
 * @returns {number}
 */
export function periodsLater(from, period, n) {
  if (period === "week") return from + n * secondsPerWeek();
  const months = { month: 1, season: Math.round((monthsPerYear() ?? 0) / SEASONS) }[period] ?? 0;
  const start = monthStart(from);
  if (start === null) return from;
  let then = start;
  for (let i = 0; i < months * n; i += 1) then = nextMonthStart(then) ?? then;
  return then + (months > 0 ? from - start : 0);
}

/**
 * Say what reached a domain with its month: coin joined the treasury, troops are the Judge's to place.
 * @param {DomainActor} domain
 * @param {Arrival[]} came
 */
async function postArrivals(domain, came) {
  const rows = came.map(({ label, from, kind, gp }) => ({ name: from || label, detail: from ? label : "", total: gpText(gp), outcome: loc(`arrived.${kind}`) }));
  const buttons = came.filter(({ kind }) => kind === "troops").map(({ from, label, gp }) => ({ action: MUSTER, label: loc("arrived.muster", { name: from || label }), icon: "fa-solid fa-flag", data: { domain: domain.uuid, from: from || label, gp: String(gp ?? 0) } }));
  await postToJudges({ content: renderRollCard({ title: loc("arrived.title"), subtitle: domain.name, sections: [{ rows }], labels: { total: loc("arrived.gp") }, lines: ["RR 346"], buttons }) });
}

/**
 * Tell the Judge whether a challenger rose from the bandits, and of what level (RR 350-351).
 * @param {DomainActor} domain
 * @param {DomainMonth} month
 * @param {Thrown} thrown
 */
async function postChallenger(domain, { challengers, income, tables }, { challenger: { roll, die, came } }) {
  const level = challengerLevel(income, tables);
  const rows = [{ name: loc("challenger.name"), detail: roll ? "1d100" : loc("source.typed"), total: die ?? "", targetText: loc("challenger.under", { chance: String(challengers) }), outcome: loc(came ? "challenger.came" : "challenger.none") }];
  await postToJudges({ ...(roll ? { rolls: [roll] } : {}), content: renderRollCard({
    title: loc("challenger.title"), subtitle: domain.name, sections: [{ rows }],
    lines: [came && level !== null ? loc("challenger.level", { level: String(level) }) : "", came ? loc("challenger.meet") : "", "RR 350-351"].filter(Boolean),
  }) });
}

/* ------------------------- the classification ------------------------- */

/** The card press that stands a vassal's troops in a company of the lord's. */
export const MUSTER = "acks-extras-domain-muster";

/** The card press that raises a domain's classification. */
export const RAISE = "acks-extras-domain-raise";

/**
 * Tell the Judge when a month left a domain fit for a better classification (RR 340), with the press that gives it.
 * @param {DomainActor} domain the domain as the month left it
 * @param {Tables} tables
 */
async function postClassEarned(domain, tables) {
  const { land, realm } = domain.system;
  const settlements = settlementsOf(domain);
  const families = [...tractsOf(domain), ...settlements].reduce((n, row) => n + row.families, 0);
  const { hexes } = securing(domain, tables);
  const earned = classEarned({
    classification: classOf(domain), kind: land.kind, families, hexes, morale: domainMonth(domain).before,
    townByRoad: land.townByRoad, cityMiles: realm.miles, settled: settlements.some((s) => s.families > 0), tables,
  });
  if (!earned) return;
  const to = game.i18n.localize(`${LANG_PREFIX}.classification.${earned.to}`);
  await postToJudges({ content: renderRollCard({
    title: loc("raise.title"),
    subtitle: domain.name,
    note: loc(`raise.${earned.way}`),
    bare: true,
    lines: ["RR 340"],
    buttons: [{ action: RAISE, label: loc("raise.press", { to }), icon: "fa-solid fa-arrow-up", data: { domain: domain.uuid, to: earned.to } }],
  }) });
}

/**
 * How long administering the domain takes its ruler (RR 352), null with no table.
 * @param {DomainActor} domain
 * @returns {number | null}
 */
export function daysToAdminister(domain) {
  const tables = tablesNow();
  const town = largest(settlementsOf(domain));
  const vassals = seenVassalsOf(domain).length + domain.system.vassalRows.length;
  return administerDays({ hexes: hexCountOf(territoryOf(domain)).total, vassals, marketClass: town ? classOfFamilies(town.families, tables) : null, tables });
}

/**
 * The domain's own hexes, the most families it may hold and who lives there now.
 * @param {DomainActor} domain
 * @returns {{hexes: number, limit: number | null, living: number}}
 */
export function familyRoom(domain) {
  const tables = tablesNow();
  const { hexes } = securing(domain, tables);
  return { hexes: hexCountOf(territoryOf(domain)).total, limit: limitOf(domain, hexes, tables), living: tractsOf(domain).reduce((n, row) => n + row.families, 0) };
}

/** The dice of the families who come with followers to so many of the domain's hexes; "" with no table. */
export const followersOf = (/** @type {DomainActor} */ domain, /** @type {number} */ hexes) => followerDice({ classification: classOf(domain), hexes, tables: tablesNow() });

/** The rows along the prestige table this domain's kind and people grow by, for the field a hand may type over. */
export const shiftOf = (/** @type {DomainActor} */ { system: { land } }) => prestigeShift(land, tablesNow());

/**
 * The result card of a month.
 * @param {DomainActor} domain
 * @param {DomainMonth} month
 * @param {Thrown} thrown
 * @param {Tract[]} told the tracts whose worth this month's revenue showed
 */
async function postMonth(domain, { figures, tables, revenue, expenses, income, invested, base, before, modifier, modifiers, left, loans }, { dice, grown, natural, after, repaid }, told) {
  const worn = figures["worn"]?.value ?? 0;
  const lines = (/** @type {readonly string[]} */ keys) => keys.flatMap((key) => {
    const row = figures[key];
    return row && row.value !== null && (row.value !== 0 || row.worked) ? [{ name: figureName(key), amount: gpText(row.value), tip: sourceOf(row) }] : [];
  });
  const changed = Object.values(figures).filter((row) => row.value !== row.worked).map((row) => `${figureName(row.key, [...grown, ...loans])} ${gpText(row.value)}`);
  const content = await foundry.applications.handlebars.renderTemplate(`${T}/month-card.hbs`, {
    title: loc("card.title", { name: domain.name }),
    revenue: lines(REVENUE_KEYS),
    expenses: lines(EXPENSE_KEYS),
    revenueTotal: gpText(revenue),
    expensesTotal: gpText(expenses),
    income: gpText(income),
    invested: invested > 0 ? gpText(invested) : "",
    treasury: gpText(domain.system.treasuryGp),
    grown: grown.map((pop) => ({
      name: pop.name,
      moved: signed(pop.moved),
      after: String(pop.families + pop.moved),
      how: pop.thrown.map((r) => `${loc(`growth.${r.key}`)} ${r.formula}: ${signed(r.sign * r.total)}`).join(", "),
      held: pop.limit !== null && pop.thrown.length > 0 && pop.moved < pop.change ? loc("card.held", { limit: String(pop.limit) }) : "",
    })),
    roll: natural === null ? "" : loc("card.roll", { natural: String(natural), modifier: signed(modifier), total: String(natural + modifier) }),
    rollTip: partsText(modifiers),
    parts: partsText(modifiers),
    morale: loc("card.morale", { before: signed(before), after: signed(after), level: capital(moraleRung(after, tables).level) || "—", base: signed(base) }),
    loans: repaid.map(({ name, die, chance, back, gp }) => loc(back ? "card.repaid" : "card.unpaid", { name, die: String(die), chance: String(chance), gp: gpText(gp) })),
    notes: [
      worn > 0 ? loc("card.worn", { gp: gpText(worn) }) : "",
      ...told.map(({ label = "", landValue }) => loc(label ? "card.told" : "card.toldBare", { label, gp: gpText(landValue) })),
    ].filter(Boolean),
    left: left > 0 ? loc("card.left", { n: String(left) }) : "",
    changed: changed.length > 0 ? loc("card.changed", { changes: changed.join(", ") }) : "",
    cite: "RR 338-352",
  });
  await postInChatMode(/** @type {never} */ ({ content, speaker: ChatMessage.getSpeaker({ actor: domain }), rolls: dice, flags: { [MODULE_ID]: { eventCard: true } } }));
}

/**
 * The name of a board figure: a ledger line's, a month figure's, or a settlement's own.
 * @param {string} key
 * @param {{id: string, name: string}[]} [pops]
 * @returns {string}
 */
export function figureName(key, pops = []) {
  const pop = pops.find((p) => p.id === key);
  if (pop) return loc("figure.growth", { name: pop.name });
  const line = [...REVENUE_LINES, ...EXPENSE_LINES].includes(key);
  return line ? game.i18n.localize(`${LANG_PREFIX}.line.${key}`) : loc(`figure.${key}`);
}

/**
 * Where a figure comes from, in words: a hand's change names what it stands in for.
 * @param {Figure} row
 * @returns {string}
 */
export const sourceOf = ({ value, worked, source }) => (value === worked ? source : loc("source.hand", { worked: worked === null ? "—" : gpText(worked), source }));
