// @ts-check
/**
 * The Judge says what a character learns of a market's demand.
 *
 * An assessment whose result is "expertise" tells a trader only of goods they
 * know by trade, and no program can say what those are. The module matches
 * goods to proficiencies of the same name; this gives the Judge the rest, on a
 * card with a button to choose them, the likely ones ticked. The same window
 * opens from the Ventures tab at any time.
 */
import { automated } from "../lib/automations.mjs";
import { afterPress } from "../lib/press-safe-change.mjs";
import { drawHtml } from "./draw.mjs";
import { MODULE_ID, LANG } from "./constants.mjs";
import { isMarket } from "./places.mjs";
import { likelyExpertise } from "./expertise-logic.mjs";
import { rankOf } from "../lib/capabilities.mjs";
import { dmText } from "./market-map-logic.mjs";
import { mapOf, revealDemand } from "./market-map.mjs";

const CARD = "revealDemand";
/** @type {(key: string, data?: any) => string} */
const loc = (key, data) => game.i18n.format(`${LANG}.reveal.${key}`, data ?? {});
const esc = (/** @type {any} */ s) => foundry.utils.escapeHTML(String(s ?? ""));

/** @type {any} */
let extras = null;

/** The goods a character is likely expert in: what their proficiencies suggest, each with why. */
function suggested(/** @type {any} */ x, /** @type {any} */ actor) {
  const catalog = x.merchandise.goodsFor(actor);
  const abilities = [...actor.items].filter((i) => i.type === "ability").map((i) => ({ name: i.name, rank: Number(rankOf(actor, i)) || 1 }));
  const why = new Map();
  for (const [key, list] of likelyExpertise(abilities, catalog)) why.set(key, list.map((a) => loc("rank", { name: a.name, rank: a.rank })).join(", "));
  return why;
}

/** The goods as ticks, by tier, with the true figure beside each and what the character already knows. */
function goodsHtml(/** @type {any} */ x, /** @type {any} */ location, /** @type {any} */ actor, /** @type {any} */ why) {
  const known = mapOf(actor, location).entries ?? {};
  const row = (/** @type {any} */ m) => {
    const dm = x.merchandise.demandFor(location.system.market.goods, m.key);
    const had = known[m.key];
    const already = had && Number(had.dm) === dm;
    const note = [why.get(m.key) ?? "", had ? loc(already ? "knows" : "believes", { dm: dmText(had.dm) }) : ""].filter(Boolean).join(" · ");
    return `<label class="acks-marketplace-reveal-good${why.has(m.key) ? " is-likely" : ""}${already ? " is-known" : ""}"><input type="checkbox" name="good" value="${esc(m.key)}"${why.has(m.key) && !already ? " checked" : ""}><span class="acks-marketplace-reveal-name">${esc(m.label)}${note ? `<small>${esc(note)}</small>` : ""}</span><strong class="${dm > 0 ? "is-up" : dm < 0 ? "is-down" : ""}">${esc(dmText(dm))}</strong></label>`;
  };
  const catalog = x.merchandise.goodsFor(actor);
  return ["common", "precious"].map((tier) => `<fieldset><legend>${esc(game.i18n.localize(`${LANG}.ventures.tier.${tier}`))}</legend>${catalog.filter((/** @type {any} */ m) => (m.tier === "precious" ? "precious" : "common") === tier).map(row).join("")}</fieldset>`).join("");
}

