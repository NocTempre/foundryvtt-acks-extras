/* global game */
/**
 * The party sheet's frame, decided offline: which parts and tabs a seat gets,
 * what the band's bar reads, every rail cell with its reading and its press,
 * the reading column's overline and chips, the Key legend, and each tab's head.
 * Pure over the formation view (`buildFormationView`) and the few readings the
 * sheet passes in (the members' hit points, the clock, the sheet's own state),
 * so it runs without a window; party-actor.mjs binds it to the window.
 *
 * On the Judge's seat the rails are the same in every mode: the same cells, in
 * the same order, pressing the same way. A mode changes what a figure reads,
 * never which cells there are. A seat's press follows what it owns of what the
 * press writes: a save, a ration, a check or the delve's and the city's pace
 * reaches the members the seat owns (and the mode head's pills follow the same
 * ownership), Deal XP the party only where the seat owns every participant, the description
 * and the image the party actor the seat owns. A press the seat cannot make is
 * left out of its rail, or is a reading with no action where the figure is
 * still shown. A Judge's secret (the encounter throw, a journey's hour search,
 * the lost compass) stays the Judge's.
 *
 * The seat is one object, computed by party-actor.mjs from Foundry's own
 * permission tests, so this file reads no `game` permission:
 * `{isGM, ownsMember, ownsEveryMember, ownsParty, canBrowse}`.
 */
import { SAVE_ICONS } from "../character-sheet/constants.mjs";
import { saveKindOf } from "../lib/actor-compat.mjs";
import { makeLoc, tenths } from "../lib/util.mjs";
import { lightCite } from "../lib/light.mjs";
import { timeUnitCite, turnSeconds } from "../lib/time-unit.mjs";

const LANG_PREFIX = "ACKS-FORMATION.frame";
const loc = makeLoc(LANG_PREFIX);
const DASH = "—";

/** The mode tab's template, by travel mode. The part id is `mode` in all of them. */
export const MODE_TEMPLATES = Object.freeze({
  delve: "formation-tab-dungeon.hbs",
  journey: "formation-tab-wilderness.hbs",
  settlement: "formation-tab-city.hbs",
  sea: "formation-tab-sea.hbs",
});

/**
 * Which mode tab a party gets: its travel mode's, or the At sea tab on a
 * journey made aboard a vessel. What else a journey reads stays the journey's.
 * @param {unknown} mode
 * @param {boolean} atSea
 * @returns {string}
 */
export const modeTabOf = (mode, atSea) => (mode === "journey" && atSea ? "sea" : String(mode));

/**
 * The pages a mode has beside its first, one subject to a page, by the key
 * `modeTabOf` answers with.
 * @type {Readonly<Record<string, readonly string[]>>}
 */
export const MODE_PAGES = Object.freeze({
  delve: Object.freeze(["plan", "crossing", "stores", "night", "base"]),
  journey: Object.freeze(["day", "movement", "stores", "night", "base", "country", "points", "forage", "sky"]),
  settlement: Object.freeze(["streets", "base"]),
  sea: Object.freeze(["day", "course", "stores", "night", "base", "waters", "wind", "forage", "sky"]),
});

/** Every page that belongs to a mode, each once. */
const MODE_PAGE_IDS = Object.freeze(["plan", "crossing", "day", "movement", "course", "stores", "streets", "night", "base", "country", "points", "waters", "wind", "forage", "sky"]);

/** The Judge's pages of a journey. */
const JOURNEY_JUDGE_IDS = Object.freeze(["where", "astray", "navigation", "shown", "hand"]);

/** Every page that is a GM seat's only; `judge` stands in every mode. */
const JUDGE_IDS = Object.freeze([...JOURNEY_JUDGE_IDS, "judge"]);

/**
 * Every tab the frame can show, in row order; the Judge's are a GM seat's only and
 * `camp` is there only while a camp stands (`campTabStands`), and a journey's
 * `night` only while none does.
 */
export const TAB_IDS = Object.freeze(["mode", ...MODE_PAGE_IDS, "camp", "sightings", "order", "skills", "standing", "kit", ...JUDGE_IDS]);

