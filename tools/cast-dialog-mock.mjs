// @ts-check
/** The cast dialog's world for a suite: the globals its window reads, a cast's context, and a window opened and drawn. */
import { setTimeout } from "node:timers/promises";
import { CountedApplication } from "./app-mock.mjs";
import { sevens, stage } from "./foundry-mock.mjs";

/** @typedef {Record<string, unknown>} Bag */

/**
 * Sets those globals, a Player seated: `notices` takes each warning, `drags` each drop zone's config and `loaded` each partial asked for.
 * @param {{notices: string[], drags?: Bag[], loaded?: string[], hooks?: object, statusEffects?: Bag[], result?: string}} world
 */
export function castDialogWorld({ notices, drags = [], loaded = [], hooks = { on: () => 1 }, statusEffects = [], result }) {
  /**
   * @this {{bind: () => null}}
   * @param {Bag} config
   */
  function DragDrop(config) {
    drags.push(config);
    this.bind = () => null;
  }
  stage({
    Hooks: hooks,
    ui: { notifications: { warn: (/** @type {string} */ m) => notices.push(m) } },
    foundry: { applications: {
      handlebars: {
        loadTemplates(/** @type {string[]} */ list) {
          loaded.push(...list);
          return Promise.resolve();
        },
      },
      api: { ApplicationV2: CountedApplication },
      ux: { DragDrop: { implementation: DragDrop }, TextEditor: { implementation: { getDragEventData: (/** @type {Bag} */ e) => e["data"] } } },
    } },
    game: {
      i18n: { format: (/** @type {string} */ key, /** @type {unknown} */ data) => (data ? `${key}|${JSON.stringify(data)}` : key) },
      settings: { get: () => "public" },
      user: { id: "u1", isGM: false, targets: new Set() },
    },
  });
  Object.assign(globalThis, { CONFIG: { ChatMessage: { modes: {} }, statusEffects }, Roll: sevens(result) });
}

/** What the dialog is handed for a cast in one mode, at level 3, by a Player: `own` over it. */
export const castContext = (/** @type {Bag} */ own) => ({
  modes: ["normal"],
  groups: { normal: [] },
  rows: [],
  level: { value: 3, source: "class" },
  targets: [],
  holders: [],
  gaps: {},
  verdicts: { normal: [] },
  caster: { name: "Testcaster", img: "c.png" },
  cite: "p. 9",
  isGM: false,
  ...own,
});

/**
 * Opens a counted window and waits until it is drawn: the window, and the promise of its answer.
 * @param {typeof CountedApplication & {wait: (ctx: object) => Promise<unknown>}} Window
 * @param {object} ctx
 * @param {number} [ms]
 */
export async function openWindow(Window, ctx, ms = 30) {
  Window.instances.length = 0;
  const asked = Window.wait(ctx);
  await setTimeout(ms);
  return { asked, dialog: Window.instances[0] };
}
