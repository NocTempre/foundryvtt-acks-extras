/* global game, foundry, fromUuid, fromUuidSync */
/**
 * The provider of the organisation Roll:
 * the Foundry half that reads a family template and a chart's row, rolls
 * with `planOrganisationRoll`, plans the write with lib's `planRoll`, and carries
 * it out through lib's executor, supplying what lib knows nothing of: how a
 * prototype spec becomes an actor and how a leader is made. It then hands the
 * treasure to the pot and whispers the Judges' card. Never throws for a refusal:
 * every answer is `{ok, reason?}`, with every id made in `created`.
 */
import { dealRows } from "../treasure/printed-hoards.mjs";
import { MODULE_ID } from "./constants.mjs";
import { generateFromTemplate } from "../lib/template-generate.mjs";
import { axesOf, variantOptionOf } from "../lib/template-logic.mjs";
import { isFromLine, isMonsterChassis } from "../lib/actor-read.mjs";
import { libraryRows } from "../lib/library.mjs";
import { loadVariantCreatures, variantCreatures } from "../lib/template-variants.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { ORG_PROTOTYPE_FLAG, hostGenOf, makeFaction, nodesOf, orgHostOf, planRoll, rostersHolding, rowAncestors, runPlan, unitsOf } from "../lib/org.mjs";
import { setParentGroup } from "../lib/group.mjs";
import { IN_LAIR_FLAG } from "../lib/in-lair.mjs";
import { lairOfRow } from "../lib/lair-logic.mjs";
import { addOccupant, removeOccupant } from "../lib/place.mjs";
import { holdsUnitsOfUnits, isGenerateRoot, listedElsewhere, needsFactionCard } from "./generate-host.mjs";
import { makeLoc } from "../lib/util.mjs";
import { letterOf } from "../treasure/search-logic.mjs";
import { newPot, potOf, setDealMonsters } from "../treasure/pot.mjs";
import { GRADE_SOURCE, NO_TRAIT, NO_TROOP, importedOrganisation } from "./organisation.mjs";
import { STANDARD_ROLE } from "./roles.mjs";
import { planOrganisationRoll } from "./organisation-logic.mjs";
import { cardView, withHoards } from "./organisation-card.mjs";
import { monsterSets } from "./rules.mjs";
import { KIT_BASE_FLAG } from "./kit-logic.mjs";

const loc = makeLoc("ACKS-MONSTERS");

const FACTION_TYPE = `${MODULE_ID}.faction`;

/** The flag key a generated leader carries the figures with no field of their own under. */
export const LEADER_FLAG = "leaderRoll";

const refused = (reason, extra = {}) => ({ ok: false, reason, created: [], ...extra });

/** The template's variant option for a breed: where the encounter lines and the recipe live. */
/** The Role cell `variant|role` of a template, or null. */
const cellOf = (template, variant, role) => (template.system?.cells ?? []).find((c) => c.key === `${variant}|${role}`) ?? null;

/**
 * The Role a body takes where its spec names none: the rank-and-file key, pinned where the
 * template's Role axis has no default of its own to stand for it (an axis with neither default nor
 * pin rolls among every option, leaders included). A pin lands only where the axis lists the key
 * and a cell or patch makes it available; `ROLE_NO_ROLL` is what keeps a body off the roll where
 * it does not. Null where the axis has a default, or is absent.
 */
function bodyRoleOf(family) {
  const axis = axesOf(family).find((a) => a.key === ROLE_AXIS);
  return !axis || axis.default ? null : STANDARD_ROLE;
}

/** The Role axis's key, the importer's structural name for it (`roleAxis`). */
const ROLE_AXIS = "role";

/** The axes a minted body never rolls: a body takes the rank and file or no role at all, never a leader's. */
export const ROLE_NO_ROLL = Object.freeze([ROLE_AXIS]);

