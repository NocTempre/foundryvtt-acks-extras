/**
 * Refuses core's specs (`core.config.mjs`) unless nobody is seated and the
 * node's world carries the world switch's `cleanWorld` flag, read off the join
 * page: core's `resetWorld` empties whatever world it meets. Then runs the ref's
 * own `e2e/global-setup.mjs`, where it has one.
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";
import { blocked } from "./env.mjs";
import { CORE_REF, extractCore, resolveRef } from "./core-run.mjs";

export default async function coreGlobalSetup() {
  const origin = new URL(process.env.CAPTURE_ORIGIN || blocked("CAPTURE_ORIGIN is not set: the machine's TEST_ENVIRONMENT.md names the nodes")).origin;
  const status = await fetch(`${origin}/api/status`).then((r) => r.json()).catch(() => null);
  if (!status?.active) blocked("no world is running on the server CAPTURE_ORIGIN names");
  if (status.users) blocked(`${status.users} user(s) are in the world`);
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const page = await browser.newPage();
    await page.goto(`${origin}/join`);
    const flagged = await page.waitForFunction(() => globalThis.game?.data?.world, null, { timeout: 30_000 })
      .then(() => page.evaluate(() => game.data.world.flags?.["acks-extras"]?.cleanWorld === true), () => blocked("the join page did not name the world"));
    if (!flagged) blocked("the world does not carry the cleanWorld flag: core's specs empty their world, so they run only in the clean one (node remote.mjs world <host> clean)");
  } finally {
    await browser.close();
  }
  const own = path.join(extractCore(resolveRef(process.env.CORE_E2E_SHA || CORE_REF)), "e2e", "global-setup.mjs");
  if (fs.existsSync(own)) await (await import(pathToFileURL(own).href)).default?.();
}
