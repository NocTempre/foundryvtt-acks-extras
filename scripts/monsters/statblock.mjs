/**
 * The Statblock tab, decided on plain data with no Foundry in reach: which
 * rows the dashboard shows, what each is made of, which ones roll and which
 * post, and what the band reads. The sheet feeds it a snapshot it reads off
 * the actor (`monster-sheet.mjs`, `snapshot()`), and
 * `tools/test-monster-sheet.mjs` pins the decisions without a running world.
 *
 * Row ids are stable strings because the pins are stored by id: `save:<key>`,
 * `reaction`, `morale`, `loyalty`, `init`, `surprise:others`,
 * `surprise:avoid`, `enc:dungeon`, `enc:wilderness`, `lair`, `treasure`,
 * `atk:<itemId>`, `hp`, `hd`, `abl:<itemId>` (an ability with a throw) and
 * `post:<itemId>` (one without, which posts its card). Each kind is its own,
 * so a throw added later can never take another's id.
 */
import { SAVE_KEYS, signed, clampPct } from "../lib/frame-model.mjs";
import { convertedDie } from "./kits.mjs";
import { loadStanding } from "../lib/load-rule.mjs";
import { printKey } from "../importer/printed-name.mjs";
import { numOrNull, toNum as num } from "../lib/util.mjs";
import { blankLoyaltyCite } from "../lib/score-bounds.mjs";
import { damageTypeOf, extraordinaryOf } from "../lib/damage-type.mjs";
import { isNaturalMark } from "../lib/vocab.mjs";
import { FLAG_EXTRAS, MODULE_ID } from "./constants.mjs";
import { treasureLine } from "./statblock-treasure.mjs";

/**
 * The glyph a body form puts on the band, keyed by `printKey` of the form's
 * key: the hash of its folded letters, so the table holds no printed name. A
 * form with no glyph of its own wears the paw; a monster with no form recorded
 * wears it too.
 */
export const BODY_FORM_ICONS = Object.freeze({
  "1drveiq": "fa-solid fa-person",
  "1qvyz90": "fa-solid fa-person",
  "mrkyvk": "fa-solid fa-dragon",
  "178y1pe": "fa-solid fa-dragon",
  "14t22ci": "fa-solid fa-staff-snake",
  "18y6uew": "fa-solid fa-horse",
  "z6ktb5": "fa-solid fa-horse",
  "182p075": "fa-solid fa-dog",
  "kov1ra": "fa-solid fa-cat",
  "105tmhq": "fa-solid fa-fish",
  "5sfp8r": "fa-solid fa-fish-fins",
  "pzwcd5": "fa-solid fa-fish-fins",
  "1n53w9e": "fa-solid fa-spider",
  "1pbfygk": "fa-solid fa-bug",
  "1e4vkff": "fa-solid fa-bug",
  "1wyrnqh": "fa-solid fa-bug",
  "1xa1jwe": "fa-solid fa-bug",
  "16xys0": "fa-solid fa-bug",
  "pwluv6": "fa-solid fa-crow",
  "rwlyov": "fa-solid fa-crow",
  "1duxbis": "fa-solid fa-crow",
  "1mfiunt": "fa-solid fa-crow",
  "1dx5x5i": "fa-solid fa-cow",
  "f7plaq": "fa-solid fa-droplet",
  "x29eln": "fa-solid fa-worm",
  "1xfltwk": "fa-solid fa-shrimp",
  "1k9tini": "fa-solid fa-shrimp",
  "18d71o4": "fa-solid fa-frog",
  "14gzmt8": "fa-solid fa-frog",
  "1j676t2": "fa-solid fa-frog",
  "1le737m": "fa-solid fa-frog",
  "2pxemu": "fa-solid fa-frog",
});

/** The default band glyph: what every form without one wears. */
export const DEFAULT_GLYPH = "fa-solid fa-paw";

/** The glyph each defence band's pill opens with, so the band reads without its tone's hue. */
const DEFENCE_ICONS = Object.freeze({
  immune: "fa-solid fa-shield",
  resist: "fa-solid fa-shield-halved",
  susceptible: "fa-solid fa-heart-crack",
});

/**
 * The glyph for a body form key, the paw where it has none. `icons` is the
 * map the key is looked up in, by its `printKey`.
 */
export const bodyFormIcon = (form, icons = BODY_FORM_ICONS) => icons[printKey(form)] ?? DEFAULT_GLYPH;

