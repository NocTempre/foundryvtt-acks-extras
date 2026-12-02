/**
 * The intake ledger's one writer: mints ticket ids and changes rows under a
 * lock, so two sessions triaging at once never mint the same `T-nnnn` and
 * never overwrite each other's write-back.
 *
 *   node ledger.mjs mint <ledger.csv> <rows.csv>
 *       Appends each line of <rows.csv> (every column but `id`, in the
 *       ledger's order) with the next id, and prints `<id>\t<title>` per row.
 *   node ledger.mjs set <ledger.csv> <T-nnnn> <column>=<value> [...]
 *       Changes columns of one row.
 *
 * The lock is a `<ledger>.lock` directory: creating a directory either succeeds
 * or fails whole on every filesystem the ledger lives on. A run waits up to a
 * minute for it, and takes over a lock older than ten minutes, saying so — a
 * run holds it for milliseconds, so one that old belongs to a process that
 * died. Ids continue past the highest in the ledger and in every
 * `ledger-through-v*.csv` beside it. The file's line endings are kept.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const WAIT_MS = 60_000;
const STALE_MS = 10 * 60_000;

function usage(msg) {
  console.error(`ledger: ${msg}`);
  console.error("usage: ledger.mjs mint <ledger.csv> <rows.csv> | set <ledger.csv> <T-nnnn> <column>=<value> ...");
  process.exit(2);
}

/** Splits one CSV line, honouring double-quoted fields. */
function parseLine(line) {
  const out = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"' && cur === "") quoted = true;
    else if (ch === ",") { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

const quote = (v) => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
const idNumber = (id) => Number(/^T-(\d+)$/.exec(id)?.[1] ?? 0);

function withLock(ledger, fn) {
  const lock = `${ledger}.lock`;
  const start = Date.now();
  const nap = new Int32Array(new SharedArrayBuffer(4));
  for (;;) {
    try {
      fs.mkdirSync(lock);
      break;
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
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
      Atomics.wait(nap, 0, 0, 200);
    }
  }
  try {
    fs.writeFileSync(path.join(lock, "owner"), `pid ${process.pid} on ${os.hostname()} at ${new Date().toISOString()}\n`);
    return fn();
  } finally {
    fs.rmSync(lock, { recursive: true, force: true });
  }
}

function readLedger(ledger) {
  const text = fs.readFileSync(ledger, "utf8");
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  const header = parseLine(lines[0]);
  if (header[0] !== "id") usage(`${ledger} does not start with an id column`);
  return { eol, header, rows: lines.slice(1).map(parseLine) };
}

function highestId(ledger, rows) {
  let max = Math.max(0, ...rows.map((r) => idNumber(r[0])));
  const dir = path.dirname(ledger);
  for (const name of fs.readdirSync(dir)) {
    if (!/^ledger-through-v.*\.csv$/.test(name)) continue;
    for (const line of fs.readFileSync(path.join(dir, name), "utf8").split(/\r?\n/).slice(1)) {
      max = Math.max(max, idNumber(parseLine(line)[0]));
    }
  }
  return max;
}

const write = (ledger, { eol, header, rows }) =>
  fs.writeFileSync(ledger, [header, ...rows].map((r) => r.map(quote).join(",")).join(eol) + eol);

const [command, ledger, ...rest] = process.argv.slice(2);
if (!ledger || !fs.existsSync(ledger)) usage("name an existing ledger file");

if (command === "mint") {
  const [rowsFile] = rest;
  if (!rowsFile || !fs.existsSync(rowsFile)) usage("name a rows file");
  const incoming = fs.readFileSync(rowsFile, "utf8").split(/\r?\n/).filter((l) => l.trim()).map(parseLine);
  withLock(ledger, () => {
    const data = readLedger(ledger);
    const width = data.header.length - 1;
    const bad = incoming.findIndex((r) => r.length !== width);
    if (bad >= 0) usage(`row ${bad + 1} of ${rowsFile} has ${incoming[bad].length} columns, not ${width}`);
    let next = highestId(ledger, data.rows);
    const titleAt = data.header.indexOf("title");
    for (const r of incoming) {
      const row = [`T-${String(++next).padStart(4, "0")}`, ...r];
      data.rows.push(row);
      console.log(`${row[0]}\t${titleAt > 0 ? row[titleAt] : ""}`);
    }
    write(ledger, data);
  });
} else if (command === "set") {
  const [id, ...pairs] = rest;
  if (!/^T-\d+$/.test(id ?? "") || !pairs.length) usage("name a ticket id and at least one column=value");
  withLock(ledger, () => {
    const data = readLedger(ledger);
    const row = data.rows.find((r) => r[0] === id);
    if (!row) usage(`${id} is not in ${ledger} (an archived row is never changed)`);
    for (const pair of pairs) {
      const at = pair.indexOf("=");
      const col = data.header.indexOf(pair.slice(0, at));
      if (at < 1 || col < 1) usage(`${pair}: not a column=value for a column other than id`);
      row[col] = pair.slice(at + 1);
    }
    write(ledger, data);
    console.log(id);
  });
} else usage(`unknown command ${command ?? "(none)"}`);
