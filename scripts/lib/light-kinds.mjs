/**
 * Every kind of light the module draws, defined once: how it looks, and, for a
 * kind no import gives a reach of its own, whose reach it borrows. A token's
 * carried light, the marching column's lights and an imported map's placed
 * lights all read this table, so a torch looks the same in a hand, in the
 * column and on a wall. The rulings are docs/lib/DECISIONS.md, 2026-12-02.
 *
 * No reach is stated here. A carried source's comes from the world's imported
 * light table (`lightFigures`, light.mjs); a `borrows` kind sheds that figure
 * of its `of` source times `times`, wherever nothing states a reach of its
 * own (a spell's light carries its own; a map's drawn runes do not). A look
 * is core's light `color`, `alpha` and `animation`, written as a light's or a
 * token's light data takes them. Nothing here imports Foundry, so the offline
 * importer reads the same table.
 */

/** One look, frozen whole. */
function look(color, alpha, type, speed, intensity) {
  return Object.freeze({ color, alpha, animation: Object.freeze({ type, speed, intensity }) });
}

/**
 * The tones a magic light may take, by the word a map's row states: the three
 * alignments the system stores and the three shades of magic (JJ ch. 15,
 * "Shaded Magic", p. 383), each with a look of its own. A magic light that
 * states no tone wears the Neutral one, which is the kind's own look.
 */
const MAGIC_TONES = Object.freeze({
  lawful: look("#ffe39a", 0.35, "sunburst", 1, 3),
  neutral: look("#9ec5ff", 0.35, "pulse", 2, 3),
  chaotic: look("#8e4dff", 0.4, "ghost", 2, 4),
  white: look("#f2f6ff", 0.3, "starlight", 1, 3),
  grey: look("#c3c7d1", 0.3, "emanation", 1, 3),
  black: look("#a3123a", 0.45, "vortex", 2, 4),
});

/**
 * The kinds, by key: torch, lantern and candle are carried (light.mjs
 * `LIGHT_SOURCES`), fire and lamp are drawn on maps, and magic is both a
 * spell's light and a map's glowing mark.
 */
export const LIGHT_KIND_TABLE = Object.freeze({
  torch: Object.freeze({ look: look("#ff9b47", 0.3, "torch", 2, 3) }),
  lantern: Object.freeze({ look: look("#ffc477", 0.25, "flame", 1, 1) }),
  candle: Object.freeze({ look: look("#ffd59a", 0.2, "flame", 3, 2) }),
  fire: Object.freeze({ borrows: Object.freeze({ of: "torch", times: 2 }), look: look("#ff7a2b", 0.4, "flame", 4, 5) }),
  lamp: Object.freeze({ borrows: Object.freeze({ of: "lantern", times: 1 }), look: look("#ffcf8a", 0.25, "fog", 1, 2) }),
  magic: Object.freeze({ borrows: Object.freeze({ of: "candle", times: 1 }), look: MAGIC_TONES.neutral, tones: MAGIC_TONES }),
});

/** The kind keys, in table order. */
export const LIGHT_KIND_KEYS = Object.freeze(Object.keys(LIGHT_KIND_TABLE));

/**
 * How a light of this kind is drawn, in `tone` where the kind has that tone;
 * an unknown kind is drawn as a torch, and an unknown tone as the kind itself.
 */
export function lightLook(kind, tone = null) {
  const row = LIGHT_KIND_TABLE[kind] ?? LIGHT_KIND_TABLE.torch;
  return (tone && row.tones?.[tone]) || row.look;
}

/** The tones a kind may be drawn in, by key; empty for a kind with none. */
export function lightTones(kind) {
  return Object.keys(LIGHT_KIND_TABLE[kind]?.tones ?? {});
}

/**
 * The source and multiple a kind borrows its reach from, `{of, times}`, or
 * null for a kind whose reach is its own or typed.
 */
export function lightBorrow(kind) {
  return LIGHT_KIND_TABLE[kind]?.borrows ?? null;
}
