/* global foundry, game, canvas, ui, Hooks */
/**
 * The region map's picture switch: a Token Controls button, Region map picture,
 * and the window it opens. The window lists the pictures this seat can offer for
 * the viewed region scene (the pictures already made on the server, those this
 * seat can cut now from an open book whose PDF it can reach, the held map files,
 * and the made pictures of map files the world does not hold), in the order the
 * region map ranks them, each with the tags a Judge needs to choose by: whose copy
 * it is, whether it is made on first showing, whether it lies by its size alone,
 * and which one the scene shows now. Only the shown picture is selected when the
 * window opens. Show writes the initial level's `background.src` and `textures`
 * (`levelSwitch`) and nothing else.
 *
 * The button is drawn for the scene whose stamp names a region output and for a
 * seat Foundry lets update that scene; no role is read. A Judge's copy carries a
 * warning on every seat while it is selected, since everyone viewing the scene
 * sees what it prints. The list is read each time the window opens and nothing is
 * kept between opens. The pure half (`regionOutputOf`, `pictureWindowContext`,
 * `windowHtml`, `showPicture`) takes the seat's facts as an argument.
 */
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { BOOKS } from "../books.mjs";
import { data, bookOfCookbookId } from "../importing/state.mjs";
import { isRegionOutput, outputExtraction, pictureOrder, sceneFrame } from "../scene-binding.mjs";
import { levelSwitch, pictureQueue, regionInputs, regionRoute, switchChoices, texturePlacement } from "../transforms/region-scene.mjs";
import { isPixelMiss } from "../executor.mjs";
import { artDirectoryListing, madeRegionRaster, pressOutputItem, pressedRegionPicture, regionBookCuts, regionRasterHeld, regionRasterPlacement } from "../region-press.mjs";
import { worldRasterShelf } from "../raster-shelf.mjs";
import { escape as esc } from "../../lib/util.mjs";
import { notifyFault } from "../../lib/notify.mjs";

const loc = (key, values) => (values ? game.i18n.format(`${LANG_PREFIX}.${key}`, values) : game.i18n.localize(`${LANG_PREFIX}.${key}`));

/** The tool's name on the Token Controls. */
const TOOL = "acksRegionPicture";

/** The chip class of each tag, the Books tab's own tag styles; the warn chip is the band's own. */
const CHIP = Object.freeze({
  ghost: "acks-tag--ghost",
  solid: "acks-tag--solid",
  warn: "acks-extras-importer-raster-chip--warn",
});

/** A clause made a sentence: capital first, full stop last. */
const sentence = (clause) => `${clause.charAt(0).toUpperCase()}${clause.slice(1)}.`;

/**
 * What the seat can do for a region scene's pictures, read from the live world:
 * whether it can cut a picture from a book, whether it may upload files, which map
 * files are held, where each held one's picture is and where it lies on the map,
 * which page pictures are already on the server, and the made picture and
 * placement of a map file the world does not hold.
 * @returns {{canCut: (bookId: string) => Promise<boolean>, canMake: boolean, rasterHeld: (source: string, file: string) => boolean,
 *   rasterPath: (source: string, file: string) => ?string, placementOf: (source: string, file: string, entry: object) => ?object,
 *   madePath: (id: string, input: object) => Promise<?string>,
 *   madeRaster: (source: string, file: string, entry: object, shown: ?string) => Promise<?{path: string, placement: ?object}>}}
 */
export function liveSeat() {
  // One listing of the art directory serves every picture this seat's window checks, and is not asked for until one is.
  let listing;
  const names = () => (listing ??= artDirectoryListing());
  return {
    canCut: regionBookCuts,
    canMake: Boolean(game.user?.can("FILES_UPLOAD")),
    rasterHeld: regionRasterHeld,
    rasterPath: (source, file) => worldRasterShelf().entry(source, file)?.picture ?? null,
    placementOf: (source, file, entry) => (regionRasterHeld(source, file) ? regionRasterPlacement(source, file, entry) : null),
    madePath: (id, input) => pressedRegionPicture(id, input, names()),
    madeRaster: (source, file, entry, shown) => madeRegionRaster({ source, file, entry, shown, listing: names() }),
  };
}

/**
 * The region output a scene is, from the cookbook flag its build stamped: its
 * cookbook id, its loaded row and the scale it was made at. Null for a scene that
 * is not stamped as a region output, or whose stamp holds no scale.
 * @param {object} scene
 * @param {Iterable<object>} [books] the loaded cookbook files; with none loaded the row is null
 * @returns {{id: string, row: ?object, pixelsPerPoint: number}|null}
 */
