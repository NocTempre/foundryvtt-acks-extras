/**
 * The intake ledger's one writer: mints ticket ids and changes rows under a
 * lock, so two sessions triaging at once never mint the same `T-nnnn` and
 * never overwrite each other's write-back. Its read commands answer the
 * questions a session would otherwise read the whole file for.
 *
 *   node ledger.mjs mint <ledger.csv> <rows.csv>
 *       Appends each line of <rows.csv> (every column but `id`, in the
 *       ledger's order; trailing columns after `notes` may be left off) with
 *       the next id, and prints `<id>\t<title>` per row. A batch that would
 *       put the open agent-sourced rows over the ceiling is refused whole.
 *   node ledger.mjs set <ledger.csv> <T-nnnn> <column>=<value> [...]
 *       Changes columns of one row.
 *   node ledger.mjs claim <ledger.csv> <T-nnnn> <label> [--take]
 *       Sets `status` to `claimed` and `claim` to `<label>@<ISO time>`.
 *   node ledger.mjs release <ledger.csv> <T-nnnn>
 *       Clears the claim and puts a `claimed` row back to `new`.
 *   node ledger.mjs ready <ledger.csv>
 *       Prints `<id>\t<source>\t<title>` for each row a session may claim.
 *   node ledger.mjs show <ledger.csv> <T-nnnn>
 *       Prints one row, a `column: value` line per column, archives included.
 *   node ledger.mjs stats <ledger.csv>
 *       Prints opened, closed and open counts and the median claim-to-close
 *       time, by source kind (the source up to its first `:`).
 *
 * A row is open while its status is `new`, `claimed` or `deferred`; every
 * other status is closed. A claim is live while the row is `claimed` and the
 * claim is younger than the lease in `ledger-config.json`. A claim written
 * before this format, `<date> <label>`, dates from that day's midnight UTC; a
 * claim with no time in it never expires. `claim` refuses a live claim under
 * another label unless `--take` is passed, and says whose it took. A row is
 * ready when it is `new`, or `claimed` with an expired claim, and every id in
 * its `blocked_by` names a closed row (an id found only in an archive is
 * closed: archives hold closed rows).
 *
 * `set` moving a row from open to closed stamps `closed_at` and, where the
 * claim's label is not in `notes` yet, appends it there; moving it back to
 * open clears `closed_at`. A ledger whose header lacks a column skips what
 * needs it.
 *
 * The lock is a `<ledger>.lock` directory: creating a directory either succeeds
 * or fails whole on every filesystem the ledger lives on. A run waits up to a
 * minute for it, and takes over a lock older than ten minutes, saying so — a
 * run holds it for milliseconds, so one that old belongs to a process that
 * died. Each write copies the ledger to `<ledger>.bak` first, overwriting the
 * last copy, then writes `<ledger>.tmp` and renames it over the ledger,
 * retrying while Windows reports the file busy, so a reader never sees half a
 * file. Ids continue past the highest in the ledger and in every
 * `ledger-through-v*.csv` beside it. The file's line endings are kept.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WAIT_MS = 60_000;
const STALE_MS = 10 * 60_000;
const OPEN = new Set(["new", "claimed", "deferred"]);
const BUSY = new Set(["EPERM", "EBUSY", "EACCES"]);
const CONFIG_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "ledger-config.json");

/**
 * `ledger-config.json`: the claim lease, which source kinds are agent-made
 * (`agentSources` by name, `agentSourcePatterns` as regexes over the kind),
 * and their open-row ceiling.
 */
