// @ts-check
/* global game, foundry, Actor, CONST, Hooks, Roll, fromUuid, fromUuidSync */
/**
 * An encounter: a group a Judge rolled up from its creatures' ecology. Each
 * monster's row has its own Roll, which sizes that stack at once from the side
 * the Judge chose, writes the noun and the token defaults, and posts one whispered
 * card with every step, and touches no other stack. The reveal decides what each
 * seat reads off the token. See docs/lib/GROUPS.md, "The Roll" and "The reveal";
 * the decisions are group-encounter-logic.mjs.
 *
 * The Roll writes `size.current` and nothing of any one body: a rolled stack
 * stays pristine until `materializeMembers` rolls each body's own hit points.
 */
import { FLAG_OCCUPANTS_OF, GROUP_LANG_PREFIX, GROUP_TYPE, MODULE_ID } from "./constants.mjs";
import { groupAncestors, groupTree, isGeneratedStack, isGroupActor, worldGroups } from "./group-logic.mjs";
import { addStack } from "./group.mjs";
import {
  BY_LAIR_CHANCE,
  REVEAL,
  ROLL_CONTEXT_HOOK,
  ROLL_KIND,
  countOrigin,
  encounterFace,
  fullCaption,
  isCreatureStack,
  lairChanceOf,
  nextNoun,
  planStack,
  rollsOver,
  stackHeld,
  treeStacks,
} from "./group-encounter-logic.mjs";
import { itemCite } from "./library.mjs";
import { postToJudges } from "./roll-audience.mjs";
import { actorFolder, actorTokens, isPrimaryGM, makeLoc } from "./util.mjs";
import { serialLane } from "./lanes.mjs";

export { ROLL_CONTEXT_HOOK };

/** @typedef {import("./group-encounter-logic.mjs").Stack} LogicStack */
/** @typedef {import("./group-encounter-logic.mjs").RollContext} RollContext */
/** @typedef {import("./group-encounter-logic.mjs").RollState} RollState */
/** @typedef {import("./library.mjs").LibraryDoc} LibraryDoc */
/** @typedef {Roll.Evaluated<Roll>} EvaluatedRoll */
/**
 * A stack as the group's data holds it.
 * @typedef {LogicStack & {key: string, template?: {uuid?: string, label?: string, snapshot?: object}|null, size: {current: number, initial: number, formula?: string}, rolled?: {total?: number|null, state?: string, context?: string, noun?: string}|null, gen?: {part?: string, cite?: string}|null}} GroupStack
 */
/** @typedef {{noun?: string, reveal?: string, unit?: {category?: string, parentGroupUuid?: string}|null, stacks: GroupStack[], toObject: () => {stacks: GroupStack[]}}} GroupSystem */
/** @typedef {Actor.Stored & {system: GroupSystem}} GroupActor */
/** @typedef {{prototypeToken?: {texture?: {src?: string|null}|null, randomImg?: boolean|null}|null, img?: string|null}} ArtSource what `artOf` reads of a creature */
/** @typedef {(formula: string) => Promise<EvaluatedRoll>} RollDice */
/** @typedef {{chance: number, die: EvaluatedRoll, inLair: boolean, name: string}} LairThrow */
/** @typedef {ReturnType<typeof planStack> & {stack: GroupStack, cite: string, die?: EvaluatedRoll, total?: number}} StackPlan */

const loc = makeLoc(GROUP_LANG_PREFIX);

/** What a token shows until the reveal names it. Core's own default art names nothing. */
const mask = () => CONST.DEFAULT_TOKEN;

/**
 * `fullCaption`'s and `encounterFace`'s formatter over this file's lang block.
 * @param {string} key
 * @param {object} data
 * @returns {string}
 */
const tokenWords = (key, data) => loc(`token.${key}`, { ...data });

/**
 * The noun a group reads as: its own, else its category's.
 * @param {GroupActor} group
 * @returns {string}
 */
