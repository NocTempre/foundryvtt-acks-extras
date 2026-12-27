---
paths:
  - "templates/**"
  - "styles/**"
---
# UI style rules (canonical)

Everything the module shows follows these rules: every window, sheet, dialog and
chat card, and Foundry's own journal window too. The journal changes in look
only; Foundry still runs it.

The same rules hold in the family's sister module. Each module draws them in its
own colors, fonts and frame art, kept in its one style manager: here the first
rule of `styles/lib-parts.css`. How this module holds a rule is
`ui-layout.md`; which look carries which meaning is `design-language.md`; what a
tooltip says is `ui-tooltips.md`. A correction changes the rule here and leaves
no history.

How the module looks is a style: a table in the Style window's socket. The
shipped look and Foundry default are always on offer and can't be spoiled; a
change to one is saved as a style of the GM's own.

## The numbers

| What | Number |
| --- | --- |
| Smallest screen a window must fit | 1366 x 768 px |
| Largest opening size | 1180 px wide, 92% of the screen high; a drawer, the full height |
| Tabs in one row on top | up to 7 |
| Pages that need groups at the side | more than 7 |
| Smallest thing to press | 24 x 24 px, or that much room to itself |
| Width of running text | 65 to 75 characters, never over 80 |
| Words in a tab's name | 1 or 2 |
| Filled main buttons in a window | 1 |
| Contrast of words with what is behind them | at least 4.5:1, or 3:1 for large words |
| Contrast of icons, and of the lines that mark a control | at least 3:1 |
| Distance between two colors with different meanings, in words, lines and icons | at least 10, and 5 in each color-blind view |

Sizes are at the normal type size and grow with the reader's setting. A window
is still cut to the screen.

## Windows

1. **Size.** Every window picks its opening size by name from one list in the style
   manager, with room around it on the smallest screen. A drawer has a size of its
   own, up to the full screen height. It states its smallest size and works there.
2. **Reflow.** Columns fold by the window's own width, not the screen's. Only a
   table or a map may scroll sideways, in its own box.
3. **Scrolling.** One scroller to a pane, never one inside another. Title bar,
   tabs and footer stay in view. A list beside its details is two panes. A page
   shows whole, with no scroll bar, at the window's opening size and at its
   smallest. Only a list with no natural end scrolls, and then the list alone.
