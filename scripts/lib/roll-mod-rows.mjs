// @ts-check
/**
 * The rows a roll's modifiers add to the system's own roll dialog, the attacker's and the
 * defender's.
 */
import { addAttackContributor } from "./patches/attack-throw.mjs";
import { gateVerdict, isRollGate, resolveStacking } from "./typed-modifiers.mjs";
import { ACTOR_TYPE } from "./vocab.mjs";
import { vocabLabel } from "./magic-vocab.mjs";
import { saveSpec } from "./saves.mjs";
import { acMath, subjectOf } from "./conditions.mjs";
import { areEnemies } from "./actor-read.mjs";
import { notifyGuidance } from "./notify.mjs";
import {
  acStepsCounted,
  CONDITION_STEP_KEYS,
  conditionSteps,
  figureOf,
  itemBonusParts,
  listOf,
  loc,
  narrow,
  partHolds,
  resolveItemParts,
  rollModsOf,
  settle,
  spellStackingPart,
  sumSteps,
  usable,
  withCite,
} from "./roll-mods.mjs";

/**
 * A notice to tell once per attack: `{key, level, lang, data}`.
 * @param {*} entry
 * @param {*} lang
 * @param {*} level
 * @param {*} data
 */
function note(entry, lang, level, data, extra = "") {
  return { key: `${lang}|${entry.effect?.id ?? entry.id}|${entry.part.key ?? ""}|${entry.part.on}|${extra ?? ""}`, level, lang, data };
}

/**
 * The attacker's own parts on one field of its weapon's roll. A part scoped to
 * a throw (`rollKey`, `saves`) is not an attack part and is skipped. A part is
 * narrowed by the attack's `kind` first (a part that misses it adds nothing),
 * then its gate is asked with the whole attack (`token`, `target`,
 * `targetActor`, `item`, and `type`, the kind). A gate that answers no adds
 * nothing; one that cannot answer is told where it is a roll gate, whose figure
 * the attack may yet supply, and is silent where it is an item gate, which says
 * only that this weapon is not the one it reads.
 * @param {*} ctx
 * @param {*} on
 * @param {*} rows
 * @param {*} told
 * @param {*} kind
 */
function attackerSide(ctx, on, rows, told, kind) {
  const { actor, item, token, target, targetActor } = ctx;
  const own = rollModsOf(actor).filter((e) => e.part.on === on);
  if (!own.length) return;
  const applying = [];
  const data = { target: actor?.name ?? "", attacker: ctx.targetName ?? "" };
  for (const entry of own) {
    const { part } = entry;
    if (part.itemId && part.itemId !== item?.id) continue;
    // A part scoped to a throw (`rollKey`, `saves`) is no attack part; narrowing it by the attack could only report it unreadable.
    if (part.rollKey || listOf(part.saves).length) continue;
    const fit = narrow(part, /** @type {*} */ ({ kind: /** @type {*} */ (kind), byRef: false }));
    if (fit === false) continue;
    const gate = part.gate?.kind ? part.gate : null;
    const held = gate ? gateVerdict(actor, gate, { token, target, targetActor, item, type: kind }) : true;
    // An item gate that cannot answer is silent, ahead of every notice below.
    if (held === false || (held === null && !isRollGate(gate.kind))) continue;
    const verdict = settle(entry, targetActor, areEnemies(token, target));
    if (!verdict.undetermined && !verdict.applies) continue;
    if (verdict.undetermined || fit === null || held === null) {
      // With no target there is no one it could apply against to name.
      const lang = data.attacker ? "notice.undetermined" : "notice.undeterminedNoTarget";
      told.push(note(entry, lang, "warn", { ...data, spell: entry.label }, targetActor?.uuid));
      continue;
    }
    if (held === true) applying.push(spellStackingPart(entry, verdict.sign));
  }
  if (!applying.length) return;
  const resolved = resolveItemParts(itemBonusParts(item, on), applying);
  rows.push(...resolved.rows);
  for (const p of /** @type {*} */ (resolved.droppedSpells)) {
    told.push({
      key: `notice.yielded|${p.effect?.id ?? p.ref?.id}|${p.key ?? ""}|${on}`,
      level: "info",
      lang: "notice.yielded",
      data: { spell: p.label, item: item?.name ?? "", to: p.yieldsTo },
    });
  }
}

