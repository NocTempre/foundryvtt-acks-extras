// @ts-check
/* global game, Hooks, fromUuid */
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
import { holdOnce } from "./hold-once.mjs";
import { amountAfter, HP_MODE } from "./hp-logic.mjs";
import { actorDefenses, actorReductions, defenseFigures, defenseStage, reductionStage } from "./defenses.mjs";
import { ATTACK_APPLY_FLAG } from "./patches/attack-throw.mjs";
import { bindCardButtons } from "./card-buttons.mjs";
import { docOf, el, elementOf, locOr } from "./util.mjs";
import { notifyGuidance } from "./notify.mjs";
import { isRecord } from "./sheet-rows.mjs";

/** @typedef {import("./hp.mjs").HpTarget} HpTarget */
/** @typedef {import("./hp-logic.mjs").AmountStep} AmountStep */
/** @typedef {import("./hp-logic.mjs").AmountStage} AmountStage */

/**
 * What the stamp of a hit holds (`attackApplyMatch`) and, once pressed, its result.
 * @typedef {object} AttackStamp
 * @property {string} targetUuid
 * @property {number} rolled
 * @property {string[]} [types]
 * @property {boolean} [extraordinary]
 * @property {boolean} [silver]
 * @property {number} [dice]
 * @property {Record<string, boolean | null>} [gates]
 * @property {AttackResult} [result]
 */

/** @typedef {{state: string, applied: number | null, steps: AmountStep[], before: number | null, after: number | null, by: string | null}} AttackResult  a stored result */

/** @typedef {{actor: Actor.Implementation, hpTarget: HpTarget | null}} FoundTarget  a target as `lib/hp.mjs` `resolveTargets` reads it */

/** @typedef {{ok?: boolean, why?: string, before?: number, after?: number}} HpWrite  one entry of what `adjustHp` answers */

/** @typedef {{ok: boolean, reason?: string, judge?: AmountStage}} PressAnswer */

/** @typedef {{state: "refused", why: string} | {state: "judge", judge: AmountStage} | {state: "applied", result: AttackResult}} ApplyOutcome */

/** @typedef {(key: string, data?: Record<string, string | number | null | undefined>) => string} Loc */

/** @typedef {{testUserPermission(user: User.Stored, level: "OWNER"): boolean}} Ownable a document, read only for its ownership */

/** @typedef {ChatMessage.Stored | ChatMessage.Implementation} Card a chat message, as the log holds it or as a hook passes it */

/** @typedef {{source?: string, label?: string}} DefenseStep */

/** @typedef {ReturnType<typeof actorDefenses>} DefenseSources */

/** @typedef {{sources?: DefenseSources, figures?: ReturnType<typeof defenseFigures>, reductions?: ReturnType<typeof actorReductions>}} PlanRead */

/** @typedef {(entries: Array<{target: HpTarget, amount: number, multiplier?: number}>, opts: {mode: string}) => Promise<HpWrite[]>} AdjustHp */

/** @typedef {(results: Array<{target: HpTarget, ok: boolean, before: number, after: number}>) => Promise<unknown>} RestoreHp */

/** @typedef {{resolve: (uuid: string | null | undefined) => Promise<FoundTarget | null>, adjustHp: AdjustHp, restoreHp: RestoreHp}} PressDeps */

/** The relay handler a target's owner presses through. */
export const ATTACK_APPLY_HANDLER = "libAttackApplyPress";

/** The button actions the block carries. */
export const ATTACK_APPLY_ACTIONS = Object.freeze({ apply: "libAttackApply", undo: "libAttackUndo" });

/** What a stored result's `state` says. */
export const ATTACK_APPLY_STATE = Object.freeze({ applied: "applied", undone: "undone" });

/** The page a defense's line cites when no import supplied one. */
const FALLBACK_CITE = "RR ch. 6, Damage Type Immunity and Resistance";