/**
 * The Hit Dice rating as the band prints it: count, a range where there is
 * one, the bonus signed, the asterisks. `null` where the rating has no
 * count, so the band falls back to core's formula.
 */
export function hdRating({ count, countMax, bonus, asterisks } = {}) {
  if (count == null || count === "") return null;
  const n = num(count);
  const max = countMax != null && countMax !== "" ? num(countMax) : null;
  const b = num(bonus);
  const stars = Math.max(0, num(asterisks));
  const range = max != null && max !== n ? `${n}–${max}` : `${n}`;
  const plus = b ? (b > 0 ? `+${b}` : `−${Math.abs(b)}`) : "";
  return `${range}${plus}${stars ? ` ${"*".repeat(stars)}` : ""}`;
}

/** A movement figure in feet, with the prime the sheet prints. */
export const feet = (n) => `${num(n)}′`;

/**
 * The movement cell's reading: the speed row in force (the first, or the one
 * the menu picked) with its combat figure as the sub-line. No row: a pad.
 */
export function moveReading(speeds = [], rowIndex = 0) {
  const rows = Array.isArray(speeds) ? speeds : [];
  if (!rows.length) return { row: null, index: -1, sub: "", pad: true };
  const i = rowIndex >= 0 && rowIndex < rows.length ? rowIndex : 0;
  const row = rows[i];
  return { row, index: i, sub: row.combat != null ? feet(row.combat) : row.run != null ? feet(row.run) : "", pad: false };
}

/**
 * The senses cell: what the creature sees by. Lightless vision prints its
 * range; any other vision prints nothing under the eye; nothing recorded is
 * a pad.
 */
export function sensesReading({ vision = [], lightlessRange = null, otherSenses = [] } = {}) {
  const kinds = Array.from(vision ?? []);
  const others = Array.isArray(otherSenses) ? otherSenses : [];
  const any = kinds.length > 0 || others.length > 0;
  const lightless = kinds.includes("lightless") && lightlessRange != null ? feet(lightlessRange) : "";
  return { any, sub: lightless, pad: !any, kinds, others };
}

/**
 * The load bar's readings for a creature: what it carries against its
 * normal load and its maximum, the normal-load tick, the tone past it. A
 * creature with no normal load recorded shows an empty bar and says so. The
 * maximum is the creature's own, else `maxMultiple` times its normal load
 * (`lib/load-rule.mjs`); with neither, `max` is null and no tone reads red.
 */
export function loadReading({ stone = 0, normal = null, max = null, maxMultiple = null } = {}) {
  const carried = Math.max(0, num(stone));
  if (normal == null) return { pct: 0, tick: null, tone: null, unset: true, carried, normal: null, max: null };
  const n = num(normal);
  const { ceiling, denom, state } = loadStanding({ stone: carried, normal: n, max: max != null ? num(max) : null, maxMultiple });
  const pct = clampPct((carried / denom) * 100);
  const tick = clampPct((n / denom) * 100);
  const tone = state === "overloaded" ? "bad" : state === "encumbered" ? "warn" : null;
  return { pct, tick, tone, unset: false, carried, normal: n, max: ceiling };
}

/**
 * One owned weapon as the snapshot's attack row. The damage type and the
 * extraordinary mark are the weapon's own system fields, read the way its Rolls
 * tab reads them (`damageTypeOf`, core's own types alone), so the row agrees
 * with what the attack rolls and an untyped weapon's row is blank; `natural` is the monster feature's own flag, which the
 * system has no field for. `damageLabel` turns a damage-type key into text.
 */
export function attackRowOf(weapon, damageLabel) {
  return {
    id: weapon.id,
    name: weapon.name,
    damage: weapon.system?.damage?.base?.formula ?? weapon.system?.damage?.formula ?? "",
    damageType: damageLabel(damageTypeOf(weapon)),
    natural: isNaturalMark(weapon.flags?.[MODULE_ID]?.naturalWeapon),
    extraordinary: extraordinaryOf(weapon),
    // The weapon's own damage bonus, which core adds to every roll beside the creature's modifier.
    bonusDamage: Number(weapon.system?.bonus?.damage) || 0,
    counter: { value: num(weapon.system?.counter?.value), max: num(weapon.system?.counter?.max) },
  };
}

/**
 * The creature's attack throw as the Attacks group and the rail's attack
 * button read it, from `snap.attackThrow`: `{cell, note, title}`, the `N+` cell
 * of a row, the group's caption and the button's tooltip. A throw that is not a
 * number reads as no figure in all three: an empty cell and the captions
 * without it, never a stand-in.
 */
