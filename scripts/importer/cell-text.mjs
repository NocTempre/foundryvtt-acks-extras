// @ts-check
/**
 * What a staged stat-block cell prints, as text: a figure is written out, and a
 * cell that holds neither text nor a figure is empty.
 * @param {unknown} cell
 * @returns {string}
 */
export function cellText(cell) {
  if (typeof cell === "string") return cell;
  return typeof cell === "number" ? String(cell) : "";
}
