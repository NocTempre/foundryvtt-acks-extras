/* global game, canvas, ui, Hooks, foundry, document, fromUuid */
/**
 * The battlemap feature — map alignment and token scaling: a GM assistant that best-fits the scene grid to a battlemap image
 * from canvas samples, converts the confirmed scale into grid.distance, and
 * sizes tokens to their real footprints.
 */
import { acksExtras } from "../namespace.mjs";
import { MODULE_ID, LANG_PREFIX, FLAG_BATTLEMAP, CONTROL_GROUP, TOOL_OFF } from "./constants.mjs";
import { openAssistant } from "./assistant-app.mjs";
import {
  installTokenAutoScale,
  autoScaleEnabled,
  sizeForToken,
  rescaleSceneTokens,
  applyFootprintToSelected,
  resetSelectedFootprints,
} from "./token-scale.mjs";
import { installScaleMark } from "./scale-mark.mjs";
import { fitGrid, feetPerSquare, hexSizeFromBox, pixelsPerUnit, roundSuggestions, outputGridSize, scaleOnlyGrid } from "./calibrate-logic.mjs";
import {
  familyOfScene, sceneCountry, sceneSetup, sceneTravelSystem, sceneIncidents, writeSceneIncidents,
  writeSceneSetup,
} from "./scene-setup.mjs";
import { footprintFeet, tokenSpan } from "./footprint.mjs";
import { CAPTURE_MODES, session } from "./session.mjs";
import {
  terrainPaint,
  openCountryBrush,
  openTerrainPalette,
  terrainAtPoint,
  terrainRegionsOf,
  hexLabelFromOffset,
  paintHexAt,
  isHexScene,
  markBrushControl,
  layerRegionsOf,
  layerValueAt,
  paintableValues,
  registerTerrainPaintHooks,
  PAINT_LAYERS,
  TERRAIN_COLORS,
  TERRITORY_COLORS,
} from "./terrain-paint.mjs";
import {
  WATER_KINDS,
  armWaterPreset,
  installWaterControls,
  registerWaterHooks,
  waterFromSelection,
  waterKindLabel,
  waterUnder,
  waterWallData,
  waterWallsOf,
  wallWater,
} from "./water.mjs";
import { COUNTRY_KEYS, countryAt } from "./country.mjs";
import {
  ROAD_SURFACES,
  armAlleyPreset,
  armRoadPreset,
  installRoadControls,
  registerRoadHooks,
  roadDistance,
  roadFromSelection,
  roadGraph,
  roadSurfaceKeys,
  roadUnder,
  roadWallData,
  roadWallsOf,
  wallRoad,
} from "./roads.mjs";
import { installRoadMarkers } from "./road-markers.mjs";
import { installSceneNavigation, sessionFollowsScene } from "./scene-nav.mjs";
import { installMapModes, mapModes, mapView, openMapModes, registerMapMode, registerMapViewSetting, setMapView } from "./map-modes.mjs";
import { derivedRoutesOf, nodePoint, routesOf, stepBetweenHexes } from "./hex-routes.mjs";
import { elementOf, escape as esc } from "../lib/util.mjs";

const TEMPLATES = [
  `modules/${MODULE_ID}/templates/battlemap/assistant-body.hbs`,
  `modules/${MODULE_ID}/templates/battlemap/assistant-foot.hbs`,
  `modules/${MODULE_ID}/templates/battlemap/terrain-palette.hbs`,
  `modules/${MODULE_ID}/templates/battlemap/map-modes.hbs`,
];

Hooks.once("init", () => {
  installSceneControls();
  installSceneConfigRow();
  installTokenAutoScale();
  installScaleMark();
  registerTerrainPaintHooks();
  registerRoadHooks();
  installRoadControls();
  registerWaterHooks();
  installWaterControls();
  installRoadMarkers();
  registerMapViewSetting();
  installMapModes();
  installSceneNavigation();
  // The session owns the samples, so it is what a scene change clears — the
  // window is only a view and may not even be open.
  Hooks.on("canvasReady", () => session.onCanvasReady());
  // A system declared from a navigation card reaches an open panel's select;
  // any update of the session's scene re-plans, since a flag-only write redraws nothing.
  Hooks.on("updateScene", (scene, changes) => {
    sessionFollowsScene(session, scene, changes);
    session.onSceneUpdated(scene);
  });

  foundry.applications.handlebars
    .loadTemplates(TEMPLATES)
    .catch((err) => console.warn(`${MODULE_ID} | template preload skipped`, err));
});

