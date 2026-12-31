/* global game, foundry, Roll, Hooks */
/**
 * An hour spent looking, resolved.
 *
 * [searching.mjs](./searching.mjs) prices the throw and owns no dice. This
 * rolls it, and owes the party one wandering-monster throw per hour of looking,
 * thrown through the journey's own encounter chain. The hour is spent on the
 * day board and the world clock (`spendSearchHour`), and
 * `acksExtras.searchHourSpent` announces it with the hex it was spent in.
 *
 * Whether there is anything to find is the hex's stock ([hex-stock-run.mjs](./hex-stock-run.mjs))
 * or the Judge's own word. A stock-fed hour credits the throws that beat the
 * target, marks a lone find, lists several for the Judge to pick from, and
 * tries a Land Surveying attempt when the order holds the proficiency. The
 * dice stay on the Judge's card; the table is told only that the hour found
 * something or nothing.
 */
import { makeLoc, escape as esc } from "../lib/util.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { signed } from "../lib/frame-model.mjs";
import { paintedTerrainAt } from "../battlemap/terrain-paint.mjs";
import { travelOf } from "./travel-state.mjs";
import { expeditionMiles } from "./formation-view.mjs";
import { getFormation, getMemberActor, getPartyActor, getPartyScene, realMembers } from "./formation-model.mjs";
import { holdsAbility } from "./ability-bridge.mjs";
import { hexContext, spendSearchHour } from "./journey.mjs";
import { searchSpec, searchOutcome, SEARCH_SUBJECTS } from "./searching.mjs";
import { turnsPerHour } from "../lib/time-unit.mjs";
import { autoVerdict, naturalDecidedLine, rollThrow } from "../lib/throws.mjs";
import { traceLine } from "../lib/roll-dialog.mjs";
import { askThrow, editedThrow, savedChange } from "../lib/throw-dialog.mjs";
import { conditionsOf } from "./weather.mjs";
import { weatherEffects, throwPenalty } from "./weather-effects.mjs";
import { postEncounterThrow } from "./encounter-card.mjs";
import { announce } from "./announce.mjs";
import { addSighting } from "./sighting-store.mjs";
import { unfoundPoints } from "./hex-stock.mjs";
import {
  creditSearchHere, markPointFound, readStock, surveyHex, surveyorOf, trueHexOf,
} from "./hex-stock-run.mjs";

const loc = makeLoc("ACKS-FORMATION");

/** The three answers to "is there anything here": the stock's, or the Judge's yes or no. */
const PRESENT_MODES = Object.freeze(["stock", "yes", "no"]);

/** One of the three answers; anything unrecognised reads as `no`. */
function presentMode(present) {
  return PRESENT_MODES.includes(present) ? present : "no";
}

/**
 * The two answers a search hour reads, as the Judge's tab keeps them, for an
 * hour a seat calls and so has no say in them: `present` is the stored answer
 * (the hex's stock where one exists and none is stored, else no) and `target`
 * the stored one where it still names something the party can look for here,
 * else anything. A seat is never asked which point, and nothing of the hex's
 * stock reaches it.
 */
export function storedSearchAnswer(formation) {
  const said = travelOf(formation).camp;
  const here = trueHexOf(formation);
  const record = here ? readStock(here.scene, here.key) : null;
  const stocked = record?.stocked === true;
  const present = said.present && (said.present !== "stock" || stocked) ? said.present : (stocked ? "stock" : "no");
  const wanted = ["anything", "elsewhere", ...(stocked ? unfoundPoints(record, formation.id).map((p) => p.id) : [])];
  return { present, target: wanted.includes(said.target) ? said.target : "anything" };
}

/** Whether any real member of the order holds Tracking. */
function trackerIn(formation) {
  return realMembers(formation).some((member) => {
    const actor = getMemberActor(member);
    return holdsAbility(actor, "kw:tracking", /tracking/i);
  });
}

/** A point as the candidate list names it: its own name, else its kind. */
const candidateOf = (point) => ({ id: point.id, name: point.name || loc(`hexStock.kinds.${point.kind}`) });

/** @typedef {{subject?: string, specific?: boolean, present?: string, target?: string, movingQuarry?: boolean}} Hunt What `runSearchHour` is asked. */

/**
 * What the party is hunting as `runSearchHour` reads it: a point, something elsewhere, or anything, and whether the hunt is specific.
 * @param {Hunt} hunt
 */
function huntOf({ specific = false, target = "anything" }) {
  const elsewhere = target === "elsewhere";
  const pointTarget = target && target !== "anything" && !elsewhere ? String(target) : null;
  return { elsewhere, pointTarget, isSpecific: Boolean(specific) || elsewhere || Boolean(pointTarget) };
}

/**
 * The hour's throw priced for the hex the party really stands in, with that hex and whether a tracker is in the order.
 * @param {unknown} formation
 * @param {{subject?: string, movingQuarry?: boolean, isSpecific: boolean}} hunt
 */
