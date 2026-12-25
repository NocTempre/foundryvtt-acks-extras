// @ts-check
/**
 * The frame's decisions, made on plain data with no Foundry in reach: what a
 * rail cell reads and in what tone, what the band's bar says, which tab
 * survives, what is pinned. Every sheet on the frame feeds these its own
 * snapshot — the character sheet's `view-model.mjs` adds the cells only a
 * character has (grip, light) and the monster sheet its own.
 *
 * A cell's shape is what `templates/lib/frame/cell.hbs` draws: the sheet
 * turns these readings into `{key, action, attrs, cls, fill, title, icon,
 * big, img, inside, hands, joined, sub, corner, count, disabled}`.
 */
import { MODULE_ID } from "./constants.mjs";
import { RELEASED_SAVE_KEYS as SAVE_KEYS } from "./actor-compat.mjs";
import { toNum as num } from "./util.mjs";

/** How many rail cells a side. */
export const RAIL_ROWS = 6;

/**
 * User flag holding the fold state per document id. A viewing preference
 * lives with the viewer: an observer seat can fold a sheet it cannot edit.
 */
export const FOLD_FLAG = "sheetFold";

/**
 * Document flag holding what the frame keeps ON the document: `pins` (roll,
 * timer and resource ids starred for the folded bar) and `acMode` (which AC
 * the rail cell states). The document's own data, so it is owner-written.
 */
export const SHEET_FLAG = "sheet";

/** @typedef {{pins?: string[], acMode?: string, [key: string]: unknown}} SheetFlag  What the frame keeps on a document. */

/**
 * The sheet flag as stored, `{}` where unset.
 * @param {{getFlag?: (scope: string, key: string) => unknown} | null | undefined} doc
 * @returns {SheetFlag}
 */
export const sheetFlag = (doc) => /** @type {SheetFlag} */ (doc?.getFlag?.(MODULE_ID, SHEET_FLAG) ?? {});

/** The five saving throws, in the printed order, keyed as the released system stores them. */
export { SAVE_KEYS };

/**
 * The glyph each save cell wears (Font Awesome). See docs/character-sheet/DECISIONS.md, "The rails draw Foundry's icons".
 * @type {Readonly<Record<string, string>>}
 */
export const SAVE_ICONS = Object.freeze({
  paralysis: "fa-solid fa-spider-web acks-extras-gi--spider-web",
  death: "fa-solid fa-crow acks-extras-gi--raven",
  blast: "fa-solid fa-burst",
  implements: "fa-solid fa-wand-magic",
  spell: "fa-solid fa-hat-wizard",
});

/**
 * The six movement modes the system derives, each with the glyph its rail
 * cell and its Stats row wear and the unit its figure is read in.
 */
export const MOVE_MODES = Object.freeze(/** @type {const} */ ([
  { key: "exploration", icon: "fa-solid fa-map", unit: "perTurn" },
  { key: "combat", icon: "fa-solid fa-swords acks-extras-gi--crossed-swords", unit: "perRound" },
  { key: "chargerun", icon: "fa-solid fa-person-running", unit: "perRound" },
  { key: "expedition", icon: "fa-solid fa-person-hiking", unit: "perDay" },
  { key: "stealth", icon: "fa-solid fa-mask acks-extras-gi--hood", unit: "perRound" },
  { key: "climb", icon: "fa-solid fa-mountain", unit: "perRound" },
]));

/** The three readings of the AC cell, in cycle order. */
export const AC_MODES = Object.freeze(["shield", "armour", "none"]);

/**
 * A fill for a track: whole, 0 to 100.
 * @param {unknown} n
 * @returns {number}
 */
export const clampPct = (n) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));

/**
 * A figure with its sign, the minus a true minus sign: `+2`, `−1`.
 * @param {number} n
 * @returns {string}
 */