export function regionOutputOf(scene, books = data.books.values()) {
  const flag = scene?.getFlag?.(MODULE_ID, "cookbook");
  const pixelsPerPoint = Number(flag?.pixelsPerPoint);
  if (!flag?.id || regionRoute(flag.id) !== "output" || !(pixelsPerPoint > 0)) return null;
  let row = null;
  for (const cb of books) {
    const found = cb?.scenes?.[flag.id];
    if (isRegionOutput(found?.scene)) row = found;
  }
  return { id: flag.id, row, pixelsPerPoint };
}

/**
 * Whether the Region map picture button is drawn for the scene on this seat: the
 * scene is a region output and Foundry lets the user update it. The cookbook is
 * not asked, since controls are first drawn before it has loaded.
 * @param {object} scene
 * @param {object} user
 * @returns {boolean}
 */
export function mayShowPicture(scene, user) {
  return Boolean(regionOutputOf(scene, [])) && Boolean(scene.canUserModify?.(user, "update"));
}

/**
 * What the window lists and says, localized, for one scene on one seat. `rows`
 * are the pictures in the region map's `show` order, each `{id, label, judge,
 * shown, firstShowing, tags}` where a tag is `{text, tip, chip}`; `choices` are
 * the same pictures as `switchChoices` gives them, for the write. `selected` is
 * the shown row's id, null where no row is shown; `empty` is true when there is
 * nothing to show. A scene whose size is no longer the imported frame's has
 * `resized` set.
 *
 * @param {object} o
 * @param {object} o.scene the viewed region scene
 * @param {{id: string, row: object, pixelsPerPoint: number}} o.output `regionOutputOf`, with its row loaded
 * @param {Iterable<[string, object]>} [o.books] the loaded cookbook files by book id
 * @param {ReturnType<typeof liveSeat>} [o.seat]
 */
export async function pictureWindowContext({ scene, output, books = data.books, seat = liveSeat() }) {
  const block = output.row.scene;
  const inputs = regionInputs(books, output.id);
  const fileOf = (id) => (block.rasters ?? []).find((r) => r.key === id) ?? null;
  const shownSrc = scene.initialLevel?.background?.src ?? null;
  const paths = {};
  // By `source.file`: the placement of each made picture whose map file the world does not hold.
  const unheld = new Map();
  // The pages with no made picture this seat can cut one for; each book is asked once.
  const cuttable = new Set();
  const asked = new Map();
  await Promise.all((block.show ?? []).map(async (id) => {
    const file = fileOf(id);
    if (file) {
      if (seat.rasterHeld(file.source, file.file)) paths[id] = seat.rasterPath(file.source, file.file);
      else {
        const made = await seat.madeRaster(file.source, file.file, file, shownSrc);
        if (made) unheld.set(`${file.source}.${file.file}`, made.placement);
        paths[id] = made?.path ?? null;
      }
      return;
    }
    paths[id] = inputs[id] ? await seat.madePath(id, inputs[id]) : null;
    if (!inputs[id] || paths[id] || !seat.canMake) return;
    const book = bookOfCookbookId(id);
    if (!asked.has(book)) asked.set(book, seat.canCut(book));
    if (await asked.get(book)) cuttable.add(id);
  }));
  const held = (id) => {
    const file = fileOf(id);
    if (file) return seat.rasterHeld(file.source, file.file) || Boolean(paths[id]);
    return Boolean(inputs[id]) && (Boolean(paths[id]) || cuttable.has(id));
  };
  const placed = new Map();
  const placementOf = (source, file, entry) => {
    const key = `${source}.${file}`;
    const answer = unheld.has(key) ? unheld.get(key) : seat.placementOf(source, file, entry);
    placed.set(key, answer);
    return answer;
  };
  const choices = switchChoices(pictureQueue(block, inputs, pictureOrder(block, held).listed, placementOf), { paths, shown: shownSrc });
  const rows = choices.map((choice) => {
    const { item } = choice;
    const tags = [];
    let label;
    if (item.raster) {
      label = loc("regionPicture.rowFiles", { files: loc("rasters.regionMapFiles"), copy: loc(`rasters.file.${item.raster.file}`) });
    } else {
      label = loc("regionPicture.row", { book: BOOKS[bookOfCookbookId(choice.id)]?.short ?? bookOfCookbookId(choice.id), page: item.input.page });
    }
    if (item.audience) tags.push({ text: loc(`rasters.file.${item.audience}`), tip: "", chip: CHIP.ghost });
    const firstShowing = !item.raster && !choice.made;
    if (firstShowing) tags.push({ text: loc("regionPicture.firstShowing"), tip: loc("regionPicture.firstShowingTip"), chip: CHIP.ghost });
    const where = item.raster ? placed.get(`${item.raster.source}.${item.raster.file}`) : null;
    // The shown picture of an unheld file lies by the level's own textures, not by its size.
    if (where?.state === "unaligned" && !(where.why === "notheld" && choice.shown)) tags.push({ text: loc("rasters.place.unaligned"), tip: sentence(loc(`rasters.unaligned.${where.why}`)), chip: CHIP.warn });
    if (choice.shown) tags.push({ text: loc("regionPicture.shown"), tip: "", chip: CHIP.solid });
    return { id: choice.id, label, judge: choice.judge, shown: choice.shown, firstShowing, tags };
  });
  const frame = sceneFrame(outputExtraction(block), { pixelsPerPoint: output.pixelsPerPoint });
  return {
    title: loc("regionPicture.tool"),
    intro: loc("regionPicture.intro"),
    warning: loc("regionPicture.judgeWarning"),
    resized: scene.width !== frame.width || scene.height !== frame.height ? loc("regionPicture.resized") : "",
    empty: rows.length ? "" : loc("regionPicture.empty"),
    rows,
    choices,
    selected: rows.find((r) => r.shown)?.id ?? null,
  };
}

