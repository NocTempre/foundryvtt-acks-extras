/**
 * The Group generator's decisions and its presses, Foundry-free: which variants a family offers
 * and which carry a line, the picks a roll takes (a rule the family has no axis for is off), why
 * a press is refused, the cards a press into a chart fills, and the three presses themselves: `makeGroup`
 * for a new group, `makeLone` for a lone monster and `fillChart` for a chart that exists. Every dependency (the host maker, the
 * Roll, the delete, the chart's writers) is passed in, so the window supplies Foundry's and a check
 * supplies stubs. Nothing is rolled or made before one of the three presses: opening the window and
 * changing a pick write nothing.
 */
import { MODULE_ID } from "./constants.mjs";
import { emptyKeys, isPartRow, slotPosition, templateOf } from "../lib/org-chart-ui-logic.mjs";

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
 * @param {object} picks the window's state: `variant`, `context`, `state`, `scope`, `leaderSource`, `villageSource`, `choices`, `ticked`, `placeUuid`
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
    placeUuid: picks.placeUuid || "",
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

/**
 * A press on a lone monster, one with no family and no leader template: make its encounter group,
 * Roll the group's one stack on the monster's own line under the picked place and state, and
 * open what came of it. A refusal, or a throw, deletes the group made, so a refused press leaves
 * nothing. A name or folder the Judge picked is written after the Roll, over the group's own.
 *
 * @param {object} args
 * @param {Actor} args.monster the creature, loaded whole
 * @param {{name?: string, folder?: string, context: string, state: string}} args.picks
 * @param {(monster: Actor) => Promise<Actor|null>} args.make `makeEncounter`
 * @param {(group: Actor, stackKey: string, options: {context: string, state: string}) => Promise<object>} args.roll `rollEncounter`
 * @param {(uuids: string[]) => Promise<void>} args.remove delete the documents by uuid, a missing one skipped
 * @returns {Promise<{ok: boolean, reason?: string, name?: string, open?: string, faction?: boolean}>}
 */
export async function makeLone({ monster, picks, make, roll, remove }) {
  let group = null;
  try {
    group = await make(monster);
  } catch (err) {
    console.warn(`${MODULE_ID} | a group could not be made`, err);
  }
  if (!group) return { ok: false, reason: "failed" };
  const stackKey = group.system?.stacks?.[0]?.key ?? "";
  let rolled;
  try {
    rolled = stackKey ? await roll(group, stackKey, { context: picks.context, state: picks.state }) : { ok: false, reason: "failed" };
  } catch (err) {
    console.warn(`${MODULE_ID} | a group could not be rolled`, err);
    rolled = { ok: false, reason: "failed" };
  }
  if (!rolled?.ok) {
    await remove([group.uuid]);
    return { ok: false, reason: rolled?.reason ?? "failed", name: rolled?.name ?? "" };
  }
  const patch = { ...(picks.name?.trim() ? { name: picks.name.trim() } : {}), ...(picks.folder ? { folder: picks.folder } : {}) };
  if (Object.keys(patch).length) await group.update(patch).catch((err) => console.warn(`${MODULE_ID} | the group's name and folder were not set`, err));
  return { ok: true, open: group.uuid, faction: false };
}

/**
 * The cards a press into a chart fills, in reading order, from the view the press was opened on (a
 * group's cut chart already cut). A card named is the only one. A part row is no unit and is left;
 * so is a card whose own record names another family than the one picked, and a card that
 * names none takes the picked family. An empty chart with no card at all starts at its top, the
 * one key `""`. Read once at the press and filled as listed: a roll of one unit leaves empty
 * cards beneath it, and they are not this press's to fill.
 * @param {object} args
 * @param {object} args.view `org.orgChart`'s view of the host, cut to the window's root where it has one
 * @param {object[]} args.rows the host's rows
 * @param {object|null} [args.hostGen] the host's own record (`org.hostGenOf`)
 * @param {string} [args.rowKey] the one card the window was opened on
 * @param {string} [args.familyUuid] the family on the window
 * @returns {string[]}
 */