export function attackReading(snap, loc) {
  // A creature that does not fight still stores the throw core's model starts at; a weapon given to it by hand brings the throw back.
  const n = snap.noncombatant && !snap.attacks?.length ? null : numOrNull(snap.attackThrow);
  if (n == null) return { cell: "", note: loc("statblock.note.attacksNoThrow"), title: loc("frame.rail.attackNoThrow") };
  return { cell: `${n}+`, note: loc("statblock.note.attacks", { n }), title: loc("frame.rail.attack", { n }) };
}

/** An attack's damage text with the creature's own modifier after it, where it has one. */
const modded = (damage, mod) => (damage && mod ? `${damage} ${signed(mod)}` : damage);

/**
 * The leader tooltip's clause for how the member's hit-point bonus came along:
 * carried whole, or multiplied by the factor the leader record holds; none
 * where the record holds no factor.
 */
function carriedTip(leader, loc) {
  if (leader.carried === "carried") return loc("statblock.tip.leaderCarried");
  if (leader.carried !== "multiplied" || leader.bonusFactor == null) return "";
  const factor = Number(leader.bonusFactor);
  return Number.isFinite(factor) ? loc("statblock.tip.leaderMultiplied", { factor }) : "";
}

/** The kit-derived damage record in the extras `derived` block, or null where the kit worked none out. */
function kitDamageRecord(derived) {
  const kd = derived?.kit?.damage;
  if (!kd) return null;
  return kd.missing ? kd : kd.value != null ? kd : null;
}

/**
 * The tooltips naming what an import worked a throw and a save row out from
 * (`snap.derived`, the extras `derived` block): each only while the actor still
 * carries the figure it wrote, so a figure a Judge has since typed is not
 * explained by parts it no longer comes from. A throw the ladder could not
 * give names the ladder's page alone. `leaderTip` names where a leader's own figures came from (its
 * page, or the leader procedure's parts); `acTip` its armour class alone, for
 * the rail, and a kit's (`snap.kit`) over a leader's where the actor holds the
 * kit's; `moraleTip` and `damageTip` the kit's troop row, where the actor holds
 * its figure (for a leader, the parts its damage modifier was worked out
 * from). `{throwTip, savesTip, leaderTip, acTip, moraleTip, damageTip}`,
 * "" where there is nothing to name.
 */
