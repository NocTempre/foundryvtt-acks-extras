/**
 * The item sheet's view-model — every decision the sheet makes about what to
 * show, made once, on plain data, with no Foundry in reach.
 *
 * `snapshot.mjs` reads an Item document into the snapshot shape this file
 * consumes; `sheet.mjs` hands the result to the templates. Keeping the
 * decisions here keeps the tab order, the simple-mode collapse, the pin FIFO,
 * the value badge and the identification gating readable without a running world.
 *
 * Shape of the snapshot (see `snapshot.mjs` for the reads behind each field):
 *   identity   id, name, img, type, baseType, description, tags[]
 *   goods      qty (number|null), stackable, weight6, cost
 *   currency   {perStone, declared, system} | null — how many make a stone
 *   wear       wearable, worn, wornSlot, slotGuess, favorite (bool|null), split
 *   magic      {is, aura, identified, known?, detected?, cursed?, curseKnown?, curseShown?}  disguise {enabled, active, trueName,
 *              trueCost, apparentName, apparentDescription}
 *   named      {given, trueName, revealed, unlocked, total, cats[], by} | null
 *   container  {holds, capacityStone, capacityStated, capacityTip, load6, cap6, locked, lockMod, quality,
 *              keys[], fragile, jammed, accepts[], refusal, contents[], canSee} | null
 *   provision  what the Provision fieldset shows (`provision-fields.mjs` `provisionView`), absent in a bare snapshot
 *   strike     what the Special attack page shows (`strikeView`), absent in a bare snapshot
 *   poison     what the Poison fieldset shows (`poison-fields.mjs` `poisonView`), absent in a bare snapshot
 *   weather    what the Weather fieldset shows (`weather-fields.mjs` `weatherView`), null on a type that is not read
 *   spellbook  {pagesUsed, pagesCap (null until imported), hasCap, capTip, usedTip, groups[]} | null
 *   chart      {sceneName, explored, pct} | null
 *   condition  {labels[], damaged, destroyed, material, acNow, acFull, itemLossAc, note,
 *              itemLoss}   itemLoss {state, tip} | null (overlay off)
 *              | null
 *   rolls      groups[{key, name, note, src, rows[{id, m, glyph, v, label,
 *              line, mods[], rollable}]}]
 *   effects    {own[{id,label,detail,when,carriedOffered,carried}], inherited[{label,detail,src,tip?}]}
 *   price      {lines[], final, apparent, seen{lines[], final}}    valueMode "priced"|"unknown"|"na"
 *              (`seen` is the ledger without the concealed variations, which a non-Judge view reads)
 *   variations [{id,name,hidden}]
 *   examine    {held, options[{value,label,ready}]} — the craft examiner pick (`craft-examine.mjs`)
 *   pins       string[] (roll ids the item pins to its art)
 */
import { DASH, countLabel, initialOf, pctLabel } from "./format.mjs";
import { gpLabel, stoneLabel } from "../../lib/figure-text.mjs";
import { ITEM_TYPE } from "../../lib/vocab.mjs";

/** How many rolls the art can carry. */
export const MAX_PINS = 2;
/** Left rail: two identity cells plus the pinned rolls. */
const LEFT_CELLS = 2 + MAX_PINS;
/** Right rail: always four cells tall, dashed pips fill the rest. */
const RIGHT_CELLS = 4;

/** The tab keys in the one order they ever appear. */
export const TAB_ORDER = Object.freeze(["rolls", "chart", "contents", "durability", "effects", "powers", "details", "price", "about", "supply", "strike", "poison", "kind", "handling", "quality", "places", "options", "appearance"]);

/** The pages the construction panel fills; only a weapon is held in the hands, so only it has the second. */
export const CONSTRUCTION_PAGES = Object.freeze(["kind", "handling", "quality", "places"]);

/** Value modes a Judge picks on the Details tab. */
export const VALUE_MODES = Object.freeze(["priced", "unknown", "na"]);

