/* global game */
/**
 * The Effects tab's data: what is burning and what is blessing you (timers,
 * each with its bar in the tone of what it is), what is riding on a save,
 * the wounds and scars recorded on the character, what the module manages and a hand cannot delete, the counts a player
 * checks between fights (resources), the modifiers in force, and what the
 * actor's items bring.
 */
import { LANG, CONDITION_SAVES, RAIL_CONDITIONS } from "../constants.mjs";
import { countKey, docOf, makeLoc, toNum as num } from "../../lib/util.mjs";
import { isManagedEffect } from "../../lib/managed-effects.mjs";
import { stackCountOf } from "../../lib/item-model.mjs";
import { bearerLights, LIGHT_SOURCES, lightTableFigures, lightControl, writesMagicLight } from "../../lib/light.mjs";
import { suppressedByWear, wearIsAsked, isMarkedCarried } from "../../lib/patches/worn-effects.mjs";
import { effectsConcealed } from "../../equipment/item-sheet/snapshot.mjs";
import { poolState } from "../../classes/casting.mjs";
import { trainingEffects } from "../../classes/training.mjs";
import { isAgeEffect } from "../age-effect.mjs";
import { isScarringEffect, scarringEffectLine, scarringEffectTip } from "../scarring-effect.mjs";
import { ageEffectLine, ageEffectTip } from "../age-form.mjs";
import { effectClock, isTimer, saveRiders, sheetFlag, saveLabel } from "../snapshot.mjs";
import { ITEM_TYPE } from "../../lib/vocab.mjs";
import { changesLine } from "../../lib/changes-line.mjs";
import { buildWoundsSection, isWoundEffect } from "../wounds.mjs";
import { escapeEntries, escapePresses, holderLine, targetRefs } from "../../equipment/escape.mjs";

const loc = makeLoc(LANG);

/**
 * Whether the world plays with fate points: the system's own Heroic Fate
 * setting, read the same way its sheet reads it. Every fate-point surface of
 * this sheet answers to it.
 */
export function heroicFateOn() {
  try {
    return game.settings.get("acks", "heroicFate") !== false;
  } catch {
    return true;
  }
}

/**
 * The kind each tone stands for, as a glyph and the lang key of its word. The
 * tone paints the bar; the glyph and the word say the same thing without
 * colour, so no timer's kind rests on hue alone.
 */
const TONE_KINDS = Object.freeze({
  neg: { icon: "fa-solid fa-triangle-exclamation", key: "effects.kind.neg" },
  pos: { icon: "fa-solid fa-circle-arrow-up", key: "effects.kind.pos" },
  tm: { icon: "fa-solid fa-hourglass-half acks-extras-gi--hourglass", key: "effects.kind.tm" },
  ts: { icon: "fa-solid fa-wand-magic-sparkles", key: "effects.kind.ts" },
});

/** A timer's kind cue: the glyph (`toneIcon`) and the word (`toneLabel`) for its tone. */
function toneCue(tone) {
  const kind = TONE_KINDS[tone] ?? TONE_KINDS.pos;
  return { toneIcon: kind.icon, toneLabel: loc(kind.key) };
}

/** The tone a timer wears: mundane, magic, negative or positive. */
function toneOf(effect) {
  const statuses = [...(effect.statuses ?? [])];
  if (statuses.some((s) => CONDITION_SAVES[s] || RAIL_CONDITIONS[s])) return "neg";
  const origin = docOf(effect.origin);
  if (origin?.type === ITEM_TYPE.spell) return "ts";
  return "pos";
}

/**
 * The tag an item's transferred effect wears, and what the tag says: off,
 * a magic light's own state, held back by the wear rule, marked as applying
 * while carried, worn, or (wear never asked of it) carried. `held` is an
 * effect that is not applying now.
 */
