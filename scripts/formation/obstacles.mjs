/* global game */
/**
 * Obstacles the party has to get past one member at a time (RR ch. 6, the
 * Spelunking tables): a wall to climb, a rope to rappel, a ledge to edge along.
 *
 * Each obstacle answers five independent questions:
 *
 *  - **may an ordinary adventurer try at all, and against what target?** Read
 *    from the `spelunking` registered table (`adventuringTarget`);
 *  - **what does a failed throw cost?** and **what does a botched one cost?**
 *    Read from the `spelunkingOutcomes` registered table (`obstacleOutcome`):
 *    the row's words, which the card prints, whether they name a fall, and
 *    whether the outcome still covers ground (`advances`). A fall ends that
 *    climber's attempt, and so does a miss that does not advance: the stretch
 *    is not covered and nothing here throws it again (`obstacleStep`). Which
 *    natural results are a botch is the grid's own row (`botchBand`);
 *  - **is the climber helpless while doing it?** The grid's own row
 *    (`obstacleVulnerable`);
 *  - **what rate does the climber move at?** The grid's success row, and the one
 *    failed-throw cell that still moves the climber (`progressRate`).
 *
 * One throw per stretch of the obstacle, the stretch being the imported figure
 * (`stretchFeet`). Nothing here knows a distance, a target, a band, a
 * helplessness or an outcome: with the table not imported an ordinary
 * adventurer's attempt is reported as unknown, never rolled against a guess,
 * no natural result reads as a botch, helplessness is null, and a missed throw
 * whose outcome is not imported, or imported with no `advances`, ends that
 * climber's attempt.
 *
 * `ropeFixed` is one flag the caller sets: a rope is already fixed to the face.
 * Where it is true, `obstaclePlan` plans a sheer climb as the easy climb, for
 * the target and for the outcomes read; it changes no other obstacle.
 *
 * A fall the grid prints with an exemption (`unless`) is lifted for a member who
 * is exempt (`exemptFrom`): the member's own proficiencies and kit, at the base
 * pace. Who may try and against what figure is the crossing's
 * (`crossing-logic.mjs` `proficiencyFor`), not this file's.
 */
import { postToJudges } from "../lib/roll-audience.mjs";
import { citeOf } from "../lib/tables.mjs";
import { autoVerdict, rollThrow } from "../lib/throws.mjs";
import { FORMATION_DOC, MODULE_ID, formationValue } from "./constants.mjs";

const LANG_PREFIX = "ACKS-FORMATION.obstacles";

/** The registered table a failed or botched throw's outcome is read from. */
export const OUTCOMES_TABLE = "spelunkingOutcomes";

/**
 * The Spelunking tables' obstacles, each with its label. The keys name the six
 * columns, in the order the grids print them (`importer/formation-binding.mjs`
 * `SPELUNKING_COLUMNS`). Every figure the grids print is read from the
 * registered tables instead: see `adventuringTarget`, `obstacleOutcome`,
 * `obstacleVulnerable` and `botchBand`.
 */
export const OBSTACLES = Object.freeze({
  easyClimb: { label: `${LANG_PREFIX}.easyClimb` },
  sheerClimb: { label: `${LANG_PREFIX}.sheerClimb` },
  rappel: { label: `${LANG_PREFIX}.rappel` },
  crawl: { label: `${LANG_PREFIX}.crawl` },
  narrowLedge: { label: `${LANG_PREFIX}.narrowLedge` },
  precariousLedge: { label: `${LANG_PREFIX}.precariousLedge` },
});

/**
 * The proficiencies a fall's exemption can name, the module's keys: a member
 * holds each as `plan.held[key]`.
 */
export const EXEMPT_PROFICIENCIES = Object.freeze(["climbing", "mountaineering", "catBurglary"]);

/**
 * What an exemption's "double" proficiency stands for: Climbing and
 * Mountaineering (RR ch. 6, Spelunking). The cell's own words name no pair, and
 * the row label of the grid is no source for one.
 */
