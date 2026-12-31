# Magic items — Roadmap

What is not built.

- **A bonus against one kind of creature** is written on an arm and added by hand.
- **How many pieces** ammunition rolled as a miscellaneous weapon comes in (TT 52) is not read: the card holds one.
- **A lighter magic suit** (JJ 164; TT 51): no imported magic armor or shield weighs less than its plain kind yet.
- **"Staff of Elemental Power [A]"** (JJ, classic) names its element by a die of its own and links to no item.
- **Who rolls a magic item.** `rollAndPost` and `openRoller` are the Judge's (`chat-card.mjs`, `roll-dialog.mjs`). Which seat the page has roll an item is unread, so no `can()` applies; read the page before deciding whether an owner's seat may.
- **No sheet or control calls the roll yet.** The Judge reaches it through the
  macro "Roll a Magic Item" and the API. `acksExtras.magicItems.rollAndPost` takes
  the style, category and rarity without the window, for a sheet or a control that
  wants to roll in place; none has been built.
