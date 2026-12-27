// @ts-check
/* global game, ui, ChatMessage, fromUuid */
/**
 * The Monopolies page of a domain's window (RR 345-346): the charters the
 * domain holds, each with its goods, who trades under it and its two figures,
 * the markets they count in, and the charters its lord's seat has granted to
 * the vassals below. A charter is a favor, so it stands on Favors as well.
 */
import { DOMAIN_TYPE, LANG_PREFIX } from "../constants.mjs";
import { termsOf } from "../charter-logic.mjs";
import { changeCharter, chartersOf, clashesFor, grantCharter, inRealm, printedCharter, revokeCharter } from "../charters.mjs";
import { isDomain, rulerNameOf, seenVassalsOf, vassalsOf } from "../domains.mjs";
import { loyaltyAsked } from "./favor-board.mjs";
import { actorSocket } from "../../lib/actor-socket.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { socketListView, socketView } from "../../lib/document-socket.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { postInChatMode } from "../../lib/roll-audience.mjs";
import { renderRollCard } from "../../lib/roll-card.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { glyphOf, goodSocket } from "../../markets/apps/route-sockets.mjs";
import { merchandiseCatalog, merchandiseFor } from "../../markets/engine/merchandise.mjs";
import { openMarkets } from "../../markets/engine/trade-routes.mjs";

/** @typedef {import("../month.mjs").DomainActor} DomainActor */
/** @typedef {import("../charters.mjs").Granted} Granted */
/** @typedef {import("../../lib/document-socket.mjs").Socket} Socket */
/** @typedef {import("../../markets/apps/route-sockets.mjs").Good} Good */
/** @typedef {{actor: DomainActor, isEditable: boolean, submit: () => Promise<unknown>}} Sheet */

const CHARTER_PREFIX = `${LANG_PREFIX}.charter`;
const loc = makeLoc(CHARTER_PREFIX);

const goodsKey = (/** @type {string} */ id) => `charterGoods-${id}`;
const holderKey = (/** @type {string} */ id) => `charterHolder-${id}`;

/** @type {(key: string) => Good | null} */
const goodAt = (key) => /** @type {Good | null} */ (merchandiseFor(key));

/** @type {(goods: string[]) => string} */
const goodNames = (goods) => goods.map((key) => goodAt(key)?.label ?? key).join(", ") || loc("noGoods");

/**
 * One charter as the page draws it.
 * @param {DomainActor} domain
 * @param {Granted} granted
 * @param {boolean} editable
 */
function charterRow(domain, { id, label, charter }, editable) {
  const printed = termsOf({ volume: null, steps: null }, printedCharter());
  const goods = charter.goods.map((key) => ({ uuid: goodAt(key)?.uuid ?? key, name: goodAt(key)?.label ?? key, glyph: glyphOf(key) }));
  const { rulerUuid } = domain.system;
  return {
    id, label, index: domain.system.favors.findIndex((favor) => favor.id === id), volume: charter.volume, steps: charter.steps, printed,
    volumeByHand: charter.volume !== null, stepsByHand: charter.steps !== null,
    goods: socketListView({ key: goodsKey(id), legend: loc("goods"), icon: "", hint: loc("dropGood"), editable, listed: true, rows: goods }),
    holder: socketView({ key: holderKey(id), legend: loc("holder"), uuid: charter.holderUuid || rulerUuid, word: String(rulerNameOf(domain)), hint: loc("dropHolder"), editable, removable: charter.holderUuid !== "", listed: true }),
  };
}

/**
 * What the page draws.
 * @param {DomainActor} domain
 * @param {boolean} editable
 */
export function charterView(domain, editable) {
  const charters = chartersOf(domain).map((granted) => charterRow(domain, granted, editable));
  const seen = charters.length === 0 ? [] : openMarkets().filter((place) => /** @type {Actor} */ (/** @type {unknown} */ (place)).testUserPermission(/** @type {never} */ (game.user), "LIMITED") && inRealm(domain, place));
  const vassals = /** @type {DomainActor[]} */ (/** @type {unknown} */ (seenVassalsOf(domain)));
  return {
    charters, markets: seen.map(({ uuid, name }) => ({ uuid, name })),
    granted: vassals.flatMap((vassal) => chartersOf(vassal).map(({ id, charter }) => ({ id, uuid: vassal.uuid, name: vassal.name, goods: goodNames(charter.goods), canRevoke: editable && vassal.isOwner }))),
    grant: editable ? socketView({ key: "grantCharter", legend: loc("grant"), icon: "fa-stamp", hint: loc("dropVassal"), listed: true }) : null,
  };
}

/**
 * Add a good to a charter. What stands against it stops a player and is put to the Judge.
 * @param {Sheet} sheet
 * @param {string} id
 * @param {string} good
 */
