// @ts-check
/* global game */
/**
 * The list of what waits for a domain's ruler this month, one row to a need with
 * the press that answers it or the page it is answered on; what the domain's
 * morale does; and two of the presses: coin moved between the ruler and
 * the treasury, and the bandits beaten (RR 351).
 */
import { LANG_PREFIX } from "../constants.mjs";
import { figure } from "../domain-logic.mjs";
import { figureAt, moraleSteps, sharedOut } from "../month-logic.mjs";
import { banditsOf, domainMonth, familyRoom, moraleEffectsOf, monthSet, strongholdOf, tablesNow, workedLedger } from "../month.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { mintCoin, sinkCoin, spendableGp } from "../../lib/money.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { postInChatMode, postToJudges } from "../../lib/roll-audience.mjs";
import { renderRollCard } from "../../lib/roll-card.mjs";
import { scaleOf } from "../../lib/scale.mjs";
import * as services from "../../lib/services.mjs";
import { rowsOf } from "../../lib/sheet-rows.mjs";
import { askBoard } from "../../lib/throw-dialog.mjs";
import { escape as esc, makeLoc, numOrNull, wholeDoc } from "../../lib/util.mjs";

/** @typedef {import("../month.mjs").DomainActor} DomainActor */
/** @typedef {{actor: DomainActor, isEditable: boolean, submit: () => Promise<unknown>}} Sheet */
/** @typedef {{action?: string, tab?: string, icon?: string, label: string, tip?: string}} NeedPress */
/** @typedef {Awaited<ReturnType<typeof import("./building-board.mjs").buildingView>>} Projects */
/** @typedef {{key: string, icon: string, name: string, text: string, cite?: string, press: NeedPress | null, warning?: string, work?: {id: string, uuid: string}}} Need `text` says what waits; `work` is the project a row stands for */
/** @typedef {{canEdit: boolean, projects: Projects, leftOut: readonly {key: string, tab: string, name: string, note: string}[]}} Seat */

const RULER_PREFIX = `${LANG_PREFIX}.needs`;
const loc = makeLoc(RULER_PREFIX);
const MONTH_PREFIX = `${LANG_PREFIX}.month`;
const monthLoc = makeLoc(MONTH_PREFIX);
const BUILD_PREFIX = `${LANG_PREFIX}.build`;
const buildLoc = makeLoc(BUILD_PREFIX);

/** @param {number} n */
function signed(n) {
  if (n === 0) return "0";
  return n < 0 ? `−${Math.abs(n)}` : `+${n}`;
}
/** @type {(action: string, icon: string) => NeedPress} */
const press = (action, icon) => ({ action, icon, label: loc(`press.${action}`), tip: loc(`tip.${action}`) });
/** @type {(tab: string) => NeedPress} */
const opens = (tab) => ({ tab, label: makeLoc(LANG_PREFIX)(`sheet.tab.${tab}`) });
/** @type {(key: string, icon: string, text: string, tab: string, cite?: string) => Need} */
const waits = (key, icon, text, tab, cite = "") => ({ key, icon, name: loc(`${key}.name`), text, cite, press: opens(tab) });

/**
 * The land to take, to value or to survey, and the people to bring to it.
 * @param {DomainActor} domain
 * @param {boolean} judge
 * @returns {Need[]}
 */
function landNeeds(domain, judge) {
  const rows = /** @type {{landValue: number | null, believed: number | null, revealed: boolean}[]} */ (rowsOf(domain.system.territory));
  const { hexes, limit, living } = familyRoom(domain);
  const land = (/** @type {string} */ key) => waits("land", "fa-solid fa-map", loc(`land.${key}`), "hexes", "RR 337-338");
  if (hexes === 0) return [land("none")];
  const people = (/** @type {string} */ key) => waits("families", "fa-solid fa-wheat-awn", loc(`families.${key}`), "people", "RR 339-340");
  return [
    ...(judge && rows.some((row) => row.landValue === null) ? [land("unvalued")] : []),
    ...(rows.some((row) => !row.revealed && row.believed === null) ? [land("unsurveyed")] : []),
    ...(living === 0 ? [people("none")] : []),
    ...(limit !== null && living >= limit ? [people("full")] : []),
  ];
}

