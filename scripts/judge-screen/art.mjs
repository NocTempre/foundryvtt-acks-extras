// @ts-check
/* global canvas, document, game, foundry */
/**
 * The players' side of the screen: art along the foot of their window while the
 * screen is up, behind every window, the chat and the hotbar, and open to the
 * pointer. The Judge's window works out which picture it is, since only it reads
 * the imported covers for certain, and the world keeps the answer.
 */
import { DIALOG_CLASSES } from "../lib/ask.mjs";
import { MODULE_ID } from "../lib/constants.mjs";
import { fieldHtml } from "../lib/roll-dialog.mjs";
import { escape as esc, isPrimaryGM, makeLoc } from "../lib/util.mjs";
import { artOf, loadArt } from "../lib/scene-art.mjs";
import { artState, HEIGHTS, LANG, screenUp, setArtState } from "./state.mjs";

const loc = makeLoc(LANG);
const ID = "acks-extras-judge-screen-art";

/** The share of the window's height the art takes. */
const SHARE = Object.freeze(/** @type {Record<string, number>} */ ({ low: 0.2, third: 0.33, half: 0.5 }));

/** The inserts' own cover, for a scene no adventure brought. */
const FALLBACK = "cover-jsi";

/** @returns {string} the book the viewed scene was imported from, "" for none */
function sceneBook() {
  const flags = /** @type {Record<string, {cookbook?: {book?: unknown}} | undefined> | undefined} */ (/** @type {unknown} */ (canvas.scene?.flags));
  const book = flags?.[MODULE_ID]?.cookbook?.book;
  return typeof book === "string" ? book : "";
}

/** Store the picture the players are to see; the leading Judge's window does it. */
export async function settleArt() {
  if (!screenUp() || !isPrimaryGM()) return;
  await loadArt();
  const { chosen, shown } = artState();
  // A scene of no adventure keeps the last adventure's cover: a side map is still that adventure.
  const cover = artOf(`cover-${sceneBook()}`);
  await setArtState({ shown: chosen || cover || shown || artOf(FALLBACK) });
}

/**
 * Draw the art on a player's window, or take it down.
 * @returns {number} the height it takes, in pixels
 */
export function drawArt() {
  document.getElementById(ID)?.remove();
  const { shown, height } = artState();
  if (game.user.isGM || !screenUp() || !shown) return 0;
  const tall = Math.round(window.innerHeight * (SHARE[height] ?? 0));
  const art = document.createElement("div");
  art.id = ID;
  art.className = "acks-extras-judge-screen-art";
  art.setAttribute("aria-hidden", "true");
  art.style.height = `${tall}px`;
  for (const side of ["left", "middle", "right"]) {
    const panel = document.createElement("div");
    panel.dataset["side"] = side;
    panel.style.backgroundImage = `url("${CSS.escape(foundry.utils.getRoute(shown)).replaceAll("\\", "")}")`;
    art.append(panel);
  }
  document.body.append(art);
  return tall;
}

/** Ask the Judge what the players see and how high it stands. */
export async function openPlayersSide() {
  const { chosen, height } = artState();
  const heights = fieldHtml({ name: "height", kind: "select", label: loc("height"), value: height, options: HEIGHTS.map((value) => ({ value, label: loc(`heights.${value}`) })) });
  const picture = `<div class="form-group"><label>${esc(loc("art"))}</label><div class="form-fields"><file-picker name="chosen" type="image" value="${esc(chosen)}"></file-picker></div><p class="hint">${esc(loc("artHint"))}</p></div>`;
  const said = /** @type {{chosen: string, height: string} | null} */ (/** @type {unknown} */ (await foundry.applications.api.DialogV2.prompt({
    classes: /** @type {string[]} */ (/** @type {unknown} */ (DIALOG_CLASSES)),
    window: { title: loc("players"), icon: "fa-solid fa-image", resizable: true },
    content: `${picture}${heights}`,
    rejectClose: false,
    ok: {
      label: loc("keep"),
      callback: (/** @type {Event} */ _event, /** @type {HTMLButtonElement} */ button) => {
        const value = (/** @type {string} */ name) => /** @type {{value?: string} | null} */ (/** @type {unknown} */ (button.form?.elements.namedItem(name)))?.value ?? "";
        return { chosen: value("chosen").trim(), height: value("height") };
      },
    },
  })));
  if (!said) return;
  await setArtState({ ...said, shown: said.chosen });
  await settleArt();
}
