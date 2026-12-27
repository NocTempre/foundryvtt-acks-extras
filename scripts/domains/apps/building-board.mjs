// @ts-check
/* global game */
/**
 * What a domain has building, from its own sheet: the projects its places keep
 * (`site.mjs`), the press that begins a stronghold of the worth the land still
 * needs (RR 338) and the one that begins improving a tract (RR 341). Each
 * begins a project on a place the domain holds, whose Construction tab has all of its fields.
 */
import { LANG_PREFIX } from "../constants.mjs";
import { foundPlace } from "../domains.mjs";
import { improvementOf } from "../land-logic.mjs";
import { monthSet, strongholdOf, tablesNow } from "../month.mjs";
import { daysSince, freshWork, nameOf, siteSet, siteTables, warningsOf, workedToday, writeWorks } from "../site.mjs";
import { daysLeft, laborOf, supervisionOf } from "../site-logic.mjs";
import { pressEnter, pressWork } from "../site-tab.mjs";
import { tractName } from "./claim-board.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { rowsOf } from "../../lib/sheet-rows.mjs";
import { askBoard, rollAction } from "../../lib/throw-dialog.mjs";
import { escape as esc, makeLoc, numOrNull, wholeDoc } from "../../lib/util.mjs";
import { calendarDay } from "../../lib/world-time.mjs";

/** @typedef {import("../month.mjs").DomainActor} DomainActor */
/** @typedef {import("../month.mjs").DomainSystem["territory"][number] & {id: string}} LandRow */
/** @typedef {import("../site-logic.mjs").Work} Work */
/** @typedef {import("../site.mjs").SitePlace} SitePlace */
/** @typedef {{actor: DomainActor, submit: () => Promise<unknown>}} Sheet */

const BUILD_PREFIX = `${LANG_PREFIX}.build`;
const loc = makeLoc(BUILD_PREFIX);

/** The picture a stronghold's place is made with: core's castle. */
const PLACE_IMG = "icons/svg/castle.svg";

/**
 * The places the domain holds that this seat may write, its strongholds first.
 * @param {DomainActor} domain
 * @returns {SitePlace[]}
 */
function placesOf(domain) {
  const rows = /** @type {import("../month.mjs").HoldingRow[]} */ (rowsOf(domain.system.holdings)).toSorted((a, b) => Number(b.role === "stronghold") - Number(a.role === "stronghold"));
  return rows.flatMap((row) => {
    const place = /** @type {SitePlace | null} */ (row.uuid ? wholeDoc(row.uuid) : null);
    return place?.isOwner && Array.isArray(place.system.works) ? [place] : [];
  });
}

/** What the press that works a project says: the days it would work, or that it asks for them. */
function daysText(/** @type {Work} */ work) {
  if (workedToday(work)) return loc("setDays");
  const days = daysSince(work);
  return days === 1 ? loc("workOne") : loc("work", { n: String(days) });
}

/**
 * The domain's projects as its sheet lists them.
 * @param {DomainActor} domain
 */
export async function buildingView(domain) {
  await siteSet.load();
  const tables = siteTables();
  return placesOf(domain).flatMap((place) => place.system.works.map((work) => {
    const labor = laborOf(work, tables);
    const finished = labor !== null && labor > 0 && work.done >= labor;
    const left = finished ? null : daysLeft(work, tables);
    return {
      id: work.id,
      kind: work.kind,
      uuid: place.uuid,
      place: place.name,
      name: nameOf(work),
      left: left === null ? "" : loc("left", { n: gpText(left) }),
      days: daysText(work),
      warning: finished ? "" : warningsOf(work, tables).join(" "),
      finished,
    };
  }));
}

/** @typedef {{name: string, cost: number, workers: number, engineers: number, tract: string}} Begun What a board answers. */

/**
 * The board that begins a project: its name, its cost and who works on it. The
 * workers open on the page's full crowd and the engineers on as many as the cost needs.
 * @param {{title: string, hint: string, name: string, cost: number | null, tracts?: LandRow[]}} opened
 * @returns {Promise<Begun | null>}
 */
