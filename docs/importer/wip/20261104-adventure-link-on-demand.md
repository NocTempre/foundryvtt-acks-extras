# Adventures taken out of the library on demand, and Clear Unused (wip)

> **Status: PROPOSAL — NOT IN EFFECT.** An architect's design (2026-11-04) for
> the owner's two requests of 2026-11-03: an adventure keeps its links without
> putting everything in the world, taking out only what is in use; and a clear
> button that removes everything except maps with player characters present
> and documents a player owns or can see. The owner's answers are in
> DECISIONS (2026-11-28). Slices S0 to S6 are built on `topic/adventure-link`
> and `topic/adventure-restore`, and their text is cut from this file. When the
> last slice lands, this file is deleted. Line numbers are from the tree of
> 2026-11-04; cite symbols.

## How an adventure imports and links today

- **What a book carries besides its maps stays shelved.** People, pregens, monsters, journals,
  lists and items live on the Judge's world compendia, closed to players
  (`JUDGE_SHELF_OWNERSHIP`, `lib/library.mjs`).
- **The book's Adventure.** `ensureBookAdventure` and `bookAdventureSource`
  write one Adventure per book to the Adventure shelf. Each map is rebuilt
  from its recipe under the ids the stored Adventure carried, else the held
  scene's, else the seed's (`priorScenes`, `withWorldIds(scene, held, seed,
  prior)`, `adventure-binding.mjs`). Its import is steered (`steerImport`):
  `fillPlan` creates only what the world lacks, and `afterImport` re-mirrors
  the place links and runs the link pass.
- **Links.** A token names a world actor by `actorId`. Scene and region link
  flags are authoritative, and a place's `sceneUuid`/`regionUuid` mirror them.
  Teleports name relative Region uuids. Rosters, journal links and list rows
  are library uuids.
- **What a delete breaks.** A deleted world map leaves teleports into it doing
  nothing (core logs and returns). A rebuild while the map is absent gives it
  the ids the stored Adventure carried, so a map comes back under its old uuid
  (S1). Clear Unused matches by exact id against the stamp's `maps` rows
  (`cookbook.maps`, read by `importFromShelf`).

## Where the canonical copy lives

On the Judge's own world shelves, which already exist: the importer writes
world compendia from a GM client (`ensureLibraryPack` →
`CompendiumCollection.createCompendium`), and the Adventure shelf has shipped
since 11.10.0. Nothing ships in the module, so link-on-demand needs no change
to the IP posture. A world compendium belongs to one world, so carrying an
adventure to another world stays on the ROADMAP.

## Link-on-demand

**Taking out is the Adventure's fill, narrowed.** Built: `takeOutMaps(book,
sceneIds)` and `restoreMissing(book)` (`cookbook/adventure-maps.mjs`, both
api-exported), through `importFromShelf` → `importFill(stored, {roots,
followHeld})` (`book-adventure.mjs`) → `fillPlan({roots, followHeld})`
(`adventure-binding.mjs`), then `claimHeldMaps` as the controls pass. The
closure is `refsOf`, with a Scene never followed. Three facts a later slice
relies on:

1. **A map comes only as a root.** `takeOutMaps` names the maps; `fillPlan`
   never wants an absent Scene that is not in `roots`.
2. **Organisations and people come only as roots or by shelf redirect.**
   Take-out roots no organisation, so an organisation whose map is taken out
   is not created and stays off the world. This is a choice put to the owner.
   `isShelvedKind` excludes factions, so `fillPlan` never redirects one to its
   shelf copy; a person is shelved and redirected. Whether a created place's
   link to an organisation still resolves is unconfirmed (S3b's walk).
3. **`restoreMissing` mends documents and never maps.** It passes no Scene
   root, so the Scene gate blocks every absent map, and a held document's
   references bring back only documents. A map put away and a map deleted by
   hand look the same (absent, and named by a held place), so no rule tells
   them apart; a map comes back only by a take-out.

**When a document comes out:** the Judge takes a map out from the Adventures
tab's per-map list (each map shown as in the world or on the shelf); a place
sheet's "open the map" takes its map out; a pregen handed out keeps core's
Import, which keeps the id. A shelf journal cannot be shown to players
(`_showEntry` resolves the uuid on the player's client, and the shelf is
closed to them), so it comes out first.

**Existing worlds:** nothing is deleted on upgrade. One Repair after the
ledger ships records the world's existing map ids; the first dry-run clear is
the migration; the clear refuses a document its book's ledger does not name.

## What is left

| | Slice | Days |
|---|---|---|
| S7 | Guide; this file deleted | 0.5 |

## Not verified

Whether a hook can act before core's teleport, and whether a GM seat reads a
player's saved fog. Everything else here is read from code and docs.