Hooks.once("ready", () => {
  acksExtras.battlemap = {
    openAssistant,
    fitGrid,
    feetPerSquare,
    roundSuggestions,
    outputGridSize,
    pixelsPerUnit,
    scaleOnlyGrid,
    hexSizeFromBox,
    /** What a scene has been set up AS: the record, its declared travel
     *  system, and which grid family it already uses (scene-setup.mjs). */
    sceneSetup,
    sceneTravelSystem,
    familyOfScene,
    /** A city map's own incident list — its table, its shift after dark and
     *  the band it hands to the district — read and written (scene-setup.mjs). */
    sceneIncidents,
    writeSceneIncidents,
    footprintFeet,
    tokenSpan,
    sizeForToken,
    autoScaleEnabled,
    rescaleSceneTokens,
    applyFootprintToSelected,
    resetSelectedFootprints,
    /** Roads as walls (roads.mjs): the layer, the network, and what a walk
     *  along it costs — plus the hex links derived from it (hex-routes.mjs). */
    roads: {
      ROAD_SURFACES,
      roadSurfaceKeys,
      roadWallData,
      roadWallsOf,
      wallRoad,
      roadGraph,
      roadUnder,
      roadDistance,
      armRoadPreset,
      armAlleyPreset,
      roadFromSelection,
      routesOf,
      derivedRoutesOf,
      nodePoint,
      stepBetweenHexes,
    },
    /** Hex painting (terrain-paint.mjs): the map-prep brush on its layers
     *  and the reads the journey hangs off — a value by hex, labels from
     *  offsets. */
    terrain: {
      paintHexAt,
      terrainAtPoint,
      terrainRegionsOf,
      layerValueAt,
      layerRegionsOf,
      paintableValues,
      hexLabelFromOffset,
      isHexScene,
      openTerrainPalette,
      openCountryBrush,
      PAINT_LAYERS,
      TERRAIN_COLORS,
      TERRITORY_COLORS,
    },
    /** What a GM's map draws over its terrain (map-modes.mjs): the modes,
     *  a feature's own registered beside Territory, and this client's view. */
    mapModes: {
      registerMapMode,
      mapModes,
      mapView,
      setMapView,
      openMapModes,
    },
    /** Rivers and coasts as walls (water.mjs): the layer and its preset. */
    water: {
      WATER_KINDS,
      waterWallData,
      waterWallsOf,
      wallWater,
      waterUnder,
      waterKindLabel,
      armWaterPreset,
      waterFromSelection,
    },
    /** The country under a point (country.mjs) and the scene's own default
     *  under the brush (scene-setup.mjs), written through the setup record. */
    country: {
      COUNTRY_KEYS,
      countryAt,
      sceneCountry,
      writeSceneSetup,
    },
  };
});

/** Icon per capture mode, in the order `CAPTURE_MODES` lists them. */
const MODE_ICONS = {
  square: "fa-solid fa-vector-square",
  corners: "fa-solid fa-crosshairs",
  scale: "fa-solid fa-ruler-horizontal",
  eraser: "fa-solid fa-xmark",
};

/**
 * True when `event` is a press on the Battlemap group's own button in the
 * scene-controls column. Core remembers each control's last tool and, on that
 * press, calls the group's `onChange` and then the remembered tool's with
 * `active` true; a scripted `activate` hands no event, and a press on a tool
 * button targets the tool's own control, so neither matches.
 */
function isGroupPress(event) {
  return event?.target?.closest?.("[data-control]")?.dataset?.control === CONTROL_GROUP;
}

/**
 * Puts the group back on its resting tool on the next tick. A canvas-arming
 * tool whose remembered activation arrives with a press on the group's button
 * calls this instead of arming; core's `activate` then disarms that tool and
 * runs `off`, which disarms the session. It runs after the press, because
 * core is still inside its own activation when the tool's handler is called.
 */
function restAtOff() {
  setTimeout(() => ui.controls.activate({ tool: TOOL_OFF }), 0);
}

/**
 * Calibration gets a control group of its own. Each capture mode IS a
 * scene-control tool (Foundry keeps one active at a time for free); the
 * group carries no `layer`, since it drives the calibration overlay, not a
 * placeables layer. Activating the group opens the window; leaving it
 * disarms and nothing else — the window is dismissed only by its own close
 * control.
 *
 * Entering the group arms nothing, by two means. `activeTool` is `off` for a
 * group entered for the first time; for one entered again, core re-activates
 * the tool last used there, and each canvas-arming tool (the capture modes and
 * the country brush) answers that press on the group's button by resting the
 * group at `off` instead of arming. A tool picked on purpose, by a press on its
 * own button or by a scripted `activate`, arms as usual.
 *
 * See docs/battlemap/DECISIONS.md, "The panel is a window again, dismissed
 * by the toolbar."
 */
