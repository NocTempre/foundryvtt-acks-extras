/* global game, foundry, ui, Hooks */
/**
 * Research projects as the live world has them (`research-project.mjs` is the
 * model): the flag on the location, the characters linked to it, the imported
 * tables, the write a seat makes or asks the GM's client to make, the credit of the days
 * world time has passed, and the API the outcome and ritual slices call. Magic owns the
 * record; the location sheet hosts its tab (`research-tab.mjs`).
 *
 * Posted days are credited by one client: the primary GM's, on every step the world clock
 * moves forward (lib `onWorldTimeAdvanced`) and once at `ready`. `credit` is a function of
 * the record and the day the clock stands in, and it never credits a (day, participant)
 * twice (`creditDue`), so a second run, a clock dragged back and forward again, or a request
 * from another seat only ever finds nothing due.
 *
 * A project is finished by `finish` (`research-outcome-live.mjs` writes the result): where this seat may
 * write everything it touches it runs here, otherwise the GM's client runs it for the sender.
 */
import { MODULE_ID, LANG_PREFIX, FLAG_MAGIC, PROJECT_HANDLER } from "./constants.mjs";
import { PROJECT_KIND, PROJECT_KINDS, FACILITY, FACILITY_KEYS, PROJECT_OP, PACE, PACES, KIND_FACILITIES, UPDATE_FIELDS, RANGE_MAX, THROW_DIE, COMPONENT_FIT, PLACEMENT, projectOps, readRecord, facilityVerdicts, facilityGate, openProjects, progressOf, throwPlan, subjectRef, knowsFormula } from "./research-project.mjs";
import { outcomeDeps, canFinish, canPlace, projectEntries, formulasOf, cookbookOf, subjectTypeOf, partEffectsOf, heldItemInfo } from "./research-outcome-live.mjs";
import { giftedOf, readCreationTables } from "./research-aftermath.mjs";
import { readResearchTables } from "./research-tables.mjs";
import { daysText, linksFor } from "./research-lists.mjs";
import { readResearchFigures } from "./research-figures.mjs";
import { aidsOf, intBonusOf, itemKindOf, levelOf, scribeRanksOf } from "./research-people.mjs";
import { barOfProject } from "./studied-list.mjs";
import { isStudy } from "./research-study.mjs";
import { automationOn } from "../lib/automations.mjs";
import { commandOps, magicSets } from "./rules.mjs";
import { keyedLanes } from "../lib/lanes.mjs";
import * as services from "../lib/services.mjs";
import { dayOfWorldTime, onWorldTimeAdvanced, secondsPerDay } from "../lib/world-time.mjs";
import { docOf as resolve, makeLoc, primaryGMSettled } from "../lib/util.mjs";
import { rosterFor } from "../lib/place.mjs";
import { isLocation } from "../lib/place-kind.mjs";
import { sceneOfLocation } from "../lib/scene-place.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";
import { groundOf } from "./research-ground.mjs";
import { readerOf } from "./research-order.mjs";
import { placeIn } from "./research-rooms.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { seatMessageMode } from "../lib/roll-audience.mjs";

/** A string of the research lang group. */
const RESEARCH_PREFIX = `${LANG_PREFIX}.research`;
export const loc = makeLoc(RESEARCH_PREFIX);

/**
 * The characters linked to a location: its roster, stored rows and the tokens on
 * its scene, whatever the viewer may see, resolved to the character actors still
 * in the world. The record's researchers are picked from these.
 * @returns {{uuid: string, name: string, img: string}[]}
 */
export function linkedCharacters(location) {
  const out = [];
  for (const row of rosterFor(location, { scene: sceneOfLocation(location), isGM: true })) {
    const actor = resolve(row.uuid);
    if (actor?.documentName === "Actor" && actor.type === ACTOR_TYPE.character) out.push({ uuid: actor.uuid, name: actor.name, img: actor.img ?? "" });
  }
  return out;
}

/**
 * The locations a character is linked to: the inverse of `linkedCharacters`, so a character is offered the places the Research tab
 * would let it research at.
 * @returns {{uuid: string, name: string}[]}
 */