/** A failure said where the Judge is looking, with the module id every notice leads with. */
const fail = (key, values) => notifyFault("error", `${MODULE_ID} | ${loc(key, values)}`);

/** One tag as markup; its tooltip is localized text. */
const tagHtml = (tag) => `<span class="acks-tag ${tag.chip}"${tag.tip ? ` data-tooltip="${esc(tag.tip)}"` : ""}>${esc(tag.text)}</span>`;

/**
 * The window's content: the intro, a resized line where the scene's size has
 * changed, and a radio row for each picture with its tags; a Judge's copy is
 * followed by its warning, shown while the row is selected.
 * @param {Awaited<ReturnType<typeof pictureWindowContext>>} context
 * @returns {string}
 */
export function windowHtml(context) {
  const rows = context.rows.map((row) => {
    const selected = row.id === context.selected;
    return `<div class="acks-extras-importer-picture-row${selected ? " is-selected" : ""}" data-picture-row="${esc(row.id)}">
      <label><input type="radio" name="picture" value="${esc(row.id)}"${selected ? " checked" : ""}> <span>${esc(row.label)}</span></label>
      ${row.tags.map(tagHtml).join("")}
    </div>${row.judge ? `<p class="acks-extras-importer-picture-warn" data-picture-warn="${esc(row.id)}"${selected ? "" : " hidden"}>${esc(context.warning)}</p>` : ""}`;
  }).join("");
  return `${context.resized ? `<p class="acks-extras-importer-picture-warn">${esc(context.resized)}</p>` : ""}
    <p class="notes">${esc(context.empty || context.intro)}</p>
    ${rows ? `<div class="acks-extras-importer-picture-list" role="radiogroup" aria-label="${esc(context.title)}">${rows}</div>` : ""}`;
}

/**
 * Show one picture: make it where it is not on the server, then write the
 * initial level's background and the seven fields that lay it in the scene
 * rectangle, exactly `levelSwitch`'s update. A page picture already made is laid
 * without opening its book; a held map file's picture is the shelf's. The made
 * picture of a map file the world does not hold is laid from its path, and where
 * the level already shows it nothing is written, so the level keeps its own
 * textures. A picture that cannot be made says so in a notification and writes
 * nothing.
 *
 * @param {object} o
 * @param {object} o.scene the viewed region scene
 * @param {{id: string, row: object, pixelsPerPoint: number}} o.output
 * @param {{item: object, id: string, path: ?string}} o.choice a row of `switchChoices`
 * @param {string} o.label the row's label, for the notice
 * @param {{canCut: (bookId: string) => Promise<boolean>, rasterHeld: (source: string, file: string) => boolean}} [o.seat]
 * @returns {Promise<boolean>} whether the level shows the picture
 */
