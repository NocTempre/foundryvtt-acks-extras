// @ts-check
/** The Actors tab's New market button: a place with a market, its class left for its maker to set. */
import { LANG } from "../constants.mjs";
import { LOCATION_TYPE } from "../../location/constants.mjs";
import { emptyMarket } from "../../location/data/location-data.mjs";
import { elementOf, makeLoc } from "../../lib/util.mjs";

const loc = makeLoc(LANG);

const BUTTON = "acks-extras-markets-new";

/** @typedef {{sheet: {tabGroups: Record<string, string>, render: (options: object) => Promise<unknown>} | null}} MadePlace */

/** Make the place and open it on its Settings tab, where its class is set. */
async function makeMarket() {
  const data = { name: loc("newMarket.name"), type: LOCATION_TYPE, system: { market: emptyMarket() } };
  const place = /** @type {MadePlace | undefined} */ (/** @type {unknown} */ (await Actor.create(/** @type {never} */ (data))));
  if (!place?.sheet) return;
  place.sheet.tabGroups["primary"] = "gmSettings";
  await place.sheet.render({ force: true });
}

/** Put the button on the Actors directory for a seat that may create actors. Called once, at init. */
export function installNewMarket() {
  Hooks.on("renderActorDirectory", (_app, element) => {
    const root = elementOf(element);
    if (!root || !game.user.can("ACTOR_CREATE") || root.querySelector(`.${BUTTON}`)) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = BUTTON;
    const icon = document.createElement("i");
    icon.className = "fa-solid fa-store";
    icon.setAttribute("aria-hidden", "true");
    button.append(icon, ` ${loc("newMarket.button")}`);
    button.dataset["tooltip"] = loc("newMarket.tip");
    button.addEventListener("click", () => {
      void makeMarket();
    });
    (root.querySelector(".header-actions") ?? root.querySelector(".directory-header") ?? root).append(button);
  });
}