export function locationsOf(actor) {
  return (game.actors ?? []).filter(isLocation).filter((place) => linkedCharacters(place).some((a) => a.uuid === actor?.uuid)).map((place) => ({ uuid: place.uuid, name: place.name }));
}

/**
 * Open a ritual's project: the spell as its subject at its own level, the caster as its researcher, at a location the caster is
 * linked to. A refusal or a warning is told as the Research tab tells it; on success the location's sheet opens on its Research tab.
 * @returns {Promise<{ok: boolean, id?: string, reason?: string}>}
 */
export async function openRitual(location, { spell, caster }) {
  const place = resolve(location?.uuid);
  if (!isLocation(place)) return { ok: false, reason: "noLocation" };
  const made = await researchApi.create(place, { kind: PROJECT_KIND.ritual, subject: { uuid: spell.uuid, name: spell.name, img: spell.img ?? "" }, level: spell.system?.lvl ?? null, researcher: caster.uuid });
  announce(made);
  if (made?.ok) {
    const sheet = place.sheet;
    await sheet?.render({ force: true });
    sheet?.changeTab?.("research", "primary", { force: true });
  }
  return made;
}

/** Each location's ops on this client, one at a time: a Finish throws and writes other documents while it holds its turn. */
const turn = keyedLanes();

/** The dependencies of `projectOps` as this client has them. */
export const liveDeps = () => ({
  read: (location) => location?.flags?.[MODULE_ID]?.[FLAG_MAGIC],
  turn,
  write: (location, patch) => location.update(Object.fromEntries(Object.entries(patch).map(([key, value]) => [`flags.${MODULE_ID}.${FLAG_MAGIC}.${key}`, value]))),
  // Whether Foundry lets this user write the location, never whether the user owns it: a GM writes every actor.
  canWrite: (location) => location?.canUserModify?.(game.user, "update") === true,
  // Undefined with no GM to ask, which `projectOps` reports as not written.
  // The request carries this seat's chat message mode, so a card the GM's client posts for it takes this seat's.
  /** @param {object} request */
  relay: async (request) => (await import("../lib/sockets.mjs")).askActiveGM(PROJECT_HANDLER, { ...request, mode: seatMessageMode() }, undefined),
  today: () => dayOfWorldTime(game.time.worldTime),
  isJudge: () => game.user.isGM === true,
  owns: (uuid) => game.user.isGM === true || resolve(uuid)?.isOwner === true,
  linked: (location) => linkedCharacters(location).map((a) => a.uuid),
  levelOf,
  intBonusOf,
  groundOf,
  aidsOf,
  scribeRanksOf,
  barOf: (/** @type {Parameters<typeof barOfProject>[0] & {subject: {uuid: string}}} */ project) => barOfProject(project, itemKindOf(project.subject.uuid)),
  readerOf,
  worksCosts: () => automationOn("automateResearchCosts"),
  giftedOf,
  tables: () => ({ ...readResearchTables(), ...readResearchFigures(), ...readCreationTables() }),
  newId: () => foundry.utils.randomID(),
  canFinish,
  canPlace,
  outcome: outcomeDeps(),
});

export { projectEntries, formulasOf, cookbookOf, giftedOf, subjectTypeOf, partEffectsOf, heldItemInfo };

/** The ops whose `apply` branch reads the research tables. */
const TABLE_OPS = ["create", "credit", "finish", "post", "postRange", "update"];

const ops = () => commandOps(projectOps(liveDeps()), magicSets.research, TABLE_OPS);

const placeOf = (location, record) => placeIn(record, (uuid) => readerOf(location, uuid));

/** The location's record, cleaned. */
export const recordOf = (location) => readRecord(liveDeps().read(location));

/**
 * The GM's client runs a request a seat could not write, after it checks who
 * sent it: the sender Foundry attested, never what the payload says. The
 * authority is the sender's, so a Player's request keeps a Player's rules there.
 */
export async function projectHandler(payload = {}) {
  const { judgeDeclares } = await import("../lib/sockets.mjs");
  const location = resolve(payload.locationUuid);
  if (!isLocation(location)) return { ok: false, reason: "noLocation" };
  if (!Object.values(PROJECT_OP).includes(payload.op)) return { ok: false, reason: "op" };
  const fromJudge = judgeDeclares(payload.requestUserId);
  const user = game.users.get(payload.requestUserId);
  const owns = (uuid) => fromJudge || resolve(uuid)?.testUserPermission?.(user, "OWNER") === true;
  return opsAs(askedMode(payload)).apply(location, payload.op, payload.args ?? {}, { judge: fromJudge, owns });
}

