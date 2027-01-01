// @ts-check
/**
 * A trader's cargo: every load of trade goods they own, wherever it lies, and
 * moving it between their packs, their companions, the vehicles and the
 * warehouse. The loads are the module's own items (one unit, one stone), so
 * they can be dragged from sheet to sheet as well; this does it from the desk.
 */
import { moveSpec } from "./floor-logic.mjs";

const VEHICLE = "acks-extras.vehicle";

/** Vehicles whose hold this seat may trade out of: those entered with, and the players' others. */
function vehiclesFor(/** @type {any} */ x, /** @type {any} */ venture) {
  const entered = venture?.entered ? x.ventures.ventureVehicles(venture) : [];
  const others = game.actors.filter((/** @type {any} */ a) => a.type === VEHICLE && a.isOwner && a.hasPlayerOwner);
  return [...new Set([...entered, ...others])];
}

/** The loads a holder has for this trader, by good. */
function loadsIn(/** @type {any} */ x, /** @type {any} */ holder, /** @type {any} */ traderUuid) {
  const keys = new Set();
  for (const item of holder.items ?? []) {
    const flag = item.getFlag?.("acks-extras", "markets");
    if (flag?.merchandise && flag.category) keys.add(flag.category);
  }
  return [...keys].map((key) => ({ key, stacks: x.ventures.loadStacks(holder, key, traderUuid) })).filter((l) => l.stacks.length);
}

const roomIn = (/** @type {any} */ x, /** @type {any} */ holder) => {
  const free = holder.type === VEHICLE ? x.hold.holdOf(holder)?.free : null;
  return free == null ? null : Math.max(0, Math.floor(free));
};

/**
 * Where a trader's goods lie and could lie.
 * @returns {{holders: {uuid: string, name: string, kind: string, free: number | null}[], loads: any[]}}
 */
export function cargoOf(/** @type {any} */ x, /** @type {any} */ location, /** @type {any} */ trader, /** @type {any} */ venture) {
  const store = x.warehouses.warehouseRoom(location, trader.uuid);
  const companions = x.parties.partyMembers(x.parties.partyOf(trader).id).filter((/** @type {any} */ a) => a !== trader && a.isOwner);
  const holders = [
    { doc: trader, kind: "packs", free: null },
    ...companions.map((/** @type {any} */ doc) => ({ doc, kind: "packs", free: null })),
    ...vehiclesFor(x, venture).map((doc) => ({ doc, kind: "vehicle", free: roomIn(x, doc) })),
    ...(store.stones ? [{ doc: location, kind: "store", free: store.free }] : []),
  ];
  /** @type {any} */
  const loads = [];
  for (const { doc, kind } of holders) {
    // A companion's own goods are theirs to trade: only what the trader could sell or carry is listed.
    if (kind === "packs" && doc !== trader) continue;
    for (const { key, stacks } of loadsIn(x, doc, trader.uuid)) {
      const good = x.merchandise.merchandiseFor(key);
      if (!good) continue;
      const stones = stacks.reduce((/** @type {any} */ n, /** @type {any} */ i) => n + Math.max(0, x.itemModel.stackCountOf(i) ?? 0), 0);
      if (stones > 0) loads.push({ key, label: good.label, holderUuid: doc.uuid, stones, costCp: x.loadCost.meanCostCp(stacks, good) });
    }
  }
  return { holders: holders.map(({ doc, kind, free }) => ({ uuid: doc.uuid, name: doc.name, kind, free })), loads };
}

/** Move whole stones of one good from one holder to another. Refusals come back as a key for the caller to say. */
/**
 * @param {any} x
 * @param {any} o
 * @returns {Promise<any>}
 */
export async function moveCargo(x, { from, to, category, stones, trader, location }) {
  if (!from || !to || from === to) return { ok: false, reason: "same" };
  const free = to === location ? x.warehouses.warehouseRoom(location, trader.uuid).free : roomIn(x, to);
  if (free != null && stones > free) return { ok: false, reason: "noRoom", free, name: to.name };
  const { isProvider, stash, retrieve, moveStored, handOver } = x.storage;
  // A place that stores goods stamps them with whoever hands them in: that must be the trader, not a wagon.
  if (isProvider(to) && !isProvider(from) && from !== trader) {
    const first = await moveCargo(x, { from, to: trader, category, stones, trader, location });
    return first.ok ? moveCargo(x, { from: trader, to, category, stones, trader, location }) : first;
  }
  const stacks = x.ventures.loadStacks(from, category, trader.uuid).map((/** @type {any} */ i) => ({ id: i.id, qty: x.itemModel.stackCountOf(i) ?? 0 }));
  const drawn = x.arbitrage.planLoadDraw(stacks, stones);
  if (drawn.short) return { ok: false, reason: "short", held: drawn.held };
  const spec = moveSpec(stacks, drawn);
  const move = isProvider(to) ? (isProvider(from) ? moveStored : stash) : isProvider(from) ? retrieve : handOver;
  const result = await move(from, to, spec);
  // the module says its own refusals.
  return result?.ok ? { ok: true } : { ok: false, reason: "told" };
}