/**
 * The axes a spec pins on the family template; every axis the roll decided is pinned, so a mint never rolls beside it.
 * @param {object} spec the prototype or leader spec
 * @param {object} [extra] further pins
 * @param {Actor|null} [family] the family template, read for the role a body without one takes
 */
export function pinsOf(spec, extra = {}, family = null) {
  const pins = { variant: spec.variant, troop: spec.troop || NO_TROOP, trait: spec.trait || NO_TRAIT, ...extra };
  if (spec.kit) Object.assign(pins, { kit: String(spec.kit) });
  const role = spec.role || bodyRoleOf(family);
  if (role) pins.role = role;
  if (spec.grade === GRADE_SOURCE) pins.leaderSource = GRADE_SOURCE;
  return pins;
}

/**
 * The pins one leader is generated under: the spec's axes with the role, troop and trait the
 * leader's unit fixed, and the gear the roll gave it. The Roll and a hand's Make read it alike.
 * @param {object} spec the leader's prototype spec (`variant`, `grade`, and a `role` where it names one)
 * @param {{role?: string, troop?: string, trait?: string, gear?: string[]}} op the leader the plan names
 * @param {Actor|null} [family] the family template
 * @returns {object}
 */
export function leaderPinsOf(spec, op, family = null) {
  return pinsOf({ ...spec, role: spec.role || op.role, troop: op.troop, trait: op.trait }, op.gear?.length ? { gear: op.gear } : {}, family);
}

/**
 * Make one leader actor from the family template: generated under `leaderPinsOf`, then given the
 * figures with no field of their own (a mount, whether it speaks Common) on its leader flag. The
 * one leader maker: the Roll's provider calls it and so does a hand's Make through the chart service.
 * It marks nothing as a minted prototype, so no Delete treats a leader as one.
 * @param {Actor} family the family template
 * @param {object} spec as for `leaderPinsOf`
 * @param {object} op as for `leaderPinsOf`, with `speaksCommon` where the roll threw it and `fixedHp` where the recipe fixes the leader's hit points, and `lair` where the roll found them at home
 * @param {object|null} [mount] the mount a leader rides, as a stack records it
 * @returns {Promise<Actor|null>}
 */
export async function makeLeaderActor(family, spec, op, mount = null) {
  const actor = await generateFromTemplate(family, { pins: leaderPinsOf(spec, op, family) });
  if (!actor) return null;
  const figures = { ...(mount ? { mount } : {}), ...(op.speaksCommon != null ? { speaksCommon: Boolean(op.speaksCommon) } : {}) };
  const hp = Number(op.fixedHp) || 0;
  const update = {
    ...(Object.keys(figures).length ? { [`flags.${MODULE_ID}.${LEADER_FLAG}`]: figures } : {}),
    ...(op.lair ? { [`flags.${MODULE_ID}.${IN_LAIR_FLAG}`]: true } : {}),
    ...(hp ? { "system.hp.value": hp, "system.hp.max": hp } : {}),
  };
  if (Object.keys(update).length) await actor.update(update);
  return actor;
}

/** The creatures an outside reference may name: the library's own, and the variants its held templates stand for. */
export const outsideLibrary = () => [
  ...libraryRows("Actor", isMonsterChassis).map((row) => ({ name: row.name, uuid: row.uuid, fromLine: isFromLine(row) })),
  ...variantCreatures().map(({ name, uuid, label, variant }) => ({ name, uuid, label, variant })),
];

/** The world actor already minted for a prototype key, or null. A stack's own copy under a kit carries the key too and is never the one handed to another stack. */
const mintedFor = (key) => [...game.actors].find((a) => a.flags?.[MODULE_ID]?.[ORG_PROTOTYPE_FLAG] === key && !a.flags[MODULE_ID][KIT_BASE_FLAG]) ?? null;

/**
 * The template a prototype is made from: the one it names, else the roll's own family.
 * @param {unknown} spec
 * @param {unknown} family
 */
