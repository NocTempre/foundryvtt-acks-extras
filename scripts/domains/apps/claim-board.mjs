// @ts-check
/* global game, Roll, foundry */
/**
 * Getting a domain's land and learning what it is worth (RR 337-338): the press
 * that takes the hexes, the one that rolls what each is worth and the one that
 * throws a land surveyor's survey. A land value is the Judge's: its cards go to
 * the Judge alone, and a survey writes only what the surveyor believes.
 */
import { CLASSIFICATIONS, LANG_PREFIX } from "../constants.mjs";
import { keepPaintedRow, normalizeTerritoryRow } from "../domain-logic.mjs";
import { territoryOf } from "../domain-map.mjs";
import { LAND_WAYS, classByDistance, falseValue, priceOf, surveyTarget } from "../land-logic.mjs";
import { figureAt } from "../month-logic.mjs";
import { monthSet, tablesNow } from "../month.mjs";
import { payFrom } from "../site.mjs";
import { ENCOUNTER_TERRAINS } from "../../formation/encounters.mjs";
import { surveyOutcome } from "../../formation/searching.mjs";
import { holdsAbility } from "../../lib/capabilities.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { sinkCoin } from "../../lib/money.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { postToJudges } from "../../lib/roll-audience.mjs";
import { renderRollCard } from "../../lib/roll-card.mjs";
import { rowsOf } from "../../lib/sheet-rows.mjs";
import { askBoard, askThrowsUnder, asksBoard, editedThrow, rollAction, savedChange } from "../../lib/throw-dialog.mjs";
import { autoVerdict, naturalDecidedLine, rollThrow } from "../../lib/throws.mjs";
import { elementOf, escape as esc, makeLoc, numOrNull, wholeDoc } from "../../lib/util.mjs";

/** @typedef {import("../month.mjs").DomainActor} DomainActor */
/** @typedef {{id: string, label: string, hexLabels: string[], landValue: number | null, believed: number | null, revealed: boolean, families: number, improvement: number | null}} LandRow */
/** @typedef {{how: string, hexes: number, miles: number | null, terrain: string, classification: string, families: number, cost: number, payer: string}} Taken */
/** @typedef {{actor: DomainActor, isEditable: boolean, submit: () => Promise<unknown>}} Sheet */

const CLAIM_PREFIX = `${LANG_PREFIX}.claim`;
const loc = makeLoc(CLAIM_PREFIX);

/** The most hexes one press takes, since each becomes a row of the Territory tab. */
const MOST_HEXES = 99;
/** The throw a survey's saved figures are kept under. */
const SURVEY = "landSurvey";

/**
 * What a row of the territory is called.
 * @param {{label: string, hexLabels?: string[]}} row
 * @param {number} index
 */
export const tractName = ({ label, hexLabels = [] }, index) => label || hexLabels.join(", ") || game.i18n.format(`${LANG_PREFIX}.sheet.tractN`, { n: String(index + 1) });

const landRows = (/** @type {DomainActor} */ domain) => /** @type {LandRow[]} */ (/** @type {unknown} */ (rowsOf(domain.system.territory)));
const plainRows = (/** @type {DomainActor} */ domain) => /** @type {{territory: LandRow[]}} */ (/** @type {unknown} */ (domain.system.toObject())).territory;
const valueDie = () => /** @type {{landValue?: {die?: string}} | null} */ (tablesNow()["growth"])?.landValue?.die ?? "";

/**
 * The options of a select.
 * @param {{value: string, label: string}[]} options
 * @param {string} [chosen]
 */
const optionsHtml = (options, chosen = "") => options.map(({ value, label }) => `<option value="${esc(value)}"${value === chosen ? " selected" : ""}>${esc(label)}</option>`).join("");

/* ------------------------- taking the land ------------------------- */

/**
 * The board of how the land is come by. The price of bought land and the class of newly settled land follow the fields above them until a hand sets them.
 * @param {DomainActor} domain
 * @returns {Promise<Taken | null>}
 */
