# Progress Log — Luka Vala

## Done
- Vendored pinned `three@0.172.0` (`vendor/three/three.module.min.js`, `three.core.min.js`, `addons/`, `LICENSE`, `VERSION`).
- Implemented `scripts/fetch-assets.mjs` and `.github/workflows/fetch-assets.yml` (`workflow_dispatch`) to verify CC0 licenses from official Kenney pages & archives, fetch curated `.glb` models + `Textures/*.png` into `assets/kenney/`, and generate `THIRD_PARTY_ASSETS.md`.
- **On-foot character asset & rig**:
  - Fetched CC0 `Kenney Animated Characters Protagonists` (`character-medium.glb`, `idle.glb`, `walk.glb`, `run.glb`, `Skins/skater-masculine.png`, `License.txt`) into `assets/kenney/animated-characters-protagonists/` and recorded in `THIRD_PARTY_ASSETS.md`.
  - Built `src/player-rig.js`: 0.47 scale (~1.77m tall), `skater-masculine.png` applied (`SRGBColorSpace`, `flipY = false`), shadow casting + foot contact shadow, smooth `Idle`/`Walk`/`Run` blending by speed with zero per-frame allocations.
- **Pure simulation & collision (`src/player.js`, `src/player-collision.js`)**:
  - Added `ON_FOOT` / `ENTERING` / `DRIVING` / `EXITING` state machine, camera-relative movement + sprint + smooth facing turn, walkable ground checks, building/pier AABB + prop circle (palms, cypresses, streetlights, planters, bollards, boulders) + 3-circle car capsule + sea boundary collision clamping, `<= 2.5m` door detection, valid exit spot search, and 0.6s enter/exit blends.
- **On-foot & transition camera (`src/camera.js`)**:
  - Added ~3.5m behind / 1.6m up over-right-shoulder framing (`shoulderOffset: 1.55`, character in lower-left third, <20% viewport), pitch clamping, segment-AABB wall raycast pullback, and seamless enter/exit camera glide.
- **Harbor colliders, HUD, controls & offline PWA (`src/harbor.js`, `src/scene.js`, `src/touch-controls.js`, `src/i18n.js`, `src/main.js`, `index.html`, `styles/app.css`, `sw.js`)**:
  - Wired left virtual analog stick, right-half look drag, sprint button, context `"Uđi"`/`"Izađi"` button, and driving HUD preservation.
  - Added all new JS modules and character GLB/PNG files to `sw.js` `PRECACHE_URLS`.
- **Verification**:
  - `node --test tests/*.test.mjs`: 9/9 passing (including 20 consecutive enter/exit cycles, sea/wall/car/prop collision clamping, and camera wall pullback).
  - `node scripts/validate.mjs`: passed all file references, offline URL checks, line-count (<400 lines), syntax checks, and manifest/SW checks.
  - `node scripts/capture-screens.mjs dist dist/screens`: 844×390 SwiftShader screenshots (`01-on-foot-start.png`, `02-running.png`, `03-enter-prompt.png`, `04-driving-after-enter.png`) inspected and verified for zero console/page/network errors, touch button sizes >=44px, zero HUD overlap, portrait blocker, and offline SW reload.

## Known Issues / Unverified
- Repository has no GitHub remote or live GitHub Pages deployment configured in this sandbox (`git remote -v` is empty).
- Real-phone hardware FPS and physical touchscreen ergonomics are unverified in sandbox (verified via SwiftShader 844x390 headless Chromium + pointer events only).