const templateOf = async (spec, family) => {
  const { template } = /** @type {{template?: string}} */ (spec);
  return /** @type {Actor.Stored} */ (template ? await fromUuid(/** @type {never} */ (template)) : family);
};

/**
 * The world actor of one prototype spec: the one already minted for its key, else a new one
 * generated from the family with every axis the spec decided pinned and marked with the key.
 * The Roll mints through it, and so does an Edit that changes a stack's troop.
 * @param {Actor} family the family template
 * @param {object} spec the prototype spec
 * @param {string} protoKey its key
 * @param {{mayMake?: boolean}} [options] `mayMake: false` answers only an actor already minted
 * @returns {Promise<{actor: Actor, made: boolean}|null>}
 */
export async function mintPrototype(family, spec, protoKey, { mayMake = true } = {}) {
  const held = mintedFor(protoKey);
  if (held) return { actor: held, made: false };
  if (!mayMake) return null;
  const source = await templateOf(spec, family);
  const actor = await generateFromTemplate(source, { pins: pinsOf(spec, {}, /** @type {never} */ (source)), noRoll: ROLE_NO_ROLL });
  if (!actor) return null;
  await actor.update({ [`flags.${MODULE_ID}.${ORG_PROTOTYPE_FLAG}`]: protoKey });
  return { actor, made: true };
}

/**
 * Roll an organisation into a chart row.
 *
 * @param {object} args
 * @param {Actor|null} [args.host] a faction or a group hosting the chart; none makes the top unit's group the host. A village (a top unit holding units that hold units) rolled with none, on a Generate root group, or at the top of a faction is written onto a faction: a card is made for the first two, the root group is deleted after, and `deleted` lists it
 * @param {string} [args.rowKey] the empty row to fill; blank starts a new top row
 * @param {Actor|string} [args.template] the family template (or its uuid); an empty row below the top reads it from its ancestor
 * @param {string} [args.variant] the breed's key
 * @param {"dungeon"|"wilderness"} [args.context]
 * @param {"wandering"|"lair"|"chance"} [args.state]
 * @param {"one"|"below"} [args.scope]
 * @param {{troops?: boolean, traits?: boolean, gear?: boolean}} [args.rules]
 * @param {string} [args.leaderSource]
 * @param {"page"|"table"} [args.villageSource]
 * @param {object} [args.choices] the Judge's choices where the page is silent
 * @param {string} [args.placeUuid] a place whose roster the top group joins
 * @param {Cards|string|null} [args.pot] a staged pot the treasure rows join; none makes a new one
 * @param {() => number} [args.rng]
 * @param {boolean} [args.card] post the Judges' card (default true)
 * @returns {Promise<{ok: boolean, reason?: string, created: string[], deleted?: string[], faction?: string, made?: object, host?: string, group?: string, rows?: object[], findings?: object[], treasure?: object, pot?: string, tree?: object}>} `created` holds every id made, a faction card included; `deleted` the root group a village's Roll took away; `host` the faction a village was written onto
 */
