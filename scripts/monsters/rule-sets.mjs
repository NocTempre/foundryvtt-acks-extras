// @ts-check
/**
 * The rules documents the monsters' sheet and updates read, as data. `sheet` is
 * the monster sheet's explanation: its body form, saves, kit dice and size,
 * which read the monsters document, and the Rolls tab's throws and the healing
 * rate, which read the formation and survival documents. `generate` is the
 * monsters document alone, for the group generator, the carry press and the
 * attack seam's Strength row; the generated creature's grade, kit and
 * organisation are read from it.
 */
export default {
  sheet: { docs: ["monsters", "formation", "survival"] },
  generate: { docs: ["monsters"] },
};