function askBegin({ title, hint, name, cost, tracts = [] }) {
  const tables = siteTables();
  const { fullHeads } = tables.figures;
  const { rate, wage } = tables.wages.typical ?? { rate: null, wage: null };
  const engineers = supervisionOf(/** @type {Work} */ ({ cost, engineers: 0, siegeEngineers: 0 }), tables)?.needed ?? "";
  const field = (/** @type {string} */ key, /** @type {string} */ type, /** @type {string | number} */ value, /** @type {string} */ tip) =>
    `<div class="form-group"><label for="build-${key}">${esc(loc(`board.${key}`))}</label><input type="${type}" id="build-${key}" name="${key}"${type === "number" ? ' min="0" step="1"' : ""} value="${esc(String(value))}">${tip ? `<p class="hint">${esc(tip)}</p>` : ""}</div>`;
  const pay = rate !== null && wage !== null ? loc("board.workersTip", { builds: gpText(rate), paid: gpText(wage) }) : "";
  const tract = tracts.length > 0 ? `<div class="form-group"><label for="build-tract">${esc(loc("board.tract"))}</label><select id="build-tract" name="tract">${tracts.map((row, i) => `<option value="${esc(row.id)}">${esc(tractName(/** @type {never} */ (row), i))}</option>`).join("")}</select></div>` : "";
  return askBoard({
    title,
    content: `<p class="hint">${esc(hint)}</p>${tract}${field("name", "text", name, "")}${field("cost", "number", cost ?? "", loc("board.costTip"))}${field("workers", "number", typeof fullHeads === "number" ? fullHeads : "", pay)}${field("engineers", "number", engineers, loc("board.engineersTip"))}`,
    read: (valueOf) => {
      const count = (/** @type {string} */ key) => Math.max(0, Math.floor(numOrNull(valueOf(key)) ?? 0));
      return { name: (valueOf("name") ?? "").trim() || name, cost: count("cost"), workers: count("workers"), engineers: count("engineers"), tract: valueOf("tract") ?? "" };
    },
    once: { icon: "fa-solid fa-trowel-bricks", label: loc("board.once") },
  });
}

/**
 * Put a new project on the domain's stronghold, on another place of its own, or on one made for it.
 * @param {DomainActor} domain
 * @param {Begun} begun
 * @param {"structure" | "land"} kind
 */
async function begin(domain, { name, cost, workers, engineers, tract }, kind) {
  let [place = null] = placesOf(domain);
  if (!place) {
    const made = await foundPlace(/** @type {never} */ (domain), { name: loc("placeName", { name: domain.name }), role: "stronghold", img: PLACE_IMG });
    place = /** @type {SitePlace | null} */ (/** @type {unknown} */ (made.ok ? made.place ?? null : null));
  }
  if (!place) {
    notifyGuidance("warn", loc("noPlace"));
    return;
  }
  await writeWorks(place, (all) => [{ ...freshWork(), kind, name, cost, engineers, design: tract, lastAt: calendarDay(), crew: [{ worker: "typical", count: workers }] }, ...all]);
  notifyGuidance("info", loc("begun", { name, place: place.name }));
}

const beginStronghold = monthSet.command(async (/** @type {DomainActor} */ domain) => {
  await siteSet.load();
  const { strongholdGp, minimumGp } = strongholdOf(domain);
  const short = minimumGp === null ? null : Math.max(0, minimumGp - strongholdGp);
  const hint = minimumGp === null ? loc("strongholdBlank") : loc("strongholdHint", { worth: gpText(strongholdGp), least: gpText(minimumGp) });
  const begun = await askBegin({ title: loc("stronghold"), hint, name: loc("strongholdName"), cost: short === 0 ? null : short });
  if (begun) await begin(domain, begun, "structure");
});

const beginImproving = monthSet.command(async (/** @type {DomainActor} */ domain) => {
  await siteSet.load();
  const tables = tablesNow();
  const rows = /** @type {LandRow[]} */ (rowsOf(domain.system.territory));
  const open = rows.filter((row) => (improvementOf(row, tables)?.left ?? 1) > 0);
  if (open.length === 0) {
    notifyGuidance("warn", loc(rows.length > 0 ? "noMore" : "noTract"));
    return;
  }
  const cost = improvementOf(/** @type {LandRow} */ (open[0]), tables)?.costGp ?? null;
  const begun = await askBegin({ title: loc("improve"), hint: loc("improveHint"), name: loc("improveName"), cost, tracts: open });
  if (begun) await begin(domain, begun, "land");
});

/**
 * A press on one project of a listed place.
 * @param {(place: SitePlace, work: Work, event: Event) => unknown} press
 */
const onProject = (press) => async (/** @type {Event} */ event, /** @type {HTMLElement} */ target) => {
  const { uuid = "", workId } = /** @type {HTMLElement | null} */ (target.closest("[data-work-id]"))?.dataset ?? {};
  const place = /** @type {SitePlace | null} */ (wholeDoc(uuid));
  const work = place?.isOwner ? place.system.works.find(({ id }) => id === workId) : null;
  if (place && work) await press(place, work, event);
};

/** The building presses, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const BUILDING_ACTIONS = {
  /** @this {Sheet} */
  async buildStronghold() {
    if (!game.user.can("ACTOR_CREATE") && placesOf(this.actor).length === 0) return;
    await this.submit();
    await beginStronghold(this.actor);
  },
  /** @this {Sheet} */
  async buildLand() {
    await this.submit();
    await beginImproving(this.actor);
  },
  buildWork: rollAction(onProject((place, work, event) => pressWork(place, work, event, workedToday(work)))),
  buildEnter: onProject((place, work) => pressEnter(place, work)),
};