/**
 * The chat message mode a relayed request carries from the seat that asked, or null.
 * @param {unknown} payload
 * @returns {string|null}
 */
function askedMode(payload) {
  const mode = /** @type {{mode?: unknown}} */ (payload).mode;
  return typeof mode === "string" ? mode : null;
}

/**
 * The operations for a relayed request, whose card is posted in the asking seat's mode.
 * @param {string|null} mode
 */
const opsAs = (mode) => commandOps(projectOps({ ...liveDeps(), outcome: outcomeDeps({ chatMode: mode }) }), magicSets.research, TABLE_OPS);

/**
 * Credit the posted days world time has passed on every location in the world, as this
 * client (which must be the primary GM's) writes them. Answers how many days it credited;
 * a location with no day due is neither read against the tables nor written.
 */
export async function creditPassedDays() {
  const today = liveDeps().today();
  let credited = 0;
  for (const location of (game.actors ?? []).filter(isLocation)) {
    if (recordOf(location).projects.every((p) => !(p.status === "open" && p.posted.some((row) => row.day < today)))) continue;
    const done = await ops().credit(location);
    credited += done?.credited ?? 0;
  }
  return credited;
}

let registered = false;

/**
 * Register the record's relay handler and the credit of passed days: on the primary GM's
 * client alone (the lib watcher's own gate), at each forward step of the world clock and
 * once at `ready`. Once, at `init`.
 */
export function registerProjects() {
  if (registered) return;
  registered = true;
  services.register("campaign-income.research", { of: researchIncome });
  void import("../lib/sockets.mjs").then(({ registerHandler }) => registerHandler(PROJECT_HANDLER, projectHandler));
  const sweep = () => creditPassedDays().catch((error) => console.error(`${MODULE_ID} | crediting research days failed`, error));
  onWorldTimeAdvanced(() => void sweep());
  Hooks.once("ready", async () => {
    if (await primaryGMSettled()) void sweep();
  });
}

/** @typedef {{kind: string, researcher: string, credited: {day: number, amount: number, by: string}[], costs: {research: number | null}, outcome: {day: number | null, breakthrough?: number} | null}} Worked what a stored project says of the work done on it */

/**
 * The research an actor did, each day credited to it, and the breakthroughs of its own projects (`campaign-income.research`).
 * @param {{uuid: string}} actor
 * @returns {import("../classes/campaign-xp-logic.mjs").Income[]}
 */
function researchIncome({ uuid }) {
  const day = secondsPerDay();
  const projects = /** @type {Worked[]} */ (worldEntries().flatMap((entry) => /** @type {unknown[]} */ (entry.projects)));
  // A study is counted in pages or days, and earns nothing.
  return projects.filter(({ kind }) => !isStudy(kind)).flatMap(({ researcher, credited, costs, outcome }) => [
    ...credited.filter(({ by }) => by === uuid).map((row) => ({ key: researcher === uuid ? "research" : "assisting", at: row.day * day, gp: row.amount })),
    ...(researcher === uuid && outcome?.breakthrough && outcome.day !== null && costs.research ? [{ key: "breakthrough", at: outcome.day * day, gp: costs.research, degree: outcome.breakthrough }] : []),
  ]);
}

/** Tell the user what a refused or warned write came to. */
export function announce(result) {
  if (!result) return;
  if (result.ok === false) notifyGuidance("warn", loc(`refused.${result.reason}`));
  else {
    for (const warn of result.warns ?? (result.warn ? [result.warn] : [])) notifyGuidance("warn", loc(`warn.${warn}`));
    // A range names the days it posted and the days it skipped.
    if (Array.isArray(result.posted)) {
      const skipped = result.skipped ?? [];
      const key = result.posted.length ? (skipped.length ? "postedSkipped" : "postedRange") : "postedNone";
      ui.notifications?.info(loc(key, { posted: daysText(result.posted), skipped: daysText(skipped) }));
    }
  }
}

