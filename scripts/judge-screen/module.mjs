// @ts-check
/* global Hooks, game, window */
/**
 * The Judge's screen: the pages of the Judges Screen Inserts in a drawer whose
 * every table works, the Judge's rolls hidden while it is up, and art on its
 * other side for the players.
 */
import { onTablesChanged } from "../lib/tables.mjs";
import { BOOK_ART_DOC } from "../lib/book-art.mjs";
import { acksExtras } from "../namespace.mjs";
import { drawArt, settleArt } from "./art.mjs";
import { drawPicks, drawScreen, fitScreen, liftInterface } from "./drawer.mjs";
import { followScreen, installHiding } from "./hide.mjs";
import { installPicks } from "./picks.mjs";
import { LINES_DOC } from "./pages.mjs";
import { onHeld } from "./rolls.mjs";
import { registerState, screenUp, setScreenUp } from "./state.mjs";

/** Draw the players' side and lift their hotbar over it. */
function drawPlayersSide() {
  if (!game.user.isGM) liftInterface(drawArt());
}

/** Everything a raise or a lowering changes on this window. */
function followRaise() {
  void followScreen();
  void settleArt();
  drawScreen();
  drawPlayersSide();
}

Hooks.once("init", () => {
  registerState({ onUp: followRaise, onArt: drawPlayersSide, onPages: drawScreen });
  installPicks();
  // For a macro: whether the screen is up, and the press that raises or lowers it.
  Object.assign(acksExtras, { judgeScreen: { isUp: screenUp, raise: () => setScreenUp(true), lower: () => setScreenUp(false) } });
});

Hooks.once("setup", installHiding);

Hooks.once("ready", () => {
  onHeld(drawPicks);
  followRaise();
  onTablesChanged((docId) => {
    if (docId === BOOK_ART_DOC) void settleArt();
    if (docId === BOOK_ART_DOC || docId === LINES_DOC) drawScreen();
  });
  window.addEventListener("resize", () => {
    fitScreen();
    drawPlayersSide();
  });
  Hooks.on("collapseSidebar", () => fitScreen());
  Hooks.on("canvasReady", () => {
    void settleArt();
  });
});