/** Identification steps, mapped onto the markets feature's three states. */
export const KNOW_STEPS = Object.freeze([
  { n: 1, key: "none" },
  { n: 2, key: "partial" },
  { n: 3, key: "full" },
]);

/** How full a container is: 0 where no capacity is stated; one that holds weightless things alone is full at any weight. */
const fillRatio = ({ capacityStated, cap6, load6 }) => (!capacityStated ? 0 : cap6 > 0 ? load6 / cap6 : load6 > 0 ? 1 : 0);

/**
 * The editor rail's cells and the Font Awesome glyph each wears. The pencil
 * arms the whole sheet; the rest open a dialog of their own and stay live.
 */
const EDITOR_CELLS = Object.freeze([
  { key: "edit", icon: "fa-solid fa-pen" },
  { key: "changeArt", icon: "fa-solid fa-image" },
  { key: "ownership", action: "configureOwnership", icon: "fa-solid fa-user-lock", worldOnly: true },
  { key: "source", icon: "fa-solid fa-book-open", concealable: true },
]);

/**
 * Pin ids the item carries, bounded to rolls that still exist; the first two
 * rolls in document order stand in when nothing is pinned.
 */
export function effectivePins(pins, rollIds) {
  const kept = (Array.isArray(pins) ? pins : []).filter((id) => rollIds.includes(id)).slice(-MAX_PINS);
  return kept.length ? kept : rollIds.slice(0, MAX_PINS);
}

/**
 * Toggle a pin. Pinning a third unpins the oldest — FIFO, so the art always
 * shows the two most recent choices.
 */
export function togglePin(pins, rollIds, id) {
  const cur = effectivePins(pins, rollIds);
  const at = cur.indexOf(id);
  if (at !== -1) {
    cur.splice(at, 1);
    return cur;
  }
  if (cur.length >= MAX_PINS) cur.shift();
  cur.push(id);
  return cur;
}

/**
 * Which tab survives when the current one disappears: the same one if it is
 * still there, else the first available.
 */
export function resolveTab(active, available) {
  if (available.includes(active)) return active;
  return available[0] ?? null;
}

/**
 * The listed (pristine) price the ledger builds from: the snapshot's `base`
 * where the ledger recorded it, else its first line, else nothing.
 */
export function listedPrice(price) {
  if (!price) return 0;
  if (Number.isFinite(price.base)) return price.base;
  const line = (price.lines ?? []).find((l) => l.key === "listed");
  return Number.isFinite(line?.amount) ? line.amount : 0;
}

/**
 * The tags without the given names, one tag for each name: a concealed
 * variation's own chip, while an identical quality tag stays.
 */
function withoutNames(tags, names) {
  const out = [...tags];
  for (const name of names) {
    const at = out.indexOf(name);
    if (at !== -1) out.splice(at, 1);
  }
  return out;
}

/**
 * The Details tab's price ledger as the template renders it. Where the cost is
 * masked from this viewer (`costMasked`: a player looking at unidentified magic
 * or at a disguise) the build-up is the truth's working, so the ledger is one
 * line at `figure`, the same apparent cost the value badge reads, under the
 * listed line's label; that line is keyed `apparent`, so no field types over it.
 * Otherwise every line shows.
 * @param {object|undefined} price the snapshot's price block
 * @param {{costMasked:boolean, figure:number}} mask
 */
export function priceView(price, { costMasked, figure }) {
  const src = price ?? { lines: [], final: 0 };
  if (costMasked) {
    const label = (src.lines ?? []).find((l) => l.key === "listed")?.label ?? null;
    const line = { key: "apparent", label, op: null, amount: figure, running: figure, runningLabel: gpLabel(figure) };
    return { lines: [line], final: figure, finalLabel: gpLabel(figure) };
  }
  return {
    ...src,
    lines: (src.lines ?? []).map((l) => ({ ...l, runningLabel: gpLabel(l.running) })),
    finalLabel: gpLabel(src.final ?? 0),
  };
}

