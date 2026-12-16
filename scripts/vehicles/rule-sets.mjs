/**
 * The rules documents a vehicle's sheet reads, as data: `travel` is its land
 * speed, draft figures and the weather that slows the ground; `sea` is its
 * voyage figures (speeds, crew seats, the navigation and hazard throws, hull
 * damage), with the `throws` document the natural-die edges of those throws read.
 */
export default {
  travel: { docs: ["travel", "weather"] },
  sea: { docs: ["voyages", "throws"] },
};