export function groupNoun(group) {
  const sys = group.system;
  if (sys.noun) return sys.noun;
  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- an empty category reads as a monster's
  const key = `ACKS-LIB.group.noun.${sys.unit?.category || "monster"}`;
  return game.i18n.has(key) ? game.i18n.localize(key) : "group";
}

/**
 * The creatures the token stands for: the group's stacks and those of every group inside it.
 * @param {GroupActor} group
 * @returns {ReturnType<typeof treeStacks>}
 */
const captionStacks = (group) => {
  const tree = /** @type {GroupActor[]} */ (groupTree(group));
  return treeStacks(tree.length ? tree : [group]);
};

/**
 * The name and the count, as the Judge reads them whatever a player can.
 * @param {GroupActor} group
 * @returns {string}
 */
export const judgeCaption = (group) => fullCaption(captionStacks(group), groupNoun(group), tokenWords);

/**
 * What every seat reads off this group's token.
 * @param {GroupActor} group
 * @returns {{name: string, src: string}}
 */
function faceOf(group) {
  const sys = group.system;
  return encounterFace({ reveal: sys.reveal ?? "", noun: groupNoun(group), stacks: captionStacks(group), img: group.img ?? "", mask: mask() }, tokenWords);
}

/**
 * A creature's art, its token's first; a wildcard token names no single image, so its portrait stands in.
 * @param {ArtSource|null|undefined} source
 * @returns {string}
 */
const artOf = (source) => {
  const token = source?.prototypeToken;
  const src = token?.texture?.src;
  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- an empty path falls through to the portrait
  return (token?.randomImg || (src ?? "").includes("*") ? "" : src) || source?.img || "";
};

/** The token defaults an encounter takes, the party token's shape on the other side. */
const tokenDefaults = () => ({
  actorLink: true,
  disposition: CONST.TOKEN_DISPOSITIONS.HOSTILE,
  displayName: CONST.TOKEN_DISPLAY_MODES.HOVER,
});

/**
 * The creature behind a stack: the live document, so an edited line reads as it
 * stands now, else the snapshot the stack holds.
 * @param {GroupStack|null|undefined} stack
 * @returns {Promise<object|null>}
 */
export async function stackSource(stack) {
  const uuid = stack?.template?.uuid;
  const live = uuid ? await fromUuid(uuid).catch(() => null) : null;
  return live ?? stack?.template?.snapshot ?? null;
}

/**
 * The line a Roll opens on: what the viewed scene and any party on it say
 * (`ROLL_CONTEXT_HOOK`), else wilderness. A feature answers by writing `context`.
 * @returns {RollContext}
 */
export function defaultRollContext() {
  /** @type {{scene: Scene.Stored | null, context: RollContext}} */
  const answer = { scene: game.scenes.viewed ?? null, context: "wilderness" };
  Hooks.callAll(ROLL_CONTEXT_HOOK, answer);
  return answer.context;
}

/**
 * Why this stack cannot be rolled now, or null. A synthetic actor would write
 * its stacks to a token delta, and a new count would erase bodies a roll sized. A
 * stack of the group that holds a place's occupants has a count the roster set, not
 * a roll, whatever its bodies have been through.
 * @param {GroupActor} group
 * @param {GroupStack|null|undefined} stack
 * @returns {{reason: string, name?: string}|null}
 */
export function rollRefusal(group, stack) {
  if (group.isToken) return { reason: "unlinked" };
  if (group.flags[MODULE_ID]?.[FLAG_OCCUPANTS_OF]) return { reason: "occupants", name: stack?.template?.label ?? "" };
  if (rollsOver(stack) && stackHeld(stack)) return { reason: "held", name: stack?.template?.label ?? "" };
  return null;
}

/**
 * Throw a formula on Foundry's own Roll.
 * @type {RollDice}
 */
const throwFormula = (formula) => new Roll(formula).evaluate();

/**
 * The label of a Roll's choice.
 * @param {string} context
 * @returns {string}
 */
