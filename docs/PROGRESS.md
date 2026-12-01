# Progress Log — Luka Vala

## Done
- Vendored pinned `three@0.172.0` (`vendor/three/three.module.min.js`, `three.core.min.js`, `addons/`, `LICENSE`, `VERSION`).
- Implemented `scripts/fetch-assets.mjs` and `.github/workflows/fetch-assets.yml` (`workflow_dispatch`) to verify CC0 licenses from official Kenney pages & archives, fetch curated `.glb` models + `Textures/*.png` into `assets/kenney/`, and generate `THIRD_PARTY_ASSETS.md`.
- Implemented core modules (all <400 lines, zero per-frame allocations, zero external runtime URLs):
  - `src/i18n.js`: single Croatian (`hr`, default) + English (`en`) dictionary with full diacritics (`č ć š ž đ`).
  - `src/physics.js`: custom arcade car physics, steering, body roll/pitch, and world/building AABB collision clamping.
  - `src/camera.js`: smooth chase camera (~6m back, ~2.2m up, FOV 60) with segment-AABB collision clamping.
  - `src/textures.js`: procedural mineral asphalt, Dalmatian limestone cobble pavers, and seawall stone textures.
  - `src/water.js`: custom GLSL turquoise Adriatic sea shader with scrolling analytical wave normals, Schlick Fresnel, directional sun glitter, shoreline foam, and fog integration.
  - `src/car-rig.js`: animated Kenney `sedan-sports.glb` rig (front wheel steering pivots, all-4 wheel spin, body roll/pitch, brake/night taillights, dual headlight SpotLights, contact shadow).
  - `src/harbor.js`: Adriatic coastal environment with limestone promenade, seawall bollards, terracotta/honey-limestone building variants, palm trees, cypresses, planters, coastal island ridges, streetlamps, and night point lights.
  - `src/scene.js`: golden-hour (~15° low sun, 2048 PCFSoft shadows, HemisphereLight, ACESFilmicToneMapping, sRGB, gradient sky dome, fog) + night preset, DPR cap <= 1.5 with dynamic resolution scaling, and SwiftShader frame pacing (`afterDraw`).
  - `src/main.js`, `index.html`, `styles/app.css`: landscape-only HUD (left steer, right brake/gas, pause, speed readout only, >=44px touch buttons, safe-area insets), portrait "Okreni telefon" blocker, pause menu (with in-menu PWA install button and day/night/language toggles), and hidden `?debug` frame-time overlay.
- Implemented offline PWA (`manifest.webmanifest` with `orientation: landscape`, `display: fullscreen`, generated PNG/SVG `icons/`, and `sw.js` excluding `/screens/`).
- Implemented CI tooling & workflows: `tests/core.test.mjs` (`node --test`), `scripts/validate.mjs`, `scripts/build-static.mjs`, `scripts/stamp-sw.mjs`, `scripts/capture-screens.mjs`, `.github/workflows/deploy.yml` (Playwright installed in isolated `/tmp/pw` with `--with-deps chromium` to bypass unused template `package.json` peer conflicts).
- Completed Round 1 & Round 2 SwiftShader screenshot verification (844x390), touch driving, camera bounds, portrait blocker, and offline reload verification.

## Visual Fix Rounds Summary
- **Round 1 Fixes**: Loaded Kenney `colormap.png` textures deterministically and remapped into 4 honey-limestone/terracotta building palettes; rotated streetlamps `-PI/2` so arms align with emissive bulbs; smoothed asphalt mineral grain; tightened `roadMinX` (`-4.1`) so car stays off the promenade; scaled planters to `3.2`.
- **Round 2 Fixes**: Warmed and deepened promenade limestone paver contrast (`src/textures.js`); replaced triangular distant headland cones with sculpted coastal island ridges and lightened stone building wainscot (`src/harbor.js`); boosted car body gloss + night headlight SpotLights & streetlight pools (`src/car-rig.js`, `src/scene.js`); added `renderCount` sync so `04-night-toggle.png` captures after night-mode rendering completes.

## Next
- Push repository to GitHub with Pages enabled (`Settings -> Pages -> Source: GitHub Actions`) to trigger `.github/workflows/deploy.yml` live.
- Test touch feel and real hardware FPS on a physical mobile phone in landscape.

## Known Issues / Unverified
- GitHub Actions / GitHub Pages deployment has not run against a live GitHub remote from this local sandbox environment (workflows and `dist/` build verified locally only).
- Real-phone hardware FPS and physical touchscreen ergonomics are unverified in sandbox (verified via SwiftShader 844x390 headless Chromium + pointer events only).

## Decisions
- Stack strictly plain JS ES modules + locally vendored `three@0.172.0` via `<script type="importmap">`.
- Fictional Adriatic town **Luka Vala**; Croatian (`hr`) default, English (`en`) secondary.
- Detect software WebGL (`SwiftShader`/`llvmpipe`) only to pace frame cadence (`fenceSync` + 80ms) so Chromium headless screenshots never starve the compositor; scene geometry, lighting, and 2048 PCFSoft shadows remain full-quality.
