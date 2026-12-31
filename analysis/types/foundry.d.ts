/**
 * What this module's world looks like to the type check: Foundry's own types
 * (`fvtt-types`), the game loaded, and the ACKS system's document data.
 */
import "fvtt-types";
import type { AcksSystemData } from "./acks-system.js";

type Flags = Record<string, unknown>;
interface ModuleFlags { "acks-extras"?: Flags; "acks"?: Flags }

declare global {
  interface AssumeHookRan { ready: never }

  /** The lib-wrapper module's API, undefined where that module is not active. */
  /** This module's public API, set at init; each surface under `lib` is read and narrowed where it is used. */
  var acksExtras: { lib: Record<string, unknown> } | undefined;

  // A var, so `globalThis.libWrapper` reads it too.
  var libWrapper:
    | {
        register(
          packageId: string,
          target: string,
          fn: (...args: never[]) => unknown,
          type?: "WRAPPER" | "MIXED" | "OVERRIDE",
          options?: { chain?: boolean; perf_mode?: "NORMAL" | "FAST" | "AUTO"; bind?: unknown[] },
        ): number;
        unregister(packageId: string, target: string | number, fail?: boolean): void;
        unregister_all(packageId: string): void;
      }
    | undefined;
}

declare module "fvtt-types/configuration" {
  interface SystemNameConfig { name: "acks" }
  namespace Hooks {
    /** Hooks other modules call that this module listens for. */
    interface HookConfig {
      /** The Polyglot module, once its language provider is set up. */
      "polyglot.languageProvider.ready": () => void;
      /** Automated Animations, before it plays: its gathered data, which a handler may amend. */
      /** Core's render hook for the token HUD; fvtt-types declares the render hooks of AppV2 sheets, not of the HUD. */
      renderTokenHUD: (hud: foundry.applications.hud.TokenHUD, html: HTMLElement, context: unknown, options: unknown) => void;
      /** This module's own, `lib/mount.mjs`: a rider has mounted, or dismounted (the mount null once it is gone). */
      acksLibMounted: (rider: import("../../scripts/lib/mount.mjs").MountActor, mount: import("../../scripts/lib/mount.mjs").MountActor) => void;
      acksLibDismounted: (rider: import("../../scripts/lib/attachment.mjs").FlagActor, mount: Actor.Implementation | null) => void;
      /** This module's own, `equipment/locks.mjs`: a character has picked a container's lock. */
      "acksExtras.lockPicked": (actor: Actor.Stored, container: Item.Stored) => void;
      /** This module's own, `lib/follower-card.mjs`: a Follower Card's context, for a feature to add what only it knows. */
      acksExtrasFollowerCardContext: (actor: Actor.Implementation, ctx: { interactive?: boolean; bandChips: object[]; [field: string]: unknown }) => void;
      /** This module's own, `lib/group-encounter.mjs`: the line a group's Roll opens on, which a feature answers by writing `context`. */
      acksExtrasGroupRollContext: (answer: { scene: Scene.Stored | null; context: import("../../scripts/lib/group-encounter-logic.mjs").RollContext }) => void;
      /** This module's own, `lib/status-effects.mjs`: a combatant's turn began, or ended, once per real turn. */
      "acksExtras.turnBegan": (combat: Combat.Implementation, combatantId: string, details: { round: number }) => void;
      "acksExtras.roundEnded": (combat: Combat.Implementation, details: { round: number }) => void;
      "acksExtras.turnEnded": (combat: Combat.Implementation, combatantId: string, details: { round: number; path: TokenDocument.Implementation["movementHistory"] }) => void;
      /** This module's own, `lib/template-generate.mjs`: a template's creature is resolved and not yet written. */
      "acksExtras.templateResolved": (ctx: import("../../scripts/lib/template-generate.mjs").GenerateContext) => void;
      /** This module's own, `influence/influence-app.mjs`: an influence page gathers its rows, and its throw is made. */
      "acksExtras.influenceModifiers": (context: { modifiers: unknown[] }) => void;
      "acksExtras.influenceRollComplete": (payload: unknown) => void;
      /** This module's own, `henchmen/engine`: an offer of service was answered, and the slander spoken at a market changed. */
      "acksExtras.hiringOutcome": (answered: { employer: Actor; result: object; [detail: string]: unknown }) => void;
      "acksExtras.slanderChanged": (changed: { location: unknown; subject: object }) => void;
      "aa.getRequiredData": (data: Record<string, unknown> | null | undefined) => void;
      /** Core's header controls of a compendium window, which a handler adds to; fvtt-types declares no per-class hook of them. */
      getHeaderControlsCompendium: (app: { collection?: object | null | undefined }, controls: { icon: string; label: string; onClick: () => void }[]) => void;
      /** Core's right-click menu of a RollTable directory or compendium, which a handler adds to. */
      getRollTableContextOptions: (app: { collection?: object | null | undefined }, entries: import("../../scripts/location/pack-entries.mjs").MenuEntry[]) => void;
      /** Core's ApplicationV2 `_doEvent` before every render; fvtt-types declares only the render hooks. */
      preRenderApplicationV2: (
        app: foundry.applications.api.ApplicationV2.Any,
        context: unknown,
        // Core's render options carry the frame's `resizable` too, which fvtt-types leaves out.
        options: foundry.applications.api.ApplicationV2.RenderOptions & { window?: { resizable?: boolean } },
      ) => void;
    }
  }
  interface RequiredModules { "acks-extras": true }
  interface DataConfig { Actor: AcksSystemData["Actor"]; Item: AcksSystemData["Item"] }
  interface SourceConfig { Actor: AcksSystemData["Actor"]; Item: AcksSystemData["Item"] }
  interface FlagConfig {
    ActiveEffect: ModuleFlags;
    Actor: ModuleFlags;
    AmbientLight: ModuleFlags;
    ChatMessage: ModuleFlags;
    Combat: ModuleFlags;
    Combatant: ModuleFlags;
    Drawing: ModuleFlags;
    Folder: ModuleFlags;
    Item: ModuleFlags;
    JournalEntry: ModuleFlags;
    JournalEntryPage: ModuleFlags;
    Macro: ModuleFlags;
    Note: ModuleFlags;
    Region: ModuleFlags;
    RollTable: ModuleFlags;
    Scene: ModuleFlags;
    Tile: ModuleFlags;
    Token: ModuleFlags;
    User: ModuleFlags;
    Wall: ModuleFlags;
  }
}

/** The token create option this module's hooks read (`KEEP_HIT_POINTS_OPTION`, constants.mjs); fvtt-types has no configuration interface for operation keys, so the document's own is merged. */
declare global {
  namespace TokenDocument {
    namespace Database {
      interface CreateOperation {
        "acks-extras.keepHitPoints"?: boolean;
      }
    }
  }
}
