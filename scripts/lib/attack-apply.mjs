/* global game, Hooks, fromUuid, ui */
/**
 * A weapon hit's Apply, drawn and run by lib. The system's own Apply button
 * writes raw hit points and cannot be wrapped, so the attack seam strips it
 * from every attack card and stamps what a press needs
 * (`patches/attack-throw.mjs`, `ATTACK_APPLY_FLAG`: the target, the figure
 * rolled and the weapon's types, quality and silver). This file adds the press
 * for a Judge and for the target's owners, outside the system's `.card-buttons`.
 *
 * A press recomputes against the target's defenses as they stand when it is
 * pressed: `amountAfter` takes the stage `defenseStage` builds from
 * `actorDefenses`, and `adjustHp` writes the result at multiplier 1, so a hit
 * and a spell's damage meet one reducer and one writer. A case the module does
 * not compute (a `judge` stage) offers no Apply; its line names the defense and
 * the page. The result is stored on the message
 * (`{state, applied, steps, before, after, by}`) and Undo puts the hit points
 * back with `restoreHp`. A Judge presses here; a seat that owns the target
 * presses through the relay `ATTACK_APPLY_HANDLER`, and the Judge's client
 * re-reads the stamp and the sender's ownership, so the figure applied is
 * always the card's own and nothing in the request carries one. A defense is
 * named to Judges and to the target's owners, and any other seat reads "a
 * defense".
 */
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { amountAfter, HP_MODE } from "./hp-logic.mjs";
import { actorDefenses, actorReductions, defenseFigures, defenseStage, reductionStage } from "./defenses.mjs";
import { ATTACK_APPLY_FLAG } from "./patches/attack-throw.mjs";
import { docOf, el, elementOf, locOr } from "./util.mjs";

/** The relay handler a target's owner presses through. */
export const ATTACK_APPLY_HANDLER = "libAttackApplyPress";

/** The button actions the block carries. */
export const ATTACK_APPLY_ACTIONS = Object.freeze({ apply: "libAttackApply", undo: "libAttackUndo" });

/** What a stored result's `state` says. */
export const ATTACK_APPLY_STATE = Object.freeze({ applied: "applied", undone: "undone" });

/** The page a defense's line cites when no import supplied one. */
const FALLBACK_CITE = "RR ch. 6, Damage Type Immunity and Resistance";

/** The strings of this file, the `attackApply` branch of lib's lang root, localized with their `{name}` placeholders filled. */
const text = (key, data = {}) => {
  const raw = locOr(`${LANG_PREFIX}.attackApply.${key}`, key);
  return raw.replace(/\{(\w+)\}/g, (_m, name) => String(data[name] ?? ""));
};

/** The word for a defense on a seat that may name it, or "a defense" on one that may not. */
export function defenseWord(step, named, loc = text) {
  if (!named) return loc("defenseUnnamed");
  return step.source ? loc("defenseNamed", { label: step.label ?? "", source: step.source }) : (step.label ?? loc("defenseUnnamed"));
}

/** The page reference of a defense step: the import's, else the section the module cites. */
export const defenseCiteOf = (step) => step?.cite || locOr(`${LANG_PREFIX}.defense.cite`, FALLBACK_CITE);

/**
 * The damage a stamp holds, in the shape `defenseStage` reads.
 * @param {{types?: string[], extraordinary?: boolean, silver?: boolean}} flag
 */
const damageOfFlag = (flag) => ({ types: flag?.types ?? [], extraordinary: flag?.extraordinary, silver: flag?.silver === true });

/**
 * What a press would apply to `actor` now: `amountAfter` over the stamp's
 * rolled figure and two stages in this order: the actor's reductions per die
 * (`reductionStage`, over the stamp's die count and weapon gates), then the stage
 * the actor's defenses make for its damage. A reduction that could not be
 * decided comes back as `skipped`, `[{source, why}]`, on the plan.
 *
 * @param {{rolled: number, types?: string[], extraordinary?: boolean, silver?: boolean, dice?: number, gates?: object}} flag  the stamp
 * @param {Actor|null} actor
 * @param {{sources?: object[], figures?: object, reductions?: object[]}} [read]  in place of the actor's defenses, the world's resistance figures and the actor's reductions
 * @returns {ReturnType<typeof amountAfter>}
 */
export function planAttackApply(flag, actor, read = {}) {
  const stage = defenseStage(read.sources ?? actorDefenses(actor), damageOfFlag(flag), read.figures ?? defenseFigures());
  const reduced = reductionStage(read.reductions ?? actorReductions(actor), flag);
  const plan = amountAfter(flag.rolled, { stages: [reduced.stage, stage] });
  return reduced.skipped.length ? { ...plan, skipped: reduced.skipped } : plan;
}