function hourSpec(formation, { subject = "pointOfInterest", movingQuarry = false, isSpecific }) {
  const t = travelOf(formation);
  const here = trueHexOf(formation);
  const ground = here?.astray && here.center ? (paintedTerrainAt(here.scene, here.center).ground ?? t.ground) : t.ground;
  // The tracker's weather penalty scales with the hours searched today, this one included.
  const fx = weatherEffects(conditionsOf(t.weather), { terrain: t.ground });
  const hoursSearchedToday = t.day.activities
    .filter((a, n) => a === "search" && t.day.done[n]).length + 1;
  const tracker = trackerIn(formation);
  const spec = searchSpec({
    milesPerDay: expeditionMiles(formation),
    subject,
    specific: isSpecific,
    movingQuarry,
    mode: t.movement?.mode === "flying" ? "aerial" : "onFoot",
    terrain: ground,
    tracking: tracker,
    weather: throwPenalty(fx, "searching"),
    weatherTracking: throwPenalty(fx, "trackingPerHour") * hoursSearchedToday,
  });
  return { here, tracker, spec };
}

/**
 * What moved the hour's throw, in the words the card and the override board share.
 * @param {{notes?: string[], parts?: {key: string, value: number}[]}} spec
 * @returns {string[]}
 */
function specLines(spec) {
  const lines = spec.notes?.includes("tracking") ? [loc("searchRun.tracking")] : [];
  for (const part of spec.parts ?? []) {
    if (part.key === "weather" || part.key === "weatherTracking") lines.push(loc(`searchRun.${part.key}`, { value: signed(part.value) }));
  }
  return lines;
}

/** @type {Readonly<Record<string, {label: string}>>} */
const SUBJECTS = SEARCH_SUBJECTS;

/**
 * What a search is looking for, in words.
 * @param {string} [subject]
 */
const quarryName = (subject = "") => game.i18n.localize(SUBJECTS[subject]?.label ?? "ACKS-FORMATION.search.poi");

/**
 * The Judge's override board for the hour; its figures stand for every throw of
 * the hour, and a saved change is kept on the party.
 * @param {unknown} formation
 * @param {Hunt} asked what `runSearchHour` will be asked
 * @param {unknown} [event]
 * @returns {Promise<import("../lib/throw-dialog.mjs").ThrowEdit|null>} null when the board was closed or saved
 */
export async function askSearchHour(formation, asked, event = null) {
  const { spec } = hourSpec(formation, { ...asked, ...huntOf(asked) });
  if (!spec.ok) return {};
  return askThrow({ title: loc("searchRun.title"), name: quarryName(asked.subject), source: specLines(spec).join(" "), modifier: spec.modifier, target: spec.target, holder: getPartyActor(formation), id: "search", event });
}

/**
 * Search a hex for one hour.
 *
 * `present` is `"stock"`, `"yes"` or `"no"`.
 * `yes` and `no` are the Judge's own answer to "is there anything here" and
 * leave the stock unread and unwritten; `stock` reads the party's true hex for
 * a point this formation has not found yet. Either way the party is never told
 * whether an empty result was a miss or empty ground.
 *
 * `target` is `"anything"`, a point id, or `"elsewhere"`. Any choice but
 * `anything` makes the hunt specific; `elsewhere` also forces nothing here to
 * find, and a point id narrows a stock-fed hour to that one point.
 *
 * `aerial` follows the party's movement mode and the canopy ground is read at
 * the hex the party really stands in, so an astray party is priced where it is.
 * `edit` is what a hand changed before the throws, and it stands for each of them.
 *
 * Resolves `{ ok, found, attempts, encounter, candidates, credited, survey }`:
 * `candidates` are the unfound points a stock-fed find could be (`[{ id, name }]`),
 * `credited` is whether the stock took a search credit, and `survey` is the
 * automatic Land Surveying result or null.
 */