4. **Framed or not.** A window has a frame when it shows something of the game to go
   back to and edit: an object, or a holder of objects in play. The frame is a title
   bar in its color with its name and controls, the switch that turns editing on, and
   a corner to size it. Every other window has no frame, even when it asks about an
   object: a question, a reference (a rules lookup, such as a book's table), a tool, a
   setting. A status board, which shows how things stand in the world or in play, is
   not a reference and not a window of its own: it is built into the page where it is
   used. A frameless window's name is a header on the page. A close x shows on hover, on
   keyboard focus and always on touch, and nothing else stands beside it. It moves by
   any space that takes no press, and a double click selects its words. It opens whole,
   since it can't be sized. The style manager says which kinds have a frame.
5. **Reading and editing.** A reference opens to be read. Whoever may change it opens
   it for editing with a right click on the control that only opens it. On an
   automation a right click opens its board of values instead.
6. **Title bar.** A window has one header. With a frame, its picture, or a glyph where
   it has none, and its name stand in the title bar itself: the name is typed there and the
   picture changed there by whoever may edit. No second header stands under it, and
   the page never repeats the name. Beside the name the bar may hold only a short
   word for its rank or kind, the figures used in play where the window has no tabs,
   and the one edit switch; then come Foundry's menu and close. Everything else is in
   the menu or on the page. Close does what Cancel does and never loses work silently.
7. **Scene bar.** A window about something with no single body that people belong to,
   live in or act as, such as a party, a place, a faction, a domain or a school, has
   a thicker title bar with a scene across it. The scene is a picture of that very
   thing and of nothing else, set from the window's menu or by an import. The window's
   picture or glyph, its name, the edit switch, the menu and close stand in one row at
   the bar's foot, on a strip of the bar's own color, the faction's where the window
   wears one. No button stands on the scene. The strip is solid, so the row reads the
   same over any scene. With no scene the bar is lower, still thicker than a plain one, and all in
   that color. Every other window with a frame has the plain bar: a person, a creature, a
   counted group of creatures, a vehicle, an item, a definition such as a class or a
   people, a record such as a route, a venture or a market's report, a holder such as a
   hiring board. A window without a frame that is for a general activity, such as
   resting, buying or selling, may have a scene of that activity across its header, with
   the name on a strip of the page's own paper.
8. **Resize corner.** At the bottom right of every window with a frame, with one look.
9. **Footer.** Pinned, main button at its right end. A window that saves as you
   type has none.
10. **When to split.** At its opening size no control is out of sight, at each
   type size offered. If one is: regroup, then fold what is seldom used, then
   split into tabs.
11. **Frame.** Title bar, corner, body space and footer are styled only by the
   style manager.

## Tabs

- Only the picture, the name and the figures used in play stand above the tabs.
  Notices sit on the page they belong to.
- Seven pages or fewer stand in one row on top. Never a second row, never
  scrolling sideways.
- More than seven stand in groups down the side. The open group's pages stand
  under it in the side column, or as tabs across the top where that fits the
  window better: chosen for each window. A group that can only ever have one
  page shows none.
- A page too tall for its window is split into pages of its group.
- Count the most pages the window can ever have, so the layout never flips while
  it is used.
- Deeper than that, show the other branches only at the top level and at the
  open one.
- The side column can fold to icons, each with its name on hover and for a
  screen reader.
- A group reopens on the page last seen in it.
- A name says what is there, not "General" or "Other". The most used come first.
- The open tab is marked in two ways, not by color alone.
- A tab only changes what is shown. It never saves, and never hides a step that
  must be done. Things people compare stay on one page.

## Alignment and spacing

- Labels, fields and headings in a pane start on the same left edge. A sheet
  that follows a printed character sheet may keep its centered headings. Side by
  side columns share their top edge.
- In a table, words line up at the left, numbers at the right, and a heading
  lines up with its column.
- A label stands in the same place beside or above its field all through a window.
- Things on one row share one baseline and one height.
- Gaps come from the style manager's steps. Related things stand closer together
  than unrelated ones.
- Nothing is cramped, and no space is left dead.
- A window that mirrors a web tool's page follows that page's layout, even
  against these rules. It keeps the module's symbols and colors.

## No duplication

- Each piece of information has one home where it is edited. Anywhere else shows
  it read-only, from the same source, or links to it.
- A window never shows the same figure or the same heading twice, except the
  number beside its own row of marks.
- One control does one act. Nothing repeats a tool Foundry already has.
- One part does one job in every window. Use the part that exists before making a
  new one, and never make a second look for the same job.
- Opening something already open brings its window to the front.

## One meaning, one look

- A color, shape or icon has one meaning everywhere. Add a new meaning to the
  module's table first, then use it.
- A window about one faction may wear that faction’s color in place of the module’s
  frame color. Colors with a meaning stay as they are, and the contrast and distance
  floors still hold.
- Two meanings never look alike, even where a name or icon tells them apart. When
  two colors clash, the one with less backing moves. A color from the book almost
  never does; where the book prints a range of it, use the shade in that range that
  fits. A color people already link with its meaning moves as little as it can. Any
  other moves freely, within its own color family if possible.
- Colors and sizes come by name from the style manager.
- Color never stands alone: a word, icon or number is beside it.
- Every color with a meaning has an icon of its own, and no two meanings share one.
  Red has two: a burst marks harm, and a trash can marks delete.
  An icon marks something that can be pressed, or that stands for a whole group of
  things: a heading, a tag, a button. Not every use of the color needs it.
- A meaning's color and icon are kept together in the style manager, and both are
  changed there.
- Every icon fits the game's setting. What it shows could exist in that world.
- A symbol that comes from the book keeps the book's shape and color. The style
  manager shows it but does not change it, and the module's own icons and colors move
  around it. A button that carries one is outlined, so the symbol keeps its color.
- The icon shape check lists the ten closest pairs. A person looks at them when the
  check is run.
- Picked, open or on is filled. Everything else is outlined.
- A dashed line means not there: empty, about to go, or drop here. What players
  do not know has an eye icon and a word.
- An act that deletes for good looks different from one that takes a thing off a
  list.

## Buttons and presses

- One filled button in a window: its main act. All others are outlined.
- One face for a button, in two sizes. A button that rolls dice looks like one.
- A click runs the automation and posts a result card. A right click opens the
  board of every value, with roll once and save changes.
- A control that can't be changed or pressed now stays the same control in the same
  place, greyed out, with its answer still marked and a short reason beside it. It
  never turns into plain words. The GM can override it with a right click, and it is
  then marked as changed by hand. On an automation that right click opens its board of
  values.

## Automation shows its work

- Automation fills in the values. The user can change every input and the final
  total before the roll. Nobody edits a die result afterward.
- The result card shows the values that went in and the result.
- A value changed by hand is marked, and can be put back.

## With and without an import

- Everything an import fills can also be typed in by hand, in the same fields.
  An import only saves the typing.
- **With it:** the value stands in an editable field with its page reference. A
  later import keeps a hand change and lists it, with a button to take the book's
  value.
- **Without it:** the field is blank. Its page reference stands only in the window
  where the value is typed or imported. No guessed or sample number stands in, and
  nothing breaks.
- A window that cannot work at all without the import says so in one line, naming
  the book. It shows no other missing-import message.
- An optional rule whose book or article is not imported links to the importer
  instead of offering a switch.

## Page references

- A page reference is a link that opens the reader's own PDF at that page.
- It reads as the book's short name and the page, such as "RR p. 12", and looks
  the same everywhere.
- It stands on the window or the card, beside what it explains. Never only in a
  tooltip, and never on a button.
- Where the PDF is not set up, the link opens the importer for whoever can add the
  PDF, and is plain text for everyone else.
- It gives the page and none of the book's words.

## Lists and tables

- A tool's table sits in a socket that shows which table is used. A list then
  picks one of its rows.
- That list reads: Off first, then the table's rows, then Custom, with a name and
  a number of its own.
- One head, one row stripe and one type size for every table.
- A list a user owns can be added to, taken from and reordered.
- Acts on a row stand at its right end, in the same order everywhere. The grip
  that reorders a row may stand at its left.

## Words, tooltips and chat cards

- Sentence case. A button says what it does.
- Module words only: no sentence and no figure from a book.
- A label is never cut short. A name the user typed may be.
- A number stands beside any row of marks or bar that counts past ten.
- A figure's tooltip says how it was made: its parts, by name.
- A tooltip never holds the only copy of anything.
- One frame for every chat card: what it is, the result, the values that went in,
  then the buttons for what can follow. It reads well at the chat column's width.

## Access

- Everything that can be pressed has a name and works from the keyboard, what a
  right click opens included.
- Type follows the reader's font size setting everywhere.
- Every window works under both the light and the dark setting.
- The contrast numbers are a floor, taken from WCAG 2.2 level AA. They hold in
  both settings.
- The color distance is a floor too, measured in CIEDE2000. Backgrounds are left out
  of it.
- An icon or word on a solid color fill, such as a filled button, is light or dark,
  whichever contrasts more with it. The module works this out again when the color changes.

## Application V2

- Each region that changes alone (header, tab row, each page, footer) is a part
  with one root element.
- A change in one region redraws that part. A sheet redrawn because its document
  changed may draw all and swap only what differs.
- Data every part needs is prepared once. Data for one part is prepared with that
  part.
- Clicks go through `actions`. Other listeners go in `_attachPartListeners`, never
  `_onRender`.
- A part that scrolls names its scroller in `scrollable`.
- Tabs come from the static `TABS`. An action of the module's own is never named
  `tab`.
- A form declares `tag: "form"` and its handler. A button that does not submit is
  `type="button"`.
- A question that is never redrawn is a `DialogV2`.
- No fixed `id` in a template, no `instanceof HTMLElement`, no frame override.
- A title bar button is added only through `_getFrameButtons`, and only the edit
  switch.
