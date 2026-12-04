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
import { postToJudges } from "./roll-audience.mjs";
import { actorFolder, actorTokens, isPrimaryGM, makeLoc } from "./util.mjs";

export { ROLL_CONTEXT_HOOK };

const loc = makeLoc(GROUP_LANG_PREFIX);

/** What a token shows until the reveal names it. Core's own default art names nothing. */
const mask = () => CONST.DEFAULT_TOKEN;

/** `fullCaption`'s and `encounterFace`'s formatter over this file's lang block. */
const tokenWords = (key, data) => loc(`token.${key}`, data);

/** The noun a group reads as: its own, else its category's. */
export function groupNoun(group) {
  const sys = group.system;
  if (sys.noun) return sys.noun;
  const key = `ACKS-LIB.group.noun.${sys.unit?.category || "monster"}`;
  return game.i18n.has(key) ? game.i18n.localize(key) : "group";
}

/** The creatures the token stands for: the group's stacks and those of every group inside it. */
const captionStacks = (group) => {
  const tree = groupTree(group);
  return treeStacks(tree.length ? tree : [group]);
};

/** The name and the count, as the Judge reads them whatever a player can. */
export const judgeCaption = (group) => fullCaption(captionStacks(group), groupNoun(group), tokenWords);

/** What every seat reads off this group's token. */
function faceOf(group) {
  const sys = group.system;
  return encounterFace({ reveal: sys.reveal, noun: groupNoun(group), stacks: captionStacks(group), img: group.img, mask: mask() }, tokenWords);
}

