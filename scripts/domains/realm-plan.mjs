// @ts-check
/* global ChatMessage, Roll, foundry */
/**
 * A realm laid out from its ruler's domain (JJ pp. 197-209): the domain's own
 * land, people, settlement and stronghold where its record has none, and a
 * summary row for each vassal it lacks. Nothing already written is changed.
 */
import { LANG_PREFIX } from "./constants.mjs";
import DEFINITIONS from "./rule-sets.mjs";
import { promoteVassal, seenVassalsOf } from "./domains.mjs";
import { addStructures } from "./structures.mjs";
import { workedLines } from "./month-logic.mjs";
import { REALM_KINDS, familiesFor, familiesOn, frontierOf, kindOf, ownDensityOf, realmOf, vassalFamilies, vassalsFor } from "./realm-plan-logic.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { inTurn } from "../lib/record-delete.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { ruleSets } from "../lib/rules/rule-set.mjs";
import { optTable } from "../lib/tables.mjs";
import { makeLoc } from "../lib/util.mjs";

/** @typedef {import("./month.mjs").DomainActor} DomainActor */
/** @typedef {import("./realm-plan-logic.mjs").KindRow} KindRow */
/** @typedef {import("./realm-plan-logic.mjs").Realm} Realm */
/** @typedef {import("./realm-plan-logic.mjs").RealmPlan} RealmPlan */
/** @typedef {import("./realm-plan-logic.mjs").RealmTables} RealmTables */
/** @typedef {RealmPlan & {deeper?: boolean}} RealmSaid `deeper` makes each new vassal a domain and lays out its own realm */
/** @typedef {import("../lib/roll-card.mjs").RollCardRow} RollCardRow */
/** @typedef {{realm: Realm, asked: number | null, rolled: boolean, frontier: string, plan: RealmPlan}} Laid */

const PLAN_PREFIX = `${LANG_PREFIX}.realmPlan`;
const loc = makeLoc(PLAN_PREFIX);

/** The tables a realm is laid out from, loaded as a press begins. */
export const realmSet = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (ruleSets(DEFINITIONS)["realms"]);

/**
 * @param {string} id
 * @returns {unknown[]}
 */
const rows = (id) => /** @type {{rows?: unknown[]} | null} */ (optTable("realms", id))?.rows ?? [];

/**
 * The page's own list of how thickly people have lived.
 * @returns {{name: string, hex: number}[]}
 */
export const densitiesNow = () => /** @type {{name: string, hex: number}[]} */ (rows("densities"));

/** @returns {RealmTables} */
export function realmTables() {
  return /** @type {RealmTables} */ ({ kinds: rows("kinds"), settlements: rows("settlements"), figures: optTable("realms", "figures") ?? {} });
}

/**
 * What the domain's record says of its realm.
 * @param {DomainActor} domain
 * @returns {RealmPlan}
 */
export function planOf(domain) {
  const { kind, families, vassals, hexes, density, ownDensity, miles } = domain.system.realm;
  return { kind, families, vassals, hexes, density, ownDensity, miles };
}

/**
 * What a realm's garrison costs a month at the least, by its frontier (RR 341), null where a figure is missing.
 * @param {{families: number, urban: number, classification: string}} realm
 */
function garrisonGp({ families, urban, classification }) {
  const tables = Object.fromEntries(["peace", "expenses", "settlementExpenses", "settlementRevenue", "revenue"].map((id) => [id, optTable("domain", id)]));
  const { garrison } = workedLines({ classification, territory: [{ families: Math.max(families - urban, 0), landValue: null, improvement: null, count: null }], settlements: [{ id: "", name: "", uuid: "", investmentGp: 0, families: urban }], tables: /** @type {never} */ (tables) });
  return garrison && garrison.peasant !== null ? garrison.peasant + (garrison.urban ?? 0) : null;
}

/**
 * The realm the plan comes to. How many vassals it has is thrown only where neither they nor its families are known.
 * @param {DomainActor} domain
 * @param {RealmPlan} said
 * @param {RealmTables} tables
 * @param {Roll.Evaluated<Roll>[]} dice
 * @returns {Promise<Laid | null>} null where nothing says what kind of realm it is
 */