async function rollRun({ host = null, rowKey = "", template = null, variant = "", context, state, scope = "one", rules, leaderSource, villageSource, choices, placeUuid = "", pot = null, rng = Math.random, card = true } = {}) {
  // A host a Roll deleted (a Generate root group) still holds its rows in memory; a second Roll on it would make a second village.
  if (host && !host.isToken && host.id && game.actors && !game.actors.has(host.id)) return refused("noHost");
  const rows = host ? unitsOf(host) : [];
  const target = rowKey ? rows.find((r) => r.key === rowKey) : null;
  if (rowKey && !target) return refused("noRow");
  if (target?.gen?.part) return refused("part");
  if (target?.holderUuid) return refused("filled");

  // What the roll that began the chart recorded, read from the nearest ancestor that holds it, else from the host's own record (a Roll whose top unit is the host has no row to carry it).
  const above = target ? rowAncestors(rowKey, nodesOf(rows)).map((k) => rows.find((r) => r.key === k)).filter(Boolean) : [];
  const began = above.find((r) => r.gen?.variant) ?? null;
  const gen = { ...began?.gen ?? hostGenOf(host) };
  const own = target?.gen ?? {};
  const use = (given, key, fallback) => given ?? gen[key] ?? fallback;
  const family = typeof template === "string" ? await fromUuid(template).catch(() => null) : template ?? (gen.template ? await fromUuid(gen.template).catch(() => null) : null);
  if (!family) return refused("noTemplate");
  const key = use(variant || undefined, "variant", "");
  const option = variantOptionOf(family, key);
  const encounter = option?.flags?.[MODULE_ID]?.extras?.encounter ?? null;
  if (!encounter) return refused("noRecipe");

  // A shelf not yet indexed answers with no rows.
  await libraryRows("Actor", isMonsterChassis).pending;
  await loadVariantCreatures();
  const library = outsideLibrary();
  const org = importedOrganisation();
  const hdOf = (role) => Number(cellOf(family, key, role)?.flags?.[MODULE_ID]?.extras?.hd?.count) || null;
  const printedHp = (spec) => (spec.kind === "cell" && spec.role ? Number(cellOf(family, key, spec.role)?.merge?.hp?.max) || null : null);
  const inherit = target ? { trait: gen.trait ?? "", ...(own.shareKind ? { shareKind: own.shareKind } : {}), ...(own.troop ? { troop: own.troop } : {}) } : {};

  const tree = planOrganisationRoll({
    recipe: encounter.recipe ?? [], encounter, variant: key, context: use(context, "context", "wilderness"), state: use(state, "state", "wandering"),
    unit: target?.kind ?? "", rng, rules: use(rules, "rules", {}), leaderSource: use(leaderSource, "leaderSource", ""), villageSource: use(villageSource, "villageSource", "page"),
    org, library, choices: use(choices, "choices", {}), inherit, hdOf, printedHp,
    hasCell: (cell) => (family.system?.cells ?? []).some((c) => c.key === cell),
  });
  if (!tree.ok) return refused(tree.reason ?? "noTree");
  tree.gen.template = family.uuid;

  const hostRef = host ? { uuid: host.uuid, kind: host.type === FACTION_TYPE ? "faction" : "group" } : null;
  // A Generate-made root group is the top unit's own group, so the card made from it names its officer.
  const isRoot = hostRef?.kind === "group" && isGenerateRoot({ rows, row: target, stacks: (host.system?.stacks ?? []).length, officerUuid: host.system?.unit?.officerUuid ?? "" });
  const topHolder = isRoot ? host.uuid : "";
  const provider = {
    mint: (spec, { key: protoKey }) => mintPrototype(family, spec, protoKey),
    makeLeader: (op, spec, mount) => makeLeaderActor(family, spec, op, mount),
  };

  // A village rolled with no host, on a Generate root group, or at the top of a faction is the faction itself: its warbands and its parts are the faction's top rows.
  const asFaction = Boolean(tree.village) && (!hostRef || isRoot || (hostRef.kind === "faction" && !target?.parentKey));
  const onFaction = asFaction && hostRef?.kind === "faction";
  let faction = null;
  if (asFaction) {
    faction = onFaction ? host : await makeFactionCard({ name: host?.name || family.name, img: host?.img || family.flags?.[MODULE_ID]?.plate || family.img });
    if (!faction) return refused("notMade");
  }
  const plan = planRoll({
    host: asFaction ? { uuid: faction.uuid, kind: "faction" } : hostRef, rows: onFaction || !asFaction ? rows : [], rowKey: onFaction || !asFaction ? rowKey : "", tree, scope,
    labels: { camp: loc("organisation.camp") }, placeUuid, topHolder: asFaction ? "" : topHolder, topIsHost: asFaction, newKey: () => foundry.utils.randomID(),
  });
  if (!plan.ok) {
    if (asFaction && !onFaction) await faction.delete();
    return refused(plan.reason);
  }

  const run = await runPlan(plan, provider);
  const tops = asFaction ? Object.entries(plan.groups).filter(([k]) => plan.rows.find((r) => r.key === k)?.parentKey === "").map(([, ref]) => run.refs?.[ref] ?? "").filter(Boolean) : [];
  const groups = topHolder && !asFaction ? [topHolder, ...run.made.groups] : run.made.groups;
  const made = asFaction && !onFaction ? [faction.uuid] : [];
  const out = { ...run, created: [...made, ...run.created], host: asFaction ? faction.uuid : hostRef?.uuid ?? groups[0] ?? "", group: (asFaction ? tops[0] : "") || groups[0] || "" };
  if (asFaction) {
    out.faction = faction.uuid;
    out.factionResult = { ok: true };
  }
  if (!run.ok) return out;
  out.rows = plan.rows;
  out.findings = tree.findings;
  out.treasure = tree.treasure;
  out.tree = tree;

  if (asFaction && isRoot) {
    out.deleted = await retireRoot(host, tops);
  } else if (!asFaction) {
    const card_ = await makeCardIfVillage({ host: host ?? fromUuidSync(groups[0]), target, rowKey, tree, hostRef });
    if (card_) {
      out.faction = card_.ok ? card_.faction.uuid : "";
      out.factionResult = { ok: card_.ok, ...(card_.reason ? { reason: card_.reason } : {}) };
      if (card_.ok) out.created = [...out.created, card_.faction.uuid];
    }
  }

  const hand = tree.treasure?.deal ? await handOffTreasure({ run, hoards: tree.treasure.hoards, pot }) : null;
  if (hand?.pot) {
    out.pot = hand.pot;
    if (hand.made) out.created = [...out.created, hand.pot];
  }
  if (card) await postCard({ tree, groups, family, group: out.group, pot: hand?.pot ?? "", org });
  return out;
}

