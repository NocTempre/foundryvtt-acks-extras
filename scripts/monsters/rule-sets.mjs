// @ts-check
/**
 * The rules documents the monsters' sheet and updates read, as data. `sheet` is
 * what the art row, the Statblock and a folded card's pins draw from: the kit
 * dice and body form (the monsters document) and the throws and the healing
 * rate (the formation and survival documents). `body` is the monsters document
 * alone, for the Classification tab's body form, save rows and default score
 * and the Animal tab's trained roles. `load` is the load rule and the rider's
 * body weight, which the Statblock's load line and the Inventory tab read.
 * `generate` is the monsters document alone, for the group generator, the
 * carry press and the attack seam's Strength row; the generated creature's
 * grade, kit and organisation are read from it.
 */
export default {
  sheet: { docs: ["monsters", "formation", "survival"] },
  body: { docs: ["monsters"] },
  load: { docs: ["monsters", "capacity"] },
  generate: { docs: ["monsters"] },
};
