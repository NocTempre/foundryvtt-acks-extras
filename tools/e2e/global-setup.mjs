/**
 * What holds before any spec runs, checked once and never put right: the
 * machine's variables are set, the world is up with nobody seated, and the
 * server serves this tree's module files. A sub-type the world has not loaded
 * shows only to a joined page, so the first Judge seat checks that.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { isRuntimePath } from "../walk-results.mjs";
import { blocked, machine, ROOT } from "./env.mjs";
import { unrouted } from "./seat.mjs";

/** Requests in flight at once. */
const LANES = 16;

/**
 * The runtime files the server answers with other bytes than the tree holds.
 * A file that differs is read once more, since a save can land between the
 * two reads. Packs are left out: a server compiles its own.
 */
export async function servedDrift(origin) {
  const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26 })
    .split("\0").filter((rel) => rel && isRuntimePath(rel) && !rel.startsWith("packs/"));
  const differs = async (rel) => {
    const disk = await fs.readFile(path.join(ROOT, rel)).catch(() => null);
    if (!disk) return false;
    const reply = await fetch(`${origin}/modules/acks-extras/${rel.split("/").map(encodeURIComponent).join("/")}`, { cache: "no-store" });
    return !reply.ok || !Buffer.from(await reply.arrayBuffer()).equals(disk);
  };
  const among = async (list) => {
    const queue = [...list];
    const hits = [];
    await Promise.all(Array.from({ length: LANES }, async () => {
      for (let rel; (rel = queue.pop());) if (await differs(rel)) hits.push(rel);
    }));
    return hits;
  };
  const first = await among(files);
  if (!first.length) return [];
  await sleep(2000);
  return among(first);
}

export default async function globalSetup() {
  const { origin } = machine();
  const status = await fetch(`${origin}/api/status`).then((r) => r.json()).catch(() => null);
  if (!status?.active) blocked("no world is running on the server CAPTURE_ORIGIN names");
  if (status.users) blocked(`${status.users} user(s) are in the world`);
  const drift = (await servedDrift(origin)).filter((/** @type {string} */ rel) => !process.env.E2E_SERVE_TREE || unrouted(rel));
  if (drift.length) blocked(`the server's module is not this tree's: sync or restart the node (${drift.length} file(s) differ, ${drift[0]} among them)`);
}
