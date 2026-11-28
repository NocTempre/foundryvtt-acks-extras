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
 */
import { mayWriteCeremony, readActorState, stepActorCorruption, stepActorStigma } from "./ceremony-state.mjs";
import { ceremonyRowOf } from "./ceremony-tables.mjs";
import { purifyAndPost } from "./purify-card.mjs";
import { classLevel } from "../lib/actor-read.mjs";

/** The lang root of the strip's words. */
const PREFIX = "ACKS-MAGIC.gnosis";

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

/** One icon press of the section: `aria-label` names it and an empty `data-tooltip` shows that name. */
function pressHtml(attrs, glyph, label, { disabled = false } = {}) {
  return `<button type="button" class="acks-btn acks-btn--quiet acks-btn--sm acks-extras-ceremony__press" ${attrs} aria-label="${esc(label)}" data-tooltip=""${disabled ? " disabled" : ""}><i class="fa-solid ${glyph}" inert></i></button>`;
}

/** The markup of a model: the two badges, and an owning seat's controls. */
export function ceremonyHtml(model, loc = liveLoc) {
  if (!model) return "";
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
    return ceremonyHtml(ceremonyModel(actor, reads), reads.loc ?? liveLoc);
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