/**
 * The stronghold where it is worth too little and nobody is building.
 * @param {DomainActor} domain
 * @param {Projects} projects
 * @returns {Need[]}
 */
function strongholdNeeds(domain, projects) {
  const { strongholdGp, minimumGp } = strongholdOf(domain);
  const short = minimumGp !== null && strongholdGp < minimumGp && projects.length === 0;
  return short ? [waits("stronghold", "fa-solid fa-chess-rook", loc("stronghold.short"), "stronghold", "RR 338")] : [];
}

/**
 * A row to a project, with the days it can work or its way into use.
 * @param {Projects} projects
 * @returns {Need[]}
 */
const projectNeeds = (projects) => projects.map(({ id, uuid, name, left, warning, finished, days }) => ({
  key: "project", icon: "fa-solid fa-trowel-bricks", name, text: finished ? buildLoc("finished") : left, warning, work: { id, uuid },
  press: finished
    ? { action: "buildEnter", icon: "fa-solid fa-check", label: buildLoc("enter"), tip: buildLoc("enterTip") }
    : { action: "buildWork", icon: "fa-solid fa-hammer", label: days, tip: buildLoc("workTip") },
}));

/**
 * What the garrison costs where the page asks for more. Troops the domain keeps by name (`domain-troops`) stand in for the ledger's line.
 * @param {DomainActor} domain
 * @returns {Need[]}
 */
function garrisonNeeds(domain) {
  const { expenses, garrisonOwed: owed } = workedLedger(domain);
  const paid = expenses.find((line) => line.key === "garrison")?.total ?? null;
  const wages = figure(/** @type {{wages?: (domain: DomainActor) => number | null} | null} */ (/** @type {unknown} */ (services.get("domain-troops")))?.wages?.(domain));
  const has = wages ?? paid;
  if (has === null || owed === null || has >= owed) return [];
  return [waits("garrison", "fa-solid fa-shield-halved", loc("garrison.short", { have: gpText(has), need: gpText(owed) }), wages === null ? "expenses" : "troops", "RR 341")];
}

/**
 * The bandits a low morale has made, and the monsters come to the domain.
 * @param {DomainActor} domain
 * @param {boolean} judge
 * @returns {Need[]}
 */
function troubleNeeds(domain, judge) {
  const { count, chance } = banditsOf(domain);
  const { month: { challenger }, encounters } = domain.system;
  const rises = challenger ? loc("bandits.challenger") : loc("bandits.chance", { chance: String(chance) });
  const bandits = count > 0 || challenger ? [{ ...waits("bandits", "fa-solid fa-mask", [loc("bandits.count", { n: gpText(count) }), judge ? rises : ""].filter(Boolean).join(" "), "morale", "RR 350-351"), ...(judge ? { press: press("banditsBeaten", "fa-solid fa-hand-fist") } : {}) }] : [];
  const low = domainMonth(domain).before < 0 && bandits.length === 0;
  return [
    ...(low ? [waits("morale", "fa-solid fa-face-frown", loc("morale.low", { level: moraleEffectsOf(domain).level }), "morale", "RR 350-351")] : []),
    ...bandits,
    ...(judge && encounters.length > 0 ? [waits("monsters", "fa-solid fa-dragon", loc("monsters.groups", { n: String(encounters.length) }), "monsters", "JJ 101-105")] : []),
  ];
}

/**
 * What waits for a domain's ruler, in the order a ruler meets it: only what is
 * not yet as it should be, so a domain in order has an empty list.
 * @param {DomainActor} domain
 * @param {Seat} seat
 * @returns {Need[]}
 */