/** `rollRun` as an entry of the `generate` set: the monsters document loads first, and a roll whose tables did not load is refused as the roll's other refusals are. */
export const rollOrganisation = monsterSets.generate.command(rollRun, { refuse: () => refused("tablesUnloaded") });

/**
 * A faction card of its own for a village: named and pictured as given, holding no row yet.
 * Null where Foundry made none.
 * @param {{name: string, img?: string}} args
 * @returns {Promise<Actor|null>}
 */
async function makeFactionCard({ name, img = "" }) {
  try {
    return (await Actor.implementation.create({ name, type: FACTION_TYPE, ...(img ? { img } : {}) })) ?? null;
  } catch (error) {
    console.warn(`${MODULE_ID} | a faction card could not be made`, error);
    return null;
  }
}

/**
 * Put a Generate root group's place where its rows' groups now stand, then delete it: the
 * roster rows that held the root hold each of `groups` instead, with the root row's own
 * owner, notes and hidden mark, and each takes the group the root stood inside. A root
 * that another group still stands inside is kept, since deleting it would orphan them.
 *
 * @param {Actor} root the group the village's Roll emptied of its only row
 * @param {string[]} groups the uuids of the groups that took its place
 * @returns {Promise<string[]>} the uuids deleted: the root, or none where it was kept
 */