const contextLabel = (context) => loc(`roll.context.${context}`);
/**
 * @param {string} state
 * @returns {string}
 */
const stateLabel = (state) => loc(`roll.state.${state}`);

/**
 * Why a plan threw no die, in the words of its kind.
 * @param {StackPlan} plan
 * @returns {string}
 */
const whyNot = (plan) => loc(`roll.kind.${plan.kind}`, { count: plan.count, unit: plan.unit });

/**
 * The card's line for the stack, whatever the Roll made of it.
 * @param {StackPlan} plan
 * @returns {Record<string, unknown>}
 */
function stackLine(plan) {
  const line = { label: plan.stack.template?.label ?? "", kind: plan.kind, cite: plan.cite };
  if (plan.die) return { ...line, formula: plan.formula, dice: plan.die.result, total: plan.total };
  return { ...line, note: whyNot(plan) };
}

/**
 * One whispered card with every step: the lair throw, then the stack's die or
 * why it has none. A Judge-only card attaches no rolls (`postToJudges`).
 * @param {GroupActor} group
 * @param {{context: RollContext, found: RollState, lair: LairThrow|null, plan: StackPlan, noun: string}} card
 * @returns {Promise<ChatMessage.Stored|undefined>}
 */
async function postRollCard(group, { context, found, lair, plan, noun }) {
  const content = await foundry.applications.handlebars.renderTemplate(`modules/${MODULE_ID}/templates/lib/group-roll-card.hbs`, {
    title: group.name,
    where: contextLabel(context),
    found: stateLabel(found),
    noun,
    lair: lair ? { chance: lair.chance, total: lair.die.total, inLair: lair.inLair, name: lair.name } : null,
    stack: stackLine(plan),
  });
  return postToJudges({
    content,
    speaker: { alias: loc("roll.speaker") },
    rolls: [lair?.die, plan.die].filter(Boolean),
    flags: {
      [MODULE_ID]: {
        groupRoll: {
          group: group.uuid,
          stack: plan.stack.key,
          context,
          state: found,
          inLair: lair ? lair.inLair : null,
          formula: plan.die ? plan.formula : "",
          total: plan.total ?? null,
        },
      },
    },
  });
}

/** A creature's page, where the importer recorded one. */
export const citeOf = itemCite;

/**
 * Where a stack's count came from, with the group's own numbers: what the
 * count's tooltip says, on the group sheet and on a lair's row.
 * @param {object} row the stack's data, a `GroupStack`
 * @param {LibraryDoc|null} [source] the stack's creature
 * @returns {string}
 */
export function countTip(row, source) {
  const stack = /** @type {GroupStack} */ (row);
  const { kind, total } = countOrigin(stack);
  const formula = stack.size.formula ?? "";
  if (isGeneratedStack(stack)) {
    return loc(`roll.tip.${kind}`, {
      figure: formula ? `${formula} = ${total}` : String(total),
      part: stack.gen?.part,
      // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- an empty cite falls through to the creature's, then to the note
      cite: stack.gen?.cite || citeOf(source) || loc("roll.noCite"),
    });
  }
  return loc(`roll.tip.${kind}`, {
    total,
    formula,
    found: stack.rolled?.state ? loc(`roll.state.${stack.rolled.state}`) : "",
    where: stack.rolled?.context ? loc(`roll.context.${stack.rolled.context}`) : "",
    name: stack.template?.label ?? "",
    cite: citeOf(source) || loc("roll.noCite"),
  });
}

/**
 * What the first Roll adds to an encounter's update: the reveal, the art and the
 * token defaults. A group a Judge already made an encounter keeps what it has.
 * @param {GroupActor} group
 * @param {ArtSource|null} source
 * @returns {Record<string, unknown>}
 */
