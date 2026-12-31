// @ts-check
/** A playthrough's faults told for a person: what the walk was doing and why it could not, with the same cause told once and the places it was met at after it. The faults as the runner worded them stay in the walk's own record. */

import { unlabelled } from "./carry-on.mjs";

/** How many places a cause is told with; the rest are counted. */
const TOLD = 12;

/** Why a press could not be made, by the runner's own words for it, the first that is there. */
const HINDERED = /** @type {const} */ ([
  [/intercepts pointer events/u, "something else lies over it"],
  [/element is not visible|Received: +hidden/u, "it is on a page that is not showing"],
  [/element is not enabled|Received: +disabled/u, "it is switched off"],
  [/element is outside of the viewport/u, "it lies outside the screen"],
  [/element is not stable/u, "it did not stand still"],
  [/strict mode violation/u, "there is more than one"],
  [/did not find some options/u, "the choice is not in the list"],
]);

/** What a hand was doing, by the runner's call. */
const DOING = /** @type {Record<string, string>} */ ({ click: "press", dblclick: "press twice", check: "tick", uncheck: "untick", fill: "write in", selectOption: "choose from", dragTo: "drag", press: "type in", inputValue: "read", textContent: "read", getAttribute: "read" });

/** The last thing a locator names, in words: its button, its field, its box, or the window alone. */
function thingOf(/** @type {string} */ said) {
  const names = [...said.replaceAll("\\", "").matchAll(/\[(?<kind>data-action|data-field|data-bucket|data-tab|name)[*^$]?="(?<name>[^"]+)"\]/gu)];
  const { kind = "", name = "" } = names.at(-1)?.groups ?? {};
  if (!name) return "a part of the window";
  return `the ${name} ${{ "data-action": "button", "data-bucket": "drop box", "data-tab": "tab" }[kind] ?? "field"}`;
}

/** A sentence the runner says twice, once for the wait and once for the check, said once. */
const once = (/** @type {string} */ text) => {
  const half = (text.length - 1) / 2;
  return Number.isInteger(half) && text.slice(0, half) === text.slice(half + 1) ? text.slice(0, half) : text;
};

/** @typedef {{ at: string, why: string, more: string, jump?: boolean }} Fault where it was met, what went wrong, what is this place's own about it, and whether a jump before it may be its cause */

/** @type {(told: string) => Fault} One fault of a walk's list, read into its parts. */
export function readFault(told) {
  const cut = told.indexOf(": ");
  const at = cut > 0 ? told.slice(0, cut) : "";
  const said = (cut > 0 ? told.slice(cut + 2) : told).trim();
  const hindered = HINDERED.find(([sign]) => sign.test(said))?.[1];

  const call = /^locator\.(?<verb>\w+): /u.exec(said)?.groups;
  if (call) return { at, why: `could not ${DOING[call["verb"] ?? ""] ?? "use"} ${thingOf(said)}: ${hindered ?? "it never appeared"}`, more: "" };
  if (/^page\.\w+: |^\w*Error: /u.test(said)) return { at, why: "the walkthrough's own code failed, which says nothing of the module", more: said.replace(/^page\.\w+: /u, "").split(/ at /u, 1)[0]?.slice(0, 160) ?? "" };

  const check = said.search(/expect(?:\.poll)?\([^)]*\)\.?/u);
  if (check < 0) {
    const [why = "", ...more] = said.split(/; (?=its card says: |the last throw was )/u);
    return { at, why: why.slice(0, 260), more: more.join("; ").slice(0, 160) };
  }
  const [hoped = "", aside = ""] = once(said.slice(0, check).trim()).split("; before the step ", 2);
  const element = said.includes("locator(");
  const seen = /Received: +(?<value>[^ ].*?)(?= (?:Call [Ll]og|Timeout):|$)/u.exec(said)?.groups?.["value"]?.slice(0, 80);
  const wanted = /Expected: +(?<value>[^ ].*?)(?= Received:|$)/u.exec(said)?.groups?.["value"]?.slice(0, 80);
  const reason = hindered ?? (said.includes("element(s) not found") ? "it never appeared" : "");
  if (element) return { at, why: `${hoped ? `this did not come about: ${hoped}` : `could not see ${thingOf(said)}`}${reason ? `: ${reason}` : ""}`, more: "" };
  return { at, why: hoped ? `this did not come about: ${hoped}` : "a check without words of its own failed", more: wanted !== undefined && seen !== undefined ? `wanted ${wanted}, got ${seen}${aside ? `; before the step ${aside}` : ""}` : aside };
}

/** @type {(told: string[]) => string[]} A walk's faults, a line for each cause, those met most first. */
export function plainFaults(told) {
  /** @type {Map<string, Fault[]>} */
  const causes = new Map();
  for (const line of told) {
    const { said, jump } = unlabelled(line);
    const fault = { ...readFault(said), jump };
    const key = `${String(jump)} ${fault.why.replaceAll(/\d+/gu, "#")}`;
    causes.set(key, [...(causes.get(key) ?? []), fault]);
  }
  const byMost = [...causes.values()].sort((a, b) => b.length - a.length);
  return byMost.map((met) => {
    const [first = { at: "", why: "", more: "" }] = met;
    const places = [...new Set(met.map(({ at }) => at).filter(Boolean))];
    const where = `${places.slice(0, TOLD).join("; ")}${places.length > TOLD ? `; and ${String(places.length - TOLD)} more` : ""}`;
    const more = first.more ? ` (${met.length > 1 ? "the first: " : ""}${first.more})` : "";
    return `${String(met.length)} time${met.length === 1 ? "" : "s"}, ${first.why}${more}${where ? `. At: ${where}` : ""}${first.jump ? " (may come from the jump before it)" : ""}`;
  });
}
