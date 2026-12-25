// @ts-check
/**
 * The Construction tab of a place, shown to a seat that owns it: a card for
 * each project, the press that works on it and the presses of its upkeep, its
 * mud and its finish (`site.mjs`). A click works the days gone by since the
 * last; a right click opens the days and the figures first. A field writes by
 * its own listener and stops the event there, so the sheet's form never sees it.
 */
import { confirmDelete } from "../lib/confirm-delete.mjs";
import { tractName } from "./apps/claim-board.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { askBoard, asksBoard, rollAction } from "../lib/throw-dialog.mjs";
import { escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";
import { SITE_PREFIX, daysSince, enterStructure, freshWork, holdersOf, keepUp, nameOf, pourMud, siteSet, siteTables, warningsOf, workOn, workerName, writeWork, writeWorks } from "./site.mjs";
import { ENGINE_TYPES, MUD_WAYS, SITE_KINDS, WORKERS, costOf, crewOf, dayOf, daysLeft, designOf, isCrude, laborOf } from "./site-logic.mjs";

/** @typedef {import("./site-logic.mjs").CrewRow} CrewRow */
/** @typedef {import("./site-logic.mjs").Said} Said */
/** @typedef {import("./site-logic.mjs").SiteTables} SiteTables */
/** @typedef {import("./site-logic.mjs").Work} Work */
/** @typedef {import("./site.mjs").SitePlace} SitePlace */
/** @typedef {{actor: SitePlace, element: HTMLElement}} Sheet */
/** @typedef {HTMLInputElement | HTMLSelectElement} Box */

const loc = makeLoc(SITE_PREFIX);

/** The fields that hold a figure of what is built, and those of the magic; each with its hint. */
const DESIGN = Object.freeze(/** @type {const} */ (["cost", "shp", "haul", "bought", "scavenged", "volume", "times", "floor", "perimeter"]));
const MAGIC = Object.freeze(/** @type {const} */ (["mudDays", "walls", "casts"]));
/** Figures counted from nought, which a cleared field goes back to. */
const COUNTED = new Set(["bought", "scavenged", "engineers", "siegeEngineers", "walls", "casts", "done", "spent", "worn"]);
/** Figures of whole things. */
const WHOLE = new Set(["engineers", "siegeEngineers", "crewMost", "mudDays", "walls", "casts", "worn"]);

/* ------------------------- what the tab draws ------------------------- */

const shown = (/** @type {number | null | undefined} */ figure) => (figure === null || figure === undefined ? "—" : gpText(figure));

/**
 * One figure's field: a count at nought reads as blank.
 * @param {Work} work
 * @param {typeof DESIGN[number] | typeof MAGIC[number] | "engineers" | "siegeEngineers" | "crewMost" | "done" | "spent" | "worn" | "rate" | "wages"} key
 * @param {number | null} [worked] what a blank stands for
 */
const field = (work, key, worked) => ({ key, value: COUNTED.has(key) && work[key] === 0 ? "" : work[key] ?? "", placeholder: COUNTED.has(key) ? "0" : shown(worked), step: WHOLE.has(key) ? "1" : "any", label: loc(`field.${key}`), tip: loc(`tip.${key}`) });

const picks = (/** @type {readonly string[]} */ values, /** @type {string} */ chosen, /** @type {(value: string) => string} */ label) => values.map((value) => ({ value, label: label(value), selected: value === chosen }));
const said = (/** @type {string[]} */ ...parts) => parts.filter(Boolean).join(" ");

/**
 * What is built: its lists, its figures and what they come to.
 * @param {Work} work
 * @param {SiteTables} tables
 */
function shapeOf(work, tables) {
  const { materials, complexities, figures: { faceGp } } = tables;
  const design = designOf(work, tables);
  const worked = { cost: design.cost, shp: design.shp, times: complexities.find(({ name }) => name === work.design)?.times };
  const cost = costOf(work, tables);
  return {
    kinds: picks(SITE_KINDS, work.kind, (kind) => loc(`kind.${kind}`)),
    engines: work.kind === "engine" ? picks(ENGINE_TYPES, work.engine, (type) => loc(`engine.${type}`)) : [],
    materials: materials.map((row) => ({ value: row.material, label: row.name, selected: row.material === work.material })),
    // A material or a shape picked before the page was taken away is still listed.
    keptMaterial: materials.some((row) => row.material === work.material) ? "" : work.material,
    designs: complexities.map(({ name }) => ({ value: name, label: name, selected: name === work.design })),
    keptDesign: complexities.some(({ name }) => name === work.design) ? "" : work.design,
    curved: work.curved,
    figures: DESIGN.map((key) => field(work, key, worked[/** @type {keyof typeof worked} */ (key)])),
    reckoned: said(
      design.units === null ? "" : loc("reckoned.units", { n: gpText(design.units) }),
      design.lbs === null ? "" : loc("reckoned.lbs", { n: gpText(design.lbs) }),
      cost !== null && typeof faceGp === "number" && ["structure", "wall"].includes(work.kind) ? loc("reckoned.face", { n: gpText(Math.ceil(cost / faceGp)) }) : "",
    ),
  };
}

/** The rows of a project's workers. */
const crewRows = (/** @type {Work} */ work, /** @type {SiteTables} */ tables) => crewOf(work, tables).map((row, at) => ({
  at,
  workers: picks(WORKERS, row.worker, (worker) => workerName(/** @type {typeof WORKERS[number]} */ (worker))),
  count: row.count || "",
  load: row.load ?? "",
  rate: row.rate ?? "",
  ratePage: shown(row.page.rate === null ? null : row.page.rate * row.might),
  wage: row.wage ?? "",
  wagePage: shown(row.page.wage),
  builds: gpText(row.builds),
}));

/**
 * A project's card.
 * @param {SitePlace} place
 * @param {Work} work
 * @param {SiteTables} tables
 */
function cardOf(place, work, tables) {
  const labor = laborOf(work, tables);
  const day = dayOf(work, tables);
  const finished = labor !== null && labor > 0 && work.done >= labor;
  const days = finished ? null : daysLeft(work, tables);
  const crude = isCrude(work);
  return {
    id: work.id,
    name: work.name,
    title: nameOf(work),
    ...shapeOf(work, tables),
    // Work on the land names the row of its domain's territory it improves.
    ...(work.kind === "land" ? { designs: (holdersOf(place)[0]?.system.territory ?? []).map((row, i) => ({ value: row.id, label: tractName(row, i), selected: row.id === work.design })), keptDesign: "" } : {}),
    crew: crewRows(work, tables),
    overseers: [field(work, "engineers"), field(work, "siegeEngineers"), ...(work.kind === "vessel" ? [field(work, "crewMost")] : [])],
    muds: picks(["", ...MUD_WAYS], work.mud, (way) => loc(`mud.${way || "none"}`)),
    magic: MAGIC.filter((key) => key !== "casts" || work.kind === "earthwork").map((key) => field(work, key)),
    kept: [field(work, "done"), field(work, "spent"), field(work, "rate", day.hands + day.mud + day.magic), field(work, "wages", day.paid), ...(crude ? [field(work, "worn")] : [])],
    progress: labor === null ? loc("noCost") : said(loc("progress", { done: gpText(work.done), labor: gpText(labor) }), finished ? loc("card.finished") : "", days === null ? "" : loc("daysLeft", { n: gpText(days) })),
    warnings: finished ? [] : warningsOf(work, tables),
    finished,
    crude,
    enters: finished && ["structure", "wall", "land"].includes(work.kind) && holdersOf(place).length > 0,
  };
}

/**
 * Fill the sheet's context for the tab, once its tables have been asked for.
 * @param {Sheet} sheet
 * @param {Record<string, unknown>} context
 */
export async function prepareSites({ actor }, context) {
  if (!actor.isOwner) return;
  await siteSet.load();
  const tables = siteTables();
  context["sites"] = { blank: tables.materials.length > 0 ? "" : loc("blank"), rows: actor.system.works.map((work) => cardOf(actor, work, tables)) };
}

/**
 * How many projects are listed, for the tab's own label.
 * @param {Record<string, unknown>} context
 */
export const siteCount = (context) => /** @type {{rows: unknown[]} | undefined} */ (context["sites"])?.rows.length;

/* ------------------------- its fields ------------------------- */

const idOf = (/** @type {HTMLElement} */ control) => /** @type {HTMLElement | null} */ (control.closest("[data-work-id]"))?.dataset["workId"] ?? "";

/** A cleared count is nought; another cleared figure is blank. */
const figureOf = (/** @type {Box} */ box) => numOrNull(box.value) ?? (COUNTED.has(box.dataset["workField"] ?? "") ? 0 : null);
const textOf = (/** @type {Box} */ box) => (box.type === "checkbox" ? /** @type {HTMLInputElement} */ (box).checked : box.value.trim());

/**
 * Write what a field of a project, or of a row of its crew, holds.
 * @param {SitePlace} place
 * @param {Box} box
 */
async function keep(place, box) {
  const { workField = "", workCrew } = box.dataset;
  const value = box.type === "number" ? figureOf(box) : textOf(box);
  await writeWork(place, idOf(box), ({ crew }) => (workCrew === undefined ? { [workField]: value } : { crew: crew.map((row, i) => (i === Number(workCrew) ? { ...row, [workField]: workField === "count" ? value ?? 0 : value } : row)) }));
}

/**
 * Wire the tab's fields.
 * @param {Sheet} sheet
 */
export function bindSites({ actor, element }) {
  for (const box of /** @type {NodeListOf<Box>} */ (element.querySelectorAll("[data-work-field]"))) {
    box.addEventListener("change", (event) => {
      event.stopPropagation();
      keep(actor, box).catch(console.error);
    });
  }
}

/* ------------------------- the presses ------------------------- */

/**
 * One figure of a board.
 * @param {string} key
 * @param {{value: number | null, worked?: number | null, step?: string}} figure `worked` is what a blank stands for
 */
const boardField = (key, { value, worked, step = "any" }) => `<div class="form-group"><label for="site-${key}">${esc(loc(`board.${key}`))}</label>
  <input type="number" id="site-${key}" name="${key}" min="0" step="${step}" value="${value ?? ""}" placeholder="${shown(worked)}"><p class="hint">${esc(loc(`board.${key}Tip`))}</p></div>`;

/**
 * The board of some days of work.
 * @param {SitePlace} place
 * @param {Work} work
 * @returns {Promise<Said | null>} null when nobody is to work
 */
function askDays(place, work) {
  const day = dayOf(work, siteTables());
  return askBoard({
    title: loc("board.work", { name: nameOf(work) }),
    content: boardField("days", { value: daysSince(work), step: "1" }) + boardField("rate", { value: work.rate, worked: day.hands + day.mud + day.magic }) + boardField("wages", { value: work.wages, worked: day.paid }),
    read: (typed) => ({ days: Math.max(0, numOrNull(typed("days")) ?? 0), rate: numOrNull(typed("rate")), wages: numOrNull(typed("wages")) }),
    save: async ({ rate, wages }) => {
      await writeWork(place, work.id, () => ({ rate, wages }));
    },
    once: { icon: "fa-solid fa-hammer", label: loc("work") },
  });
}

export const pressWork = siteSet.command(async (/** @type {SitePlace} */ place, /** @type {Work} */ work, /** @type {Event} */ event, ask = false) => {
  const answer = ask || asksBoard(event) ? await askDays(place, work) : { days: daysSince(work), rate: work.rate, wages: work.wages };
  const why = answer ? await workOn(place, work, answer) : "";
  if (why) notifyGuidance("warn", loc(`stop.${why}`));
});

/**
 * The board of some days of upkeep.
 * @param {Work} work
 * @returns {Promise<{days: number, wet: number} | null>} null when nothing is to be kept up
 */
const askKeep = (work) => askBoard({
  title: loc("board.keep", { name: nameOf(work) }),
  content: boardField("days", { value: daysSince(work), step: "1" }) + boardField("wet", { value: 0, step: "1" }),
  read: (typed) => ({ days: Math.max(0, numOrNull(typed("days")) ?? 0), wet: Math.max(0, numOrNull(typed("wet")) ?? 0) }),
  once: { icon: "fa-solid fa-trowel", label: loc("keep") },
});

/**
 * The board of how long mud lasts.
 * @param {Work} work
 * @returns {Promise<{days: number | null} | null>} null when none is to be poured
 */
const askMud = (work) => askBoard({
  title: loc("board.mud", { name: nameOf(work) }),
  content: boardField("mudDays", { value: null, step: "1" }),
  read: (typed) => ({ days: numOrNull(typed("mudDays")) }),
});

const pressKeep = siteSet.command(async (/** @type {SitePlace} */ place, /** @type {Work} */ work, /** @type {Event} */ event) => {
  const answer = asksBoard(event) ? await askKeep(work) : { days: daysSince(work), wet: 0 };
  if (answer && (await keepUp(place, work, answer))) notifyGuidance("warn", loc("stop.volume"));
});

const pressMud = siteSet.command(async (/** @type {SitePlace} */ place, /** @type {Work} */ work, /** @type {Event} */ event) => {
  const answer = asksBoard(event) ? await askMud(work) : { days: null };
  if (answer && (await pourMud(place, work, answer.days))) notifyGuidance("warn", loc("stop.blank"));
});

export const pressEnter = siteSet.command(async (/** @type {SitePlace} */ place, /** @type {Work} */ work) => {
  const domain = await enterStructure(place, work);
  if (!domain) return;
  // A project entered is done with, so it is not entered twice.
  await writeWorks(place, (all) => all.filter(({ id }) => id !== work.id));
  notifyGuidance("info", loc("entered", { name: nameOf(work), domain: domain.name }));
});

/**
 * What is being typed is kept before a press reads the place.
 * @param {Sheet} sheet
 */
async function settle({ actor, element }) {
  const typing = /** @type {Box | null} */ (element.querySelector("[data-work-field]:focus"));
  if (typing) await keep(actor, typing);
}

/**
 * A press on one project.
 * @param {(place: SitePlace, work: Work, event: Event, target: HTMLElement) => unknown} press
 * @returns {(this: Sheet, event: Event, target: HTMLElement) => Promise<void>}
 */
const onWork = (press) => async function pressed(event, target) {
  if (!this.actor.isOwner) return;
  const id = idOf(target);
  await settle(this);
  const work = this.actor.system.works.find((held) => held.id === id);
  if (work) await press(this.actor, work, event, target);
};

/** The tab's presses, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const SITE_ACTIONS = {
  /** @this {Sheet} */
  async workAdd() {
    if (!this.actor.isOwner) return;
    await settle(this);
    await writeWorks(this.actor, (all) => [freshWork(), ...all]);
  },
  workDays: rollAction(onWork(pressWork)),
  workKeep: rollAction(onWork(pressKeep)),
  workMud: rollAction(onWork(pressMud)),
  workEnter: onWork(pressEnter),
  workCrewAdd: onWork((place, work) => writeWork(place, work.id, ({ crew }) => ({ crew: [...crew, /** @type {CrewRow} */ ({ worker: WORKERS[1], count: 0, load: null, rate: null, wage: null })] }))),
  workCrewRemove: onWork((place, work, _event, target) => writeWork(place, work.id, ({ crew }) => ({ crew: crew.filter((_row, i) => i !== Number(target.dataset["workCrew"])) }))),
  workDelete: onWork(async (place, work) => {
    if (await confirmDelete({ text: loc("remove", { name: nameOf(work) }) })) await writeWorks(place, (all) => all.filter(({ id }) => id !== work.id));
  }),
};