export function fillKeys({ view, rows, hostGen = null, rowKey = "", familyUuid = "" }) {
  const fits = (key) => {
    if (isPartRow(rows, key)) return false;
    const own = templateOf(rows, key, hostGen).template;
    return !own || !familyUuid || own === familyUuid;
  };
  const empty = emptyKeys(view);
  if (rowKey) return empty.includes(rowKey) && fits(rowKey) ? [rowKey] : [];
  if (!(view?.rows ?? []).length) return [""];
  return empty.filter(fits);
}

/**
 * The unit rows a press may be told the share and troop of: the cards it will fill that sit beneath a
 * top row, each with its label and where it stands in the chart.
 * @param {string[]} keys `fillKeys`
 * @param {object[]} rows the host's rows
 * @param {object} view the same view
 * @returns {{key: string, label: string, kind: string, depth: number, topKind: string}[]}
 */
export function unitSlots(keys, rows, view) {
  return keys.filter((k) => k && rows.find((r) => r.key === k)?.parentKey).map((key) => ({
    key,
    label: view.rows.find((r) => r.key === key)?.label ?? key,
    kind: rows.find((r) => r.key === key)?.kind ?? "",
    ...slotPosition(rows, key),
  }));
}

/**
 * A press into a chart that exists: write the share and troop the Judge picked for each unit row, then
 * Roll each listed card with the picks, one at a time. Nothing is deleted on a refusal: the chart's host
 * is the Judge's, and a Roll that refuses has already cleaned up after itself. The first refusal stops
 * the press and says what was filled before it.
 *
 * @param {object} args
 * @param {Actor} args.host the chart's host
 * @param {string[]} args.keys `fillKeys`
 * @param {Actor} args.family the family template, loaded whole
 * @param {object} args.picks as for `rollArgsOf`, with `slots`, a share and troop (and unit word) by row key
 * @param {{troops: boolean, traits: boolean, gear: boolean}} args.carried
 * @param {object} args.chart what the press reads and writes on the chart: `rows(host)`, `exists(uuid)`, `clear(host, key)`, `edit(host, key, fields)`, `after(host, run)` (the host the next Roll continues on) and `roll`, `rollOrganisation`
 * @returns {Promise<{ok: boolean, filled: number, host: Actor, runs: object[], reason?: string, name?: string}>}
 */
export async function fillChart({ host, keys, family, picks, carried, chart }) {
  let at = host;
  const runs = [];
  for (const key of keys) {
    const pick = picks.slots?.[key];
    if (!pick || !(pick.shareKind || pick.troop)) continue;
    const row = chart.rows(at).find((r) => r.key === key);
    if (!row || row.holderUuid) continue;
    const blank = !row.kind;
    const wrote = await chart.edit(at, key, { gen: { shareKind: pick.shareKind ?? "", troop: pick.troop ?? "" }, ...(blank && pick.kind ? { kind: pick.kind } : {}) });
    if (!wrote?.ok) return { ok: false, filled: 0, host: at, runs, reason: wrote?.reason ?? "failed", name: wrote?.name ?? "" };
  }
  for (const key of keys) {
    const row = key ? chart.rows(at).find((r) => r.key === key) : null;
    if (key && !row) continue;
    if (row?.holderUuid) {
      if (await chart.exists(row.holderUuid)) continue;
      const cleared = await chart.clear(at, key);
      if (!cleared?.ok) return { ok: false, filled: runs.length, host: at, runs, reason: cleared?.reason ?? "failed", name: cleared?.name ?? "" };
    }
    let run;
    try {
      run = await chart.roll({ host: at, rowKey: key, template: family, ...rollArgsOf(picks, carried) });
    } catch (err) {
      console.warn(`${MODULE_ID} | a card could not be generated`, err);
      run = { ok: false, reason: "failed" };
    }
    if (!run?.ok) return { ok: false, filled: runs.length, host: at, runs, reason: run?.reason ?? "failed", name: run?.name ?? "" };
    runs.push(run);
    at = await chart.after(at, run);
  }
  return { ok: true, filled: runs.length, host: at, runs };
}