function askTaken(domain) {
  const { system: { classification, realm, incursions, rulerUuid } } = domain;
  const tables = tablesNow();
  const group = (/** @type {string} */ name, /** @type {string} */ control, hint = "") => `<div class="form-group"><label for="claim-${name}">${esc(loc(`board.${name}`))}</label>${control}${hint ? `<p class="hint">${esc(hint)}</p>` : ""}</div>`;
  const number = (/** @type {string} */ name, /** @type {number | ""} */ value, more = "") => `<input type="number" id="claim-${name}" name="${name}" min="0" step="1"${more} value="${value}">`;
  const select = (/** @type {string} */ name, /** @type {string} */ html) => `<select id="claim-${name}" name="${name}">${html}</select>`;
  const terrains = Object.entries(ENCOUNTER_TERRAINS).map(([value, { label }]) => ({ value, label: game.i18n.localize(label) }));
  const blank = { value: "", label: "—" };
  return askBoard({
    title: loc("take", { name: domain.name }),
    content: [
      `<p class="hint">${esc(loc("board.hint"))}</p>`,
      group("how", select("how", optionsHtml(LAND_WAYS.map((value) => ({ value, label: loc(`how.${value}`) })), "granted")), "RR 337"),
      group("hexes", number("hexes", 1, ` max="${MOST_HEXES}"`)),
      group("terrain", select("terrain", optionsHtml([blank, ...terrains], incursions.terrain)), loc("board.terrainTip")),
      group("miles", number("miles", realm.miles ?? ""), loc("board.milesTip")),
      group("classification", select("classification", optionsHtml([blank, ...CLASSIFICATIONS.map((value) => ({ value, label: game.i18n.localize(`${LANG_PREFIX}.classification.${value}`) }))], classification)), loc("board.classificationTip")),
      group("families", number("families", 0), loc("board.familiesTip")),
      group("cost", number("cost", 0), loc("board.costTip")),
      group("payer", select("payer", optionsHtml([...(rulerUuid ? ["ruler"] : []), "treasury", "none"].map((value) => ({ value, label: loc(`payer.${value}`) }))))),
    ].join(""),
    read: (valueOf) => {
      const count = (/** @type {string} */ name) => Math.max(0, Math.floor(numOrNull(valueOf(name)) ?? 0));
      const word = (/** @type {string} */ name) => valueOf(name) ?? "";
      return { how: word("how"), hexes: Math.min(MOST_HEXES, count("hexes")), miles: numOrNull(valueOf("miles")), terrain: word("terrain"), classification: word("classification"), families: count("families"), cost: count("cost"), payer: word("payer") };
    },
    once: { icon: "fa-solid fa-flag", label: loc("once") },
    render: (_event, dialog) => {
      const root = elementOf(dialog.element);
      const box = (/** @type {string} */ name) => /** @type {HTMLInputElement | HTMLSelectElement | null} */ (root?.querySelector(`[name="${name}"]`));
      const byHand = new Set();
      root?.addEventListener("input", (event) => {
        const { name } = /** @type {HTMLInputElement} */ (event.target);
        byHand.add(name);
        if (!["how", "hexes", "miles"].includes(name)) return;
        const how = box("how")?.value ?? "";
        const [cost, kind] = [box("cost"), box("classification")];
        if (cost && !byHand.has("cost")) cost.value = String(how === "bought" ? priceOf(numOrNull(box("hexes")?.value) ?? 0, tables) ?? 0 : 0);
        if (kind && !byHand.has("classification") && ["settled", "bought"].includes(how)) kind.value = classByDistance(numOrNull(box("miles")?.value), tables);
      });
    },
  });
}

/**
 * Take the price of the land out of the treasury or the ruler's purse.
 * @param {DomainActor} domain
 * @param {Taken} taken
 * @returns {Promise<string | null>} who paid, "" for nobody; null where the purse is short
 */
async function payForLand(domain, { cost, payer }) {
  if (cost === 0 || payer === "none") return "";
  if (payer === "treasury") {
    await payFrom(/** @type {never} */ (domain), cost);
    return domain.name;
  }
  const ruler = /** @type {Actor.Stored | null} */ (wholeDoc(domain.system.rulerUuid));
  if (ruler?.isOwner && (await sinkCoin(/** @type {never} */ (ruler), cost)).ok) return ruler.name;
  notifyGuidance("warn", loc("short", { gp: gpText(cost) }));
  return null;
}

/**
 * Take the land: a row for each hex, its worth rolled and kept from the players. Families already living there tell their ruler what it is worth.
 */