async function layOut(domain, said, tables, dice) {
  const row = tables.kinds.find(({ kind }) => kind === kindOf(said, tables.kinds));
  if (!row) return null;
  const { lowVassals, highVassals } = row;
  const density = said.density ?? tables.figures.frontier ?? null;
  const settled = said.families ?? (said.hexes === null ? null : familiesOn(row, { hexes: said.hexes, density, ownDensity: ownDensityOf(row.kind, { density, ownDensity: said.ownDensity }, tables.figures) }));
  let { vassals } = said;
  let rolled = false;
  if (vassals === null && settled !== null) vassals = vassalsFor(row, settled);
  else if (vassals === null && lowVassals && highVassals) {
    const roll = await new Roll(`1d${highVassals - lowVassals + 1} + ${lowVassals - 1}`).evaluate();
    dice.push(roll);
    vassals = roll.total;
    rolled = true;
  }
  const families = settled ?? familiesFor(row, vassals);
  return {
    realm: realmOf(row, families, { density, ownDensity: said.ownDensity, tables }),
    asked: vassals,
    rolled,
    frontier: domain.system.classification || frontierOf(said.miles, tables.figures),
    plan: { ...said, kind: row.kind, families, vassals, density },
  };
}

/**
 * A summary row for one vassal of a realm.
 * @param {Laid} laid
 * @param {{n: number, tables: RealmTables}} at
 */
function vassalRow({ realm, asked, frontier, plan }, { n, tables }) {
  const under = tables.kinds[REALM_KINDS.indexOf(realm.kind) + 1];
  if (!under) return null;
  const families = vassalFamilies(realm, asked);
  const held = realmOf(under, families, { density: plan.density, ownDensity: null, tables });
  const urban = held.settlement?.families ?? 0;
  const classes = frontier ? [frontier] : [];
  return {
    id: foundry.utils.randomID(),
    name: loc("numbered", { kind: loc(`kind.${held.kind}`), n: String(n) }),
    families: { peasant: held.own, urban },
    realmFamilies: families,
    revenueGp: held.incomeGp,
    domainHexes: { count: held.ownHexes, labels: [], classes },
    realmHexes: { count: held.hexes, labels: [], classes },
    realmGarrisonGp: families === null || !frontier ? null : garrisonGp({ families, urban, classification: frontier }),
    note: held.level ? loc("rulerLevel", { level: held.level }) : "",
  };
}

/**
 * What the ruler's own domain is given where its record has nothing yet.
 * @param {DomainActor} domain
 * @param {Laid} laid
 */
function ownRecord(domain, { realm, frontier }) {
  const { territory, holdings, classification } = domain.system;
  const { randomID } = foundry.utils;
  return {
    ...(classification || !frontier ? {} : { "system.classification": frontier }),
    ...(territory.length > 0 || realm.own === null ? {} : { "system.territory": [{ id: randomID(), count: realm.ownHexes, families: realm.own }] }),
    ...(holdings.some(({ role }) => role === "settlement") || !realm.settlement ? {} : { "system.holdings": [...holdings.map((held) => ({ ...held })), { id: randomID(), role: "settlement", ...realm.settlement }] }),
  };
}

/**
 * The card of a realm laid out.
 * @param {DomainActor} domain
 * @param {Laid} laid
 * @param {{added: number, deeper: boolean, dice: Roll.Evaluated<Roll>[]}} done
 */
