// @ts-check
/**
 * Demand kept private in the two the module windows outside a market's sheet.
 *
 * The module shares each assessment with the assessor's whole party. For a
 * player, both windows are redrawn from the market maps the character carries
 * (`market-map.mjs`), the one source the market's own sheet uses too:
 * - a character sheet's **Research** view lists that character's own reports,
 *   and compares two markets by their maps;
 * - the **trade routes** window's Demand page shows that trader's maps.
 *
 * What can't be tied to a character the player owns shows nothing. The Judge's
 * windows are left alone.
 */
import { drawHtml } from "./draw.mjs";
import { LANG, MODULE_ID } from "./constants.mjs";
import { demandText } from "./private-demand.mjs";
import { knownMarkets, routeKnowledge } from "./private-windows-logic.mjs";
import { MAP_FLAG } from "./market-map.mjs";

const COMPARE_CLASS = "acks-marketplace-private-compare";
const HIDDEN = "acks-marketplace-hidden";
/** @type {(key: string, data?: any) => string} */
const loc = (key, data) => (data ? game.i18n.format(`${LANG}.research.${key}`, data) : game.i18n.localize(`${LANG}.research.${key}`));
const theirs = (/** @type {any} */ key) => foundry.utils.escapeHTML(game.i18n.localize(`ACKS-MARKETS.${key}`));
const esc = (/** @type {any} */ s) => foundry.utils.escapeHTML(String(s ?? ""));

/** The market maps a character carries, for a player who owns them; nothing for anyone else's. */
function mapsOf(/** @type {any} */ actor) {
  if (!actor?.isOwner) return [];
  const maps = [...actor.items].map((i) => i.getFlag(MODULE_ID, MAP_FLAG)).filter(Boolean);
  return knownMarkets(maps, (uuid) => /** @type {any} */ (fromUuidSync(uuid, { strict: false }))?.name);
}

/* ------------------------------ Research ------------------------------ */