const takeLand = monthSet.command(async (/** @type {DomainActor} */ domain) => {
  const taken = await askTaken(domain);
  if (!taken || taken.hexes === 0) return;
  const paid = await payForLand(domain, taken);
  if (paid === null) return;
  const { how, hexes, miles, terrain, classification, families, cost } = taken;
  const die = valueDie();
  /** @type {Roll[]} */
  const rolls = [];
  const rows = [];
  for (let i = 0; i < hexes; i += 1) {
    const roll = die ? await new Roll(die).evaluate() : null;
    if (roll) rolls.push(roll);
    const living = Math.floor(families / hexes) + (i < families % hexes ? 1 : 0);
    const landValue = roll?.total ?? null;
    rows.push(normalizeTerritoryRow({ id: foundry.utils.randomID(), count: 1, families: living, landValue, believed: living > 0 ? landValue : null }));
  }
  const held = plainRows(domain);
  await domain.update(/** @type {never} */ ({
    "system.territory": [...held, ...rows],
    "system.land.how": how,
    "system.realm.miles": miles,
    ...(terrain ? { "system.incursions.terrain": terrain } : {}),
    ...(classification ? { "system.classification": classification } : {}),
  }));
  await postToJudges({ ...(rolls.length > 0 ? { rolls } : {}), content: renderRollCard({
    title: loc("card.taken"),
    subtitle: domain.name,
    sections: [{ rows: rows.map((row, i) => ({ name: tractName(row, held.length + i), detail: die || loc("card.noDie"), total: row.landValue === null ? "—" : gpText(row.landValue), outcome: loc("card.families", { n: gpText(row.families) }) })) }],
    labels: { total: loc("card.worth") },
    lines: [loc(`how.${how}`), classification ? game.i18n.localize(`${LANG_PREFIX}.classification.${classification}`) : "", paid ? loc("card.paid", { name: paid, gp: gpText(cost) }) : "", loc("card.secret"), "RR 337-338"].filter(Boolean),
  }) });
});

/* ------------------------- what it is worth ------------------------- */

/**
 * The territory with each hex read off the map kept as a row, so it can carry a land value.
 * @param {DomainActor} domain
 * @returns {LandRow[]}
 */
function keptRows(domain) {
  const painted = /** @type {{mapState?: string, stored?: boolean, hexLabels?: string[], map?: {sceneUuid: string, key: string}}[]} */ (territoryOf(domain)).filter((row) => !row.stored && row.map);
  return painted.reduce((/** @type {LandRow[]} */ rows, { map, hexLabels = [] }) => /** @type {LandRow[]} */ (keepPaintedRow(/** @type {never[]} */ (/** @type {unknown} */ (rows)), { sceneUuid: map?.sceneUuid ?? "", key: map?.key ?? "", label: hexLabels[0] ?? "" }, null, () => foundry.utils.randomID())), plainRows(domain));
}

/**
 * Roll what every hex without a land value is worth; the board types them instead, a blank one rolled.
 * @param {DomainActor} domain
 * @param {Event} event
 */
const rollValues = monthSet.command(async (/** @type {DomainActor} */ domain, /** @type {Event} */ event) => {
  const rows = keptRows(domain);
  const open = rows.flatMap((row, index) => (row.landValue === null ? [{ row, index }] : []));
  if (open.length === 0) {
    notifyGuidance("warn", loc(rows.length > 0 ? "allValued" : "noTract"));
    return;
  }
  const typed = /** @type {Record<string, number | null> | null} */ (asksBoard(event) ? await askBoard({
    title: loc("value"),
    content: `<p class="hint">${esc(loc("board.valueHint"))}</p>${open.map(({ row, index }) => `<div class="form-group"><label for="value-${index}">${esc(tractName(row, index))}</label><input type="number" id="value-${index}" name="${esc(row.id)}" min="0" step="any" value=""></div>`).join("")}`,
    read: (valueOf) => Object.fromEntries(open.map(({ row }) => [row.id, numOrNull(valueOf(row.id))])),
  }) : {});
  if (!typed) return;
  const die = valueDie();
  /** @type {Roll[]} */
  const rolls = [];
  /** @type {Record<string, number>} */
  const worth = {};
  for (const { row } of open) {
    const said = typed[row.id] ?? null;
    const roll = said === null && die ? await new Roll(die).evaluate() : null;
    if (roll) rolls.push(roll);
    const value = said ?? roll?.total ?? null;
    if (value !== null) worth[row.id] = value;
  }
  if (Object.keys(worth).length === 0) {
    notifyGuidance("warn", loc("blank"));
    return;
  }
  await domain.update(/** @type {never} */ ({ "system.territory": rows.map((row) => ({ ...row, landValue: worth[row.id] ?? row.landValue })) }));
  await postToJudges({ ...(rolls.length > 0 ? { rolls } : {}), content: renderRollCard({
    title: loc("value"),
    subtitle: domain.name,
    sections: [{ rows: open.flatMap(({ row, index }) => (worth[row.id] === undefined ? [] : [{ name: tractName(row, index), detail: (typed[row.id] ?? null) === null ? die : loc("card.typed"), total: gpText(worth[row.id]) }])) }],
    labels: { total: loc("card.worth") },
    lines: [loc("card.secret"), "RR 338"],
  }) });
});

/**
 * What a surveyor tells: the truth, or a value thrown again and moved off it.
 * @param {number} truth
 * @param {boolean} wrong
 * @returns {Promise<{believed: number, rolls: Roll[]}>}
 */
