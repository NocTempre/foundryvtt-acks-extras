/**
 * Stage 2 transform: the figures a creature's staged stat-block cells stand for
 * that no printed word decides: armour class, Hit Dice and the hit points they
 * average to, the experience figure, the land movement digits, the lair chance,
 * the expedition speed, the Hit Dice record and the lifespan slots. It reads
 * staged records only: it opens no book, matches no word and names no book.
 * A cell that holds no figure leaves its field out, so no word reaches a
 * numeric field.
 */
import { AGE_CATEGORIES } from "../../monsters/config.mjs";
import { hdFormula } from "../../lib/actor-read.mjs";
import { parseHitDice } from "../stats.mjs";
import { firstInt } from "../importing/state.mjs";

/**
 * The first figure of a lifespan slot, thousands commas read through and its
 * decimal kept; null where the slot holds no figure.
 */
const slotFigure = (v) => {
  const m = /\d[\d,]*(?:\.\d+)?/.exec(String(v ?? ""));
  return m ? Number(m[0].replace(/,/g, "")) : null;
};

/**
 * The system paths a stat block's figures give: `ac`, `hp` (the Hit Dice
 * formula and the average of the dice, at least one), `details.xp` and
 * `movement.base` (the last figure of the land speed). `moraleNA` is true where
 * the morale cell is not applicable: it is no zero, so a binder leaves morale
 * unset and flags it.
 */
export function statScalars(s) {
  const system = {};

  if (Number.isInteger(s.armorClass)) system.ac = { value: s.armorClass };

  const hd = parseHitDice(s.hitDice);
  if (hd) {
    const bonus = hd.bonus ?? 0;
    const avg = Math.max(1, Math.floor(hd.count * 4.5 + bonus));
    system.hp = { hd: hdFormula({ count: hd.count, dieType: 8, bonus }), value: avg, max: avg };
  }

  const moraleNA = s.morale === "N/A";
  if (s.xp != null && s.xp !== "N/A") system.details = { xp: s.xp };

  const speed = String(s.speedLand ?? "");
  const nums = [...speed.matchAll(/(\d+)/g)].map((m) => parseInt(m[1], 10));
  if (nums.length) system.movement = { base: nums[nums.length - 1] };

  return { system, moraleNA };
}

/**
 * The extras a stat block's figures give: `hd` (the Hit Dice record), the
 * encounter `lairChance`, and under `secondary` the `expeditionSpeed` and the
 * `lifespan` slots. A key whose cell gives no figure is absent, and the
 * `encounter` and `secondary` records are absent when empty.
 */
export function statExtras(s) {
  const raw = (k) => s[`_raw.${k}`];
  const extras = {};

  const hd = parseHitDice(s.hitDice);
  if (hd) extras.hd = { ...hd, dieType: 8 };

  const lairChance = firstInt(s.lairChance);
  if (lairChance != null) extras.encounter = { lairChance };

  const secondary = {};
  const exp = firstInt(raw("expeditionSpeed"));
  if (exp != null) secondary.expeditionSpeed = exp;
  const life = raw("lifespan");
  if (life && /\d+\s*\/\s*\d+/.test(life)) {
    const vals = life.split("/").map(slotFigure);
    const lifespan = {};
    Object.keys(AGE_CATEGORIES).forEach((k, i) => {
      if (vals[i] != null) lifespan[k] = vals[i];
    });
    secondary.lifespan = lifespan;
  }
  if (Object.keys(secondary).length) extras.secondary = secondary;

  return extras;
}