function firstRollPatch(group, source) {
  if (group.system.reveal) return {};
  const art = artOf(source);
  const bare = !group.img || group.img === Actor.implementation.DEFAULT_ICON;
  return {
    "system.reveal": REVEAL.noun,
    ...(art && bare ? { img: art } : {}),
    ...Object.fromEntries(Object.entries(tokenDefaults()).map(([key, value]) => [`prototypeToken.${key}`, value])),
  };
}

/**
 * Size one monster's stack from its ecology, at once, and post the card. No other
 * stack is written, and the group's noun moves only if this monster's roll wrote it.
 *
 * @param {Actor.Implementation} group
 * @param {string} stackKey
 * @param {object} [choice]
 * @param {RollContext} [choice.context] which line
 * @param {RollState|"chance"} [choice.state] which side, or the lair chance to choose it
 * @param {RollDice} [choice.roll] the dice
 * @returns {Promise<{ok: boolean, reason?: string, name?: string, why?: string, found?: string, total?: number|null, message?: ChatMessage.Stored|undefined}>}
 */
export async function rollEncounter(group, stackKey, { context = "wilderness", state = "wandering", roll = throwFormula } = {}) {
  if (!isGroupActor(group)) return { ok: false, reason: "notGroup" };
  const groupActor = /** @type {GroupActor} */ (group);
  const stacks = groupActor.system.toObject().stacks;
  const stack = stacks.find((s) => s.key === stackKey);
  if (!stack || !isCreatureStack(stack)) return { ok: false, reason: "notStack" };
  if (isGeneratedStack(stack)) return { ok: false, reason: "generated", name: stack.template?.label ?? "" };
  const refusal = rollRefusal(groupActor, stack);
  if (refusal) return { ok: false, ...refusal };
  const source = await stackSource(stack);

  // The book's order: the lair throw decides the side, and the number follows.
  const thrown = await throwSide(stack, source, state, roll);
  if (!thrown) return { ok: false, reason: "noChance" };
  const { found, lair } = thrown;

  const plan = await rollPlan(stack, source, { context, state: found }, roll);
  if (!plan.die && !lair) return { ok: false, reason: "side", name: stack.template?.label ?? "", why: whyNot(plan) };

  const update = { "system.stacks": stacks, ...firstRollPatch(groupActor, source) };
  if (plan.die) writeRolled(update, groupActor, stack, plan, { context, found });
  // @ts-expect-error -- fvtt-types types an update as nested data and has no dotted-path keys; core expands them
  await groupActor.update(update);

  const message = await postRollCard(groupActor, { context, found, lair, plan, noun: groupNoun(groupActor) });
  return { ok: true, found, total: plan.total ?? null, message };
}

/**
 * The side a Roll reads: the one chosen, or, for the lair chance, the one a
 * percentile throw against the creature's stated chance decides. Null where the
 * chance is asked for and the creature states none.
 * @param {GroupStack} stack
 * @param {object|null} source
 * @param {RollState|"chance"} state
 * @param {RollDice} roll
 * @returns {Promise<{found: RollState, lair: LairThrow|null}|null>}
 */
async function throwSide(stack, source, state, roll) {
  if (state !== BY_LAIR_CHANCE) return { found: state, lair: null };
  const chance = lairChanceOf(source ?? undefined);
  if (chance == null) return null;
  const die = await roll("1d100");
  const found = die.total <= chance ? "lair" : "wandering";
  return { found, lair: { chance, die, inLair: found === "lair", name: stack.template?.label ?? "" } };
}

/**
 * The plan for the stack and, where its line calls for one, its die and the count.
 * A formula Foundry refuses leaves the plan invalid.
 * @param {GroupStack} stack
 * @param {object|null} source
 * @param {{context: RollContext, state: RollState}} choice
 * @param {RollDice} roll
 * @returns {Promise<StackPlan>}
 */
async function rollPlan(stack, source, choice, roll) {
  /** @type {StackPlan} */
  const plan = { stack, cite: citeOf(source), ...planStack(stack, source ?? undefined, choice) };
  if (plan.kind !== ROLL_KIND.roll) return plan;
  try {
    plan.die = await roll(plan.formula);
    plan.total = Math.max(0, Math.floor(plan.die.total));
  } catch {
    plan.kind = ROLL_KIND.invalid;
  }
  return plan;
}

