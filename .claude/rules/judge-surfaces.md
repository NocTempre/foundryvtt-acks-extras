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
- **Foundry's permissions decide who may act.** "Follow foundry permissions,
  don't invent new ones." A check reads the document's ownership, a pack's
  visibility or a core permission, never a role, a module setting or a flag in
  its place, and a GM-client relay tests the user who asked. A role is read only
  where Foundry lets a GM client alone write, and for a Judge secret, which is
  read narrowly.
- **Where the automation refuses by rule, a player is blocked and a Judge is
  warned.** An action replayed on the GM seat for a player is the player's.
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
