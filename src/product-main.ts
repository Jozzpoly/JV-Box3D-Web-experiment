import "./style.css";
import "./mobile-driving-controls.css";
import "./mobile-driving-polish.css";
import "./direct-rotation-steering.css";
import "./utility-drawer.css";
import "./spawn-calibration-ui.css";

import { configureScenePackageTransform } from "./scene/scene-package.js";
import {
  configureProductWorldLoader,
  loadProductWorld,
  type ProductWorldLoader,
} from "./scene/product-world.js";
import {
  loadLocalFullProductWorld,
} from "./scene/local-full-product-world.js";
import {
  loadMapOnlyProductWorld,
} from "./scene/map-only-product-world.js";
import { applyProductSpawnToScene } from "./scene/product-scene-package.js";
import {
  parseCustomScanSpawn,
  parseProductSpawnTarget,
  spawnBeside,
  type JvProductSpawnTarget,
} from "./scene/product-spawn.js";
import {
  getJvProductViewSettings,
  replaceJvProductViewSettings,
  subscribeJvProductViewSettings,
  type JvTextureFilterMode,
} from "./render/jv-product-view-settings.js";
import {
  getJvProductSteeringSettings,
  initializeJvProductSteeringSettings,
  setJvSteeringWheelRangeDegrees,
} from "./product-steering-settings.js";
import {
  installJvBuildIdentity,
  JV_BUILD_SOURCE_LABEL,
} from "./runtime/build-identity.js";
import { installJvPerformanceObserver } from "./runtime/performance-observer.js";
import { publishJvStartupPerformance } from "./runtime/startup-performance.js";
import { installProductControls } from "./product-controls.js";
import {
  DEFAULT_JV_PRODUCT_VEHICLE_SETTINGS,
  formatJvMultiplier,
  getJvProductVehicleSettings,
  initializeJvProductVehicleSettings,
  JV_BRAKE_CHOICES,
  JV_POWER_CHOICES,
  setJvVehicleBrake,
  setJvVehicleBrakeValue,
  setJvVehiclePower,
  setJvVehiclePowerValue,
  subscribeJvProductVehicleSettings,
  type JvBrakeChoice,
  type JvPowerChoice,
} from "./product-vehicle-settings.js";
import { installUtilityDrawer } from "./utility-drawer.js";
import { installJaskiniaWindow } from "./product-jaskinia.js";
import { createJaskiniaCompany, type JaskiniaCompanyMessage } from "./jaskinia-company.js";
import { createJaskiniaScene, type JaskiniaSceneNumber, type JaskiniaSceneValue } from "./jaskinia-scene.js";
import { loadPinnedNativeFactoryReceipt } from "./config/native-factory-receipt.js";
import { m6TopologyConfigFromReceipt } from "./vehicle/m6/m6-topology-config.js";
import { productDriveDirector } from "./app/drive-director.js";
import {
  getM6LiveOverride,
  M6_LIVE_PARAMETERS,
  m6LiveDefaults,
  m6LiveParameter,
  setM6LiveParameter,
  subscribeM6LiveParameters,
} from "./vehicle/m6/m6-live-parameters.js";
import { installSpawnLandmarkCapture } from "./spawn-landmark-capture.js";

function targetUrl(target: JvProductSpawnTarget): string {
  const url = new URL(window.location.href);
  url.searchParams.set("jvSpawn", target);
  url.searchParams.delete("jvSpawnX");
  url.searchParams.delete("jvSpawnZ");
  return url.href;
}

function selectedTextureFilter(): JvTextureFilterMode {
  return new URL(window.location.href).searchParams.get("jvTextureFilter") ===
      "linear"
    ? "linear"
    : "nearest";
}

function selectedGridVisible(): boolean {
  return new URL(window.location.href).searchParams.get("jvGrid") === "1";
}

function selectedSteeringPlateVisible(): boolean {
  return new URL(window.location.href).searchParams.get("jvSteeringPlate") === "1";
}

const spawnTarget = parseProductSpawnTarget(window.location.search);
const customScanSpawn = parseCustomScanSpawn(window.location.search);
const scanCalibrationTarget =
  spawnTarget === "scan-cal-a" ||
  spawnTarget === "scan-cal-b" ||
  spawnTarget === "scan-cal-c";
const scanBackedSpawnTarget =
  spawnTarget === "scan" ||
  spawnTarget === "scan-custom" ||
  scanCalibrationTarget;