export function installSceneControls() {
  Hooks.on("getSceneControlButtons", (controls) => {
    if (!game.user.isGM) return;
    const tools = {};
    // The group's resting state: every other tool in the group draws on the map.
    tools[TOOL_OFF] = {
      name: TOOL_OFF,
      title: game.i18n.localize(`${LANG_PREFIX}.mode.off`),
      icon: "fa-solid fa-arrow-pointer",
      order: 0,
      onChange: (_event, active) => {
        if (active) session.disarm();
      },
    };
    CAPTURE_MODES.forEach((mode, i) => {
      tools[mode] = {
        name: mode,
        title: game.i18n.localize(`${LANG_PREFIX}.mode.${mode}`),
        icon: MODE_ICONS[mode],
        order: i + 1,
        // A mode tool is the ACTIVE tool while armed, so Foundry's own
        // one-at-a-time handling is the arming logic. A press on the group's
        // button re-activates the remembered tool, and that arms nothing.
        onChange: (event, active) => {
          if (active && isGroupPress(event)) restAtOff();
          else if (active) session.arm(mode);
          else if (session.mode === mode) session.disarm();
        },
      };
    });
    // The country brush is a canvas-arming tool like the capture modes, so
    // Foundry's one-active-tool rule is the exclusivity: arming it disarms
    // calibration, and vice versa. Hex map prep, GM-only, hex grids only; the
    // palette picks which of its layers it paints.
    tools.terrain = {
      name: "terrain",
      title: game.i18n.localize(`${LANG_PREFIX}.terrain.tool`),
      icon: "fa-solid fa-paintbrush",
      order: CAPTURE_MODES.length + 1,
      onChange: (event, active) => {
        if (active && isGroupPress(event)) restAtOff();
        else if (active) openCountryBrush({ by: "tool" });
        else terrainPaint.disarm();
      },
    };
    // Roads are drawn as WALLS with core's own wall tool. Each of these is a
    // PRESET (arms what the next wall is created as), so they are buttons, not
    // canvas modes — the "one is live" pip belongs to the wall tool, not here.
    // Each surface wears a glyph of its own, so no preset shares the walls
    // control's mark tool's.
    const roadIcon = { earth: "fa-mound", gravel: "fa-braille", paved: "fa-road" };
    ROAD_SURFACES.forEach((kind, i) => {
      tools[`route-${kind}`] = {
        name: `route-${kind}`,
        title: game.i18n.localize(`${LANG_PREFIX}.routes.${kind}`),
        icon: `fa-solid ${roadIcon[kind] ?? "fa-road"}`,
        order: CAPTURE_MODES.length + 2 + i,
        button: true,
        // ONE handler: v13+ calls BOTH `onChange` and `onClick` on a
        // `button: true` tool, so a second arming would arrive unasked.
        onChange: () => armRoadPreset({ surface: kind }),
      };
    });
    // Alley is a modifier on whichever road is armed, not a road of its own: a
    // paved alley and an earthen one are both alleys.
    tools["route-alley"] = {
      name: "route-alley",
      title: game.i18n.localize(`${LANG_PREFIX}.routes.alley`),
      icon: "fa-solid fa-road-barrier",
      order: CAPTURE_MODES.length + 2 + ROAD_SURFACES.length,
      button: true,
      onChange: () => armAlleyPreset(),
    };
    // Rivers and coasts are drawn as WALLS too, armed the way a road is: a
    // preset for core's wall tool, not a canvas mode.
    WATER_KINDS.forEach((kind, i) => {
      tools[`water-${kind}`] = {
        name: `water-${kind}`,
        title: game.i18n.localize(`${LANG_PREFIX}.water.preset.${kind}`),
        icon: kind === "coast" ? "fa-solid fa-umbrella-beach" : "fa-solid fa-water",
        order: CAPTURE_MODES.length + 4 + ROAD_SURFACES.length + i,
        button: true,
        // ONE handler, as for the road presets.
        onChange: () => armWaterPreset({ kind }),
      };
    });

    tools.wipe = {
      name: "wipe",
      title: game.i18n.localize(`${LANG_PREFIX}.samples.clearAll`),
      icon: "fa-solid fa-trash",
      order: CAPTURE_MODES.length + 10,
      button: true,
      // Clears every sample but keeps them for the panel's Restore; says what
      // went, or that nothing was there to clear.
      onChange: () => {
        const summary = session.clearSamples();
        ui.notifications.info(
          summary === null
            ? game.i18n.localize(`${LANG_PREFIX}.samples.nothingToClear`)
            : game.i18n.format(`${LANG_PREFIX}.samples.cleared`, { summary }),
        );
      },
    };
    tools.assistant = {
      name: "assistant",
      title: game.i18n.localize(`${LANG_PREFIX}.controls.assistant`),
      icon: "fa-solid fa-sliders",
      order: CAPTURE_MODES.length + 11,
      button: true,
      onChange: () => openAssistant(),
    };
    // What the map shows over its terrain. A button, not a canvas mode: the
    // mode it picks stays on through every control, and the window is only
    // its editor.
    tools.mapModes = {
      name: "mapModes",
      title: game.i18n.localize(`${LANG_PREFIX}.controls.mapModes`),
      icon: "fa-solid fa-layer-group",
      order: CAPTURE_MODES.length + 12,
      button: true,
      onChange: () => openMapModes(),
    };

    controls[CONTROL_GROUP] = {
      name: CONTROL_GROUP,
      title: game.i18n.localize(`${LANG_PREFIX}.controls.group`),
      icon: "fa-solid fa-ruler-combined",
      order: Object.keys(controls).length,
      visible: game.user.isGM,
      // Entering the group arms NOTHING: the first entry lands on `off`, and
      // a later one is rested at `off` by the canvas-arming tools above, since
      // core re-activates the tool last used in the group.
      activeTool: TOOL_OFF,
      tools,
      onChange: (_event, active) => {
        if (active) openAssistant();
        else session.disarm();
      },
    };
  });
  // The brush's button is drawn off on a scene with no hex grid, and the tools
  // are redrawn when the scene in view changes its grid type.
  Hooks.on("renderSceneControls", (_app, element) => {
    // Core's Walls group has a tool of the brush's own name, so only this
    // group's tools are marked.
    if (game.user.isGM && ui.controls?.control?.name === CONTROL_GROUP) markBrushControl(elementOf(element), canvas?.scene);
  });
  Hooks.on("updateScene", (scene, changes) => {
    if (game.user.isGM && scene === canvas?.scene && changes?.grid?.type !== undefined) ui.controls?.render?.({ parts: ["tools"] });
  });
}