function itemEffectTag(effect, item, bearer) {
  const named = { item: item.name };
  const tag = (key, ghost = false) => ({ label: loc(`effects.tag.${key}`), tip: loc(`effects.tag.${key}Tip`, named), ghost, held: ghost });
  if (effect.disabled) return tag("off", true);
  const light = writesMagicLight(effect) ? lightControl(effect, { name: item.name, bearer: bearer.name }) : null;
  if (light) return { label: light.badge, tip: light.stateTip, ghost: !light.shining, held: !light.shining };
  if (suppressedByWear(effect)) return tag("notWorn", true);
  if (isMarkedCarried(effect)) return tag("carried");
  return tag(wearIsAsked(effect) ? "worn" : "carried");
}

/**
 * The "From items" rows: every effect an item of the actor transfers, listed
 * whether or not it applies now, one row each with its item. A module-managed
 * effect is left to its own group, and an item whose Active Effects its own
 * sheet hides from this reader is left out here too (`effectsConcealed`).
 */
function itemEffectRows(actor) {
  const gm = Boolean(game.user?.isGM);
  const rows = [];
  for (const item of actor.items ?? []) {
    const own = [...(item.effects ?? [])].filter((e) => e.transfer && !isManagedEffect(e));
    if (!own.length || effectsConcealed(item, { gm })) continue;
    for (const effect of own) {
      const tag = itemEffectTag(effect, item, actor);
      rows.push({
        id: effect.id,
        itemId: item.id,
        name: effect.name,
        img: effect.img,
        line: [item.name, changesLine(effect)].filter(Boolean).join(" · "),
        tag,
        disabled: Boolean(effect.disabled),
        dim: Boolean(effect.disabled) || tag.held,
      });
    }
  }
  return rows;
}

/**
 * Build the tab's data. `openBuckets` holds the keys of the wound rows the
 * sheet shows open.
 */