export const DOUBLE_PAIR = Object.freeze(["climbing", "mountaineering"]);

/**
 * An outcome's exemption as the table holds it, or null: `{proficiencies,
 * double, gear}` with the proficiencies kept to `EXEMPT_PROFICIENCIES`. A
 * Judge's override is free text, so anything that is no object, or that names
 * no proficiency, double or gear, is no exemption and the fall stands.
 */
function exemptionOf(cell) {
  if (!cell || typeof cell !== "object") return null;
  const proficiencies = Array.isArray(cell.proficiencies) ? cell.proficiencies.filter((p) => EXEMPT_PROFICIENCIES.includes(p)) : [];
  const out = { proficiencies, double: cell.double === true, gear: cell.gear === true };
  return out.proficiencies.length || out.double || out.gear ? out : null;
}

/**
 * What a missed throw costs at this obstacle: `which` is `"fail"` for a failed
 * throw and `"botch"` for a natural result inside the obstacle's botch band
 * (`botchBand`). Answers `{text, falls, advances?, unless?}` — the
 * words the card prints, whether they end the attempt, and whether the outcome
 * still covers ground — or null until the table holds that outcome. A Judge's
 * override with no words reads as not imported. `advances` is present only
 * where the table says it with a boolean; absent, `obstacleStep` reads the
 * outcome as one that does not advance. `rounds`, the duration the outcome
 * costs, is present only as a positive integer; a Judge's override typed as text is read as a number, as `botchBand` and `progressRate` read theirs.
 * `unless` is the exemption a fall carries (`exemptionOf`), `{proficiencies,
 * double, gear}`, present only where the table names one.
 *
 * @param {string} kind a key of OBSTACLES
 * @param {"fail"|"botch"} which
 * @returns {{text: string, falls: boolean, advances?: boolean, rounds?: number,
 *   unless?: {proficiencies: string[], double: boolean, gear: boolean}}|null}
 */
export function obstacleOutcome(kind, which) {
  const cell = formationValue(OUTCOMES_TABLE)?.[kind]?.[which];
  const text = typeof cell?.text === "string" ? cell.text.trim() : "";
  if (!text) return null;
  const out = { text, falls: cell.falls === true };
  if (typeof cell.advances === "boolean") out.advances = cell.advances;
  const rounds = typeof cell.rounds === "string" && cell.rounds.trim() !== "" ? Number(cell.rounds) : cell.rounds;
  if (Number.isInteger(rounds) && rounds > 0) out.rounds = rounds;
  const unless = exemptionOf(cell.unless);
  if (unless) out.unless = unless;
  return out;
}

/**
 * Whether a member is exempt from a fall that names an exemption: every
 * proficiency it names is held (`double` adds `DOUBLE_PAIR`), the member
 * carries the kit where it names the gear, and the member is at the base pace.
 * `held` is the member's own proficiencies as the plan states them, Mountaineering
 * counting only with its kit; what an assisting mountaineer holds is not the
 * member's.
 *
 * @param {{proficiencies: string[], double: boolean, gear: boolean}} unless an outcome's `unless`
 * @param {{held?: object, pace?: string|null}} plan
 * @returns {{exempt: boolean, parts: Array<{key: "proficiency"|"gear"|"pace", name?: string, met: boolean}>}}
 *   `parts` names each condition and whether it is met, for the card and the chip
 */
export function exemptFrom(unless, { held = {}, pace = null } = {}) {
  const names = [...new Set([...(unless?.proficiencies ?? []), ...(unless?.double ? DOUBLE_PAIR : [])])];
  const parts = [
    ...names.map((name) => ({ key: "proficiency", name, met: held?.[name] === true })),
    ...(unless?.gear ? [{ key: "gear", met: held?.kit === true }] : []),
    { key: "pace", met: pace == null },
  ];
  return { exempt: !!unless && parts.every((part) => part.met), parts };
}