function timedProductWorldLoader(loader: ProductWorldLoader): ProductWorldLoader {
  return async () => {
    const startedAt = performance.now();
    try {
      return await loader();
    } finally {
      publishJvStartupPerformance({
        productWorldLoadMs: Math.max(0, performance.now() - startedAt),
      });
    }
  };
}

configureProductWorldLoader(
  timedProductWorldLoader(
    scanBackedSpawnTarget
      ? loadLocalFullProductWorld
      : loadMapOnlyProductWorld,
  ),
);

const initialSettings = {
  textureFilter: selectedTextureFilter(),
  gridVisible: selectedGridVisible(),
  steeringPlateVisible: selectedSteeringPlateVisible(),
} as const;
replaceJvProductViewSettings(initialSettings);

try {
  initializeJvProductSteeringSettings(window.sessionStorage);
} catch {
  initializeJvProductSteeringSettings(null);
}
try {
  initializeJvProductVehicleSettings(window.sessionStorage);
} catch {
  initializeJvProductVehicleSettings(null);
}

// Optional: speaks only when a Jaskinia page opened JV in a window and said hi (product-jaskinia.ts). Installed
// before the first await on purpose: the host says hi once, when the frame has loaded, and the runtime import below
// can take longer than that (measured 2026-11-21: installed after it, JV never answered a single hi).
let productSpeedKmh: () => number = () => 0;
let productRestart: (() => Promise<void>) | null = null;

