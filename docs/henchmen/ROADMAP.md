# Henchmen — Roadmap

Re-issued 2026-11-14.

What is not built. Rulings are [DECISIONS.md](DECISIONS.md).

- **A relationship map / graph view** over attitude (character → character)
  and slander (party/character → location), rendered as one navigable web.
  **Integration first**: adopt or feed a maintained community graph module
  before building a bespoke viewer, and treat it as a **projection** of the
  existing stores, never a second source of truth — a bespoke D3/SVG viewer
  in this feature is the last resort, only if no candidate grows a
  data-driven write API.

- **The followers card names the page and shows no starting figures.** The
  dialog (`apps/followers-dialog.mjs`) picks the fanatic or the default
  line from the `followerLoyalty` table's class list and prints each as a
  field name with its page; the starting loyalty, morale and calamity rule
  they point at have no extraction yet.

- **The `judgeAdj` stepper's bounds want a ruling** on whether they are
  printed before they move (`data/throws-data.mjs`).
- **Utter Domination's morale base has no located value.** `moraleBase` is
  read only from an Active Effect; the importer register carries no locator
  for it, and the page's figure is a floor rather than a bonus, so the shape a
  typed effect would take (an override, or an upgrade to the figure) wants a
  ruling before the locator.
- **A Judge cannot give a non-character employer a henchman limit.** The limit
  is the imported base plus a Charisma modifier, and a monster carries no
  Charisma score, so a monster leading henchmen has none, and the manual
  `retainBonus` flag only adds to a limit that exists
  ([DECISIONS.md](DECISIONS.md), 2026-10-23). A Judge-set Charisma modifier
  or limit, from a flag or an Active Effect, would close the gap.
- **Apparent level from an adventurer's spending.** Not built: an optional
  world rule, off by default, under which a hireling's loyalty checks read the
  level an employer's monthly spending implies (RR 173) beside the level the
  employer holds. It wants a setting that gates a read of the imported wage
  ladder in the loyalty roll, and a tooltip on the roll naming which level
  answered.
- **A hire gets no languages.** `henchmen/engine/hire.mjs` grants no language and
  nothing calls `grantLanguages` on a hire, so a hireling carries no tongue, the
  homeland's included (`classes/languages.mjs`, `settleHomelandLanguage`). The
  hire would take its class's and race's tongues and, for a human, the people it
  rolled (`lib/vitals.mjs`, `homelandOf`).
- **Hired mercenaries as army units** (RR ch. 10-11). A mercenary hire stays
  a group on the payroll; nothing turns it into a unit with a unit scale,
  troop type and battle rating. The unit would be built from the group actor,
  with the printed figures imported, and exported to the official battles tool:
  resolving the battle here is out of scope
  ([DECISIONS](../DECISIONS-through-v11.14.5.md), §15).
