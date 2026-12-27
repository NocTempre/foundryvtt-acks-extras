// @ts-check
/**
 * What the Research tab draws over a project's common figures: the warnings
 * its researcher earns, the caster level box, the Pay button, the socket of the spell a new
 * one replaces, and a study's own words in place of the gold a craft counts.
 * Pure: it dresses the view `panelModel` built.
 */
import { socketView } from "../lib/document-socket.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { materialOwed } from "./research-costs.mjs";
import { isCreatureKind } from "./research-creature.mjs";
import { needsSubject } from "./research-kinds.mjs";
import { levelShort, workingLevel } from "./research-needs.mjs";
import { fillsRepertoire, isStudy, STUDY, treatisePast } from "./research-study.mjs";

/**
 * @typedef {{id: string, kind: string, level: number | null, casterLevel: number | null, researcher: string, assistants: string[], replaces: string, room?: string, subject: {uuid: string, name: string, img?: string}, credited: {amount: number | null}[], costs: {material: number | null, research: number | null}, paid: {material: number | null}}} Project
 * @typedef {(key: string, data?: Record<string, unknown>) => string} Localize
 * @typedef {{tone: string, glyph: string, text: string, tip: string, aria: string}} Chip
 * @typedef {{used: number, max: number}} Places
 * @typedef {{
 *   levelOf: (uuid: string, project: unknown) => number | null,
 *   eligibleLevelOf?: (project: Project) => number | null,
 *   itemKindOf?: (uuid: string) => string,
 *   placesOf?: (project: Project) => Places | null,
 *   castsTo?: (project: Project) => number | null,
 *   prays?: (project: Project) => boolean,
 *   born?: (project: Project) => boolean,
 *   alignmentOf?: (uuid: string) => string,
 *   replaceable?: (project: Project) => unknown[],
 *   orderBars?: (project: Project) => string,
 *   treatiseOf?: (project: Project) => {subject: string, rank: number, own: number} | null,
 * }} Reads what the tab reads of the researcher: the caster level that may do the work, a repertoire's places at the project's level, the highest spell level cast, whether the repertoire comes by prayer alone, the alignment, the spells a new one may replace and how a treatise stands to its reader
 * @typedef {{can: boolean, verdicts: Chip[], formula: {tip: string} | null, researcher: {name: string, rate: {text: string, tone: string, tip: string}}, costs: {key: string, label: string, inputLabel: string, tip: string}[], paid: object | null, progress: {label: string, tip: string}, pace: {options: {value: string, checked: boolean, tip: string}[]}, addPower: {show: boolean}, addChoices: unknown[], bucket: object | null, throw: {tip: string}, finish: {tip: string, live: boolean, why: string}}} View
 * @typedef {View & {study?: boolean, glyph: string, throwLabel: string, throw: {text: string}, progress: {text: string}, day: {credited: number, due: number | null, tip: string}, postedList: object}} Paged
 */

/** What a project's replaced-spell socket is keyed by, before the project's id. */
export const REPLACES_KEY = "replaces-";

/** What a project's subject socket is keyed by, before the project's id. */
export const SUBJECT_KEY = "subject-";

/** The words of an empty subject socket, by the kind of project. */
export const subjectDrop = (/** @type {string} */ kind) => `refused.drop.${isCreatureKind(kind) ? "creature" : "subject"}`;

/**
 * A project's subject: its socket, and the name of a new thing where the kind makes one and the socket is empty.
 * @param {Project} project
 * @param {boolean} editable
 * @param {Localize} loc
 */
function subjectView({ id, kind, subject: { uuid, name, img = "" } }, editable, loc) {
  const words = uuid === "" && name !== "" && (needsSubject(kind) || !editable);
  return {
    socket: socketView({ key: `${SUBJECT_KEY}${id}`, legend: loc("subjectLabel"), uuid, ...(words ? { word: name } : { name }), img, hint: loc(subjectDrop(kind)), editable, listed: true }),
    words: editable && uuid === "" && !needsSubject(kind) ? { value: name, label: loc("newName") } : null,
  };
}

/** The kinds that ask a researcher who casts spells of the project's level. */
const CAST_KINDS = Object.freeze(["spell", "practice"]);

/** The kinds only a caster who studies has a use for (RR 180-182, 390). */
const STUDIOUS_KINDS = Object.freeze(["spell", "copy", "practice"]);

/**
 * What the researcher's own calling and an unpaid material cost warn of, each held or not.
 * @param {Project} project
 * @param {Reads} reads
 * @param {Localize} loc
 * @returns {[boolean, string, Record<string, unknown>][]}
 */