export function buildEffectsTab(actor, { openBuckets = new Set() } = {}) {
  const pins = new Set(sheetFlag(actor).pins);
  const effects = [...(actor.effects ?? [])];
  const riderIds = new Set(saveRiders(actor).map((r) => r.id));
  const lights = bearerLights(actor);

  const timers = [];
  for (const light of lights) {
    if (!light?.lit) continue;
    const cfg = LIGHT_SOURCES[light.type];
    // The burn time is imported (RR p. 265); without it the light never burns down.
    const turns = num(lightTableFigures(light.type).turns);
    const remaining = Number.isFinite(light.remaining) ? light.remaining : null;
    const line = turns > 0 && remaining != null ? game.i18n.format(countKey(`${LANG}.effects.burningLeft`, turns), { left: String(remaining), of: String(turns) }) : loc("effects.burning");
    timers.push({
      id: `light:${light.id}`,
      kind: "light",
      lightId: light.id,
      name: game.i18n.localize(cfg?.label ?? light.type),
      icon: light.type === "lantern" ? "fa-solid fa-fire-flame-simple acks-extras-gi--old-lantern" : "fa-solid fa-fire-flame-curved",
      line,
      pct: turns > 0 && remaining != null ? Math.round((remaining / turns) * 100) : 100,
      tone: "tm",
      ...toneCue("tm"),
      shielded: Boolean(light.shielded),
      shieldable: light.type === "lantern",
      pinned: pins.has(`light:${light.id}`),
    });
  }
  for (const effect of effects) {
    if (!isTimer(effect) || isManagedEffect(effect)) continue;
    const { clock, remaining, total } = effectClock(effect);
    const tone = toneOf(effect);
    timers.push({
      id: `timer:${effect.id}`,
      kind: "effect",
      effectId: effect.id,
      name: effect.name,
      img: effect.img,
      line: [clock, changesLine(effect)].filter(Boolean).join(" · "),
      pct: total > 0 && remaining != null ? Math.round((remaining / total) * 100) : 100,
      tone,
      ...toneCue(tone),
      rider: riderIds.has(effect.id),
      pinned: pins.has(`timer:${effect.id}`),
      disabled: Boolean(effect.disabled),
    });
  }

  // A held condition's cause is a row of its own, with the ways out pressed in place of the bare save die.
  const refs = targetRefs();
  const escapes = Map.groupBy(escapeEntries(actor), (entry) => entry.id);
  const riders = saveRiders(actor).flatMap((r) => {
    const own = escapes.get(r.id);
    if (!own) return [{ ...r, saveLabel: saveLabel(r.save) }];
    return own.map((entry) => ({
      ...r,
      name: entry.title,
      saveLabel: saveLabel(r.save),
      escape: true,
      holder: holderLine(actor, entry, refs),
      presses: escapePresses(actor, entry, refs).map(({ id, label, name, figure, tip }) => ({ id, label, name, figure, tip })),
    }));
  });

  // A training row's control goes to Stats, the one editor of what it holds;
  // core's effect config is a text field for the storage format. The age
  // effect's row names its scores and carries the words of what it was read from.
  const trainingIds = new Set(trainingEffects(actor).map((e) => e.id));
  const managed = effects
    .filter(isManagedEffect)
    .map((e) => {
      const age = isAgeEffect(e);
      const scar = isScarringEffect(e);
      const line = age ? ageEffectLine(e) : scar ? scarringEffectLine(e) : changesLine(e);
      return { id: e.id, name: e.name, img: e.img, line, tip: age ? ageEffectTip(e) : scar ? scarringEffectTip(e) : "", disabled: Boolean(e.disabled), training: trainingIds.has(e.id) };
    });

  // A wound is listed in its own section; here it appears only for the changes it has in force, read-only.
  const modifiers = effects
    .filter((e) => !isTimer(e) && !isManagedEffect(e) && !(isWoundEffect(e) && (e.disabled || !changesLine(e))))
    .map((e) => ({ id: e.id, name: e.name, img: e.img, line: changesLine(e), disabled: Boolean(e.disabled), statuses: [...(e.statuses ?? [])], wound: isWoundEffect(e) }));

  const stacks = (pattern, exclude = null) =>
    actor.items
      .filter((i) => i.type === ITEM_TYPE.item && pattern.test(i.name) && !(exclude && exclude.test(i.name)))
      .reduce((n, i) => n + num(stackCountOf(i)), 0);
  const resources = [
    { key: "rations", name: loc("effects.res.rations"), icon: "fa-solid fa-bread-slice", count: stacks(/ration/i), line: loc("effects.res.rationsLine") },
    { key: "oil", name: loc("effects.res.oil"), icon: "fa-solid fa-flask", count: stacks(/\boil\b/i, /military/i), line: loc("effects.res.oilLine") },
    { key: "torches", name: loc("effects.res.torches"), icon: "fa-solid fa-fire-flame-curved", count: stacks(/torch/i), line: loc("effects.res.torchesLine") },
    ...(heroicFateOn()
      ? [{ key: "fate", name: game.i18n.localize("ACKS.details.fate"), icon: "fa-solid fa-star", count: num(actor.system?.details?.fatepoints), line: loc("effects.res.fateLine"), adjustable: true }]
      : []),
  ].map((r) => ({ ...r, pinned: pins.has(`res:${r.key}`), id: `res:${r.key}` }));
  const pools = poolState(actor);
  if (pools.length) {
    for (const t of pools) {
      const line = t.slots ? t.slots.map((s) => `${s.n}: ${s.max - s.used}/${s.max}`).join(" · ") : t.pool ? `${t.pool.max - t.pool.used}/${t.pool.max}` : t.capacity ?? "";
      const left = t.slots ? t.slots.reduce((n, s) => n + (s.max - s.used), 0) : t.pool ? t.pool.max - t.pool.used : null;
      resources.push({ key: `pool-${t.key}`, id: `res:pool-${t.key}`, name: t.label, icon: "fa-solid fa-wand-magic-sparkles", count: left, line, pinned: pins.has(`res:pool-${t.key}`) });
    }
  }

  return { timers, riders, wounds: buildWoundsSection(actor, { openBuckets }), managed, resources, modifiers, fromItems: itemEffectRows(actor), editable: actor.isOwner, count: timers.length };
}
