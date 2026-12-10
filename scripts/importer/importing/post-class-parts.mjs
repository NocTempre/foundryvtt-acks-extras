/**
 * The parts of a community class a post prints in sentences and headed
 * paragraphs rather than in a build line, read from staging records only: the
 * proficiency picks and their levels, the class proficiency list, the path
 * options a class offers, and the level a section's own power is gained at.
 * Foundry-free; `post-classes.mjs` calls each and keeps what it answers. The
 * records' grouping by clause (`clausesOf`) is shared with the class and
 * clergy readers.
 */
import { slug } from "../../lib/vocab.mjs";
import { foldLabel } from "../printed-name.mjs";
import { VOCAB } from "../arb/terms.mjs";
import { levelOf } from "./build-terms.mjs";

/**
 * The records of a list grouped by the clause they were read in (their `group`),
 * in reading order: one array per clause.
 */
export function clausesOf(list) {
  const out = new Map();
  for (const r of list) out.set(r.group, [...(out.get(r.group) ?? []), r]);
  return [...out.values()];
}

/** A proficiency pick the class offers at a level: the class's own list or the general list. */
const PICKS = Object.freeze({
  class: { from: "classInventory", filter: "proficiencies", label: "Class proficiency" },
  general: { from: "generalList", filter: "any", label: "General proficiency" },
});

/**
 * The proficiency picks a progression states, as choice awards. A sentence that
 * opens with its levels gives them to every pick it names; otherwise each run
 * of levels belongs to the picks stated since the last run. A page that states
 * the progression in two places (a line of its stat block and its own section)
 * is read once: a pick at a level counts as many times as the line that states
 * it most often does.
 *
 * @param {object[]} records the `profLevels` records of one entry
 * @param {number|null} last the class's last level, past which no award is made
 * @returns {{awards: object[], unpaired: number}} `unpaired` counts the picks left with no level
 */
export function proficiencyAwards(records, last) {
  const awards = [];
  const emitted = new Map();
  let unpaired = 0;
  for (const block of new Set(records.map((r) => r.in.block))) {
    const own = new Map();
    const give = (pick, levels) => {
      const kind = PICKS[VOCAB.pick[foldLabel(pick.value)]];
      if (!kind) return;
      for (const level of levels) {
        if (last && level > last) continue;
        const key = `${kind.from}|${level}`;
        own.set(key, (own.get(key) ?? 0) + 1);
        if ((emitted.get(key) ?? 0) >= own.get(key)) continue;
        emitted.set(key, own.get(key));
        awards.push({ atLevel: level, kind: "choice", ref: "", name: "", choice: { from: kind.from, filter: kind.filter, count: 1, refs: [], label: kind.label }, note: "" });
      }
    };
    for (const clause of clausesOf(records.filter((r) => r.in.block === block))) {
      const lead = [];
      while (clause[lead.length]?.as === "level") lead.push(levelOf(clause[lead.length].value));
      let pending = [];
      let run = [];
      const flush = () => {
        for (const p of pending) give(p, run);
        pending = [];
        run = [];
      };
      for (const r of clause.slice(lead.length)) {
        if (r.as === "pick") {
          if (run.length) flush();
          if (lead.length) give(r, lead);
          else pending.push(r);
        } else run.push(levelOf(r.value));
      }
      if (run.length && pending.length) flush();
      else unpaired += pending.length;
    }
  }
  return { awards: awards.sort((x, y) => x.atLevel - y.atLevel), unpaired };
}

/**
 * The class proficiency list: each name resolved through `find` (a library
 * ability by its printed key), the rest kept by name.
 *
 * @param {object[]} records the `proficiencyList` records of one entry
 * @param {(name: string) => {ref: string}|null} find
 * @returns {{refs: string[], unresolved: string[], qualified: string[]}} `qualified` holds each name printed with a bracket, as printed
 */
export function proficiencyList(records, find) {
  const refs = [];
  const unresolved = [];
  const qualified = [];
  for (const clause of clausesOf(records)) {
    const name = clause.find((r) => r.as === "power");
    if (!name) continue;
    const bracket = clause.find((r) => r.as === "qualifier");
    if (bracket) qualified.push(`${name.value} (${bracket.value})`);
    const hit = find(name.value);
    if (hit && !refs.includes(hit.ref)) refs.push(hit.ref);
    else if (!hit) unresolved.push(name.value);
  }
  return { refs, unresolved, qualified };
}

/**
 * The path options a class offers, one per path heading, in page order.
 *
 * @param {object[]} records the entry's records, with the path fields among them
 * @param {{power: (name: string) => {ref: string}|null}} find resolves a path's power name to a library ability
 * @returns {{options: object[], keys: {name: string, records: object[]}[], refs: string[], count: number, unresolved: number, blank: number}}
 *   `keys` are each path's key-attribute records; `refs` the resolved powers of every path, once each; `count` the size of the first path's list
 */
export function pathOptions(records, { power }) {
  const mine = records.filter((r) => r.field.startsWith("path")).sort((a, b) => a.in.block - b.in.block || a.in.at - b.in.at);
  const paths = [];
  for (const r of mine) {
    if (r.field === "pathName") paths.push({ name: r.value, keys: [], powers: [], styles: [], note: [], blankStyles: false });
    else if (paths.length) {
      const p = paths.at(-1);
      if (r.field === "pathKey") p.keys.push(r);
      else if (r.field === "pathPowers" && r.as === "power") p.powers.push(r.value);
      else if (r.field === "pathStyles") {
        if (r.as === "style") {
          const key = VOCAB.style[foldLabel(r.value)];
          if (key) p.styles.push(key);
        } else if (r.as === "text") p.blankStyles = true;
      } else if (r.field === "pathNote") p.note.push(r.value);
    }
  }
  const refs = [];
  let unresolved = 0;
  for (const p of paths) {
    for (const name of p.powers) {
      const hit = power(name);
      if (!hit) unresolved++;
      else if (!refs.includes(hit.ref)) refs.push(hit.ref);
    }
  }
  const options = paths.map((p) => ({
    key: slug(p.name),
    label: p.name,
    note: p.note.join(" "),
    training: { weapons: [], armour: "", styles: p.blankStyles ? [] : p.styles },
  }));
  return { options, keys: paths.filter((p) => p.keys.length).map((p) => ({ name: p.name, records: p.keys })), refs, count: paths[0]?.powers.length ?? 0, unresolved, blank: paths.filter((p) => p.blankStyles).length };
}