async function toldValue(truth, wrong) {
  const die = valueDie();
  const roll = wrong && die ? await new Roll(die).evaluate() : null;
  return { believed: wrong ? falseValue(roll?.total ?? truth, truth) : truth, rolls: roll ? [roll] : [] };
}

/**
 * Who surveys the domain: its ruler where they know how (RR 338), else a hireling.
 * @param {DomainActor} domain
 * @returns {string}
 */
function surveyorOf({ system: { rulerUuid } }) {
  const ruler = /** @type {Actor.Stored | null} */ (wholeDoc(rulerUuid));
  return ruler && holdsAbility(ruler, "kw:landsurveying", /land\s*surveying/iu) ? ruler.name : loc("hired");
}

/**
 * One day's survey of one hex (RR 338): the throw against the terrain's target, and what the surveyor makes of it.
 * @param {DomainActor} domain
 * @param {Event} event
 */
const surveyLand = monthSet.command(async (/** @type {DomainActor} */ domain, /** @type {Event} */ event) => {
  const rows = landRows(domain);
  const worthOne = rows.filter((row) => row.landValue !== null && !row.revealed);
  const first = worthOne.find((row) => row.believed === null) ?? worthOne[0];
  if (!first) {
    notifyGuidance("warn", loc(rows.length > 0 ? "noSurvey" : "noTract"));
    return;
  }
  const { terrain } = domain.system.incursions;
  const { ground = null, label = "" } = /** @type {Record<string, {ground?: string | null, label?: string}>} */ (ENCOUNTER_TERRAINS)[terrain] ?? {};
  const target = surveyTarget(ground, tablesNow());
  const surveyor = surveyorOf(domain);
  const made = asksBoard(event) ? await askThrowsUnder({
    title: loc("survey"),
    hint: loc("board.surveyHint"),
    fields: [{ name: "tract", label: loc("board.tract"), kind: "select", value: first.id, options: worthOne.map((row) => ({ value: row.id, label: tractName(row, rows.indexOf(row)) })) }],
    rows: [{ key: SURVEY, name: surveyor, modifier: 0, target, holder: domain, id: SURVEY }],
  }) : { edits: {}, said: {} };
  if (!made) return;
  const { asked, target: needs, changed } = editedThrow({ target }, /** @type {never} */ (made.edits[SURVEY] ?? null), savedChange(domain, SURVEY));
  if (needs === null) {
    notifyGuidance("warn", loc(terrain ? "noTarget" : "noTerrain"));
    return;
  }
  const row = worthOne.find(({ id }) => id === made.said["tract"]) ?? first;
  const { roll, natural, total } = await rollThrow({ asked });
  const auto = autoVerdict(natural, { proficient: true });
  const outcome = surveyOutcome(/** @type {never} */ ({ natural, total, target: needs, misread: figureAt(tablesNow()["landRules"], "survey", "misread"), auto }));
  const { state } = /** @type {{state: string}} */ (outcome);
  const reveals = outcome.reveals === true;
  const truth = row.landValue ?? 0;
  const { believed, rolls } = await toldValue(truth, state === "misread");
  if (reveals) await domain.update(/** @type {never} */ ({ "system.territory": plainRows(domain).map((held) => (held.id === row.id ? { ...held, believed } : held)) }));
  await postToJudges({ rolls: [roll, ...rolls], content: renderRollCard({
    title: loc("survey"),
    subtitle: domain.name,
    sections: [{ rows: [{ name: surveyor, detail: `${tractName(row, rows.indexOf(row))}${label ? `, ${game.i18n.localize(label)}` : ""}, ${needs}+`, total: String(total), outcome: loc(`outcome.${state}`), emphasis: state === "assessed" ? "success" : "neutral" }] }],
    lines: [
      reveals ? loc("card.tells", { gp: gpText(believed), truth: gpText(truth) }) : loc("card.again"),
      changed, naturalDecidedLine({ natural, total, target: needs, success: state === "assessed" }), "RR 338",
    ].flatMap((line) => (typeof line === "string" && line !== "" ? [line] : [])),
  }) });
});

/**
 * A press only the Judge has, over what the sheet's form holds.
 * @param {(domain: DomainActor, event: Event) => unknown} press
 */
const judged = (press) => /** @type {(this: Sheet, event: Event) => Promise<void>} */ (async function claimPress(event) {
  if (!game.user.isGM || !this.isEditable) return;
  await this.submit();
  await press(this.actor, event);
});

/** The presses, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const CLAIM_ACTIONS = {
  landTake: judged(takeLand),
  landValue: rollAction(judged(rollValues)),
  landSurvey: rollAction(judged(surveyLand)),
};