/**
 * What a seat's tab row is chosen by. `without` names the mode's pages that
 * have nothing to show this seat now.
 * @typedef {{mode: string, isGM: boolean, atSea?: boolean, camp?: boolean, sightings?: number, without?: readonly string[]}} FrameSeat
 */

/**
 * The tab ids a seat has, in row order.
 * @param {FrameSeat} seat
 * @returns {string[]}
 */
function seatTabIds({ mode, isGM, atSea = false, camp = false, without = [] }) {
  const pages = new Set(MODE_PAGES[modeTabOf(modeOf(mode), atSea)]?.filter((id) => !without.includes(id)));
  return TAB_IDS.filter((id) => (isGM || !JUDGE_IDS.includes(id)) && (modeOf(mode) === "journey" || !JOURNEY_JUDGE_IDS.includes(id)) && (id !== "camp" || camp) && (id !== "night" || !camp) && (!MODE_PAGE_IDS.includes(id) || pages.has(id)));
}

/**
 * The mode tab's label and its head glyph, by travel mode.
 * @type {Readonly<Record<string, {label: string, icon: string}>>}
 */
const MODE_TAB = Object.freeze({
  delve: { label: "ACKS-FORMATION.tab.dungeon", icon: "fa-solid fa-dungeon" },
  journey: { label: "ACKS-FORMATION.tab.wilderness", icon: "fa-solid fa-mountain-sun" },
  settlement: { label: "ACKS-FORMATION.tab.city", icon: "fa-solid fa-city" },
  sea: { label: "ACKS-FORMATION.tab.sea", icon: "fa-solid fa-sailboat" },
});

/**
 * The order tab's label by travel mode: the same roster, named for where it walks.
 * @type {Readonly<Record<string, string>>}
 */
const ORDER_TAB = Object.freeze({
  delve: "ACKS-FORMATION.tab.order",
  journey: "ACKS-FORMATION.tab.train",
  settlement: "ACKS-FORMATION.tab.company",
});

/** A travel mode the frame knows, falling back to the delve's for anything else. */
const modeOf = (mode) => (mode in MODE_TEMPLATES ? mode : "delve");

/** The day being walked: the count of finished days plus one, the number its log row will carry. */
const dayOf = (strip) => (Number(strip?.dayCount) || 0) + 1;

const percent = (n, of) => (of > 0 ? Math.max(0, Math.min(100, Math.round((n / of) * 100))) : 0);

/**
 * The parts a seat renders, in order. With no formation the sheet is the band
 * and the empty-state frame; a player's list never names a Judge's page, so nothing
 * Judge-only is ever rendered into a player's DOM.
 * @param {FrameSeat & {hasFormation: boolean}} seat
 * @returns {string[]}
 */
export function framePartIds({ hasFormation, ...seat }) {
  return hasFormation ? ["band", "frame", "tabs", ...seatTabIds(seat)] : ["band", "frame"];
}

/**
 * The tab row for a mode and a seat: `{id, label, icon?, cssClass?}` in order.
 * The mode tab reads Dungeon, Wilderness, City or At sea and the order tab Order, Train
 * or Company; the Camp tab stands while `camp` is true; the Judge's are
 * dashed (`is-judge`) and a GM seat's only. The Sightings tab carries `count`,
 * the entries the seat's feed draws, where there are any.
 * @param {FrameSeat} seat
 * @returns {Array<{id: string, label: string, count?: number, icon?: string, cssClass?: string}>}
 */
export function frameTabs(seat) {
  const m = /** @type {string} */ (modeOf(seat.mode));
  /** @type {Record<string, string>} */
  const named = { mode: MODE_TAB[modeTabOf(m, seat.atSea ?? false)]?.label ?? "", order: ORDER_TAB[m] ?? "" };
  const count = seat.sightings ?? 0;
  return seatTabIds(seat).map((id) => ({
    id,
    label: game.i18n.localize(named[id] ?? `ACKS-FORMATION.tab.${id}`),
    ...(id === "sightings" && count > 0 ? { count } : {}),
    ...(JUDGE_IDS.includes(id) ? { icon: "fa-solid fa-gavel", cssClass: "is-judge" } : {}),
  }));
}