/** A creature's art, its token's first; a wildcard token names no single image, so its portrait stands in. */
const artOf = (source) => {
  const token = source?.prototypeToken;
  const src = token?.texture?.src;
  return (token?.randomImg || String(src ?? "").includes("*") ? "" : src) || source?.img || "";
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
 * @returns {"dungeon"|"wilderness"}
 */
export function defaultRollContext() {
  const answer = { scene: game.scenes?.viewed ?? null, context: "wilderness" };
  Hooks.callAll(ROLL_CONTEXT_HOOK, answer);
  return answer.context;
}

/**
 * Why this stack cannot be rolled now, or null. A synthetic actor would write
 * its stacks to a token delta, and a new count would erase bodies a roll sized. A
 * stack of the group that holds a place's occupants has a count the roster set, not
 * a roll, whatever its bodies have been through.
 * @returns {{reason: string, name?: string}|null}
 */
export function rollRefusal(group, stack) {
  if (group.isToken) return { reason: "unlinked" };
  if (group.flags?.[MODULE_ID]?.[FLAG_OCCUPANTS_OF]) return { reason: "occupants", name: stack?.template?.label ?? "" };
  if (rollsOver(stack) && stackHeld(stack)) return { reason: "held", name: stack.template?.label ?? "" };
  return null;
}

/** Throw a formula on Foundry's own Roll. */
const throwFormula = (formula) => new Roll(formula).evaluate();

/** The label of a Roll's choice. */
const contextLabel = (context) => loc(`roll.context.${context}`);
const stateLabel = (state) => loc(`roll.state.${state}`);

/** Why a plan threw no die, in the words of its kind. */
const whyNot = (plan) => loc(`roll.kind.${plan.kind}`, { count: plan.count, unit: plan.unit });

/** The card's line for the stack, whatever the Roll made of it. */
function stackLine(plan) {
  const line = { label: plan.stack.template?.label ?? "", kind: plan.kind, cite: plan.cite };
  if (plan.die) return { ...line, formula: plan.formula, dice: plan.die.result, total: plan.total };
  return { ...line, note: whyNot(plan) };
}

/**
 * One whispered card with every step: the lair throw, then the stack's die or
 * why it has none. A Judge-only card attaches no rolls (`postToJudges`).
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
export const citeOf = (source) => source?.getFlag?.(MODULE_ID, "cookbook")?.cite ?? source?.flags?.[MODULE_ID]?.cookbook?.cite ?? "";

/**
 * Where a stack's count came from, with the group's own numbers: what the
 * count's tooltip says, on the group sheet and on a lair's row.
 * @param {object} stack
 * @param {object} [source] the stack's creature
 * @returns {string}
 */
export function countTip(stack, source) {
  const { kind, total } = countOrigin(stack);
  const formula = stack.size?.formula ?? "";
  if (isGeneratedStack(stack)) {
    return loc(`roll.tip.${kind}`, {
      figure: formula ? `${formula} = ${total}` : String(total),
      part: stack.gen.part,
      cite: stack.gen.cite || citeOf(source) || loc("roll.noCite"),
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
 * @param {Actor} group
 * @param {string} stackKey
 * @param {object} [choice]
 * @param {"dungeon"|"wilderness"} [choice.context] which line
 * @param {"wandering"|"lair"|"chance"} [choice.state] which side, or the lair chance to choose it
 * @param {(formula: string) => Promise<{total: number, result: string}>} [choice.roll] the dice
 * @returns {Promise<{ok: boolean, reason?: string, name?: string, why?: string, found?: string, total?: number|null, message?: object}>}
 */
export async function rollEncounter(group, stackKey, { context = "wilderness", state = "wandering", roll = throwFormula } = {}) {
  if (!isGroupActor(group)) return { ok: false, reason: "notGroup" };
  const stacks = group.system.toObject().stacks;
  const stack = stacks.find((s) => s.key === stackKey);
  if (!isCreatureStack(stack)) return { ok: false, reason: "notStack" };
  if (isGeneratedStack(stack)) return { ok: false, reason: "generated", name: stack.template?.label ?? "" };
  const refusal = rollRefusal(group, stack);
  if (refusal) return { ok: false, ...refusal };
  const source = await stackSource(stack);

  // The book's order: the lair throw decides the side, and the number follows.
  let found = state;
  let lair = null;
  if (state === BY_LAIR_CHANCE) {
    const chance = lairChanceOf(source);
    if (chance == null) return { ok: false, reason: "noChance" };
    const die = await roll("1d100");
    found = die.total <= chance ? "lair" : "wandering";
    lair = { chance, die, inLair: found === "lair", name: stack.template?.label ?? "" };
  }

  const plan = { stack, cite: citeOf(source), ...planStack(stack, source, { context, state: found }) };
  if (plan.kind === ROLL_KIND.roll) {
    try {
      plan.die = await roll(plan.formula);
      plan.total = Math.max(0, Math.floor(plan.die.total));
    } catch {
      plan.kind = ROLL_KIND.invalid;
    }
  }
  if (!plan.die && !lair) return { ok: false, reason: "side", name: stack.template?.label ?? "", why: whyNot(plan) };

  const update = { "system.stacks": stacks, ...firstRollPatch(group, source) };
  if (plan.die) {
    update["system.noun"] = nextNoun(group.system.noun, stack.rolled?.noun, plan.noun);
    stack.size.current = plan.total;
    stack.size.initial = plan.total;
    stack.size.formula = plan.formula;
    stack.rolled = { total: plan.total, state: found, context, noun: plan.noun };
  }
  await group.update(update);

  const message = await postRollCard(group, { context, found, lair, plan, noun: groupNoun(group) });
  return { ok: true, found, total: plan.total ?? null, message };
}

/**
 * Make a group with this creature in it: one press from the monster sheet.
 * Filed in the encounters folder, its token masked from the start, so a token
 * placed before the Roll gives nothing away.
 *
 * @param {Actor} source the creature; an unlinked token's actor gives its world actor
 * @returns {Promise<Actor|null>} the new group
 */
export async function makeEncounter(source) {
  const creature = source.isToken ? (source.token?.baseActor ?? source) : source;
  const group = await createEncounterGroup({ name: loc("encounterName", { name: creature.name }), img: artOf(creature) });
  if (group) await addStack(group, creature);
  return group ?? null;
}

/**
 * An empty group of the encounter's kind: filed in the encounters folder, owned
 * by nobody, its token masked from the start. `makeEncounter` fills it with
 * one creature's stack.
 *
 * @param {object} options
 * @param {string} options.name the group's name
 * @param {string} [options.img] its image; none leaves core's default
 * @param {object} [options.flags] flags it is created with, `{[module id]: {...}}`, so a finder can read them at once
 * @returns {Promise<Actor|null>} the new group, with no stack
 */
export async function createEncounterGroup({ name, img = "", flags = null }) {
  const folder = await actorFolder(loc("folder"));
  const noun = game.i18n.localize("ACKS-LIB.group.noun.monster");
  const face = encounterFace({ reveal: REVEAL.noun, noun, stacks: [], img, mask: mask() }, tokenWords);
  const group = await Actor.implementation.create({
    name,
    type: GROUP_TYPE,
    ...(img ? { img } : {}),
    ...(flags ? { flags } : {}),
    folder: folder?.id ?? null,
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE },
    prototypeToken: { ...tokenDefaults(), name: face.name, texture: { src: face.src } },
    system: { reveal: REVEAL.noun },
  });
  return group ?? null;
}

/** Bring the prototype and every placed token to the face the group calls for. */
async function syncFace(group) {
  const face = faceOf(group);
  const proto = group.prototypeToken;
  if (proto.name !== face.name || proto.texture.src !== face.src) {
    await group.update({ "prototypeToken.name": face.name, "prototypeToken.texture.src": face.src });
  }
  const stale = actorTokens(group).filter((t) => t.name !== face.name || t.texture.src !== face.src);
  for (const scene of new Set(stale.map((t) => t.parent))) {
    const here = stale.filter((t) => t.parent === scene);
    await scene.updateEmbeddedDocuments("Token", here.map((t) => ({ _id: t.id, name: face.name, "texture.src": face.src })));
  }
}

/** The tail of this client's face writes, which run one at a time. */
let facing = Promise.resolve();

/**
 * Keep every encounter's token true to its reveal and its count. The token's
 * name is the document's, so the tracker and a chat speaker read what the map
 * does, and the primary GM alone writes it. The Judge's own nameplate reads the
 * name and the count whatever the reveal, so two masked tokens stay two.
 */
export function registerEncounterTokens() {
  Hooks.on("updateActor", (actor) => {
    if (!isPrimaryGM() || !isGroupActor(actor) || actor.isToken) return;
    // A group's token reads every group inside it, so the groups it stands inside re-read too.
    const faces = [actor, ...groupAncestors(actor).map((uuid) => fromUuidSync(uuid))].filter((g) => isGroupActor(g) && g.system?.reveal);
    if (!faces.length) return;
    facing = facing
      .then(async () => {
        for (const group of faces) await syncFace(group);
      })
      .catch((err) => console.error(`${MODULE_ID} | encounter token write failed`, err));
  });
  // The caption reads every group in the world, and core fires `refreshToken` on
  // every frame a token moves, so it is rebuilt only when core rewrites the nameplate
  // (`refreshNameplate`) or when a hook caller passes no flags at all.
  const markCaptions = (groups) => {
    for (const group of groups) {
      if (!isGroupActor(group) || group.system?.reveal !== REVEAL.noun) continue;
      for (const token of group.getActiveTokens?.() ?? []) token.renderFlags?.set({ refreshNameplate: true });
    }
  };
  // A caption names a group's whole tree, so the tokens of the groups it stands inside re-read too.
  const withAncestors = (group) => [group, ...groupAncestors(group).map((uuid) => fromUuidSync(uuid))];
  Hooks.on("updateActor", (actor, change) => {
    if (!game.user.isGM || !isGroupActor(actor)) return;
    // A group that changed parent has left a tree whose head this update no longer names, so every caption re-reads.
    markCaptions("parentGroupUuid" in (change?.system?.unit ?? {}) ? worldGroups() : withAncestors(actor));
  });
  Hooks.on("createActor", (actor) => {
    if (game.user.isGM && isGroupActor(actor)) markCaptions(withAncestors(actor));
  });
  // A deleted group is in no tree any more, so its ancestors cannot be walked from it.
  Hooks.on("deleteActor", (actor) => {
    if (game.user.isGM && isGroupActor(actor)) markCaptions(worldGroups());
  });
  Hooks.on("refreshToken", (token, flags) => {
    if (flags && !flags.refreshNameplate) return;
    if (!game.user.isGM || !token.nameplate) return;
    const actor = token.actor;
    if (isGroupActor(actor) && actor.system?.reveal === REVEAL.noun) token.nameplate.text = judgeCaption(actor);
  });
}