function standingOf(project, reads, loc) {
  const { kind, researcher, assistants, credited } = project;
  const owed = materialOwed(project);
  const studious = STUDIOUS_KINDS.includes(kind) || assistants.length > 0;
  return [
    [studious && reads.born?.(project) === true, "born", { cite: loc("cite.born") }],
    [studious && reads.prays?.(project) === true, "prayerful", { cite: loc("cite.prayerful") }],
    [kind === "necromancy" && !["", "chaotic"].includes(reads.alignmentOf?.(researcher) ?? ""), "notChaotic", { cite: loc("cite.necromancy") }],
    [owed > 0 && credited.length > 0, "materialUnpaid", { gp: gpText(owed) }],
  ];
}

/**
 * The warnings of a project's researcher, each a key of the research words and what fills them.
 * @param {Project} project
 * @param {{tables: unknown, known: boolean, reads: Reads, loc: Localize, full: Places | null, bars: string[]}} at
 * @returns {[string, Record<string, unknown>][]}
 */
function warningsOf(project, { tables, known, reads, loc, full, bars }) {
  const { kind, level, subject } = project;
  const eligible = reads.eligibleLevelOf ? reads.eligibleLevelOf(project) : workingLevel(project, reads.levelOf);
  const short = levelShort(project, { level: eligible, itemKind: reads.itemKindOf?.(subject.uuid) ?? "", tables });
  const highest = CAST_KINDS.includes(kind) ? (reads.castsTo?.(project) ?? null) : null;
  const treatise = reads.treatiseOf?.(project) ?? null;
  const order = reads.orderBars?.(project) ?? "";
  /** @type {[boolean, string, Record<string, unknown>][]} */
  const all = [
    [bars.some((why) => why !== ""), "notAdmitted", {}],
    [order !== "", "orderBars", { order }],
    [short !== null, "casterLevelLow", { n: short, cite: loc(`cite.need.${kind}`) }],
    ...standingOf(project, reads, loc),
    [highest !== null && level !== null && level > highest, "spellLevelHigh", { n: highest, cite: loc("cite.need.spell") }],
    [full !== null && project.replaces === "", "repertoireFull", { ...full, cite: loc(`cite.${kind}`) }],
    [kind === STUDY.practice && subject.name !== "" && !known, "formulaNone", { cite: loc("cite.practice") }],
    [treatisePast(treatise, tables), "treatisePast", { rank: treatise?.rank, own: treatise?.own, cite: loc("cite.read") }],
  ];
  return all.filter(([holds]) => holds).map(([, key, data]) => [key, data]);
}

/**
 * A study's words over the common view: pages or days for gold, dedicated days alone, and none of what a craft is paid or thrown with.
 * @param {View} view
 * @param {Project} project
 * @param {Localize} loc
 */
function studyWords(view, { kind, credited, costs }, loc) {
  const cite = loc(`cite.${kind}`);
  const due = loc(`studyDue.${kind}`);
  const copies = kind === STUDY.copy;
  const only = view.pace.options.find(({ value }) => value === "dedicated");
  const short = (costs.research ?? 0) - credited.reduce((sum, { amount }) => sum + (amount ?? 0), 0);
  const undone = loc(`left.study.${kind}`, { n: gpText(short) });
  const { rate } = view.researcher;
  const words = copies ? loc("pagesPerDay", { rate: rate.text }) : loc("studyPerDay");
  return {
    study: true,
    researcher: { ...view.researcher, rate: { tone: "", text: rate.text && words, tip: loc(copies ? "rateTipCopy" : "rateTipStudy", { cite }) } },
    formula: view.formula && { ...view.formula, tone: "ok", tip: loc("formulaHeldTip") },
    costs: view.costs.filter(({ key }) => key === "research").map((cost) => ({ ...cost, label: due, inputLabel: due, tip: loc("studyDueTip", { label: due, cite }) })),
    due: costs.research === null ? /** @type {{due?: unknown}} */ (view).due : null,
    progress: { ...view.progress, label: loc(`studied.${kind}`), tip: loc("progressTip", { n: credited.length, cite }) },
    pace: { ...view.pace, only: only && { ...only, tip: loc("paceTip.study", { cite }) } },
    finish: { ...view.finish, ...(short > 0 ? { why: undone, tip: undone } : {}), ...(view.finish.live ? { tip: loc("finishTipNo.study", { cite }) } : {}) },
    addPower: { show: false },
    addChoices: [], bucket: null, casterLevel: null,
  };
}

