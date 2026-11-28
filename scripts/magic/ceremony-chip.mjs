/* global game, ui */
/**
 * The ceremony section of the casting strip: the stigma an invoker carries
 * against its threshold, the corruption points with the wounds they have made
 * due, and the controls that write them. It stands beside the power ledger's
 * chip (`classes/power-chip.mjs`) and is hosted by `classes/casting.mjs`, which
 * hands it the class reads (`classFor`, `capAt`) so this file never imports the
 * host back.
 *
 * Shown, to every seat alike, for a character whose class has a casting row of
 * a ceremonial kind (`ceremonyRowOf`) or whose ceremony record holds stigma, points or wounds. A seat
 * that passes `mayWriteCeremony(actor)` (Foundry's ownership, no role) also gets
 * a step down and a step up on each badge and Purify; any other seat reads the
 * badges. Every press asks the same predicate again before it writes.
 *
 * The stigma badge is the count against its threshold (the tradition's level
 * cap at the character's class level) with three static steps that split the
 * threshold for display and are no book tier. A step control adds or takes
 * back one mark by hand. Purify empties the ledger at once and posts a card
 * (`purify-card.mjs`) that carries the Undo. The corruption badge is the
 * points, with the wounds due written out beside a colour mark; its step up
 * adds one point and makes wounds due by the same rule a cast does, its step
 * down takes one point off (`stepCorruption`).
 *
 * Every figure carries a tooltip naming its parts, with the page that prints
 * the procedure. A threshold or a cap the world did not import shows blank and
 * its tooltip is the page alone.
 *
 * Under the badges the section lists the implement sets the character carries
 * (`implementsModel`): a row for each with its picture, name, level, effective
 * level and a diamond mark for each level, hollow for a level lost to damage.
 * A ceremonial caster carrying none sees one line saying so. The list only
 * reads, so every seat sees it, and a character with no ceremonial class and
 * no set gets none of it. A set-carrying character whose class does not cast
 * by ceremony therefore gets the list alone, with no badges.
 *
 * The same static steps drive the portrait frame: `stigmaStepOf` is the number
 * of lit steps (0 for a clean record, a blank threshold or a character the
 * section is not drawn for) and `STIGMA_STEP_CLASSES` are the classes the host
 * puts on the frame.
 */
import { effectiveLevel, mayWriteCeremony, readActorState, readItemState, stepActorCorruption, stepActorStigma } from "./ceremony-state.mjs";
import { ceremonyRowOf } from "./ceremony-tables.mjs";
import { carriedSets, IMPLEMENTS_LANG_PREFIX } from "./cast-implements.mjs";
import { purifyAndPost } from "./purify-card.mjs";
import { classLevel } from "../lib/actor-read.mjs";

/** The lang root of the strip's words. */
const PREFIX = "ACKS-MAGIC.gnosis";

/** The classes a portrait frame takes for stigma step 1, 2 and 3 (index 0 is step 1). */
export const STIGMA_STEP_CLASSES = Object.freeze(["acks-extras-stigma-step-1", "acks-extras-stigma-step-2", "acks-extras-stigma-step-3"]);

/** A figure as a finite number, else null. */
const numeric = (v) => (v === null || v === undefined || v === "" || typeof v === "boolean" || !Number.isFinite(Number(v)) ? null : Number(v));

/** HTML-escape a value for an attribute or a text node. */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** A random id for one press, so a by-hand entry is never mistaken for an earlier one. */
const pressId = () => globalThis.crypto?.randomUUID?.().slice(0, 8) ?? Math.random().toString(36).slice(2, 10);

/** The live language: a full key, formatted. */
const liveLoc = (key, data = {}) => game.i18n.format(key, data);

/**
 * What the section draws for one actor, as plain data with the words in place,
 * or null where the section is not shown. `reads` carries the class
 * (`classItem`), the host's `capAt`, and `loc`; the figures come from the
 * actor's own record and sheet.
 *
 * @param {object} actor
 * @param {{classItem?: object|null, capAt?: Function|null, loc?: Function}} [reads]
 */
