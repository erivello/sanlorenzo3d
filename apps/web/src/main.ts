import "./style.css";
import { pois } from "./content";
import { parseBounds } from "./bounds";
import { VillageBoundary, initialBoundary, type BoundaryFeature } from "./boundary";
import { BoundaryEditor } from "./boundaryEditor";
import { HouseNames } from "./houses";
import { GoogleTiles, site } from "./exterior";
import type { Ground } from "./ground";
import { availableImagery } from "./imagery";
import { setupKeyboard } from "./keyboard";
import { CHURCH, Modes } from "./modes";
import { ChurchScene, type CameraPose } from "./scene";
import { StreetView, headingOf } from "./streetview";
import { OpenTerrain } from "./terrain";
import { setupTour } from "./tour";
import { Vector3 } from "three";

const world = new ChurchScene(document.getElementById("viewport")!);

// Keep the camera target in the part of the screen not covered by the panel.
const panel = document.getElementById("panel")!;
const updateInsets = () => {
  const r = panel.getBoundingClientRect();
  const side = window.innerWidth > 640;
  world.setInsets(side ? { left: r.right } : { bottom: window.innerHeight - r.top });
};
new ResizeObserver(updateInsets).observe(panel);
window.addEventListener("resize", updateInsets);
const interiorOverview: CameraPose = parsePose(import.meta.env.VITE_INTERIOR_POSE) ?? world.pose();
world.setPose(interiorOverview);

/** "px,py,pz,tx,ty,tz" → pose; undefined (with a warning) if malformed. */
function parsePose(value?: string): CameraPose | undefined {
  if (!value) return undefined;
  const n = value.split(",").map(Number);
  if (n.length !== 6 || n.some((v) => !Number.isFinite(v))) {
    console.warn(`VITE_INTERIOR_POSE ignored: expected 6 comma-separated numbers, got "${value}"`);
    return undefined;
  }
  return { position: [n[0], n[1], n[2]], target: [n[3], n[4], n[5]] };
}
const loading = document.getElementById("loading")!;
const notice = document.getElementById("notice")!;

const splatReady = world.loadSplat().catch((err) => {
  console.error(err);
  loading.textContent = "Impossibile caricare lo splat (vedi console).";
  throw err;
});

// --- Village surface -----------------------------------------------------------
// Default: open terrain (TINITALY) + imagery (imagery.ts). VITE_TERRAIN=google
// switches to Google Photorealistic 3D Tiles (blocked for EEA billing accounts).
const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
const imagery = availableImagery(import.meta.env);
let modes: Modes;
const groundFailed = (what: string, hint: string) => (err: unknown) => {
  console.error(`${what} non disponibile:`, err);
  notice.textContent = `Vista del paese non disponibile: ${hint}`;
  notice.hidden = false;
  modes.disableExterior();
};
let terrain: OpenTerrain | undefined;
let tiles: Ground | undefined;
if (import.meta.env.VITE_TERRAIN === "google" && apiKey) {
  tiles = new GoogleTiles(world, apiKey, groundFailed("Google 3D Tiles", "controlla la chiave Google e la fatturazione."));
} else if (imagery.length) {
  const preferred = imagery.find((i) => i.id === import.meta.env.VITE_IMAGERY) ?? imagery[0];
  tiles = terrain = new OpenTerrain(
    world,
    site.lat,
    site.lon,
    site.elevation_m,
    preferred,
    groundFailed("Terreno", "impossibile caricare il modello del terreno."),
  );
  const select = document.getElementById("imagery") as HTMLSelectElement;
  select.append(...imagery.map((i) => new Option(i.label, i.id, false, i === preferred)));
  select.closest<HTMLElement>(".imagery-box")!.hidden = imagery.length < 2;
  select.onchange = () => terrain!.setImagery(imagery.find((i) => i.id === select.value)!);
}
modes = new Modes(world, interiorOverview, tiles);
modes.interiorBounds = world.bounds = parseBounds(import.meta.env.VITE_INTERIOR_BOUNDS);
if (!tiles) document.body.dataset.exterior = "off";

setupTour(world, pois, interiorOverview);

// --- Village boundary (ISTAT) ------------------------------------------------
const boundary = tiles
  ? new VillageBoundary(world, tiles, document.getElementById("village-labels")!)
  : undefined;
if (boundary) {
  modes.attachOverlay(boundary);
  const toggle = document.getElementById("boundary-toggle") as HTMLInputElement;
  toggle.onchange = () => (boundary.on = toggle.checked);
}

// Dev: edit the boundary on the terrain (boundaryEditor.ts). The file is not
// watched (saving must not reload), so start from what is on disk now.
const boundaryEditor =
  boundary && tiles && import.meta.env.DEV
    ? new BoundaryEditor(world, tiles, boundary, {
        start: document.getElementById("boundary-edit") as HTMLButtonElement,
        bar: document.getElementById("boundary-edit-bar")!,
        save: document.getElementById("boundary-save") as HTMLButtonElement,
        cancel: document.getElementById("boundary-cancel") as HTMLButtonElement,
        status: document.getElementById("boundary-edit-status")!,
      })
    : undefined;