/**
 * What the value badge reads, and why — one rule for the band, the ledger and
 * the tooltip. `tip` is the lang key under `itemSheet.value` the badge's tooltip
 * reads: `reason`, except that a player looking at an undetected magic item
 * (`undetected`) is given the ordinary `value` tooltip, since "apparent worth"
 * and "the disguise's value" both say the item is not what it seems. The text
 * is unchanged: the figure a player sees is still the apparent one.
 * @returns {{text:string, reason:string, tip:string}}
 */
export function valueBadge({ mode, fullCost, apparentCost, hideMagic, masked, maskedForJudge, undetected = false, coin = false }) {
  const read = (out) => ({ ...out, tip: undetected && (out.reason === "apparent" || out.reason === "maskValue") ? "value" : out.reason });
  // Currency is its own worth: nothing appraises it, and nothing is typed.
  if (coin) return read({ text: gpLabel(fullCost), reason: "coin" });
  if (mode === "unknown") return read({ text: null, reason: "unknown" });
  if (mode === "na") return read({ text: DASH, reason: "na" });
  if (hideMagic) return read({ text: gpLabel(apparentCost ?? null), reason: "apparent" });
  if (masked) return read({ text: gpLabel(fullCost), reason: "maskValue" });
  if (maskedForJudge) return read({ text: gpLabel(fullCost), reason: "trueValue" });
  return read({ text: gpLabel(fullCost), reason: "value" });
}

/**
 * What a viewer is not told of a magic or disguised item, from the plain
 * facts: `know` is the identification step (1 to 3; a mundane item counts as
 * 3), `hideMagic` an item whose magic a player has not fully identified,
 * `undetected` an item a player is not told is magic at all (`magic.known`
 * absent counts as known, so only a snapshot that says `false` changes what a
 * sheet shows), and `masked` a disguised item, whose document a player sees as
 * it is. A Judge is told everything. `concealed` is the three together: the
 * item's own Active Effects stay unlisted to this viewer.
 * @param {{gm: boolean, magic?: object, disguise?: object}} facts
 * @returns {{know: number, hideMagic: boolean, undetected: boolean, masked: boolean, concealed: boolean}}
 */
export function concealment({ gm, magic = { is: false, aura: null, identified: "full" }, disguise = { enabled: false, active: false } }) {
  const know = magic.is ? (KNOW_STEPS.find((s) => s.key === magic.identified)?.n ?? 1) : 3;
  const hideMagic = !gm && magic.is && know < 3;
  const undetected = !gm && magic.is && magic.known === false;
  const masked = !gm && Boolean(disguise?.active);
  return { know, hideMagic, undetected, masked, concealed: masked || hideMagic || undetected };
}

/**
 * The craft examiner row: the options with the first ready one chosen, and
 * which of the three states it is in — `none` (no examiner to pick), `blank`
 * (examiners with no throw to roll) or `ready`.
 */
function examineView(options) {
  const ready = options.filter((o) => o.ready);
  const first = ready[0]?.value ?? null;
  return {
    options: options.map((o) => ({ ...o, on: o.value === first })),
    state: !options.length ? "none" : ready.length ? "ready" : "blank",
    ready: ready.length > 0,
  };
}

/**
 * What the Poison fieldset shows, or null on an item that is not offered it.
 * @param {unknown} snap
 */
function poisonShown(snap) {
  const { poison } = /** @type {{poison?: {offered?: boolean}|null}} */ (snap);
  return poison?.offered ? poison : null;
}

