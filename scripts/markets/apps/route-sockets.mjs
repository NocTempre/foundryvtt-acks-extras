// @ts-check
/**
 * The sockets a trade route is made of, a market and a good, as the trade
 * routes window and a steady route's own sheet both draw and wire them.
 */
import { socketView } from "../../lib/document-socket.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { LANG } from "../constants.mjs";
import { merchandiseFor } from "../engine/merchandise.mjs";
import { goodGlyph } from "../glyphs.mjs";
import { classLine, marketAt } from "./routes-view.mjs";

/**
 * @typedef {import("../../lib/document-socket.mjs").Socket} Socket
 * @typedef {import("./routes-view.mjs").Place} Place
 * @typedef {{key: string, label: string, uuid?: string | null}} Good
 */

const ROUTES_PREFIX = `${LANG}.routes`;
const loc = makeLoc(ROUTES_PREFIX);

/** @type {(key: string) => string | {src: string}} a good's own mark, as a socket's row takes it: an icon file, or the glyph that stands in without the icon module */
export function glyphOf(key) {
  const icon = goodGlyph(key);
  return icon && "src" in icon ? icon : icon?.fa.split(" ").at(-1) ?? "fa-box";
}

/** @type {(o: {key: string, legend: string, uuid: string, editable?: boolean}) => object} */
export function marketView({ uuid, ...own }) {
  const place = marketAt(uuid);
  return socketView({ ...own, uuid, caption: place ? classLine(place) : "", hint: loc("dropMarket"), listed: true });
}

/** @type {(o: {key: string, legend: string, good: string, caption?: string, editable?: boolean}) => object} `good` is a catalogue key, "" while none is picked */
export function goodView({ good, ...own }) {
  const held = /** @type {Good | null} */ (good ? merchandiseFor(good) : null);
  return socketView({ ...own, uuid: good && (held?.uuid ?? good), ...(held ? { name: held.label } : {}), glyph: glyphOf(good), hint: loc("dropGood"), listed: true });
}

/** @type {(offered: () => Place[], o: {refusal: string, write: (uuid: string) => unknown}) => Socket} */
export const marketSocket = (offered, { refusal, write }) => ({
  takes: ({ uuid }) => offered().some((place) => place.uuid === uuid), refusal,
  choices: () => offered().map((place) => ({ uuid: place.uuid, name: place.name, img: place.img ?? "", caption: classLine(place) })), write,
});

/** @type {(offered: () => Good[], write: (key: string) => unknown) => Socket} `write` is told the good's catalogue key */
export function goodSocket(offered, write) {
  const goodOf = (/** @type {string} */ held) => offered().find(({ key, uuid }) => [uuid, key].includes(held));
  return {
    takes: ({ uuid }) => Boolean(goodOf(uuid)), refusal: loc("notAGood"),
    choices: () => offered().map(({ key, label, uuid }) => ({ uuid: uuid ?? key, name: label, glyph: glyphOf(key) })),
    write: (uuid) => write(uuid ? goodOf(uuid)?.key ?? "" : ""),
  };
}