/**
 * The band's bar, a reading: on a journey the hours walked of the day's budget,
 * gold once the day is spent; in the delve and the city the turns since the
 * last rest of the rest interval, red while the party is winded. A rest
 * interval that was never imported leaves the count with no ceiling and the
 * bar unfilled, and its tooltip carries the page reference alone. A delve
 * whose world does not require rests has no reading to give, and the band
 * shows no bar. The title is assembled at render, for `data-tooltip-text`.
 * @returns {{label: string, title: string, pct: number, full: boolean, bad: boolean}|null}
 */
export function bandBar(strip) {
  if (strip?.isJourney) {
    const hours = Number(strip.walked?.hours) || 0;
    const budget = Number(strip.budget?.hours) || 0;
    return {
      label: loc("bar.journey", { day: dayOf(strip), hours, budget }),
      title: loc("bar.journeyTitle"),
      pct: percent(hours, budget),
      full: Boolean(strip.spent),
      bad: false,
    };
  }
  if (strip?.delve?.restOn === false) return null;
  const since = Number(strip?.delve?.sinceRest) || 0;
  const max = Number(strip?.delve?.restMax) || 0;
  return {
    label: max > 0 ? loc("bar.rest", { since, max }) : loc("bar.restUnpriced", { since }),
    title: strip?.delve?.tips?.rest ?? "",
    pct: percent(since, max),
    full: false,
    bad: Boolean(strip?.delve?.winded),
  };
}

/**
 * How many members are hurt: those whose hit points are below a known maximum.
 * A member with no hit points to read, or no maximum, is not counted.
 * @param {Array<{value: number, max: number|null}|null>} hitPoints  `memberHp` per real member
 * @returns {number}
 */
export function hurtCount(hitPoints) {
  return (hitPoints ?? []).filter((hp) => typeof hp?.value === "number" && Number(hp.max) > 0 && hp.value < hp.max).length;
}

/**
 * One rail cell. Its name and reading make the title, which is also the cell's
 * accessible name; a press, where this seat has one, is named after them.
 * `parts` is where the figure came from, and the title with the parts after it
 * is `tip`, the tooltip text assembled at render. `keyLabel` is the cell's line
 * in the Key.
 */
function railCell({ name, reading, press = null, parts = "", ...cell }) {
  const said = loc("cell", { name, reading });
  const pressed = cell.action && press;
  const title = pressed ? loc("press", { label: said, press }) : said;
  return {
    cls: "",
    sub: null,
    ...cell,
    title,
    tip: parts ? loc("cellParts", { label: title, parts }) : title,
    keyLabel: pressed ? loc("press", { label: name, press }) : name,
  };
}

/** The heads' parts: the bodies the order counts over the places it lays out, a stack counting the bodies it holds. */
const headsParts = (view, headcount) => loc("tip.heads", { heads: headcount, rows: (view.members ?? []).filter((m) => !m.blank).length });

/**
 * The Mouths cell's parts: the members that eat, a stack with the bodies it
 * holds, then who is not counted (the dead, a vehicle, an empty stack).
 * @param {{total: number, rows: Array<{name: string, bodies: number, stack: boolean}>}} mouths  `strip.supplies.mouths`
 */
function mouthsParts({ total, rows }) {
  const eating = rows.filter((r) => r.bodies > 0)
    .map((r) => (r.stack ? loc("figure.mouthsStack", { name: r.name, n: r.bodies }) : loc("figure.mouthsPart", { name: r.name })));
  const out = rows.filter((r) => r.bodies === 0 && r.name).map((r) => r.name);
  const tip = loc("figure.mouthsTip", { total, parts: eating.join(", ") });
  return out.length ? `${tip}\n${loc("figure.mouthsOut", { names: out.join(", ") })}` : tip;
}

/** A press carried where `can` holds; a seat that cannot make it keeps the cell's reading alone. */
const pressIf = (can, action, press) => (can ? { action, press } : {});

/**
 * The Concentration cell, on the rail only while a member holds a spell: how many hold one, and who holds what.
 * @param {ReturnType<typeof import("./held-spells.mjs").heldView> | undefined} held
 */
