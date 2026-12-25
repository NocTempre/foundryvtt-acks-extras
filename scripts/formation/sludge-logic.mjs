// @ts-check
/**
 * Sewer sludge and its fumes (AX3 p. 64), as arithmetic: when the fumes call
 * for another save, when a sickness shows, and which saves somebody owes.
 * Foundry-free; every figure is passed in, null where nothing is imported.
 */

/** The figures a stretch of sludge holds, in the order its form draws them. */
export const SLUDGE_FIGURES = Object.freeze(/** @type {const} */ (["every", "guardedEvery", "guardBonus", "attack", "damage", "restTurns", "fallBonus", "reaction", "surprise", "initiative", "throws", "runShare"]));

/** The saves the sludge calls for: against the fumes, for a fall in it, and each day of the sickness. */
export const SLUDGE_SAVES = Object.freeze(/** @type {const} */ (["air", "fall", "day"]));

/** @typedef {typeof SLUDGE_SAVES[number]} SludgeSave */
/** @typedef {Record<typeof SLUDGE_FIGURES[number], number | null> & {onset: string}} Figures the onset in dice of hours */
/** @typedef {{rolled: number, target: number, saved: boolean}} Thrown */
/** @typedef {{showsAt: number, nextAt: number, shown: boolean, eaten: boolean}} Sickness when it shows, and when its next daily save falls due */
/** @typedef {{turns: number, rested: number, cloth: boolean, owes: Record<SludgeSave, number>, last: Partial<Record<SludgeSave, Thrown | null>>, sickness: Sickness | null}} SludgeState what one person carries of it */

/** @type {Readonly<SludgeState>} */
export const CLEAN = Object.freeze({ turns: 0, rested: 0, cloth: false, owes: Object.freeze({ air: 0, fall: 0, day: 0 }), last: Object.freeze({}), sickness: null });

/**
 * How many turns lie between saves against the fumes, or null where the figure is blank.
 * @param {SludgeState} state
 * @param {Figures} figures
 */
export const breathSpan = ({ cloth }, { every, guardedEvery }) => (cloth ? guardedEvery ?? every : every);

/**
 * One more turn in the fumes. Whoever they already weakened owes no further save.
 * @param {SludgeState} state
 * @param {Figures} figures
 * @param {boolean} weak
 * @returns {SludgeState}
 */
export function breathed(state, figures, weak) {
  if (weak) return { ...state, turns: 0, rested: 0 };
  const span = breathSpan(state, figures);
  const turns = state.turns + 1;
  if (span === null || turns < span) return { ...state, turns, rested: 0 };
  return { ...state, turns: 0, rested: 0, owes: { ...state.owes, air: state.owes.air + 1 } };
}

/**
 * One more turn out of the sludge: only a turn of rest counts toward clearing the head.
 * @param {SludgeState} state
 * @param {Figures} figures
 * @param {boolean} resting
 * @returns {{state: SludgeState, cleared: boolean}}
 */
export function aired(state, { restTurns }, resting) {
  const rested = resting ? state.rested + 1 : state.rested;
  const cleared = resting && restTurns !== null && rested >= restTurns;
  return { state: { ...state, turns: 0, rested: cleared ? 0 : rested }, cleared };
}

/**
 * Where a sickness stands at a time: whether it shows, and the daily saves that fell due since.
 * @param {Sickness} sickness
 * @param {number} now
 * @param {number} day the seconds in a day
 * @returns {{sickness: Sickness, due: number}}
 */
export function sickAt(sickness, now, day) {
  if (now < sickness.showsAt) return { sickness, due: 0 };
  const due = now < sickness.nextAt ? 0 : 1 + Math.floor((now - sickness.nextAt) / day);
  return { sickness: { ...sickness, shown: true, nextAt: sickness.nextAt + due * day }, due };
}

/**
 * The saves somebody owes, each kind once.
 * @param {SludgeState} state
 * @returns {SludgeSave[]}
 */
export const owedBy = ({ owes }) => SLUDGE_SAVES.filter((kind) => owes[kind] > 0);

/**
 * The state once a save is thrown. The first the fumes win settles every other owed against them.
 * @param {SludgeState} state
 * @param {SludgeSave} kind
 * @param {Thrown} thrown
 * @returns {SludgeState}
 */
export const threw = (state, kind, thrown) => ({ ...state, owes: { ...state.owes, [kind]: kind === "air" && !thrown.saved ? 0 : Math.max(0, state.owes[kind] - 1) }, last: { ...state.last, [kind]: thrown } });

/**
 * The part of a save's modifier the sludge gives: a covered mouth against the fumes, and the page's own for a fall.
 * @param {SludgeSave} kind
 * @param {SludgeState} state
 * @param {Figures} figures
 * @returns {number | null}
 */
export function saveBonus(kind, { cloth }, { guardBonus, fallBonus }) {
  if (kind === "air") return cloth ? guardBonus : null;
  return kind === "fall" ? fallBonus : null;
}
