---
paths:
  - "templates/**"
  - "styles/**"
---
# UI layout contract (canonical)

Every window a module opens is **editable, resizable where it has a frame, and able to reflow and
scroll**, at the type size its user chose. A user whose display is smaller than
the one it was built on must still be able to reach every control on it, and a
user who raises the type size must have it reach every surface. Reaching a
control also means reaching it from the keyboard and hearing it named, and
means the window behaves when a second copy of it is open beside the first,
and when it is first rendered in a browser window of its own.

This is a field rule, not a preference: the failure is silent. Core caps an
application frame at the viewport height and gives `.window-content`
`overflow: hidden`, so a window taller than the cap is **amputated** — trailing
footer first — with no scrollbar to say anything is missing. Nothing offline
sees it, because nothing offline has a viewport.

## Design before build

A UI element is designed and approved before a line of it is written. Creating
or changing anything a user sees — a window, a sheet or a tab of one, a
dialog, a control, a chat card, a HUD, a canvas overlay — starts with
`/design`. `/design` is a built-in command, so no session's skill list shows
it: it makes a new Artifact from the Design type. Where the command is not
offered, the artifacts server's `guide` tool with `intent: "design"` starts one.

**The session that runs the work approves the board**, against `ui-style.md`,
this page, `design-language.md` and `ui-tooltips.md`, and builds it. The board is drawn
from the module's own parts (`node tools/board.mjs <folder>`). The owner, 2026-11-25:
"I'm exhausted of the design review prompts without links. Unless it's a major
judgement call, I'll just try it and give feedback after testing." A major
call goes to the owner with the board's link inside the question: what changes
in play (who can do what to whom, what a rule does), a reversal of something
the owner ruled, or a release's scope. The closing report says what there is
to try and where in the interface it is.

A brief or plan whose slice touches a UI element names the design step before
the edit, as it names its tree and its agent; an agent handed such a slice
without an approved design stops and asks the session that started it. A change no user can see on the
surface (a handler, a data path, a fix restoring what the approved design
already shows) needs none.

## What holds the window rules

The rules and their numbers are `ui-style.md`. This is the part of the module
that carries each, and what refuses a breach.

| Rule | Carried by | Held by |
| --- | --- | --- |
| Opening size | A name from the style control board, `acks-extras-win--slim`, `prompt`, `form`, `board`, `sheet` or `wide`, with `low` or `tall` for a height. No window states its own px | ESLint, `lib/window-resize.mjs` |
| Smallest size | The board's `win-least` tokens; `acks-extras-least--wide` for a window whose two columns need more | stylelint, walk |
| Framed or not | The board's `--acks-extras-frame-*` lines, by kind: a document's sheet, a window that wears `acks-extras-holder`, any other (`lib/window-frame.mjs`) | ESLint (`own/window-class`), the smoke |
| Frame | `lib-parts.css` and nowhere else | stylelint |
| Title bar | Core's own, the head moved into it (`lib/window-head.hbs`, `lib/header-band.mjs`) | `acks/one-head`, walk |
| Scene bar | `abstractHead` (`lib/scene-art.mjs`) | ESLint (`own/window-class`) |
| Footer | The pinned footer part | walk, reviewer |
| One row of tabs | Core's tab strip | walk |
| Groups at the side | `TAB_GROUPS` and `TabGroupsMixin` (`lib/tab-groups.mjs`) | ESLint, walk |
| Scrolling | The scroll contract, below | walk |
| When to split | | walk's report, reviewer |
| Columns | `@container` | reviewer |
| Running text | | reviewer |
| A press | The board's `win-press` token | walk's report |
| Redraw | `render({ parts })` | reviewer |
| Page references | `importer/page-links.mjs`, over every window and card: a string only names the page | the pass itself |

A guide walk measures each window it pictures (`windowMeasure`,
`tools/e2e/shot.mjs`). A broken frame, a second row of tabs or a sideways
scroll fails it; a small press, a control below the fold and a scroller in a
scroller go into its report as `window` annotations, which a reviewer reads.

## The drag corner

Core gives a corner only to a window that asks for one, and `DialogV2.prompt`
and `.confirm` do not. A module asks once, in a `preRenderApplicationV2` hook
keyed on its own classes (acks-extras: `scripts/lib/window-resize.mjs`), so no
window declares the corner and none can opt out of it; the same hook gives a window without a frame none. A window comes under the
hook by naming a module class, the same declaration that joins it to a scroll
contract, which is why the gate holds a dialog to naming its classes.

## What the gate enforces

`tools/validate.mjs` §8 fails the build on the halves that are decidable from
source, stylelint (`analysis/stylelint.config.mjs`) on the two that stylesheets
hold, ESLint (`analysis/eslint.tree.config.mjs`) on the `instanceof` test, and
html-validate (`analysis/html-validate.config.mjs`) on the `<summary>` and the id.
Read those for the mechanics; they are not restated here.

- **Scroll-contract membership** — a window whose `classes` array omits
  `<module-id>-scroll`, or a `DialogV2` call that names no `classes` at all.
  The contract is opt-in per repo: a module that never defines the class has
  none, and the check stays silent.
