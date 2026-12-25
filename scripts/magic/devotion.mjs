// @ts-check
/* global game, ChatMessage, Roll */
/**
 * A divine caster's congregation and what divine power is spent on (RR
 * 421-422). The record is a flag on the caster; the window that shows it is
 * `apps/devotion-window.mjs`. A click runs a press as the window stands; a
 * right click opens its figures first. The arithmetic is `devotion-logic.mjs`.
 */
import { allDomains } from "../domains/domains.mjs";
import { workedLedger } from "../domains/month.mjs";
import { abilityMod } from "../lib/actor-read.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { signed } from "../lib/frame-model.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { postInChatMode } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { optTable } from "../lib/tables.mjs";
import { askBoard, asksBoard } from "../lib/throw-dialog.mjs";
import { docOf, escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";
import { dayOfWorldTime, daysPerWeek } from "../lib/world-time.mjs";
import { FLAG_FLOCK, LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { altarOf, callsOf, fieldsOf, straying, worshipOf } from "./devotion-logic.mjs";
import { announce, powerApi } from "./power-ledger-live.mjs";
import { levelOf } from "./research-project-live.mjs";
import { askPress, throwPress } from "./research-press.mjs";
import { magicSets } from "./rules.mjs";

/** @typedef {import("./devotion-logic.mjs").Figures} Figures */
/** @typedef {import("../domains/month.mjs").DomainActor} DomainActor */
/** @typedef {{count: number, heldOn: number | null, domainUuid: string, resident: boolean, rate: number | null, prayers: {at: number, gp: number}[]}} Flock `rate` is what the domain gives a week at its morale */
/** @typedef {{key: string, value: number | null}[]} Asked */
/** @typedef {(actor: Actor.Stored, typed: number | null, event: Event) => Promise<void>} Press */

export const DEVOTION_PREFIX = `${LANG_PREFIX}.devotion`;
const loc = makeLoc(DEVOTION_PREFIX);
const devotionSet = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (magicSets["devotion"]);

/** The page's figures, empty where they are not read. */
const figuresNow = () => /** @type {Figures} */ (Object.fromEntries(["flockProse", "altarProse", "blessingProse", "sacredProse"].flatMap((id) => Object.entries(optTable("devotion", id) ?? {}))));

/* ------------------------- the record ------------------------- */

const BLANK = Object.freeze({ count: 0, heldOn: null, domainUuid: "", resident: false, rate: null, prayers: [] });

/**
 * The caster's record, blank where none is kept.
 * @param {Actor.Stored} actor
 * @returns {Flock}
 */
const flockOf = (actor) => ({ ...BLANK, .../** @type {Record<string, Record<string, Partial<Flock>>>} */ (/** @type {unknown} */ (actor.flags))[MODULE_ID]?.[FLAG_FLOCK] });

/**
 * Write fields of the record.
 * @param {Actor.Stored} actor
 * @param {Partial<Flock>} change
 */
export const writeFlock = (actor, change) => actor.update(/** @type {never} */ (Object.fromEntries(Object.entries(change).map(([key, value]) => [`flags.${MODULE_ID}.${FLAG_FLOCK}.${key}`, value]))));

/** The prayers a caster made, as the campaign's experience counts them: when, and the power given back. */
export const prayersOf = (/** @type {Actor.Stored} */ actor) => flockOf(actor).prayers.map(({ at, gp }) => ({ key: "prayer", at, gp }));

const today = () => dayOfWorldTime(game.time.worldTime);
const domainOf = (/** @type {Flock} */ { domainUuid }) => /** @type {DomainActor | null} */ (domainUuid ? docOf(domainUuid) : null);
const peasantsOf = (/** @type {DomainActor} */ domain) => domain.system.territory.reduce((n, row) => n + row.families, 0);

/** The whole weeks since worship was last held, one where it never was. */
const weeksOwed = (/** @type {Flock} */ { heldOn }) => {
  const now = today();
  return heldOn === null || now === null ? 1 : Math.max(0, Math.floor((now - heldOn) / daysPerWeek()));
};

/* ------------------------- what the window shows ------------------------- */

/**
 * The window's figures and the lines under each press.
 * @param {Actor.Stored} actor
 */
export async function devotionView(actor) {
  await devotionSet.load();
  const flock = flockOf(actor);
  const figures = figuresNow();
  const domain = domainOf(flock);
  const families = domain ? peasantsOf(domain) : 0;
  const week = worshipOf({ count: flock.count, domain: domain ? { families, rate: flock.rate ?? 0 } : null, resident: flock.resident }, figures);
  const { days, gp } = fieldsOf(families, figures);
  return {
    ...flock,
    balance: gpText(powerApi.balance(actor, "divine")),
    blank: week === null ? loc("blank") : "",
    weeks: weeksOwed(flock),
    domains: allDomains().filter((held) => held.visible).map(({ uuid, name }) => ({ uuid, name, selected: uuid === flock.domainUuid })),
    week: week === null ? "" : loc("line.week", { n: gpText(week.flock + week.domain), flock: gpText(week.flock), domain: gpText(week.domain) }),
    fields: !domain || days === null || gp === null ? "" : loc("line.fields", { days: String(days), n: gpText(gp), families: gpText(families) }),
    ruler: domain && typeof figures["rulerDays"] === "number" ? loc("line.ruler", { n: gpText(revenueOf(domain)), days: String(figures["rulerDays"]) }) : "",
    served: domain !== null,
  };
}

/** A month's revenue as the domain's ledger works it out. */
const revenueOf = (/** @type {DomainActor} */ domain) => Math.max(0, Math.round(workedLedger(domain).totals.revenue));

/* ------------------------- the pieces of a press ------------------------- */

/**
 * The board of a press that throws nothing or only its own dice: a number for each figure.
 * @param {string} title
 * @param {Asked} asked
 * @param {boolean} rolls
 * @returns {Promise<Record<string, number | null> | null>}
 */
const askFigures = (title, asked, rolls) => askBoard({
  title,
  content: asked.map(({ key, value }) => `<div class="form-group"><label for="devotion-${key}">${esc(loc(`board.${key}`))}</label><input type="number" id="devotion-${key}" name="${key}" step="1" value="${value ?? ""}"></div>`).join(""),
  read: (said) => Object.fromEntries(asked.map(({ key }) => [key, numOrNull(said(key))])),
  ...(rolls ? {} : { once: { icon: "fa-solid fa-check", label: loc("board.do") } }),
});

/**
 * What a press runs on: the figures as worked out, or as the board left them.
 * @param {Event} event
 * @param {string} title
 * @param {Asked} asked
 * @param {boolean} [rolls]
 */
const figuresFor = async (event, title, asked, rolls = false) => (asksBoard(event) ? askFigures(title, asked, rolls) : Object.fromEntries(asked.map(({ key, value }) => [key, value])));

/**
 * Post what came of a press.
 * @param {Actor.Stored} actor
 * @param {{title: string, rows?: import("../lib/roll-card.mjs").RollCardRow[], lines: string[], rolls?: Roll<Record<string, unknown>>[], cite: string}} card
 */
async function tell(actor, { title, rows = [], lines, rolls = [], cite }) {
  const content = renderRollCard({ title, subtitle: actor.name, sections: rows.length > 0 ? [{ rows }] : [], lines: [...lines.filter(Boolean), loc(`cite.${cite}`)], bare: true });
  await postInChatMode(/** @type {never} */ ({ content, speaker: ChatMessage.getSpeaker({ actor }), rolls }));
}

/**
 * Spend divine power, saying why where it is refused.
 * @param {Actor.Stored} actor
 * @param {number} amount
 * @param {string} name
 * @returns {Promise<boolean>} whether the press goes on
 */
async function spend(actor, amount, name) {
  if (amount <= 0) return true;
  return announce(await powerApi.spend(actor, "divine", { amount, name }));
}

/** Say that a figure or a choice is missing, and answer that nothing is done. */
const halt = (/** @type {string} */ key) => {
  notifyGuidance("warn", loc(`need.${key}`));
};

/* ------------------------- the congregation ------------------------- */

/** @type {Press} */
async function call(actor, typed, event) {
  const figures = figuresNow();
  const { callDice: dice } = figures;
  const title = loc("press.call");
  const said = await figuresFor(event, title, [{ key: "gp", value: typed }, { key: "bonus", value: abilityMod(actor, "cha") }], true);
  if (!said) return;
  const calls = callsOf(said["gp"] ?? 0, figures);
  if (calls === null || typeof dice !== "string") {
    halt("page");
    return;
  }
  if (calls === 0) {
    halt("gp");
    return;
  }
  /** @type {Roll.Evaluated<Roll<Record<string, unknown>>>[]} */
  const rolls = [];
  const bonus = said["bonus"] ?? 0;
  for (let i = 0; i < calls; i += 1) rolls.push(await new Roll(dice).evaluate());
  const joined = rolls.reduce((n, roll) => n + Math.max(0, roll.total + bonus), 0);
  const count = flockOf(actor).count + joined;
  await writeFlock(actor, { count });
  await tell(actor, { title, rolls, cite: "flock", rows: [{ name: loc("card.joined"), total: joined, detail: loc("card.callHow", { gp: gpText(said["gp"] ?? 0), dice: rolls.map((roll) => String(roll.total)).join(", "), bonus: signed(bonus) }), emphasis: "neutral" }], lines: [loc("card.count", { n: gpText(count) }), loc("card.realm")] });
}

/** @type {Press} */
async function worship(actor, _typed, event) {
  const flock = flockOf(actor);
  const domain = domainOf(flock);
  const title = loc("press.worship");
  const week = worshipOf({ count: flock.count, domain: domain ? { families: peasantsOf(domain), rate: flock.rate ?? 0 } : null, resident: flock.resident }, figuresNow());
  const said = await figuresFor(event, title, [{ key: "weeks", value: Math.max(1, weeksOwed(flock)) }, { key: "week", value: week === null ? null : week.flock + week.domain }]);
  if (!said) return;
  if (said["week"] === null || said["week"] === undefined) {
    halt("page");
    return;
  }
  const amount = (said["weeks"] ?? 0) * said["week"];
  if (amount <= 0) {
    halt("flock");
    return;
  }
  if (!announce(await powerApi.gain(actor, "divine", { amount, name: loc("ledger.worship") }))) return;
  await writeFlock(actor, { heldOn: today() });
  await tell(actor, { title, cite: "flock", lines: [loc("card.worship", { n: gpText(amount), weeks: String(said["weeks"]), week: gpText(said["week"]) }), week ? loc("line.week", { n: gpText(week.flock + week.domain), flock: gpText(week.flock), domain: gpText(week.domain) }) : "", domain && flock.rate === null ? loc("need.rate") : ""] });
}

/** @type {Press} */
async function stray(actor, _typed, event) {
  const figures = figuresNow();
  const { count } = flockOf(actor);
  const { strayDice: dice } = figures;
  const title = loc("press.stray");
  if (typeof dice !== "string") {
    halt("page");
    return;
  }
  if (count === 0) {
    halt("flock");
    return;
  }
  const said = await figuresFor(event, title, [{ key: "weeks", value: 1 }], true);
  if (!said) return;
  // The page's die is thrown again on its highest face.
  const rolls = [];
  let left = count;
  for (let i = 0; i < (said["weeks"] ?? 0); i += 1) {
    const roll = await new Roll(`${dice}x`).evaluate();
    rolls.push(roll);
    left -= straying(left, roll.total, figures) ?? 0;
  }
  await writeFlock(actor, { count: left });
  await tell(actor, { title, rolls, cite: "flock", rows: [{ name: loc("card.strayed"), total: count - left, detail: rolls.map((roll) => String(roll.total)).join(", "), emphasis: "failure" }], lines: [loc("card.count", { n: gpText(left) })] });
}

/* ------------------------- what the power buys ------------------------- */

/** @type {Press} */
async function altar(actor, typed, event) {
  const title = loc("press.altar");
  const said = await figuresFor(event, title, [{ key: "altarGp", value: typed }]);
  if (!said) return;
  const gp = said["altarGp"] ?? 0;
  if (gp <= 0) {
    halt("gp");
    return;
  }
  const { days, feet } = altarOf(gp, figuresNow());
  if (!(await spend(actor, gp, loc("ledger.altar")))) return;
  await tell(actor, { title, cite: "spend", lines: [loc("card.altar", { n: gpText(gp) }), days === null || feet === null ? loc("need.page") : loc("card.altarSize", { days: String(days), feet: gpText(feet) })] });
}

/**
 * Write a month's figure of a domain where this seat may, or say that a Judge has to.
 * @param {DomainActor} domain
 * @param {Record<string, number | null>} change
 * @param {string} line what was done, for the card
 */
async function writeDomain(domain, change, line) {
  if (!domain.isOwner) return `${line} ${loc("card.byHand")}`;
  await domain.update(/** @type {never} */ (Object.fromEntries(Object.entries(change).map(([key, value]) => [`system.month.${key}`, value]))));
  return line;
}

/**
 * A consecration of the domain served: the power is spent, then the research throw is made.
 * @param {Actor.Stored} actor
 * @param {DomainActor} domain
 * @param {Event} event
 * @param {{key: "fields" | "ruler", power: number, notes: string[], effect: (sign: number) => Promise<string>}} rite `effect` writes what a success (1) or an awry throw (-1) does
 */
async function consecrate(actor, domain, event, { key, power, notes, effect }) {
  const title = loc(`press.${key}`);
  const said = await figuresFor(event, title, [{ key: "power", value: power }]);
  if (!said) return;
  const edit = await askPress(actor, { title, event });
  if (!edit || !(await spend(actor, said["power"] ?? 0, title))) return;
  const { success, natural, row, roll } = await throwPress(actor, edit);
  const sign = natural === figuresNow()["awryFace"] ? -1 : Number(success === true);
  const plain = success === null ? "need.throw" : "card.noEffect";
  const came = sign === 0 ? loc(plain) : await effect(sign);
  await tell(actor, { title: `${title}: ${domain.name}`, cite: "spend", rolls: [roll], rows: [row], lines: [loc("card.spent", { n: gpText(said["power"] ?? 0) }), ...notes, came] });
}

/** @type {Press} */
async function fields(actor, _typed, event) {
  const domain = domainOf(flockOf(actor));
  if (!domain) {
    halt("domain");
    return;
  }
  const figures = figuresNow();
  const { days, gp } = fieldsOf(peasantsOf(domain), figures);
  const { fieldLandGp: land } = figures;
  if (days === null || gp === null || typeof land !== "number") {
    halt("page");
    return;
  }
  await consecrate(actor, domain, event, {
    key: "fields", power: gp, notes: [loc("card.days", { days: String(days) })],
    effect: (sign) => writeDomain(domain, { blessedGp: (domain.system.month.blessedGp ?? 0) + sign * land }, loc("card.fields", { n: signed(sign * land) })),
  });
}

/** @type {Press} */
async function ruler(actor, _typed, event) {
  const domain = domainOf(flockOf(actor));
  if (!domain) {
    halt("domain");
    return;
  }
  const { rulerMonths: months, rulerMorale: morale, rulerLevel } = figuresNow();
  if (typeof months !== "number" || typeof morale !== "number") {
    halt("page");
    return;
  }
  const level = levelOf(actor.uuid);
  const early = typeof rulerLevel === "number" && level !== null && level < rulerLevel;
  await consecrate(actor, domain, event, {
    key: "ruler", power: revenueOf(domain), notes: [early ? loc("card.level", { n: String(rulerLevel) }) : "", domain.system.month.sacredMonths > 0 ? loc("card.again", { n: String(domain.system.month.sacredMonths) }) : ""],
    effect: (sign) => writeDomain(domain, { sacred: sign * morale, sacredMonths: months }, loc("card.ruler", { n: signed(sign * morale), months: String(months) })),
  });
}

/** @type {Press} */
async function pray(actor, typed, event) {
  const title = loc("press.pray");
  const said = await figuresFor(event, title, [{ key: "prayGp", value: typed }]);
  if (!said) return;
  const gp = said["prayGp"] ?? 0;
  if (gp <= 0) {
    halt("gp");
    return;
  }
  if (!(await spend(actor, gp, loc("ledger.pray")))) return;
  await writeFlock(actor, { prayers: [...flockOf(actor).prayers, { at: game.time.worldTime, gp }] });
  await tell(actor, { title, cite: "spend", lines: [loc("card.pray", { n: gpText(gp) })] });
}

/** Every press of the window by its name; each reads the page's tables, so it is one command. */
const PRESSES = Object.freeze(/** @type {Record<string, Press>} */ ({ call, worship, stray, altar, fields, ruler, pray }));

/** Run one press of the window: `typed` is the figure written beside it. */
export const pressDevotion = devotionSet.command(async (/** @type {Actor.Stored} */ actor, /** @type {string} */ name, /** @type {number | null} */ typed, /** @type {Event} */ event) => {
  await PRESSES[name]?.(actor, typed, event);
});
