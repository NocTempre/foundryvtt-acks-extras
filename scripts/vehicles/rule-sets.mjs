/**
 * The rules documents a vehicle's sheet reads, as data: `travel` is its land
 * speed, draft figures and the weather that slows the ground; `sea` is its
 * voyage figures (speeds, crew seats, the navigation and hazard throws, hull
 * damage); `cover` what a vehicle gives those riding in it; `engine` what each piece of artillery is and does. `both` is a press that reads the two: who boards for the best pace, and a ship's day beside a march's.
 */
export default {
  travel: { docs: ["travel", "weather"] },
  sea: { docs: ["voyages"] },
  cover: { docs: ["equipment"] },
  engine: { docs: ["warMachines"] },
  both: { docs: ["travel", "weather", "voyages"] },
};