export function derivationTips(snapHeld, loc) {
  const d = snapHeld.derived ?? {};
  const org = d.organisation ?? {};
  const orgHeld = (f, now) => f?.value != null && Number(f.value) === Number(now);
  // A figure an organisation piece moved is unwound to the base it moved from
  // before the leader's and the kit's own checks compare it with what they wrote.
  const snap = {
    ...snapHeld,
    ac: orgHeld(org.ac, snapHeld.ac) && org.ac.base != null ? org.ac.base : snapHeld.ac,
    morale: orgHeld(org.morale, snapHeld.morale) && org.morale.base != null ? org.morale.base : snapHeld.morale,
    damageMod: orgHeld(org.damage, snapHeld.damageMod) && org.damage.base != null ? org.damage.base : snapHeld.damageMod,
  };
  // What an organisation piece did to a figure the actor still holds: the figure, its base, each part named and the pages.
  const orgText = (key, now) => {
    const f = org[key];
    if (!orgHeld(f, now)) return "";
    const gear = Array.isArray(org.gear) ? org.gear : [];
    const parts = [
      f.troop != null ? `${signed(num(f.troop))} ${org.troop?.label ?? ""}` : "",
      f.trait != null ? `${signed(num(f.trait))} ${org.trait?.label ?? ""}` : "",
      f.gear != null ? `${signed(num(f.gear))} ${gear.map((g) => g.label).join(", ")}` : "",
    ].filter(Boolean);
    const cite = [...new Set([f.troop != null ? org.troop?.cite : "", f.trait != null ? org.trait?.cite : "", ...(f.gear != null ? gear.map((g) => g.cite) : [])].filter(Boolean))].join(", ");
    return loc("statblock.tip.orgFigure", { value: f.value, base: f.base, parts: parts.join(" · "), cite: cite || "—" });
  };
  const joined = (...tips) => tips.filter(Boolean).join(" · ");
  const t = d.throw ?? {};
  let throwTip = "";
  if (t.missing) throwTip = loc("statblock.tip.throwMissing");
  else if (t.value != null && Number(t.value) === Number(snap.attackThrow)) {
    const cite = t.cite || loc("statblock.tip.ladderOverride");
    throwTip
      = t.base != null && t.rows != null
        ? loc("statblock.tip.throwMoved", { value: t.value, base: t.base, baseHd: t.baseHd, rows: t.rows, hd: t.hd, cite })
        : loc("statblock.tip.throwLadder", { value: t.value, hd: t.hd, cite });
  }
  const s = d.saves ?? {};
  const savesTip
    = s.level != null && snap.savesAs && Number(s.level) === Number(snap.saveLevel)
      ? loc("statblock.tip.savesMoved", { cls: snap.savesAs.cls, level: s.level, baseLevel: s.baseLevel ?? "—", baseHd: s.baseHd, hd: s.hd })
      : "";
  // Where a leader's own figures came from: its page, or the procedure with
  // each part it added, named only while the actor carries what it built.
  const l = d.leader ?? {};
  let leaderTip = "";
  let acTip = "";
  if (l.source === "printed") {
    leaderTip = loc("statblock.tip.leaderPrinted", { cite: l.cite || "—" });
    if (l.ac != null && Number(l.ac) === Number(snap.ac)) acTip = loc("statblock.tip.acPrinted", { ac: l.ac, cite: l.cite || "—" });
  } else if (l.source === "table") {
    const hd = d.throw?.hd ?? "";
    const kitHeld = d.kit?.value != null && Number(d.kit.value) === Number(snap.ac) && d.kit.leaderAc != null;
    const leaderAc = kitHeld ? d.kit.leaderAc : snap.ac;
    const intact = Number(l.ac) === Number(leaderAc);
    leaderTip = intact ? loc("statblock.tip.leaderTable", { cite: l.cite || "—", hd, ac: l.ac, armour: l.armour || "—" }) : loc("statblock.tip.leaderTableEdited", { cite: l.cite || "—" });
    if (Number(l.ac) === Number(snap.ac)) acTip = loc("statblock.tip.acTable", { ac: l.ac, armour: l.armour || "—", cite: l.cite || "—" });
  } else if (l.source) {
    if (Number(l.ac) === Number(snap.ac)) {
      acTip = loc("statblock.tip.acDerived", { ac: l.ac, baseAc: l.baseAc, acAdd: signed(num(l.acAdd)), cite: l.cite || "—" });
    }
    // A generated kit replaces the leader's armour class; the leader counts as intact while the kit was worked out from it.
    const kitHeld = d.kit?.value != null && Number(d.kit.value) === Number(snap.ac) && d.kit.leaderAc != null;
    const leaderAc = kitHeld ? d.kit.leaderAc : snap.ac;
    // The damage modifier a kit worked out is held the same way.
    const kd = kitDamageRecord(d);
    const damageHeld = Number(snap.damageMod ?? 0);
    const leaderDamage = kd?.missing ? (damageHeld === 0 ? l.damage : damageHeld) : kd && Number(kd.value) === damageHeld ? kd.leaderDamage : damageHeld;
    const intact = Number(l.ac) === Number(leaderAc) && Number(l.damage) === Number(leaderDamage);
    leaderTip = intact
      ? loc("statblock.tip.leaderDerived", {
          cite: l.cite || "—",
          hd: l.hd,
          rows: l.rows,
          baseHd: l.baseHd,
          carried: carriedTip(l, loc),
          ac: l.ac,
          baseAc: l.baseAc,
          acAdd: signed(num(l.acAdd)),
          damage: signed(num(l.damage)),
          baseDamage: signed(num(l.baseDamage)),
          damageAdd: signed(num(l.damageAdd)),
        })
      : loc("statblock.tip.leaderDerivedEdited", { cite: l.cite || "—" });
  }
  // A kit outranks the leader's own armour class: what the actor holds is the
  // kit's, printed on its troop row or worked out at generation.
  const k = snap.kit?.troop ? snap.kit : null;
  const dk = d.kit ?? null;
  let moraleTip = "";
  let damageTip = "";
  if (k) {
    const label = k.label || k.troop || "";
    if (dk && dk.value != null && Number(dk.value) === Number(snap.ac)) {
      const parts = { ac: dk.value, base: dk.base, label, cite: dk.cite || "—", step: signed(num(dk.step)), leaderAc: dk.leaderAc ?? "—", memberAc: dk.memberAc ?? "—" };
      const key = dk.from === "natural" ? (dk.step || dk.leaderAc != null ? "acKitNaturalLeader" : "acKitNatural") : "acKitLeader";
      acTip = loc(`statblock.tip.${key}`, parts);
    } else if (!k.compute && k.ac != null && Number(k.ac) === Number(snap.ac)) {
      acTip = loc("statblock.tip.acKit", { ac: k.ac, label, cite: k.cite || "—" });
    }
    if (k.morale != null && Number(k.morale) === Number(snap.morale)) moraleTip = loc("statblock.tip.kitFigure", { label, cite: k.cite || "—" });
    if (!k.compute && k.damage != null && Number(k.damage) === Number(snap.damageMod ?? 0)) damageTip = loc("statblock.tip.kitFigure", { label, cite: k.cite || "—" });
    // A worked-out leader modifier names its parts; one left blank, the row's page alone.
    const kd = kitDamageRecord(d);
    const damageHeld = Number(snap.damageMod ?? 0);
    if (kd?.missing && damageHeld === 0) damageTip = dk?.cite || k.cite || "";
    else if (kd && !kd.missing && Number(kd.value) === damageHeld) {
      damageTip = loc("statblock.tip.damageKitLeader", {
        damage: signed(num(kd.value)),
        base: signed(num(kd.base)),
        label,
        cite: dk?.cite || k.cite || "—",
        step: signed(num(kd.step)),
        leaderDamage: signed(num(kd.leaderDamage)),
        memberDamage: signed(num(kd.memberDamage)),
      });
    }
  }
  return {
    throwTip: joined(throwTip, orgText("attack", snapHeld.attackMod)),
    savesTip,
    leaderTip,
    acTip: joined(acTip, orgText("ac", snapHeld.ac)),
    moraleTip: joined(moraleTip, orgText("morale", snapHeld.morale)),
    damageTip: joined(damageTip, orgText("damage", snapHeld.damageMod)),
    initiativeTip: orgText("initiative", snapHeld.initiative),
    surpriseTip: orgText("avoidSurprise", snapHeld.surpriseAvoid),
  };
}