/** One step as a line of a tooltip: a defense is named only where `named`, its figures are shown either way. */
export function stepLine(step, named, loc = text) {
  if (step.key === "perDie") return loc("step.perDie", { source: step.source ?? "", cite: step.cite ?? "", per: step.per, dice: step.dice, before: step.before, after: step.after });
  if (step.key === "defense") return loc("step.defense", { defense: defenseWord(step, named, loc), before: step.before, after: step.after });
  return loc("step.round", { before: step.before, after: step.after });
}

/** The tooltip of an applied figure: the rolled figure, then each step, defenses named only where `named`. */
export function stepsTip(rolled, steps, named, loc = text) {
  return [loc("rolled", { rolled }), ...(steps ?? []).map((s) => stepLine(s, named, loc))].join(" · ");
}

/** Whose reading names the defense: a Judge, or an owner of the target. */
export const namesDefense = ({ isGM = false, ownsTarget = false } = {}) => isGM || ownsTarget;

/**
 * Apply one stamped hit. Computes the amount from the target's
 * defenses now, and writes it through `adjustHp` at multiplier 1.
 *
 * - a judge stage: nothing is written, `{state: "judge", judge}`;
 * - a target whose hit points are not adjusted, or a write that did not land:
 *   `{state: "refused", why}`, and nothing is stored;
 * - an amount of 0 stores a result and writes nothing;
 * - otherwise `{state: "applied", result: {state, applied, steps, before, after, by}}`.
 *
 * @param {object} flag  the stamp
 * @param {{actor: Actor, hpTarget: object|null}|null} found  the target as `lib/hp.mjs` `resolveTargets` reads it
 * @param {{adjustHp: Function, by?: string|null, sources?: object[], figures?: object}} deps
 */
export async function applyAttackHit(flag, found, deps) {
  if (!found?.actor || !found.hpTarget) return { state: "refused", why: "gone" };
  if (found.hpTarget.reason) return { state: "refused", why: found.hpTarget.reason };
  const plan = planAttackApply(flag, found.actor, deps);
  if (plan.judge) return { state: "judge", judge: plan.judge };
  const hp = found.hpTarget.hp?.value ?? null;
  let before = hp;
  let after = hp;
  if (plan.applied > 0) {
    const [written] = await deps.adjustHp([{ target: found.hpTarget, amount: plan.applied, multiplier: 1 }], { mode: HP_MODE.damage });
    if (!written?.ok) return { state: "refused", why: written?.why ?? "failed" };
    ({ before, after } = written);
  }
  return { state: "applied", result: { state: ATTACK_APPLY_STATE.applied, applied: plan.applied, steps: plan.steps, before, after, by: deps.by ?? null } };
}

/**
 * Take an applied hit back: the hit points return to what they were before, as
 * a set. Returns the result as it now stands (`state: "undone"`).
 *
 * @param {object} result  a stored result
 * @param {{actor: Actor, hpTarget: object|null}|null} found
 * @param {{restoreHp: Function}} deps
 */
export async function undoAttackHit(result, found, deps) {
  if (result?.state !== ATTACK_APPLY_STATE.applied) return result;
  if (found?.hpTarget && Number.isFinite(result.before) && Number.isFinite(result.after) && result.before !== result.after) {
    await deps.restoreHp([{ target: found.hpTarget, ok: true, before: result.before, after: result.after }]);
  }
  return { ...result, state: ATTACK_APPLY_STATE.undone };
}

/**
 * Does `user` own what a press would write? A Judge always; any other seat must
 * own the actor the stamp names and the document the hit points are written to,
 * which differ where the stamped token stands for a stack's body or a party's
 * stash (a stashed member has no document and is a Judge's).
 * @param {{actor: Actor, hpTarget: object|null}|null} found  the target as `lib/hp.mjs` `resolveTargets` reads it
 * @param {User|null} user
 */
export function ownsAttackTarget(found, user) {
  if (!found?.actor || !user) return false;
  if (user.isGM) return true;
  const owns = (doc) => doc?.testUserPermission?.(user, "OWNER") === true;
  if (!owns(found.actor)) return false;
  return !found.hpTarget || owns(found.hpTarget.document);
}

/** Messages with a press under way, so two presses on one card, whoever sent them, take one write. */
const inFlight = new Set();

