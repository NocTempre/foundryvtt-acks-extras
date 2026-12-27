// @ts-check
/** A map drawn with a printed key and a lettered secret door, the tool that covers its marks, and how much ink a seat sees; a spec reaches them through `fixtures.mjs` as `covers`. */
import { expect } from "@playwright/test";
import { tagOf } from "./clients.mjs";
import * as helpers from "./helpers.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ create: (kind: string, data: object, options?: object) => Promise<Made> }} Ledger */
/** @typedef {{ x: number, y: number, w: number, h: number }} Box */
const { viewScene } = /** @type {{ viewScene: (page: Page, sceneId: string) => Promise<void> }} */ (/** @type {unknown} */ (helpers));

const [OBSERVER, CELL, WIDE, HIGH] = [2, 100, 1600, 1000];
/** The wall across the map, and where on it the secret door stands. */
const [WALL_Y, DOOR_X] = [600, 850];
/** A box round the printed key, and one round the door's letter. */
export const [KEY, MARK] = [{ x: 320, y: 215, w: 150, h: 75 }, { x: 800, y: 545, w: 100, h: 110 }];
const LEVEL = "e2eCoverLevel000";
const SECRET = 2;

/** @type {(page: Page, tag: string) => Promise<string>} Draw a map with a printed key and a lettered secret door, and upload it. */
const drawnMap = (page, tag) => page.evaluate(async ({ name, cell, wide, high, wallY, doorX }) => {
  const el = document.createElement("canvas");
  [el.width, el.height] = [wide, high];
  const pen = /** @type {CanvasRenderingContext2D} */ (el.getContext("2d"));
  pen.fillStyle = "#d4d4d4";
  pen.fillRect(0, 0, wide, high);
  pen.strokeStyle = "#b0b0b0";
  for (let x = 0; x <= wide; x += cell) pen.strokeRect(x, 0, 0.1, high);
  for (let y = 0; y <= high; y += cell) pen.strokeRect(0, y, wide, 0.1);
  pen.fillStyle = "#111111";
  pen.fillRect(0, wallY - 6, wide, 12);
  pen.font = "bold 64px serif";
  pen.fillText("K7", 340, 275);
  pen.fillText("S", doorX - 18, wallY + 22);
  const blob = await new Promise((/** @type {(b: Blob | null) => void} */ done) => {
    el.toBlob(done, "image/webp", 1);
  });
  const { foundry: api } = /** @type {{ foundry: { applications: { apps: { FilePicker: { implementation: { upload: (...args: unknown[]) => Promise<{ path: string }> } } } } } }} */ (/** @type {unknown} */ (globalThis));
  return (await api.applications.apps.FilePicker.implementation.upload("data", "", new File([/** @type {Blob} */ (blob)], name, { type: "image/webp" }), {}, { notify: false })).path;
}, { name: `covers-${tag}.webp`, cell: CELL, wide: WIDE, high: HIGH, wallY: WALL_Y, doorX: DOOR_X });

/** @type {(page: Page, ledger: Ledger) => Promise<{ map: Made, door: Made }>} The scene of the drawn map, with its wall and its secret door, in the Judge's view. */
export async function mapOf(page, ledger) {
  const tag = tagOf();
  const src = await drawnMap(page, tag.replaceAll(/\W/gu, ""));
  const map = await ledger.create("Scene", {
    name: `Covered map ${tag}`, width: WIDE, height: HIGH, padding: 0, levels: [{ _id: LEVEL, name: "Ground", background: { src } }], initialLevel: LEVEL, grid: { type: 1, size: CELL },
    tokenVision: false, ownership: { default: OBSERVER },
  });
  const wall = (/** @type {number} */ from, /** @type {number} */ to, door = 0) => ledger.create("Wall", { c: [from, WALL_Y, to, WALL_Y], door }, { parent: map.uuid });
  await wall(0, DOOR_X - 50);
  await wall(DOOR_X + 50, WIDE);
  const door = await wall(DOOR_X - 50, DOOR_X + 50, SECRET);
  await viewScene(page, map.id);
  return { map, door };
}

/** @type {(page: Page, id: string) => Promise<{ cover: string, hidden: boolean, playersOnly: boolean, box: Box }[]>} The covers on a scene. */
export const coversOf = (page, id) => page.evaluate((scene) => {
  /** @typedef {{ x: number, y: number, width: number, height: number, hidden: boolean, flags: Record<string, { cover?: string, playersOnly?: boolean }> }} Tile */
  const { game } = /** @type {{ game: { scenes: Map<string, { tiles: { contents: Tile[] } }> } }} */ (/** @type {unknown} */ (globalThis));
  return (game.scenes.get(scene)?.tiles.contents ?? []).flatMap((tile) => {
    const own = tile.flags["acks-extras"];
    return own?.cover ? [{ cover: own.cover, hidden: tile.hidden, playersOnly: own.playersOnly === true, box: { x: tile.x, y: tile.y, w: tile.width, h: tile.height } }] : [];
  });
}, id);