/**
 * The strings of this file, the `attackApply` branch of lib's lang root, localized with their `{name}` placeholders filled.
 * @type {Loc}
 */
const text = (key, data = {}) => {
  const raw = locOr(`${LANG_PREFIX}.attackApply.${key}`, key);
  return raw.replace(/\{\w+\}/gu, (placeholder) => String(data[placeholder.slice(1, -1)] ?? ""));
};

/**
 * The word for a defense on a seat that may name it, or "a defense" on one that may not.
 * @param {DefenseStep} step
 * @param {boolean} named
 * @param {Loc} [loc]
 * @returns {string}
 */
export function defenseWord(step, named, loc = text) {
  if (!named) return loc("defenseUnnamed");
  return step.source ? loc("defenseNamed", { label: step.label ?? "", source: step.source }) : (step.label ?? loc("defenseUnnamed"));
}

/**
 * The page reference of a defense step: the import's, else the section the module cites.
 * @param {{cite?: string | null} | null | undefined} step
 * @returns {string}
 */
export const defenseCiteOf = (step) => (typeof step?.cite === "string" && step.cite !== "" ? step.cite : locOr(`${LANG_PREFIX}.defense.cite`, FALLBACK_CITE));

/**
 * The damage a stamp holds, in the shape `defenseStage` reads.
 * @param {AttackStamp} flag
 */
const damageOfFlag = (flag) => ({ types: flag.types ?? [], extraordinary: flag.extraordinary ?? null, silver: flag.silver === true });

/**
 * What a press would apply to `actor` now: `amountAfter` over the stamp's
 * rolled figure and two stages in this order: the actor's reductions per die
 * (`reductionStage`, over the stamp's die count and weapon gates), then the stage
 * the actor's defenses make for its damage. A reduction that could not be
 * decided comes back as `skipped`, `[{source, why}]`, on the plan.
 *
 * @param {AttackStamp} flag  the stamp
 * @param {Actor.Implementation | null} actor
 * @param {PlanRead} [read]  in place of the actor's defenses, the world's resistance figures and the actor's reductions
 * @returns {ReturnType<typeof amountAfter> & {skipped?: Array<{source: string, why: string}>}}
 */
export function planAttackApply(flag, actor, read = {}) {
  const stage = defenseStage(read.sources ?? actorDefenses(actor), damageOfFlag(flag), read.figures ?? defenseFigures());
  const reduced = reductionStage(read.reductions ?? actorReductions(actor), flag);
  const plan = amountAfter(flag.rolled, { stages: [reduced.stage, stage] });
  return reduced.skipped.length ? { ...plan, skipped: reduced.skipped } : plan;
}

/**
 * One step as a line of a tooltip: a defense is named only where `named`, its figures are shown either way.
 * @param {AmountStep} step
 * @param {boolean} named
 * @param {Loc} [loc]
 * @returns {string}
 */
export function stepLine(step, named, loc = text) {
  if (step.key === "perDie") return loc("step.perDie", { source: step.source ?? "", cite: step.cite ?? "", per: step.per, dice: step.dice, before: step.before, after: step.after });
  if (step.key === "defense") return loc("step.defense", { defense: defenseWord(step, named, loc), before: step.before, after: step.after });
  return loc("step.round", { before: step.before, after: step.after });
}

/**
 * The tooltip of an applied figure: the rolled figure, then each step, defenses named only where `named`.
 * @param {number | string | null | undefined} rolled
 * @param {AmountStep[] | null | undefined} steps
 * @param {boolean} named
 * @param {Loc} [loc]
 * @returns {string}
 */
export function stepsTip(rolled, steps, named, loc = text) {
  return [loc("rolled", { rolled }), ...(steps ?? []).map((s) => stepLine(s, named, loc))].join(" · ");
}

