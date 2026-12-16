// @ts-check
/**
 * The chips a card or a group row draws for the figures a generation recorded on
 * its stacks' `gen` (`group-data.mjs`): how many bodies speak the common tongue
 * and the mount they ride, as plain data. A chip is drawn only where the
 * generation wrote its figure; a count of nought, a blank mount and a stack no
 * generation made draw none. Several stacks (a chart card's holder) add their
 * speakers, and a mount named twice is one chip. Foundry-free: strings arrive
 * through `say(key, data)` under the group lang prefix, and the mount's actor
 * through `find(mount)`, so the suite reads it with no world.
 */

/**
 * A mount a generation recorded: its printed label and the actor it was matched to.
 *
 * @typedef {{ uuid?: string | number, label?: string | number }} Mount
 */

/**
 * A group stack, as far as its generation figures go.
 *
 * @typedef {{ gen?: { cite?: string | null, speakers?: number | string | null, mount?: Mount | null } | null }} GenStack
 */

/**
 * One chip: a tooltip and a label, and the actor it opens where it opens one.
 *
 * @typedef {{ kind: "speakers" | "mount", label: string, tip: string, uuid: string, openLabel: string }} GenChip
 */

/**
 * A recorded figure as a whole number of bodies, zero where it is none.
 *
 * @param {number | string | null | undefined} v
 * @returns {number}
 */
const bodies = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? 0 : Math.max(0, Math.floor(Number(v))));

/**
 * The page references of a set of stacks, joined once each.
 *
 * @param {Iterable<string>} cites
 * @returns {string}
 */
const joined = (cites) => [...cites].join(" · ");

/**
 * A tooltip's words with the page reference after them, where the generation recorded one.
 *
 * @param {string} words
 * @param {string} cite
 * @returns {string}
 */
const withCite = (words, cite) => (cite ? `${words} (${cite})` : words);

/**
 * What the stacks recorded: the speakers added up with their page references,
 * and each distinct mount with its own references.
 *
 * @param {ReadonlyArray<GenStack | null | undefined> | null | undefined} stacks
 * @returns {{ speakers: number, speakerCites: Set<string>, mounts: Map<string, { mount: Mount, cites: Set<string> }> }}
 */
function readStacks(stacks) {
  let speakers = 0;
  /** @type {Set<string>} */
  const speakerCites = new Set();
  /** @type {Map<string, { mount: Mount, cites: Set<string> }>} */
  const mounts = new Map();
  for (const stack of stacks ?? []) {
    const gen = stack?.gen;
    if (!gen) continue;
    const cite = (gen.cite ?? "").trim();
    const n = bodies(gen.speakers);
    if (n > 0) {
      speakers += n;
      if (cite) speakerCites.add(cite);
    }
    const mount = gen.mount;
    const label = String(mount?.label ?? "").trim();
    const uuid = String(mount?.uuid ?? "").trim();
    if (!mount || (!label && !uuid)) continue;
    const key = uuid || label.toLowerCase();
    const held = mounts.get(key) ?? { mount, cites: new Set() };
    if (cite) held.cites.add(cite);
    mounts.set(key, held);
  }
  return { speakers, speakerCites, mounts };
}

/**
 * The chips of a set of stacks.
 *
 * @param {ReadonlyArray<GenStack | null | undefined> | null | undefined} stacks group stacks (their `gen` is read)
 * @param {object} deps
 * @param {(key: string, data?: Record<string, unknown>) => string} deps.say the localizer under the group prefix
 * @param {(mount: Mount) => {uuid: string, name: string}|null} [deps.find] the mount's actor where it can be found, else null
 * @returns {GenChip[]} `uuid` and `openLabel` are blank for a chip that opens nothing
 */
export function genChipsOf(stacks, { say, find = () => null }) {
  /** @type {GenChip[]} */
  const chips = [];
  const { speakers, speakerCites, mounts } = readStacks(stacks);
  if (speakers > 0) {
    const cite = joined(speakerCites);
    chips.push({ kind: "speakers", label: say("chip.speakers", { n: speakers }), tip: withCite(say("chip.speakersTip"), cite), uuid: "", openLabel: "" });
  }
  for (const { mount, cites } of mounts.values()) {
    const found = find(mount);
    const name = String(mount.label ?? "").trim() || (found?.name ?? "").trim();
    if (!name) continue;
    chips.push({
      kind: "mount",
      label: say("chip.mount", { name }),
      tip: withCite(say("chip.mountTip", { name }), joined(cites)),
      uuid: found?.uuid ?? "",
      openLabel: found ? say("chip.mountOpen", { name }) : "",
    });
  }
  return chips;
}