/**
 * The saving throw a ward part names (its `save`, a system save key) as the
 * attacker would make it: `{save, number}` with the save's label and its target
 * number, or null when the part names none or the attacker has no target stored.
 * A ward is told, never refused; the figure is for the Judge who rolls it.
 * @param {*} attacker
 * @param {*} part
 */
function wardSaveTarget(attacker, part) {
  if (typeof part?.save !== "string" || !part.save) return null;
  const { target } = saveSpec(attacker, part.save);
  if (typeof target !== "number" || !Number.isFinite(target)) return null;
  return { save: vocabLabel("saveCategory", part.save), number: target };
}

/**
 * The armour class a `set` part adds to an attack of one kind, as the lift
 * above what the target already has: `max(0, figure − (ac.value − dexMod +
 * conditions))`. Armour, shield, powers (all in `ac.value`) and the target's
 * conditions compete with the set and never add to it; a character's Dexterity
 * modifier, which `ac.value` carries, is read out of that comparison and
 * stays on top, and a monster has none. The conditions are the module's own
 * rows (`acMath`) and the steps its condition effects make to `system.ac.mod`
 * (`conditionSteps`) where its `ac.value` does not already hold them, as a
 * character's does (`acStepsCounted`). Null where the target's armour class is
 * not a number.
 * @param {*} targetActor
 * @param {*} figure
 * @param {*} kind
 */
function armourLift(targetActor, figure, kind) {
  const base = Number(targetActor?.system?.ac?.value);
  if (!Number.isFinite(base)) return null;
  const character = targetActor.type === ACTOR_TYPE.character;
  const dex = character ? Number(targetActor.system?.scores?.dex?.mod) || 0 : 0;
  const subject = subjectOf(targetActor);
  const own = subject?.statuses && [...subject.statuses].length ? acMath(subject, undefined, { kind }).total : 0;
  const steps = acStepsCounted(targetActor) ? 0 : sumSteps(conditionSteps(targetActor, CONDITION_STEP_KEYS.ac).steps);
  return Math.max(0, figure - (base - dex + own + steps));
}

/**
 * The target's `ac` parts, as the minus terms they are on an attack against it,
 * and its `ward` parts, told. A part is narrowed by the attack's `kind` and
 * tested through `partHolds` first, then the parts that apply are resolved
 * together: a `set` part is its lift (`armourLift`), so a set and an add meet in
 * one resolution and the larger stands. A set whose lift is 0 is told as
 * yielding to the target's own armour class and never reaches it.
 * @param {*} ctx
 * @param {*} rows
 * @param {*} told
 * @param {*} kind
 */
