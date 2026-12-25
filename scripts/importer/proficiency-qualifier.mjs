// @ts-check
/** A proficiency entry that prints a qualifier beside its name, split into its parts. */

/**
 * "<name> <n>+ (<which>)", "<name> <rank> (<which>)" or "<name> (<which>)
 * <rank>": the bare name, the throw where one is printed, and the rank and the
 * qualifier as `note`. Null for an entry of another shape.
 * @param {string} token
 * @returns {{name: string, target: number|null, note: string}|null}
 */
export function splitQualifier(token) {
  const open = token.indexOf("(");
  const close = token.indexOf(")", open);
  if (open <= 0 || close === -1) return null;
  const words = token.slice(0, open).trim().split(" ");
  const last = words.at(-1) ?? "";
  const figure = /^\d+\+?$/u.test(last) ? last : "";
  if (figure) words.pop();
  const name = words.join(" ");
  if (!name || /\d/u.test(name)) return null;
  const isThrow = figure.endsWith("+");
  const rank = token.slice(close + 1).trim() || (isThrow ? "" : figure);
  return { name, target: isThrow ? Number.parseInt(figure, 10) : null, note: [rank, token.slice(open + 1, close).trim()].filter(Boolean).join(", ") };
}