function heldCell(held) {
  if (!held?.count) return [];
  return [railCell({
    key: "held",
    icon: "fa-solid fa-star-shooting acks-extras-gi--star-swirl",
    name: loc("figure.held"),
    reading: held.lines.join("; "),
    sub: String(held.count),
    cls: held.risk ? "is-magic is-warn" : "is-magic",
    parts: held.risk ? held.warnings.join("\n") : loc("tip.held"),
    action: "goTab",
    tab: "order",
    press: loc("presses.roster"),
  })];
}

/** The figures rail: hit points, supplies, mouths, pace and light, on every seat, and what is held by concentration. */
function figureCells(view, { seat, headcount, hitPoints, clockTime }) {
  const strip = view.strip ?? {};
  const mode = modeOf(strip.mode);

  const hurt = hurtCount(hitPoints);
  const hp = railCell({
    key: "hp",
    icon: "fa-solid fa-heart",
    name: loc("figure.hp"),
    reading: hurt ? loc("figure.hurt", { n: hurt }) : loc("figure.noneHurt"),
    sub: hurt ? loc("figure.hurt", { n: hurt }) : DASH,
    cls: hurt ? "is-bad" : "",
    parts: loc("tip.hp", { hurt, n: (hitPoints ?? []).filter((h) => typeof h?.value === "number" && Number(h.max) > 0).length }),
    ...pressIf(seat.ownsMember, "adjustHp", loc(seat.isGM ? "presses.hp" : "presses.hpOwned")),
  });

  const stock = strip.supplies ?? {};
  const supplies = railCell({
    key: "supplies",
    icon: "fa-solid fa-drumstick-bite",
    name: loc("figure.supplies"),
    reading: stock.known ? loc("figure.suppliesReading", { food: stock.foodDays, water: stock.waterDays ?? DASH }) : loc("figure.unknown"),
    sub: stock.known ? loc("figure.days", { n: stock.foodDays }) : DASH,
    cls: stock.short ? "is-bad" : "",
    parts: stock.tip ?? "",
    ...pressIf(seat.ownsMember, "consumeRations", loc(seat.isGM ? "presses.ration" : "presses.rationOwned")),
  });

  // Who eats is `mouthsOf`, the count the Supplies figure divides by; the heads chip and the Order head keep the muster.
  const eaters = stock.mouths ?? null;
  const mouths = railCell({
    key: "mouths",
    icon: "fa-solid fa-users",
    name: loc("figure.mouths"),
    reading: String(eaters?.total ?? headcount),
    sub: String(eaters?.total ?? headcount),
    parts: eaters ? mouthsParts(eaters) : headsParts(view, headcount),
    action: "goTab",
    tab: "order",
    press: loc("presses.roster"),
  });

  let pace;
  if (mode === "settlement") {
    const city = strip.settlement ?? {};
    const priced = !city.blocksUnpriced && city.rateBlocks != null;
    pace = railCell({
      key: "pace",
      icon: "fa-solid fa-person-walking",
      name: loc("figure.pace"),
      reading: priced ? loc("figure.blocksReading", { n: city.rateBlocks }) : loc("figure.unknown"),
      sub: priced ? loc("figure.blocksSub", { n: city.rateBlocks }) : DASH,
      cls: view.hurried ? "is-warn" : "",
      ...pressIf(seat.ownsMember, "togglePace", loc("presses.pace")),
    });
  } else {
    const feet = view.hurried ? view.effSpeed : view.speed;
    const journey = mode === "journey";
    pace = railCell({
      key: "pace",
      icon: "fa-solid fa-person-walking",
      name: loc("figure.pace"),
      reading: journey && strip.speed?.partsLine ? strip.speed.partsLine : loc("figure.feetReading", { n: feet ?? 0 }),
      sub: `${feet ?? 0}'`,
      cls: view.hurried ? "is-warn" : "",
      parts: mode === "delve" ? strip.delve?.tips?.speed ?? "" : "",
      ...(journey
        ? { action: "goTab", tab: strip.atSea ? "course" : "movement", press: loc("presses.movement") }
        : pressIf(seat.ownsMember, "togglePace", loc("presses.pace"))),
    });
  }

  const light = railCell({ key: "light", icon: "fa-solid fa-fire-flame-curved", name: loc("figure.light"), ...lightReading(view, { mode, clockTime }), action: "goTab", tab: "kit", press: loc("presses.kit") });

  return [hp, supplies, mouths, pace, light, ...heldCell(view.held)];
}