/**
 * Press Apply or Undo on a card, on the Judge's client. Claims the message
 * before its first await, reads the stamp and the stored result off the message
 * and nothing else, requires a non-Judge `sender` to own the target, and writes
 * the result onto the message. Answers `{ok: true}` or `{ok: false, reason}`
 * (`inFlight`, `done`, `gone`, `badAction`, `notOwner`, `judge`, or the reason a
 * write was refused); a `judge` answer carries the stage as `judge`.
 *
 * @param {{message: ChatMessage, action: string, sender?: User|null, by?: string|null}} press  `sender` is the seat that asked, null for the Judge's own press
 * @param {{resolve: Function, adjustHp: Function, restoreHp: Function}} deps
 */
export async function pressAttack({ message, action, sender = null, by = null }, deps) {
  const key = message?.id;
  if (!key || inFlight.has(key)) return { ok: false, reason: "inFlight" };
  inFlight.add(key);
  try {
    if (action !== ATTACK_APPLY_ACTIONS.apply && action !== ATTACK_APPLY_ACTIONS.undo) return { ok: false, reason: "badAction" };
    const flag = message.flags?.[MODULE_ID]?.[ATTACK_APPLY_FLAG] ?? null;
    if (!flag) return { ok: false, reason: "gone" };
    const found = await deps.resolve(flag.targetUuid);
    if (sender && !ownsAttackTarget(found, sender)) return { ok: false, reason: "notOwner" };
    const stored = message.flags?.[MODULE_ID]?.[ATTACK_APPLY_FLAG]?.result;
    const applied = stored?.state === ATTACK_APPLY_STATE.applied;
    let result;
    if (action === ATTACK_APPLY_ACTIONS.apply) {
      if (applied) return { ok: false, reason: "done" };
      const done = await applyAttackHit(flag, found, { adjustHp: deps.adjustHp, by });
      if (done.state === "refused") return { ok: false, reason: done.why };
      if (done.state === "judge") return { ok: false, reason: "judge", judge: done.judge };
      result = done.result;
    } else {
      if (!applied) return { ok: false, reason: "done" };
      result = await undoAttackHit(stored, found, { restoreHp: deps.restoreHp });
    }
    await message.update({ [`flags.${MODULE_ID}.${ATTACK_APPLY_FLAG}.result`]: result });
    return { ok: true };
  } finally {
    inFlight.delete(key);
  }
}

/* -------------------------------------------- */
/*  Foundry                                      */
/* -------------------------------------------- */

/** The writers `pressAttack` takes live, each loading `lib/hp.mjs` on first use so nothing awaits before a press claims its message. */
const liveDeps = {
  resolve: (uuid) => resolveTarget(uuid),
  adjustHp: async (...args) => (await import("./hp.mjs")).adjustHp(...args),
  restoreHp: async (...args) => (await import("./hp.mjs")).restoreHp(...args),
};

/** The stamp of a message, or null. */
const flagOf = (message) => message?.flags?.[MODULE_ID]?.[ATTACK_APPLY_FLAG] ?? null;

/** The target a stamp names, as `lib/hp.mjs` reads it, or null. */
async function resolveTarget(uuid) {
  const { resolveTargets } = await import("./hp.mjs");
  const doc = uuid ? await fromUuid(uuid) : null;
  const token = doc?.documentName === "Token" ? doc : null;
  const actor = token?.actor ?? (doc?.documentName === "Actor" ? doc : null);
  if (!actor) return null;
  const [hpTarget] = resolveTargets(token ? { tokens: [token] } : { actors: [actor] });
  return { actor, hpTarget: hpTarget ?? null };
}

/** The reason a press did not land, in words: this file's own, else the hit-point writer's. */
const reasonText = (why) => locOr(`${LANG_PREFIX}.attackApply.why.${why}`, locOr(`${LANG_PREFIX}.hp.reason.${why}`, locOr(`${LANG_PREFIX}.hp.why.${why}`, String(why))));

/** Reasons a press ends without a word: a second press on a card already settled. */
const SILENT_REASONS = new Set(["inFlight", "done"]);

/**
 * The relay handler, on the Judge's client: answers `{ok, reason}` to a target
 * owner's press. Who asked is `requestUserId`, which the transport stamps
 * (`runRelayed`); the rest of the payload is the message and the action.
 * @param {{requestUserId?: string|null, messageId: string, action: string}} payload
 */
export async function attackApplyRelay(payload = {}) {
  const message = game.messages?.get(payload.messageId);
  const sender = payload.requestUserId ? game.users?.get(payload.requestUserId) : null;
  if (payload.requestUserId && !sender) return { ok: false, reason: "notOwner" };
  if (!message) return { ok: false, reason: "gone" };
  const answer = await pressAttack({ message, action: payload.action, sender, by: sender?.id ?? game.user.id }, liveDeps);
  return { ok: answer.ok, reason: answer.reason };
}

