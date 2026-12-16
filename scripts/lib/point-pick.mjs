// @ts-check
/* global canvas, document, Hooks, PIXI */
/**
 * A seat's one click on a point of the scene in view: `pickPoint` arms the shared
 * pointer catcher (`pointer-catcher.mjs`) over the board, so a press never reaches
 * a token or a control beneath it. A left press answers `{sceneId, x, y}` in scene
 * coordinates; a right press or Escape cancels. A banner on the page says what to
 * press (its words are the caller's). Nothing is written, and the catcher, the key
 * listener and the banner are gone by the time the answer arrives; a scene torn
 * down under the pick cancels it.
 */
import { MODULE_ID } from "./constants.mjs";
import { buildPointerCatcher } from "./pointer-catcher.mjs";

/**
 * A pointer position as a scene point: rounded to a whole unit, or null where
 * either coordinate is no number.
 *
 * @param {{x: number, y: number}|null|undefined} local
 * @returns {{x: number, y: number}|null}
 */
export function scenePoint(local) {
  const x = Number(local?.x);
  const y = Number(local?.y);
  return Number.isFinite(x) && Number.isFinite(y) ? { x: Math.round(x), y: Math.round(y) } : null;
}

/** @typedef {{sceneId: string | null, x: number, y: number} | null} Pick  The picked point, or null for a cancel. */

/**
 * The pick in progress, ended when another opens.
 * @type {((answer: Pick) => void) | null}
 */
let active = null;

/**
 * The board canvas, or undefined before the page has one, which the platform's types do not allow for.
 * @returns {typeof canvas | undefined}
 */
function board() {
  return typeof canvas === "undefined" ? undefined : canvas;
}

/**
 * Pick a point on the scene in view.
 *
 * @param {{text?: {banner?: string, tip?: string}}} [o] the page's words: the banner and its tooltip
 * @returns {Promise<Pick>} the point, or null for a cancel or a board that is not up
 */
export function pickPoint({ text = {} } = {}) {
  const view = board();
  const scene = view?.scene;
  const stage = view?.stage;
  if (!scene || !stage || !view.app) return Promise.resolve(null);
  active?.(null);
  const container = stage.addChild(new PIXI.Container());
  const banner = document.createElement("div");
  banner.className = "acks-extras-pick-banner";
  banner.setAttribute("role", "status");
  const tag = document.createElement("span");
  tag.className = "acks-tag";
  tag.textContent = text.banner ?? "";
  if (text.tip) tag.dataset["tooltipText"] = text.tip;
  banner.appendChild(tag);
  document.body.appendChild(banner);
  /** @type {number | null} */
  let hook = null;
  /** @type {((ev: KeyboardEvent) => void) | null} */
  let onKey = null;
  return new Promise((resolve) => {
    let finished = false;
    /** @param {Pick} answer */
    const finish = (answer) => {
      if (finished) return;
      finished = true;
      if (active === finish) active = null;
      if (onKey) document.removeEventListener("keydown", onKey, true);
      if (hook !== null) Hooks.off("canvasTearDown", hook);
      banner.remove();
      board()?.stage?.removeChild(container);
      container.destroy({ children: true });
      resolve(answer);
    };
    active = finish;
    try {
      buildPointerCatcher(container, {
        down: (ev) => {
          ev.stopPropagation();
          if (ev.button === 2) {
            finish(null);
            return;
          }
          if (ev.button !== 0) return;
          const point = scenePoint(ev.getLocalPosition(stage));
          if (point) finish({ sceneId: scene.id, ...point });
        },
        // eslint-disable-next-line @typescript-eslint/no-empty-function -- the catcher requires a move handler and this pick has none
        move: () => {},
        up: (ev) => {
          ev.stopPropagation();
        },
      });
      onKey = (ev) => {
        if (ev.key !== "Escape") return;
        ev.preventDefault();
        ev.stopPropagation();
        finish(null);
      };
      document.addEventListener("keydown", onKey, true);
      hook = Hooks.on("canvasTearDown", () => {
        finish(null);
      });
    } catch (err) {
      console.error(`${MODULE_ID} | the point pick could not start`, err);
      finish(null);
    }
  });
}