export async function runSearchHour(formation, {
  subject = "pointOfInterest", specific = false, present = "no", target = "anything", movingQuarry = false, edit = null,
} = {}) {
  if (!game.user?.isGM) return null;
  const mode = presentMode(present);
  const { elsewhere, pointTarget, isSpecific } = huntOf({ specific, target });
  const { here, tracker, spec: worked } = hourSpec(formation, { subject, movingQuarry, isSpecific });
  if (!worked.ok) {
    return { ok: false, missing: worked.missing, candidates: [], credited: false, survey: null };
  }
  const thrown = editedThrow(worked, edit, savedChange(getPartyActor(formation), "search"));
  const spec = { ...worked, modifier: thrown.modifier, target: thrown.target, changed: thrown.changed };

  // A hunt for something elsewhere finds nothing here whatever the stock holds.
  let record = null;
  let pool = [];
  if (mode === "stock" && here) {
    record = readStock(here.scene, here.key);
    if (record?.stocked && !elsewhere) {
      pool = unfoundPoints(record, formation.id);
      if (pointTarget) pool = pool.filter((p) => p.id === pointTarget);
    }
  }
  const hasStock = mode === "stock" && Boolean(record?.stocked);
  const thereIsOne = !elsewhere && (mode === "yes" || pool.length > 0);

  // An hour is the turns to an hour; a faster cadence buys proportionally more throws.
  const perHour = turnsPerHour();
  const throws = Math.max(1, Math.round(perHour / (spec.turnsPerThrow || perHour)));
  const attempts = [];
  let found = false;
  for (let n = 0; n < throws && !found; n++) {
    const { roll, natural } = await rollThrow({ parts: [worked.modifier], asked: thrown.asked });
    const auto = autoVerdict(natural, { proficient: tracker });
    const outcome = searchOutcome({ rolled: roll.total, target: spec.target, present: thereIsOne, auto });
    attempts.push({ total: roll.total, natural, trace: traceLine(roll), beat: outcome.found || outcome.reason === "nothingHere", ...outcome });
    if (outcome.found) found = true;
  }

  // The stock takes its credit per throw that beat the target, empty hex or
  // not, and a lone candidate is marked found at once.
  let credited = false;
  let candidates = [];
  if (hasStock) {
    for (const a of attempts) {
      if (!a.beat) continue;
      await creditSearchHere(formation);
      credited = true;
    }
    if (found) {
      candidates = pool.map(candidateOf);
      if (candidates.length === 1) await markPointFound(formation, candidates[0].id);
    }
  }

  await spendSearchHour(formation.id);

  // One encounter throw for the hour, whatever was found.
  let encounter = null;
  try {
    encounter = await postEncounterThrow(formation, { activity: "search" });
  } catch (error) {
    console.error("acks-extras | the search's encounter throw failed", error);
  }

  await whisperSearch({
    spec, attempts, found, subject, throws, formationId: formation.id,
    choices: candidates.length > 1 ? candidates : [],
    sceneId: here?.scene?.id ?? "", hexKey: here?.key ?? "",
  });
  await tellSearch(formation, found);

  // Land Surveying rides the hour when the order has the proficiency, the hex
  // is stocked and this order holds no reading of it yet.
  let survey = null;
  if (hasStock && surveyorOf(formation)) {
    const fresh = readStock(here.scene, here.key);
    if (fresh?.stocked && !fresh.assessments?.[formation.id]) survey = await surveyHex(formation, { auto: true });
  }

  const fresh = getFormation(formation.id) ?? formation;
  Hooks.callAll("acksExtras.searchHourSpent", {
    formationId: formation.id,
    ...hexContext(fresh, getPartyScene(fresh)),
    subject,
    specific: isSpecific,
    attempts: attempts.length,
    found,
    present: thereIsOne,
  });
  return { ok: true, found, attempts, encounter, candidates, credited, survey };
}

/**
 * What the table is told of the hour, in one line and one feed entry: that the
 * party found something, or that it found nothing. A miss and empty ground read
 * the same, and the line names no point (the Points section lists what was
 * found). The throws, the target and the stock stay on the Judge's card.
 */
async function tellSearch(formation, found) {
  const summary = found ? "searchFound" : "searchNone";
  const message = await announce(formation, loc(`sighting.card.${summary}`));
  await addSighting(formation, { kind: "search", summary, messageId: message?.id ?? null });
}

/**
 * The hour as one Judge-side card. `choices` are the several unfound points a
 * find could be: each carries a button the chat-card binding
 * (`installHexStockCardActions`) turns into "this one was found". Each button
 * names the searched hex (`sceneId`, `hexKey`) so a click after the party has
 * moved marks that hex's point.
 */
async function whisperSearch({
  spec, attempts = [], found = false, subject = "", throws = 1, formationId = "", choices = [],
  sceneId = "", hexKey = "",
}) {
  const lines = [];
  lines.push(loc("searchRun.looking", {
    quarry: quarryName(subject),
    target: spec.target,
    modifier: spec.modifier,
    throws,
  }));
  lines.push(...specLines(spec));
  if (spec.changed) lines.push(esc(spec.changed));
  for (const a of attempts) {
    const said = a.found
      ? loc("searchRun.found", { total: a.total })
      : loc(a.reason === "nothingHere" ? "searchRun.nothingHere" : "searchRun.missed", { total: a.total });
    const decided = naturalDecidedLine({ natural: a.natural, total: a.total, target: spec.target, success: a.beat });
    lines.push([said, ...[a.trace, decided].filter(Boolean).map((/** @type {string} */ line) => `<span class="hint">${esc(line)}</span>`)].join("<br>"));
  }
  if (!found) lines.push(loc("searchRun.silence"));
  lines.push(loc("searchRun.watched"));

  const candidates = choices.length
    ? `<div class="candidates"><p>${esc(loc("searchRun.candidates"))}</p><ul>${
      choices.map((c) => `<li><span>${esc(c.name)}</span> `
        + `<button type="button" class="acks-extras-hex-found" data-formation-id="${esc(formationId)}" data-point-id="${esc(c.id)}"`
        + ` data-scene-id="${esc(sceneId)}" data-hex-key="${esc(hexKey)}">`
        + `${esc(loc("searchRun.markFound"))}</button></li>`).join("")
    }</ul></div>`
    : "";

  await postToJudges({
    speaker: { alias: loc("searchRun.speaker") },
    content: `<div class="acks-extras-search-card"><h3>${loc("searchRun.title")}</h3>`
      + `<ul>${lines.map((l) => `<li>${l}</li>`).join("")}</ul>${candidates}</div>`,
  });
}