/**
 * What lifts this member's fall at this obstacle before any throw is made, or
 * null: `covers` names each of the failed and botched rows that names a fall
 * and an exemption the member meets (`exemptFrom`), and `parts` are the first
 * such row's. A row that falls with no exemption, or one the member does not
 * meet, is not covered. The row a throw reads stays `readThrow`'s; this is what
 * a chip shows ahead of it.
 *
 * @param {string} kind a key of OBSTACLES
 * @param {{held?: object, pace?: string|null}} plan the member's `proficiency.held` and pace pick
 * @returns {{covers: Array<"fail"|"botch">, parts: Array<{key: "proficiency"|"gear"|"pace", name?: string, met: boolean}>}|null}
 */
export function liftedFall(kind, plan) {
  const covers = [];
  let parts = null;
  for (const which of ["fail", "botch"]) {
    const read = obstacleOutcome(kind, which);
    const exemption = read?.falls && read.unless ? exemptFrom(read.unless, plan) : null;
    if (!exemption?.exempt) continue;
    covers.push(which);
    parts ??= exemption.parts;
  }
  return covers.length ? { covers, parts } : null;
}

/**
 * The words of the outcome row a member's record points at, read from the
 * table as it stands now, so a Judge's later override reaches a throw already
 * recorded. A record with no pointer, or a row the table no longer holds,
 * answers null.
 *
 * @param {{kind?: string, which?: string}|null} [ref] the `outcomeRow` a record keeps
 * @returns {string|null}
 */
export function outcomeWords(ref) {
  if (!ref?.kind || !ref?.which) return null;
  return obstacleOutcome(ref.kind, ref.which)?.text ?? null;
}

/**
 * Where an outcome came from, for its tooltip: the page the table was imported
 * from, a Judge's override (which holds no page), or an empty string while
 * nothing is imported.
 * @param {{text: string}|null} outcome an `obstacleOutcome` result
 */
export function outcomeProvenance(outcome) {
  if (!outcome) return "";
  const cite = citeOf(FORMATION_DOC, OUTCOMES_TABLE);
  return cite
    ? game.i18n.format("ACKS-FORMATION.chat.cadenceFrom.import", { cite })
    : game.i18n.localize("ACKS-FORMATION.chat.cadenceFrom.override");
}

/**
 * What an adventurer with no climbing proficiency throws against at this
 * obstacle: the target, `false` where the table says none may try, or null
 * until the table is imported. A Judge's override is free text, so a figure
 * that is no positive number reads as not imported.
 *
 * @param {string} kind a key of OBSTACLES
 * @returns {number|false|null}
 */
