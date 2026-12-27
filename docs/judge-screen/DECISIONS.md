# The Judge's screen — decision record

## 2026-12-27 — The drawer is moved, sized and turned round by hand

The owner, with a picture of the **Raise the screen** tab over the corner of the player list: "Is this overlap fixable or at least dragable along the bottom edge? Can you give a GM the ability to flip the side visible (e.g. show what the players see)?", then "In addition to dragging the snap that should be able to drag the height up and down".

**Built.** With no hand on it the tab stands in the first gap at the foot of the window that the player list, the hotbar and the sidebar leave. It drags along that edge, the pages' upper edge drags for their height, and **See it as the players do** draws the players' picture on the Judge's window (`scripts/judge-screen/place.mjs`, `drawer.mjs`).

**Chosen in the building, not by the owner.**

- Where no gap is wide enough the tab stands over the lowest thing in its way. A hand may still put it over anything.
- While the screen is up the hotbar and the player list also clear the bar's row, which lay over the player list as the tab did.
- A page is 30% to 75% of the window high, and never higher than the window's width lets it be drawn whole. Pages too large to stand side by side show fewer at once.
- Both places are kept by the browser, for the seat. The players' picture keeps its three heights.
- Turned round lasts until it is turned back or the screen is lowered, and the throws stay hidden meanwhile.