export async function retireRoot(root, groups) {
  const docs = (await Promise.all(groups.map((u) => fromUuid(u).catch(() => null)))).filter(Boolean);
  const parentUuid = root.system?.unit?.parentGroupUuid ?? "";
  if (parentUuid) for (const g of docs) await setParentGroup(g, parentUuid);
  for (const placeUuid of rostersHolding(root.uuid)) {
    const place = await fromUuid(placeUuid).catch(() => null);
    const held = (place?.system?.roster ?? []).map((r) => r?.toObject?.() ?? r).find((r) => r.uuid === root.uuid) ?? {};
    for (const g of docs) await addOccupant(place, g, { ownerUuid: held.ownerUuid ?? "", notes: held.notes ?? "", hidden: Boolean(held.hidden), lair: lairOfRow(place, held) });
    await removeOccupant(place, root.uuid);
  }
  const holds = [...(game.actors ?? [])].some((a) => a.system?.unit?.parentGroupUuid === root.uuid);
  if (holds) return [];
  await root.delete();
  return [root.uuid];
}

/**
 * A Roll that made a village ends with lib's Make its own: the group hosting the chart is
 * given a faction card and listed under it. A gang or warband roll, a roll below the top of
 * a chart, and a chart already on a faction or under one make no card. Null where none was
 * called for; otherwise lib's answer, which never stops the roll's own result.
 * @returns {Promise<{ok: boolean, reason?: string, faction?: Actor}|null>}
 */
async function makeCardIfVillage({ host, target, rowKey, tree, hostRef }) {
  const group = host;
  if (!group || group.type === `${MODULE_ID}.faction`) return null;
  const rowIsTop = hostRef ? Boolean(rowKey) && !target?.parentKey : true;
  if (!needsFactionCard({ holdsUnitsOfUnits: holdsUnitsOfUnits(tree), rowIsTop, hostIsFaction: false, joined: listedElsewhere(orgHostOf(group.uuid), group.uuid) })) return null;
  return makeFaction(group);
}

/**
 * Add the roll's treasure to a pot's deal list: one row for the first creature
 * the roll made that carries a treasure type, raised by the hoards the line
 * counts. A pot named is added to; none makes a new staged pot. A roll that made
 * no creature with a type deals nothing, and says so as an empty hand.
 * @returns {Promise<{pot?: string, made?: boolean}|null>}
 */
async function handOffTreasure({ run, hoards, pot }) {
  const makers = await Promise.all([...run.made.prototypes, ...run.reused, ...run.made.leaders].map((u) => fromUuid(u).catch(() => null)));
  const creature = makers.find((a) => letterOf(a?.system?.details?.treasure?.type));
  if (!creature) return null;
  /** @type {(rows: object[]) => object[]} */
  const onto = (rows) => dealRows(creature).reduce((all, row) => withHoards(all, row, row.hoards * hoards), rows);
  const held = typeof pot === "string" ? await fromUuid(pot).catch(() => null) : pot;
  if (held) {
    await setDealMonsters(held, onto(potOf(held).deal.monsters));
    return { pot: held.uuid, made: false };
  }
  const made = await newPot({ render: false, deal: { monsters: onto([]) } });
  return made ? { pot: made.uuid, made: true } : null;
}

/** Whisper the Judges' card for a Roll. */
async function postCard({ tree, groups, family, group, pot, org }) {
  const stacks = groups.map((u) => fromUuidSync(u)).flatMap((g) => g?.system?.stacks ?? []);
  const content = await foundry.applications.handlebars.renderTemplate(`modules/${MODULE_ID}/templates/monsters/organisation-card.hbs`, {
    title: loc("organisation.card.title", { name: family.name }),
    where: [tree.gen.variant, loc(`organisation.card.context.${tree.context}`), loc(`organisation.card.state.${tree.state}`)].filter(Boolean).join(" · "),
    ...cardView({
      tree, text: loc, troops: org.troops?.rows ?? [], group: group ? { uuid: group, name: fromUuidSync(group)?.name ?? "" } : null,
      pot: pot ? { uuid: pot } : null, stacks: stacks.length, bodies: stacks.reduce((n, s) => n + (s.size?.initial ?? 0), 0),
    }),
  });
  await postToJudges({ content, speaker: { alias: loc("organisation.card.speaker") }, flags: { [MODULE_ID]: { organisationRoll: { group, pot } } } });
}
