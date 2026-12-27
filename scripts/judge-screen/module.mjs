// @ts-check
/* global Hooks, game, window */
/**
 * The Judge's screen: the pages of the Judges Screen Inserts in a drawer whose
 * every table works, the Judge's rolls hidden while it is up, and art on its
 * other side for the players.
 */
import { onTablesChanged, onTablesWritten } from "../lib/tables.mjs";
import { BOOK_ART_DOC } from "../lib/book-art.mjs";
import { acksExtras } from "../namespace.mjs";
import { drawArt, openPlayersSide, settleArt, standArt } from "./art.mjs";
import { besideSidebar, drawPicks, drawScreen, fitScreen, footParts, liftInterface, sidebarParts } from "./drawer.mjs";
import { followScreen, installHiding } from "./hide.mjs";
import { installPicks } from "./picks.mjs";
import { LINES_DOC } from "./pages.mjs";
import { onHeld } from "./rolls.mjs";
import { artState, registerState, screenUp, setScreenUp } from "./state.mjs";

/** Draw the players' side and lift their hotbar over it; a Judge's window draws it with the drawer, while turned round. */
function drawPlayersSide() {
  if (game.user.isGM) fitScreen();
  else liftInterface(drawArt(besideSidebar()));
}

/** Stand this window's side of the screen beside the sidebar as it is now. */
function fitSide() {
  fitScreen();
  standArt(besideSidebar());
}

/** Draw a changed picture. A Judge's window that is not the leading one leaves the cover blank for that one to find. */
function followArt() {
  if (artState().shown === "") void settleArt();
  drawPlayersSide();
}

/** Everything a raise or a lowering changes on this window. */
function followRaise() {
  void followScreen();
  void settleArt();
  drawScreen();
  drawPlayersSide();
}

/**
 * Draw again what a page's lines or a book's pictures changed.
 * @param {string} docId
 */
function followTables(docId) {
  if (docId === BOOK_ART_DOC) void settleArt();
  if (docId === BOOK_ART_DOC || docId === LINES_DOC) drawScreen();
}

Hooks.once("init", () => {
  registerState({ onUp: followRaise, onArt: followArt, onPages: drawScreen });
  installPicks();
  // For a macro: whether the screen is up, the press that raises or lowers it, and the choice of the players' picture.
  Object.assign(acksExtras, { judgeScreen: { isUp: screenUp, raise: () => setScreenUp(true), lower: () => setScreenUp(false), playersSide: openPlayersSide } });
});

Hooks.once("setup", installHiding);

Hooks.once("ready", () => {
  onHeld(drawPicks);
  followRaise();
  onTablesChanged(followTables);
  // A first import changes no layer here, since nothing of it was read yet: only the write tells.
  onTablesWritten(({ docId }) => {
    followTables(docId);
  });
  window.addEventListener("resize", drawPlayersSide);
  // The sidebar opens and shuts by an animation, so its hook tells of a width it does not have yet.
  const widths = new ResizeObserver(fitSide);
  for (const part of sidebarParts()) {
    widths.observe(part);
    part.addEventListener("transitionend", ({ target }) => {
      if (target === part) fitSide();
    });
  }
  // The player list opens out, and names come and go in it.
  for (const part of footParts()) widths.observe(part);
  Hooks.on("canvasReady", () => {
    void settleArt();
  });
});