export function ceremonyModel(actor, { classItem = null, capAt = null, loc = liveLoc } = {}) {
  const row = ceremonyRowOf(classItem);
  const state = readActorState(actor);
  const count = state.stigma.length;
  const { points, wounds } = state.corruption;
  if (!row && !count && !points && !wounds) return null;
  const level = classLevel(actor);
  const threshold = row && typeof capAt === "function" ? numeric(capAt(classItem, row, level)) : null;
  const score = numeric(actor?.system?.scores?.wis?.value);
  const ladder = (classItem?.system?.ladders ?? []).find((l) => l.key === row?.levelCap);
  const page = (figure) => loc(`${PREFIX}.tip.cite`, { cite: loc(`${PREFIX}.cite.${figure}`) });
  const hand = state.stigma.filter((e) => e.cause === "hand").length;
  const owns = mayWriteCeremony(actor);
  const lit = (k) => count > 0 && threshold !== null && count > (threshold * (k - 1)) / 3;
  return {
    owns,
    stigma: {
      count,
      threshold,
      steps: [1, 2, 3].map(lit),
      countTip: [loc(`${PREFIX}.strip.stigmaParts`, { count, hand, cast: count - hand }), page("threshold")].join(" · "),
      limitTip: (threshold === null
        ? [page("threshold")]
        : [loc(`${PREFIX}.strip.thresholdFrom`, { threshold, ladder: ladder?.label || row?.levelCap || "", level }), page("threshold")]
      ).join(" · "),
      canDown: count > 0,
    },
    corruption: {
      points,
      wounds,
      pointsTip: [loc(`${PREFIX}.strip.pointsParts`, { points }), score === null ? "" : loc(`${PREFIX}.strip.woundScore`, { score }), threshold === null ? "" : loc(`${PREFIX}.strip.woundCap`, { cap: threshold }), page("wounds")]
        .filter(Boolean)
        .join(" · "),
      woundsText: loc(`${PREFIX}.strip.woundsDue`, { wounds }),
      canDown: points > 0,
    },
  };
}

/**
 * The static stigma step an actor's portrait takes: how many of the strip
 * badge's three steps are lit (`ceremonyModel`'s `stigma.steps`), 0 for none.
 * One function, so the portrait and the badge never split the threshold twice.
 *
 * @param {object} actor
 * @param {{classItem?: object|null, capAt?: Function|null, loc?: Function}} [reads]
 */
export function stigmaStepOf(actor, reads = {}) {
  const model = ceremonyModel(actor, reads);
  return model ? model.stigma.steps.filter(Boolean).length : 0;
}

/**
 * Set the step class on a portrait frame and clear the others. A node that is
 * not an element is left alone.
 *
 * @param {Element|null} portrait
 * @param {number} step  0 to 3
 */
export function paintStigmaStep(portrait, step) {
  if (portrait?.nodeType !== 1) return;
  STIGMA_STEP_CLASSES.forEach((cls, i) => portrait.classList.toggle(cls, i === step - 1));
}

/**
 * What the implements list draws, or null where it is not shown (no ceremonial
 * class and no set carried). `rows` is one entry for each set carried; `none`
 * is true for a ceremonial caster carrying no set.
 *
 * @param {object} actor
 * @param {{classItem?: object|null, loc?: Function}} [reads]
 */
export function implementsModel(actor, { classItem = null, loc = liveLoc } = {}) {
  const casts = !!ceremonyRowOf(classItem);
  const sets = carriedSets(actor);
  if (!casts && !sets.length) return null;
  const cite = ` (${loc(`${PREFIX}.cite.damageOnBotch`)})`;
  const rows = sets.map((item) => {
    const { implementLevel: level, damage } = readItemState(item);
    const effective = effectiveLevel(item);
    return {
      name: item.name ?? "",
      img: item.img ?? "",
      level,
      effective,
      caption: loc(`${IMPLEMENTS_LANG_PREFIX}.caption`, { level, effective }),
      tip: loc(`${IMPLEMENTS_LANG_PREFIX}.captionTip`, { level, damage, effective, cite }),
      filled: effective,
      lost: Math.max(0, level - effective),
    };
  });
  return { rows, none: casts && !rows.length };
}