/**
 * A second door in scene config: open the assistant, toggle the scene's
 * autoScale gate (whether tokens placed here are auto-sized to the scale), and
 * — on a city map only — say how big a block is drawn here and which incident
 * list is the city's own (`incidentsRow`).
 */
function installSceneConfigRow() {
  Hooks.on("renderSceneConfig", (app, element) => {
    if (game.system?.id !== "acks" || !game.user.isGM) return;
    const root = elementOf(element);
    if (!root) return;
    root.querySelectorAll(".acks-extras-battlemap-row").forEach((n) => n.remove());
    // Anchored like the location row: under the Basics tab's navName group,
    // falling back to the tab's last group so the control never vanishes.
    const basics = root.querySelector('.tab[data-tab="basics"]') ?? root;
    const anchor =
      root.querySelector('[name="navName"]')?.closest(".form-group") ??
      basics.querySelector(".form-group:last-of-type");
    if (!anchor) {
      console.warn(`${MODULE_ID} | scene config: no anchor for the battlemap row`);
      return;
    }

    const scene = app.document;
    const flag = scene.getFlag(MODULE_ID, FLAG_BATTLEMAP) ?? {};
    // A block is only a unit on a map that has been declared a city; offering
    // the field on a dungeon would invite a number nothing reads.
    const city = flag.mapSystem === "settlement";
    const group = document.createElement("div");
    group.className = "form-group acks-extras-battlemap-row";
    group.innerHTML = `
      <label>${game.i18n.localize(`${LANG_PREFIX}.sceneConfig.label`)}</label>
      <div class="form-fields">
        <button type="button" class="acks-extras-battlemap-open">
          <i class="fa-solid fa-ruler-combined"></i> ${game.i18n.localize(`${LANG_PREFIX}.sceneConfig.open`)}
        </button>
        <label class="acks-extras-battlemap-auto">
          <input type="checkbox" class="acks-extras-battlemap-autoscale" ${flag.autoScale ? "checked" : ""}>
          ${game.i18n.localize(`${LANG_PREFIX}.sceneConfig.autoScale`)}
        </label>
        ${city ? `<label class="acks-extras-battlemap-block">
          ${game.i18n.localize(`${LANG_PREFIX}.sceneConfig.blockFeet`)}
          <input type="number" min="0" step="1" class="acks-extras-battlemap-blockfeet"
                 value="${flag.blockFeet > 0 ? Number(flag.blockFeet) : ""}"
                 placeholder="${scene.grid?.units ?? ""}">
        </label>` : ""}
      </div>
      <p class="hint">${game.i18n.localize(`${LANG_PREFIX}.sceneConfig.${city ? "blockHint" : "hint"}`)}</p>`;
    anchor.after(group);

    group.querySelector(".acks-extras-battlemap-open").addEventListener("click", () => openAssistant(scene));
    // Written immediately rather than on form submit: the gate is a flag, and
    // the scene-config submit handler knows nothing about it.
    group.querySelector(".acks-extras-battlemap-autoscale").addEventListener("change", async (ev) => {
      await scene.setFlag(MODULE_ID, FLAG_BATTLEMAP, { ...flag, autoScale: ev.currentTarget.checked });
    });
    // Blank or zero clears the declaration — silence is what the city
    // tracker reads as "use walking speed".
    group.querySelector(".acks-extras-battlemap-blockfeet")?.addEventListener("change", async (ev) => {
      const feet = Number(ev.currentTarget.value);
      await scene.setFlag(MODULE_ID, FLAG_BATTLEMAP, {
        ...scene.getFlag(MODULE_ID, FLAG_BATTLEMAP) ?? {},
        blockFeet: Number.isFinite(feet) && feet > 0 ? feet : null,
      });
    });
    if (city) group.after(incidentsRow(scene));
  });
}