/**
 * Whose reading names the defense: a Judge, or an owner of the target.
 * @param {{isGM?: boolean, ownsTarget?: boolean}} [who]
 * @returns {boolean}
 */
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
 * @param {AttackStamp} flag  the stamp
 * @param {FoundTarget | null} found
 * @param {PlanRead & {adjustHp: AdjustHp, by?: string | null}} deps
 * @returns {Promise<ApplyOutcome>}
 */
export async function applyAttackHit(flag, found, deps) {
  if (!found?.actor || !found.hpTarget) return { state: "refused", why: "gone" };
  if (found.hpTarget.reason) return { state: "refused", why: found.hpTarget.reason };
  const plan = planAttackApply(flag, found.actor, deps);
  if (plan.judge) return { state: "judge", judge: plan.judge };
  const hp = found.hpTarget.hp?.value ?? null;
  let before = hp;
  let after = hp;
  const applied = plan.applied ?? 0;
  if (applied > 0) {
    const [written] = await deps.adjustHp([{ target: found.hpTarget, amount: applied, multiplier: 1 }], { mode: HP_MODE.damage });
    if (!written?.ok) return { state: "refused", why: written?.why ?? "failed" };
    before = written.before ?? null;
    after = written.after ?? null;
  }
  return { state: "applied", result: { state: ATTACK_APPLY_STATE.applied, applied: plan.applied, steps: plan.steps, before, after, by: deps.by ?? null } };
}

/**
 * Take an applied hit back: the hit points return to what they were before, as
 * a set. Returns the result as it now stands (`state: "undone"`).
 *
 * @param {AttackResult} result  a stored result
 * @param {FoundTarget | null} found
 * @param {{restoreHp: RestoreHp}} deps
 * @returns {Promise<AttackResult>}
 */
export async function undoAttackHit(result, found, deps) {
  if (result.state !== ATTACK_APPLY_STATE.applied) return result;
  const { before, after } = result;
  if (found?.hpTarget && typeof before === "number" && typeof after === "number" && Number.isFinite(before) && Number.isFinite(after) && before !== after) {
    await deps.restoreHp([{ target: found.hpTarget, ok: true, before, after }]);
  }
  return { ...result, state: ATTACK_APPLY_STATE.undone };
}

/**
 * Does `user` own what a press would write? A Judge always; any other seat must
 * own the actor the stamp names and the document the hit points are written to,
 * which differ where the stamped token stands for a stack's body or a party's
 * stash (a stashed member has no document and is a Judge's).
 * @param {FoundTarget | null} found
 * @param {User.Stored | null} user
 * @returns {boolean}
 */
export function ownsAttackTarget(found, user) {
  if (!found?.actor || !user) return false;
  if (user.isGM) return true;
  /** @param {Ownable | null} doc */
  const owns = (doc) => doc?.testUserPermission(user, "OWNER") === true;
  if (!owns(found.actor)) return false;
  return !found.hpTarget || owns(found.hpTarget.document);
}

/**
 * Messages with a press under way, so two presses on one card, whoever sent them, take one write.
 * @type {Set<string>}
 */
const inFlight = new Set();

/**
 * The stamp a value is, narrowed from what a flag read answers.
 * @param {unknown} raw
 * @returns {raw is AttackStamp}
 */
function isStamp(raw) {
  return isRecord(raw) && typeof raw["targetUuid"] === "string" && typeof raw["rolled"] === "number";
}

/**
 * The stamp of a message, or null.
 * @param {Card} message
 * @returns {AttackStamp | null}
 */
const flagOf = (message) => {
  /** @type {unknown} */
  const raw = message.flags[MODULE_ID]?.[ATTACK_APPLY_FLAG];
  return isStamp(raw) ? raw : null;
};

/**
 * Whether a value is a press answer, narrowed from what `holdOnce` or the relay answers.
 * @param {unknown} answer
 * @returns {answer is PressAnswer}
 */
function isPressAnswer(answer) {
  return isRecord(answer) && typeof answer["ok"] === "boolean";
}