/** Every location in the world with the open projects it holds, for a character's links. */
function worldEntries() {
  return (game.actors ?? []).filter(isLocation).map((location) => ({ location: { uuid: location.uuid, name: location.name }, projects: recordOf(location).projects }));
}

/**
 * The research API, `acksExtras.magic.research`: what the crediting, outcome and
 * ritual slices read and write. Every write answers `{ok, ...}`; a refusal is
 * `{ok: false, reason}` and a Judge's project below its facility is
 * `{ok: true, warn: "facility"}`.
 */
export const researchApi = {
  KIND: PROJECT_KIND,
  KINDS: PROJECT_KINDS,
  FACILITY,
  FACILITY_KEYS,
  OP: PROJECT_OP,
  PACE,
  PACES,
  KIND_FACILITIES,
  UPDATE_FIELDS,
  /** The location's record, cleaned: `{facilities: {library, workshop}, rooms, projects}`. */
  read: recordOf,
  /** The open projects of a location. */
  open: (location) => openProjects(recordOf(location).projects),
  /** The characters linked to a location: `[{uuid, name, img}]`. */
  linked: linkedCharacters,
  /** What each facility a project reads says of it: share, minimum, verdict and bonus (`facilityVerdicts`). */
  verdicts(location, id) {
    const record = recordOf(location);
    const project = record.projects.find((p) => p.id === id);
    return project ? facilityVerdicts(project, { ...placeOf(location, record), tables: readResearchTables() }) : [];
  },
  /** Whether a project may stand at its facilities for the user asking: `{ok, warn?}` or `{ok: false, reason}`. */
  gate(location, id) {
    return facilityGate(researchApi.verdicts(location, id), { judge: game.user.isGM === true });
  },
  /** A project started: `create(location, {kind, subject, level, researcher, assistants})`; an owner of the researcher's carries `costs`, `paid`, `throw` and `common`. */
  create: (location, spec) => ops().create(location, spec),
  /**
   * A project's fields changed: `update(location, id, patch)`, the patch's keys from `UPDATE_FIELDS`. `common` is a boolean on a spell
   * project, written by an owner of the researcher (another kind's is refused `field`); a common spell is finished with no throw. `sample` is a boolean on an item project, written the same way: it is worked from a sample.
   */
  update: (location, id, patch) => ops().update(location, id, patch),
  /** A project closed; it stays on the record and counts for no facility. */
  close: (location, id) => ops().close(location, id),
  /**
   * A day posted: `post(location, id, {pace, day})`, the pace one of `PACES` (dedicated by default) and the
   * day the calendar day the world clock stands in unless another is named, past or future. A
   * facility below its minimum, or an assistant who does not count, blocks a Player and warns a Judge.
   * Answers `{ok, id, day, pace, warn?, warns?}`.
   */
  post: (location, id, options) => ops().post(location, id, options),
  /**
   * A range of days posted, for a Judge or an owner of the project's researcher: `postRange(location, id, {pace, from, days})`, `days` a whole number from one to
   * `RANGE_MAX` and `from` the first calendar day (today unless named). Each day is posted once; a day already posted
   * or credited is skipped. The facility and assistant warnings are read once.
   * Answers `{ok, id, pace, posted: [days], skipped: [days], warn?, warns?}`; nothing is written where every day is skipped.
   */
  postRange: (location, id, options) => ops().postRange(location, id, options),
  RANGE_MAX,
  /**
   * A posted day taken back: `withdraw(location, id, day)`. A Judge withdraws any posted day, a Player a posted day of a
   * project of a character they own; a credited day is never taken back (`credited`), and a day not posted is `notPosted`.
   */
  withdraw: (location, id, day) => ops().withdraw(location, id, day),
  /**
   * The posted days world time has passed, credited (`{ok, credited}`, the number of days): one project when
   * `id` is given, else every open project the caller may act on. The primary GM's client calls it for the world
   * on each clock step; a second call finds nothing due.
   */
  credit: (location, id) => ops().credit(location, id),
  /**
   * Where a project stands: gold and days credited, days posted, what each participant adds, the due (`dueDays`,
   * `dueDay`, `dueBy` "ladder", "judge" or null) and whether the research cost is credited (`complete`, null
   * where unknown). Null for a project that is not on the location.
   */
  progress(location, id) {
    const project = recordOf(location).projects.find((p) => p.id === id);
    const deps = liveDeps();
    return project ? progressOf(project, { today: deps.today(), tables: deps.tables(), levelOf, intBonusOf, aidsOf, scribeRanksOf }) : null;
  },
  /** The calendar day the due falls on for a project, or null where the due is not known (`progress().dueDay`). */
  dueDay: (location, id) => researchApi.progress(location, id)?.dueDay ?? null,
  /**
   * A room of the place, the place's owner's: `setRoom(location, id, patch)`, a blank id adding one and a null patch taking it
   * away. The patch's keys are a `Room`'s (`research-rooms.mjs`). Answers `{ok, id}`.
   */
  setRoom: (location, id, patch) => ops().setRoom(location, id, patch),
  /** A facility's value in gold, null to blank it (the Judge's). */
  setFacility: (location, key, gp) => ops().setFacility(location, key, gp),
  /**
   * A project finished: `finish(location, id, edit)` throws the research throw (a natural `THROW_DIE` and the throw's modifiers
   * against the target), closes the project with the outcome stamped, and on success writes the result by kind: a known item
   * delivered to the researcher, a known spell added to their repertoire, an item marked fully identified, or a blank
   * document made and opened for the Judge where the subject names none; a spell or an item's formula is recorded on the
   * researcher. The components bucket is settled on every outcome and the result is one chat card. It is refused (`notComplete`,
   * `componentsShort`, `throwUnread`, `intUnread`, `bonusUnread`, `penaltyUnread`, `sampleUnread`, `subject`, `bucketOwner`, `subjectOwner`) before anything is rolled or written, and a Player's
   * request keeps a Player's rules where the GM's client runs it. A project with no throw to make (an item whose formula is known and applied, or a spell marked `common` through `update`) rolls
   * nothing and succeeds. Answers `{ok, id, outcome, die, total, target, auto, modifier, formula, noThrow, written, failed, settled}`
   * (`die`, `total` and `target` null with no throw).
   */
  finish: (location, id, edit = null) => ops().finish(location, id, edit),
  /**
   * Where a cast ritual's effect goes: `place(location, id, {mode, itemUuid})` with `mode` one of `PLACEMENT` (`now`, `scroll`, `charge`)
   * answers a closed ritual project that waits on it (refused `notAwaiting` otherwise). `scroll` makes a scroll item for the
   * researcher; `charge` adds one charge to the item `itemUuid` names (a Player's must be the researcher's; a Judge's may be any
   * held item); both record the effect in `flags["acks-extras"].magic.stored`. `now` records the answer and posts the card only: the
   * cast that resolves the effect opens on the seat's own client (`takeEffectNow`), which the Research tab runs first.
   * Answers `{ok, id, mode, spell, written, failed}`.
   */
  place: (location, id, { mode, itemUuid } = {}) => ops().place(location, id, { mode, itemUuid }),
  /**
   * The throw as the project stands, `{target, by, levelRaise, int, intUnread, bonus, bonusRead, bonusUnread, share, substituted,
   * penalty, penaltyUnread, sample, modifier, formula: {known, used}, noThrow, components}` (`throwPlan`); null for a project that is not on the location.
   */
  async plan(location, id) {
    const record = recordOf(location);
    const project = record.projects.find((p) => p.id === id);
    if (!project) return null;
    const tables = liveDeps().tables();
    const known = knowsFormula(formulasOf(project.researcher), project.kind, subjectRef(project.subject, cookbookOf(project.subject.uuid)));
    const verdicts = facilityVerdicts(project, { ...placeOf(location, record), tables });
    return throwPlan(project, { tables, levelOf, intBonusOf, aidsOf, verdicts, entries: await projectEntries(project, { settle: true }), known, groundOf });
  },
  /** The formulas an actor has researched, `[{kind, key, name, uuid, cookbookId, day, project}]`. */
  formulas: (actor) => formulasOf(actor?.uuid),
  THROW_DIE,
  COMPONENT_FIT,
  PLACEMENT,
  /** The projects an actor is on, across the world's locations, as its sheet links to them. Nothing is written on the actor. */
  projectsOf: (actor) => linksFor(worldEntries(), actor?.uuid),
};
