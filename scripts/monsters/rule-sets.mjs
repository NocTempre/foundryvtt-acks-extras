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
 * grade, kit and organisation are read from it. `experience` is what a
 * defeated creature is worth, for the Work out XP press. `bodies` is what a
 * slain one's body is worth, for the Work out its parts press. `growth` is
 * what its attributes, age and Hit Dice gained do to a creature's figures, with
 * the attack throws by Hit Dice. `training` is how one is tamed and trained, with
 * the roles' names.
 */
export default {
  sheet: { docs: ["monsters", "formation", "survival"] },
  body: { docs: ["monsters"] },
  load: { docs: ["monsters", "capacity"] },
  generate: { docs: ["monsters"] },
  experience: { docs: ["experience"] },
  bodies: { docs: ["harvest"] },
  growth: { docs: ["creatures", "monsters"] },
  training: { docs: ["creatures", "monsters"] },
};