export function adventuringTarget(kind) {
  const cell = formationValue("spelunking")?.adventuring?.[kind];
  if (cell === false) return false;
  const n = cell == null || cell === "" ? NaN : Number(cell);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Whether the climber is helpless while crossing this obstacle: the grid's
 * own row, or null until the table holds it. Only a boolean counts, so a
 * Judge's override that is no boolean reads as not imported.
 *
 * @param {string} kind a key of OBSTACLES
 * @returns {boolean|null}
 */
export function obstacleVulnerable(kind) {
  const cell = formationValue("spelunking")?.vulnerable?.[kind];
  return typeof cell === "boolean" ? cell : null;
}

/**
 * The natural results of the throw that are a botch at this obstacle, the
 * grid's own row: `{min, max}`, or null until the table holds it. Only a pair
 * of whole numbers from 1 up, the first not above the second, counts; a single
 * face is a band with both ends the same.
 *
 * @param {string} kind a key of OBSTACLES
 * @returns {{min: number, max: number}|null}
 */
export function botchBand(kind) {
  const cell = formationValue("spelunking")?.botchBand?.[kind];
  const whole = (v) => {
    const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
    return Number.isInteger(n) ? n : null;
  };
  const min = whole(cell?.min);
  const max = whole(cell?.max);
  return min !== null && max !== null && min >= 1 && max >= min ? { min, max } : null;
}

/**
 * The speeds a rate is a share of, the module's names for the speeds a grid cell
 * can name (`importer/formation-binding.mjs` `PROGRESS_SPEED_WORDS`): a
 * member's combat speed and running speed in feet per round.
 */
export const PROGRESS_SPEEDS = Object.freeze(["combat", "run"]);

/**
 * The rate a climber moves at on this obstacle, from the grid: `{share, speed}`,
 * a share of one of the member's own speeds (`PROGRESS_SPEEDS`), or null until
 * the table holds it. `which` is `"success"` for a made throw or `"fail"` for
 * the failed-throw cell that still moves the climber, which the grid prints for
 * one obstacle only; every other obstacle answers null for it. A Judge's
 * override is free text, so only a share above zero and a named speed count.
 *
 * @param {string} kind a key of OBSTACLES
 * @param {"success"|"fail"} [which]
 * @returns {{share: number, speed: string}|null}
 */
export function progressRate(kind, which = "success") {
  const cell = formationValue("spelunking")?.progress?.[kind]?.[which];
  const share = typeof cell?.share === "string" && cell.share.trim() !== "" ? Number(cell.share) : cell?.share;
  if (!Number.isFinite(share) || share <= 0 || !PROGRESS_SPEEDS.includes(cell?.speed)) return null;
  return { share, speed: cell.speed };
}

/** The feet one throw covers, or null until the table is imported. */
export function stretchFeet() {
  const n = Number(formationValue("spelunking")?.stretchFeet);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * The throws a distance demands, one per stretch. Null until the stretch one
 * throw covers is imported.
 */
export function throwsFor(feet) {
  const stretch = stretchFeet();
  return stretch === null ? null : Math.max(1, Math.ceil((Number(feet) || 0) / stretch));
}

/**
 * What this member faces at this obstacle.
 *
 * @param {object} o
 * @param {string} o.kind        a key of OBSTACLES
 * @param {boolean} o.proficient has Climbing or Mountaineering
 * @param {number|null} o.classThrow the proficient climber's own throw, if known
 * @param {boolean} o.ropeFixed   a rope is fixed to the face
 * @returns {{permitted: boolean, target: number|null, reason: string|null, obstacle: object, proficient: boolean}}
 *   `proficient` is the input as a boolean: the general rule's succeeding edge is
 *   the proficient thrower's alone (`readThrow`)
 */
export function obstaclePlan({ kind, proficient = false, classThrow = null, ropeFixed = false } = {}) {
  // A fixed rope turns the sheer climb into the easy one; it changes no other obstacle.
  const effective = ropeFixed && kind === "sheerClimb" ? "easyClimb" : kind;
  const obstacle = OBSTACLES[effective];
  const skilled = proficient === true;
  if (!obstacle) return { permitted: false, target: null, reason: "unknown", obstacle: null, proficient: skilled };

  if (proficient) {
    // A proficient climber throws against their own class value; with none
    // recorded the plan says `needsClassThrow`.
    return classThrow != null
      ? { permitted: true, target: classThrow, reason: null, obstacle, effective, proficient: skilled }
      : { permitted: true, target: null, reason: "needsClassThrow", obstacle, effective, proficient: skilled };
  }
  const open = adventuringTarget(effective);
  // Not imported is its own answer: neither refused nor rolled.
  if (open === null) return { permitted: false, target: null, reason: "notImported", obstacle, effective, proficient: skilled };
  if (open === false) return { permitted: false, target: null, reason: "notPermitted", obstacle, effective, proficient: skilled };
  return { permitted: true, target: open, reason: null, obstacle, effective, proficient: skilled };
}

/**
 * Read one throw's result against a plan, testable without dice. A miss
 * answers the imported outcome (`obstacleOutcome`, null while not imported)
 * and `ends`: whether the climber's attempt stops here, which it does on a
 * fall and on an outcome nobody imported. Whether a miss that names no fall
 * still covers ground is not in `ends`; `obstacleStep` answers it.
 *
 * The natural result is read before the target: a result inside the obstacle's
 * imported botch band is a miss whatever the total reaches, and reads the
 * botch row. With no band imported no natural result is a botch and the target
 * alone decides the miss. `vulnerable` is the obstacle's imported helplessness,
 * null while not imported.
 *
 * A fall that names an exemption (`outcome.unless`) is lifted for a member who
 * meets it (`exemptFrom` on the plan's `held` and `pace`): the outcome comes back
 * with `falls` false, so the miss is the stalled one `obstacleStep` reads, and
 * `lifted` carries the parts of the exemption. A plan's `leaderFace`, the
 * natural result at or below which the mountaineer's own throw fails, replaces
 * the target as what decides that member's miss; the botch band still reads first.
 *
 * Past the botch band the general rule's edges read the natural result
 * (`autoVerdict`, the succeeding edge for a plan whose `proficient` is true):
 * the failing edge is a miss and the succeeding edge a make whatever the total,
 * the leader's face and the target; between them, or with nothing imported,
 * the leader's face or the target decides as before.
 */
export function readThrow({ plan, natural, total }) {
  if (!plan?.permitted || plan.target == null) return { ok: false, outcome: null };
  const kind = plan.effective ?? plan.kind;
  const vulnerable = obstacleVulnerable(kind);
  const band = botchBand(kind);
  const botch = band !== null && Number.isFinite(natural) && natural >= band.min && natural <= band.max;
  const faceMax = Number.isFinite(plan.leaderFace?.naturalMax) && Number.isFinite(natural) ? plan.leaderFace.naturalMax : null;
  const auto = autoVerdict(natural, { proficient: plan.proficient });
  const success = !botch && (auto ?? (faceMax !== null ? natural > faceMax : total >= plan.target));
  if (success) return { ok: true, success: true, outcome: "progress", ends: false, botch: false, vulnerable };
  const which = botch ? "botch" : "fail";
  const read = obstacleOutcome(kind, which);
  const exemption = read?.falls && read.unless ? exemptFrom(read.unless, plan) : null;
  const outcome = exemption?.exempt ? { ...read, falls: false } : read;
  return {
    ok: true,
    success: false,
    outcome,
    outcomeRow: { kind, which },
    ends: outcome == null || outcome.falls,
    botch,
    vulnerable,
    ...(exemption?.exempt ? { lifted: { parts: exemption.parts } } : {}),
  };
}

/**
 * Where one throw leaves a member on the obstacle. Pure: it counts stretches
 * and reads the throw, and knows no distance and no table.
 *
 * - `fell`: the miss names a fall; the stretch is not covered.
 * - `covered`: a stretch is made (a make, or a miss whose outcome says it
 *   `advances`) with more to go.
 * - `across`: the stretch made was the last.
 * - `stalled`: a miss that does not advance, or whose outcome is not imported,
 *   or has no `advances`; the stretch is not covered and the attempt ends
 *   without a throw again.
 *
 * @param {object} o
 * @param {number} [o.covered] stretches covered before this throw
 * @param {number} o.stretches stretches the obstacle takes
 * @param {object} o.read a `readThrow` result
 * @returns {{step: "covered"|"across"|"fell"|"stalled", covered: number}}
 */
export function obstacleStep({ covered = 0, stretches, read } = {}) {
  const so = Math.max(0, Number(covered) || 0);
  if (!read?.ok) return { step: "stalled", covered: so };
  if (!read.success) {
    if (read.outcome?.falls === true) return { step: "fell", covered: so };
    if (read.outcome?.advances !== true) return { step: "stalled", covered: so };
  }
  const now = so + 1;
  return { step: now >= stretches ? "across" : "covered", covered: now };
}

/**
 * Send a party at an obstacle, one member at a time, and report what happened
 * to each. Members who may not attempt it at all are listed as such rather
 * than rolled for. A member's row carries `covered`, the stretches made, and
 * `across`, whether the last was; each attempt carries its `step`.
 *
 * The length is the obstacle's, in feet; left out it is one stretch of the
 * imported table. With the stretch not imported no throw count can be made, so
 * every member is listed as unable to attempt it, naming the table.
 *
 * @param {Array<{actor: Actor, proficient?: boolean, classThrow?: number}>} members
 */
export async function attemptObstacle(members, { kind, ropeFixed = false, feet = stretchFeet() } = {}) {
  const throws = throwsFor(feet);
  const results = [];

  for (const m of members) {
    const plan = throws === null
      ? { permitted: false, target: null, reason: "notImported", obstacle: OBSTACLES[kind] ?? null }
      : obstaclePlan({ kind, proficient: m.proficient, classThrow: m.classThrow, ropeFixed });
    if (!plan.permitted || plan.target == null) {
      results.push({ name: m.actor?.name, plan, blocked: true });
      continue;
    }
    // Every stretch is its own throw. A fall ends the climb, and so does a miss
    // that covers no ground: that stretch is not thrown again.
    const attempts = [];
    let covered = 0;
    let across = false;
    for (let i = 0; i < throws; i++) {
      const { roll, natural } = await rollThrow();
      const read = readThrow({ plan, natural, total: roll.total });
      const stepped = obstacleStep({ covered, stretches: throws, read });
      covered = stepped.covered;
      across = stepped.step === "across";
      attempts.push({ ...read, step: stepped.step, natural, total: roll.total, roll });
      if (stepped.step === "fell" || stepped.step === "stalled" || across) break;
    }
    results.push({ name: m.actor?.name, plan, attempts, covered, across, blocked: false });
  }

  await postToJudges({
    flavor: feet == null
      ? game.i18n.localize(OBSTACLES[kind]?.label ?? `${LANG_PREFIX}.unknown`)
      : game.i18n.format(`${LANG_PREFIX}.flavor`, {
        obstacle: game.i18n.localize(OBSTACLES[kind]?.label ?? `${LANG_PREFIX}.unknown`),
        feet,
      }),
    content: `<ul class="acks-extras-obstacle-results">${results.map((r) => {
      if (r.blocked) {
        // A table nobody imported gives the refusal no words.
        const why = r.plan.reason === "notImported" ? "" : game.i18n.localize(`${LANG_PREFIX}.reason.${r.plan.reason}`);
        return `<li><strong>${r.name}</strong>${why ? ` — ${why}` : ""}</li>`;
      }
      const last = r.attempts[r.attempts.length - 1];
      // The imported words are free text from the Judge's book or override, so
      // they are escaped; the tooltip says which of the two, and is empty
      // while nothing is imported.
      const said = last.success
        ? game.i18n.localize(`${LANG_PREFIX}.outcome.progress`)
        : `<span data-tooltip-text="${foundry.utils.escapeHTML(outcomeProvenance(last.outcome))}">`
          + `${foundry.utils.escapeHTML(last.outcome?.text ?? game.i18n.localize(`${LANG_PREFIX}.outcome.missed`))}</span>`;
      // A face of several stretches says how far a member who is not across got.
      const reach = throws > 1 && !r.across
        ? ` <span>${game.i18n.format(`${LANG_PREFIX}.covered`, { covered: r.covered, stretches: throws })}</span>`
        : "";
      return `<li><strong>${r.name}</strong> — ${said}` +
        ` <span>(${r.attempts.map((a) => a.total).join(", ")})</span>${reach}</li>`;
    }).join("")}</ul>`,
    rolls: results.flatMap((r) => (r.attempts ?? []).map((a) => a.roll)),
  });

  return results;
}

/** Names this module answers to, for a caller binding its own UI. */
export const OBSTACLE_KEYS = Object.keys(OBSTACLES);
export { MODULE_ID };