/** The markup of the implements list: the legend, then a row for each set or the full-strength empty line. */
export function implementsHtml(model, loc = liveLoc) {
  if (!model) return "";
  const rows = model.rows
    .map((r) => {
      const marks = "<i class=\"acks-extras-ceremony__mark-lz\"></i>".repeat(r.filled) + "<i class=\"acks-extras-ceremony__mark-lz is-lost\"></i>".repeat(r.lost);
      return (
        `<li class="acks-extras-ceremony__set">` +
        `<img class="acks-extras-ceremony__set-img" src="${esc(r.img)}" alt="" inert>` +
        `<span class="acks-extras-ceremony__set-body"><span class="acks-extras-ceremony__set-name">${esc(r.name)}</span>` +
        `<span class="acks-extras-ceremony__set-line" data-tooltip-text="${esc(r.tip)}">${esc(r.caption)}<span class="acks-extras-ceremony__set-marks" aria-hidden="true">${marks}</span></span></span>` +
        `</li>`
      );
    })
    .join("");
  const body = model.none ? `<span class="acks-extras-ceremony__none">${esc(loc(`${PREFIX}.implements.none`))}</span>` : `<ul class="acks-extras-ceremony__sets">${rows}</ul>`;
  return `<div class="acks-extras-ceremony__implements" data-ceremony-group="implements"><span class="acks-label acks-extras-ceremony__name">${esc(loc(`${PREFIX}.implements.legend`))}</span>${body}</div>`;
}

/** One icon press of the section: `aria-label` names it and an empty `data-tooltip` shows that name. */
function pressHtml(attrs, glyph, label, { disabled = false } = {}) {
  return `<button type="button" class="acks-btn acks-btn--quiet acks-btn--sm acks-extras-ceremony__press" ${attrs} aria-label="${esc(label)}" data-tooltip=""${disabled ? " disabled" : ""}><i class="fa-solid ${glyph}" inert></i></button>`;
}

/**
 * The markup of a model: the two badges, and an owning seat's controls. `list`
 * is the implements list's markup, set under the badges; with no model it
 * stands alone in the section.
 */
export function ceremonyHtml(model, loc = liveLoc, list = "") {
  if (!model) return list ? `<div class="acks-extras-ceremony">${list}</div>` : "";
  const { stigma: s, corruption: c, owns } = model;
  const steps = s.steps.map((on) => `<i class="acks-extras-ceremony__step${on ? " is-on" : ""}"></i>`).join("");
  const stigmaControls = owns
    ? pressHtml('data-ceremony-step="stigma" data-by="-1"', "fa-minus", loc(`${PREFIX}.strip.stigmaDown`), { disabled: !s.canDown }) +
      pressHtml('data-ceremony-step="stigma" data-by="1"', "fa-plus", loc(`${PREFIX}.strip.stigmaUp`)) +
      pressHtml("data-ceremony-purify", "fa-hands-bubbles", loc(`${PREFIX}.strip.purify`), { disabled: !s.canDown })
    : "";
  const corruptionControls = owns
    ? pressHtml('data-ceremony-step="corruption" data-by="-1"', "fa-minus", loc(`${PREFIX}.strip.corruptionDown`), { disabled: !c.canDown }) +
      pressHtml('data-ceremony-step="corruption" data-by="1"', "fa-plus", loc(`${PREFIX}.strip.corruptionUp`))
    : "";
  const limit =
    s.threshold === null
      ? `<span class="acks-extras-ceremony__limit" data-tooltip-text="${esc(s.limitTip)}"></span>`
      : `<span class="acks-extras-ceremony__sep">/</span><span class="acks-extras-ceremony__limit" data-tooltip-text="${esc(s.limitTip)}">${esc(s.threshold)}</span>`;
  return (
    `<div class="acks-extras-ceremony">` +
    `<div class="acks-extras-ceremony__group" data-ceremony-group="stigma">` +
    `<span class="acks-label acks-extras-ceremony__name">${esc(loc(`${PREFIX}.strip.stigma`))}</span>` +
    `<span class="acks-extras-ceremony__badge acks-nums"><span class="acks-extras-ceremony__count" data-tooltip-text="${esc(s.countTip)}">${esc(s.count)}</span>${limit}</span>` +
    `<span class="acks-extras-ceremony__steps" aria-hidden="true">${steps}</span>` +
    stigmaControls +
    `</div>` +
    `<div class="acks-extras-ceremony__group" data-ceremony-group="corruption">` +
    `<span class="acks-label acks-extras-ceremony__name">${esc(loc(`${PREFIX}.strip.corruption`))}</span>` +
    `<span class="acks-extras-ceremony__badge acks-nums" data-tooltip-text="${esc(c.pointsTip)}">${esc(c.points)}</span>` +
    `<span class="acks-extras-ceremony__wounds${c.wounds > 0 ? " is-owed" : ""}" data-tooltip-text="${esc(c.pointsTip)}"><i class="acks-extras-ceremony__mark" aria-hidden="true"></i>${esc(c.woundsText)}</span>` +
    corruptionControls +
    `</div>` +
    list +
    `</div>`
  );
}

