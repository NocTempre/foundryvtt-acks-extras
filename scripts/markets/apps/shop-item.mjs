// @ts-check
/**
 * The window a shop row opens: the item's picture, price, stock, weight and
 * description, with the row's own actions. The item's facts are drawn only for
 * a seat that may observe the document and that its sheet hides nothing from.
 */
import { MODULE_ID, LANG } from "../constants.mjs";
import { passAction } from "../../lib/greyed.mjs";
import { stoneLabel } from "../../lib/figure-text.mjs";
import { enrichFor } from "../../lib/secrets.mjs";
import { keyboardButtons } from "../../lib/tab-keys.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { effectsConcealed } from "../../equipment/item-sheet/snapshot.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

const loc = makeLoc(LANG);

/**
 * @typedef {import("./shop-browser.mjs").TradeRow & {priceLabel: string, priceTip: string, shelfLabel: string, availabilityTip: string}} ShopRow
 * @typedef {{id: string | null, name: string, system: {market: {goods: object}}, items: {get: (id: string) => unknown}}} ShopPlace
 * @typedef {{img?: string, system: {weight6?: number, description?: string}, sheet: {render: (options: object) => unknown} | null, testUserPermission: (user: unknown, level: string) => boolean}} ShopDocument
 * @typedef {(this: ItemSheetHost, event: Event, target: HTMLElement) => unknown} RowAction
 * @typedef {{actor: ShopPlace, options: {actions: Record<string, unknown>}, _tradeRows?: ShopRow[], _shopItems?: Set<OpenItem>, _whySearch?: string}} ItemSheetHost
 * @typedef {{row: ShopRow | undefined, render: () => unknown, close: () => unknown}} OpenItem  an open row window, as the sheet keeps it
 */

/** The radix an unsafe character of a row's key is spelled in, in a window id. */
const HEX = 16;

/** @type {(row: ShopRow | undefined, whySearch: string) => string} why the window's grey buttons are grey: Buy's reason, then the search's where it is offered */
const greyedFor = (row, whySearch) => [row?.whyBuy, row?.canBuy ? "" : whySearch].filter(Boolean).join(" ");

/** One shop row's window. It reads the row from the sheet at each draw, so a sale made beside it shows. */
class ShopItemWindow extends HandlebarsApplicationMixin(ApplicationV2) {
  /** @override */
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-markets-shop-item", "acks-extras-win--prompt"],
    position: { height: /** @type {const} */ ("auto") },
    window: { resizable: true },
    actions: { shopAct: /** @type {never} */ (passAction(ShopItemWindow.#onAct)), shopOpenItem: ShopItemWindow.#onOpenItem },
  };

  /** @override */
  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/markets/shop-item.hbs`, scrollable: [""] },
    footer: { template: `modules/${MODULE_ID}/templates/markets/shop-item-footer.hbs` },
  };

  /** @type {ItemSheetHost} */
  #sheet;

  /** @type {string} */
  #rowKey;

  /** @type {ShopDocument | null} */
  #item = null;

  /**
   * @param {{sheet: ItemSheetHost, rowKey: string, id: string}} opts
   */
  constructor({ sheet, rowKey, id }) {
    super({ id });
    this.#sheet = sheet;
    this.#rowKey = rowKey;
  }

  /** The row as the sheet last prepared it, or undefined once the shop no longer lists it. */
  get row() {
    return this.#sheet._tradeRows?.find((r) => r.rowKey === this.#rowKey);
  }

  /** @override */
  get title() {
    return loc("shop.itemTitle", { name: this.row?.name ?? "", location: this.#sheet.actor.name });
  }

  /** @override */
  async _prepareContext(/** @type {foundry.applications.api.ApplicationV2.RenderOptions & {isFirstRender: boolean}} */ options) {
    const context = await super._prepareContext(options);
    const row = this.row;
    const doc = row?.held
      ? this.#sheet.actor.items.get(row.heldItemId ?? "")
      : await fromUuid(row?.sourceUuid ?? "").catch(() => null);
    const item = /** @type {ShopDocument | null} */ (/** @type {unknown} */ (doc ?? null));
    const gm = game.user.isGM;
    const whySearch = this.#sheet._whySearch ?? "";
    this.#item = item && (gm || (item.testUserPermission(game.user, "OBSERVER") && !effectsConcealed(/** @type {Parameters<typeof effectsConcealed>[0]} */ (/** @type {unknown} */ (item)), { gm }))) ? item : null;
    return Object.assign(context, {
      headed: { name: this.title, img: this.#item?.img, icon: "fa-solid fa-store" },
      row,
      rowKey: this.#rowKey,
      whySearch,
      why: greyedFor(row, whySearch),
      item: this.#item,
      weightLabel: stoneLabel(this.#item?.system.weight6),
      description: this.#item ? await enrichFor(/** @type {Parameters<typeof enrichFor>[0]} */ (/** @type {unknown} */ (this.#item)), this.#item.system.description) : "",
    });
  }

  /** @override */
  async _onFirstRender(/** @type {foundry.applications.api.ApplicationV2.RenderContext} */ context, /** @type {foundry.applications.api.ApplicationV2.RenderOptions} */ options) {
    await super._onFirstRender(context, options);
    this.#sheet._shopItems ??= new Set();
    this.#sheet._shopItems.add(this);
    keyboardButtons(this.element);
  }

  /** @override */
  _onClose(/** @type {never} */ options) {
    void super._onClose(options);
    this.#sheet._shopItems?.delete(this);
  }

  /**
   * Run the sheet's own row action the button names; the button carries the row's key as a row's does.
   * @this {ShopItemWindow}
   * @param {Event} event
   * @param {HTMLElement} target
   */
  static #onAct(event, target) {
    const action = /** @type {RowAction | {handler: RowAction} | undefined} */ (this.#sheet.options.actions[target.getAttribute("data-act") ?? ""]);
    (typeof action === "object" ? action.handler : action)?.call(this.#sheet, event, target);
  }

  /**
   * Open the item's own sheet.
   * @this {ShopItemWindow}
   */
  static #onOpenItem() {
    void this.#item?.sheet?.render({ force: true });
  }
}

/**
 * The Trade tab's `openShopItem` action: open the window of the row the button
 * names, or bring forward the one already open.
 * @this {ItemSheetHost}
 * @param {Event} _event
 * @param {HTMLElement} target
 */
export function openShopItem(_event, target) {
  const rowKey = target.getAttribute("data-key") ?? "";
  const safe = rowKey.replaceAll(/[^\w-]/gu, (c) => `_${c.codePointAt(0)?.toString(HEX)}`);
  const id = `${MODULE_ID}-shop-item-${this.actor.id}-${safe}`;
  const open = foundry.applications.instances.get(id);
  if (open) open.bringToFront();
  else void new ShopItemWindow({ sheet: this, rowKey, id }).render({ force: true });
}

/**
 * Redraw the sheet's open item windows after it redraws; one whose row has
 * left the shop closes.
 * @param {ItemSheetHost} sheet
 */
export function refreshShopItems(sheet) {
  for (const app of sheet._shopItems ?? []) {
    if (app.row) app.render();
    else app.close();
  }
}