export function needsOf(domain, { canEdit, projects, leftOut }) {
  const judge = game.user.isGM && canEdit;
  const debt = (domain.system.treasuryGp ?? 0) < 0 ? [{ ...waits("treasury", "fa-solid fa-coins", loc("treasury.debt"), "past"), press: canEdit ? press("treasuryMove", "fa-solid fa-right-left") : null }] : [];
  return [
    ...landNeeds(domain, judge),
    ...strongholdNeeds(domain, projects),
    ...projectNeeds(projects),
    ...garrisonNeeds(domain),
    ...troubleNeeds(domain, judge),
    ...debt,
    ...(familyRoom(domain).living > 0 ? leftOut : []).map(({ key, tab, name, note }) => ({ key: `leftOut-${key}`, icon: "fa-solid fa-circle-half-stroke", name, text: note, press: opens(tab) })),
  ];
}

/**
 * What the Morale page draws: the levels with the domain's own marked, and what that level does. No scale where the levels are not imported.
 * @param {DomainActor} domain
 */
export function moraleView(domain) {
  const { base, before, drift, baseParts } = domainMonth(domain);
  const typed = domain.system.morale.base !== null;
  const does = moraleEffectsOf(domain);
  const steps = moraleSteps(tablesNow());
  const effect = (/** @type {string} */ key, /** @type {string} */ value) => ({ name: loc(`morale.${key}`), value });
  return {
    scale: steps.length > 0 ? scaleOf({ label: loc("morale.name"), steps: steps.map(({ score, level }) => ({ value: score, label: level.charAt(0).toUpperCase() + level.slice(1), mark: signed(score) })), on: before }) : null,
    cite: "RR 347-351",
    base: signed(base),
    now: signed(before),
    moved: drift === 0 ? "" : loc("morale.moved", { by: signed(drift) }),
    parts: typed ? [{ name: loc("morale.typed"), value: signed(base) }] : baseParts.map(({ key, value }) => ({ name: monthLoc(`part.${key}`), value: signed(value) })),
    effects: [
      effect("revenue", `−${Math.round(does.share * 100)}%`),
      effect("bandits", `${Math.round(does.share * 100)}%`),
      effect("mayLevy", loc(does.mayLevy ? "morale.yes" : "morale.no")),
      ...(does.mayLevy ? [effect("levy", signed(does.levyMorale))] : []),
      effect("recruit", signed(does.recruit)),
      effect("vassal", signed(does.vassal)),
      effect("spies", signed(does.spies)),
    ],
  };
}

/* ------------------------- the treasury ------------------------- */

/** @typedef {{gp: number, way: "in" | "out"}} Moved */

/**
 * Move coin between the ruler's purse and the treasury, and say so.
 * @param {DomainActor} domain
 */
async function moveCoin(domain) {
  const ruler = /** @type {Actor.Stored | null} */ (wholeDoc(domain.system.rulerUuid));
  if (!ruler?.isOwner) {
    notifyGuidance("warn", loc("coin.noRuler"));
    return;
  }
  const held = spendableGp(/** @type {never} */ (ruler));
  const asked = /** @type {Moved | null} */ (await askBoard({
    title: loc("coin.title", { name: domain.name }),
    content: `<p class="hint">${esc(loc("coin.hint", { ruler: ruler.name, purse: gpText(held), treasury: gpText(domain.system.treasuryGp ?? 0) }))}</p>
      <div class="form-group"><label for="coin-gp">${esc(loc("coin.gp"))}</label><input type="number" id="coin-gp" name="gp" min="0" step="any" value=""></div>
      <div class="form-group"><label for="coin-way">${esc(loc("coin.way"))}</label><select id="coin-way" name="way"><option value="in">${esc(loc("coin.in"))}</option><option value="out">${esc(loc("coin.out"))}</option></select></div>`,
    read: (valueOf) => /** @type {Moved} */ ({ gp: Math.max(0, numOrNull(valueOf("gp")) ?? 0), way: valueOf("way") === "out" ? "out" : "in" }),
    once: { icon: "fa-solid fa-right-left", label: loc("coin.once") },
  }));
  if (!asked || asked.gp === 0) return;
  const { gp, way } = asked;
  const before = domain.system.treasuryGp ?? 0;
  if (way === "out" && gp > before) {
    notifyGuidance("warn", loc("coin.short", { gp: gpText(before) }));
    return;
  }
  if (way === "in" && !(await sinkCoin(/** @type {never} */ (ruler), gp)).ok) {
    notifyGuidance("warn", loc("coin.purseShort", { name: ruler.name, gp: gpText(held) }));
    return;
  }
  const after = before + (way === "in" ? gp : 0 - gp);
  await domain.update(/** @type {never} */ ({ "system.treasuryGp": after }));
  if (way === "out") await mintCoin(/** @type {never} */ (ruler), gp);
  await postInChatMode(/** @type {never} */ ({ content: renderRollCard({
    title: loc("treasury.name"), subtitle: domain.name,
    sections: [{ rows: [{ name: loc(way === "in" ? "coin.wentIn" : "coin.cameOut", { name: ruler.name }), detail: loc("coin.before", { gp: gpText(before) }), total: gpText(gp), outcome: loc("coin.now", { gp: gpText(after) }) }] }],
    labels: { total: loc("coin.gp") },
  }) }));
}