function defenderSide(ctx, rows, told, kind) {
  const { actor, token, target, targetActor } = ctx;
  const theirs = rollModsOf(targetActor).filter((e) => e.part.on === "ac" || e.part.on === "ward");
  if (!theirs.length) return;
  const enemy = areEnemies(token, target);
  const applying = [];
  for (const entry of theirs) {
    const { part } = entry;
    const data = { spell: entry.label, target: ctx.targetName ?? "", attacker: actor?.name ?? "" };
    if (part.on === "ward") {
      const verdict = settle(entry, actor, enemy);
      if (verdict.applies || verdict.undetermined) {
        const throwTarget = wardSaveTarget(actor, part);
        if (throwTarget === null) told.push(note(entry, "notice.ward", "warn", data, actor?.uuid));
        else told.push(note(entry, "notice.wardSave", "warn", { ...data, ...throwTarget }, actor?.uuid));
      }
      continue;
    }
    const fit = narrow(part, /** @type {*} */ ({ kind: /** @type {*} */ (kind), byRef: false }));
    if (fit === false) continue;
    const holds = partHolds(targetActor, part, { item: ctx.item, token: target });
    if (holds === false) continue;
    if (fit === null || holds === null) {
      told.push(note(entry, "notice.undetermined", "warn", data, actor?.uuid));
      continue;
    }
    const verdict = settle(entry, actor, enemy);
    if (verdict.undetermined) {
      told.push(note(entry, "notice.undetermined", "warn", data, actor?.uuid));
      continue;
    }
    if (!verdict.applies) continue;
    if (part.mode === "set") {
      const figure = figureOf(part);
      const lift = figure === null ? null : armourLift(targetActor, figure, kind);
      if (lift === null) continue;
      if (lift === 0) {
        told.push({
          key: `notice.yielded|${/** @type {*} */ (entry.effect)?.id ?? entry.id}|${part.key ?? ""}|ac`,
          level: "info",
          lang: "notice.yielded",
          data: { spell: entry.label, item: ctx.targetName ?? "", to: loc("ownAc", { target: ctx.targetName ?? "" }) },
        });
        continue;
      }
      applying.push({ ...spellStackingPart({ ...entry, part: { ...part, value: lift } }), setTo: figure, kind });
      continue;
    }
    applying.push(spellStackingPart(entry, verdict.sign));
  }
  const { kept, dropped } = resolveStacking(applying.filter(usable));
  for (const p of kept) {
    const name = withCite(p);
    const label = p.mode === "set" ? loc("onTargetKind", { name, target: ctx.targetName ?? "", kind: loc(`kind.${p.kind}`) }) : loc("onTarget", { name, target: ctx.targetName ?? "" });
    rows.push({ label, value: -p.value });
  }
  for (const p of dropped) {
    told.push({
      key: `notice.yielded|${p.effect?.id ?? p.ref?.id}|${p.key ?? ""}|ac`,
      level: "info",
      lang: "notice.yielded",
      data: { spell: p.label, item: ctx.targetName ?? "", to: p.yieldsTo },
    });
  }
}

/**
 * The rows a record's parts add to one question of the attack in flight, and
 * the notices to tell. `question` is `attack` or `damage`: the attacker's parts
 * on that field and, for `attack`, the target's `ac` parts as terms against the
 * attacker. Cached on `ctx.rollMods` by question and attack type, because the
 * dialog's preview asks again on every keystroke.
 *
 * @param {*} ctx  the attack's context (`attackContext`)
 * @param {string} attackType  the attack's kind (`melee`, `missile` or `thrown`): a part's `attackKinds` is narrowed by it, a roll gate reads it as `type`, and it keys the cache
 * @param {"attack"|"damage"} question
 * @returns {{rows: {label: string, value: number}[], told: {key: string, level: string, lang: string, data: object}[]}}
 */
export function rollModRows(ctx, attackType, question) {
  const cache = (ctx.rollMods ??= {});
  const key = `${question}:${attackType}`;
  if (cache[key]) return cache[key];
  /** @type {*} */
  const rows = [];
  /** @type {*} */
  const told = [];
  attackerSide(ctx, question, rows, told, attackType);
  if (question === "attack" && ctx.targetActor) defenderSide(ctx, rows, told, attackType);
  return (cache[key] = { rows, told });
}

/**
 * Say each notice once per attack: a later question, or the preview asking again, finds its key already told.
 * @param {*} ctx
 * @param {*} told
 */
function tell(ctx, told) {
  const seen = (ctx.rollModsTold ??= new Set());
  for (const t of told) {
    if (seen.has(t.key)) continue;
    seen.add(t.key);
    notifyGuidance(t.level, loc(t.lang, t.data));
  }
}

/** The attack seam's contributor. A spell carrier's attack throw is read; its damage is the spell's own. */
const rollModsContributor = {
  carriers: ["attack"],
  attack(/** @type {*} */ ctx, /** @type {*} */ attackType, /** @type {*} */ modifiers) {
    const { rows, told } = rollModRows(ctx, attackType, "attack");
    tell(ctx, told);
    return rows.length ? [...modifiers, ...rows] : modifiers;
  },
  damage(/** @type {*} */ ctx, /** @type {*} */ attackType, /** @type {*} */ modifiers) {
    const { rows, told } = rollModRows(ctx, attackType, "damage");
    tell(ctx, told);
    return rows.length ? [...modifiers, ...rows] : modifiers;
  },
};

/** Put the records' parts on the attack throw and the damage roll. At `ready`, after the roll gates. */
export function installRollMods() {
  addAttackContributor(rollModsContributor);
}