/**
 * What the light cell reads by mode: on a journey the hours to the next dusk
 * or dawn; in the delve the fewest turns left among the lights burning, or,
 * with no flame lit, the state a member's shining magic light reads; in the
 * city the hour line the board follows.
 */
function lightReading(view, { mode, clockTime }) {
  const strip = view.strip ?? {};
  if (mode === "journey") {
    const clock = strip.clock ?? {};
    if (clock.hoursToDusk != null) {
      return { reading: game.i18n.format("ACKS-FORMATION.strip.toDusk", { hours: clock.hoursToDusk }), sub: loc("figure.hoursSub", { n: clock.hoursToDusk }) };
    }
    if (clock.hoursToDawn != null) {
      return { reading: game.i18n.format("ACKS-FORMATION.strip.toDawn", { hours: clock.hoursToDawn }), sub: loc("figure.hoursSub", { n: clock.hoursToDawn }) };
    }
    return { reading: clock.time || loc("figure.noClock"), sub: clock.time || DASH };
  }
  if (mode === "delve") {
    // The light table's page where imported, else the page that prints it, on a world with nothing imported.
    const cite = lightCite() ?? loc("tip.refLight");
    const left = (view.lights ?? []).filter((l) => l.lit).map((l) => Number(l.remaining)).filter(Number.isFinite);
    if (!left.length) {
      // A magic light has no turns to count down: with one shining and no flame lit, the cell names its state, whether or not its reach is set.
      const shining = (view.magicLights ?? []).find((row) => row.shining);
      if (shining) {
        const what = loc("tip.lightShining", { badge: shining.badge ?? DASH });
        return { reading: shining.badge ?? DASH, sub: shining.badge ?? DASH, parts: shining.cite ? `${what} (${shining.cite})` : what };
      }
      return { reading: loc("figure.noLight"), sub: DASH, parts: cite };
    }
    const n = Math.min(...left);
    return { reading: loc("figure.turnsReading", { n }), sub: loc("figure.turnsSub", { n }), parts: loc("tip.lightBurning", { lit: left.length, turns: n, cite }) };
  }
  const line = strip.settlement?.clockLine || clockTime;
  return { reading: line || loc("figure.noClock"), sub: clockTime || DASH };
}

/**
 * A control's tooltip with the line that says a right click opens its throw's override board.
 * @param {string} title
 * @returns {string}
 */
const withBoard = (title) => `${title} · ${game.i18n.localize("ACKS-LIB.throwDialog.boardTip")}`;

/**
 * The saves rail, a seat that owns a member: one cell per save, then the Magical
 * toggle they read. A press rolls for the members the seat owns, so a seat that
 * is not the Judge's says so in the cell's tooltip.
 */
function saveCells(view, { seat, magical }) {
  if (!seat.ownsMember) return [];
  const saves = (view.saves ?? []).map((save) => {
    const title = /** @type {string} */ (seat.isGM ? save.tooltip : game.i18n.format("ACKS-FORMATION.app.saveTooltipOwned", { save: save.label }));
    return {
      key: `save-${save.key}`,
      action: "partySave",
      save: save.key,
      icon: SAVE_ICONS[saveKindOf(save.key)] ?? "fa-solid fa-shield-halved",
      short: loc(`saveShort.${save.key}`),
      title,
      tip: withBoard(title),
      keyLabel: save.label,
      cls: "",
    };
  });
  const state = magical ? loc("magical.on") : loc("magical.off");
  saves.push({
    key: "magical",
    action: "toggleMagical",
    icon: "fa-solid fa-wand-sparkles",
    short: loc("saveShort.magical"),
    title: loc("magical.title", { state }),
    keyLabel: loc("magical.name"),
    toggle: true,
    on: Boolean(magical),
    cls: magical ? "is-on" : "",
  });
  return saves;
}

