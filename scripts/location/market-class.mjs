/* global game, Hooks, foundry */
/**
 * A place's market class, stored on the place (`flags["acks-extras"].marketClass`)
 * and read from there by `LocationData.marketClass`, which every sheet and
 * market command asks. The class derives from the place's urban families by the
 * imported settlement table (RR 352), so a write of that table recomputes it on
 * every place with a market (the figure keeper), and a write of a place's
 * families or its Judge's override recomputes it on that place, on the seat that
 * made the write. A Judge's override is read before the stored class and is not
 * itself stored. A place the keeper has not reached holds no flag and reads the
 * table inside `peeking`.
 */
import { MODULE_ID, LOCATION_TYPE, FLAG_MARKET_CLASS } from "./constants.mjs";
import { StoredFigure, ABSENT } from "../lib/rules/stored-figure.mjs";
import { figureKeeper } from "../lib/rules/figure-keeper.mjs";
import { marketClassFromFamilies } from "../henchmen/rules/availability.mjs";
import { locationSets } from "./rules.mjs";
import { unset } from "../lib/util.mjs";

const FLAG_PATH = `flags.${MODULE_ID}.${FLAG_MARKET_CLASS}`;

/** The class a place's urban families derive: stored on every place that has a market. */
class PlaceMarketClassFigure extends StoredFigure {
  id = "placeMarketClass";

  /** Raised from 1 so the first `ready` of a world updated to this figure stores it on the places it holds. */
  version = 2;

  tables = { settlement: ["marketClassByFamilies"] };

  /** The families' class is unknown without the table, so a world with none imported holds no stored class. */
  absent = ABSENT.STRIP;

  targets() {
    return (game.actors ?? []).filter((actor) => actor.type === LOCATION_TYPE);
  }

  /** The derived class (null where unknown), or undefined for a place with no market. */
  compute(place) {
    const market = place?.system?.market;
    if (!market) return undefined;
    if (market.urbanFamilies === null || market.urbanFamilies === undefined) return null;
    return marketClassFromFamilies(market.urbanFamilies);
  }

  read(place) {
    return place?.flags?.[MODULE_ID]?.[FLAG_MARKET_CLASS];
  }

  differs(place, value) {
    return (this.read(place) ?? null) !== (value ?? null);
  }

  update(place, value) {
    if (value === undefined) return this.read(place) === undefined ? null : { [FLAG_PATH]: unset() };
    return this.read(place) === value ? null : { [FLAG_PATH]: value };
  }
}

/** The place class figure, registered with the keeper. */
export const placeClassFigure = figureKeeper.register(new PlaceMarketClassFigure());

/**
 * Store a place's derived class where it differs from what the place holds. An
 * entry of the `class` set: the settlement table loads first, and where it did
 * not load nothing is written.
 */
const settlePlaceClass = locationSets.class.command(async function settlePlaceClass(place) {
  const value = placeClassFigure.compute(place);
  if (value === undefined || !placeClassFigure.differs(place, value)) return;
  const data = placeClassFigure.update(place, value);
  if (data) await place.update(data);
}, { refuse: () => null });

/** Whether a place's data change touches an input of its class: the families counted or the Judge's override. */
const touchesClass = (changes) => {
  const market = foundry.utils.getProperty(changes, "system.market");
  return !!market && typeof market === "object" && ("urbanFamilies" in market || "marketClassOverride" in market);
};

/**
 * Hook a place's creation and its update to the figure: the seat that wrote
 * the families (or created the place with them) stores the class they derive.
 * Registered once, at `init`.
 */
export function installPlaceClass() {
  const mine = (userId) => userId === game.userId;
  const settle = (place) => settlePlaceClass(place).catch((err) => console.error(`${MODULE_ID} | a place's market class could not be stored`, err));
  Hooks.on("createActor", (place, _options, userId) => {
    if (place.type === LOCATION_TYPE && mine(userId) && place.system?.market?.urbanFamilies != null) void settle(place);
  });
  Hooks.on("updateActor", (place, changes, _options, userId) => {
    if (place.type === LOCATION_TYPE && mine(userId) && touchesClass(changes)) void settle(place);
  });
}