/* ------------------------- the bandits ------------------------- */

/**
 * Record the bandits beaten (RR 351): the dead leave the domain's families, the rest go home, and its morale rises.
 * @param {DomainActor} domain
 */
const beatBandits = monthSet.command(async (/** @type {DomainActor} */ domain) => {
  const { count } = banditsOf(domain);
  const { before, drift } = domainMonth(domain);
  const worked = figureAt(tablesNow()["landRules"], "bandits", "beaten");
  const field = (/** @type {string} */ key, /** @type {number | string} */ value, /** @type {string} */ limits) =>
    `<div class="form-group"><label for="bandits-${key}">${esc(loc(`beaten.${key}`))}</label><input type="number" id="bandits-${key}" name="${key}" step="1"${limits} value="${value}"><p class="hint">${esc(loc(`beaten.${key}Tip`))}</p></div>`;
  const asked = /** @type {{killed: number, rise: number} | null} */ (await askBoard({
    title: loc("beaten.title", { name: domain.name }),
    content: `<p class="hint">${esc(loc("beaten.hint", { n: gpText(count) }))}</p>${field("killed", "", ` min="0" max="${count}"`)}${field("morale", worked ?? "", "")}`,
    read: (valueOf) => ({ killed: Math.min(count, Math.max(0, Math.floor(numOrNull(valueOf("killed")) ?? 0))), rise: Math.trunc(numOrNull(valueOf("morale")) ?? 0) }),
    once: { icon: "fa-solid fa-hand-fist", label: loc("beaten.once") },
  }));
  if (!asked) return;
  const { killed, rise } = asked;
  const { territory } = /** @type {import("../month.mjs").DomainSystem} */ (/** @type {unknown} */ (domain.system.toObject()));
  const shares = sharedOut(0 - killed, territory.map((row) => row.families));
  const after = before + rise;
  await domain.update(/** @type {never} */ ({
    "system.territory": territory.map((row, i) => ({ ...row, families: shares[i] ?? row.families })),
    "system.morale.current": after - drift,
    "system.month.challenger": false,
  }));
  const left = banditsOf(domain).count;
  await postToJudges({ content: renderRollCard({
    title: loc("beaten.card"), subtitle: domain.name,
    sections: [{ rows: [
      { name: loc("beaten.killed"), detail: loc("beaten.of", { n: gpText(count) }), total: gpText(killed), outcome: loc("beaten.families", { n: gpText(shares.reduce((a, b) => a + b, 0)) }) },
      { name: loc("morale.name"), detail: loc("beaten.from", { n: signed(before) }), total: signed(rise), outcome: loc("beaten.to", { n: signed(after) }) },
    ] }],
    lines: [left > 0 ? loc("beaten.left", { n: gpText(left) }) : "", "RR 351"].filter(Boolean),
  }) });
});

/** The list's own presses, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const RULER_ACTIONS = {
  /** @this {Sheet} */
  async treasuryMove() {
    if (!this.isEditable) return;
    await this.submit();
    await moveCoin(this.actor);
  },
  /** @this {Sheet} */
  async banditsBeaten() {
    if (!game.user.isGM || !this.isEditable) return;
    await this.submit();
    await beatBandits(this.actor);
  },
};