/**
 * The Follower Card's armour class and morale tooltips: the parts
 * `derivationTips` names for the same figures on the full sheet, read off the
 * actor's own system data and extras flag. `{acTip, moraleTip}`, "" where
 * the actor holds a figure no import or generation worked out, or is no
 * monster at all.
 */
export function followerCardTips(actor, loc) {
  const extras = actor?.flags?.[MODULE_ID]?.[FLAG_EXTRAS];
  if (!extras) return { acTip: "", moraleTip: "" };
  const sys = actor.system ?? {};
  const tips = derivationTips(
    {
      ac: sys.ac?.value,
      morale: sys.details?.morale,
      derived: extras.derived ?? {},
      kit: extras.kit ?? null,
      damageMod: Number(sys.damage?.mod?.melee) || 0,
      attackMod: Number(sys.attack?.mod?.melee) || 0,
      attackThrow: sys.attack?.throw,
      saveLevel: extras.saveAs?.level,
    },
    loc,
  );
  return { acTip: tips.acTip, moraleTip: tips.moraleTip };
}

/** One dashboard row. The pin state is read off the id. */
const row = (pins, id, label, value, extra = {}) => ({
  id,
  label,
  value: value ?? "",
  line: "",
  post: false,
  rollable: true,
  pinned: pins.has(id),
  item: null,
  ...extra,
});

/** A system lang key in the active language; the key itself where no `game` is loaded, so the columns build offline. */
const sysWord = (key) => globalThis.game?.i18n?.localize?.(key) ?? key;

/**
 * The Statblock's groups, three columns as the board lays them out. The
 * first two columns are throws; the third is readings — movement rows,
 * senses rows, the load bar, the defence pills and the spell slots — which
 * carry `kind` so the template draws them as such.
 *
 * @param {object} snap the sheet's snapshot (see `monster-sheet.mjs`)
 * @param {Function} loc the ACKS-MONSTERS localizer, `loc(key, data)`
 * @returns {{columns: object[][], ids: string[]}}
 */
