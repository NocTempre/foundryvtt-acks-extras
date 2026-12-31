---
paths:
  - "scripts/**"
  - "templates/**"
---
# What the module does at the table (canonical)

The owner's standing rulings on behaviour. Window layout is `ui-layout.md`,
what may ship is `ip-doctrine.md`.

- **Controls, not gates.** A Judge's surface offers controls and the Judge
  orders them. No refusal, ordering rule, permission or confirming dialog is
  built that the owner did not ask for. "Owner can use the controls, don't hard
  code permissions unless explicitly asked." A pattern the owner points at is
  reused as it is.
- **The book decides.** "The module must be brought into alignment with the book
  where it differs." A difference found is fixed, or put to the owner where the
  pages disagree; what the module does today is never the reason to keep it.
- **Filled in, never fixed.** "Automation should prefill the correct values, but
  the user should always have the option to edit the inputs and the final result,
  such as the roll modifier." An import stores its values "in an editable object
  transparently". A throw's control has two presses: "Normal click runs the
  automation with a traceable result card (shows the values that fed into it and
  the result) right click brings up the full override board, with and option to
  roll once and an option to save changes". `lib/throw-dialog.mjs` is both. What
  the clock rolls, or a rule computes, is written to a field a
  sheet can edit. The influence page is the pattern. The reason is the owner's:
  it "shows the work to teach the game" and helps "when there is a tool gap".
- **Foundry's permissions decide who may act.** "Follow foundry permissions,
  don't invent new ones." A check reads the document's ownership, a pack's
  visibility or a core permission, never a role, a module setting or a flag in
  its place, and a GM-client relay tests the user who asked. A role is read only
  where Foundry lets a GM client alone write, and for a Judge secret, which is
  read narrowly.
- **Where the automation refuses by rule, a player is blocked and a Judge is
  warned.** An action replayed on the GM seat for a player is the player's.
  **In a market the Judge is not warned but refused as a player is:** the control
  is grey with its reason, and the Judge's right click passes it, marked "By
  hand" (`lib/greyed.mjs`; `docs/lib/DECISIONS.md`, 2026-12-30).
- **A figure typed at a prompt is offered for saving:** to the character for the
  seat that owns it, which forwards an offer to the Judge to save it for every
  instance; to every instance directly for a seat that may write world settings.
- **No house rule ships**, as a setting, an option or a default. A printed
  optional rule is not one, nor is a switch over whether the module enforces a
  printed rule, nor a Judge's choice between procedures.
- **Nothing is built for a case with no example.** "Don't need to solve non-real
  cases."
- **Nothing migrates or repairs what an earlier version of the module wrote.**
  Re-reading a broken import is the importer's own repair and stays. A fix that
  orphans data a release since the public beta wrote says so in its changelog
  bullet, once the owner has agreed, and adds no check, warning or tool.
- **An item sold to the market sheds what made it one instance** and stacks;
  a unique one is the Judge's to keep.
- **A warning from Foundry or the system is patched at its source**
  (`scripts/lib/patches/`), never allowed for in a test.
