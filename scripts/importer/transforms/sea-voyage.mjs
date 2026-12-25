// @ts-check
/**
 * A vessel's day at sea (RR pp. 318-322), from the staging tables the
 * `voyages` extraction keeps to that document's engine tables: the wind's
 * compass bands and rolls, the points of sail, the gale, the sea's weather,
 * the day's fishing and scurvy. It reads no source. A figure that is not read is left out.
 */

/** The document the tables join; the same id the voyages binding writes. */
export const SEA_VOYAGE_DOC_ID = "voyages";

/**
 * The engine tables and the raw tables they are read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({
  [SEA_VOYAGE_DOC_ID]: { windDirection: "windDirectionRaw", windRolls: "seaDayProse", pointsOfSail: "seaDayProse", gale: "seaDayProse", seaWeather: "seaDayProse", fishing: "seaDayProse", scurvy: "seaDayProse" },
});

/** @typedef {Record<string, unknown>} Figures one passage's values by key */

/**
 * The passage's value under a key as a positive number, or null.
 * @param {Figures | undefined} from
 * @param {string} key
 * @returns {number | null}
 */
const figure = (from, key) => {
  const n = Number(from?.[key]);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * A share two values print as a fraction, or null when either is missing.
 * @param {Figures | undefined} from
 * @param {string} name  the stem both keys share
 * @returns {number | null}
 */
const fraction = (from, name) => {
  const over = figure(from, `${name}Over`);
  const under = figure(from, `${name}Under`);
  return over && under ? over / under : null;
};

/**
 * What a share taken off leaves, or null.
 * @param {number | null} lost
 * @returns {number | null}
 */
const left = (lost) => (lost !== null && lost < 1 ? 1 - lost : null);

/**
 * A record without its missing figures, or null when it holds none.
 * @param {Record<string, unknown>} record
 * @returns {Record<string, unknown> | null}
 */
const held = (record) => {
  const kept = Object.entries(record).filter(([, value]) => value !== null && value !== undefined);
  return kept.length > 0 ? Object.fromEntries(kept) : null;
};

/**
 * The engine tables from the raw ones; a table with nothing read is left out.
 * @param {{windDirectionRaw?: Record<string, {min?: number, max?: number | null}>, seaDayProse?: Record<string, Figures>}} [raw]
 * @returns {Record<string, unknown>}
 */
export function assembleSeaVoyage({ windDirectionRaw, seaDayProse } = {}) {
  const { direction, mariner, strength, weather, snow, fishing, scurvy } = seaDayProse ?? {};
  const bands = Object.entries(windDirectionRaw ?? {}).flatMap(([key, row]) => (Number.isFinite(row.min) && Number.isFinite(row.max) ? [{ key, min: row.min, max: row.max }] : []));
  const percent = figure(direction, "madeGood");
  const off = (/** @type {Figures | undefined} */ from, /** @type {string} */ key) => {
    const n = figure(from, key);
    return n === null ? null : -n;
  };
  return held({
    windDirection: bands.length > 0 ? bands : null,
    windRolls: held({ strength: strength?.["strengthDice"], direction: direction?.["directionDice"], winter: figure(strength, "winter") }),
    pointsOfSail: held({ beam: fraction(strength, "beam"), broad: fraction(strength, "broad"), madeGood: percent === null ? null : percent / 100, strongTack: fraction(strength, "strongTack"), masterPoints: figure(mariner, "points") }),
    gale: held({ hour: strength?.["galeDice"], damage: strength?.["galeDamage"] }),
    fishing: held({ target: figure(fishing, "target"), survival: figure(fishing, "survival"), feeds: figure(fishing, "feeds") }),
    scurvy: held({ months: figure(scurvy, "months"), loss: figure(scurvy, "loss"), recover: figure(scurvy, "recover") }),
    seaWeather: held({ fogSpeed: left(figure(weather, "fogSpeedLost")), snowSpeed: left(figure(snow, "snowSpeedLost")), fogNavigation: off(weather, "fogNavigation"), rainNavigation: off(weather, "rainNavigation") }),
  }) ?? {};
}