export async function showPicture({ scene, output, choice, label, seat = liveSeat() }) {
  const block = output.row.scene;
  const { item } = choice;
  const frame = sceneFrame(outputExtraction(block), { pixelsPerPoint: output.pixelsPerPoint });
  // A map file the world does not hold has only its made picture: there is nothing to press it from.
  const unheld = Boolean(item.raster) && !seat.rasterHeld(item.raster.source, item.raster.file);
  let path;
  let textures;
  try {
    if ((!item.raster || unheld) && choice.path) {
      path = choice.path;
      textures = texturePlacement({ input: item.input, crop: item.crop, output: block, frame });
    } else {
      if (!item.raster && !(await seat.canCut(bookOfCookbookId(choice.id)))) {
        fail("regionPicture.openBook", { label });
        return false;
      }
      ({ path, textures } = await pressOutputItem({ outputId: output.id, item, scene: block, frame, pixelsPerPoint: output.pixelsPerPoint }));
    }
  } catch (error) {
    if (isPixelMiss(error)) fail("regionPicture.openBook", { label });
    else {
      console.error(`${MODULE_ID} | region picture ${choice.id} could not be made`, error);
      fail("regionPicture.failed", { label });
    }
    return false;
  }
  const level = scene.initialLevel;
  if (unheld && level.background?.src === path) return true;
  await level.update(levelSwitch(level.id, path, textures));
  return true;
}

/**
 * Open the Region map picture window for a scene and, on Show, switch it to the
 * picture chosen. Resolves with the id of the picture shown, or null when the
 * window was cancelled, the scene is not one this seat may switch or the picture
 * could not be made.
 * @param {object} [scene] the viewed scene
 * @returns {Promise<string|null>}
 */
export async function openRegionPicture(scene = canvas.scene) {
  const output = regionOutputOf(scene);
  if (!output || !scene.canUserModify(game.user, "update")) return null;
  const context = output.row ? await pictureWindowContext({ scene, output }) : { title: loc("regionPicture.tool"), intro: "", warning: "", resized: "", empty: loc("regionPicture.empty"), rows: [], choices: [], selected: null };
  const chosen = await foundry.applications.api.DialogV2.wait({
    window: { title: context.title },
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-importer-dialog"],
    position: { width: 560 },
    content: windowHtml(context),
    buttons: [
      { action: "show", label: loc("regionPicture.show"), icon: "fa-solid fa-check", default: true, callback: (_event, button) => button.form?.elements?.picture?.value || false },
      { action: "cancel", label: loc("regionPicture.cancel"), icon: "fa-solid fa-xmark", callback: () => false },
    ],
    render: (_event, dialog) => {
      const root = dialog.element ?? dialog;
      const show = root.querySelector('[data-action="show"]');
      const sync = () => {
        const id = root.querySelector('input[name="picture"]:checked')?.value;
        if (show) show.disabled = !id;
        for (const row of root.querySelectorAll("[data-picture-row]")) row.classList.toggle("is-selected", row.dataset.pictureRow === id);
        for (const warn of root.querySelectorAll("[data-picture-warn]")) warn.hidden = warn.dataset.pictureWarn !== id;
      };
      for (const input of root.querySelectorAll('input[name="picture"]')) input.addEventListener("change", sync);
      sync();
    },
  });
  if (!chosen) return null;
  const index = context.rows.findIndex((row) => row.id === chosen);
  if (index === -1) return null;
  return (await showPicture({ scene, output, choice: context.choices[index], label: context.rows[index].label })) ? chosen : null;
}

/**
 * Whether an update's changes touch a scene's ownership, as a nested object or as dotted keys.
 * @param {object} changes
 * @returns {boolean}
 */
export const changesOwnership = (changes) => changes?.ownership !== undefined || Object.keys(changes ?? {}).some((key) => key.startsWith("ownership."));

/** The button's visibility is read when the controls are prepared, and core prepares them on a canvas draw only: a change of the viewed scene's ownership prepares them again on this seat. */
Hooks.on("updateScene", (scene, changes) => {
  if (scene.id !== canvas?.scene?.id || !changesOwnership(changes) || !regionOutputOf(scene, [])) return;
  ui.controls?.render?.({ reset: true });
});

/** The button on the Token Controls: drawn for a region scene on a seat that may update it, one handler only (a `button: true` tool is called on `onChange` and `onClick` alike). */
Hooks.on("getSceneControlButtons", (controls) => {
  const tokens = controls.tokens ?? controls.find?.((c) => c.name === "tokens" || c.name === "token");
  if (!tokens) return;
  const tool = {
    name: TOOL,
    title: loc("regionPicture.tool"),
    icon: "fa-solid fa-map",
    button: true,
    visible: mayShowPicture(canvas?.scene, game.user),
    onChange: () => openRegionPicture().catch((error) => {
      console.error(`${MODULE_ID} | region map picture`, error);
      fail("regionPicture.failed", { label: loc("regionPicture.tool") });
    }),
  };
  if (Array.isArray(tokens.tools)) tokens.tools.push(tool);
  else tokens.tools[tool.name] = tool;
});
