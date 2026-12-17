// @ts-check
/**
 * Every kind of light the module draws, defined once: how it looks, and, for a
 * kind no import gives a reach of its own, whose reach it borrows. A token's
 * carried light, the marching column's lights and an imported map's placed
 * lights all read this table, so a torch looks the same in a hand, in the
 * column and on a wall. The rulings are docs/lib/DECISIONS.md, 2026-12-02.
 *
 * No reach is stated here. A carried source's comes from the world's imported
 * light table (`lightTableFigures`, light.mjs); a `borrows` kind sheds that figure
 * of its `of` source times `times`, wherever nothing states a reach of its
 * own (a spell's light carries its own; a map's drawn runes do not). A look
 * is core's light `color`, `alpha` and `animation`, written as a light's or a
 * token's light data takes them. Nothing here imports Foundry, so the offline
 * importer reads the same table.
 */

/**
 * One look, as a light's or a token's light data takes it.
 *
 * @typedef {{ color: string, alpha: number, animation: { type: string, speed: number, intensity: number } }} Look
 */

/**
 * One kind of light: its look, the source it borrows its reach from, and the tones it may take.
 *
 * @typedef {{ look: Look, borrows?: { of: string, times: number }, tones?: Readonly<Record<string, Look>> }} LightKind
 */

/**
 * One look, frozen whole.
 *
 * @param {{ color: string, alpha: number, type: string, speed: number, intensity: number }} spec
 * @returns {Look}
 */
function look({ color, alpha, type, speed, intensity }) {
  return Object.freeze({ color, alpha, animation: Object.freeze({ type, speed, intensity }) });
}

/**
 * The tones a magic light may take, by the word a map's row states: the three
 * alignments the system stores and the three shades of magic (JJ ch. 15,
 * "Shaded Magic", p. 383), each with a look of its own. A magic light that
 * states no tone wears the Neutral one, which is the kind's own look.
 */
const MAGIC_TONES = Object.freeze({
  lawful: look({ color: "#ffe39a", alpha: 0.35, type: "sunburst", speed: 1, intensity: 3 }),
  neutral: look({ color: "#9ec5ff", alpha: 0.35, type: "pulse", speed: 2, intensity: 3 }),
  chaotic: look({ color: "#8e4dff", alpha: 0.4, type: "ghost", speed: 2, intensity: 4 }),
  white: look({ color: "#f2f6ff", alpha: 0.3, type: "starlight", speed: 1, intensity: 3 }),
  grey: look({ color: "#c3c7d1", alpha: 0.3, type: "emanation", speed: 1, intensity: 3 }),
  black: look({ color: "#a3123a", alpha: 0.45, type: "vortex", speed: 2, intensity: 4 }),
});

/**
 * The kinds, by key: torch, lantern and candle are carried (light.mjs
 * `LIGHT_SOURCES`), fire and lamp are drawn on maps, and magic is both a
 * spell's light and a map's glowing mark.
 */
export const LIGHT_KIND_TABLE = Object.freeze({
  torch: Object.freeze({ look: look({ color: "#ff9b47", alpha: 0.3, type: "torch", speed: 2, intensity: 3 }) }),
  lantern: Object.freeze({ look: look({ color: "#ffc477", alpha: 0.25, type: "flame", speed: 1, intensity: 1 }) }),
  candle: Object.freeze({ look: look({ color: "#ffd59a", alpha: 0.2, type: "flame", speed: 3, intensity: 2 }) }),
  fire: Object.freeze({ borrows: Object.freeze({ of: "torch", times: 2 }), look: look({ color: "#ff7a2b", alpha: 0.4, type: "flame", speed: 4, intensity: 5 }) }),
  lamp: Object.freeze({ borrows: Object.freeze({ of: "lantern", times: 1 }), look: look({ color: "#ffcf8a", alpha: 0.25, type: "fog", speed: 1, intensity: 2 }) }),
  magic: Object.freeze({ borrows: Object.freeze({ of: "candle", times: 1 }), look: MAGIC_TONES.neutral, tones: MAGIC_TONES }),
});

/**
 * The table read by any kind key, not only the known ones.
 *
 * @type {Readonly<Record<string, LightKind>>}
 */
const KINDS = LIGHT_KIND_TABLE;

/** The kind keys, in table order. */
export const LIGHT_KIND_KEYS = Object.freeze(Object.keys(LIGHT_KIND_TABLE));

/**
 * How a light of this kind is drawn, in `tone` where the kind has that tone;
 * an unknown kind is drawn as a torch, and an unknown tone as the kind itself.
 *
 * @param {string} kind
 * @param {string | null} [tone]
 * @returns {Look}
 */
export function lightLook(kind, tone = null) {
  /** @type {LightKind} */
  const row = KINDS[kind] ?? LIGHT_KIND_TABLE.torch;
  const tones = row.tones;
  const toned = tone && tones ? tones[tone] : undefined;
  return toned ?? row.look;
}

/**
 * The tones a kind may be drawn in, by key; empty for a kind with none.
 *
 * @param {string} kind
 * @returns {string[]}
 */
export function lightTones(kind) {
  return Object.keys(KINDS[kind]?.tones ?? {});
}

/**
 * The source and multiple a kind borrows its reach from, `{of, times}`, or
 * null for a kind whose reach is its own or typed.
 *
 * @param {string} kind
 * @returns {{ of: string, times: number } | null}
 */
export function lightBorrow(kind) {
  return KINDS[kind]?.borrows ?? null;
}