/**
 * The quick tools: the encounter throw, the way to the Skills tab, a search, the pause
 * and the experience, each drawn where the seat can press it and left out
 * where it cannot (a dead cell is never drawn). The Judge's seat has all five
 * in every mode, and the throw and the search press the mode's own action. The
 * throw, a journey's hour search and the pause are the Judge's; the checks and
 * the delve's and the city's methodical search follow the members the seat
 * owns; the experience follows owning every participant.
 */
function toolCells(view, { seat }) {
  const journey = modeOf(view.strip?.mode) === "journey";
  const paused = Boolean(view.strip?.paused);
  const tools = [
    seat.isGM && { key: "encounter", action: journey ? "travelEncounterThrow" : "encounterNow", icon: "fa-solid fa-dice-d6", title: journey ? loc("tool.encounterJourney") : loc("tool.encounter"), tip: withBoard(journey ? loc("tool.encounterJourney") : loc("tool.encounter")) },
    seat.ownsMember && { key: "checks", action: "goTab", tab: "skills", icon: "fa-solid fa-ear-listen", title: loc("tool.checks") },
    journey
      ? seat.isGM && { key: "search", action: "searchHour", icon: "fa-solid fa-magnifying-glass", title: loc("tool.searchHour"), tip: withBoard(loc("tool.searchHour")) }
      : seat.ownsMember && { key: "search", action: "partyCheck", check: "searchMethodical", icon: "fa-solid fa-magnifying-glass", title: loc("tool.searchTurn"), tip: withBoard(loc("tool.searchTurn")) },
    seat.isGM && { key: "pause", action: "togglePause", icon: paused ? "fa-solid fa-play" : "fa-solid fa-pause", title: paused ? loc("tool.resume") : loc("tool.pause"), toggle: true, on: paused, cls: paused ? "is-on" : "" },
    seat.ownsEveryMember && { key: "xp", action: "dealXp", icon: "fa-solid fa-star", title: loc("tool.xp") },
  ];
  return tools.filter(Boolean).map((t) => ({ cls: "", ...t, keyLabel: t.title }));
}

/**
 * The sheet tools, then the Key, which every seat has. The image is its owner's
 * who may browse files (the picker refuses a seat that may not), and the
 * ownership window and the tweaks are the Judge's.
 */
function sheetCells({ seat, keyOpen }) {
  const tools = [
    seat.ownsParty && seat.canBrowse && { key: "image", action: "editPartyImage", icon: "fa-solid fa-image", title: loc("sheet.image") },
    seat.isGM && { key: "ownership", action: "configureOwnership", icon: "fa-solid fa-user-lock", title: loc("sheet.ownership") },
    seat.isGM && { key: "tweaks", action: "tweaks", icon: "fa-solid fa-sliders", title: loc("sheet.tweaks") },
  ].filter(Boolean);
  tools.push({ key: "key", action: "toggleKey", icon: "fa-solid fa-circle-question", title: loc("sheet.key"), toggle: true, on: Boolean(keyOpen), cls: keyOpen ? "is-on" : "" });
  return tools.map((t) => ({ cls: "", ...t, keyLabel: t.title }));
}

/**
 * The reading column: an overline of what the view knows (the mode, the day
 * and hex on a journey, the clock, the season), then the chips — the
 * territory and what the party follows on a journey, the heads, the pause,
 * and on a GM seat the lost compass. A journey whose party is shown nothing of
 * where it stands (`travel.blank`) names no hex and wears no country chip.
 */