/**
 * What a project's pages and tiles are headed with, over its view.
 * @param {unknown} drawn
 * @param {Localize} loc
 */
function paged(drawn, loc) {
  const view = /** @type {Paged} */ (drawn);
  const { study, progress, day, formula, verdicts, postedList } = view;
  const tiles = [
    { glyph: study === true ? view.glyph : "fa-coins", text: progress.text, label: progress.label, tip: progress.tip },
    { glyph: "fa-calendar-day", text: String(day.credited), due: day.due, label: loc("daysCredited"), tip: day.tip },
    { glyph: "fa-dice-d20", text: view.throw.text || "\u{2014}", label: view.throw.text ? view.throwLabel : loc("throwMissing"), tip: view.throw.tip },
  ];
  return {
    ...view,
    // A study's one tally is its days or pages, and it makes no throw.
    tiles: study === true ? tiles.slice(0, 1) : tiles,
    tagged: formula !== null || verdicts.length > 0,
    postedList: { ...postedList, heads: ["day", "pace", "state"].map((key) => loc(`column.${key}`)), none: loc("postedNoDays") },
    peopleHeads: ["name", "role", study === true ? "rateStudy" : "rate"].map((key) => loc(`column.${key}`)),
  };
}

/**
 * The choice of the room a project is worked in, or a copy taken from; null where the place has none for it.
 * @param {Project} project
 * @param {import("./research-rooms.mjs").Room[]} rooms those of the kind it reads
 * @param {boolean} editable
 * @param {Localize} loc
 */
function roomChoice(project, rooms, editable, loc) {
  const copies = project.kind === STUDY.copy;
  if (rooms.length === 0) return null;
  const options = [{ value: "", label: copies ? "" : loc("roomBest") }, ...rooms.map(({ id, key, name }) => ({ value: id, label: name || loc(`facility.${key}`) }))];
  const picked = options.find(({ value }) => value === project.room) ?? options[0];
  return { label: loc(copies ? "roomSource" : "roomLabel"), editable, text: picked?.label ?? "", options: options.map((option) => ({ ...option, selected: option === picked })) };
}

/**
 * @param {unknown} drawn the view `panelModel` built for a project
 * @param {unknown} of the project
 * @param {{tables: unknown, loc: Localize, reads: Reads, rate: number | null, bars?: string[], rooms?: import("./research-rooms.mjs").Room[]}} at `rate` is what the researcher's day adds, `bars` why they may not use the rooms it reads and `rooms` the place's
 */
export function dressProject(drawn, of, { tables, loc, reads, rate, bars = [], rooms = [] }) {
  const view = /** @type {View} */ (drawn);
  const project = /** @type {Project} */ (of);
  const { can } = view;
  const fills = fillsRepertoire(project.kind);
  const places = fills ? (reads.placesOf?.(project) ?? null) : null;
  const full = places !== null && places.used >= places.max ? places : null;
  /** @type {Chip[]} */
  const warnings = warningsOf(project, { tables, known: view.formula !== null, reads, loc, full, bars }).map(([key, data]) => ({ tone: "warn", glyph: "fa-triangle-exclamation", text: loc(key, data), tip: loc(`${key}Tip`, data), aria: loc(key, data) }));
  const owed = materialOwed(project);
  const paid = { ...view.paid, pay: can && owed > 0 ? { label: loc("pay.label"), tip: loc("pay.tip", { gp: gpText(owed), name: view.researcher.name }) } : null };
  const dressed = {
    ...view,
    verdicts: [...view.verdicts, ...warnings],
    casterLevel: { value: project.casterLevel ?? "", worked: reads.levelOf(project.researcher, project) ?? "", editable: can, label: loc("casterLevel"), tip: loc("casterLevelTip") },
    costs: view.costs.map((cost) => (cost.key === "material" ? { ...cost, paid } : cost)),
    about: subjectView(project, can, loc),
    room: roomChoice(project, rooms, can, loc),
    // Offered while the places are full, and as long as a spell is named.
    replaces: fills && (full !== null || project.replaces !== "")
      ? socketView({ key: `${REPLACES_KEY}${project.id}`, legend: loc("replaces"), icon: "fa-right-left", hint: loc("replacesHint"), uuid: project.replaces, editable: can, listed: (reads.replaceable?.(project).length ?? 0) > 0 })
      : null,
  };
  if (!isStudy(project.kind)) return paged(dressed, loc);
  const words = studyWords({ ...view, researcher: { ...view.researcher, rate: { ...view.researcher.rate, text: rate === null ? "" : gpText(rate) } } }, project, loc);
  return paged({ ...dressed, ...words }, loc);
}