/**
 * The city's own incident list, on a city map: the table, what it adds
 * after dark, and the band it hands to the district the party is in. Each
 * control writes on change; the table field takes a UUID or a drop, and one
 * that is not a readable RollTable is refused and put back.
 */
function incidentsRow(scene) {
  const say = (key) => game.i18n.localize(`${LANG_PREFIX}.sceneConfig.${key}`);
  const held = scene.getFlag(MODULE_ID, FLAG_BATTLEMAP)?.incidents ?? {};
  const figure = (v) => (Number.isFinite(Number(v)) && Number(v) !== 0 ? Number(v) : "");
  const row = document.createElement("div");
  row.className = "form-group acks-extras-battlemap-row acks-extras-battlemap-incidents";
  row.innerHTML = `
    <label>${say("incidents")}</label>
    <div class="form-fields">
      <input type="text" class="acks-extras-battlemap-incident-table" aria-label="${esc(say("incidentTable"))}"
             value="${esc(held.tableUuid ?? "")}" placeholder="${esc(say("incidentTablePlaceholder"))}">
      <label class="acks-extras-battlemap-figure">
        ${say("incidentAfterDark")}
        <input type="number" step="1" class="acks-extras-battlemap-incident-dark" value="${figure(held.afterDark)}">
      </label>
      <label class="acks-extras-battlemap-figure">
        ${say("incidentBand")}
        <input type="number" min="1" step="1" class="acks-extras-battlemap-incident-from" value="${figure(held.bandFrom)}">
      </label>
      <input type="number" min="1" step="1" class="acks-extras-battlemap-incident-to"
             aria-label="${esc(say("incidentBandTo"))}" value="${figure(held.bandTo)}">
    </div>
    <p class="hint">${say("incidentsHint")}</p>`;

  const tableInput = row.querySelector(".acks-extras-battlemap-incident-table");
  const setTable = async (uuid) => {
    const text = String(uuid ?? "").trim();
    if (text) {
      const doc = await fromUuid(text).catch(() => null);
      if (doc?.documentName !== "RollTable") {
        ui.notifications?.warn(say("incidentTableUnknown"));
        tableInput.value = sceneIncidents(scene)?.tableUuid ?? "";
        return;
      }
    }
    tableInput.value = text;
    await writeSceneIncidents(scene, { tableUuid: text || null });
  };
  tableInput.addEventListener("change", (ev) => setTable(ev.currentTarget.value));
  tableInput.addEventListener("drop", (ev) => {
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(ev);
    if (data?.type !== "RollTable" || !data.uuid) return;
    ev.preventDefault();
    ev.stopPropagation();
    setTable(data.uuid);
  });
  for (const [selector, key] of [
    [".acks-extras-battlemap-incident-dark", "afterDark"],
    [".acks-extras-battlemap-incident-from", "bandFrom"],
    [".acks-extras-battlemap-incident-to", "bandTo"],
  ]) {
    row.querySelector(selector).addEventListener("change", (ev) => writeSceneIncidents(scene, { [key]: ev.currentTarget.value }));
  }
  return row;
}