export function statblockColumns(snap, loc) {
  const pins = new Set(Array.isArray(snap.pins) ? snap.pins : []);
  const groups = [];
  const { throwTip, savesTip, leaderTip, moraleTip, damageTip: kitDamageTip, initiativeTip, surpriseTip } = derivationTips(snap, loc);
  // What core adds to an attack's die: the creature's modifier and the
  // weapon's own damage bonus. The tag and its tooltip show this figure.
  const damageFigure = (a) => (Number(snap.damageMod) || 0) + (Number(a.bonusDamage) || 0);
  // A leader-table grade's die the attack still holds: the die written as the
  // formula, and the damage bonus that takes back the grade's modifier.
  const heldGradeDie = (a) => {
    const l = snap.derived?.leader ?? {};
    return l.source === "table" && Boolean(l.die) && l.die === a.damage && l.damage != null && (Number(a.bonusDamage) || 0) === -Number(l.damage) ? l : null;
  };
  // An attack's damage tooltip: its die and the figures core adds to it (the
  // creature's modifier, named where it came from a kit's row, and the
  // weapon's own bonus), and the die the imported conversion table makes of
  // the pair. A held grade die names the leader table's row instead.
  const attackDamageTip = (a) => {
    const formula = a.damage;
    if (!formula) return "";
    const grade = heldGradeDie(a);
    if (grade) {
      return [
        loc("statblock.tip.dieTable", { die: grade.die, row: grade.row || "—", cite: grade.cite || "—", mod: signed(num(grade.damage)), takeBack: signed(num(a.bonusDamage)) }),
        kitDamageTip,
      ].filter(Boolean).join(" · ");
    }
    const bonus = Number(a.bonusDamage) || 0;
    const total = damageFigure(a);
    if (!total) return kitDamageRecord(snap.derived) ? kitDamageTip : "";
    const parts = [];
    if (snap.damageMod) parts.push(loc("statblock.row.damageWithMod", { formula, mod: signed(snap.damageMod) }));
    if (bonus) parts.push(loc("statblock.row.damageWithBonus", { bonus: signed(bonus) }));
    if (kitDamageTip) parts.push(kitDamageTip);
    const die = convertedDie(snap.dice?.rows, formula, total);
    if (die) parts.push(loc("statblock.tip.dieConverted", { die, cite: snap.dice?.cite || "—" }));
    return parts.join(" · ");
  };

  const saves = {
    key: "saves",
    kind: "rolls",
    name: loc("statblock.group.saves"),
    note: snap.savesAs ? loc("statblock.note.savesAs", snap.savesAs) : "",
    noteTip: savesTip,
    rows: SAVE_KEYS.map((k) => row(pins, `save:${k}`, snap.saveLabels?.[k] ?? k, `${num(snap.saves?.[k])}+`, { valueTip: savesTip })),
  };

  const reactions = {
    key: "reactions",
    kind: "rolls",
    name: loc("statblock.group.reactions"),
    rows: [
      row(pins, "morale", sysWord("ACKS.details.morale"), signed(num(snap.morale)), { valueTip: moraleTip }),
      ...(snap.loyalty != null
        ? [row(pins, "loyalty", sysWord("ACKS.Loyalty"), snap.loyalty === "" ? "" : signed(num(snap.loyalty)), snap.loyalty === "" ? { valueTip: blankLoyaltyCite() } : {})]
        : []),
      row(pins, "reaction", loc("statblock.row.reaction"), "", { line: "2d6" }),
      row(pins, "init", sysWord("ACKS.Initiative"), signed(num(snap.initiative)), { valueTip: initiativeTip }),
      row(pins, "surprise:others", loc("statblock.row.surpriseOthers"), signed(num(snap.surpriseOthers))),
      row(pins, "surprise:avoid", loc("statblock.row.avoidSurprise"), signed(num(snap.surpriseAvoid)), { valueTip: surpriseTip }),
    ],
  };

  const encLine = (side) => {
    const parts = [];
    if (side?.wandering) parts.push(loc("statblock.row.wandering", { n: side.wandering }));
    if (side?.lair) parts.push(loc("statblock.row.inLair", { n: side.lair }));
    return parts.join(" · ");
  };
  // A side with a line and no formula counts units: it reads and does not roll.
  const encRow = (id, label, side) => {
    const line = encLine(side);
    return row(pins, id, label, "", {
      line,
      rollable: Boolean(side?.formula),
      lineTip: line && !side?.formula ? loc("statblock.row.inUnits") : "",
    });
  };
  const treasure = snap.treasure ?? {};
  const encounter = {
    key: "encounter",
    kind: "rolls",
    name: loc("statblock.group.encounter"),
    note: loc("statblock.note.ecologyPen"),
    rows: [
      encRow("enc:dungeon", loc("statblock.row.dungeon"), snap.encounter?.dungeon),
      encRow("enc:wilderness", loc("statblock.row.wilderness"), snap.encounter?.wilderness),
      row(pins, "lair", loc("statblock.row.lair"), snap.lairChance != null ? `${num(snap.lairChance)}%` : "", { rollable: snap.lairChance != null }),
      row(pins, "treasure", loc("statblock.row.treasure"), "", {
        line: treasureLine(treasure, loc),
        post: true,
        rollable: Boolean(treasure.linked) || Boolean(treasure.deals),
      }),
    ],
  };

  const attackThrow = attackReading(snap, loc);
  const attacks = {
    key: "attacks",
    kind: "attacks",
    name: loc("statblock.group.attacks"),
    note: attackThrow.note,
    noteTip: throwTip,
    empty: loc("statblock.row.noAttacks"),
    rows: (snap.attacks ?? []).map((a) =>
      row(pins, `atk:${a.id}`, a.name, attackThrow.cell, {
        line: [a.damageType, a.natural ? loc("statblock.row.natural") : "", a.extraordinary ? loc("statblock.row.extraordinary") : ""].filter(Boolean).join(" · "),
        // The creature's own damage modifier and the weapon's own bonus ride
        // every roll beside the attack's die, so the tag shows them and the
        // tooltip names each.
        damage: modded(a.damage, damageFigure(a)) || "—",
        damageTip: attackDamageTip(a),
        valueTip: throwTip,
        counter: a.counter ?? null,
        item: a.id,
      }),
    ),
  };

  const hitPoints = {
    key: "hitPoints",
    kind: "rolls",
    name: loc("statblock.group.hitPoints"),
    note: snap.hp?.formula ?? "",
    noteTip: leaderTip,
    rows: [
      row(pins, "hp", loc("statblock.row.rollHp"), `${num(snap.hp?.value)} / ${num(snap.hp?.max)}`, { line: loc("statblock.row.rollHpLine") }),
      row(pins, "hd", sysWord("ACKS.HitDice"), "", { line: snap.hdText ?? "", post: true }),
    ],
  };

  const abilities = {
    key: "abilities",
    kind: "rolls",
    name: loc("statblock.group.abilities"),
    note: loc("statblock.note.abilities"),
    empty: loc("statblock.row.noAbilities"),
    rows: (snap.abilities ?? []).map((a) =>
      a.rollable
        ? row(pins, `abl:${a.id}`, a.name, a.target != null && a.target !== "" ? `${num(a.target)}+` : "", { line: a.line ?? "", item: a.id })
        : row(pins, `post:${a.id}`, a.name, "", { line: a.line ?? "", post: true, item: a.id }),
    ),
  };

  const movement = {
    key: "movement",
    kind: "readings",
    name: loc("statblock.group.movement"),
    note: loc("statblock.note.movement"),
    empty: loc("statblock.row.noSpeeds"),
    rows: (snap.speeds ?? []).map((s) => ({
      label: s.label,
      line: s.hover ? loc("statblock.row.hover") : "",
      value: [s.combat != null ? feet(s.combat) : "—", s.run != null ? feet(s.run) : "—"].join(" / "),
    })),
  };

  const senses = {
    key: "senses",
    kind: "readings",
    name: loc("statblock.group.senses"),
    note: loc("statblock.note.senses"),
    empty: loc("statblock.row.noSenses"),
    rows: [
      ...(snap.vision ?? []).map((v) => ({
        label: v.label,
        line: "",
        value: v.key === "lightless" && snap.lightlessRange != null ? feet(snap.lightlessRange) : "",
      })),
      ...(snap.otherSenses ?? []).map((s) => ({ label: s.label, line: s.note ?? "", value: s.range != null ? feet(s.range) : "" })),
    ],
  };

  const load = loadReading(snap.load ?? {});
  const loadGroup = {
    key: "load",
    kind: "bar",
    name: loc("statblock.group.load"),
    note: load.unset
      ? loc("statblock.note.loadUnset")
      : load.max == null
        ? loc("statblock.note.loadNoMax", { stone: load.carried, normal: load.normal })
        : loc("statblock.note.load", { stone: load.carried, normal: load.normal, max: load.max }),
    bar: load,
    rows: snap.load?.rider
      ? [{ label: loc("statblock.row.rider"), line: loc("statblock.row.riderLine", snap.load.rider), value: `${snap.load.rider.stone} st` }]
      : [],
  };

  const d = snap.defenses ?? {};
  const pill = (label, tone, title = "") => ({ label, tone, title });
  // A defence's band is told by glyph and word as well as by its pill's tone:
  // the word is the pill's tooltip and is read before the name.
  const band = (label, tone, kind) => {
    const word = loc(`statblock.defence.${kind}`);
    return { ...pill(label, tone, word), icon: DEFENCE_ICONS[kind], word };
  };
  const defences = {
    key: "defences",
    kind: "pills",
    name: loc("statblock.group.defences"),
    note: loc("statblock.note.defencesPen"),
    pills: [
      ...(d.immune ?? []).map((l) => band(l, "on", "immune")),
      ...(d.resist ?? []).map((l) => band(l, "pos", "resist")),
      ...(d.susceptible ?? []).map((l) => band(l, "neg", "susceptible")),
    ],
  };

  const sp = snap.spells ?? {};
  const spells = sp.enabled
    ? {
        key: "spells",
        kind: "pills",
        name: loc("statblock.group.spells"),
        note: sp.casterClass ? loc("statblock.note.casts", { cls: sp.casterClass, level: num(sp.casterLevel) }) : "",
        pills: (sp.slots ?? []).map((s) => pill(loc("statblock.row.slot", s), "ts")),
        tab: "spells",
        tabLabel: loc("statblock.row.spellsTab"),
      }
    : null;

  groups.push(saves, reactions, encounter, attacks, hitPoints, abilities, movement, senses, loadGroup, defences);
  if (spells) groups.push(spells);

  const columns = [
    [saves, reactions, encounter],
    [attacks, hitPoints, abilities],
    [movement, senses, loadGroup, defences, ...(spells ? [spells] : [])],
  ];
  sourceRows(groups, snap, loc);
  const ids = groups.flatMap((g) => (g.kind === "rolls" || g.kind === "attacks" ? g.rows.map((r) => r.id) : []));
  return { columns, ids };
}

