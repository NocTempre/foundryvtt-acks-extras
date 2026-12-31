/**
 * One seat of a world: a browser context joined through `/join` as one user,
 * its page ready. `openSeat` takes a Playwright browser, so a scratch script
 * opens a seat the way the specs do.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { isRuntimePath } from "../walk-results.mjs";
import { blocked, commonGitDir, machine, ROOT } from "./env.mjs";
import { watchFaults } from "./import-faults.mjs";

/** How long a world may take to load. A node reads the module through a share, so a busy machine slows it. */
const LOAD_MS = 180_000;
/** A page is settled once no window has opened or closed for this long: a window a module opens after the world is ready is let to appear. */
const SETTLE_MS = 2500;

/** The removers of the seats this process still holds, run on exit so a script that never closes its seat leaves no marker. */
const liveSeats = new Set();
let seatExitHooked = false;

/** A host, port or session as a file-name part: lower-case letters, digits, dots and dashes, anything else an underscore. */
const fileSafe = (s) => String(s).toLowerCase().replaceAll(/[^a-z0-9.-]/g, "_");

/**
 * Where the seat records live (`markSeat`): `acks-seats` in the repository's
 * git common directory, which every worktree of it shares, so the session
 * board reads one place whichever checkout a script ran from. Null where git
 * cannot say; asked once.
 */
let seatRoot;
function seatDir() {
  if (seatRoot === undefined) {
    const common = commonGitDir();
    seatRoot = common ? path.join(common, "acks-seats") : null;
  }
  return seatRoot;
}

/**
 * Record a joined seat for the session board and return the function that
 * removes the record, or null where `dir` is null or `origin` is no URL.
 *
 * While the seat is joined, `seats/<pid>-<port>.json` under `dir` names the
 * server's host, the user, the Claude session (`CLAUDE_CODE_SESSION_ID`), the
 * port and the pid; a seat with no port of its own gives its name there.
 * `nodes/<host>__<session>.json` keeps the last time that
 * session joined or left a seat on that host; the remover stamps it as the
 * seat leaves. The records are advisory: no write or removal here throws into
 * a walk, and a marker a killed process left is told by its dead pid.
 * Exported for the toolchain suite, which passes a scratch `dir`.
 */
export function markSeat({ dir = seatDir(), origin, user, port, session = process.env.CLAUDE_CODE_SESSION_ID || null, pid = process.pid, now = () => new Date() }) {
  let host;
  try { host = new URL(origin).host; } catch { return null; }
  if (!dir || !host) return null;
  const seatFile = path.join(dir, "seats", `${pid}-${fileSafe(port)}.json`);
  const nodeFile = path.join(dir, "nodes", `${fileSafe(host)}__${fileSafe(session ?? "none")}.json`);
  const write = (file, data) => {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(data));
      fs.renameSync(tmp, file);
    } catch { /* advisory: the board shows less, the walk goes on */ }
  };
  const startedAt = now().toISOString();
  write(seatFile, { host, user, session, port, pid, startedAt });
  write(nodeFile, { host, session, user, at: startedAt });
  let removed = false;
  const unmark = () => {
    if (removed) return;
    removed = true;
    liveSeats.delete(unmark);
    try { fs.rmSync(seatFile, { force: true }); } catch { /* advisory */ }
    write(nodeFile, { host, session, user, at: now().toISOString() });
  };
  liveSeats.add(unmark);
  if (!seatExitHooked) {
    seatExitHooked = true;
    process.on("exit", () => { for (const u of [...liveSeats]) u(); });
  }
  return unmark;
}

/** Logged errors and warnings that are not a failure, by their exact text. */
export const ALLOWED = new Set();
/** How many console entries a seat's ring keeps. */
const RING_MAX = 400;
/** The ring of each browser context, so a second window of a seat writes to the seat's own. */
const rings = new WeakMap();

/**
 * The console ring of a context, made on first ask: every console message and
 * page error of every page recorded into it, oldest dropped past `RING_MAX`.
 * An entry is `{ n, ms, type, text, at, win }`: `n` counts entries from 0 and
 * never repeats, so "since this count" survives the drops; `ms` is the time
 * since the ring was made; `at` is `path:line` of where the page logged it
 * (the origin is left off), null where Playwright gives none; `win` names the
 * window. `mark()` is the count now, `since(n)` the entries from that count,
 * and `format` renders entries as text, one line each.
 * @param {import("@playwright/test").BrowserContext} context
 * @returns {{ log: object[], mark: () => number, since: (from: number) => object[], add: (entry: object) => void, format: (entries: object[]) => string }}
 */