/**
 * Build the render context.
 * @param {object} snap the item snapshot (shape above)
 * @param {object} viewer
 * @param {boolean} viewer.isGM
 * @param {boolean} viewer.editable
 * @param {boolean} [viewer.previewAsPlayer]  a Judge looking through a player's eyes
 * @param {string|null} [viewer.activeTab]
 * @param {boolean} [viewer.showDetails]      a plain item is drawn with its pages, not in simple mode
 * @param {boolean} [viewer.editing]          the pencil is armed
 * @param {boolean} [viewer.ceremonyWritable] the seat passes `mayWriteCeremony` on this item
 */
export function buildItemSheetModel(snap, viewer = {}) {
  const gm = Boolean(viewer.isGM) && !viewer.previewAsPlayer;
  // `editable` is the permission; `editing` is the permission AND the pencil.
  const editable = Boolean(viewer.editable);
  const editing = editable && Boolean(viewer.editing);
  const magic = snap.magic ?? { is: false, aura: null, identified: "full" };
  const { know, hideMagic, undetected, masked, concealed } = concealment({ gm, magic, disguise: snap.disguise });
  const showAura = gm || !magic.is || (know >= 2 && !undetected);
  // The curse is a knowledge mark: a Judge sees it from the moment it is set, a
  // player only once it is known (`curseShown`, read by `curseKnowledge` as a
  // player). A snapshot with neither mark counts as not cursed.
  const showCurse = gm ? magic.cursed === true : magic.curseShown === true;
  const dis = snap.disguise ?? { enabled: false, active: false };
  const maskedForJudge = gm && dis.active;

  /* ---- rolls and pins ------------------------------------------------- */
  const groups = masked ? [] : snap.rolls ?? [];
  const flat = groups.flatMap((g) => g.rows.map((r) => ({ ...r, group: g.key })));
  const rollIds = flat.map((r) => r.id);
  const pins = effectivePins(snap.pins, rollIds);
  const pinnedRows = pins.map((id) => flat.find((r) => r.id === id)).filter(Boolean);
  const overflow = Math.max(0, flat.length - pinnedRows.length);

  /* ---- what exists ---------------------------------------------------- */
  const container = snap.container && !masked ? snap.container : null;
  const spellbook = snap.spellbook && !masked ? snap.spellbook : null;
  const holds = Boolean(container?.holds || spellbook);
  const dur = snap.condition && !masked ? snap.condition : null;
  // The implement set (a ceremonial class's gear) rides the Durability tab, which it brings with it.
  // A set shows to every seat that can see the item; the offer to make one is for a seat that may write it.
  const ceremonyWritable = viewer.ceremonyWritable === true && !viewer.previewAsPlayer;
  const impl = snap.implement && !masked && (snap.implement.set || ceremonyWritable) ? snap.implement : null;
  const named = snap.named && !masked ? snap.named : null;
  const chart = snap.chart && !masked ? snap.chart : null;
  const ownEffects = concealed ? [] : snap.effects?.own ?? [];
  const inherited = masked ? [] : snap.effects?.inherited ?? [];
  const effectCount = ownEffects.length + inherited.length + (named ? 1 : 0);

  const tabDefs = [];
  tabDefs.push({ key: "rolls", count: flat.length || null });
  if (chart) tabDefs.push({ key: "chart", count: null });
  if (holds) tabDefs.push({ key: "contents", count: (container?.contents?.length ?? spellbook?.count ?? 0) || null });
  if (dur || impl) tabDefs.push({ key: "durability", count: null });
  tabDefs.push({ key: "effects", count: effectCount || null });
  const poison = poisonShown(snap);
  // The Judge sees the charges of every plain item; another seat sees them only on an item that counts some and
  // hides nothing from it (`concealed`), so the fieldset's absence never tells a magic item from a plain one.
  const charges = snap.charges && (gm || (!concealed && snap.charges.of > 0)) ? snap.charges : null;
  // A special attack is the Judge's to put on; another seat sees one it holds, for the same reason.
  const strike = snap.strike && (gm || (!concealed && snap.strike.on)) ? snap.strike : null;
  const more = ["powers", "details", "price", "about",
    ...(snap.provision?.offered || charges || snap.weather?.offered ? ["supply"] : []),
    ...(strike?.on ? ["strike"] : []),
    ...(poison?.on ? ["poison"] : []),
    ...CONSTRUCTION_PAGES.filter((key) => key !== "handling" || snap.type === ITEM_TYPE.weapon),
    "options"];
  tabDefs.push(...more.map((key) => ({ key, count: null })));
  const appearanceTab = gm && (dis.enabled || dis.active || magic.is);
  if (appearanceTab) tabDefs.push({ key: "appearance", count: null });
  const available = tabDefs.map((t) => t.key);
  const activeTab = resolveTab(viewer.activeTab, available);

  // The state rail's equip cell is earned by anything with somewhere to be
  // worn, inferred slots included, and by a torch stack (it readies one torch
  // into the hand), so neither is simple even with nothing else to show. The
  // Judge's Appearance tab is a tab too: simple mode draws no tab strip, so
  // an item that has earned the tab is not simple. Nor is one being edited:
  // what the pencil arms stands on the pages.
  const simple = !viewer.showDetails && !editing && !flat.length && !effectCount && !holds && !named && !dur && !impl && !chart && !snap.readiable && !snap.wearable && !appearanceTab;

  /* ---- title band ----------------------------------------------------- */
  const qty = snap.stackable && Number.isFinite(snap.qty) ? snap.qty : null;
  const coin = snap.currency ?? null;
  // A coin row is a stack at any count — none and one included.
  const isStack = qty !== null && (qty > 1 || Boolean(coin));
  // A seat that is not the Judge's (a Judge previewing as a player included) reads the price without
  // the concealed variations, and sees none of them named.
  const price = gm || !snap.price?.seen ? snap.price : { ...snap.price, ...snap.price.seen };
  const variations = (snap.variations ?? []).filter((v) => gm || !v.hidden);
  const tags = gm ? snap.tags ?? [] : withoutNames(snap.tags ?? [], (snap.variations ?? []).filter((v) => v.hidden).map((v) => v.name));
  const fullCost = price?.final ?? snap.cost ?? 0;
  const value = valueBadge({
    mode: snap.valueMode ?? "priced",
    fullCost,
    apparentCost: price?.apparent ?? null,
    hideMagic,
    masked,
    maskedForJudge,
    undetected,
    coin: Boolean(coin),
  });
  const condState = dur?.destroyed ? "destroyed" : dur?.damaged ? "damaged" : null;
  // Damage cannot be disguised: the tag reads off the real condition even
  // when the rest of the sheet is the mask.
  const bandState = snap.condition?.destroyed ? "destroyed" : snap.condition?.damaged ? "damaged" : null;

  /* ---- left rail ------------------------------------------------------ */
  const typeCell = {
    icon: snap.typeIcon ?? { kind: "svg", value: "icons/svg/item-bag.svg" },
    label: snap.typeShort ?? "",
    title: snap.typeTitle ?? "",
  };
  const slotCell = { icon: snap.slotIcon ?? "fa-solid fa-hand-holding", label: snap.slotShort ?? DASH, title: snap.slotTitle ?? "" };
  const rollCells = pinnedRows.map((r) => ({
    id: r.id,
    glyph: r.glyph ?? null,
    m: r.glyph ? null : r.m,
    v: r.v ?? DASH,
    title: r.tip ? `${r.label} — ${r.line}. ${r.tip}` : `${r.label} — ${r.line}`,
    rollable: Boolean(r.rollable),
  }));
  const leftPads = Math.max(0, LEFT_CELLS - 2 - rollCells.length);

  /* ---- right rail ----------------------------------------------------- */
  const rightCells = [];
  if (!simple) {
    // A torch stack is never worn — its equip cell readies one torch into the
    // hand — so it is offered before the split a wearable stack gets.
    if (snap.readiable) {
      rightCells.push({ key: "equip", m: "EQP", v: DASH, on: false, title: "readyHint" });
    } else if (snap.wearable) {
      // A split is offered only where `canSplit` says one can act; a stack core
      // equips (a weapon, armour) takes the equip cell, whose press divides one
      // off at the equip write.
      if (snap.split) {
        // A split row holds one unit, or one stated bundle's units (a quiver's arrows).
        rightCells.push({ key: "restack", m: snap.slotShort ?? "EQP", v: String(snap.qty ?? 1), on: true, title: "restackHint" });
      } else if (isStack && snap.canSplit) {
        rightCells.push({ key: "split", m: "EQP", v: DASH, on: false, title: "splitHint" });
      } else {
        rightCells.push({ key: "equip", m: "EQP", v: snap.worn ? snap.slotShort ?? "On" : DASH, on: Boolean(snap.worn), title: "equipHint" });
      }
    }
    if (snap.favorite !== null && snap.favorite !== undefined) {
      rightCells.push({ key: "favorite", m: "PIN", v: snap.favorite ? "Yes" : DASH, on: Boolean(snap.favorite), title: "favoriteHint" });
    }
    if (container?.holds) {
      const ratio = fillRatio(container);
      rightCells.push({ key: "capacity", m: "CAP", v: container.capacityStated ? pctLabel(ratio) : stoneLabel(container.load6), on: false, pct: pctLabel(ratio), title: "capacityHint" });
    }
    if (container?.locked) {
      rightCells.push({ key: "lock", m: "LOCK", icon: "icons/svg/padlock.svg", v: container.lockMod ? (container.lockMod > 0 ? `+${container.lockMod}` : `−${Math.abs(container.lockMod)}`) : DASH, on: true, title: "lockHint" });
    }
  }
  const rightPads = Math.max(0, RIGHT_CELLS - rightCells.length);

  /* ---- editor rail ---------------------------------------------------- */
  // Source names the document the item was made from, which is its true item
  // while the item is disguised or its magic is unknown to this seat, so a
  // concealable cell is the Judge's until the item shows what it is. Every
  // other cell follows the owner's permission, which draws the rail at all.
  const editorCells = EDITOR_CELLS.filter((c) => (!c.worldOnly || !snap.embedded) && (!c.concealable || gm || !concealed)).map((c) => {
    const on = c.key === "edit" && editing;
    // The pencil's caption changes with its state; every other cell is named
    // by its key.
    return { key: c.key, action: c.action ?? c.key, icon: c.icon, on, title: on ? "editDone" : c.key };
  });

  /* ---- tabs ------------------------------------------------------------ */
  // Harm shows on the tab that states it, whichever tab is open.
  const harmTab = bandState && (tabDefs.some((t) => t.key === "durability") ? "durability" : "details");
  const tabs = tabDefs.map((t) => ({ key: t.key, count: t.count, active: t.key === activeTab, careful: t.key === harmTab, construction: CONSTRUCTION_PAGES.includes(t.key) }));

  /* ---- aura ------------------------------------------------------------ */
  const aura = magic.is && magic.aura && showAura ? magic.aura : null;

  /* ---- named pips ---------------------------------------------------- */
  const namedView = named
    ? {
        ...named,
        pips: Array.from({ length: named.total }, (_, i) => ({ lit: i < named.unlocked })),
      }
    : null;

  /* ---- contents ------------------------------------------------------- */
  const contentsView = container
    ? {
        ...container,
        capLine: container.capacityStated ? `${stoneLabel(container.load6)} of ${stoneLabel(container.cap6)}` : stoneLabel(container.load6),
        capPct: pctLabel(fillRatio(container)),
        over: container.capacityStated && container.load6 > container.cap6,
        acceptsAny: !container.accepts?.length,
        contents: (container.contents ?? []).map((c) => ({ ...c, initial: initialOf(c.name), wt: stoneLabel(c.weight6) })),
      }
    : null;

  return {
    gm,
    editable,
    editing,
    previewAsPlayer: Boolean(viewer.previewAsPlayer),
    simple,
    tabs,
    activeTab,
    band: {
      name: maskedForJudge ? dis.trueName : snap.name,
      nameMasked: maskedForJudge,
      qty,
      // The stack's own count: splitting one out already decremented it, and
      // the split item is a separate document with a count of one.
      qtyShown: isStack && !masked ? qty : null,
      condition: bandState,
      value: value.text,
      valueReason: value.reason,
      valueTip: value.tip,
      valueUnknown: value.reason === "unknown",
      // The curse tag, null where nothing is shown. `tip` is the lang key under
      // `itemSheet.curse` its tooltip reads: `told` once the players know,
      // `secret` while only a Judge does.
      curse: showCurse ? { known: magic.curseKnown === true, tip: magic.curseKnown === true ? "told" : "secret" } : null,
      // Editable only where the badge reads the plain value.
      valueEditable: value.reason === "value",
      // Weight of one unit, or one bundle where the item declares a bundle
      // size (see docs/equipment/DECISIONS.md, "A stated weight may cover a
      // bundle (2026-08-31)"); `carried` is what the whole stack costs.
      weight: stoneLabel(snap.weight6),
      weight6: snap.weight6,
      per: snap.per ?? 1,
      bundled: (snap.per ?? 1) > 1,
      carried: stoneLabel(snap.carried6 ?? snap.weight6),
      carriedDiffers: (snap.carried6 ?? snap.weight6) !== snap.weight6,
      // Currency reads the other way round: how many make a stone.
      coin: coin
        ? { perStone: countLabel(coin.perStone), weighs: (snap.carried6 ?? 0) > 0 }
        : null,
      masked: maskedForJudge,
      striped: maskedForJudge,
      // The mask button: a Judge who may edit the item, lit while it is disguised.
      maskOffered: gm && editable,
      maskOn: Boolean(dis.active),
    },
    art: {
      img: snap.img,
      initial: initialOf(snap.name),
      aura,
      struck: Boolean(snap.condition?.destroyed),
      more: overflow > 0 ? `+${overflow}` : null,
    },
    rails: {
      type: typeCell,
      slot: slotCell,
      rolls: rollCells,
      leftPads: Array.from({ length: leftPads }),
      right: rightCells,
      rightPads: Array.from({ length: rightPads }),
      editor: editorCells,
    },
    description: snap.description,
    descriptionSource: snap.descriptionSource,
    tags,
    rolls: {
      groups: groups.map((g) => ({
        ...g,
        rows: g.rows.map((r) => ({ ...r, pinned: pins.includes(r.id) })),
      })),
      empty: flat.length === 0,
    },
    chart: chart ? { ...chart, pctLabel: pctLabel(chart.pct) } : null,
    durability:
      dur || impl
        ? {
            // An item with an implement set and no condition facts is `bare`: the tab shows the set alone.
            ...(dur ?? { bare: true }),
            conditionLabel: dur?.labels?.length ? dur.labels.join("; ") : null,
            acLine: dur && dur.acNow !== null && dur.acNow !== undefined ? { now: dur.acNow, full: dur.acFull, tip: dur.acTip ?? "" } : null,
            lock: dur && (container?.holds || container?.locked || container?.lockMod) ? container : null,
            // A Judge's armed sheet only (Mark destroyed follows ownership), and
            // only while item loss has taken armour class: the count it would give back.
            restoreLoss: dur && gm && editing && Number(dur.itemLossAc) > 0 ? { n: dur.itemLossAc } : null,
            // `writable` is the seat's ceremony predicate (`mayWriteCeremony`), read by the sheet.
            implement: impl ? { ...impl, writable: ceremonyWritable } : null,
          }
        : null,
    effects: {
      own: ownEffects,
      inherited,
      hiddenByIdentification: hideMagic && !undetected && (snap.effects?.own?.length ?? 0) > 0,
      named: namedView,
      // A Judge may name ordinary arms or armour while the overlay is on.
      namedOffered: gm && !named && Boolean(snap.namedOffered),
    },
    contents: contentsView,
    spellbook: spellbook
      ? {
          ...spellbook,
          // With no capacity imported there is no verdict and no bar, only the
          // pages used.
          hasCap: spellbook.pagesCap != null,
          over: spellbook.pagesCap != null && spellbook.pagesUsed > spellbook.pagesCap,
          pct: pctLabel(spellbook.pagesCap ? spellbook.pagesUsed / spellbook.pagesCap : 0),
        }
      : null,
    appearance: gm
      ? {
          magic: magic.is,
          aura: magic.aura ?? "",
          know,
          // The Judge's mark; an absent key counts as detected.
          detected: magic.detected !== false,
          // The Judge's curse marks; both absent counts as not cursed, not told.
          cursed: magic.cursed === true,
          curseKnown: magic.curseKnown === true,
          steps: KNOW_STEPS.map((s) => ({ ...s, on: s.n === know })),
          disguisable: Boolean(dis.enabled),
          disguised: Boolean(dis.active),
          mask: dis.active ? { name: dis.apparentName, initial: initialOf(dis.apparentName), description: dis.apparentDescription, img: dis.apparentImg } : null,
          // The typed fields: the fields a disguise masks that this type has.
          // A blank one leaves the true figure showing, which is its placeholder.
          fields: [
            { key: "name", type: "text", step: null },
            { key: "cost", type: "number", step: "any" },
            ...(snap.type === ITEM_TYPE.weapon ? [{ key: "damage", type: "text", step: null }] : []),
            ...(snap.type === ITEM_TYPE.armor ? [{ key: "ac", type: "number", step: "1" }] : []),
          ].map((f) => ({ ...f, value: dis.typed?.[f.key] ?? "", placeholder: String(dis.truth?.[f.key] ?? "") })),
          // The picture a player sees: the dropped item's, the one picked, or the item's own.
          art: dis.apparentImg ?? snap.img,
        }
      : null,
    details: {
      price: priceView(price, { costMasked: hideMagic || masked, figure: hideMagic ? price?.apparent ?? null : fullCost }),
      valueMode: snap.valueMode ?? "priced",
      // Currency is never appraised, so it is offered no mode to be put in.
      valueModes: coin ? [] : VALUE_MODES.map((k) => ({ key: k, on: (snap.valueMode ?? "priced") === k })),
      variations,
      displayName: /** @type {unknown} */ (snap.displayName) ?? null,
      // Drawn on every held item the seat owns, the pencil off included, so its presence says nothing of what is concealed.
      examine: editable && snap.examine?.held ? examineView(snap.examine.options) : null,
      holds: Boolean(container?.holds),
      holdsDeclared: Boolean(container?.declared),
      capacityStone: container?.capacityStone ?? null,
      capacityTip: container?.capacityTip ?? "",
      accepts: container?.accepts ?? [],
      acceptChips: (snap.acceptKinds ?? []).map((k) => ({ key: k, on: (container?.accepts ?? []).includes(k) })),
      refusal: container?.refusal ?? "",
      provision: snap.provision?.offered ? snap.provision : null,
      poison,
      strike,
      charges: charges ? { ...charges, tip: gm && magic.is ? charges.judgeTip : charges.tip } : null,
      weather: snap.weather?.offered ? snap.weather : null,
      disguisable: Boolean(dis.enabled),
      luck: snap.luck === true,
      identifyOffered: !gm && magic.is && !undetected && know < 3 && editable,
    },
    record: snap.record ?? null,
    masked,
    hideMagic,
  };
}