/** A button of the block. */
function button(action, label, icon, tooltip) {
  const node = el("button", "acks-extras-roll-action");
  node.type = "button";
  node.dataset.action = action;
  if (tooltip) {
    node.dataset.tooltipText = tooltip;
    node.setAttribute("aria-label", `${label}. ${tooltip}`);
  }
  const glyph = el("i", icon);
  glyph.setAttribute("inert", "");
  node.append(glyph, el("span", undefined, label));
  return node;
}

/** The block a card carries for this seat, or null where it has nothing to say. */
function blockFor(message, flag) {
  const isGM = game.user?.isGM === true;
  const target = docOf(flag.targetUuid);
  const actor = target?.documentName === "Token" ? target.actor : target?.documentName === "Actor" ? target : null;
  const ownsTarget = !!actor?.testUserPermission?.(game.user, "OWNER");
  const named = namesDefense({ isGM, ownsTarget });
  const may = isGM || ownsTarget;
  const result = flag.result?.state === ATTACK_APPLY_STATE.applied ? flag.result : null;
  const block = el("div", "acks-extras-roll-actions acks-extras-attack-apply");
  if (result) {
    // The target's hit points are a Judge's and its owners' to read; the card shows every other seat the amount alone.
    const line = named
      ? el("span", "acks-extras-roll-detail", text("applied", { amount: result.applied, before: result.before ?? "", after: result.after ?? "" }))
      : el("span", "acks-extras-roll-detail", text("appliedAmount", { amount: result.applied }));
    line.dataset.tooltipText = stepsTip(flag.rolled, result.steps, named);
    block.append(line);
    if (may) block.append(button(ATTACK_APPLY_ACTIONS.undo, text("undo"), "fa-solid fa-rotate-left", text("undoTip")));
    return block;
  }
  if (!may || !actor) return null;
  const plan = planAttackApply(flag, actor);
  if (plan.judge) {
    const cite = defenseCiteOf(plan.judge);
    const line = el("span", "acks-extras-roll-detail", text("judge", { defense: defenseWord(plan.judge, named), cite }));
    line.dataset.tooltipText = cite;
    block.append(line);
    return block;
  }
  const label = text("apply", { amount: plan.applied });
  block.append(button(ATTACK_APPLY_ACTIONS.apply, label, "fa-solid fa-droplet", stepsTip(flag.rolled, plan.steps, named)));
  return block;
}

/** Press Apply or Undo on a card: here on a Judge's seat, through the Judge's client on any other. */
async function press(messageId, action) {
  const message = game.messages?.get(messageId);
  if (!message || !flagOf(message)) return;
  let answer;
  if (game.user?.isGM) {
    answer = await pressAttack({ message, action, by: game.user.id }, liveDeps);
  } else {
    const { executeAsGM } = await import("./sockets.mjs");
    // With no Judge connected the transport has told the user and answers nothing.
    answer = await executeAsGM(ATTACK_APPLY_HANDLER, { messageId, action });
  }
  if (!answer || answer.ok || SILENT_REASONS.has(answer.reason)) return;
  if (answer.judge) ui.notifications?.warn(text("judge", { defense: defenseWord(answer.judge, true), cite: defenseCiteOf(answer.judge) }));
  else ui.notifications?.warn(text("refused", { why: reasonText(answer.reason) }));
}

/** Add the block to a rendered attack card and bind its buttons. */
function onRender(message, html) {
  const flag = flagOf(message);
  const root = elementOf(html);
  if (!flag || !root) return;
  const body = root.querySelector?.(".message-content");
  if (!body) return;
  body.querySelector?.(".acks-extras-attack-apply")?.remove();
  const block = blockFor(message, flag);
  if (!block) return;
  body.append(block);
  for (const node of block.querySelectorAll("button[data-action]")) {
    node.addEventListener("click", (event) => {
      event.preventDefault();
      node.disabled = true;
      Promise.resolve(press(message.id, node.dataset.action))
        .catch((err) => console.error(`${MODULE_ID} | a weapon card's Apply failed`, err))
        .finally(() => {
          node.disabled = false;
        });
    });
  }
}

let hooked = false;

/**
 * Register the render hook that draws the block and the relay handler a target
 * owner's press goes through, once, on every seat (a call names its handler on
 * the client that makes it). Called where lib registers its hooks.
 */
export function installAttackApply() {
  if (hooked) return;
  hooked = true;
  Hooks.on("renderChatMessageHTML", onRender);
  import("./sockets.mjs").then(({ registerHandler }) => registerHandler(ATTACK_APPLY_HANDLER, attackApplyRelay));
}
