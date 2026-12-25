// @ts-check
/**
 * The repair registry and its runner, Foundry-free. A feature registers each
 * kind of damaged data it knows how to find; the runner scans a check, fixes
 * the findings the Judge chose, and rescans it, so a fix is judged by what the
 * world holds afterwards rather than by what the fix reported. `repair.mjs` is
 * the Foundry half: the world walks, the report, the entry points.
 */

/**
 * @typedef {object} RawFinding  What a scan reports; any further members ride along.
 * @property {string | number | null} [key]  unique within the check
 * @property {string | null} [uuid]
 * @property {string | number | null} [name]
 * @property {string | number | null} [detail]
 * @property {boolean} [fixable]
 * @property {string | number | null} [reason]
 */

/**
 * @typedef {object} Finding  A scanned finding as the runner holds it.
 * @property {string} key
 * @property {string | null} uuid
 * @property {string} name
 * @property {string} detail
 * @property {boolean} fixable
 * @property {string | null} reason
 */

/**
 * @typedef {object} FixResult  What a fix reports per finding it was handed.
 * @property {string | number | null} [key]
 * @property {boolean} [ok]
 * @property {string | number | null} [summary]
 * @property {string | number | null} [error]
 */

/**
 * @typedef {object} RepairSpec
 * @property {string} id  `<feature>.<name>`
 * @property {string | null} [label]  i18n key naming what the check looks for
 * @property {string | null} [hint]  i18n key saying what its fix does
 * @property {() => Promise<(RawFinding | null | undefined)[]> | (RawFinding | null | undefined)[]} scan  read-only; findings `{key, uuid, name, detail, fixable?, reason?}`, `key` unique within the check
 * @property {((findings: Finding[]) => Promise<(FixResult | null | undefined)[] | null | undefined>) | null} [fix]  resolves to `{key, ok, summary?, error?}` per finding it was handed
 * @property {((keys: string[]) => Promise<(RawFinding | null | undefined)[]>) | null} [recheck]  the scan's findings among `keys` alone, for a check whose scan is long; a fix then reads no more than what it was asked to mend
 * @property {number} [order]  sort position inside its feature
 * @property {() => boolean | undefined} [requires]  false hides the check
 */

/**
 * @typedef {object} RepairCheck  A registered check.
 * @property {string} id
 * @property {string} feature
 * @property {string} label
 * @property {string} hint
 * @property {RepairSpec["scan"]} scan
 * @property {NonNullable<RepairSpec["fix"]> | null} fix
 * @property {NonNullable<RepairSpec["recheck"]> | null} recheck
 * @property {number} order
 * @property {() => boolean | undefined} requires
 */

/** @type {Map<string, RepairCheck>} */
const _checks = new Map();

/** Why a chosen finding was not fixed. */
export const FAILURE = Object.freeze({
  /** The fix reported success and the rescan still finds it. */
  still: "still",
  /** The fix reported that it could not. */
  refused: "refused",
  /** The fix threw before reporting anything. */
  threw: "threw",
  /** The rescan threw, so nothing can be confirmed. */
  unverified: "unverified",
});

/**
 * The text of a thrown value.
 * @param {unknown} err
 * @returns {string}
 */
function message(err) {
  const carried = typeof err === "object" && err !== null && "message" in err ? err.message : undefined;
  const shown = carried ?? err ?? "";
  if (typeof shown === "string" || typeof shown === "number" || typeof shown === "boolean" || typeof shown === "bigint") return String(shown);
  return Object.prototype.toString.call(shown);
}

/**
 * Register one check. Ids are unique; a second registration of an id throws.
 * A check with no `fix` is report-only: its findings are listed, never offered.
 *
 * @param {RepairSpec} spec
 * @returns {RepairCheck} the registered check
 */
export function registerRepairCheck({ id, label, hint = "", scan, fix = null, recheck = null, order = 0, requires = () => true }) {
  if (typeof id !== "string" || !/^[\w-]+\.[\w-]+$/u.test(id)) throw new Error(`repair: check id "${id}" is not <feature>.<name>`);
  if (_checks.has(id)) throw new Error(`repair: check "${id}" is already registered`);
  if (typeof scan !== "function") throw new Error(`repair: check "${id}" has no scan`);
  const check = Object.freeze({
    id,
    feature: id.slice(0, id.indexOf(".")),
    label: label ?? id,
    hint: hint ?? "",
    scan,
    fix: typeof fix === "function" ? fix : null,
    recheck: typeof recheck === "function" ? recheck : null,
    order: Number.isFinite(order) ? order : 0,
    requires: typeof requires === "function" ? requires : () => true,
  });
  _checks.set(id, check);
  return check;
}

/**
 * The check registered under `id`, or null.
 * @param {string} id
 * @returns {RepairCheck | null}
 */
export const getRepairCheck = (id) => _checks.get(id) ?? null;

/**
 * Every check whose `requires` holds, by feature, then order, then id.
 * `only` limits the list to those ids: a list of them, or one id as a string
 * (a string is never spread into its characters).
 * @param {{only?: string | Iterable<string> | null}} [options]
 * @returns {RepairCheck[]}
 */
export function repairChecks({ only = null } = {}) {
  const wanted = only ? new Set(typeof only === "string" ? [only] : only) : null;
  return [..._checks.values()]
    .filter((c) => !wanted || wanted.has(c.id))
    .filter((c) => {
      try {
        return c.requires() !== false;
      } catch {
        return false;
      }
    })
    .sort((a, b) => a.feature.localeCompare(b.feature) || a.order - b.order || a.id.localeCompare(b.id));
}

/** Drop every registration (tests). */
export function resetRepairChecks() {
  _checks.clear();
}

