// @ts-check
/**
 * Colours as `#rrggbb` strings: a colour mixed toward white, and a stable
 * colour drawn from any text. The map overlays read a colour by its hex
 * digits, so every colour made here is one. Foundry-free.
 */

const HEX = 16;
const CHANNEL_MAX = 255;
const CHANNEL_DIGITS = 2;
const HASH_MULTIPLIER = 31;
/** The hash is kept to an unsigned 32-bit integer. */
const HASH_RANGE = 4_294_967_296;
const HUE_DEGREES = 360;
const HUE_SECTOR = 60;

/**
 * One colour channel as two hex digits.
 *
 * @param {number} value  0 to 255
 * @returns {string}
 */
const channelHex = (value) => value.toString(HEX).padStart(CHANNEL_DIGITS, "0");

/**
 * A `#rrggbb` colour mixed toward white by `t`, from 0 (itself) to 1 (white).
 *
 * @param {string} hex
 * @param {number} t
 * @returns {string}
 */
export function lighten(hex, t) {
  const mix = (/** @type {number} */ c) => Math.round(c + (CHANNEL_MAX - c) * t);
  const channel = (/** @type {number} */ i) => {
    const at = 1 + i * CHANNEL_DIGITS;
    return channelHex(mix(Number.parseInt(hex.slice(at, at + CHANNEL_DIGITS), HEX)));
  };
  return `#${channel(0)}${channel(1)}${channel(2)}`;
}

/**
 * The three channels, before the lightness offset, of one sixth of the hue wheel.
 *
 * @typedef {[number, number, number]} Channels
 */

/**
 * A stable colour for a string: a hue hashed from its characters at one
 * saturation and lightness, so a seed is the same colour on every client and
 * in every session.
 *
 * @param {string} seed
 * @param {{saturation?: number, lightness?: number}} [opts] each from 0 to 1
 * @returns {string}
 */
export function hashedColor(seed, { saturation = 0.55, lightness = 0.42 } = {}) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * HASH_MULTIPLIER + seed.charCodeAt(i)) % HASH_RANGE;
  const hue = h % HUE_DEGREES;
  // HSL to RGB: the chroma, and the channel each sixth of the wheel raises.
  const c = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const x = c * (1 - Math.abs(((hue / HUE_SECTOR) % 2) - 1));
  const m = lightness - c / 2;
  /** @type {Channels[]} */
  const sectors = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]];
  const [r, g, b] = sectors[Math.floor(hue / HUE_SECTOR)] ?? [0, 0, 0];
  const byte = (/** @type {number} */ v) => channelHex(Math.round((v + m) * CHANNEL_MAX));
  return `#${byte(r)}${byte(g)}${byte(b)}`;
}
