/**
 * The Group generator's decisions and its press, Foundry-free: which variants a family offers
 * and which carry a line, the picks a roll takes (a rule the family has no axis for is off), why
 * a press is refused, and the press itself for a new group. Every dependency (the host maker, the
 * Roll, the delete) is passed in, so the window supplies Foundry's and a check supplies stubs.
 * Nothing is rolled or made before `makeGroup`: opening the window and changing a pick write nothing.
 */
import { MODULE_ID } from "./constants.mjs";

/** The states a roll is made in, the window opens on the first. */
export const GENERATOR_STATES = Object.freeze(["wandering", "lair", "chance"]);

/** The places a line is read for. */
export const GENERATOR_CONTEXTS = Object.freeze(["wilderness", "dungeon"]);

/** The optional rules, by the key a roll reads them under. */
export const GENERATOR_RULES = Object.freeze(["troops", "traits", "gear"]);

/** How much of the chart a press makes: every unit (`all`, a Roll below) or the top unit alone (`top`, a Roll of one). */
export const GENERATOR_SCOPES = Object.freeze({ all: "below", top: "one" });

/** The family's `variant` axis, or null where it has none. */
const variantAxisOf = (family) => (family?.system?.toObject?.().axes ?? family?.system?.axes ?? []).find((a) => a.key === "variant") ?? null;

/**
 * The variants a family offers, each with whether its option carries an encounter line. A variant
 * with no line is listed and marked, and a press on it is refused with the reason.
 * @param {Actor|null} family the template, loaded whole
 * @returns {{key: string, label: string, hasLine: boolean, lairChance: number|null}[]} `lairChance` is the figure the line states, null where it states none
 */
export function variantsOf(family) {
  return (variantAxisOf(family)?.options ?? []).map((o) => {
    const encounter = o.flags?.[MODULE_ID]?.extras?.encounter ?? null;
    const chance = encounter?.lairChance;
    return { key: o.key, label: o.label || o.key, hasLine: !!encounter, lairChance: chance === null || chance === undefined || chance === "" || !Number.isFinite(Number(chance)) ? null : Number(chance) };
  });
}

/**
 * The key a window opens its variant on: the one asked for where the family lists it, else the
 * first variant with a line, else the first listed.
 * @param {{key: string, hasLine: boolean}[]} variants
 * @param {string} [asked]
 */
export function openingVariant(variants, asked = "") {
  return variants.find((v) => v.key === asked)?.key ?? variants.find((v) => v.hasLine)?.key ?? variants[0]?.key ?? "";
}

/**
 * The rules a roll is made under: each is on only where the Judge ticked it and the family carries
 * its axis, so a family without the axis never takes the rule.
 * @param {{troops: boolean, traits: boolean, gear: boolean}} carried `rulesCarried`
 * @param {Object<string, boolean>} ticked
 * @returns {{troops: boolean, traits: boolean, gear: boolean}}
 */
export const rulesFor = (carried, ticked) => Object.fromEntries(GENERATOR_RULES.map((k) => [k, !!carried?.[k] && ticked?.[k] !== false]));

/**
 * The arguments of the Roll for a set of picks.
 * @param {object} picks the window's state: `variant`, `context`, `state`, `scope`, `leaderSource`, `villageSource`, `choices`, `ticked`
 * @param {{troops: boolean, traits: boolean, gear: boolean}} carried the rules the family has an axis for
 * @returns {object}
 */
export function rollArgsOf(picks, carried) {
  return {
    variant: picks.variant,
    context: picks.context,
    state: picks.state,
    scope: GENERATOR_SCOPES[picks.scope] ?? GENERATOR_SCOPES.all,
    rules: rulesFor(carried, picks.ticked),
    leaderSource: picks.leaderSource || "",
    villageSource: picks.villageSource || "page",
    choices: picks.choices ?? { branch: {} },
  };
}

/**
 * The reason a press is not offered before it is made, as the key of the line that says why, or
 * null where it is. `described` is `describe`'s answer for the picks.
 * @param {{family: object|null, variants: {key: string, hasLine: boolean}[], variant: string, described: object|null}} facts
 * @returns {"noFamily"|"noLine"|"side"|null}
 */
export function unavailableReason({ family, variants, variant, described }) {
  if (!family) return "noFamily";
  if (!variants.find((v) => v.key === variant)?.hasLine) return "noLine";
  if (!described?.make?.line) return "side";
  return null;
}

/** The uuids to delete after a press that made something and then failed: what the Roll says it made, and the group made for it, each once, nothing the Roll already deleted. */
export function leftovers(run, rootUuid) {
  const gone = new Set(run?.deleted ?? []);
  return [...new Set([...(run?.created ?? []), rootUuid])].filter((u) => u && !gone.has(u));
}

/**
 * A press on a new group: make the family's host group, Roll the top row of it under the picks,
 * and open what came of it. On a refusal, or a throw, everything the press made is deleted, so
 * a refused press leaves nothing. A village is written onto a faction card the Roll makes and
 * deletes the host; the faction is what opens.
 *
 * @param {object} args
 * @param {Actor} args.family the family template, loaded whole
 * @param {object} args.picks as for `rollArgsOf`, with `name` and `folder` for the group
 * @param {{troops: boolean, traits: boolean, gear: boolean}} args.carried
 * @param {(family: Actor, options: {name: string, folder: string}) => Promise<{handled: boolean, actor?: Actor}>} args.host `generateHost`
 * @param {(args: object) => Promise<object>} args.roll `rollOrganisation`
 * @param {(uuids: string[]) => Promise<void>} args.remove delete the documents by uuid, a missing one skipped
 * @returns {Promise<{ok: boolean, reason?: string, name?: string, open?: string, faction?: boolean, run?: object}>} `open` is the uuid of the document to show
 */
export async function makeGroup({ family, picks, carried, host, roll, remove }) {
  let made;
  try {
    made = await host(family, { name: picks.name ?? "", folder: picks.folder ?? "" });
  } catch (err) {
    console.warn(`${MODULE_ID} | a group could not be made`, err);
    return { ok: false, reason: "failed" };
  }
  if (!made?.handled || !made.actor) return { ok: false, reason: made?.handled === false ? "noRecipe" : "failed" };
  const root = made.actor;
  const rowKey = root.system?.units?.[0]?.key ?? "";
  let run;
  try {
    run = await roll({ host: root, rowKey, template: family, ...rollArgsOf(picks, carried) });
  } catch (err) {
    console.warn(`${MODULE_ID} | a group could not be generated`, err);
    run = { ok: false, reason: "failed", created: [] };
  }
  if (!run?.ok) {
    await remove(leftovers(run, root.uuid));
    return { ok: false, reason: run?.reason ?? "failed", name: run?.name ?? "" };
  }
  return { ok: true, open: run.faction || root.uuid, faction: !!run.faction, run };
}