export function ringOf(context) {
  if (!rings.has(context)) {
    const t0 = Date.now();
    const log = [];
    let n = 0;
    const ring = {
      log,
      mark: () => n,
      since: (from) => log.filter((e) => e.n >= from),
      add: (entry) => { log.push({ n: n++, ms: Date.now() - t0, ...entry }); if (log.length > RING_MAX) log.shift(); },
      format: (entries) => entries.map((e) => `+${(e.ms / 1000).toFixed(1)}s ${e.type}${e.win ? ` [${e.win}]` : ""} ${String(e.text).slice(0, 4000)}${e.at ? `  (${e.at})` : ""}`).join("\n"),
    };
    rings.set(context, ring);
  }
  return rings.get(context);
}

/** Record `page`'s console messages and page errors into its context's ring, as window `win`. */
export function recordConsole(page, win = "main") {
  const ring = ringOf(page.context());
  page.on("pageerror", (e) => ring.add({ type: "pageerror", text: e.stack?.split("\n").slice(0, 10).join(" | ") || e.message, at: null, win }));
  page.on("console", (m) => {
    const { url, lineNumber } = m.location();
    let at = null;
    if (url) { try { at = `${new URL(url).pathname}:${lineNumber}`; } catch { at = `${url}:${lineNumber}`; } }
    ring.add({ type: m.type(), text: m.text(), at, win });
  });
  return ring;
}