/**
 * The section's markup for the strip, or "" where it is not shown. A fault in
 * reading draws nothing rather than breaking the strip.
 *
 * @param {object} actor
 * @param {{classItem?: object|null, capAt?: Function|null, loc?: Function}} [reads]
 */
export function ceremonySectionHtml(actor, reads = {}) {
  try {
    const loc = reads.loc ?? liveLoc;
    return ceremonyHtml(ceremonyModel(actor, reads), loc, implementsHtml(implementsModel(actor, reads), loc));
  } catch (err) {
    console.error("acks-extras | the ceremony section could not be read", err);
    return "";
  }
}

/** The class item and casting row an actor's strip reads, through the host's `classFor`. */
function readsOf(actor, { classFor = null, capAt = null } = {}) {
  const classItem = typeof classFor === "function" ? classFor(actor) : null;
  const row = ceremonyRowOf(classItem);
  const threshold = row && typeof capAt === "function" ? numeric(capAt(classItem, row, classLevel(actor))) : null;
  return { threshold, wisdomScore: numeric(actor?.system?.scores?.wis?.value) };
}

/**
 * One by-hand step from a press: asks `mayWriteCeremony` again, then writes
 * through the actor's flag. Corruption up carries the Wisdom score and the cap
 * so the wounds it makes due follow a cast's rule. Returns the writer's answer,
 * or null where the seat may not write.
 *
 * @param {object} actor
 * @param {"stigma"|"corruption"} what
 * @param {number} by  1 or -1
 * @param {{classFor?: Function|null, capAt?: Function|null, now?: Function, warn?: Function, loc?: Function}} [reads]
 */
export async function pressStep(actor, what, by, reads = {}) {
  const { now = () => game.time.worldTime, warn = (text) => ui.notifications?.warn(text), loc = liveLoc } = reads;
  if (!mayWriteCeremony(actor)) {
    warn(loc(`${PREFIX}.strip.notOwner`));
    return null;
  }
  const at = now();
  const unique = pressId();
  if (what === "stigma") return stepActorStigma(actor, { by, at, unique });
  if (what === "corruption") {
    const { threshold, wisdomScore } = readsOf(actor, reads);
    return stepActorCorruption(actor, { by, at, wisdomScore, cap: threshold, unique });
  }
  return null;
}

/**
 * Wire the section's controls on a strip: the step presses and Purify. Each
 * press asks `mayWriteCeremony` at the press (`pressStep`, `purifyAndPost`), so
 * a strip drawn for an owner and kept after its ownership changed writes nothing.
 *
 * @param {Element} strip
 * @param {object} actor
 * @param {{classFor?: Function|null, capAt?: Function|null}} [reads]
 */
export function wireCeremonyChip(strip, actor, reads = {}) {
  strip.addEventListener("click", (event) => {
    const step = event.target.closest?.("[data-ceremony-step]");
    if (step) {
      event.preventDefault();
      void pressStep(actor, step.dataset.ceremonyStep, Number(step.dataset.by), reads);
      return;
    }
    if (event.target.closest?.("[data-ceremony-purify]")) {
      event.preventDefault();
      void purifyAndPost(actor, reads);
    }
  });
}