if (boundary && boundaryEditor) {
  fetch("/__sl3d/boundary")
    .then((r) => r.json() as Promise<{ features: BoundaryFeature[] }>)
    .then(({ features }) => {
      if (JSON.stringify(features) !== JSON.stringify(initialBoundary)) boundary.setFeatures(features);
    })
    .catch((err) => console.warn("Confine dal disco non disponibile:", err));
}

// --- House names (private file, see houses.ts) ----------------------------------
const houses = tiles
  ? new HouseNames(
      world,
      tiles,
      document.getElementById("house-labels")!,
      document.getElementById("house-editor") as HTMLFormElement,
    )
  : undefined;
if (houses) {
  modes.attachOverlay(houses);
  const toggle = document.getElementById("houses-toggle") as HTMLInputElement;
  toggle.onchange = () => (houses.on = toggle.checked);
  if (houses.editable) {
    document.body.dataset.dev = "on";
    world.renderer.domElement.addEventListener("click", (e) => {
      if (e.altKey && modes.mode === "exterior" && !modes.streetOpen && !boundaryEditor?.active)
        houses.pickAt(e.clientX, e.clientY);
    });
  }
}

// --- Street View -----------------------------------------------------------
const street = tiles && apiKey ? new StreetView(world, tiles, apiKey) : undefined;
const streetStatus = document.getElementById("street-status")!;
const doorstepBtn = document.getElementById("street-church") as HTMLButtonElement;
if (street) {
  modes.attachStreetView(street);
  street
    .init()
    .then(async () => {
      // Wait for the tiles frame, then discover coverage around the church.
      while (!tiles!.ready) await new Promise((r) => setTimeout(r, 200));
      const church = tiles!.toLatLng(new Vector3(...CHURCH));
      const start = await street.nearest(church.lat, church.lng, 150);
      if (!start) {
        streetStatus.textContent = "Nessuna Street View vicino alla chiesa.";
        return;
      }
      doorstepBtn.disabled = false;
      doorstepBtn.onclick = () => {
        const toChurch = new Vector3(...CHURCH).sub(start.pos);
        modes.openStreet(start, headingOf(toChurch));
      };
      await street.crawl(start, (n) => (streetStatus.textContent = `Cerco le vie… ${n} panorami`));
      streetStatus.textContent = "Clicca su una via blu per scendere in strada.";
    })
    .catch((err) => {
      console.error("Street View non disponibile:", err);
      streetStatus.textContent =
        "Street View non disponibile: abilita la Maps JavaScript API per la chiave.";
    });

  // Click (not drag) on the terrain near a blue street → open the panorama there.
  let down: { x: number; y: number } | undefined;
  const canvas = world.renderer.domElement;
  canvas.addEventListener("pointerdown", (e) => (down = { x: e.clientX, y: e.clientY }));
  canvas.addEventListener("click", (e) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
    if (modes.mode !== "exterior" || modes.streetOpen || e.shiftKey || e.altKey || boundaryEditor?.active) return;
    const pano = street.pick(world.camera, canvas, e.clientX, e.clientY);
    if (!pano) return;
    const dir = world.camera.getWorldDirection(new Vector3());
    modes.openStreet(pano, headingOf(dir));
  });
  document.getElementById("street-close")!.onclick = () => modes.closeStreet();
  document.getElementById("street-enter")!.onclick = () => modes.enterChurch();
} else {
  streetStatus.textContent = "";
}

setupKeyboard(
  world,
  () => {
    if (modes.mode !== "exterior") return 1;
    // 1.5× the height above the terrain below: slow near roofs, fast up high.
    const p = world.camera.position;
    const above = p.y - (tiles?.groundAt(p.x, p.z) ?? 0);
    return Math.max(15, above * 1.5);
  },
  () => !modes.streetOpen, // Street View has its own keyboard controls
);

document.getElementById("enter")!.onclick = () => modes.enterChurch();
document.getElementById("exit")!.onclick = () => modes.exitToVillage();

splatReady.then(() => {
  loading.remove();
  if (modes.hasExterior) modes.flyIntoVillage();
});

if (import.meta.env.DEV) Object.assign(window, { __sl3d: { world, tiles, terrain, modes, street, boundary, boundaryEditor, houses } });

// Authoring helpers (see AGENTS.md → Convenzioni 3D)
window.addEventListener("keydown", (e) => {
  if (e.key === "p" || e.key === "P") {
    const pose = world.pose();
    console.info(
      `[${modes.mode}] camera:\n  position: [${pose.position.join(", ")}]\n  target: [${pose.target.join(", ")}]`,
    );
  }
});
world.renderer.domElement.addEventListener("click", (e) => {
  if (!e.shiftKey || modes.mode !== "interior") return;
  const hit = world.pick(e.clientX, e.clientY);
  console.info(
    hit
      ? `anchor: [${hit.toArray().map((n) => n.toFixed(3)).join(", ")}]`
      : "Nessun punto dello splat sotto il cursore",
  );
});
