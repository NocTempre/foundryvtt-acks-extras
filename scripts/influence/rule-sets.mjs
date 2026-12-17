/**
 * The rules documents the influence roller reads, as data: `roller` is the
 * morale pages its morale mode rolls on and prints, and the wage ladder and
 * signing bonus a bribe is priced from, and the influence document's figures (`availability` is named because
 * `henchmanWage` answers its grid's wage where the ladder is not imported).
 * The window is a console: it loads the set when it opens and writes nothing
 * from a table. `rules.mjs` builds the set.
 */
export default {
  roller: { docs: ["morale", "wages", "availability", "influence"] },
};
