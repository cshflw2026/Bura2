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

- **Pure traffic planner (`src/rng.js`, `src/traffic.js`, `tests/traffic.test.mjs`)**:
  - Added deterministic Mulberry32 PRNG (`SAVE_SEED`), 8-slot vehicle pool targeting 6 active ambient cars in both lanes (`x = ±2.15`, 25–45 km/h), bumper gap keeping, braking for player car/on-foot player/crossing pedestrians, seeded streaming around player, and >40 m LOD step throttling.
  - Verified 12/12 `node --test` assertions including 10,000-step invariant checks (constant pool size, zero NaNs, zero overlaps).

- **Pure pedestrian planner (`src/pedestrians.js`, `src/player-collision.js`, `tests/pedestrians.test.mjs`)**:
  - Added 12-slot pedestrian pool targeting 10 active walkers across promenade (`x ∈ [-9.35, -5.25]`) and town sidewalk (`x ∈ [5.15, 8.2]`), crossing strictly at designated `CROSSING_Z` bands when clear, idle/look-at-player, flee from >20 km/h car or sprinting player, stumble/flinch + recovery on touch, seeded streaming, and >40 m LOD scheduling.
  - Verified 15/15 `node --test` assertions including 5,000-step boundary/collider/crossing invariants.

- **Pooled agent rendering & LOD (`src/agent-pools.js`, `src/player-rig.js`, `src/scene.js`, `src/main.js`, `sw.js`)**:
  - Pre-allocated 8 traffic car slots (6 pre-baked Adriatic paint variants + headlights + braking taillights) and 12 skinned pedestrian slots (6 clothing/skin/hair palette textures + shared foot contact shadows + individual `AnimationMixer` blending `Idle`/`Walk`/`Run`).
  - Enforced >40 m LOD: distant traffic cars skip wheel spin & shadow casting; distant pedestrians skip `AnimationMixer.update` & shadow casting.
  - Verified zero WebGL/console/page errors over full walk -> enter -> drive -> stop -> exit -> walk & offline reload in headless SwiftShader Chromium.

- **Player, vehicle & pedestrian interactions (`src/interactions.js`, `src/player-collision.js`, `src/player.js`, `tests/interactions.test.mjs`)**:
  - Added player car vs ambient traffic bump separation & slowdown, car vs pedestrian touch detection (sharp car slowdown + recoverable stumble/flinch), on-foot player vs traffic/pedestrian separation, and traffic-aware car exit spot validation.
  - Verified 19/19 `node --test` assertions including a 5-minute (18,000-step) scripted simulation confirming constant pool counts, zero NaNs, zero overlaps, and stable step latency.

- **Camera vehicle-blocking protection (`src/camera.js`, `src/main.js`, `tests/player.test.mjs`)**:
  - Added oriented vehicle OBB segment intersection (`intersectSegmentCarOBB`) checking both character pivot and camera shoulder sightline rays against parked player car (when on foot/exiting) and active ambient traffic (in all modes), smoothly pulling `vehiclePullT` inward without corner clipping.
  - Verified 20/20 `node --test` assertions covering parked car and ambient traffic camera pullback.

- **Debug stats, streaming window & Playwright verification (`src/main.js`, `src/traffic.js`, `src/pedestrians.js`, `scripts/capture-screens.mjs`)**:
  - Clamped initial agent spread to the active streaming window around `focusZ` so no slots spawn outside `despawnDist` on frame 1.
  - Added live draw-call, triangle, and active agent counts (`178 draws | 58194 tris | T:6 P:10`) to `?debug` overlay.
  - Verified `node scripts/build-static.mjs`, `node scripts/stamp-sw.mjs dist/sw.js`, `node --test tests/*.test.mjs` (20/20 passing, including 18,000-step 5-minute stress sim), `node scripts/validate.mjs`, and `node scripts/capture-screens.mjs dist screens` (3 `844×390` SwiftShader screenshots + `?debug` + portrait blocker + offline reload with zero console/page/network errors).

## Known Issues / Unverified
- Repository has no GitHub remote or live GitHub Pages deployment configured in this sandbox (`git remote -v` is empty).
- Real-phone hardware FPS and physical touchscreen ergonomics are unverified in sandbox (verified via SwiftShader 844x390 headless Chromium + pointer events only).