/**
 * Settle one claimed press: read the stamp, check the sender, write the hit or take it back, store the result.
 * @param {{message: Card, action: string, sender: User.Stored | null, by: string | null}} press
 * @param {PressDeps} deps
 * @returns {Promise<PressAnswer>}
 */
async function settlePress({ message, action, sender, by }, deps) {
  if (action !== ATTACK_APPLY_ACTIONS.apply && action !== ATTACK_APPLY_ACTIONS.undo) return { ok: false, reason: "badAction" };
  const flag = flagOf(message);
  if (!flag) return { ok: false, reason: "gone" };
  const found = await deps.resolve(flag.targetUuid);
  if (sender && !ownsAttackTarget(found, sender)) return { ok: false, reason: "notOwner" };
  const stored = flagOf(message)?.result;
  const applied = stored?.state === ATTACK_APPLY_STATE.applied ? stored : null;
  /** @type {AttackResult} */
  let result;
  if (action === ATTACK_APPLY_ACTIONS.apply) {
    if (applied) return { ok: false, reason: "done" };
    const done = await applyAttackHit(flag, found, { adjustHp: deps.adjustHp, by });
    if (done.state === "refused") return { ok: false, reason: done.why };
    if (done.state === "judge") return { ok: false, reason: "judge", judge: done.judge };
    result = done.result;
  } else {
    if (!applied) return { ok: false, reason: "done" };
    result = await undoAttackHit(applied, found, { restoreHp: deps.restoreHp });
  }
  /** @type {Record<string, unknown>} */
  const update = { [`flags.${MODULE_ID}.${ATTACK_APPLY_FLAG}.result`]: result };
  await message.update(update);
  return { ok: true };
}

/**
 * Press Apply or Undo on a card, on the Judge's client. Claims the message
 * before its first await, reads the stamp and the stored result off the message
 * and nothing else, requires a non-Judge `sender` to own the target, and writes
 * the result onto the message. Answers `{ok: true}` or `{ok: false, reason}`
 * (`inFlight`, `done`, `gone`, `badAction`, `notOwner`, `judge`, or the reason a
 * write was refused); a `judge` answer carries the stage as `judge`.
 *
 * @param {{message: Card, action: string, sender?: User.Stored | null | undefined, by?: string | null}} press  `sender` is the seat that asked, null for the Judge's own press
 * @param {PressDeps} deps
 * @returns {Promise<PressAnswer>}
 */
export async function pressAttack({ message, action, sender = null, by = null }, deps) {
  const key = message.id;
  /** @type {PressAnswer} */
  const refusal = { ok: false, reason: "inFlight" };
  if (!key) return refusal;
  const answer = await holdOnce(inFlight, key, refusal, () => settlePress({ message, action, sender, by }, deps));
  return isPressAnswer(answer) ? answer : refusal;
}

/* -------------------------------------------- */
/*  Foundry                                      */
/* -------------------------------------------- */

/**
 * The writers `pressAttack` takes live, each loading `lib/hp.mjs` on first use so nothing awaits before a press claims its message.
 * @type {PressDeps}
 */
const liveDeps = {
  resolve: (uuid) => resolveTarget(uuid),
  adjustHp: async (...args) => (await import("./hp.mjs")).adjustHp(...args),
  restoreHp: async (...args) => (await import("./hp.mjs")).restoreHp(...args),
};

/**
 * Whether a document is a token's.
 * @param {unknown} doc
 * @returns {doc is TokenDocument.Implementation}
 */
const isTokenDoc = (doc) => isRecord(doc) && doc["documentName"] === "Token";

/**
 * Whether a document is an actor.
 * @param {unknown} doc
 * @returns {doc is Actor.Implementation}
 */
const isActorDoc = (doc) => isRecord(doc) && doc["documentName"] === "Actor";