/**
 * Scan one check. A scan that throws reports its error with no findings, so one
 * broken check never takes the others down. Keys are strings and unique; a
 * finding of a report-only check is never fixable.
 * With `keys`, a check that can `recheck` reads those findings' subjects alone.
 * @param {RepairCheck} check
 * @param {string[] | null} [keys]
 * @returns {Promise<{id: string, findings: Finding[], error: string|null}>}
 */
export async function scanCheck(check, keys = null) {
  /** @type {unknown} */
  let raw;
  try {
    raw = await (keys && check.recheck ? check.recheck(keys) : check.scan());
  } catch (error) {
    return { id: check.id, findings: [], error: message(error) || "error" };
  }
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {Finding[]} */
  const findings = [];
  /** @type {(RawFinding | null | undefined)[]} */
  const scanned = Array.isArray(raw) ? raw : [];
  for (const f of scanned) {
    if (f?.key == null) continue;
    const key = String(f.key);
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({
      ...f,
      key,
      uuid: f.uuid ?? null,
      name: String(f.name ?? ""),
      detail: String(f.detail ?? ""),
      fixable: Boolean(check.fix) && f.fixable !== false,
      reason: f.reason ? String(f.reason) : null,
    });
  }
  return { id: check.id, findings, error: null };
}

/**
 * Fix the chosen findings of one check, then rescan it. The rescan decides:
 * a finding it no longer reports is fixed, whatever the fix said, and one it
 * still reports has failed, whatever the fix said. Unfixable findings are
 * never handed to the fix.
 *
 * @param {RepairCheck} check
 * @param {(Finding | null | undefined)[] | null | undefined} findings
 * @returns {Promise<{id: string, fixed: object[], failed: object[], rescan: Awaited<ReturnType<typeof scanCheck>>}>}
 *   `failed` entries carry `why` (a FAILURE value) and `error`
 */
export async function fixCheck(check, findings) {
  if (!check.fix) throw new Error(`repair: check "${check.id}" is report-only`);
  /** @type {Finding[]} */
  const chosen = (findings ?? []).filter(isFixable);
  /** @type {(FixResult | null | undefined)[]} */
  let results = [];
  /** @type {string | null} */
  let threw = null;
  if (chosen.length) {
    try {
      results = (await check.fix(chosen)) ?? [];
    } catch (error) {
      threw = message(error) || "error";
    }
  }
  /** @type {Map<string, FixResult>} */
  const byKey = new Map();
  for (const r of Array.isArray(results) ? results : []) {
    if (r?.key != null) byKey.set(String(r.key), r);
  }
  const rescan = await scanCheck(check, chosen.map((f) => f.key));
  const still = new Set(rescan.findings.map((f) => f.key));
  /** @type {object[]} */
  const fixed = [];
  /** @type {object[]} */
  const failed = [];
  for (const f of chosen) {
    const r = byKey.get(f.key);
    if (rescan.error) failed.push({ ...f, why: FAILURE.unverified, error: rescan.error });
    else if (!still.has(f.key)) fixed.push({ ...f, summary: r?.summary ? String(r.summary) : null });
    else failed.push(failureOf(f, r, threw));
  }
  return { id: check.id, fixed, failed, rescan };
}

/**
 * A finding the rescan still reports, with why it failed.
 * @param {Finding} f
 * @param {FixResult | undefined} r  what the fix reported for it
 * @param {string | null} threw  what the fix threw, if it did
 * @returns {object}
 */
function failureOf(f, r, threw) {
  if (threw && !r) return { ...f, why: FAILURE.threw, error: threw };
  if (r?.ok === false) return { ...f, why: FAILURE.refused, error: r.error ? String(r.error) : null };
  return { ...f, why: FAILURE.still, error: null };
}

/**
 * Whether a handed finding is one the fix is offered.
 * @param {Finding | null | undefined} f
 * @returns {f is Finding}
 */
function isFixable(f) {
  return Boolean(f?.fixable);
}

/**
 * Run `fn` on each finding in turn, turning a throw into a refused result, so
 * one bad document leaves the rest of the batch to run.
 * @param {Finding[]} findings
 * @param {(finding: Finding) => unknown} fn
 * @returns {Promise<{key: string, ok: boolean, summary?: string | null, error?: string}[]>}
 */
export async function fixEach(findings, fn) {
  /** @type {{key: string, ok: boolean, summary?: string | null, error?: string}[]} */
  const results = [];
  for (const f of findings) {
    try {
      const summary = await fn(f);
      results.push({ key: f.key, ok: true, summary: typeof summary === "string" ? summary : null });
    } catch (error) {
      results.push({ key: f.key, ok: false, error: message(error) || "error" });
    }
  }
  return results;
}

/**
 * A check for the commonest damage: a stored reference to a document that is
 * gone. `collect` lists every reference worth testing as a candidate finding,
 * `live` says whether one still resolves, and `clear` unlinks one that does
 * not.
 *
 * @param {Omit<RepairSpec, "scan" | "fix"> & {
 *   collect: () => Promise<RawFinding[] | null | undefined> | RawFinding[] | null | undefined,
 *   live: (candidate: RawFinding) => Promise<boolean> | boolean,
 *   clear: (finding: Finding) => Promise<unknown>
 * }} spec the `registerRepairCheck` fields other than scan and fix, and `collect` (candidate findings), `live`, `clear`
 * @returns {RepairSpec} a spec for `registerRepairCheck`
 */
export function danglingRefCheck({ collect, live, clear, ...spec }) {
  return {
    ...spec,
    scan: async () => {
      /** @type {RawFinding[]} */
      const out = [];
      for (const candidate of (await collect()) ?? []) {
        if (!(await live(candidate))) out.push(candidate);
      }
      return out;
    },
    fix: (findings) => fixEach(findings, clear),
  };
}
