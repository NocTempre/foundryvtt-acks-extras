// @ts-check
/* global game */
/**
 * The repair tool's Foundry half: the walk every check shares, the runner a GM
 * drives, and the report whispered to the GMs after a fix. Registration and the
 * scan → fix → rescan rule are `repair-logic.mjs`; the window is
 * `apps/repair-app.mjs`.
 */
import { LANG_PREFIX } from "./constants.mjs";
import { docOf, escape as esc, makeLoc } from "./util.mjs";
import { postToJudges } from "./roll-audience.mjs";
import { progressBar } from "../importer/progress.mjs";
import { FAILURE, fixCheck, getRepairCheck, repairChecks, scanCheck } from "./repair-logic.mjs";

export { FAILURE, danglingRefCheck, fixEach, getRepairCheck, registerRepairCheck, repairChecks } from "./repair-logic.mjs";
export { worldActors } from "./record-holders.mjs";

/** @typedef {import("./repair-logic.mjs").Finding} Finding */
/** @typedef {Awaited<ReturnType<typeof scanCheck>>} ScanResult */
/** @typedef {Finding & {summary?: string | null}} FixedFinding a finding the rescan no longer reports */
/** @typedef {Finding & {why?: string, error?: string | null}} FailedFinding a finding still reported, with why */
/** @typedef {{id: string, fixed: FixedFinding[], failed: FailedFinding[]}} RepairOutcome */

const loc = makeLoc(LANG_PREFIX);

/** Every reason a fix can fail, as text. */
const FAILURE_VALUES = /** @type {readonly string[]} */ (Object.values(FAILURE));

/** @returns {typeof game.user | null} the seat's user, null before the game has one */
function seatUser() {
  return typeof game === "undefined" ? null : game.user;
}

/** Throws for a non-GM: every check reads the whole world and every fix writes it. */
function requireGM() {
  if (!seatUser()?.isGM) throw new Error(loc("repair.gmOnly"));
}

/**
 * Scan every check, or those named in `only`, under a progress bar that names each. GM only.
 * @param {{only?: string | Iterable<string> | null}} [options]
 * @returns {Promise<ScanResult[]>}
 */
export async function scanRepairs({ only = null } = {}) {
  requireGM();
  /** @type {ScanResult[]} */
  const out = [];
  const checks = repairChecks({ only });
  const bar = progressBar(loc("repair.scanning"), checks.length);
  try {
    for (const check of checks) {
      const label = game.i18n.localize(check.label);
      bar.note(label);
      out.push(await scanCheck(check));
      bar.step(label);
    }
  } finally {
    bar.finish();
  }
  return out;
}

/**
 * Fix the findings of one check named by `keys`, taken from a fresh scan, then
 * rescan it and whisper the outcome to the GMs. A key the fresh scan no longer
 * reports is returned in `gone` and left alone. A check that can `recheck` is
 * read for these keys alone, both times, so its `rescan` says nothing of the
 * other findings. GM only.
 * @param {string} id
 * @param {Iterable<string | number> | null | undefined} keys
 * @param {{report?: boolean}} [options]
 * @returns {Promise<RepairOutcome & {gone: string[], rescan: ScanResult}>}
 */
export async function fixRepairs(id, keys, { report = true } = {}) {
  requireGM();
  const check = getRepairCheck(id);
  if (!check?.fix) throw new Error(`repair: "${id}" is not a fixable check`);
  const wanted = new Set([...(keys ?? [])].map(String));
  const fresh = await scanCheck(check, [...wanted]);
  if (fresh.error) return { id, fixed: [], failed: [], gone: [], rescan: fresh };
  const found = new Set(fresh.findings.map((f) => f.key));
  const gone = [...wanted].filter((k) => !found.has(k));
  const chosen = fresh.findings.filter((f) => f.fixable && wanted.has(f.key));
  const fixedBy = /** @type {RepairOutcome & {rescan: ScanResult}} */ (await fixCheck(check, chosen));
  const outcome = { ...fixedBy, gone };
  if (report && (outcome.fixed.length || outcome.failed.length)) await postRepairReport([outcome]);
  return outcome;
}

/**
 * A failure's reason, as the report and the window print it.
 * @param {{why?: unknown, error?: string | null} | null | undefined} entry
 * @returns {string}
 */
export function failureText(entry) {
  const why = typeof entry?.why === "string" && FAILURE_VALUES.includes(entry.why) ? entry.why : FAILURE.still;
  const base = loc(`repair.failure.${why}`);
  return entry?.error ? `${base} ${entry.error}` : base;
}

/**
 * A subject as a link while it exists, as its name once it does not.
 * @param {Finding} finding
 * @returns {string}
 */
function subject(finding) {
  return docOf(finding.uuid) ? `@UUID[${finding.uuid}]{${esc(finding.name)}}` : esc(finding.name);
}

/**
 * Whisper fix outcomes to the GMs: per check, each finding fixed and each that
 * failed with its reason, linked to its subject.
 * @param {RepairOutcome[]} outcomes
 */
export async function postRepairReport(outcomes) {
  /** @type {string[]} */
  const sections = [];
  for (const o of outcomes) {
    const check = getRepairCheck(o.id);
    const lines = [

      ...o.fixed.map((f) => `<li>${subject(f)}: ${esc(f.summary || f.detail)}</li>`),
      ...o.failed.map((f) => `<li class="acks-extras-repair-failed">${subject(f)}: ${esc(failureText(f))}</li>`),
    ];
    sections.push([
      `<h4>${esc(check ? game.i18n.localize(check.label) : o.id)}</h4>`,
      `<p>${esc(loc("repair.report.counts", { fixed: o.fixed.length, failed: o.failed.length }))}</p>`,
      `<ul>${lines.join("")}</ul>`,
    ].join(""));
  }
  if (!sections.length) return null;
  return postToJudges({ content: `<div class="acks-extras-repair-report"><h3>${esc(loc("repair.report.title"))}</h3>${sections.join("")}</div>` });
}