- **Dead scroll retention** — a part whose `scrollable` names its own root
  element. `querySelector` searches descendants only, so the retention is
  written, correct in intent, and never fires.
- **A type size the knob cannot reach** — a bare `px` or `rem` font-size in
  `styles/`. Both look right on the machine they were written on and ignore the
  size setting everywhere else, which leaves an accessibility control present
  and inert.
- **Interactive content inside a `<summary>`** — the summary IS the disclosure
  toggle, so a control placed in it either loses its click to the toggle or
  swallows the toggle's, and assistive technology reaches it inconsistently. An
  `<a>` with no `href` there is diagnosed separately: it is not focusable at
  all, so its only route is the click it is already losing.
- **A `<label>` that can never name anything** — a caption with no `for`, no
  wrapped control, and nothing left to name because every control before its
  parent's close is already claimed by a label of its own. A bare `<label>` is
  NOT the defect and never fails: those are bound at runtime, per window.
- **A literal `id=` in a `.hbs`** — a template renders once per open window, so
  a literal id is a duplicate the moment a second copy of that sheet is open,
  and every `for=`/`list=` naming it then resolves to the FIRST window's
  element. `{{@root.partId}}` is the per-window seed for the cases that
  genuinely need an explicit id, such as a `<datalist>`.
- **A DOM node told by `instanceof`** — a window first rendered inside a
  detached browser window is built by that window's document, so its root,
  every node under it and the target of every event in it are no instance of
  the main window's `HTMLElement`. A render hook that resolves its root with
  the test passes that window by, or takes a `<form>`'s first control for the
  root, and a listener guarded by it drops every event. An element is told by
  `nodeType === 1` and a control by `matches`.
- **A literal capital** — `text-transform: uppercase` in `styles/` or
  `vendor/acks-design/`. Foundry default sets the `--acks-caps` token to `none` so
  labels read as written in the body face, and a literal holds capitals in both
  looks. A label reads `var(--acks-caps)`.

Each escape is declared on the spot, and they are deliberate and cheap: a
window outside the scroll contract writes `// no-scroll: <reason>` on or just
above its `classes:` line, a size that must not move and a capital that must
stay in both looks write `/* stylelint-disable-next-line <rule> -- <reason> */`
above their declaration, and the label check answers to
`{{!-- label-ok: <reason> --}}` on or just above the offending line. The
`instanceof` test, the `<summary>` and the id have none. An undeclared
omission is the bug.

## Type answers to one knob

`--acks-fs-base` follows the size a player sets in Foundry's Font Size; every type size in a module is an
expression of it. A sheet picks a size **by name**: a step of the book's ramp
(`var(--acks-fs-body)`), or one of the sizes between its steps that the style
control board holds (`var(--acks-extras-fs-row)`). A gap, a margin and a padding
are steps too, `var(--acks-sp-1)` to `var(--acks-sp-9)`, and a mark that is off
fades by `--acks-extras-off-mark`; words never fade. `npm run analyze` refuses a
number in any of these outside `lib-parts.css`, so a new size is added there.

A width or a height taken from a drawing is `calc(<n>px * var(--acks-extras-k))`.
The divisor of that ratio **carries its unit**: `calc(<length> / 14)` is a
length, and a px times a px is an area, which is invalid at computed-value time.

Two things core will fight for, on every window: it pins a font-size on
`.window-content` **and** on `.window-header`, and those are what a sheet's body
and its header-hosted parts inherit from. A size set on the frame alone reaches
neither. Re-take both explicitly.

## What the gate cannot see

These need eyes, and they are part of the live-test pass for any window a
change touches (`.claude/rules/live-testing.md`):

- **`min-width` / `min-height` floors.** A window inside the scroll contract
  still cannot be used if it refuses to shrink to the display. Floors are
  justified per window, not inherited by habit.
- **`overflow-x: hidden` clipping.** The scroll contract pairs vertical scroll
  with horizontal hiding, so a window that relied on horizontal bleed clips
  instead of scrolling the moment it joins. Check narrow palettes and any list
  of imported names.
- **`min-height: 0` on a flex scroller.** `overflow-y: auto` alone leaves the
  frame clipped exactly as before — a flex child will not shrink below its
  content without it.
- **Controls rendered outside the tab body.** A control that belongs to one tab
  but sits outside the tab sections persists on every tab, which reads as a
  navigation fault rather than a layout one.
- **A footer inside the scrolling body.** It scrolls away with the content
  instead of staying pinned, and the primary action goes below the fold.

## Where a window's scroll actually lives

Two ways to make a window scroll, and they are mutually exclusive — choosing
one forecloses the other, which is the trap:

- **The frame scrolls** (`<module-id>-scroll` makes `.window-content` the
  scroller). Cheapest, and correct for a dialog. But `.window-content` is not a
  part, so the window can never retain scroll position across a re-render.
- **A part root scrolls** (the part root carries `flex: 1 1 auto; min-height: 0;
  overflow-y: auto`, declared `scrollable: [""]`). More work, and the only shape
  that survives a re-render — which is what a sheet whose fields submit on
  change needs.

A sheet that re-renders on every keystroke wants the second. A dialog the user
fills once wants the first.