/**
 * Write a rolled count into the stack and the group's noun into the update.
 * @param {Record<string, unknown>} update
 * @param {GroupActor} group
 * @param {GroupStack} stack
 * @param {StackPlan} plan
 * @param {{context: RollContext, found: RollState}} read
 */
function writeRolled(update, group, stack, plan, { context, found }) {
  update["system.noun"] = nextNoun(group.system.noun, stack.rolled?.noun ?? "", plan.noun);
  stack.size.current = plan.total ?? 0;
  stack.size.initial = plan.total ?? 0;
  stack.size.formula = plan.formula;
  stack.rolled = { total: plan.total ?? 0, state: found, context, noun: plan.noun };
}

/**
 * Make a group with this creature in it: one press from the monster sheet.
 * Filed in the encounters folder, its token masked from the start, so a token
 * placed before the Roll gives nothing away.
 *
 * @param {Actor} source the creature, a saved actor; an unlinked token's actor gives its world actor
 * @returns {Promise<GroupActor|null>} the new group
 */
export async function makeEncounter(source) {
  const creature = /** @type {Actor.Stored} */ (source.isToken ? (source.token?.baseActor ?? source) : source);
  const group = await createEncounterGroup({ name: loc("encounterName", { name: creature.name }), img: artOf(creature) });
  if (group) await addStack(group, creature);
  return group;
}

/**
 * An empty group of the encounter's kind: filed in the encounters folder, owned
 * by nobody, its token masked from the start. `makeEncounter` fills it with
 * one creature's stack.
 *
 * @param {object} options
 * @param {string} options.name the group's name
 * @param {string} [options.img] its image; none leaves core's default
 * @param {object|null} [options.flags] flags it is created with, `{[module id]: {...}}`, so a finder can read them at once
 * @returns {Promise<GroupActor|null>} the new group, with no stack
 */
export async function createEncounterGroup({ name, img = "", flags = null }) {
  const folder = await actorFolder(loc("folder"));
  const noun = game.i18n.localize("ACKS-LIB.group.noun.monster");
  const face = encounterFace({ reveal: REVEAL.noun, noun, stacks: [], img, mask: mask() }, tokenWords);
  const data = {
    name,
    type: GROUP_TYPE,
    ...(img ? { img } : {}),
    ...(flags ? { flags } : {}),
    folder: folder?.id ?? null,
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE },
    prototypeToken: { ...tokenDefaults(), name: face.name, texture: { src: face.src } },
    system: { reveal: REVEAL.noun },
  };
  // @ts-expect-error -- fvtt-types does not know this module's actor sub-type, so it rejects the type and its system data
  const group = /** @type {GroupActor|undefined} */ (await Actor.implementation.create(data));
  return group ?? null;
}

/**
 * Bring the prototype and every placed token to the face the group calls for.
 * @param {GroupActor} group
 * @returns {Promise<void>}
 */
async function syncFace(group) {
  const face = faceOf(group);
  const proto = group.prototypeToken;
  if (proto.name !== face.name || proto.texture.src !== face.src) {
    // @ts-expect-error -- fvtt-types types an update as nested data and has no dotted-path keys; core expands them
    await group.update({ "prototypeToken.name": face.name, "prototypeToken.texture.src": face.src });
  }
  const stale = actorTokens(group).filter((t) => t.name !== face.name || t.texture.src !== face.src);
  for (const scene of new Set(stale.map((t) => t.parent))) {
    const here = stale.filter((t) => t.parent === scene);
    await scene.updateEmbeddedDocuments("Token", here.map((t) => ({ "_id": t.id, "name": face.name, "texture.src": face.src })));
  }
}