function readingOf(view, { seat, headcount, clockTime }) {
  const strip = view.strip ?? {};
  const travel = view.travel ?? {};
  const journey = modeOf(strip.mode) === "journey";
  const selected = (options) => (options ?? []).find((o) => o.selected) ?? null;
  const pieces = [
    { text: strip.modeLabel, from: "mode" },
    { text: journey ? game.i18n.format("ACKS-FORMATION.travel.dayN", { n: dayOf(strip) }) : null, from: "day" },
    { text: journey && strip.hex?.label ? loc("overline.hex", { hex: strip.hex.label }) : null, from: "hex" },
    { text: (journey ? strip.clock?.time : "") || clockTime || null, from: "clock" },
    { text: journey ? travel.weather?.seasonName : null, from: "season" },
  ].filter((p) => p.text);
  const overline = pieces.map((p) => p.text).join(" · ");
  const overlineTip = pieces.map((p) => loc("overline.tip", { text: p.text, from: loc(`overline.from.${p.from}`) })).join(" · ");

  const chips = [];
  if (journey && !travel.blank) {
    const territory = selected(travel.territories);
    if (territory) chips.push({ key: "territory", label: territory.label });
    const following = selected(travel.followingOptions);
    if (following && following.value !== "none") chips.push({ key: "following", label: following.label });
  }
  chips.push({ key: "heads", label: loc("chip.heads", { n: headcount }), title: headsParts(view, headcount) });
  if (strip.paused) chips.push({ key: "paused", label: loc("chip.paused"), cls: "is-gold" });
  if (seat.isGM && journey && travel.lost?.active) {
    chips.push({ key: "astray", label: loc("chip.astray"), icon: "fa-solid fa-compass", cls: "is-judge", title: game.i18n.localize("ACKS-FORMATION.travel.lostHint") });
  }
  return { overline, overlineTip, chips };
}

/** The Key: every rail glyph with its name, grouped as the rails are; a group is drawn when its rail has cells. */
function keyLegend(rails) {
  const rows = (cells) => cells.map((c) => ({ icon: c.icon, short: c.short ?? null, label: c.keyLabel }));
  const groups = [
    rails.saves.length ? { key: "saves", title: loc("key.saves"), rows: rows(rails.saves) } : null,
    { key: "figures", title: loc("key.figures"), rows: rows(rails.figures) },
    rails.tools.length ? { key: "tools", title: loc("key.tools"), rows: rows(rails.tools) } : null,
    { key: "sheet", title: loc("key.sheet"), rows: rows(rails.sheet) },
  ].filter(Boolean);
  return { title: loc("key.title"), sub: loc("key.sub"), groups, foot: loc("key.foot") };
}

/** The episode state on the Judge's tools page's head: its line, and whether an episode is open. */
function judgeState(travel) {
  const lost = travel?.lost;
  if (lost?.active) return { state: game.i18n.format("ACKS-FORMATION.lost.astraySince", { days: lost.days, hexes: lost.fakedHexes }), open: true };
  if (lost?.aware) return { state: game.i18n.format("ACKS-FORMATION.lost.awareSince", { days: lost.days }), open: true };
  return { state: loc("judge.closed"), open: false };
}

/**
 * Each tab's head: a glyph, a title that reads the tab's state, and a line
 * under it. The mode and order heads also carry `tip`, the title's tooltip
 * built from the figures the title prints, and the mode head `asks`, the line that says a clock press
 * goes to the Judge, on a delve or city head whose seat owns a member and is
 * not the Judge's.
 */
function headsOf(view, { headcount, seat = {} }) {
  const strip = view.strip ?? {};
  const mode = modeOf(strip.mode);
  const turns = strip.delve?.turns ?? 0;
  const elapsed = strip.delve?.elapsed ?? "";
  const day = dayOf(strip);
  const asks = !seat.isGM && seat.ownsMember ? loc("head.asks") : "";
  const modeHead = {
    journey: { title: loc("head.journey", { day }), sub: loc("head.journeySub"), tip: loc("head.journeyTip", { day }) },
    delve: {
      title: loc("head.delve", { turns, elapsed }),
      sub: loc("head.delveSub"),
      // The elapsed time is the turns at the turn's length, which `formatTurns` reads from lib's time unit.
      tip: loc("head.delveTip", { turns, elapsed, length: tenths(turnSeconds() / 60), cite: timeUnitCite() }),
      asks,
    },
    settlement: { title: loc("head.city", { turns }), sub: loc("head.citySub"), tip: loc("head.cityTip", { turns }), asks },
  }[mode];
  const sea = /** @type {{sub: string}|null|undefined} */ (view.travel?.sea);
  return {
    mode: { icon: MODE_TAB[modeTabOf(mode, Boolean(sea))]?.icon, ...modeHead, ...(sea ? { title: game.i18n.localize("ACKS-FORMATION.tab.sea"), sub: sea.sub } : {}) },
    order: { icon: "fa-solid fa-people-line", title: loc("head.order", { heads: headcount, frontage: view.frontage ?? 1 }), sub: loc("head.orderSub"), tip: `${headsParts(view, headcount)} · ${loc("head.orderTip", { frontage: view.frontage ?? 1 })}` },
    skills: { icon: "fa-solid fa-dice-d20", title: loc("head.skills"), sub: loc("head.skillsSub") },
    standing: { icon: "fa-solid fa-handshake", title: loc("head.standing"), sub: loc("head.standingSub") },
    sightings: { icon: "fa-solid fa-eye acks-extras-gi--hunter-eyes", title: loc("head.sightings"), sub: loc("head.sightingsSub") },
    camp: { icon: "fa-solid fa-campground", title: loc("head.camp"), sub: loc("head.campSub") },
    judge: { icon: "fa-solid fa-gavel", title: loc("head.judge"), sub: loc("head.judgeSub"), ...judgeState(view.travel) },
  };
}