/**
 * The target a stamp names, as `lib/hp.mjs` reads it, or null.
 * @param {string | null | undefined} uuid
 * @returns {Promise<FoundTarget | null>}
 */
async function resolveTarget(uuid) {
  const { resolveTargets } = await import("./hp.mjs");
  const doc = uuid ? await fromUuid(uuid) : null;
  const token = isTokenDoc(doc) ? doc : null;
  const actor = token?.actor ?? (isActorDoc(doc) ? doc : null);
  if (!actor) return null;
  const [hpTarget] = resolveTargets(token ? { tokens: [token] } : { actors: [actor] });
  return { actor, hpTarget: hpTarget ?? null };
}

/**
 * The reason a press did not land, in words: this file's own, else the hit-point writer's.
 * @param {string | undefined} why
 * @returns {string}
 */
const reasonText = (why) => locOr(`${LANG_PREFIX}.attackApply.why.${why}`, locOr(`${LANG_PREFIX}.hp.reason.${why}`, locOr(`${LANG_PREFIX}.hp.why.${why}`, String(why))));

/** Reasons a press ends without a word: a second press on a card already settled. */
const SILENT_REASONS = new Set(["inFlight", "done"]);

/** @returns {typeof game.user | null} the seat's user, null before the game has one */
function seatUser() {
  return typeof game === "undefined" ? null : game.user;
}

/**
 * The relay handler, on the Judge's client: answers `{ok, reason}` to a target
 * owner's press. Who asked is `requestUserId`, which the transport stamps
 * (`runRelayed`); the rest of the payload is the message and the action.
 * @param {{requestUserId?: string | null, messageId: string, action: string}} payload
 * @returns {Promise<{ok: boolean, reason?: string | undefined}>}
 */
export async function attackApplyRelay(payload) {
  const message = game.messages.get(payload.messageId);
  const sender = payload.requestUserId ? game.users.get(payload.requestUserId) : null;
  if (payload.requestUserId && !sender) return { ok: false, reason: "notOwner" };
  if (!message) return { ok: false, reason: "gone" };
  const answer = await pressAttack({ message, action: payload.action, sender, by: sender?.id ?? game.user.id }, liveDeps);
  return { ok: answer.ok, reason: answer.reason };
}

/**
 * A button of the block.
 * @param {string} action
 * @param {string} label
 * @param {string} icon
 * @param {string} [tooltip]
 * @returns {HTMLElement}
 */
function button(action, label, icon, tooltip) {
  const node = el("button", "acks-extras-roll-action");
  node.setAttribute("type", "button");
  node.dataset["action"] = action;
  if (tooltip) {
    node.dataset["tooltipText"] = tooltip;
    node.setAttribute("aria-label", `${label}. ${tooltip}`);
  }
  const glyph = el("i", icon);
  glyph.setAttribute("inert", "");
  node.append(glyph, el("span", undefined, label));
  return node;
}

/**
 * The actor a uuid names, as itself or as the token's.
 * @param {string | null | undefined} uuid
 * @returns {Actor.Implementation | null}
 */
function targetActorOf(uuid) {
  const target = docOf(uuid);
  if (isTokenDoc(target)) return target.actor;
  return isActorDoc(target) ? target : null;
}

/**
 * The block of a card whose hit is applied: the amount, and Undo where `may`.
 * The target's hit points are a Judge's and its owners' to read; the card shows every other seat the amount alone.
 * @param {AttackStamp} flag
 * @param {AttackResult} result
 * @param {{named: boolean, may: boolean}} seat
 * @param {HTMLElement} block
 * @returns {HTMLElement}
 */
function appliedBlock(flag, result, { named, may }, block) {
  const line = named
    ? el("span", "acks-extras-roll-detail", text("applied", { amount: result.applied, before: result.before ?? "", after: result.after ?? "" }))
    : el("span", "acks-extras-roll-detail", text("appliedAmount", { amount: result.applied }));
  line.dataset["tooltipText"] = stepsTip(flag.rolled, result.steps, named);
  block.append(line);
  if (may) block.append(button(ATTACK_APPLY_ACTIONS.undo, text("undo"), "fa-solid fa-rotate-left", text("undoTip")));
  return block;
}