/** The Judge picks goods for a character to learn. */
export async function openReveal(/** @type {any} */ location, /** @type {any} */ actor = null) {
  if (!game.user.isGM) return false;
  const x = await extras();
  await x.rules.marketSets.catalogue.load();
  const people = game.actors.filter((a) => a.type === "character" && (a.hasPlayerOwner || a === actor)).sort((a, b) => a.name.localeCompare(b.name));
  const who = actor ?? people[0];
  if (!who) return false;
  const body = (/** @type {any} */ a) => goodsHtml(x, location, a, suggested(x, a));
  const content = `<div class="acks-marketplace-reveal"><p>${esc(loc("body", { market: location.name }))}</p>
    <div class="form-group"><label>${esc(loc("to"))}</label><select name="who">${people.map((a) => `<option value="${esc(a.uuid)}"${a === who ? " selected" : ""}>${esc(a.name)}</option>`).join("")}</select></div>
    <div class="acks-marketplace-reveal-tools"><button type="button" data-tick="all">${esc(loc("all"))}</button><button type="button" data-tick="none">${esc(loc("clear"))}</button></div>
    <div class="acks-marketplace-reveal-goods">${body(who)}</div></div>`;
  const picked = await foundry.applications.api.DialogV2.prompt({
    window: { title: loc("title", { market: location.name }), icon: "fas fa-eye" },
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-win--wide"],
    content,
    render: (/** @type {any} */ _event, /** @type {any} */ dialog) => {
      const root = dialog.element.querySelector(".acks-marketplace-reveal");
      const goods = root.querySelector(".acks-marketplace-reveal-goods");
      const calm = afterPress(root);
      root.querySelector("select").addEventListener("change", (/** @type {any} */ event) => {
        calm(() => { drawHtml(goods, body(fromUuidSync(event.target.value))); });
      });
      root.querySelector(".acks-marketplace-reveal-tools").addEventListener("click", (/** @type {any} */ event) => {
        const tick = event.target.closest("[data-tick]")?.dataset.tick;
        if (tick) for (const box of goods.querySelectorAll("input")) box.checked = tick === "all";
      });
    },
    ok: { label: loc("send"), icon: "fas fa-eye", callback: (/** @type {any} */ _e, /** @type {any} */ button) => ({ who: button.form.elements.who.value, goods: [...button.form.querySelectorAll('input[name="good"]:checked')].map((el) => el.value) }) },
    rejectClose: false,
  });
  if (!picked?.goods?.length) return false;
  return revealDemand(x, location, picked.goods, fromUuidSync(picked.who), { source: "judge" });
}

/** An expertise result: the Judge is asked which goods the character knows by trade. */
async function onExpertise(/** @type {any} */ location, /** @type {any} */ actor) {
  const x = await extras();
  await x.rules.marketSets.catalogue.load();
  const likely = [...suggested(x, actor).keys()].map((key) => x.merchandise.merchandiseFor(key)?.label ?? key);
  await ChatMessage.create({
    whisper: ChatMessage.getWhisperRecipients("GM").map((u) => u.id),
    speaker: { alias: location.name },
    content: `<div class="acks-marketplace-reveal-card"><p><strong>${esc(loc("cardTitle", { name: actor.name, market: location.name }))}</strong></p><p>${esc(likely.length ? loc("cardLikely", { goods: likely.join(", ") }) : loc("cardNone", { name: actor.name }))}</p></div>`,
    flags: { [MODULE_ID]: { [CARD]: { locationUuid: location.uuid, actorUuid: actor.uuid } } },
  });
}

/** @param {() => Promise<any>} files the module's files, as the Ventures tab loads them */
export function registerReveal(files) {
  extras = files;
  Hooks.on("preUpdateActor", automated("marketplaceFloor", (/** @type {any} */ actor, /** @type {any} */ changes, /** @type {any} */ options) => {
    const log = changes.system?.market?.marketLog;
    if (!Array.isArray(log) || !isMarket(actor)) return;
    const old = actor.system.market.marketLog ?? [];
    const t = Math.floor(game.time.worldTime);
    const fresh = log.filter((r) => r.type === "ventureAssessed" && r.time >= t && /: assessment expertise \(/u.test(r.note ?? "") && old.every((/** @type {any} */ o) => !(o.type === r.type && o.time === r.time && o.note === r.note)));
    if (fresh.length) options.acksExtrasMarketplaceExpertise = fresh.map((r) => r.actorUuid);
  }));
  Hooks.on("updateActor", automated("marketplaceFloor", (/** @type {any} */ location, /** @type {any} */ _changes, /** @type {any} */ options, /** @type {any} */ userId) => {
    if (userId !== game.user.id || !options.acksExtrasMarketplaceExpertise || !game.user.isGM) return;
    for (const uuid of options.acksExtrasMarketplaceExpertise) {
      const actor = fromUuidSync(uuid);
      if (actor) onExpertise(location, actor).catch((error) => { console.error(`${MODULE_ID} | what a trader's expertise tells them`, error); });
    }
  }));
  Hooks.on("renderChatMessageHTML", (/** @type {any} */ message, /** @type {any} */ html) => {
    const card = message.getFlag(MODULE_ID, CARD);
    const box = html.querySelector?.(".acks-marketplace-reveal-card");
    if (!card || !box || !game.user.isGM) return;
    const button = document.createElement("button");
    button.type = "button";
    drawHtml(button, `<i class="fas fa-eye" inert></i> ${esc(loc("open"))}`);
    button.addEventListener("click", () => {
      /** @type {any} */
      const location = fromUuidSync(card.locationUuid);
      /** @type {any} */
      const actor = fromUuidSync(card.actorUuid);
      if (location && actor) openReveal(location, actor);
    });
    box.append(button);
  });
}