/**
 * The frame's plate. On a journey whose party token stands on a scene it is
 * the hex the party believes it stands in, drawn (`view.travel.plate`), or the
 * blank of a hex the party is shown nothing of; anywhere else it is the
 * party's image, which a seat that may change it presses (the same test as the
 * sheet's Image tool), with a journey's hex label over it.
 * @returns {{kind: string, draw: boolean, blank: boolean, img: string|null,
 *   hex: string, edit: boolean, differ: boolean, aria: string}} the plate
 *   partial's context, with `drawPlate`'s spec beside it when `draw`
 */
function framePlate(view, { seat, mode }) {
  const drawn = mode === "journey" ? view?.travel?.plate ?? null : null;
  if (drawn?.draw || drawn?.blank) return { ...drawn, kind: "frame", edit: false, differ: false };
  return {
    kind: "frame",
    draw: false,
    blank: false,
    img: view?.partyImg ?? null,
    hex: mode === "journey" ? view?.strip?.hex?.label || "" : "",
    edit: Boolean(seat.ownsParty && seat.canBrowse),
    differ: false,
    aria: "",
  };
}

/**
 * The frame's whole context, built once per render.
 * @param {object} input
 * @param {object} input.view            `buildFormationView`'s result
 * @param {{isGM: boolean, ownsMember: boolean, ownsEveryMember: boolean, ownsParty: boolean, canBrowse: boolean}} input.seat
 *   what the viewing seat owns of what a press writes (party-actor.mjs computes it)
 * @param {number} [input.headcount]     `partyHeadcount`
 * @param {Array<{value: number, max: number|null}|null>} [input.hitPoints]  `memberHp` per real member
 * @param {string} [input.clockTime]     the world clock as HH:MM, or ""
 * @param {boolean} [input.magical]      the saves' Magical toggle
 * @param {boolean} [input.keyOpen]      the Key legend is open
 * @param {boolean} [input.panelHidden]  the viewer hid the panel under the tab row
 * @returns {{mode: string, band: object, plate: object, rails: object, reading: object, key: object, heads: object, panel: object}}
 *   `plate` is `framePlate`'s
 */
export function buildFrameView({ view, seat = {}, headcount = 0, hitPoints = [], clockTime = "", magical = true, keyOpen = false, panelHidden = false }) {
  const v = view ?? {};
  const strip = v.strip ?? {};
  const mode = modeOf(strip.mode);
  const rails = {
    saves: saveCells(v, { seat, magical }),
    figures: figureCells(v, { seat, headcount, hitPoints, clockTime }),
    tools: toolCells(v, { seat }),
    sheet: sheetCells({ seat, keyOpen }),
  };
  return {
    mode,
    band: { modeLabel: strip.modeLabel ?? "", bar: bandBar(strip) },
    plate: framePlate(v, { seat, mode }),
    rails,
    reading: readingOf(v, { seat, headcount, clockTime }),
    key: { open: Boolean(keyOpen), ...keyLegend(rails) },
    heads: headsOf(v, { headcount, seat }),
    panel: { hidden: Boolean(panelHidden), label: panelHidden ? loc("chevron.show") : loc("chevron.hide") },
  };
}
