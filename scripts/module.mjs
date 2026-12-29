/**
 * ACKS II — Extras: the single entry point declared in module.json.
 *
 * Every feature under scripts/<feature>/ is a side-effect script that registers
 * its own `Hooks.once("init")` / `Hooks.on(...)` handlers at import time.
 * Nothing here calls into them — importing IS the registration.
 *
 * That makes IMPORT ORDER the hook order, because Foundry fires same-hook
 * callbacks in the order they were registered. The order below is the family's
 * dependency order, not alphabetical:
 *
 *   lib/error-recorder  before all of them: it hears what the rest throws while loading.
 *   lib        first — everything else reads globalThis.acksExtras?.lib from its
 *              own hooks, and lib owns the shared registries (services, tables)
 *              and the core patches.
 *   magic      after classes — its sheet reads the class registry for the
 *              traditions a world's classes cast under, and the class spell
 *              picker reads the spell primitive; before character-sheet,
 *              which draws the Magic tab from it.
 *   magic-items after magic — it reads the imported item tables and consumes
 *              nothing of the spell feature; nothing consumes it.
 *   influence  before henchmen — henchmen consumes influence's Active Effect
 *              reaction convention (INFLUENCE_REACTION_KEY).
 *   location   after henchmen — the two import each other (henchmen pulls in
 *              LocationSheet; that sheet pulls the market engine, tables and
 *              dialogs back out of henchmen), so this order fixes which side
 *              finishes initializing first. The `location` Actor sub-type is
 *              registered once, by location/module.mjs, which owns it.
 *   factions   after location — its sheet reads the place layer and the
 *              district vocabulary through direct imports, and its api is
 *              what the henchmen feature asks for a standing shift at call
 *              time. Formation's hunt, the domain sheet and the importer
 *              import its leaf files (constants, standing); nothing imports
 *              its module.mjs.
 *   domains    after factions — its sheet reads the place layer and the
 *              faction sub-type through direct imports, and it publishes its
 *              api at init, before location's ready-time prune asks it which
 *              places are held; nothing imports it. It registers a paint
 *              layer and a map mode into battlemap's registries through
 *              direct imports of battlemap's files, which those imports
 *              evaluate first whatever this order says.
 *   markets    after location — it consumes lib registries, equipment's gear
 *              grant, henchmen's coin adapter/time/market-class rules, and
 *              location's market subtree; nothing consumes it.
 *   marketplace  after markets — it draws over the Ventures tab and stamps the
 *              market's posted days; its world-time listener registers at init,
 *              ahead of the markets' own at ready. Nothing imports it.
 *   treasure   after markets — its claims build the item the markets disguise,
 *              and deliver through lib bundles and money; nothing imports it.
 *   scene-search after treasure and formation — it registers its activities
 *              into lib's turn-plan registry and drives the pot; nothing imports it.
 *   monsters   near-last — no hooks depend on it, but battlemap reads its pure
 *              size-frontage reader (`sizes.mjs`), so it registers first of
 *              the two; henchmen's wage bill reads its pure `troop-wage.mjs`
 *              and the tables behind it at call time, which no order changes.
 *   battlemap  after monsters — sizes tokens from monsters' imported size
 *              frontage and formation's flags, both plain data imports.
 *   character-sheet after every feature it draws from — it reads equipment's
 *              loadout, the class registry, the abilities roller, henchmen's
 *              cards and location's storage through direct imports, and
 *              registers a sheet at ready that nothing else consumes.
 *   judge-screen after every feature its pages press — it opens their tools
 *              through direct imports; nothing consumes it.
 *   importer   last — it writes into what every other feature owns (the
 *              tables registry, the class builder, the sub-types, the ability
 *              model) and nothing consumes it except through the
 *              `ability-provider` service, which is looked up at call time.
 *
 * `lib/sheet-claim.mjs` is imported after all of them, and is the one entry
 * here whose position is load-bearing at RUNTIME rather than at import: it
 * takes back the default sheet for this module's sub-types, and has to run
 * after every ready-time sheet registration above it.
 */
import "./lib/error-recorder.mjs";
import "./lib/module.mjs";
import "./abilities/module.mjs";
import "./equipment/module.mjs";
import "./classes/module.mjs";
import "./magic/module.mjs";
import "./magic-items/module.mjs";
import "./formation/module.mjs";
import "./influence/module.mjs";
import "./henchmen/module.mjs";
import "./location/module.mjs";
import "./factions/module.mjs";
import "./domains/module.mjs";
import "./markets/module.mjs";
import "./marketplace/module.mjs";
import "./treasure/module.mjs";
import "./scene-search/module.mjs";
import "./monsters/module.mjs";
import "./battlemap/module.mjs";
import "./vehicles/module.mjs";
import "./character-sheet/module.mjs";
import "./judge-screen/module.mjs";
import "./importer/module.mjs";
import "./lib/sheet-claim.mjs";