async function postRealm(domain, { realm, asked, rolled, frontier, plan }, { added, deeper, dice }) {
  const count = (/** @type {number | null} */ n) => (n === null ? "—" : gpText(n));
  const hexes = (/** @type {number | null} */ n) => (n === null ? "" : loc("card.hexes", { n: gpText(n) }));
  const { families, settlement } = realm;
  const garrison = families === null || !frontier ? null : garrisonGp({ families, urban: settlement?.families ?? 0, classification: frontier });
  /** @type {RollCardRow[]} */
  const lines = [
    { name: loc("card.families"), detail: hexes(realm.hexes), total: count(families) },
    { name: loc("card.own"), detail: hexes(realm.ownHexes), total: count(realm.own) },
    ...(settlement ? [{ name: loc("card.settlement"), detail: loc("card.market", { name: settlement.name, n: String(settlement.marketClass) }), total: count(settlement.families) }] : []),
    { name: loc("card.stronghold"), total: count(realm.strongholdGp) },
    { name: loc("card.income"), total: count(realm.incomeGp) },
    { name: loc("card.garrison"), detail: frontier ? loc(`frontier.${frontier}`) : loc("card.noFrontier"), total: count(garrison) },
    { name: loc("card.vassals"), detail: loc(rolled ? "card.rolled" : "card.known"), total: asked ?? "—" },
  ];
  const content = renderRollCard({
    title: loc("card.title"),
    subtitle: domain.name,
    note: [loc(`kind.${realm.kind}`), realm.level ? loc("rulerLevel", { level: realm.level }) : ""].filter(Boolean).join(". "),
    sections: [{ rows: lines }],
    lines: [loc("card.density", { n: count(plan.density) }), loc(deeper ? "card.addedDomains" : "card.added", { n: String(added) }), loc("card.cite")],
  });
  await postToJudges(/** @type {never} */ ({ content, speaker: ChatMessage.getSpeaker({ actor: domain }), rolls: dice }));
}

/**
 * Lay out a domain's realm: fill what its record lacks, and add a row for each vassal it has not got.
 * @param {DomainActor} domain
 * @param {RealmSaid} said
 * @returns {Promise<boolean>} false where nothing says what kind of realm it is
 */
export async function planRealm(domain, { deeper = false, ...said }) {
  const tables = realmTables();
  /** @type {Roll.Evaluated<Roll>[]} */
  const dice = [];
  const laid = await layOut(domain, said, tables, dice);
  if (!laid) return false;
  /** @type {string[]} */
  let added = [];
  await inTurn(domain, async () => {
    const kept = domain.system.vassalRows.map((row) => ({ ...row }));
    const have = kept.length + seenVassalsOf(domain).length;
    const fresh = Array.from({ length: Math.max((laid.asked ?? 0) - have, 0) }, (_, i) => vassalRow(laid, { n: have + i + 1, tables })).filter((row) => row !== null);
    added = fresh.map(({ id }) => id);
    await domain.update(/** @type {never} */ ({ ...ownRecord(domain, laid), "system.realm": laid.plan, "system.vassalRows": [...kept, ...fresh] }));
    const { strongholdGp } = laid.realm;
    if (domain.system.structures.length === 0 && strongholdGp !== null) await addStructures(domain, [{ name: loc("stronghold"), costGp: strongholdGp }]);
  });
  if (deeper) await planUnder(domain, added, laid.plan);
  await postRealm(domain, laid, { added: added.length, deeper, dice });
  return true;
}

/**
 * Make each of these vassal rows a domain, and lay out its realm in turn.
 * @param {DomainActor} domain
 * @param {string[]} ids
 * @param {RealmPlan} plan
 */
async function planUnder(domain, ids, { density }) {
  for (const id of ids) {
    const { domain: vassal } = await promoteVassal(domain, id, { label: makeLoc(LANG_PREFIX) });
    if (vassal) await planRealm(/** @type {DomainActor} */ (/** @type {unknown} */ (vassal)), { ...planOf(/** @type {DomainActor} */ (/** @type {unknown} */ (vassal))), density });
  }
}

/**
 * What the plan's blank fields stand for as the record is; no dice are thrown.
 * @param {DomainActor} domain
 */
export function planShown(domain) {
  const { kinds, figures } = realmTables();
  const plan = planOf(domain);
  const kind = kindOf(plan, kinds);
  const row = kinds.find((one) => one.kind === kind);
  return {
    blank: kinds.length === 0,
    kind,
    density: figures.frontier ?? null,
    ownDensity: kind ? ownDensityOf(kind, { density: plan.density ?? figures.frontier ?? null, ownDensity: null }, figures) : null,
    vassals: row && plan.families !== null ? vassalsFor(row, plan.families) : null,
    families: row && plan.vassals !== null ? familiesFor(row, plan.vassals) : null,
  };
}
