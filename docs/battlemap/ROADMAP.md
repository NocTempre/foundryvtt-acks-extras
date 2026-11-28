# Battlemap — roadmap

Re-issued 2026-11-14.

1. **Formation auto-squeeze.** Built in the formation column: a file a wall
   shuts out goes to the other hand or the next rank (`docs/formation/MODEL.md`,
   "The column"), and the trap sequence reads the squeezed ranks. What remains
   of it, a per-formation toggle to march unsqueezed, is in
   `docs/formation/ROADMAP.md` (the corridor-width row).
2. **Hex token behaviour.** Hex OUTPUT ships (DECISIONS 2026-08-30 and
   2026-11-15): the family is chosen, the grid is fitted to every box drawn
   around a single hex, and the shift lands the drawn hexes on real ones. What
   is not built is the token half of the
   2026-08-19 ruling — tokens that resize and auto-arrange to fill a hex as its
   occupancy changes, an optional fixed "slots-per-cell" override, and a
   show-all button. A hex scene sizes tokens by the same quantized
   span a square grid uses, which is approximate on a hex.
3. **Multi-segment scale bars.** Several scale-bar drags averaged (weighted
   by length) instead of the single segment the calibration keeps.
4. **The wall sheet's road row at its default width.** At the sheet's 480 px
   the surface select cuts its *Not a road* label short; the row's three
   controls want a width each, or a second line.
5. **Worldographer import and export.** The owner's ruling of 2026-10-24
   (DECISIONS, "The map shows one mode at a time", Q6b): the map modes are
   built in Foundry, and a `.wxx`
   file is exchanged with them after. A file's hexes would be read into a hex
   scene's terrain regions and written back from them, through a table the
   Judge keeps from the file's tile names to the brush's terrain keys. The
   format is known only from an open converter (`mdhender/wxconv`): gzip over
   UTF-16 XML, unverified against a file of the user's own.
6. **The markets mode.** The owner's rulings of 2026-10-24 (DECISIONS, "The
   map shows one mode at a time", Q2a and Q3): every placed location with a
   market class (`marketClass`) reaches the hexes within its Range of Trade
   (JJ Ch6 Step 7E), measured along roads (`roadDistance`) and navigable
   water, never as a circle; each hex is coloured by the market reaching it
   and checkered outside every reach. The per-class reach figure is imported
   (markets MODEL, "Range of Trade"); no mode registers (`registerMapMode`)
   to draw it. The distances from a city that classify a new domain (RR
   §VIII.3) are a different reach and are not this mode.
7. **A hover card.** Every mode names, under the pointer, each key of
   `countryAt` and the source that answered it.
8. **A flood fill.** A fill of a closed area of hexes (Hexographer's). The
   brush paints its footprint of 1, 7 or 19 hexes at each press (DECISIONS
   2026-11-27).
9. **The hex fit's open rows.** Each a row on the bug-intake ledger, by id,
   measured offline and not fixed:
   - T-0593: after several boxes sharing one outline bias, a far box lands a
     hex short, on the row types as well as the column types. Re-measured
     2026-11-27 at a +4% bias with the far box along j: right in 362 draws,
     refused in 92, wrong in 66, 17 of those read "fair" with no warning, and
     every wrong placement is anchored at the first box. A shared-bias term
     in the reach placed fewer right (167) and left wrong ones.
   - T-0594(c): flat columns stretched 1.25x on canvas, and in the image,
     fall outside the shape range `HEX_SHAPE_LEAN` allows, so no box is one
     hex and Apply is disabled. Widening the bound fits them (0.25: all boxes
     in 400 of 400 draws, the cliff near 1.35x at 150 px) but lets two blocks
     drawn beside one honest box take the hex in 48 of 448 measured layouts,
     at 0.2 as at 0.25 (2026-11-27). The entry point is row 11.
   A lone box tells its family only by its aspect, and a 1.25x stretch of one
   family is the other squeezed (T-0594(b)): one box cannot decide it, and the
   lone-box line asks for a second.
10. **The battlemap tools on a scene owner's seat.** The battlemap scene control group (setup, capture, map
    modes, the Country brush, Apply), the scene card's declaration and the Scene config's row are the Judge's.
    Proposed: read the scene's ownership, the brush adding Foundry's Create Regions and the region's ownership,
    the bake keeping Upload Files. Open: Foundry draws its own scene-building controls on a Judge's seat only;
    read that way these already follow Foundry and the row closes unbuilt. 1 surface, 10 role reads.
11. **"This box is one hex".** A control on a Map setup box row that admits a
    box the shape range leaves out, so a map stretched past `HEX_SHAPE_LEAN`
    has an entry point where today the fit refuses every box (row 9,
    T-0594(c)). It is a UI element, so it starts with a design.