async function addGood({ actor, submit }, id, good) {
  const clashes = clashesFor(actor, good);
  const why = clashes.map((clash) => loc(`clash.${clash}`, { good: goodNames([good]) })).join(" ");
  if (why && !game.user.isGM) {
    notifyGuidance("warn", why);
    return;
  }
  if (why && !(await confirmDelete({ title: loc("clash.title"), text: `${why} ${loc("clash.ask")}`, yes: loc("clash.yes"), always: true }))) return;
  await submit();
  await changeCharter(actor, id, ({ goods }) => ({ goods: [...new Set([...goods, good])] }));
}

/**
 * The page's sockets, by their keys.
 * @param {Sheet} sheet
 * @returns {Record<string, Socket>}
 */
export function charterSockets(sheet) {
  const { actor } = sheet;
  const seat = { actor, isEditable: sheet.isEditable, submit: () => sheet.submit() };
  const change = async (/** @type {string} */ id, /** @type {Parameters<typeof changeCharter>[2]} */ how) => {
    await sheet.submit();
    await changeCharter(actor, id, how);
  };
  /** @type {[string, Socket][]} */
  const rows = chartersOf(actor).flatMap(({ id, charter }) => [
    [goodsKey(id), {
      ...goodSocket(() => /** @type {Good[]} */ (merchandiseCatalog()).filter(({ key }) => !charter.goods.includes(key)), (key) => (key ? addGood(seat, id, key) : undefined)),
      remove: (/** @type {number} */ at) => change(id, ({ goods }) => ({ goods: goods.filter((_, i) => i !== at) })),
    }],
    [holderKey(id), actorSocket({ write: (uuid) => change(id, () => ({ holderUuid: uuid === actor.system.rulerUuid ? "" : uuid })) })],
  ]);
  const vassals = new Set(/** @type {DomainActor[]} */ (/** @type {unknown} */ (vassalsOf(actor))).map(({ uuid }) => uuid));
  return Object.fromEntries([...rows, ["grantCharter", actorSocket({
    takes: (doc) => vassals.has(doc.uuid ?? ""), refusal: loc("notAVassal"), types: [DOMAIN_TYPE], fits: (domain) => vassals.has(domain.uuid) && domain.isOwner,
    write: (_uuid, doc) => grantTo(/** @type {DomainActor} */ (doc)),
  })]]);
}

/**
 * Grant a vassal a charter and open its page, where the goods are chosen.
 * @param {DomainActor} vassal
 */
async function grantTo(vassal) {
  if (!vassal.isOwner) {
    notifyGuidance("warn", makeLoc(LANG_PREFIX)("sheet.notOwner", { name: vassal.name }));
    return;
  }
  await grantCharter(vassal, loc("name"));
  ui.notifications.info(loc("granted", { name: vassal.name }));
  const sheet = /** @type {{render: (options: object) => Promise<unknown>, changeTab: (tab: string, group: string) => void}} */ (/** @type {unknown} */ (vassal.sheet));
  await sheet.render({ force: true });
  sheet.changeTab("monopolies", "primary");
}

/**
 * End a charter once the seat says so, and tell what the duties left ask of the vassal's loyalty.
 * @param {DomainActor} domain
 * @param {string} id
 */
async function revoke(domain, id) {
  const held = chartersOf(domain).find((granted) => granted.id === id);
  if (!held) return;
  const goods = goodNames(held.charter.goods);
  if (!(await confirmDelete({ title: loc("revoke"), text: loc("revokeAsk", { goods, name: domain.name }), yes: loc("revoke"), always: true }))) return;
  await revokeCharter(domain, id);
  const { lines, buttons } = loyaltyAsked(domain, loc("reason", { goods }));
  const content = renderRollCard({
    title: loc("revoked"), subtitle: domain.name,
    sections: [{ rows: [{ name: held.label || loc("name"), detail: goods, total: "", outcome: loc("ended") }] }],
    lines: [loc("endedLine"), ...lines, loc("cite")], buttons,
  });
  await postInChatMode(/** @type {never} */ ({ content, speaker: ChatMessage.getSpeaker({ actor: domain }) }));
}

/** The presses of the page; AppV2 calls each with the sheet as `this`. */
export const CHARTER_ACTIONS = {
  /** @this {Sheet} */
  async addCharter() {
    if (!this.isEditable) return;
    await this.submit();
    await grantCharter(this.actor, loc("name"));
  },
  /**
   * @this {Sheet}
   * @param {Event} _event
   * @param {HTMLElement} target `data-uuid` names a vassal's charter, else it is this domain's own
   */
  async revokeCharter(_event, target) {
    const { id = "", uuid = "" } = target.dataset;
    if (!this.isEditable) return;
    await this.submit();
    const domain = uuid ? /** @type {DomainActor | null} */ (/** @type {unknown} */ (await fromUuid(/** @type {never} */ (uuid)))) : this.actor;
    if (isDomain(domain) && domain?.isOwner) await revoke(domain, id);
  },
};