/**
 * The group actor a uuid names, or null where this client holds none.
 * @param {string} uuid
 * @returns {GroupActor|null}
 */
function groupFromUuid(uuid) {
  return /** @type {GroupActor|null} */ (fromUuidSync(uuid));
}

/**
 * Is this a group whose token reads a reveal?
 * @param {GroupActor|null} group
 * @returns {group is GroupActor}
 */
const isRevealed = (group) => group !== null && isGroupActor(group) && Boolean(group.system.reveal);

/** This client's face writes, which run one at a time. */
const faceLane = serialLane();

/**
 * Keep every encounter's token true to its reveal and its count. The token's
 * name is the document's, so the tracker and a chat speaker read what the map
 * does, and the primary GM alone writes it. The Judge's own nameplate reads the
 * name and the count whatever the reveal, so two masked tokens stay two.
 */
export function registerEncounterTokens() {
  Hooks.on("updateActor", (actor) => {
    if (!isPrimaryGM() || !isGroupActor(actor) || actor.isToken) return;
    const head = /** @type {GroupActor} */ (actor);
    // A group's token reads every group inside it, so the groups it stands inside re-read too.
    const faces = [head, ...groupAncestors(head).map((uuid) => groupFromUuid(uuid))].filter(isRevealed);
    if (!faces.length) return;
    faceLane(async () => {
      for (const group of faces) await syncFace(group);
    }).catch((/** @type {unknown} */ err) => {
      console.error(`${MODULE_ID} | encounter token write failed`, err);
    });
  });
  // The caption reads every group in the world, and core fires `refreshToken` on
  // every frame a token moves, so it is rebuilt only when core rewrites the nameplate
  // (`refreshNameplate`) or when a hook caller passes no flags at all.
  /** @param {Array<GroupActor|null>} groups */
  const markCaptions = (groups) => {
    for (const group of groups) {
      if (!group || !isGroupActor(group) || group.system.reveal !== REVEAL.noun) continue;
      for (const token of group.getActiveTokens()) token.renderFlags.set({ refreshNameplate: true });
    }
  };
  // A caption names a group's whole tree, so the tokens of the groups it stands inside re-read too.
  /**
   * @param {GroupActor} group
   * @returns {Array<GroupActor|null>}
   */
  const withAncestors = (group) => [group, ...groupAncestors(group).map((uuid) => groupFromUuid(uuid))];
  Hooks.on("updateActor", (actor, change) => {
    if (!game.user.isGM || !isGroupActor(actor)) return;
    // A group that changed parent has left a tree whose head this update no longer names, so every caption re-reads.
    const unit = /** @type {{system?: {unit?: object|null}}} */ (change).system?.unit ?? {};
    markCaptions("parentGroupUuid" in unit ? /** @type {GroupActor[]} */ (worldGroups()) : withAncestors(/** @type {GroupActor} */ (actor)));
  });
  Hooks.on("createActor", (actor) => {
    if (game.user.isGM && isGroupActor(actor)) markCaptions(withAncestors(/** @type {GroupActor} */ (actor)));
  });
  // A deleted group is in no tree any more, so its ancestors cannot be walked from it.
  Hooks.on("deleteActor", (actor) => {
    if (game.user.isGM && isGroupActor(actor)) markCaptions(/** @type {GroupActor[]} */ (worldGroups()));
  });
  /**
   * @param {Token.Implementation} token
   * @param {{refreshNameplate?: boolean}|undefined} flags
   */
  const refreshCaption = (token, flags) => {
    if (flags && !flags.refreshNameplate) return;
    if (!game.user.isGM || !token.nameplate) return;
    const actor = /** @type {GroupActor|null} */ (token.actor);
    if (actor && isGroupActor(actor) && actor.system.reveal === REVEAL.noun) token.nameplate.text = judgeCaption(actor);
  };
  // @ts-expect-error -- fvtt-types declares the refresh hook with the object alone; core also passes the render flags
  Hooks.on("refreshToken", refreshCaption);
}