const config = (() => {
  let raw = {};
  try { raw = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8")); } catch (error) { if (error.code !== "ENOENT") throw error; }
  const names = new Set(raw.agentSources);
  const patterns = (raw.agentSourcePatterns ?? []).map((p) => new RegExp(p));
  return {
    leaseMs: (raw.claimLeaseHours ?? 24) * 3_600_000,
    isAgentKind: (kind) => names.has(kind) || patterns.some((re) => re.test(kind)),
    ceiling: raw.agentOpenCeiling ?? Infinity,
  };
})();

/**
 * @param {string} msg
 * @returns {never}
 */
function usage(msg) {
  console.error(`ledger: ${msg}`);
  console.error(
    "usage: ledger.mjs mint <ledger.csv> <rows.csv> | set <ledger.csv> <T-nnnn> <column>=<value> ... |\n"
    + "       claim <ledger.csv> <T-nnnn> <label> [--take] | release <ledger.csv> <T-nnnn> |\n"
    + "       ready <ledger.csv> | show <ledger.csv> <T-nnnn> | stats <ledger.csv>",
  );
  process.exit(2);
}

/**
 * Splits one CSV line, honouring double-quoted fields.
 * @param {string} line
 * @returns {string[]}
 */
function parseLine(line) {
  const out = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"' && cur === "") quoted = true;
    else if (ch === ",") { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur);
  return out;
}

const quote = (v) => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
const idNumber = (id) => Number(/^T-(\d+)$/.exec(id)?.[1] ?? 0);
const sourceKind = (source) => source.split(":", 1)[0].trim();
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function withLock(ledger, fn) {
  const lock = `${ledger}.lock`;
  const start = Date.now();
  for (;;) {
    try {
      fs.mkdirSync(lock);
      break;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      let age = 0;
      try { age = Date.now() - fs.statSync(lock).mtimeMs; } catch { continue; }
      if (age > STALE_MS) {
        let owner = "";
        try { owner = fs.readFileSync(path.join(lock, "owner"), "utf8").trim(); } catch {}
        console.error(`ledger: taking over a lock ${Math.round(age / 60_000)} min old${owner ? ` (${owner})` : ""}`);
        fs.rmSync(lock, { recursive: true, force: true });
        continue;
      }
      if (Date.now() - start > WAIT_MS) {
        console.error(`ledger: ${lock} is held; waited ${WAIT_MS / 1000}s. Run again, or remove it if no session is writing.`);
        process.exit(3);
      }
      sleep(200);
    }
  }
  // A refusal inside `fn` exits the process, which skips `finally`; the exit
  // handler drops the lock on that path.
  const drop = () => fs.rmSync(lock, { recursive: true, force: true });
  process.on("exit", drop);
  try {
    fs.writeFileSync(path.join(lock, "owner"), `pid ${process.pid} on ${os.hostname()} at ${new Date().toISOString()}\n`);
    return fn();
  } finally {
    process.off("exit", drop);
    drop();
  }
}

function readLedger(ledger) {
  const text = fs.readFileSync(ledger, "utf8");
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  const header = parseLine(lines[0]);
  if (header[0] !== "id") usage(`${ledger} does not start with an id column`);
  const col = Object.fromEntries(header.map((name, i) => [name, i]));
  return { eol, header, col, rows: lines.slice(1).map(parseLine) };
}

/** Every archived row beside the ledger, as `{ header, row }`. */
function archivedRows(ledger) {
  const dir = path.dirname(ledger);
  const out = [];
  for (const name of fs.readdirSync(dir)) {
    if (!/^ledger-through-v.*\.csv$/.test(name)) continue;
    const lines = fs.readFileSync(path.join(dir, name), "utf8").split(/\r?\n/).filter((l) => l.trim());
    const header = parseLine(lines[0] ?? "");
    for (const line of lines.slice(1)) out.push({ header, row: parseLine(line) });
  }
  return out;
}

function highestId(ledger, rows) {
  let max = Math.max(0, ...rows.map((r) => idNumber(r[0])));
  for (const { row } of archivedRows(ledger)) max = Math.max(max, idNumber(row[0]));
  return max;
}

function write(ledger, { eol, header, rows }) {
  const text = [header, ...rows].map((r) => r.map(quote).join(",")).join(eol) + eol;
  const tmp = `${ledger}.tmp`;
  fs.copyFileSync(ledger, `${ledger}.bak`);
  fs.writeFileSync(tmp, text);
  for (let attempt = 0; ; attempt++) {
    try {
      fs.renameSync(tmp, ledger);
      return;
    } catch (error) {
      if (!BUSY.has(error.code) || attempt >= 25) {
        console.error(`ledger: could not replace ${ledger} (${error.code}); the new text is in ${tmp}, the old in ${ledger}.bak`);
        throw error;
      }
      sleep(200);
    }
  }
}

/** A claim's label and time (ms), or null for an empty claim; time is null when the claim carries none. */
function parseClaim(value) {
  if (!value) return null;
  const at = value.lastIndexOf("@");
  if (at > 0) {
    const time = Date.parse(value.slice(at + 1));
    if (!Number.isNaN(time)) return { label: value.slice(0, at), time };
  }
  const dated = /^(\d{4}-\d{2}-\d{2})\s+(.+)$/.exec(value);
  if (dated) return { label: dated[2], time: Date.parse(`${dated[1]}T00:00:00Z`) };
  return { label: value, time: null };
}

const field = (data, row, name) => (name in data.col ? row[data.col[name]] ?? "" : "");
const isOpen = (status) => OPEN.has(status);

/** The row's claim while it is live, or null. */
function liveClaim(data, row, now = Date.now()) {
  if (field(data, row, "status") !== "claimed") return null;
  const claim = parseClaim(field(data, row, "claim"));
  if (!claim) return null;
  if (claim.time !== null && now - claim.time > config.leaseMs) return null;
  return claim;
}

function findRow(data, id, ledger) {
  if (!/^T-\d+$/.test(id ?? "")) usage("name a ticket id");
  const row = data.rows.find((r) => r[0] === id);
  if (!row) usage(`${id} is not in ${ledger} (an archived row is never changed)`);
  return row;
}

function requireColumns(data, ...names) {
  for (const name of names) if (!(name in data.col)) usage(`the ledger has no ${name} column`);
}

const noBreaks = (value, what) => {
  if (/[\r\n]/.test(value)) usage(`${what} holds a line break; the ledger keeps one row per line`);
};

const [command, ledger, ...rest] = process.argv.slice(2);
if (!ledger || !fs.existsSync(ledger)) usage("name an existing ledger file");

if (command === "mint") {
  const [rowsFile] = rest;
  if (!rowsFile || !fs.existsSync(rowsFile)) usage("name a rows file");
  const incoming = fs.readFileSync(rowsFile, "utf8").split(/\r?\n/).filter((l) => l.trim()).map(parseLine);
  withLock(ledger, () => {
    const data = readLedger(ledger);
    const width = data.header.length - 1;
    const least = "notes" in data.col ? data.col.notes : width;
    const bad = incoming.findIndex((r) => r.length < least || r.length > width);
    if (bad !== -1) usage(`row ${bad + 1} of ${rowsFile} has ${incoming[bad].length} columns, not ${least === width ? width : `${least} to ${width}`}`);
    const echo = incoming.findIndex((r) => r.every((c, i) => c === data.header[i + 1]));
    if (echo !== -1) usage(`row ${echo + 1} of ${rowsFile} is the ledger's header: a rows file holds rows only`);
    for (const r of incoming) while (r.length < width) r.push("");
    const agentOpen = (source, status) => config.isAgentKind(sourceKind(source)) && isOpen(status);
    if ("source" in data.col && "status" in data.col && config.ceiling !== Infinity) {
      const s = data.col.source - 1;
      const t = data.col.status - 1;
      const adding = incoming.filter((r) => agentOpen(r[s], r[t])).length;
      if (adding) {
        const open = data.rows.filter((r) => agentOpen(field(data, r, "source"), field(data, r, "status"))).length;
        if (open + adding > config.ceiling) {
          console.error(
            `ledger: refused: ${open} open agent-sourced rows plus ${adding} new would pass the ceiling of ${config.ceiling} `
            + `(ledger-config.json). Triage or close open leads first; only the owner raises the ceiling. Nothing was minted.`,
          );
          process.exit(4);
        }
      }
    }
    let next = highestId(ledger, data.rows);
    for (const r of incoming) {
      const row = [`T-${String(++next).padStart(4, "0")}`, ...r];
      data.rows.push(row);
      console.log(`${row[0]}\t${field(data, row, "title")}`);
    }
    write(ledger, data);
  });
} else if (command === "set") {
  const [id, ...pairs] = rest;
  if (!/^T-\d+$/.test(id ?? "") || !pairs.length) usage("name a ticket id and at least one column=value");
  withLock(ledger, () => {
    const data = readLedger(ledger);
    const row = findRow(data, id, ledger);
    const wasOpen = isOpen(field(data, row, "status"));
    for (const pair of pairs) {
      const at = pair.indexOf("=");
      const col = data.header.indexOf(pair.slice(0, at));
      if (at < 1 || col < 1) usage(`${pair}: not a column=value for a column other than id`);
      const value = pair.slice(at + 1);
      noBreaks(value, pair.slice(0, at));
      if (data.header[col] === "blocked_by" && value && !/^T-\d+( T-\d+)*$/.test(value)) usage("blocked_by takes space-separated ticket ids");
      row[col] = value;
    }
    if ("status" in data.col && "closed_at" in data.col) {
      const nowOpen = isOpen(field(data, row, "status"));
      if (wasOpen && !nowOpen) {
        row[data.col.closed_at] = new Date().toISOString();
        const claim = parseClaim(field(data, row, "claim"));
        if (claim && "notes" in data.col && !row[data.col.notes].includes(claim.label)) {
          row[data.col.notes] = [row[data.col.notes], `claimed by ${claim.label}`].filter(Boolean).join("; ");
        }
      } else if (!wasOpen && nowOpen) row[data.col.closed_at] = "";
    }
    write(ledger, data);
    console.log(id);
  });
} else if (command === "claim") {
  const flags = rest.filter((a) => a.startsWith("--"));
  const [id, label, ...extra] = rest.filter((a) => !a.startsWith("--"));
  const take = flags.includes("--take");
  if (!label || extra.length || flags.some((f) => f !== "--take")) usage("claim takes a ticket id, a label and optionally --take");
  noBreaks(label, "the label");
  withLock(ledger, () => {
    const data = readLedger(ledger);
    requireColumns(data, "status", "claim");
    const row = findRow(data, id, ledger);
    const status = field(data, row, "status");
    if (status !== "new" && status !== "claimed") usage(`${id} is ${status}; only a new or claimed row is claimed (set a deferred row to new first)`);
    const held = liveClaim(data, row);
    if (held && held.label !== label) {
      if (!take) {
        console.error(`ledger: ${id} is claimed by ${held.label} (${field(data, row, "claim")}), a live claim. Pass --take to take it over.`);
        process.exit(5);
      }
      console.error(`ledger: taking ${id} over from ${held.label} (${field(data, row, "claim")})`);
    }
    row[data.col.status] = "claimed";
    row[data.col.claim] = `${label}@${new Date().toISOString()}`;
    write(ledger, data);
    console.log(`${id}\t${row[data.col.claim]}`);
  });
} else if (command === "release") {
  const [id, ...extra] = rest;
  if (extra.length) usage("release takes one ticket id");
  withLock(ledger, () => {
    const data = readLedger(ledger);
    requireColumns(data, "status", "claim");
    const row = findRow(data, id, ledger);
    row[data.col.claim] = "";
    if (row[data.col.status] === "claimed") row[data.col.status] = "new";
    write(ledger, data);
    console.log(id);
  });
} else if (command === "ready") {
  const data = readLedger(ledger);
  const statusOf = new Map(data.rows.map((r) => [r[0], field(data, r, "status")]));
  const now = Date.now();
  for (const row of data.rows) {
    const status = field(data, row, "status");
    if (status !== "new" && !(status === "claimed" && !liveClaim(data, row, now))) continue;
    const blockers = field(data, row, "blocked_by").split(/\s+/).filter(Boolean);
    if (blockers.some((b) => statusOf.has(b) && isOpen(statusOf.get(b)))) continue;
    console.log(`${row[0]}\t${field(data, row, "source")}\t${field(data, row, "title")}`);
  }
} else if (command === "show") {
  const [id] = rest;
  if (!/^T-\d+$/.test(id ?? "")) usage("name a ticket id");
  const data = readLedger(ledger);
  const live = data.rows.find((r) => r[0] === id);
  const found = live ? { header: data.header, row: live } : archivedRows(ledger).find(({ row }) => row[0] === id);
  if (!found) usage(`${id} is in neither the ledger nor an archive`);
  found.header.forEach((name, i) => console.log(`${name}: ${found.row[i] ?? ""}`));
  for (let i = found.header.length; i < found.row.length; i++) console.log(`(extra ${i}): ${found.row[i]}`);
} else if (command === "stats") {
  const data = readLedger(ledger);
  const kinds = new Map();
  for (const row of data.rows) {
    const kind = sourceKind(field(data, row, "source")) || "(none)";
    const k = kinds.get(kind) ?? { opened: 0, closed: 0, open: 0, spans: [] };
    kinds.set(kind, k);
    k.opened++;
    if (isOpen(field(data, row, "status"))) { k.open++; continue; }
    k.closed++;
    const closedAt = Date.parse(field(data, row, "closed_at"));
    const claimedAt = parseClaim(field(data, row, "claim"))?.time;
    if (!Number.isNaN(closedAt) && claimedAt != null && closedAt >= claimedAt) k.spans.push(closedAt - claimedAt);
  }
  const median = (xs) => {
    if (!xs.length) return "-";
    const s = [...xs].sort((a, b) => a - b);
    const m = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
    return `${(m / 3_600_000).toFixed(1)}h (n=${s.length})`;
  };
  const all = { opened: 0, closed: 0, open: 0, spans: [] };
  console.log(["source", "opened", "closed", "open", "median claim-to-close"].join("\t"));
  for (const [kind, k] of [...kinds].sort((a, b) => b[1].opened - a[1].opened)) {
    console.log([kind, k.opened, k.closed, k.open, median(k.spans)].join("\t"));
    all.opened += k.opened;
    all.closed += k.closed;
    all.open += k.open;
    all.spans.push(...k.spans);
  }
  console.log(["all", all.opened, all.closed, all.open, median(all.spans)].join("\t"));
} else usage(`unknown command ${command ?? "(none)"}`);
