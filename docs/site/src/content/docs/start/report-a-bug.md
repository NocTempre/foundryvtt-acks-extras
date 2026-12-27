---
title: Report a bug
description: How to report a bug, an import problem, a wrong rule or an idea for ACKS II — Extras, and what to put in each.
---

Something misbehaved at the table, or could be better? Every report is read,
and you hear back on it whether the answer is a fix, a better guide, or an
explanation of what the module was doing and why.

## From inside Foundry

Start here if Foundry is open. Any player can do it, not only the GM.

1. Open the **Settings** sidebar tab.
2. Press **Report a problem**.
3. Press **Copy the report and open the web page**.

The window shows the report before you copy it: versions, browser, open books,
other modules and recent errors. GitHub is public and an error can quote a name
from your world, so read the report first. The button copies it and opens this
page. Pick a form below and paste the report into it. Nothing is sent until you
do. If the browser refuses the copy, the window says so and marks the text, to
copy with your keyboard.

## The forms

Reports go to GitHub, which needs a [free account](https://github.com/signup).
You can add pictures there and follow what happens to your report.

<ul class="acks-buy">
  <li>
    <h3>Something broke</h3>
    <p>Tell us what you did, step by step, what you saw, and whether it happens again. Paste the report from Foundry. A picture of the window helps.</p>
    <p><a href="https://github.com/NocTempre/foundryvtt-acks-extras/issues/new?template=bug_report.yml">Report what broke</a></p>
  </li>
  <li>
    <h3>A book won't connect or import</h3>
    <p>Tell us which book, which PDF of it, and where it went wrong. Name one thing that came out wrong and its page. Paste the report from Foundry.</p>
    <p><a href="https://github.com/NocTempre/foundryvtt-acks-extras/issues/new?template=import_problem.yml">Report an import problem</a></p>
  </li>
  <li>
    <h3>A rule or figure looks wrong</h3>
    <p>Tell us the book and page, where you saw it, and what it should have been.</p>
    <p><a href="https://github.com/NocTempre/foundryvtt-acks-extras/issues/new?template=wrong_rule.yml">Report a wrong rule</a></p>
  </li>
  <li>
    <h3>Feedback or an idea</h3>
    <p>Tell us what you were trying to do and what would have helped. No versions or errors needed.</p>
    <p><a href="https://github.com/NocTempre/foundryvtt-acks-extras/issues/new?template=feedback.yml">Send feedback</a></p>
  </li>
</ul>

## If the report button is missing

Your version is older, or the module did not load. Write these in the form
instead:

- The module's version and Foundry's. **Game Settings**, then **Manage
  Modules**, shows the module's.
- The other modules you use.
- Anything red in the browser console. Press <kbd>F12</kbd> and open the
  Console tab. This is very often the whole diagnosis.

:::caution[Cite pages, never paste them]
Never paste book text or attach page scans or PDFs to a report. Name the book
and page instead — "ACKS II Revised Rulebook p. 47" tells us everything the
excerpt would.
:::

Not sure it's a bug? Check the [guides](../../guides/abilities/) first — the
behaviour you hit may be documented, and if it turns out the docs are what's
missing, that's a report worth filing too.

## What makes a report actionable

Something in your world looks broken rather than behaving wrongly? Examples
are a sheet listing someone who was deleted, a purchase you cannot find, or a
party member who is not there. As the GM:

1. Open the **Settings** sidebar tab. Press **Game Settings**. Open the **ACKS II — Extras** tab.
2. Press **Open the repair tool**. You see **Repair This World**.

It lists the damage this module knows how to find and changes
nothing until you choose. If it finds nothing, or its fix does not take, that
is worth a report. Say what it listed.
