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
import { artOf, generalArt, loadArt } from "../lib/scene-art.mjs";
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
 * Draw the art on a window that shows the players' side, or take it down.
 * @param {number} beside how much of the window's right side the sidebar takes, in pixels
 * @param {boolean} [isSeen] whether this window shows it: a player's does, and a Judge's while turned round
 * @returns {number} the height it takes, in pixels
 */
export function drawArt(beside, isSeen = !game.user.isGM) {
  document.getElementById(ID)?.remove();
  const { shown, height } = artState();
  if (!isSeen || !screenUp() || !shown) return 0;
  const tall = Math.round(window.innerHeight * (SHARE[height] ?? 0));
  const art = document.createElement("div");
  art.id = ID;
  art.className = "acks-extras-judge-screen-art";
  art.setAttribute("aria-hidden", "true");
  art.style.height = `${tall}px`;
  standArt(beside, art);
  // The picture whole, over itself out of focus.
  for (const side of ["behind", "whole"]) {
    const panel = document.createElement("div");
    panel.dataset["side"] = side;
    panel.style.backgroundImage = `url("${CSS.escape(foundry.utils.getRoute(shown)).replaceAll("\\", "")}")`;
    art.append(panel);
  }
  document.body.append(art);
  return tall;
}

/**
 * End the art where the sidebar starts.
 * @param {number} beside how much of the window's right side the sidebar takes, in pixels
 * @param {HTMLElement | null} [art]
 */
export function standArt(beside, art = document.getElementById(ID)) {
  art?.style.setProperty("right", `${beside}px`);
}

/** What the picker holds for the adventure's cover, and for a file of the Judge's own; any other value is a picture's path. */
const PICKS = Object.freeze({ cover: "", own: "own" });
/** Wide enough for six pictures to a row. */
const PICKER_WIDTH = 640;

/**
 * The pictures to pick from, one of them picked, with a field for a file of the Judge's own under them.
 * @param {string} chosen the picture's path, "" for the adventure's cover
 */
function pickerHtml(chosen) {
  const tiles = generalArt();
  const picked = chosen === "" || tiles.some(({ src }) => src === chosen) ? chosen : PICKS.own;
  const radio = (/** @type {string} */ value) => `<input type="radio" name="pick" value="${esc(value)}"${value === picked ? " checked" : ""}>`;
  const tile = (/** @type {{src: string, key: string}} */ { src, key }) => `<label class="acks-extras-pick acks-extras-judge-screen-tile" data-tooltip="${esc(loc(`pictures.${key}`))}">${radio(src)}<img src="${esc(src)}" alt="${esc(loc(`pictures.${key}`))}" loading="lazy"></label>`;
  return `<fieldset class="acks-extras-judge-screen-art-pick"><legend>${esc(loc("art"))}</legend>
    <label>${radio(PICKS.cover)} ${esc(loc("ownCover"))}</label>
    ${tiles.length > 0 ? `<div class="acks-extras-judge-screen-tiles">${tiles.map(tile).join("")}</div>` : ""}
    <div class="form-group"><label>${radio(PICKS.own)} ${esc(loc("ownFile"))}</label><div class="form-fields"><file-picker name="chosen" type="image" value="${esc(picked === PICKS.own ? chosen : "")}"></file-picker></div></div></fieldset>`;
}

/**
 * Mark the picked tile as the picker is pressed; a file named in the field picks the field.
 * @param {HTMLElement} root
 */
function followPick(root) {
  const radios = /** @type {HTMLInputElement[]} */ ([...root.querySelectorAll('input[name="pick"]')]);
  const mark = () => {
    for (const radio of radios) radio.closest(".acks-extras-pick")?.classList.toggle("is-on", radio.checked);
  };
  root.addEventListener("change", ({ target }) => {
    const own = /** @type {HTMLElement} */ (target).matches("file-picker, file-picker *") ? radios.find(({ value }) => value === PICKS.own) : null;
    if (own) own.checked = true;
    mark();
  });
  mark();
}

/** Ask the Judge what the players see and how high it stands. */
export async function openPlayersSide() {
  await loadArt();
  const { chosen, height } = artState();
  const heights = fieldHtml({ name: "height", kind: "select", label: loc("height"), value: height, options: HEIGHTS.map((value) => ({ value, label: loc(`heights.${value}`) })) });
  const said = /** @type {{chosen: string, height: string} | null} */ (/** @type {unknown} */ (await foundry.applications.api.DialogV2.prompt({
    classes: /** @type {string[]} */ (/** @type {unknown} */ (DIALOG_CLASSES)),
    window: { title: loc("players"), icon: "fa-solid fa-image", resizable: true },
    position: { width: PICKER_WIDTH },
    content: `${pickerHtml(chosen)}${heights}`,
    render: (/** @type {Event} */ _event, /** @type {{element: HTMLElement}} */ { element }) => {
      followPick(element);
    },
    rejectClose: false,
    ok: {
      label: loc("keep"),
      callback: (/** @type {Event} */ _event, /** @type {HTMLButtonElement} */ button) => {
        const value = (/** @type {string} */ name) => /** @type {{value?: string} | null} */ (/** @type {unknown} */ (button.form?.elements.namedItem(name)))?.value ?? "";
        const pick = value("pick");
        return { chosen: pick === PICKS.own ? value("chosen").trim() : pick, height: value("height") };
      },
    },
  })));
  if (!said) return;
  await setArtState({ ...said, shown: said.chosen });
  await settleArt();
}