/** The Compare section, as the module draws it, from the character's maps. */
function compareSection(/** @type {any} */ x, /** @type {any} */ app, /** @type {any} */ maps) {
  const root = document.createElement("div");
  root.className = COMPARE_CLASS;
  const picked = (/** @type {any} */ side) => maps.find((/** @type {any} */ m) => m.marketUuid === app._traderCompare?.[side]);
  const [a, b] = [picked("a"), picked("b")];
  const picker = (/** @type {any} */ side, /** @type {any} */ chosen) => `<label><span>${theirs(side === "a" ? "trader.marketA" : "trader.marketB")}</span>
    <select data-marketplace-compare="${side}"><option value="">—</option>${maps.map((/** @type {any} */ m) => `<option value="${esc(m.marketUuid)}" ${m === chosen ? "selected" : ""}>${esc(m.marketName)}</option>`).join("")}</select></label>`;
  const table = () => {
    const rows = x.reports.compareBeliefs(a.beliefs, b.beliefs);
    return `<table class="acks-table acks-table--compact acks-extras-markets-trader-table">
      <thead><tr><th scope="col">${theirs("report.field.good")}</th><th scope="col">${esc(a.marketName)}</th><th scope="col">${esc(b.marketName)}</th><th scope="col">${theirs("trader.difference")}</th></tr></thead>
      <tbody>${rows.map((/** @type {any} */ r) => `<tr><th scope="row">${esc(x.merchandise.merchandiseFor(r.category)?.label ?? r.category)}</th>${[r.a, r.b, r.diff].map((dm) => `<td class="acks-nums">${demandText(dm)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  };
  const hint = (/** @type {any} */ text) => `<div class="acks-extras-frame__hint">${text}</div>`;
  const body = maps.length < 2 ? hint(esc(loc("needTwo"))) : `<div class="acks-extras-markets-trader-pickers">${picker("a", a)}${picker("b", b)}</div>${a && b ? table() : hint(theirs("trader.pickTwo"))}`;
  drawHtml(root, `<div class="acks-extras-frame__rule is-spaced"><span class="acks-extras-frame__rule-title">${theirs("trader.compare")}</span><span class="acks-extras-frame__rule-note">${theirs("trader.compareNote")}</span></div>${body}`);
  for (const select of root.querySelectorAll("select")) {
    // Kept from the sheet's own form, which saves on every change.
    select.addEventListener("change", (event) => {
      event.stopPropagation();
      app._traderCompare = { ...app._traderCompare, [String(select.dataset["marketplaceCompare"])]: select.value };
      app.render();
    });
  }
  return root;
}

/**
 * Everything under the view's heading goes but the groups of reports, and of
 * those only the character's own stay: whatever the module adds there later
 * is hidden from players until this file knows it.
 */
function drawResearch(/** @type {any} */ x, /** @type {any} */ app, /** @type {any} */ heading) {
  const actor = app.document;
  const own = new Set(actor.isOwner ? x.tradeObjects.objectsOf(actor.uuid).map((/** @type {any} */ item) => item.uuid) : []);
  const pane = heading.parentElement;
  const note = heading.querySelector(".acks-extras-frame__rule-note");
  if (note) note.textContent = loc("note", { name: actor.name });
  /** @type {any} */
  const below = [];
  for (let el = heading.nextElementSibling; el; el = el.nextElementSibling) below.push(el);
  let kept = 0;
  for (const el of below) {
    if (el.classList.contains("acks-extras-frame__group")) {
      for (const row of el.querySelectorAll(".acks-extras-markets-trader-report")) if (!own.has(row.querySelector('[data-action="traderOpen"]')?.dataset.uuid)) row.remove();
      if (el.querySelector(".acks-extras-markets-trader-report")) {
        kept++;
        continue;
      }
    }
    el.remove();
  }
  if (!kept) {
    const empty = document.createElement("div");
    empty.className = "acks-empty";
    drawHtml(empty, `<span class="acks-empty-title">${theirs("trader.research")}</span><span class="acks-empty-hint">${esc(loc("empty"))}</span>`);
    pane.append(empty);
  }
  pane.append(compareSection(x, app, mapsOf(actor)));
}

/* ------------------------------ Trade routes ------------------------------ */

const unseen = () => `<i class="fa-solid fa-eye-slash is-quiet" role="img" aria-label="${theirs("routes.notKnown1")}" data-tooltip=""></i>`;

/** The trader a player's routes window is for: its id is made from their uuid. */
const traderOf = (/** @type {any} */ app) => game.actors.find((a) => app.id === `acks-extras-routes-${a.uuid.replaceAll(/[^\w-]/gu, "-")}`) ?? null;

/** A good's icon, as the module draws one. */
function glyphOf(/** @type {any} */ x, /** @type {any} */ key) {
  const { src, fa } = x.glyphs.goodGlyph(key) ?? {};
  if (src) return `<span class="acks-extras-glyph" data-glyph="${esc(src)}" aria-hidden="true"></span>`;
  return fa ? `<i class="${esc(fa)} fa-fw" aria-hidden="true"></i>` : "";
}

/** The Demand page of one route, from the maps its trader carries. */
function drawRouteDemand(/** @type {any} */ x, /** @type {any} */ app, /** @type {any} */ side) {
  const trader = traderOf(app);
  const maps = mapsOf(trader);
  const subject = side.dataset.subject;
  const mate = [...side.querySelectorAll('[data-action="readAt"]')].map((b) => b.dataset.uuid).find((uuid) => uuid !== subject);
  const at = (/** @type {any} */ uuid) => maps.find((m) => m.marketUuid === uuid);
  const reports = trader?.isOwner ? x.tradeObjects.objectsOf(trader.uuid).map((/** @type {any} */ item) => x.tradeObjects.plainReport(item)) : [];
  const { rows, unknown } = routeKnowledge({
    goods: trader ? x.merchandise.goodsFor(trader) : [],
    subject: at(subject)?.beliefs ?? [],
    mate: at(mate)?.beliefs ?? [],
    reports: reports.filter((/** @type {any} */ r) => r.marketUuid === subject),
    sharesOf: (/** @type {any} */ key) => x.demandRules.demandCategory({}, key, x.merchandise.demandSharesOf),
  });
  const cell = (/** @type {any} */ dm) => `<td class="acks-nums">${dm == null ? unseen() : demandText(dm)}</td>`;
  const body = side.querySelector(".acks-extras-routes__demand tbody");
  if (body) {
    drawHtml(body, rows.length
      ? rows.map((/** @type {any} */ r) => `<tr><th scope="row" data-tooltip-text="${esc(r.label)}">${glyphOf(x, r.key)} ${esc(r.label)}</th>${[r.mate, r.own, r.shift, r.now].map(cell).join("")}</tr>`).join("")
      : `<tr><td colspan="5">${esc(loc("nothingKnown"))}</td></tr>`);
    for (const el of body.querySelectorAll("[data-glyph]")) x.glyph.maskGlyph(el, el.dataset.glyph);
  }
  // the module counts the unknown goods, pages and sources by what the party knows.
  for (const el of side.querySelectorAll(":scope > p.is-quiet, :scope > .acks-extras-routes__pager")) el.remove();
  if (unknown && body) {
    const p = document.createElement("p");
    p.className = "is-quiet";
    drawHtml(p, `<i class="fa-solid fa-eye-slash" inert></i> ${esc(game.i18n.format("ACKS-MARKETS.routes.notKnownYet", { n: String(unknown) }))}`);
    body.closest("table").after(p);
  }
  const sources = side.querySelector(".acks-extras-routes__sources");
  if (!sources) return;
  const perDay = x.worldTime.secondsPerDay();
  const today = Math.floor(game.time.worldTime / perDay);
  drawHtml(sources, [subject, mate].filter(Boolean).map((uuid) => {
    const map = at(uuid);
    const days = map && Math.max(0, today - Math.floor(map.latest / perDay));
    const when = days ? game.i18n.format("ACKS-MARKETS.routes.daysAgo", { n: String(days) }) : game.i18n.localize("ACKS-MARKETS.routes.today");
    return `<dt>${esc(/** @type {any} */ (fromUuidSync(uuid, { strict: false }))?.name)}</dt><dd>${esc(map ? loc("source", { n: map.beliefs.length, when }) : loc("noMap"))}</dd>`;
  }).join(""));
}

/* ------------------------------ registration ------------------------------ */

/**
 * @param {() => Promise<any>} extras  loads the module's files
 */
export function registerPrivateWindows(extras) {
  /** @type {any} */
  let x = null;
  const load = async () => (x ??= await extras());
  Hooks.once("ready", () => load().catch((error) => { console.error(`${MODULE_ID} | private demand`, error); }));

  /** Redraw `el`, hidden until that is done; if it fails, `clear` takes the party's figures off it. */
  const redraw = async (/** @type {any} */ el, /** @type {any} */ draw, /** @type {any} */ clear) => {
    el.classList.add(HIDDEN);
    try {
      if (!x) await load();
      draw(x);
    } catch (error) {
      console.error(`${MODULE_ID} | private demand`, error);
      clear();
    }
    el.classList.remove(HIDDEN);
  };

  Hooks.on("renderApplicationV2", (/** @type {any} */ app, /** @type {any} */ html) => {
    if (game.user.isGM || html?.nodeType !== 1) return;
    if (app.document?.type === "character") {
      const heading = html.querySelector('[data-action="traderFlag"]')?.closest(".acks-extras-frame__rule");
      // A render that leaves this part alone has it redrawn already.
      if (heading && !heading.parentElement?.querySelector(`:scope > .${COMPARE_CLASS}`)) {
        redraw(heading.parentElement, (/** @type {any} */ files) => { drawResearch(files, app, heading); }, () => {
          while (heading.nextElementSibling) heading.nextElementSibling.remove();
        });
      }
    } else if (app.id?.startsWith?.("acks-extras-routes")) {
      const side = html.querySelector('[data-tab="demand"] .acks-extras-routes__side[data-subject]');
      if (side) redraw(side, (/** @type {any} */ files) => { drawRouteDemand(files, app, side); }, () => { side.replaceChildren(); });
    }
  });
}