export const signed = (n) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`);

/* -------------------------------------------- */
/*  The band                                     */
/* -------------------------------------------- */

/**
 * The XP bar: how full, what it says, and whether it has gone gold.
 * "Full" is the value reaching the threshold; a character with no threshold
 * (no class row, no next-level XP recorded) shows an empty bar and never goes
 * gold, because there is nothing to advance to.
 * @param {{value?: unknown, next?: unknown}} xp
 * @returns {{pct: number, full: boolean, value: number, next: number | null}}
 */
export function xpBar({ value, next }) {
  const v = Math.max(0, num(value));
  const n = num(next);
  if (n <= 0) return { pct: 0, full: false, value: v, next: null };
  return { pct: clampPct((v / n) * 100), full: v >= n, value: v, next: n };
}

/* -------------------------------------------- */
/*  The right rail                               */
/* -------------------------------------------- */

/**
 * The heart: current total inside, fill as the fraction, red at zero.
 * @param {{value?: unknown, max?: unknown}} hp
 * @returns {{n: number, max: number, pct: number, zero: boolean, on: boolean, tone: "bad" | null}}
 */
export function hpCell({ value, max }) {
  const v = num(value);
  const m = Math.max(0, num(max));
  const pct = m > 0 ? clampPct((Math.max(0, v) / m) * 100) : 0;
  return { n: v, max: m, pct, zero: v <= 0, on: m > 0 && v >= m, tone: v <= 0 ? "bad" : null };
}

/**
 * The next reading in the AC cycle: shield → without → unarmoured.
 * @param {string} mode
 * @returns {string}
 */
export function nextAcMode(mode) {
  const i = AC_MODES.indexOf(mode);
  return AC_MODES[(i + 1) % AC_MODES.length] ?? "shield";
}

/**
 * The AC cell: the number inside the glyph for the reading in force. A
 * character with no shield equipped has no "with the shield" reading, so
 * the shield mode collapses onto the armour one. `shielded` says whether a
 * shield item is equipped, which the `shield` figure cannot: an equipped
 * shield whose Armor Class is blank sums to none.
 *
 * `conditions.defending` is the Defend rows in force (`defendReading` in the
 * character sheet's snapshot): `defend` carries them with `count`, the melee
 * bonus the cell's corner states ("+N"), null where that row's figure is not
 * imported. `defend` is null while Defending does not apply.
 * @param {{value?: unknown, shield?: unknown, naked?: unknown, shielded?: unknown, conditions?: {defending?: Defending | null} | null}} ac
 * @param {string} [mode]
 * @returns {{mode: string, n: number, hasShield: boolean, defend: (Defending & {count: string | null}) | null}}
 */
export function acCell({ value, shield, naked, shielded, conditions }, mode = "shield") {
  const withShield = num(value);
  const shieldPart = num(shield);
  const has = Boolean(shielded);
  const m = mode === "shield" && !has ? "armour" : mode;
  let n = withShield;
  if (m === "none") n = num(naked);
  else if (m === "armour") n = withShield - shieldPart;
  const defending = conditions?.defending ?? null;
  const melee = defending?.kinds.find((k) => k.kind === "melee")?.value;
  const defend = defending ? { ...defending, count: typeof melee === "number" && Number.isFinite(melee) ? signed(melee) : null } : null;
  return { mode: m, n, hasShield: has, defend };
}

/** @typedef {{kinds: {kind: string, value?: number | null}[], [field: string]: unknown}} Defending  The Defend rows in force, each with its figure where imported. */

/**
 * The tone the load puts on the movement cell: amber slowed, red badly so.
 * @param {unknown} pct
 * @param {{high?: unknown, low?: unknown} | null | undefined} breakpoints
 * @returns {"bad" | "warn" | null}
 */
export function slowedTone(pct, breakpoints) {
  const p = num(pct);
  const high = num(breakpoints?.high, 100);
  const low = num(breakpoints?.low, 0);
  if (p > high) return "bad";
  if (p > low) return "warn";
  return null;
}

/**
 * The movement cell: the mode's glyph and figure, coloured when the load slows
 * you. `level` is the same reading as a count (0 unslowed, 1 slowed, 2 badly
 * slowed) for the mark that tells the two apart without colour.
 * @param {{modes?: Record<string, unknown> | null, pct?: unknown, breakpoints?: {high?: unknown, low?: unknown} | null}} move
 * @param {string} [modeKey]
 * @returns {{key: string, icon: string, unit: string, value: number, tone: "bad" | "warn" | null, level: number}}
 */
export function moveCell({ modes, pct, breakpoints }, modeKey = "exploration") {
  const mode = MOVE_MODES.find((m) => m.key === modeKey) ?? MOVE_MODES[0];
  const value = num(modes?.[mode.key]);
  const tone = slowedTone(pct, breakpoints);
  return { key: mode.key, icon: mode.icon, unit: mode.unit, value, tone, level: toneLevel(tone) };
}

/**
 * A tone as a count: 0 unslowed, 1 slowed, 2 badly slowed.
 * @param {"bad" | "warn" | null} tone
 * @returns {number}
 */
function toneLevel(tone) {
  if (tone === "bad") return 2;
  return tone ? 1 : 0;
}

/**
 * The party cell: who of this character's own party is on the scene. The
 * figure is the henchmen present, with an asterisk per summon present
 * (`1**` is one henchman and two summons). It promotes to the formation when
 * the character marches in one whose party token is on the scene, and then
 * counts the formation's members present. Red while any henchman is
 * suffering a calamity. With no party and no formation the cell is a pad.
 * @param {{formation?: {onScene?: boolean, membersOnScene?: unknown} | null, henchmen?: {onScene?: boolean}[], summons?: unknown[], calamity?: unknown}} [party]
 *   `summons` are those on the scene
 * @returns {{mode: string, icon: string, sub: string, tone: "neg" | null, pad: boolean, calamity: number, hOn?: number, sOn?: number}}
 */
export function partyCell({ formation = null, henchmen = [], summons = [], calamity = 0 } = {}) {
  const tone = num(calamity) > 0 ? "neg" : null;
  if (formation?.onScene) {
    const n = num(formation.membersOnScene);
    return { mode: "formation", icon: "fa-solid fa-people-line", sub: n ? String(n) : "", tone, pad: false, calamity: num(calamity) };
  }
  const hOn = henchmen.filter((h) => h.onScene).length;
  const sOn = summons.length;
  if (!henchmen.length && !sOn) {
    return { mode: "none", icon: "fa-solid fa-people-group", sub: "", tone, pad: true, calamity: num(calamity) };
  }
  return { mode: "party", icon: "fa-solid fa-people-group", sub: `${hOn}${"*".repeat(sOn)}`, tone, pad: false, calamity: num(calamity), hOn, sOn };
}

/* -------------------------------------------- */
/*  The left rail                                */
/* -------------------------------------------- */

/** @typedef {{save: string, total?: unknown, remaining?: unknown, clock?: string, icon?: string}} SaveRider  A condition riding on a save. */

/** @typedef {{key: string, icon: string | undefined, target: number, tone: "neg" | "split" | "pos" | "warn" | null, pct: number | null, sub: string, corner: string | null, count: number, riders: SaveRider[], riderIcon?: string | null}} SaveCell */

/**
 * The five save cells. A condition riding on a save takes over the cell —
 * its clock, its fill, the save's glyph in the corner and a count when
 * several share it. A modifier in force on the save colours the cell with the
 * signed number, green helping, red hurting, split when both apply.
 * @param {{saves?: Record<string, unknown>, riders?: SaveRider[], saveMods?: Record<string, unknown>}} facts
 * @returns {SaveCell[]}
 */
export function saveCells({ saves = {}, riders = [], saveMods = {} }) {
  return SAVE_KEYS.map((key) => {
    const target = num(saves[key]);
    const mine = riders.filter((r) => r.save === key);
    const mod = num(saveMods[key]);
    /** @type {SaveCell} */
    const cell = { key, icon: SAVE_ICONS[key], target, tone: null, pct: null, sub: "", corner: null, count: 0, riders: mine };
    const first = mine[0];
    if (first) {
      const total = num(first.total);
      cell.tone = "neg";
      cell.pct = total > 0 && first.remaining != null ? clampPct((num(first.remaining) / total) * 100) : 100;
      cell.sub = first.clock ?? "";
      cell.riderIcon = first.icon ?? null;
      cell.corner = SAVE_ICONS[key] ?? null;
      cell.count = mine.length > 1 ? mine.length : 0;
      if (mod > 0) {
        cell.tone = "split";
        cell.sub = [signed(mod), first.clock].filter(Boolean).join(" ");
      }
      return cell;
    }
    if (mod) {
      cell.tone = mod > 0 ? "pos" : "warn";
      cell.sub = signed(mod);
      cell.pct = null;
    }
    return cell;
  });
}

/* -------------------------------------------- */
/*  The tab strip and the pins                   */
/* -------------------------------------------- */

/**
 * A stored list as an array: the value itself when it is one, else none.
 * @param {unknown} value
 * @returns {unknown[]}
 */
const listOf = (value) => (Array.isArray(value) ? value : []);

/**
 * Which tab survives when the current one disappears.
 * @param {string} active
 * @param {readonly string[]} available
 * @returns {string | null}
 */
export function resolveTab(active, available) {
  return available.includes(active) ? active : available[0] ?? null;
}

/**
 * The pins the actor carries, bounded to ids that still name something.
 * @param {unknown} pins
 * @param {Iterable<string>} available
 * @returns {string[]}
 */
export function effectivePins(pins, available) {
  /** @type {Set<unknown>} */
  const have = new Set(available);
  return listOf(pins).filter(/** @returns {id is string} */ (id) => have.has(id));
}

/**
 * Toggle one pin; order of pinning is the order of the bar.
 * @param {unknown} pins
 * @param {string} id
 * @returns {string[]}
 */
export function togglePin(pins, id) {
  const cur = listOf(pins).filter(/** @returns {pin is string} */ (pin) => typeof pin === "string");
  const at = cur.indexOf(id);
  if (at !== -1) cur.splice(at, 1);
  else cur.push(id);
  return cur;
}

/* -------------------------------------------- */
/*  The load bar                                 */
/* -------------------------------------------- */

/**
 * The Load bar's two readings on one track: the burden the bearer moves
 * under, filled, and what they actually carry, as a dashed phantom running
 * on from the fill to where the true weight falls. No phantom when the two
 * agree or a correction runs the other way; past the maximum the phantom stops
 * at the end of the track and `capped` says it did. See
 * docs/character-sheet/DECISIONS.md, "The hands span, and the bar shows what
 * is forgiven".
 * @param {{value6?: unknown, true6?: unknown, max6?: unknown, pct?: unknown, breakpoints?: {low?: unknown, mid?: unknown, high?: unknown} | null}} enc in sixths
 * @returns {{pct:number, phantom:number, capped:boolean, eased6:number, ticks:number[]}}
 *   widths in percent of the track; `eased6` the sixths that do not weigh
 */
export function loadBar({ value6, true6, max6, pct, breakpoints }) {
  const m = num(max6);
  const counted = m > 0 ? clampPct((num(value6) / m) * 100) : clampPct(pct);
  const carried = m > 0 ? clampPct((num(true6) / m) * 100) : counted;
  return {
    pct: counted,
    phantom: Math.max(0, carried - counted),
    capped: m > 0 && num(true6) > m,
    eased6: Math.max(0, num(true6) - num(value6)),
    ticks: [breakpoints?.low, breakpoints?.mid, breakpoints?.high].map((n) => num(n)).filter((n) => n > 0 && n < 100),
  };
}

/* -------------------------------------------- */
/*  The body map                                 */
/* -------------------------------------------- */

/**
 * One place on the body map: its key, and the figures and words a row of the Equipment tab adds to it.
 * @typedef {object} BodyPlace
 * @property {string} key
 * @property {string} [label]
 * @property {string} [icon]
 * @property {object[]} rows
 * @property {number} [equip]
 * @property {number} [magic]
 */

/**
 * A place's count badge and what it says on hover. A capped place shows its
 * larger count against the cap, and gives its two counts, plus — where the cap
 * is an imported figure — the page it was read from or that the Judge set it.
 * An imported cap not read yet leaves the figure after the slash blank and the
 * hover names the pages that print it; an uncapped place has no badge.
 * @param {string} key a wear-slot key
 * @param {{magic:number, equip:number, used:number, cap:number|null}} use `slotUse`'s answer
 * @param {{state:string, cite:string|null}|null} source `slotCapacitySource`'s answer
 * @param {(key:string, data?:Record<string, unknown>) => string} loc the Equipment tab's localizer
 * @returns {{capacity: string|null, capacityHint: string}}
 */
export function slotBadge(key, use, source, loc) {
  if (use.cap === Infinity) return { capacity: null, capacityHint: "" };
  if (use.cap === null) return { capacity: `${use.used} /`, capacityHint: loc(`equipment.slotCap.none.${key}`) };
  const counts = loc("equipment.slotUse", { magic: use.magic, cap: use.cap, equip: use.equip });
  let hint = counts;
  if (source?.state === "override") hint = `${counts} ${loc("equipment.slotCap.judge")}`;
  else if (source?.state === "imported" && source.cite) hint = `${counts} ${loc("equipment.slotCap.page", { cite: source.cite })}`;
  return { capacity: `${use.used} / ${use.cap}`, capacityHint: hint };
}

/**
 * The hands on the body map. A weapon held in both hands has no place of its
 * own: it spans the main and off hand, so those two places fold into one row
 * carrying both labels and whatever is held. With nothing held in both hands
 * the two stay separate, each its own drop target, and the both-hands place
 * is not listed at all.
 * @param {BodyPlace[]} places in slot order
 * @returns {object[]} the places with the fold applied. The folded row keeps
 *   the main hand's key (a drop on it draws), carries `span` — the two hands'
 *   key, label and icon — and lists the both-hands rows first.
 */
export function bridgeHands(places) {
  const both = places.find((p) => p.key === "bothHands");
  const rest = places.filter((p) => p.key !== "bothHands");
  if (!both?.rows.length) return rest;
  const main = rest.find((p) => p.key === "mainHand");
  const off = rest.find((p) => p.key === "offHand");
  if (!main || !off) return [...rest, both];
  const rows = [...both.rows, ...main.rows, ...off.rows];
  // What is held in both hands takes both; the row is over once the hands it
  // spans hold more equipment than two hands can.
  const equip = (both.equip ?? both.rows.length) * 2 + (main.equip ?? 0) + (off.equip ?? 0);
  const joined = {
    ...main,
    label: both.label,
    rows,
    empty: false,
    full: equip > 2,
    capacity: null,
    capacityHint: "",
    equip,
    magic: (both.magic ?? 0) + (main.magic ?? 0) + (off.magic ?? 0),
    span: [main, off].map(({ key, label, icon }) => ({ key, label, icon })),
  };
  return rest.filter((p) => p !== off).map((p) => (p === main ? joined : p));
}