const MODULE_PATH = "/modules/acks-extras/";
const TYPES = /** @type {Record<string, string>} */ ({ ".mjs": "text/javascript", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" });
const relOf = (/** @type {URL} */ url) => decodeURIComponent(url.pathname.split(MODULE_PATH)[1] ?? "");
/** Whether no route reaches a runtime file: the server reads the manifest and compiles the packs at launch, and templates travel by socket. */
export const unrouted = (/** @type {string} */ rel) => rel === "module.json" || rel.startsWith("templates/") || rel.startsWith("packs/");

/** Serve the context this checkout's runtime files wherever a route reaches them (`E2E_SERVE_TREE`); the global setup holds the `unrouted` ones equal. */
export async function routeTree(/** @type {import("@playwright/test").BrowserContext} */ context) {
  const served = (/** @type {string} */ rel) => rel !== "" && isRuntimePath(rel) && !unrouted(rel) && fs.existsSync(path.join(ROOT, rel));
  await context.route((url) => url.pathname.includes(MODULE_PATH) && served(relOf(url)), (route) => {
    const rel = relOf(new URL(route.request().url()));
    return route.fulfill({ body: fs.readFileSync(path.join(ROOT, rel)), contentType: TYPES[path.extname(rel)] ?? "application/octet-stream" });
  });
}

/**
 * Serve the context every file that differs between `commit` and the working
 * tree as it stands in `commit`, and a 404 for one `commit` does not hold.
 * `paths` narrows the files compared to those pathspecs, so a fix's own files
 * go back while every file the fix did not touch loads as it stands now. A
 * pathspec written `<path>=<local file>` serves that file's bytes in its place
 * whatever `commit` holds: a fault planted for this browser alone, which the
 * tree the server shares never sees.
 * Templates travel by socket, which no route reaches.
 */
export async function routeFault(context, commit, paths = process.env.E2E_FAULT_PATHS?.split(",").filter(Boolean)) {
  const git = (...args) => execFileSync("git", args, { cwd: ROOT, maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] });
  const planted = new Map((paths ?? []).filter((p) => p.includes("=")).map((p) => [p.slice(0, p.indexOf("=")), p.slice(p.indexOf("=") + 1)]));
  const reverted = (paths ?? []).filter((p) => !p.includes("="));
  const specs = reverted.length ? reverted : planted.size ? [] : ["scripts", "styles", "lang", "cookbook", "vendor"];
  const changed = new Set(specs.length ? git("diff", "--name-only", "--no-renames", commit, "--", ...specs).toString().split("\n").filter(Boolean) : []);
  for (const rel of planted.keys()) changed.add(rel);
  await context.route((url) => changed.has(relOf(url)), (route) => {
    const rel = relOf(new URL(route.request().url()));
    let body;
    try { body = planted.has(rel) ? fs.readFileSync(planted.get(rel)) : git("show", `${commit}:${rel}`); } catch { return route.fulfill({ status: 404, body: "" }); }
    return route.fulfill({ body, contentType: TYPES[path.extname(rel)] ?? "application/octet-stream" });
  });
}

/**
 * Join the world as `user`, or as the first user of `role` (a key of
 * `CONST.USER_ROLES`), and return the seat once its page has settled:
 * `{ name, user, page, errors, console, faults, close }`. Blocks where no such user is
 * on the join form, where that user is already seated, and where the world
 * refuses the join or does not load.
 *
 * `errors` fills with every uncaught error, rejection and logged error from
 * before the page's first script, so a throw ahead of `init` is in it, and a
 * reader empties it as it reads.
 *
 * `console` is the seat's ring (`ringOf`): the last 400 console messages of
 * every type and page errors, with their time and place, recorded from before
 * the page's first script and never emptied by a reader. Foundry logs
 * `ui.notifications` to the console by default, so its warnings and errors are
 * in it. The per-test fixture (`fixtures.mjs`) attaches a test's entries as
 * `console-<seat>` when the test ends other than expected, leaves something
 * wrong or runs under `E2E_DRAFT`, and the reporter appends them to the details
 * log it prints.
 *
 * `faults` is what the seat's pages say went wrong in an import, every one kept
 * (`watchFaults`, import-faults.mjs).
 * @param {import("@playwright/test").Browser} browser
 * @param {{name: string, user?: string, role?: string, fault?: string|null}} seat `name` is what the seat's record and messages call it.
 */
export async function openSeat(browser, { name, user, role, fault = process.env.E2E_FAULT || null }) {
  const { origin } = machine();
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, serviceWorkers: "block" });
  const errors = [];
  let unmark = null;
  const close = async () => {
    unmark?.();
    await context.close();
  };
  try {
    if (fault) await routeFault(context, fault);
    else if (process.env.E2E_SERVE_TREE) await routeTree(context);
    // The importer's first-run window opens at `ready` on a profile that has dismissed nothing, and how long after
    // depends on the node's speed, so settling cannot catch it; the seat's own client setting keeps it from opening.
    await context.addInitScript(() => {
      // A new page's first, blank document has no origin, and so no storage: reaching for it throws.
      if (globalThis.origin === "null") return;
      localStorage.setItem("acks-extras.gettingStartedDismissed", "true");
      // The canvas draws at the lowest frame rate Foundry's own settings offer: without a graphics card each frame is
      // processor time taken from the server beside it.
      localStorage.setItem("core.maxFPS", "10");
    });
    const faults = watchFaults(context);
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    const ring = recordConsole(page);

    await page.goto(`${origin}/join`);
    // A new world starts Foundry's welcome tour, whose overlay takes every click: each in-world tour is marked done (progress = its step count) before the join reads `core.tourProgress`.
    await page.evaluate(async (tours) => localStorage.setItem("core.tourProgress", JSON.stringify({ core: Object.fromEntries(await Promise.all(Object.entries(tours).map(async ([id, file]) => [id, (await (await fetch(`tours/${file}.json`)).json()).steps.length]))) })), { welcome: "welcome", uiOverview: "ui-overview", sidebar: "sidebar", canvasControls: "canvas-controls" });
    const form = page.locator("select[name=userId]");
    await form.locator("option[value]:not([value=''])").first().waitFor({ state: "attached", timeout: 30_000 })
      .catch(() => blocked("the join form lists no user: is a world running"));
    const found = await page.evaluate((want) => {
      const hit = [...game.users].find((u) => (want.user ? u.name === want.user : u.role === CONST.USER_ROLES[want.role]));
      return hit ? { id: hit.id, name: hit.name } : null;
    }, { user, role });
    if (!found) blocked(`the world has no user for the ${name} seat`);
    if (await form.locator(`option[value="${found.id}"]`).isDisabled()) blocked(`the ${name} seat's user is already in the world`);
    await form.selectOption(found.id);
    await page.locator("button[name=join]").click();
    // Only the move to /game says the join was taken; how long its files load is LOAD_MS's to judge.
    await page.waitForURL("**/game", { timeout: 30_000, waitUntil: "commit" }).catch(() => blocked(`the world refused the ${name} seat's join`));
    unmark = markSeat({ origin, user: found.name, port: name });
    await page.waitForFunction(() => globalThis.game?.ready && (globalThis.canvas?.ready || !game.scenes.viewed), null, { timeout: LOAD_MS })
      .catch(() => blocked(`the ${name} seat's world did not load`));
    await page.waitForFunction((ms) => {
      const count = foundry.applications.instances.size;
      if (globalThis.__acksWindows?.count !== count) globalThis.__acksWindows = { count, at: performance.now() };
      return performance.now() - globalThis.__acksWindows.at > ms;
    }, SETTLE_MS, { polling: 250, timeout: 30_000 });
    return { name, user: found.name, page, errors, console: ring, faults, close };
  } catch (error) {
    await close();
    if (errors.length) error.message += `; its page's first error: ${errors[0]}`;
    throw error;
  }
}
