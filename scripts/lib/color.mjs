// @ts-check
/**
 * Colours as `#rrggbb` strings: a colour mixed toward white or lifted until it
 * reads on black, and a stable colour drawn from any text. The map overlays read a colour by its hex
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
const HUE_SECTORS = HUE_DEGREES / HUE_SECTOR;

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

/** Each channel's share of a colour's relative luminance (WCAG 2.2). */
const LUMINANCE_SHARES = { red: 0.2126, green: 0.7152, blue: 0.0722 };
/** What WCAG 2.2 undoes a channel's sRGB encoding by: a line below `knee`, a power above it. */
const SRGB = { knee: 0.04045, slope: 12.92, offset: 0.055, power: 2.4 };
/** The sixth of the hue wheel each channel stands at. */
const CHANNEL_SIXTH = { green: 2, blue: 4 };
/** What WCAG 2.2 adds to both luminances of a contrast ratio. */
const FLARE = 0.05;
const LIFT_STEP = 0.01;

/**
 * How a `#rrggbb` colour stands out from black, as a WCAG 2.2 contrast ratio from 1 to 21.
 *
 * @param {string} hex
 * @returns {number}
 */
export function contrastOnBlack(hex) {
  const linear = (/** @type {number} */ c) => (c <= SRGB.knee ? c / SRGB.slope : ((c + SRGB.offset) / (1 + SRGB.offset)) ** SRGB.power);
  const [r, g, b] = channelsOf(hex);
  const luminance = linear(r) * LUMINANCE_SHARES.red + linear(g) * LUMINANCE_SHARES.green + linear(b) * LUMINANCE_SHARES.blue;
  return (luminance + FLARE) / FLARE;
}

/**
 * A `#rrggbb` colour made light enough to read on black: its hue and saturation
 * kept, its lightness raised until it reaches `ratio`. One that already does is unchanged.
 *
 * @param {string} hex
 * @param {number} [ratio] a WCAG contrast ratio against black
 * @returns {string}
 */
export function readableOnBlack(hex, ratio = 4.5) {
  if (contrastOnBlack(hex) >= ratio) return hex;
  const [r, g, b] = channelsOf(hex);
  const top = Math.max(r, g, b);
  const low = Math.min(r, g, b);
  const c = top - low;
  let sixth = 0;
  if (c > 0 && top === r) sixth = (g - b) / c + HUE_SECTORS;
  else if (c > 0 && top === g) sixth = (b - r) / c + CHANNEL_SIXTH.green;
  else if (c > 0) sixth = (r - g) / c + CHANNEL_SIXTH.blue;
  const hue = (sixth * HUE_SECTOR) % HUE_DEGREES;
  let lightness = (top + low) / 2;
  const saturation = c > 0 ? c / (1 - Math.abs(2 * lightness - 1)) : 0;
  let lifted = hex;
  while (contrastOnBlack(lifted) < ratio && lightness < 1) {
    lightness = Math.min(1, lightness + LIFT_STEP);
    lifted = hslHex(hue, saturation, lightness);
  }
  return lifted;
}

/**
 * The three channels of a `#rrggbb` colour, each from 0 to 1.
 *
 * @param {string} hex
 * @returns {Channels}
 */
function channelsOf(hex) {
  const at = (/** @type {number} */ i) => Number.parseInt(hex.slice(1 + i * CHANNEL_DIGITS, 1 + (i + 1) * CHANNEL_DIGITS), HEX) / CHANNEL_MAX;
  return [at(0), at(1), at(2)];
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
  return hslHex(h % HUE_DEGREES, saturation, lightness);
}

/**
 * A hue in degrees with a saturation and a lightness from 0 to 1, as `#rrggbb`.
 *
 * @param {number} hue
 * @param {number} saturation
 * @param {number} lightness
 * @returns {string}
 */
function hslHex(hue, saturation, lightness) {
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