/**
 * The block of a card whose hit is not yet applied: the Judge's-call line, or the Apply button.
 * @param {AttackStamp} flag
 * @param {Actor.Implementation} actor
 * @param {boolean} named
 * @param {HTMLElement} block
 * @returns {HTMLElement}
 */
function pendingBlock(flag, actor, named, block) {
  const plan = planAttackApply(flag, actor);
  if (plan.judge) {
    const cite = defenseCiteOf(plan.judge);
    const line = el("span", "acks-extras-roll-detail", text("judge", { defense: defenseWord(plan.judge, named), cite }));
    line.dataset["tooltipText"] = cite;
    block.append(line);
    return block;
  }
  const label = text("apply", { amount: plan.applied });
  block.append(button(ATTACK_APPLY_ACTIONS.apply, label, "fa-solid fa-droplet", stepsTip(flag.rolled, plan.steps, named)));
  return block;
}

/**
 * The block a card carries for this seat, or null where it has nothing to say.
 * @param {AttackStamp} flag
 * @returns {HTMLElement | null}
 */
function blockFor(flag) {
  const isGM = seatUser()?.isGM === true;
  const actor = targetActorOf(flag.targetUuid);
  const ownsTarget = Boolean(actor?.isOwner);
  const named = namesDefense({ isGM, ownsTarget });
  const may = isGM || ownsTarget;
  const block = el("div", "acks-extras-roll-actions acks-extras-attack-apply");
  if (flag.result?.state === ATTACK_APPLY_STATE.applied) return appliedBlock(flag, flag.result, { named, may }, block);
  if (!may || !actor) return null;
  return pendingBlock(flag, actor, named, block);
}

/**
 * Press Apply or Undo on a card: here on a Judge's seat, through the Judge's client on any other.
 * @param {string} messageId
 * @param {string} action
 * @returns {Promise<void>}
 */
async function press(messageId, action) {
  const message = game.messages.get(messageId);
  if (!message || !flagOf(message)) return;
  /** @type {unknown} */
  let answer;
  const user = seatUser();
  if (user?.isGM) {
    answer = await pressAttack({ message, action, by: user.id }, liveDeps);
  } else {
    const { executeAsGM } = await import("./sockets.mjs");
    // With no Judge connected the transport has told the user and answers nothing.
    answer = await executeAsGM(ATTACK_APPLY_HANDLER, { messageId, action });
  }
  if (!isPressAnswer(answer) || answer.ok || (answer.reason !== undefined && SILENT_REASONS.has(answer.reason))) return;
  if (answer.judge) notifyGuidance("warn", text("judge", { defense: defenseWord(answer.judge, true), cite: defenseCiteOf(answer.judge) }));
  else notifyGuidance("warn", text("refused", { why: reasonText(answer.reason) }));
}

/**
 * Add the block to a rendered attack card and bind its buttons.
 * @param {Card} message
 * @param {HTMLElement} html
 */
function onRender(message, html) {
  const flag = flagOf(message);
  const root = elementOf(html);
  if (!flag || !root) return;
  const body = root.querySelector(".message-content");
  if (!body) return;
  body.querySelector(".acks-extras-attack-apply")?.remove();
  const block = blockFor(flag);
  if (!block) return;
  body.append(block);
  bindCardButtons(block, { "button[data-action]": (node) => press(message.id ?? "", node.dataset["action"] ?? "") }, { failed: "a weapon card's Apply failed" });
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
  void import("./sockets.mjs").then(({ registerHandler }) => {
    registerHandler(ATTACK_APPLY_HANDLER, attackApplyRelay);
  });
}