// The settings as the house keeps them (jaskinia-scene.ts). In the scene a value lies where a person would look for it:
// "jv.zawieszenie.tlumienie" under zawieszenie; the brake torque under hamowanie, because "hamulec" is already the
// multiplier from the tab.
const sceneGroups = {
  naped: "Napęd",
  hamowanie: "Hamowanie",
  zawieszenie: "Zawieszenie",
  opony: "Opony",
  kierownica: "Kierownica",
  swiat: "Świat",
} as const;
// The place is a part of the scene too: a link, a friend and the second car of a comparison start where he drives. A
// change of place loads the page anew, as the buttons in the game always did.
const scenePlaces = { plac: "map", offroad: "offroad" } as const satisfies Record<string, JvProductSpawnTarget>;
let scenePlace: keyof typeof scenePlaces = spawnTarget === "offroad" ? "offroad" : "plac";
let sceneChangedHere: () => void = () => {};
function goToPlace(place: keyof typeof scenePlaces): void {
  scenePlace = place;
  // a moment for the word to the scene to leave the page before the page itself does
  window.setTimeout(() => window.location.assign(targetUrl(scenePlaces[place])), 200);
}
if (window.parent !== window && !scanBackedSpawnTarget) {
  document.addEventListener("click", (event) => {
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a.product-choice") : null;
    const place = link === null ? undefined : (Object.keys(scenePlaces) as (keyof typeof scenePlaces)[]).find((name) => link.href === targetUrl(scenePlaces[name]));
    if (place === undefined || place === scenePlace || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    goToPlace(place);
    sceneChangedHere();
  }, true);
}
async function sceneValues(): Promise<{ values: readonly JaskiniaSceneValue[]; groups: Readonly<Record<string, string>> }> {
  const built = m6LiveDefaults(m6TopologyConfigFromReceipt(await loadPinnedNativeFactoryReceipt()));
  return {
    groups: sceneGroups,
    values: [
      ...(scanBackedSpawnTarget ? [] : [{
        path: ["miejsce"], label: "Miejsce startu", choices: [["plac", "Plac"], ["offroad", "Offroad"]], built: "plac",
        get: () => scenePlace,
        set: (value: string) => {
          if (value !== "plac" && value !== "offroad") return null;
          if (value !== scenePlace) goToPlace(value);
          return value;
        },
      } satisfies JaskiniaSceneValue]),
      {
        path: ["moc"], label: "Moc", unit: "×", slider: { min: 0, max: 4, step: 0.05 },
        built: DEFAULT_JV_PRODUCT_VEHICLE_SETTINGS.power, get: () => getJvProductVehicleSettings().power, set: setJvVehiclePowerValue,
      },
      {
        path: ["hamulec"], label: "Hamulec", unit: "×", slider: { min: 0, max: 4, step: 0.05 },
        built: DEFAULT_JV_PRODUCT_VEHICLE_SETTINGS.brake, get: () => getJvProductVehicleSettings().brake, set: setJvVehicleBrakeValue,
      },
      ...M6_LIVE_PARAMETERS.map((p): JaskiniaSceneNumber => ({
        path: p.id.replace(/^jv\./, "").replace(/^hamulec\./, "hamowanie.").split("."),
        label: p.label, unit: p.unit === "mnożnik" ? "×" : p.unit === "współczynnik" ? "" : p.unit, slider: p.slider, built: built[p.id] ?? 0,
        get: () => getM6LiveOverride(p.id) ?? built[p.id] ?? 0,
        set: (value) => setM6LiveParameter(p.id, value).applied,
      })),
    ],
  };
}

// The cars of the other windows on the same settings, and the camera that can be put on one of them.
const company = createJaskiniaCompany();
let tellOthers: (messages: readonly JaskiniaCompanyMessage[]) => void = () => {};
// how much of this window lies under the host's panel; it may be said before the runtime has loaded
let coveredRight = 0;
let productCovered: ((right: number) => void) | null = null;

installJaskiniaWindow({
  name: "JV Web",
  version: JV_BUILD_SOURCE_LABEL,
  location: () =>
    spawnTarget === "map" ? "Plac" : spawnTarget === "offroad" ? "Offroad" : "Skan",
  speedKmh: () => productSpeedKmh(),
  vehicle: {
    get: getJvProductVehicleSettings,
    setPower: setJvVehiclePowerValue,
    setBrake: setJvVehicleBrakeValue,
  },
  // the native JV core sliders (m6-live-parameters.ts), as Jaskinia knobs
  knobs: {
    names: M6_LIVE_PARAMETERS.map((p) => p.id),
    label: (name) => m6LiveParameter(name)?.label ?? name,
    current: getM6LiveOverride,
    set: setM6LiveParameter,
  },
  format: formatJvMultiplier,
  // input programs from the host: the vehicle goes back to its start and drives the program (drive-director.ts)
  program: {
    play: (program, done) => {
      if (company.isCamera()) {
        done({ ok: false, error: "to okno jest kamerą: program jedzie w oknie z autem" });
        return;
      }
      productDriveDirector.arm(program, done);
      // before the runtime has loaded, its first start picks the armed program up by itself
      if (productRestart !== null) void productRestart();
    },
    recording: (name) => productDriveDirector.recording(name),
    stop: () => productDriveDirector.cancel("przerwane: prowadzi człowiek"),
  },
  driven: (listener) => productDriveDirector.onDriven(listener),
  covered: (right) => {
    coveredRight = right;
    productCovered?.(right);
  },
  // a camera has no car of its own to put back, and before the runtime has loaded the car starts anyway
  fromTheStart: () => {
    if (!company.isCamera() && productRestart !== null) void productRestart();
  },
  scene: createJaskiniaScene("Nastawy auta"),
  company,
}, window, {
  values: sceneValues,
  speak: (send) => {
    tellOthers = send;
  },
  subscribe: (listener) => {
    sceneChangedHere = listener;
    const stop = [subscribeJvProductVehicleSettings(listener), subscribeM6LiveParameters(listener)];
    return () => {
      for (const unsubscribe of stop) unsubscribe();
    };
  },
});

if (spawnTarget !== "map") {
  configureScenePackageTransform(async (scene) =>
    applyProductSpawnToScene(
      scene,
      await loadProductWorld(),
      spawnTarget,
      customScanSpawn,
    ),
  );
}

const productRuntime = await import("./main.js");
productSpeedKmh = productRuntime.getProductForwardSpeedKmh;
productCovered = productRuntime.setProductCoveredRight;
productCovered(coveredRight);
productRestart = productRuntime.restartProductHost;
let lookGivenFor = 0;
productRuntime.setProductCompany({
  present: (trace, nowMs) => {
    tellOthers(company.drive({
      place: spawnTarget,
      generation: trace.generation,
      timeMs: trace.stepIndex * 1000 / 60,
      speedKmh: trace.drive.forwardSpeedMetersPerSecond * 3.6,
      frame: trace.visualFrame,
    }, nowMs));
  },
  around: company.around,
  watched: company.watched,
  isCamera: company.isCamera,
  next: (nowMs) => tellOthers(company.watchNext(nowMs)),
  start: async (spawn) => {
    // a program is driven to be compared with others: it always starts from the very same point
    if (productDriveDirector.armed) return spawn;
    const aside = company.aside(spawn, performance.now());
    return aside === 0 ? spawn : spawnBeside(await loadProductWorld(), spawnTarget, spawn, aside) ?? spawn;
  },
  returnedLook: () => {
    // once for every scene that opens here: from then on his hand has the camera
    const opened = company.openings();
    if (opened === lookGivenFor) return null;
    lookGivenFor = opened;
    return company.look();
  },
  keepLook: (look) => tellOthers(company.remember(look)),
  shouldStepAside: (nowMs, moved) => !productDriveDirector.playing && company.shouldStepAside(nowMs, moved),
});

// The scan world is large; say what the wait is for while it loads.
const sceneLoading = document.querySelector<HTMLElement>("[data-scene-loading]");
if (scanBackedSpawnTarget && sceneLoading !== null && !sceneLoading.hidden) {
  const scanLoadingMessage = "Ładowanie skanu terenu (ok. 100 MB)…";
  const loadingText = sceneLoading.querySelector<HTMLElement>("[data-scene-loading-text]");
  if (loadingText !== null) loadingText.textContent = scanLoadingMessage;
  const pill = document.querySelector<HTMLElement>("[data-scene-state]");
  if (pill !== null) pill.textContent = scanLoadingMessage;
}

const scenePanel = document.querySelector<HTMLElement>(".scene-panel");
if (scenePanel === null) {
  throw new Error("JV product requires .scene-panel after runtime startup.");
}
const unsubscribeViewPresentation = subscribeJvProductViewSettings((settings) => {
  scenePanel.toggleAttribute(
    "data-steering-plate-hidden",
    !settings.steeringPlateVisible,
  );
});
window.addEventListener("pagehide", unsubscribeViewPresentation, { once: true });

const scanAvailabilityProbeUrl = new URL(
  "__jv_scan__/index.json",
  document.baseURI,
).href;
const scanUnavailableMessage =
  "Skan JSPREV2 jest niedostępny w tej publikacji. Mapa i Offroad działają niezależnie.";

installJvBuildIdentity();
installJvPerformanceObserver();
installProductControls({
  capabilities: {
    locationChoices: [
      {
        label: "Plac",
        href: targetUrl("map"),
        active: spawnTarget === "map",
      },
      {
        label: "Offroad",
        href: targetUrl("offroad"),
        active: spawnTarget === "offroad",
      },
      {
        label: "Skan",
        href: targetUrl("scan-cal-b"),
        active: spawnTarget === "scan-cal-b" || spawnTarget === "scan-custom",
        availabilityProbeUrl: scanAvailabilityProbeUrl,
        unavailableMessage: scanUnavailableMessage,
      },
    ],
    textureFilter: true,
    grid: true,
    steeringPlate: true,
    fullscreen: true,
  },
  steeringInteraction: {
    get: productRuntime.getProductSteeringInteraction,
    set: productRuntime.setProductSteeringInteraction,
  },
  steeringSettings: {
    getRangeDegrees: () =>
      getJvProductSteeringSettings().wheelRangeDegrees,
    setRangeDegrees: setJvSteeringWheelRangeDegrees,
  },
  vehicleSettings: [
    {
      label: "Moc",
      choices: JV_POWER_CHOICES,
      format: formatJvMultiplier,
      get: () => getJvProductVehicleSettings().power,
      set: (value) => setJvVehiclePower(value as JvPowerChoice),
      subscribe: subscribeJvProductVehicleSettings,
    },
    {
      label: "Hamulec",
      choices: JV_BRAKE_CHOICES,
      format: formatJvMultiplier,
      get: () => getJvProductVehicleSettings().brake,
      set: (value) => setJvVehicleBrake(value as JvBrakeChoice),
      subscribe: subscribeJvProductVehicleSettings,
    },
  ],
});
installSpawnLandmarkCapture(scanBackedSpawnTarget);
installUtilityDrawer();

const activeSettings = getJvProductViewSettings();
if (
  activeSettings.textureFilter !== initialSettings.textureFilter ||
  activeSettings.gridVisible !== initialSettings.gridVisible ||
  activeSettings.steeringPlateVisible !== initialSettings.steeringPlateVisible
) {
  throw new Error("JV product view settings changed during startup.");
}