/** The groups that say how a creature is met: they stand on the page after the Statblock. */
const FIELD_GROUPS = new Set(["encounter", "movement", "senses", "load", "defences", "spells"]);

/**
 * The groups one of the two pages shows, in columns as before.
 * @template {{key: string}} Group
 * @param {Group[][]} columns
 * @param {boolean} inField  the page "In the field", else the Statblock
 * @returns {Group[][]}
 */
export const statblockPage = (columns, inField) => columns.map((groups) => groups.filter(({ key }) => FIELD_GROUPS.has(key) === inField)).filter((groups) => groups.length > 0);

/** The sheet tab each Statblock group's figures are fields of; a row named here overrides its group. */
const FIELD_TAB = Object.freeze(/** @type {Record<string, string>} */ ({
  saves: "saves", reactions: "figures", loyalty: "henchman", encounter: "ecology", treasure: "treasure", attacks: "figures",
  hitPoints: "figures", movement: "senses", senses: "senses",
}));

/**
 * Give each figure that names no source of its own the field it is read from, with the page of the creature's entry.
 * @param {{key: string, rows?: {id?: string, value?: string, valueTip?: string, damage?: string, damageTip?: string}[]}[]} groups
 * @param {{entryCite?: string}} snap
 * @param {(key: string, data?: object) => string} loc
 */
function sourceRows(groups, snap, loc) {
  const field = (/** @type {string | undefined} */ tab) => loc(snap.entryCite ? "tip.entry" : "tip.entryBare", { tab: loc(`tab.${tab}`), cite: snap.entryCite });
  for (const group of groups) {
    for (const figure of group.rows ?? []) {
      if (group.key === "attacks" && figure.damage !== "—" && !figure.damageTip) figure.damageTip = loc("tip.weaponDie");
      if (!figure.value || figure.valueTip) continue;
      if (group.key === "abilities") figure.valueTip = loc("tip.abilityTarget");
      else if (group.key === "load") figure.valueTip = loc("tip.riderWeight");
      else figure.valueTip = field(FIELD_TAB[figure.id ?? ""] ?? FIELD_TAB[group.key]);
    }
  }
}

/** Every roll row across the columns, flat. */
export const rollRows = (columns) => columns.flat().filter((g) => g.kind === "rolls" || g.kind === "attacks").flatMap((g) => g.rows);