/** @type {(page: Page, box: Box) => Promise<{ from: { x: number, y: number }, to: { x: number, y: number } }>} Pan the map until a box of it is in the middle of the screen at its own size, and answer where its corners stand there. */
const centred = (page, { x, y, w, h }) => page.evaluate(async ([a, b]) => {
  /** @typedef {{ pan: (view: object) => void, clientCoordinatesFromCanvas: (at: object) => { x: number, y: number } }} Board */
  const { canvas } = /** @type {{ canvas: Board }} */ (/** @type {unknown} */ (globalThis));
  canvas.pan({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, scale: 1 });
  // The view moves with the next frame drawn, and the one after it shows it.
  for (let n = 0; n < 2; n++) {
    await new Promise((/** @type {(at: void) => void} */ done) => {
      requestAnimationFrame(() => {
        done();
      });
    });
  }
  return { from: canvas.clientCoordinatesFromCanvas(a), to: canvas.clientCoordinatesFromCanvas(b) };
}, /** @type {const} */ ([{ x, y }, { x: x + w, y: y + h }]));

/** @type {(page: Page, box: Box) => Promise<void>} Take the cover tool in hand and drag it round a box of the map. */
export async function drag(page, box) {
  await page.locator('button[data-action="control"][data-control="tiles"]').click();
  const tool = page.locator('button[data-action="tool"][data-tool="acksCoverMark"]');
  if (await tool.getAttribute("aria-pressed") !== "true") await tool.click();
  await expect(tool).toHaveAttribute("aria-pressed", "true");
  const { from, to } = await centred(page, box);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  // The other seats see this one's pointer on the map: it leaves the box.
  await page.mouse.move(from.x - 200, from.y - 100);
}

/** What stands over the map, out of its picture: the pause banner, the bars and every window. */
const MAP_ALONE = "body :not(#board, :has(#board)) { opacity: 0 !important; }";
/** The brightest red a pixel of ink has: printed as it is, and through a cover drawn at half strength over it. */
export const [PRINTED, THROUGH] = [60, 130];

/** @type {(page: Page, box: Box, shade?: number) => Promise<number>} How much of a box this seat sees in ink, 0 to 1, read off a picture of its map. */
export async function inkIn(page, box, shade = PRINTED) {
  const { from, to } = await centred(page, box);
  const clip = { x: Math.round(from.x), y: Math.round(from.y), width: Math.round(to.x - from.x), height: Math.round(to.y - from.y) };
  const picture = await page.screenshot({ clip, style: MAP_ALONE });
  return page.evaluate(async ([shot, darkest]) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(shot), (c) => c.codePointAt(0) ?? 0)], { type: "image/png" }));
    const el = document.createElement("canvas");
    [el.width, el.height] = [image.width, image.height];
    const pen = /** @type {CanvasRenderingContext2D} */ (el.getContext("2d"));
    pen.drawImage(image, 0, 0);
    const { data } = pen.getImageData(0, 0, el.width, el.height);
    let dark = 0;
    for (let i = 0; i < data.length; i += 4) if (Number(data[i]) < darkest) dark += 1;
    return dark / (el.width * el.height);
  }, /** @type {const} */ ([picture.toString("base64"), shade]));
}

/** @type {(page: Page, uuid: string, changes: object) => Promise<unknown>} Change the door, as its window or a click on it does. */
export const change = (page, uuid, changes) => page.evaluate(async ([ref, to]) => {
  const { fromUuid } = /** @type {{ fromUuid: (uuid: string) => Promise<{ update: (data: object) => Promise<{ id: string }> }> }} */ (/** @type {unknown} */ (globalThis));
  return (await (await fromUuid(ref)).update(to)).id;
}, /** @type {const} */ ([uuid, changes]));

/** @type {(page: Page, uuid: string) => Promise<number>} A door's state once half a second more is past, time enough for what an update sets off. */
export const doorStands = (page, uuid) => page.evaluate(async (ref) => {
  const { fromUuid } = /** @type {{ fromUuid: (uuid: string) => Promise<{ ds: number }> }} */ (/** @type {unknown} */ (globalThis));
  await new Promise((/** @type {(at: void) => void} */ done) => {
    setTimeout(done, 500);
  });
  return (await fromUuid(ref)).ds;
}, uuid);
