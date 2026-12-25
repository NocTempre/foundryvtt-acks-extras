// @ts-check
/**
 * A tunnel drawn as the line along its middle, as the strips that cover it.
 */

/** @typedef {[number, number]} Point */

const HALF = 0.5;

/**
 * One strip for each piece of each line, its ends carried half a width past the joint so a bend leaves no gap.
 * @param {number[][]} lines each a flat `[x, y, x, y, …]`
 * @param {number} width
 * @returns {Point[][]}
 */
export function stripsOf(lines, width) {
  const half = width * HALF;
  return lines.flatMap((line) => {
    /** @type {Point[]} */
    const points = [];
    for (let at = 0; at + 1 < line.length; at += 2) points.push([Number(line[at]), Number(line[at + 1])]);
    return points.slice(1).flatMap(([x, y], at) => {
      const [fromX, fromY] = /** @type {Point} */ (points[at]);
      const length = Math.hypot(x - fromX, y - fromY);
      if (length === 0) return [];
      const along = { x: ((x - fromX) / length) * half, y: ((y - fromY) / length) * half };
      return [/** @type {Point[]} */ ([
        [fromX - along.x - along.y, fromY - along.y + along.x],
        [x + along.x - along.y, y + along.y + along.x],
        [x + along.x + along.y, y + along.y - along.x],
        [fromX - along.x + along.y, fromY - along.y - along.x],
      ])];
    });
  });
}
