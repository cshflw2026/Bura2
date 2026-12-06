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

- **On-foot camera distance fix (`src/camera.js`, `tests/player.test.mjs`)**:
  - Updated `ON_FOOT_CAM_CONFIG` to `followDist: 4.2`, `followHeight: 1.8`, `minDist: 3.0`, `shoulderOffset: 1.45`, and roof-lift clamping around parked/traffic vehicles while enforcing `>= 3.0 m` distance and `< 20%` character screen coverage (`computeCharacterScreenFraction`) across turning and walking toward the lens.
  - Verified 20/20 `node --test tests/*.test.mjs` and `node scripts/validate.mjs`.

- **Pure wanted state machine (`src/wanted.js`, `tests/wanted.test.mjs`)**:
  - Implemented `CLEAN` / `WANTED` (1–3) / `SEARCHING` / `BUSTED` / `ESCAPED` state machine with explicit `ALLOWED_TRANSITIONS`, clamped `dt`, 15s unseen + >60m cooldown to `SEARCHING`, 10s-per-star clear to `ESCAPED` -> `CLEAN`, resight back to `WANTED`, and integer-cent wallet (`50000` start, fines `5000`/`10000`/`20000` clamped `>= 0`).
  - Verified 23/23 `node --test tests/*.test.mjs` and `node scripts/validate.mjs`.

- **Pure crime detection (`src/crimes.js`, `src/interactions.js`, `src/physics.js`, `tests/crimes.test.mjs`)**:
  - Implemented `HIT_PEDESTRIAN` (1 star), `RAM_CAR` (1 star), `SPEEDING_NEAR_POLICE` (>90 km/h within 15 m of cruiser, 1 star), and `CRASH_POLICE` (2 stars), repeat +1 capped at 3, requiring a pedestrian/police witness within 25 m with unobstructed 2D XZ line of sight (`hasLineOfSightXZ`), plus zero-allocation impact recording and `MAX_FORWARD_SPEED = 26.8` m/s (~96 km/h).
  - Verified 25/25 `node --test tests/*.test.mjs` and `node scripts/validate.mjs`.

- **Pure police dispatch & pursuit planner (`src/police.js`, `src/police-units.js`, `tests/police.test.mjs`)**:
  - Implemented pre-allocated 3-cruiser / 3-officer pools with Mulberry32 seeded spawns (`44–62 m` behind player), pursuit/flanking/pinning AI, pairwise cruiser separation, >150 m & `CLEAN` despawn, `2.4 Hz` (<=3 Hz) siren lightbar cycle, on-foot officer deployment & collision clamping, cruiser pin bust (<=3 m, <8 km/h for 2.5 s) and officer foot bust (<=2.5 m for 2.0 s).
  - Verified 28/28 `node --test tests/*.test.mjs` including a 3-minute (10,800-step) repeated-crime pursuit stress test with constant pool sizes, zero NaNs, zero overlaps, and stable step latency.

- **Pooled police rendering (`src/police-pools.js`, `src/agent-pools.js`, `src/scene.js`, `sw.js`)**:
  - Pre-allocated 3 coastal patrol cruisers (`sedan-sports.glb` with original white/navy livery, zero real insignia, alternating red/blue roof lightbar <=3 Hz, headlights ON, braking taillights) and 3 skinned on-foot officers (`character-medium.glb` with navy uniform tint, foot shadow, and `Idle`/`Walk`/`Run` mixers).
  - Verified 28/28 `node --test tests/*.test.mjs` and `node scripts/validate.mjs`.

- **Busted flow, wallet & HUD (`src/hud-wanted.js`, `src/i18n.js`, `index.html`, `styles/app.css`, `src/camera.js`, `src/main.js`, `sw.js`)**:
  - Added localized `hr`/`en` law enforcement strings and cent formatter (`formatWalletCents`), top-center 3-star bar (blinking 1.6 Hz during `SEARCHING`), wallet display, non-blocking `Uhićen!` / `Umaknuo si!` toasts, dark busted screen fade + safe promenade respawn, camera cruiser-avoidance clamping, and debug telemetry (`W`, `C`, `€`).
  - Verified 28/28 `node --test tests/*.test.mjs` and `node scripts/validate.mjs` with all 24 JS modules < 400 lines.

- **Cruiser livery polish & SwiftShader visual verification (`src/police-pools.js`, `scripts/capture-screens.mjs`)**:
  - Positioned cruiser roof lightbar cleanly at `y = 1.13` above `sedan-sports.glb` roof (`y = 1.10`) and narrowed navy side patrol stripe (`1.29 × 0.10 × 0.70`) inside wheel arches.
  - Verified `node scripts/build-static.mjs`, `node scripts/stamp-sw.mjs dist/sw.js`, `node --test tests/*.test.mjs` (28/28 passing), `node scripts/validate.mjs` (all 24 `src/*.js` modules < 400 lines, `6127` total lines), and `node scripts/capture-screens.mjs dist screens` (`178 draws | 58194 tris` baseline, `500,00 €` -> `450,00 €` fine on bust, zero console/page/network errors, portrait blocker, offline SW reload; inspected `01-on-foot-camera.png`, `02-wanted-chase.png`, `03-busted-toast.png`).

- **Fix A — Camera static-only collision & car-box guard (`src/camera.js`, `src/harbor.js`, `src/main.js`, `tests/player.test.mjs`)**:
  - Removed vehicle pull-in so the camera never shrinks toward or clips inside the player car, traffic, or cruisers; occluding vehicles now smoothly lift `camState.vehicleLift` instead.
  - Added static tall tree & lamp post cylinder intersection (`buildingBoxes.staticCircles`) alongside building/pier AABBs, enforced minimum distances (`>= 4.0 m` vehicle mode, `>= 3.0 m` on foot), and added `isPointInsideCarBox` guard + pure-math unit tests.
  - Verified `28/28` `node --test tests/*.test.mjs` and `node scripts/validate.mjs`.

- **Fix B — On-foot officer separation, camera avoidance & police patrol look (`src/police-units.js`, `src/police.js`, `src/police-pools.js`, `src/interactions.js`, `src/hud-wanted.js`, `tests/police.test.mjs`)**:
  - Enforced `>= 0.7 m` separation across all on-foot character pairs (officer-officer, officer-pedestrian, player-pedestrian, pedestrian-pedestrian), `>= 1.5 m` officer standoff arc around the on-foot player, and camera clearance steering/pushout.
  - Gave on-foot officers dark navy patrol uniforms (`4` skin/hair variations) and a Head-mounted geometric patrol cap with gold band & visor (`y = 0.96, z = -0.03` on `Head` bone, zero real insignia).
  - Verified `29/29` `node --test tests/*.test.mjs` and `node scripts/validate.mjs` with all modules under 400 lines.

- **Delivery Run Activity & Economy (`src/delivery.js`, `src/delivery-markers.js`, `src/hud-delivery.js`, `src/i18n.js`, `src/scene.js`, `src/main.js`, `index.html`, `styles/app.css`, `sw.js`, `tests/delivery.test.mjs`, `docs/BALANCE.md`)**:
  - Added pure delivery state machine (`IDLE`, `GOTO_PICKUP`, `GOTO_DROPOFF`, `COMPLETED`, `FAILED`, `COOLDOWN`) with legal transition enforcement, clamped simulation time (`0 <= dt <= 0.05`), deterministic seeded `300–600 m` routes along the harbor street, `40 + 0.12*d` s timer, `20 s` cooldown, and integer-cent payouts (`3000 + 8*d`, `+20%` clean, `+15%` speed, `-10%/run` diminishing returns in `600 s` simulation time down to `50%`).
  - Added pooled glowing yellow pickup & green drop-off beacons readable >100 m (normal blending for clean color saturation), compact HUD under speed readout with rotating directional arrow, localized Croatian (`č ć š ž đ`) & English strings/toasts, and `docs/BALANCE.md`.
- **Patrol cap fit fix (`src/police-pools.js`)**:
  - Fitted `capGroup` to `character-medium.glb`'s oval skull cross-section (`scale: 0.87, 1.0, 1.03`), tightened crown/band radii, and lowered seating to `y = 0.785` on `Head` (`3.49` fallback) so the cap hugs the skull with zero side air gap; verified in `screens/01-on-foot-police.png`.
- **Pure district road graph (`src/road-graph.js`, `src/road-routing.js`, `tests/road-graph.test.mjs`)**:
  - Built deterministic 640×420 m grid (`SAVE_SEED`) with waterfront road (`x = 0, z ∈ [-320, +320]`), 2 parallel inland streets (`x = 195, 390`), 3 interior cross streets every 200 m (`z = -200, 0, +200`) + 2 end connectors (`z = ±310`), 15 intersection/corner nodes (min degree >= 2, single connected component), 44 directed lane edges, `drivablePolys`, `walkablePolys`, crosswalk bands, 12 city blocks, graph spawns, and Dijkstra router.
- **District roads, promenade, sidewalks & bounds (`src/road-geometry.js`, `src/water.js`, `src/physics.js`, `src/player-collision.js`, `src/camera.js`)**:
  - Rendered merged road segments with tiled dashed lines, clean intersection asphalt patches, instanced crosswalk zebra bars, 640 m promenade + seawall, merged planar-UV block sidewalks, extended Adriatic sea (`760×980`), and expanded car/player/camera bounds across `640×420 m`.
- **District buildings, props & colliders (`src/district-layout.js`, `src/district-buildings.js`, `src/harbor.js`, `src/scene.js`, `tests/district.test.mjs`)**:
  - Procedurally filled all 12 blocks from 7 Kenney GLBs with 2–4 floor heights, 4 Adriatic honey-limestone/terracotta palettes, per-block `InstancedMesh` batches with `Frustum` block culling, global instanced palms/planters/cypresses/streetlamps/bollards, and matching AABB + cylinder colliders with zero overlaps.
  - Verified `38/38` `node --test tests/*.test.mjs` and `node scripts/validate.mjs`.
- **Graph traffic & intersection FIFO mutex (`src/traffic-mutex.js`, `src/traffic.js`, `src/road-routing.js`, `src/interactions.js`, `src/main.js`, `tests/traffic-mutex.test.mjs`)**:
  - Added pure FIFO intersection mutex (`tryEnterIntersection`, `releaseIntersection`, 4.5 s deadlock timeout guard) guaranteeing at most 1 car inside each intersection box at a time.
  - Updated pooled traffic to route across all 44 directed graph edges and curved intersection arcs with headlights, brake taillights, and 2D-oriented car-capsule interactions.
  - Verified `40/40` `node --test tests/*.test.mjs` (including 10,000-step 4-way mutex test & 18,000-step 5-minute stress sim) and `node scripts/validate.mjs`.
- **Graph pedestrians & police pursuit (`src/pedestrian-graph.js`, `src/pedestrians.js`, `src/police.js`, `src/police-units.js`, `tests/pedestrians.test.mjs`, `tests/police.test.mjs`, `sw.js`)**:
  - Migrated pedestrians to promenade & all district block `walkablePolys` with crosswalk-only crossing (`DEFAULT_ROAD_GRAPH.crosswalks`) and oncoming vehicle clearance checks.
  - Updated police cruisers to spawn on nearby graph roads, follow shortest-axis intersection waypoints across blocks, and clamp inside `drivablePolys`, plus wall-sliding steering for on-foot officers around buildings.
  - Verified `42/42` `node --test tests/*.test.mjs` and `node scripts/validate.mjs`.
- **Delivery graph routes & 2D minimap (`src/delivery.js`, `src/hud-minimap.js`, `src/i18n.js`, `index.html`, `styles/app.css`, `src/main.js`, `docs/BALANCE.md`, `tests/delivery.test.mjs`, `sw.js`)**:
  - Switched `generateDeliveryRoute` to Dijkstra road-graph destinations (`300–600 m`) spanning waterfront, inland avenues, and cross streets with drive-through intersection waypoints.
  - Added prerendered-static + dynamic-overlay `96×96 px` rounded 2D canvas minimap top-left below `#speed-readout`, showing heading-up blocks/roads, delivery route polyline, target marker, and player arrow.
  - Verified `42/42` `node --test tests/*.test.mjs` and `node scripts/validate.mjs`.

- **Full-district verification & perf optimization (`src/district-buildings.js`, `tests/district.test.mjs`, `scripts/capture-screens.mjs`)**:
  - Added 350 m fog-distance block culling (`BLOCK_CULL_DIST`) alongside camera frustum culling in `src/district-buildings.js`.
  - Verified 5-minute (18,000-step) full-district simulation across waterfront, inland avenues, cross streets, on-foot walks, traffic + FIFO mutex, pedestrians, police pursuits, and deliveries (`43/43` `node --test tests/*.test.mjs`, `node scripts/validate.mjs`, all `src/*.js` < 400 lines).
  - Verified `node scripts/build-static.mjs`, `node scripts/stamp-sw.mjs dist/sw.js`, and 844×390 SwiftShader Chromium capture (`node scripts/capture-screens.mjs dist screens`): `waterfront` (`173 draws / 312,246 tris`), `inland-buildings` (`189 draws / 385,128 tris`), `intersection-traffic` (`182 draws / 331,172 tris`), `delivery-minimap` (`178 draws / 272,101 tris`), `?debug` (`177 draws / 289,238 tris`), delivery payout, portrait blocker, offline SW reload, zero console/page/network errors, and inspected all 4 screenshots.
- **128 m spatial chunking & 120 m LOD culling (`src/world-chunks.js`, `src/district-buildings.js`, `src/harbor.js`, `src/scene.js`, `tests/chunks.test.mjs`, `sw.js`)**:
  - Split district buildings and props (`palms`, `planters`, `cypresses`, `lamps`, `bollards`, `rocks`) into `128 m` chunks (`assignDistrictToChunks`, `selectChunkVisibility`), hidden beyond `220 m` or outside camera frustum, with chunks `> 120 m` swapping to merged low-detail tree/lamp & building silhouettes.
  - Verified `45/45` `node --test tests/*.test.mjs` (unique chunk membership, deterministic visibility, `<= 12` visible chunks over full district path) and `node scripts/validate.mjs`.
  - Measured before vs. after SwiftShader render stats:
    - `inland-buildings` (busiest view): `189 -> 107` draws, `385,128 -> 140,753` tris
    - `waterfront`: `173 -> 96` draws, `312,246 -> 84,430` tris
    - `intersection-traffic`: `182 -> 103` draws, `331,172 -> 122,645` tris
    - `delivery-minimap`: `178 -> 128` draws, `272,101 -> 108,190` tris
    - `?debug`: `177 -> 122` draws, `289,238 -> 85,177` tris
- **Versioned save schema & migration (`src/save-schema.js`, `tests/save.test.mjs`, `sw.js`)**:
  - Added pure schema v2 (`seed`, integer `walletCents`, clamped simulation `playTimeMs`, delivery `runsCompleted`/`runsFailed`/`recentAgesSec`, `settings`, reserved `ownedVehicles: []`), `v1 -> v2` migration, 13-case strict import rejection, and `0..50 ms` clamped simulation-time accumulator (zero device clock reads).
  - Verified `49/49` `node --test tests/*.test.mjs` and `node scripts/validate.mjs`.
- **Save persistence adapter, autosave & settings menu (`src/save-storage.js`, `src/hud-settings.js`, `src/i18n.js`, `src/main.js`, `index.html`, `styles/app.css`, `tests/save-storage.test.mjs`, `sw.js`)**:
  - Added `localStorage` adapter with 5 s debounced autosave, `visibilitychange`/`pagehide` immediate flushes, in-memory fallback, and localized non-blocking `#save-warning` banner on storage errors; player spawns cleanly at safe start restoring wallet/counters without mid-chase or active delivery state.
  - Added `#pause-settings-view` inside the pause modal with Croatian/English toggle, sound toggle (default OFF), JSON save export, validated JSON file-picker import (never overwriting on invalid payload), and inline two-step progress reset confirm (`>= 46 px` buttons).
  - Verified `51/51` `node --test tests/*.test.mjs` and `node scripts/validate.mjs` with all `src/*.js` modules < 400 lines.
- **Building base plinths, facade variety & bump clamping (`src/district-buildings.js`, `src/district-layout.js`, `src/interactions.js`, `tests/district.test.mjs`)**:
  - Merged a ground-level stone plinth/step strip (`w + 0.044`, `d + 0.044`, `h = 0.036`) sampling existing stone foundation UVs directly into each base building geometry (0 extra draw calls).
  - Enforced `edgeKey` neighbor tracking in `generateDistrictLayout` so consecutive buildings along every block edge never share `modelKey` or `pal`, verified across 5 distinct seeds.
  - Added `clampPointToPolyList` on bumped vehicles in `resolvePlayerCarVsTraffic`/`resolvePlayerCarVsPolice` so high-speed collisions cannot push cars off `drivablePolys`.
  - Verified `52/52` `node --test tests/*.test.mjs` and `node scripts/validate.mjs` with all 39 `src/*.js` modules < 400 lines (`9759` total lines).
- **Final browser verification (`scripts/capture-screens.mjs`, `dist/`, `screens/`)**:
  - Built static `dist/`, stamped `dist/sw.js`, and verified 844×390 SwiftShader Chromium (`0` page/console/network errors):
    - `waterfront`: `101` draws / `102,664` tris
    - `inland-buildings` (busiest avenue): `109` draws / `160,418` tris (down from `189` draws / `385,128` tris)
    - `intersection-traffic`: `104` draws / `127,467` tris
    - `delivery-minimap`: `126` draws / `102,506` tris
    - `building-base`: `126` draws / `110,798` tris (`5/21` visible chunks <= 12)
    - `?debug`: `125` draws / `90,061` tris
- **Step (a) Modal backdrop + plinth contrast (`src/district-buildings.js`, `styles/app.css`, `src/main.js`)**:
  - Darkened `.pause-modal` backdrop to `rgba(7, 12, 19, 0.80)` and hid `#hud` while paused so stars, money, speed, minimap, and controls cannot bleed through menus.
  - Raised ground-floor stone plinth contrast (`uv = (0.40625, 0.53125)`, ivory limestone ~88% L vs dark facade ~47% L -> >40% lightness difference, 0 extra draw calls) with `0.044 m` strip height and `0.056 m` pad.
- **Step (b) Unstuck recovery & car-kit asset fetch (`src/unstuck.js`, `src/physics.js`, `src/car-rig.js`, `src/hud-wanted.js`, `src/i18n.js`, `tests/unstuck.test.mjs`, `scripts/fetch-assets.mjs`, `THIRD_PARTY_ASSETS.md`)**:
  - Added pure unstuck detector & lane recovery (`2.0 s` inverted roof normal or `5.0 s` gas held with `< 0.35 m` travel), localized `"Vrati na cestu"` / `"Reset to road"` (`>= 44 px` button), zero-cost upright lane placement (`speed = 0`, `tiltRoll/Pitch = 0`), and `20`-pose bad-state unit test (`54/54` tests passing, `validate.mjs` green).
  - Fetched verified CC0 `hatchback-sports.glb`, `sedan.glb`, `van.glb`, and `race.glb` from Kenney Car Kit (`<= 2,088` tris each) and updated `THIRD_PARTY_ASSETS.md`.
- **Step (c) Vehicle catalog & handling table (`src/vehicles.js`, `src/physics.js`, `src/interactions.js`, `src/player-collision.js`, `tests/vehicles.test.mjs`)**:
  - Added pure `VEHICLE_CATALOG` (`starter`, `hatchback`, `sedan`, `van`, `sports`) with 3 paint colors each, integer-cent prices (`0`, `90000`, `180000`, `260000`, `450000`), and per-vehicle handling/dimensions/massFactor.
  - Parameterized `stepCarPhysics`, bump separation/momentum retention, and on-foot capsule/door offsets while preserving `starter` handling (`57/57` tests passing, `validate.mjs` green).
- **Step (d) Multi-vehicle rigs & ambient traffic variety (`src/car-rig.js`, `src/agent-pools.js`, `src/traffic.js`, `src/scene.js`, `sw.js`, `tests/traffic.test.mjs`)**:
  - Built shared `createCarPaintBank` handling Kenney orange/green/blue base paint textures (15 pre-baked shared materials) and pre-built 5-vehicle player car sub-rigs (`<= 2,088` tris each, 2 shared SpotLights, spinning wheels, steering front wheels, headlights, brake taillights, body roll/pitch).
  - Updated pooled ambient traffic (`8` slots) to spawn seeded `hatchback`, `sedan`, and `van` variants with per-vehicle colors while keeping police cruisers on `sedan-sports.glb` (`57/57` tests passing, `validate.mjs` green).
- **Step (e & f) Dealership (`Autosalon`), Garage (`Garaža`), v3 Save Migration & Stress Suite (`src/locations.js`, `src/dealership.js`, `src/garage.js`, `src/hud-dealership.js`, `src/hud-garage.js`, `src/delivery-markers.js`, `src/hud-minimap.js`, `src/save-schema.js`, `src/main.js`, `index.html`, `styles/app.css`, `sw.js`, `docs/BALANCE.md`, `tests/dealership.test.mjs`, `tests/garage.test.mjs`)**:
  - Added deterministic road-graph locations (`Autosalon` at `x:6.2, z:-36`, `Garaža` at `x:6.2, z:89`, `GARAGE_CAR_SPAWN` at `x:-1.4, z:86`), pooled >100 m beacons (dimmed when locked), and clamped `'A'`/`'G'` minimap icons.
  - Built 844×390 non-scrolling Dealership modal (4 cars, formatted € prices, 3 stat bars, `44×44 px` paint swatches, integer-cent deduction, disabled insufficient-fund & duplicate-color states), Garage modal (owned list with starter always owned, clean pooled car swaps), and blocked-entry toast while wanted or on delivery.
  - Bumped save schema to `v3` (`v1/v2 -> v3` migration, strict validation rejecting unknown vehicle IDs/colors/duplicates) and verified `61/61` `node --test tests/*.test.mjs` (including 6 deliveries -> purchase -> 20 garage swaps -> 60 s driving + wanted/busted across all 5 vehicles) + `npm run validate`.
- **Combat Step (a) — Closed-body sports coupe & `?debug` modal hiding (`src/sports-coupe.js`, `src/vehicles.js`, `src/car-rig.js`, `src/scene.js`, `src/main.js`, `sw.js`, `tests/vehicles.test.mjs`)**:
  - Replaced open-wheel `race.glb` with procedural closed-body low GT coupe (`src/sports-coupe.js`: roof, tinted cabin windows, covered wheel-well arches, spoiler, 3 paint colors, unchanged handling numbers, `<= 5,000` tris).
  - Hid `?debug` overlay whenever Pause, Settings, Dealership, or Garage modal is open.
- **Combat Step (b) — Quality tiers & Auto hysteresis (`src/quality.js`, `src/scene.js`, `src/district-buildings.js`, `src/hud-settings.js`, `src/save-schema.js`, `src/i18n.js`, `src/main.js`, `index.html`, `sw.js`, `tests/quality.test.mjs`, `tests/save.test.mjs`)**:
  - Added Low/Medium/High/Auto quality tiers affecting DPR cap (`1.0/1.25/1.5`), shadow map size (`1024/1536/2048`), and prop/chunk draw distance (`105/155/220 m`), persisted in save `settings.quality`.
  - Added pure Auto hysteresis controller (`>24 ms` for `1 s` steps down, `<14 ms` for `5 s` steps up, `10 s` cooldown) verified against synthetic noise in `tests/quality.test.mjs`.
- **Combat Step (c) — Pure combat, hit detection & aim assist (`src/combat.js`, `src/hit-detection.js`, `sw.js`, `tests/combat.test.mjs`)**:
  - Added integer health (`100`), armor (`0..50` at 50% absorption), `1/s` regen after `8 s`, Pistol (`"Vala 9"`, `18` dmg, `3.3/s`, `12` mag, `1.4s` reload, `60m` range) & SMG (`"Bura M2"`, `9` dmg, `11/s`, `30` mag, `1.9s` reload, `45m` range), reserve caps (`120`/`240`), and garage refill (`500`/`900` cents/mag).
  - Added zero-allocation hitscan ray vs character capsules (`head` x2, `body` x1) & static wall occlusion, plus `8°` cone LoS aim assist verified in `tests/combat.test.mjs`.
- **Combat Step (d) — On-foot controls, Aim camera & settings (`src/touch-controls.js`, `src/aim-camera.js`, `src/combat-loop.js`, `src/hud-settings.js`, `src/player.js`, `src/save-schema.js`, `index.html`, `styles/app.css`, `sw.js`)**:
  - Added right-side `>= 44 px` non-overlapping combat buttons (`Fire`, `Aim`, `Reload`, `Weapon switch`), hidden in vehicles and mirrored via Left-Handed setting; Aim Hold/Toggle and Aim Assist (default ON) settings persisted in save JSON.
  - Added over-the-shoulder Aim mode (`60° -> 48°` FOV, crosshair, walk-speed cap, facing aim yaw, smooth recoil + recovery, vehicle/wall camera safety rules intact).
- **Combat Step (e) — Weapon hand meshes & pooled FX (`src/combat-fx.js`, `src/player-rig.js`, `src/agent-pools.js`, `src/police-pools.js`, `src/scene.js`, `sw.js`)**:
  - Attached original procedural Pistol and SMG meshes to `RightHand` bone (`player` and `officers`), with smooth procedural arm raise while aiming/firing.
  - Pre-allocated capped pools: 1-frame muzzle flash sprites (`8`), tracer lines (`14`), and neutral dust wall/ground impact puffs (`18`, zero blood).
- **Combat Step (f) — Targets, shooting crimes & police shootback (`src/police-combat.js`, `src/pedestrians.js`, `src/crimes.js`, `src/police.js`, `src/agent-pools.js`, `src/police-pools.js`, `tests/pedestrians.test.mjs`, `tests/crimes.test.mjs`, `tests/police.test.mjs`, `sw.js`)**:
  - Added pedestrian gunshot `FLINCH -> FLEE` and `DOWNED` (`36 HP`, `6.0 s` lying pose fading in last `1.0 s`, zero blood, returned to pool).
  - Added `SHOOT_PEDESTRIAN` (`1` star w/ witness) and `SHOOT_POLICE` (`2` stars, capped at `3`); officers (`54 HP`, `6.0 s` downed decay) fire back at wanted `>= 2` with LoS `<= 35 m` (`1.2 s` cadence, `6°` spread, `6` dmg, max `3` firing; cruisers never fire).
- **Combat Step (g) — Combat HUD, Garage ammo refill & Wasted flow (`src/hud-combat.js`, `src/hud-garage.js`, `src/hud-wanted.js`, `src/wanted.js`, `src/i18n.js`, `src/main.js`, `index.html`, `styles/app.css`)**:
  - Added bottom-center HP & armor bars, capped red hit flash (`<= 3/s`), and pooled `6`-slot screen-edge directional hit arcs (`0.6 s` fade).
  - Added on-foot Garage wallet & ammo refill bar (`500 c` pistol / `900 c` SMG mag) and full Wasted respawn (`2.2 s` fade, `"Poražen!"`/`"Wasted!"`, `10000 c` fine clamped `>= 0`, `forceWantedCleanAfterWasted`, `resetPoliceState`, safe on-foot spawn, weapons & ammo preserved).
- **Combat Step (h) — Docs, 3-minute stress test & final verification (`tests/combat.test.mjs`, `docs/BALANCE.md`, `docs/ARCHITECTURE.md`, `docs/PROGRESS.md`)**:
  - Added 3-minute (`10,800`-step) combat stress test covering firing, flinch/downed decay, wall blocking, police shootback, wasted + respawn cycles, and garage ammo refills (`75/75` unit & stress tests passing).
  - Verified all `55` `src/*.js` modules strictly `< 400` lines (`13,573` total lines), `npm run validate` passing (manifest, `sw.js` precache, offline URL checks, syntax checks), `npm run build` (`dist/`), and `npm run lint` (`tsc --noEmit`).

## Known Issues / Unverified
- No git repository / GitHub Pages remote exists in this sandbox.
- Real-phone hardware FPS, physical touchscreen aiming/combat feel, and private-browsing `localStorage` quota quirks are unverified in sandbox.
- `playwright` npm package is not installed in the sandbox environment (and new libraries are locked out), so live 844×390 browser visual verification & screenshot capture (`scripts/capture-screens.mjs`) did not run for the Combat milestone.

## Part A — Collision Deadlock & Character-in-Car Reproduction (Pre-Fix)

### Failing Reproduction Suite (`tests/collision-repro.test.mjs`, 7/7 failing pre-fix)
Measured over 120 steps (`dt = 1/60 s`, `starter` unless noted; position `(x, z)`, speed `v` m/s, OBB overlap depth `ov` m):
- **(a) Rear-end cruiser pushing player holding gas**: `s1:(-4.02,49.46,v=0.10,ov=0.00)` → `s30:(-4.10,48.18,v=0.42)` → `s60:(-4.10,47.80,v=0.30)` → `s90:(-4.10,47.42,v=0.34)` → `s120:(-4.10,47.04,v=0.48)`. Fails gap/escape check (stuck < 0.5 m/s for 104/120 steps).
- **(b) Head-on collision (gas + steer)**: `s1:(2.15,50.63,v=3.31,ov=0.00)` → `s30:(2.15,50.80,v=0.12)` → `s60:(2.14,50.80,v=0.12)` → `s90:(2.13,50.80,v=0.12)` → `s120:(2.11,50.79,v=0.12)`. Locked dead at `0.12 m/s`.
- **(c) Side swipe near curb holding gas**: `s1:(-4.10,49.96,v=2.67)` → `s30:(-4.10,49.43,v=0.12,ov=0.11)` → `s60:(-4.10,49.39,v=0.12,ov=0.11)` → `s120:(-4.10,49.39,v=0.12,ov=0.11)`. Tangential forward motion completely blocked at `0.12 m/s` with persistent `0.11 m` OBB overlap.
- **(d) 3-car pile (traffic van ahead + cruiser behind)**: `s1:(-2.15,49.77,v=0.02,ov=0.39)` → `s30:(-1.70,50.79,v=0.03,ov=0.01)` → `s60:(-1.57,50.78,v=0.03,ov=0.20)` → `s90:(-1.48,50.76,v=0.03,ov=0.29)` → `s120:(-1.42,50.75,v=0.08,ov=0.17)`. Completely trapped with sustained OBB penetration.
- **(e) 4-car pile at intersection `n_1_2` (`195, 0`)**: `s1:(194.36,0.19,v=1.02)` → `s30:(194.47,0.18,v=0.08)` → `s60:(194.55,0.12,v=0.08)` → `s90:(194.64,0.06,v=0.08)` → `s120:(194.72,-0.00,v=0.08)`. Trapped in center of intersection at `0.08 m/s`.
- **(f) Stopped ambient car (steer past)**: `s1:(-2.15,50.80,v=2.67)` → `s30:(-2.16,51.00,v=0.12)` → `s60:(-2.17,51.00,v=0.12)` → `s120:(-2.22,50.99,v=0.12)`. Locked at `0.12 m/s`.
- **(char) On-foot player & officers vs police cruiser box**: On-foot `player` stood inside cruiser OBB for `32/90` steps; `officer` stood inside cruiser OBB for `13/90` steps.

### Root-Cause Evidence (Suspects i–vii)
- **(i) Overlap blocks movement in ALL directions — CONFIRMED**: `resolvePlayerCarVsTraffic` (`src/interactions.js:131`) and `resolvePlayerCarVsPolice` (`src/interactions.js:298`) execute `playerCar.speed *= retain` (`0.24..0.65`) unconditionally on every touching step regardless of approach vs separation or tangential direction, reducing steady-state speed under full gas to `(a * dt) * retain / (1 - retain) ≈ 0.08–0.12 m/s`.
- **(ii) Collision response zeroes/heavily damps velocity — CONFIRMED**: Traffic `c.speed` is hard-zeroed (`c.speed = 0; c.bumpTimer = 1.2;`, `src/interactions.js:133-135`), cruiser `u.speed` is multiplied by `0.3`, and player loses `35–76%` of total scalar speed per step (exceeding a 60% single-hit cap and compounding every frame).
- **(iii) Penetration is never resolved so contact repeats every frame — CONFIRMED**: `resolvePlayerCarVsTraffic` modifies `c.x`/`c.z` (`src/interactions.js:109-110`) **without updating `c.s`**, so on the very next frame `stepTraffic` (`src/traffic.js:314-315`) overwrites `c.x/c.z` back onto `edge.start + fx * c.s`, re-creating penetration on every tick. Additionally, there is no traffic-vs-traffic or police-vs-traffic physical OBB resolution, and `stepPolice` runs after `resolvePlayerCarVsPolice` in `src/main.js`, re-driving cruisers into contact on the same tick.
- **(iv) AI obstacle braking counts cars behind/touching and brakes to full stop — CONFIRMED (partial)**: `findNearestAheadGap` (`src/traffic.js:186-215`) uses a rectangular `lat < 1.85` box instead of a `±30°` forward cone, misses police cruisers, and triggers `maxAllowedStep = 0; c.speed = 0` (`src/traffic.js:305-310`) whenever `centerGap <= carLength + 0.65`, while `c.bumpTimer = 1.2` freezes bumped cars for `1.2 s` without reversing or steering clear.
- **(v) Police and traffic stop each other — CONFIRMED**: `stepSingleCruiser` (`src/police.js:144-239`) has no physical separation vs traffic and only stops when `distToTarget < 3.6 && absPlayerSpeed < 2.2`, so cruisers push continuously (`4.5–24.8 m/s`) against larger vehicles (`sedan`/`van`) or curb-pinned cars instead of backing off after `1.0 s` of contact.
- **(vi) Engine force skipped while in contact — DISPROVED (masked)**: `stepCarPhysics` (`src/physics.js`) still integrates throttle/brake every frame, but `resolvePlayerCarVsTraffic`/`Police` immediately multiplies `playerCar.speed` down on the same frame, neutralizing acceleration.
- **(vii) Character-vs-vehicle missing / undersized — CONFIRMED**: `resolvePlayerVsAgents` (`src/interactions.js:310`) ignores `police.cruisers`, `stepPedestrians` never resolves static `playerCar`/`cruisers`, and `stepSingleOfficer` (`src/police-units.js:311-335`) uses a single centered circle (`r = 1.42 m`) smaller than car half-length (`1.88–2.20 m`), letting characters walk inside vehicle ends/boxes.

## Part B & Part C — Car Collision Deadlock, Character-vs-Vehicle & Camera Occlusion Fix (Verified)

### Changes Implemented
- **OBB SAT & Uniform-Grid Broadphase (`src/vehicle-obb.js`, `src/vehicle-collision.js`)**: Implemented oriented bounding box SAT (`testVehicleOBB`) returning minimum penetration normal & depth + zero-allocation uniform spatial grid (`collectBroadphasePairs`, 64 vehicle slots / 512 pair capacity) unifying player car, ambient traffic, police cruisers, and vehicle arrays.
- **Mass-Split Position Correction & Approaching-Only Normal Impulse (`src/vehicle-collision.js`, `src/physics.js`)**: Push overlapping pairs apart along the contact normal split by `1 / massFactor` (`0.02 m` slop, `0.30 m` per-step cap). Impulse (`e = 0.2`, `0.08` tangential friction) fires ONLY when approaching (`vRelN < 0`) with single-hit speed loss capped at `60%`; tangential & separating motion (`slideVx`/`slideVz`) and engine/brake forces are never blocked, and grazing curb scrapes retain momentum smoothly.
- **Anti-Deadlock Safety Net (`src/vehicle-deadlock.js`, `src/car-rig.js`, `src/agent-pools.js`, `src/police-pools.js`)**: Per-pair continuous contact tracker (`256` pre-allocated slots): at `> 1.0 s`, applies a smooth `3.0 m/s` separation push for `0.5 s`; at `> 3.0 s`, disables pair collision for `1.0 s` and toggles body visibility blink at `2.5 Hz` (`<= 3 Hz`), re-enabling once non-overlapping.
- **AI Awareness, Contact Recovery & Main-Loop Ordering (`src/traffic-ai.js`, `src/traffic.js`, `src/police.js`, `src/police-units.js`, `src/main.js`, `src/hud-wanted.js`)**:
  - Traffic obstacle sensing (`findNearestAheadGap`) uses a `±30°` forward cone (`cos 30°`) including cruisers, ignores cars behind/beside, uses gentler coast decel (`3.2 m/s²`) when bumped with open road ahead, releases intersection mutex locks if pushed outside node bounds, and performs direction-aware AI contact recovery after `1.0 s` (reverses ~3 m with steer when blocked ahead; pulls forward when bumped from behind).
  - Cruisers back off ~5 m (`-5.5 m/s` with `34 m/s²` emergency disengage brake) after `1.0 s` of active contact (`_inPushContact` / bumper push while `speed > 1.0`) with a `2.0 s` re-approach cooldown.
  - Reordered `src/main.js` so `stepTraffic` -> `stepPedestrians` -> `stepPolice` run before `resolveAllVehicles` -> `resolveCarsVsPedestrians` -> `resolvePlayerVsAgents`, preventing cruisers from overlapping post-resolution before render.
- **Characters vs Vehicle OBBs (`src/player-collision.js`, `src/player.js`, `src/combat-loop.js`, `src/interactions.js`, `src/police-units.js`)**: Player (`isSpotFree`, `findValidExitSpot`, `resolvePlayerCollisions`, `resolvePlayerVsAgents`), pedestrians (`resolveCarsVsPedestrians`), and on-foot officers (`stepSingleOfficer`, `separateOfficerPairs` 4-pass loop with `>= 0.7 m` char separation) treat every active `playerCar`, traffic car, and police cruiser as an OBB collider with minimum-translation pushout.
- **Camera Vehicle Occlusion Lift & Fade (`src/camera-occlusion.js`, `src/camera.js`, `src/car-rig.js`, `src/agent-pools.js`, `src/police-pools.js`)**: Pre-allocated transparent fade materials on vehicle rigs fade blocking vehicles `< 5 m` from camera smoothly toward `40%` opacity (`camOpacity -> 0.4`) while camera smoothly lifts (`vehicleLift`) and pulls in (`vehiclePullIn`) without stacking offsets or entering any vehicle box (`>= 4.0 m` driving / `>= 3.0 m` on-foot / `>= 1.85 m` aim), restoring opacity cleanly once clear.
- **Offline Precaching (`sw.js`)**: Added `src/vehicle-obb.js`, `src/vehicle-deadlock.js`, `src/vehicle-collision.js`, `src/traffic-ai.js`, and `src/camera-occlusion.js` to `PRECACHE_URLS`.

### Post-Fix Verification Telemetry (`tests/collision-repro.test.mjs`)
- **(a) Rear-end cruiser push**: `z@60 = 36.84` (`+13.16 m`), `v@60 = 12.53 m/s`; `z@120 = 23.18`, `v@120 = 13.08 m/s`, `ov@120 = 0.000` (cruiser triggers `backoffTimer`). PASS.
- **(b) Head-on (gas + steer)**: `d@60 = 2.35 m`, `v@60 = 4.69 m/s`; `d@120 = 8.20 m`, `v@120 = 10.40 m/s`, `ov@120 = 0.000`. PASS.
- **(c) Side swipe**: `z@60 = 35.58`, `v@60 = 19.65 m/s`, `ov@60 = 0.000`; `z@120 = 12.51`, `v@120 = 25.59 m/s`. PASS.
- **(d) 3-car pile**: `d@60 = 6.63 m`, `v@60 = 6.12 m/s`; `d@120 = 8.05 m`, `v@120 = 1.46 m/s`. PASS.
- **(e) 4-car intersection pile (`n_1_2`)**: `d@60 = 3.59 m`, `v@60 = 5.68 m/s`; `d@120 = 8.11 m`, `v@120 = 4.65 m/s`. PASS.
- **(f) Stopped ambient car**: `d@60 = 6.30 m`, `v@60 = 5.53 m/s`; `d@120 = 7.61 m`. PASS.
- **(char) On-foot player & officers vs cruiser OBB**: `0/90` player steps inside, `0/90` officer steps inside. PASS.
- **Additional stress & invariant checks**: Deadlock safety-net (`1.0 s` `3 m/s` push -> `3.0 s` ignore + `2.5 Hz` blink -> re-enable), `< 5 m` camera occlusion fade (`-> 0.40`) + non-entry guard (`>= 4.0 / 3.0 m`), `2,000` seeded randomized car-pair collision/escape check (`0` NaNs, `0` overlaps `> 3.0 s`, `KE_after <= 1.05 * KE_before`), and 3-minute (`10,800`-step) chaos simulation across all `5` car types, wanted `3`, intersections, and on-foot near cruisers (`0` inside-car steps, `0` stuck pairs).
- **Full suite & build checks**: `86/86` `npm test` passing; `npm run validate` passing (`60` `src/*.js` modules, `14,501` total lines, every module `< 400` lines); `npm run lint` (`tsc --noEmit`) & `npm run build` (`dist/`) passing.
- **Sandbox limitation**: Real-phone hardware FPS & live headless Chromium screenshots (`scripts/capture-screens.mjs`, Playwright absent in sandbox) remain unverified in browser.

## Ragdolls, Blood Setting & In-Game Performance Report (Steps a–h)
- **Step (a) Performance Report (`src/perf-report.js`, `src/hud-perf.js`, `src/debug-bridge.js`, `src/i18n.js`, `index.html`, `styles/app.css`)**:
  - Added pure zero-alloc `8,192`-slot / `60 s` ring buffer computing average ms, FPS, 95th & 99th percentile ms, and worst frame ms; Pause -> Settings -> `"Izvještaj performansi"` renders live metrics (`avg/FPS`, `p95`, `p99`, `worst`, `qualityTier`, `DPR`, `draw calls`, `triangles`, `activeRagdolls`) and a `"Kopiraj"` button copying plain-text telemetry to clipboard (`tests/perf-report.test.mjs`).
- **Step (b–d) Pure 14-Particle Verlet Ragdoll Solver, Collisions & Pool (`src/ragdoll-skeleton.js`, `src/ragdoll.js`, `src/ragdoll-collision.js`, `src/ragdoll-pool.js`, `tests/ragdoll.test.mjs`)**:
  - Built 14-particle Verlet skeleton (`0.98` damping, ground friction, distance links `<= 2%` length error, joint-angle limits on knees/elbows/neck, `1/60 s` fixed step clamped to `<= 0.1 s` / `<= 6` substeps).
  - Implemented swept anti-tunneling collisions (up to `25 m/s`) against sidewalk/road heights (`0.12 / 0.0`), building/prop boxes & circles, and oriented vehicle OBBs (velocity transfer + moving-car wake).
  - Pooled `12`-body lifecycle with `< 0.05 m/s` for `0.75 s` zero-drift sleep, `12 s` (`7 s` low-tier) lifetime with `1 s` opacity fadeout, oldest-sleeping-first recycling (guarding non-expired player ragdoll), and `1.5 ms` per-frame solver budget guard (`tests/ragdoll.test.mjs`).
- **Step (e–f) Character Rig Bone Mapping & Combat/Car/Wasted Triggers (`src/ragdoll-pose.js`, `src/ragdoll-rig.js`, `src/ragdoll-triggers.js`, `src/player-rig.js`, `src/agent-pools.js`, `src/police-pools.js`, `src/combat-loop.js`, `src/interactions.js`, `src/hud-wanted.js`)**:
  - Mapped the 14 particles onto `character-medium.glb`'s `+Y` bone axes (`Hips`, `Neck`, arms/forearms, thighs/shins) with `0.1 s` zero-alloc slerp from the live animated pose (`captureStartPoseFromModel`) into a `12`-slot skinned pool sharing ped/officer/player materials + toggleable police cap.
  - Wired lethal pistol/SMG shots (scaled by hit zone & weapon), vehicle strikes `>= 15 km/h` (`< 15 km/h` preserves stumble/flinch), and player `Wasted` temporary ragdoll cleanly restored on respawn.
- **Step (g) Blood Setting (`Off` / `Reduced` / `Full`) & InstancedFX (`src/blood-fx.js`, `src/blood-decals.js`, `src/combat-loop.js`, `src/ragdoll-triggers.js`, `src/hud-settings.js`, `src/scene.js`, `tests/blood.test.mjs`)**:
  - Added localized `#btn-blood` setting (default `'reduced'`): `'off'` emits `0` blood particles/decals (neutral dust impact puff instead); `'reduced'` caps at `3/hit`, `24` live particles, `8` pavement decals fading over `10 s`; `'full'` caps at `8/hit`, `64` live particles, `24` decals fading over `20 s` via a 2-draw-call `InstancedMesh` renderer (zero camera blood, zero flashes `> 3/s`, zero dismemberment/anatomy).
- **Step (h) Save Schema v4, 3-Minute Stress Test & Verification (`src/save-schema.js`, `tests/save.test.mjs`, `tests/ragdoll-stress.test.mjs`, `sw.js`)**:
  - Bumped save schema to `v4` (`settings.blood`, `v1/v2/v3 -> v4` migration defaulting `'reduced'`, rejecting invalid blood strings on import); precached all new `src/*.js` modules in `sw.js`.
  - Passed `10,800`-step (3-minute) chaotic stress test (`0` `NaN`s, `<= 12` ragdolls, `0` below-ground/inside-building particles, blood caps enforced, `12`-ragdoll solver avg `<= 1.5 ms`), full `npm test` (`102/102`), `npm run validate`, `compile_applet`, and `lint_applet`.
- **Sandbox limitation**: Real-phone hardware FPS & live headless Chromium screenshots (`scripts/capture-screens.mjs`, `playwright` not installed) remain unverified in browser.

## Touch Controls, Vehicle Joystick & Mobile Performance Safety (Steps 1–7)
- **Step 1–2 — On-Foot Left-Side Aim & Tap Default (`src/hud-layout.js`, `src/touch-controls.js`, `src/i18n.js`, `src/save-schema.js`, `index.html`, `styles/app.css`, `tests/hud-layout.test.mjs`)**:
  - Added pure `computeHudLayout()` verifying `>= 44×44 px` touch targets, safe-area inset clearance, zero overlaps, and Aim outside the move stick drag radius across 4 phone sizes (`568×320`, `667×375`, `844×390`, `915×412`) + left-handed mirroring.
  - Moved `#btn-aim` (`56×56 px`) into `#foot-left-controls` (`left: 90px; bottom: 112px`) above and slightly right of `#move-stick`; reorganized right-side on-foot cluster into `.foot-top-row` (`Napuni`, `Oružje`, `Trči`) and `.foot-main-row` (`Uđi/Garaža/Autosalon`, `Pucaj`), and defaulted Aim mode to **TOGGLE** (`aimToggle: true`, `"Ciljanje: Dodir"` / `"Aim: Tap"`).
- **Step 3 — Vehicle Analog Steering Model (`src/steering.js`, `src/physics.js`, `tests/steering.test.mjs`)**:
  - Added pure steering response: `8%` deadzone, monotonic odd-symmetric `x^1.5` curve, `50–150%` sensitivity scaling (default `100%`), speed scaling from `100%` at standstill to `35%` at top speed, rise rate `<= 6.0/s` capped by `handling.steerSpeed`, return-to-center `10.0/s` (`< 0.5 s` release), and light lateral stability assist while preserving all 5 cars' rated speeds, acceleration, and grip (`tests/vehicles.test.mjs`).
- **Step 4–5 — Multi-Touch Input Mapper, Vehicle Joystick & Settings UI (`src/input-mapper.js`, `src/touch-controls.js`, `src/hud-settings.js`, `src/hud-wanted.js`, `src/main.js`, `index.html`, `styles/app.css`, `tests/input-mapper.test.mjs`)**:
  - Extracted pure 16-slot `pointerId` tracker (`input-mapper.js`) supporting floating `moveStick` & `driveStick`, 3 driving control schemes (`steer_only` default: left `#drive-stick` + right `Gas`/`Kočnica`; `steer_gas`: left stick steer+throttle/reverse + right `Kočnica`; `buttons`: classic `◀`/`▶`), and clean pointer isolation across Aim + Move + Fire, Drive Stick + Gas/Brake, pause, blur, and Enter/Exit transitions.
  - Added `"Upravljanje autom"` (`#btn-drive-control`) and Steering Sensitivity slider (`50–150%`, `#input-steer-sens`) in a compact non-scrolling Settings modal (`844×390`).
- **Step 6 — Save Schema v5 (`src/save-schema.js`, `tests/save.test.mjs`, `scripts/capture-screens.mjs`)**:
  - Bumped `SAVE_SCHEMA_VERSION = 5` (`settings.aimToggle` default `true`, `settings.driveControl` default `'steer_only'`, `settings.steerSensitivity` default `100`), migrating v1/v2/v3/v4 saves and rejecting invalid `driveControl` or out-of-range sensitivity on import.
- **Step 7 — Mobile Performance Safety & 3-Minute Stress Check (`src/quality.js`, `src/scene.js`, `src/ragdoll-pool.js`, `src/blood-fx.js`, `src/blood-decals.js`, `src/perf-report.js`, `src/hud-perf.js`, `src/main.js`, `sw.js`, `tests/quality.test.mjs`, `tests/perf-report.test.mjs`, `tests/input-perf-stress.test.mjs`)**:
  - Touch devices start Auto quality at `'medium'`, require `10 s` `< 14 ms` before stepping up, and never auto-exceed `'medium'` (manual `'high'` still unlocks High).
  - Scaled ragdoll pool caps (`low: 6`, `medium: 8`, `high: 12`) and blood particle/decal caps (`low` reduced `10/4` & full `24/10`; `medium` reduced `16/6` & full `40/16`; `high` reduced `24/8` & full `64/24`).
  - Added Dynamic Resolution Scaling (`0.70–1.00`, `1.0 s` down / `4.0 s` up / `3.0 s` cooldown) and `Okviri > 33 ms` (`Frames > 33 ms`) + resolution scale `%` in Performance Report.
  - Updated `sw.js` precache manifest; verified `116/116` `npm test` (including 10,800-step 3-minute stress simulation), `npm run validate` (all `src/*.js` < 400 lines, max `394`), `npm run build`, `compile_applet`, and `lint_applet`.
- **Sandbox limitation**: Real-phone hardware touch feel/FPS and Playwright Chromium screenshots (`scripts/capture-screens.mjs`, `playwright` not installed) remain unverified in browser.

## Story Mission System, Cutscenes, Subtitles & Missions 1–2
- **Story Bible & Localized Script (`docs/STORY.md`, `src/i18n.js`)**:
  - Authored Sidrište setting bible (adults-only dry humor, stylized violence, zero gore), 5 original characters (**Dino Matić**, **Mara Vuković**, **Toni "Kišobran" Barić**, **Viktor Brajković / "Gospodin Sidro"**, **Kapetan Roko Lončar**), 6-mission story arc summaries (with Mission 6 `"Svjetionik"` design-only), and full Croatian (`hr`) + English (`en`) dialogue, UI prompts, and fail/reward strings in `src/i18n.js`.
- **Pure Mission State Machine & Validation (`src/missions.js`, `src/mission-definitions.js`, `src/mission-validator.js`)**:
  - Built strict FSM (`IDLE`, `OFFERED`, `ACTIVE`, `CHECKPOINT_RETRY`, `COMPLETED`, `FAILED`) supporting 8 step types (`CUTSCENE`, `GOTO`, `GET_IN_VEHICLE`, `DRIVE_TO`, `ELIMINATE`, `LOSE_WANTED`, `WAIT`, `SPEAK`), out-of-order event immunity, fail rules (`wasted`, `busted`, vehicle abandoned `> 80 m` for `20 s`, `time_limit`, `contact_killed`), checkpoint retry restoring player pose/vehicle/step/enemies/`wanted = 0` without wallet refund, integer-cent first-clear payouts (`0` c replay, delivery diminishing returns untouched), and static mission-definition validator.
- **Cutscene & Subtitle System (`src/cutscenes.js`, `src/subtitles.js`, `src/cutscene-player.js`)**:
  - Implemented multi-shot camera interpolation (`linear`, `smooth`, `easeInOut`) with `prefers-reduced-motion` instant shot jumps, letterbox bars, `>= 44 px` Skip button gated behind first-view `seenIds`, reading-time subtitle queue (`0.5 s` fade, `<= 2` lines, speaker color coding), and traffic/wanted/input pause isolation during cutscenes.
- **Missions 1 & 2 End-to-End Integration (`src/hud-mission.js`, `src/mission-actors.js`, `src/mission-rig.js`, `src/mission-helpers.js`, `src/mission-loop.js`, `src/hud-minimap.js`, `src/delivery-markers.js`, `src/main.js`)**:
  - **Mission 1 (`"Prva pošiljka"`, `25000` c)**: Mara fish-market intro cutscene -> enter mission sedan -> sealed crate pickup -> Toni radio `SPEAK` -> patrol cruiser avoidance & warehouse drop-off -> outro cutscene.
  - **Mission 2 (`"Dug za sidro"`, `45000` c)**: Mara/Toni intro -> dockside café arrival -> confrontation cutscene -> `3`-enforcer ambush shootout (`HOSTILE_COMBAT_CONFIG`, ragdoll/combat hit detection) -> getaway hatchback -> 2-star `LOSE_WANTED` chase -> harbor drop-off -> outro cutscene.
  - Added yellow `M` giver beacon/minimap icon, cyan objective marker/beacon, mission vehicle shadow & enter/exit integration, active-mission locks on delivery/dealership/garage (`locationBlockedMission`), and clean `Escape`/`KeyP`/debug bridge hooks.
- **Save Schema v6, Bot/Chaos Verification & Offline Build (`src/save-schema.js`, `sw.js`, `tests/save.test.mjs`, `tests/mission-bot.test.mjs`)**:
  - Upgraded save schema to `v6` (`missions.completedIds`, `v1..v5 -> v6` migration, strict validation, active mission state excluded from autosave) and precached all 11 new `src/*.js` modules in `sw.js`.
  - Verified `126/126` `npm test` (including `tests/mission-bot.test.mjs` full Mission 1 & 2 bot completions, fail/checkpoint-retry fine non-refund checks, `0` c replay, mid-mission save exclusion, and a 3-minute `10,800`-step chaos stress run), `npm run validate` (all 87 `src/*.js` files `<= 400` lines), `npm run build`, `compile_applet`, and `lint_applet`.
- **Sandbox limitation**: Headless Chromium / Playwright (`NO_PW`) is unavailable in this sandbox, so visual screenshots (`scripts/capture-screens.mjs`) remain unverified in a live browser.

## Real-Play Fixes: Police Escape, Mission Rules, Animation Sync & Cutscenes (Parts A–D)
- **Part A — Police Escape Rework (`src/wanted.js`, `src/police.js`, `src/police-units.js`, `src/police-cruiser.js`, `src/locations.js`, `src/hud-wanted.js`, `src/hud-minimap.js`, `docs/BALANCE.md`, `tests/police-escape.test.mjs`)**:
  - Updated timers (`6 s` unseen & `> 40 m` `WANTED -> SEARCHING`; `6 s / star` inside search circle or `3 s / star` outside), added `SEARCHING` minimap pulsing radius (`90 / 130 / 170 m`) + `1.6 Hz` (`<= 2 Hz`) star blink, blocked spawns during `SEARCHING` and enforced `10 / 8 / 6 s` cooldown + `>= 80 m` outside-FOV spawn placement in `WANTED`.
  - Implemented `140°` forward FOV (`360°` within `8 m`) with `60 m` cruiser / `35 m` officer building-occluded raycast LoS, `0.85× / 0.90×` starter cruiser speed caps, `0.90×` player sprint officer cap, `8 s -> 20 s` search/despawn lifecycle, and Garage Hideout clearing during `SEARCHING` outside missions (`100`-trial seeded escape simulations pass `>= 90% / >= 80% / >= 95%` targets).
- **Part B — Mission Abandon & Wanted Cap (`src/missions.js`, `src/crimes.js`, `src/mission-loop.js`, `src/hud-mission.js`, `src/main.js`, `tests/missions.test.mjs`, `tests/mission-bot.test.mjs`)**:
  - Restricted vehicle-abandonment tracking (`> 60 m` for `40 s`, `> 150 m` instant fail) strictly to vehicle-required steps (`DRIVE_TO`, or `SPEAK` with active mission vehicle), eliminating false fails on `"Idi do sjevernog kafića"`.
  - Capped Mission 2 ambush wanted escalation at `<= 2` stars (`SHOOT_HOSTILE` witnessed max `1` star, mission `LOSE_WANTED` capped at `<= 2`, no extra star on `ELIMINATE` completion).
- **Part D — Walk/Run Speed Sync & Freeze Fix (`src/animation-speed.js`, `src/player.js`, `src/pedestrians.js`, `src/police-units.js`, `src/police.js`, `src/mission-actors.js`, `src/player-rig.js`, `src/agent-pools.js`, `src/police-pools.js`, `src/mission-rig.js`, `tests/animation-sync.test.mjs`)**:
  - Calibrated Kenney `walk.glb` (`0.662 m/s`) & `run.glb` (`2.270 m/s`) foot spans at `0.47` scale, drove `Idle`/`Walk`/`Run` hysteresis (`< 0.15`, `>= 0.30`, `>= 3.00`, `< 2.60`) & proportional playback rates (`[0.25, 3.25]`) from net post-collision & post-separation ground displacement (`Δxz / dt`), and froze world agent animation mixers during modals & cutscenes.
- **Part C — Cutscene Overlay Bugfix, Staging, Camera Motion & North Café Props (`src/main.js`, `src/cutscenes.js`, `src/subtitles.js`, `src/cutscene-player.js`, `src/cutscene-props.js`, `src/mission-definitions.js`, `src/mission-rig.js`, `src/player-rig.js`, `src/agent-pools.js`, `src/scene.js`, `src/i18n-story.js`, `sw.js`, `tests/cutscenes.test.mjs`)**:
  - **Root cause of missing letterbox/subtitles**: `src/main.js` passed `{ cutscene, subtitles }` while `src/cutscene-player.js` expected `{ cutsceneRuntime, subtitleState }`, leaving both undefined. Fixed contract parity and added explicit `letterboxProgress` (`0 -> 1` in `0.35 s`) and `subtitle.visible` tracking.
  - Upgraded all 5 story cutscenes to `>= 3` shots with camera dolly/pan motion, OTS + close-up framing (`<= 3.5 m`), front-facing speakers, cast procedural acting (`applyCutsceneActing`), `25 m` ambient vehicle/pedestrian clearing during playback, and instanced **Kafić Sidro / Café Sidro** props (3 tables, 6 chairs, 2 parasols, crates, localized signboard) with colliders.
- **Step (a) Story Presentation Fixes & Visual Bible (`docs/I18N_REVIEW.md`, `docs/VISUAL_BIBLE.md`, `src/i18n.js`, `src/i18n-story.js`, `src/mission-definitions.js`, `src/mission-validator.js`, `src/cutscenes.js`, `src/cutscene-player.js`, `src/subtitles.js`, `src/mission-loop.js`)**:
  - Proofread all Croatian (`hr`) and English (`en`) UI/story strings (fixed blood gender agreement, `niža lučka pristojba` dock-fee mistranslation, natural idioms, and diacritics), recording every edit and `NEEDS NATIVE CHECK` tags in `docs/I18N_REVIEW.md` while keeping 100% key parity.
  - Authored `docs/VISUAL_BIBLE.md` locking palette, scale, golden-hour/night lighting, camera rules, and draw/triangle/collider/VRAM budgets.
  - Added `remote` (`'phone'` / `'radio'`) speaker tagging with localized suffixes (`" · telefon"` / `" · radio"`) and updated `mission-validator.js` to enforce frustum visibility within `1 s` for all non-remote speakers and listener framing for remote lines; fixed `m1_outro` (`mara` on phone, camera on `dino`), `m2_intro`, and `m2_outro`.
  - Verified `135/135` `npm test` and `npm run validate` green.
- **Step (b) Mission Destination Landmarks (`src/landmark-data.js`, `src/landmarks.js`, `src/district-layout.js`, `src/scene.js`, `src/interactions.js`, `tests/district.test.mjs`, `sw.js`)**:
  - Built original merged/instanced **Warehouse (`Skladište`)** in `blk_east_0` facing M1 drop-off `(388.25, -248.0)`: limestone hall (`10.6 × 14.0 × 7.4 m`), terracotta parapet/roof, wide dark cargo bay door + canopy, pallets, stacked crates, crate-icon signboard visible `> 100 m`, and static parked delivery van (`van.glb`), adding only `4` draw calls.
  - Built **Mara's Fish Market (`Ribarnica`)** along the promenade beside `MISSION_GIVER (-6.8, 36.0)`: `3` stalls with striped Adriatic blue/cream awnings, ice beds & fish silhouettes, brass weighing scales, stacked crates, and double-sided fish-icon sign post visible `> 100 m` (`3` draw calls), keeping North Café (`Kafić Sidro`) intact.
  - Exported reserve footprints (`LANDMARK_RESERVE_BOXES`) and static colliders (`getLandmarkColliders()`); hardened `pushPlayerOutOfAllVehicles` with 3-pass multi-cruiser relaxation; verified `135/135` `npm test` and `npm run validate` green.
- **Step (c) Occupancy Grid & Baseline Measurement (`src/district-occupancy.js`, `tests/district-density.test.mjs`, `sw.js`)**:
  - Added pure `4 m` cell occupancy rasterizer `computeBlockOccupancyGrid` across all 12 generated blocks excluding roads & sidewalks (`12,714` total cells).
  - Measured pre-density **baseline empty-cell ratios across 5 seeds**: `19730517` = `65.68%`, `101` = `64.12%`, `4242` = `65.23%`, `99991` = `65.29%`, `20261202` = `64.97%`.
  - Verified `136/136` `npm test` and `npm run validate` green.
- **Step (d) Courtyards & Town Squares (`src/district-props.js`, `src/district-details.js`, `src/district-layout.js`, `src/district-buildings.js`, `src/harbor.js`, `src/scene.js`, `sw.js`)**:
  - Reserved central `30×30 m` **Town Squares (`trgovi`)** on every 3rd interior block (`blk_0_0`, `blk_0_3`, `blk_1_2`) featuring stone plaza slabs with terracotta trim, central limestone fountain / village well with turquoise water disc, `4` facing wooden benches, `4` olive trees, `4` planters, and `2` café tables with parasols.
  - Populated interior block pockets with deterministic walled courtyards (`>= 3.6 m` open gateways, `>= 2.4 m` surrounding alleys, timber pergolas, olive trees, tables/benches, shrubs, and magenta bougainvillea), batched into `1` static vertex-colored mesh per chunk plus `3` tier-sorted global foliage `InstancedMesh`es.
  - Dropped 5-seed `4 m` empty-cell ratio from **`65.7%` -> `45.5%–46.6%`** while capping every `128 m` chunk at `<= 144` (`<= 150`) colliders; verified `136/136` `npm test` and `npm run validate` green.
- **Step (e) Street Furniture, Edge Parking Bays & Pocket Gardens (`src/district-furniture.js`, `src/district-mesh-builders.js`, `src/district-props.js`, `src/district-details.js`, `src/district-layout.js`, `src/scene.js`, `tests/district-density.test.mjs`, `sw.js`)**:
  - Added static edge parking bays & frustum-culled instanced parked cars (`17–24` cars across `hatchback`/`sedan`/`van` tucked into recessed perimeter building gaps clear of `drivablePolys`, `14 m` from crosswalks, and outside safety zones).
  - Placed sidewalk furniture (`1.25 m` inside curb, preserving `>= 2.3 m` clear walk lane: `180–212` benches, `31–36` bins, `31–36` hydrants, `32–36` sign poles, `extraPlanters`), ground-floor coastal shop awnings (`157–164`), and interior Mediterranean pocket garden beds (`step 8.6 m`).
  - Dropped 5-seed `4 m` empty-cell ratio to **`18.17%–19.17%`** (`<= 25%` target) while keeping every `128 m` chunk `<= 144` (`<= 150`) colliders; verified `136/136` `npm test` and `npm run validate` green.
- **Step (f) Laundry Lines, Balconies, Roofs & Facade Details (`src/district-facades.js`, `src/district-facade-meshes.js`, `src/district-props.js`, `src/district-details.js`, `tests/district-density.test.mjs`, `sw.js`)**:
  - Generated deterministic overhead **laundry lines** (`6–14 m` spans at `y = 4.6..6.0 m`, clear of `drivablePolys` and safety zones) carrying `3–5` cloth panels each, rendered in `2` global tier-sorted `InstancedMesh`es (`cordMat` + `clothMat` with `uWindTime`/`uWindAmp` breeze flutter, static `uWindAmp = 0` on `low`).
  - Added upper-floor limestone & iron **balconies** with terracotta flower pots, painted wooden **window shutters** in the 3 coastal palette colors (`#2d5b7a`, `#536b47`, `#6b4931`), **terracotta chimneys**, **roof ridge caps**, and **AC boxes** baked directly into per-chunk merged meshes (`0` extra draws); verified `136/136` `npm test` and `npm run validate` green.
- **Step (g) Ground Variety & Texture Memory Audit (`src/district-ground.js`, `src/district-ground-mesh.js`, `src/district-props.js`, `src/district-details.js`, `src/harbor.js`, `src/scene.js`, `src/debug-bridge.js`, `tests/district-density.test.mjs`, `sw.js`)**:
  - Built a `512×512` `2×2` Dalmatian paving texture + bump atlas (cobblestone, ashlar limestone, terracotta courtyard brick, weathered flagstone) rendered via a single tier-sorted `InstancedMesh` with `0°/90°/180°/270°` rotations and warm/cool limestone tints across plazas, courtyards, and alleys (`1` draw call).
  - Added deterministic asphalt repair patches, tar-sealed cracks, and subtle lane wheel-rut strips merged into `1` static road-wear draw call with `polygonOffset`.
  - Implemented `estimateTextureMemoryBytes` + live `auditSceneTextureMemory` (exposed via `window.__LUKA_VALA__.getTextureAudit()`) enforcing max asset texture `<= 1024 px` and total GPU texture memory `< 150 MB`; verified `137/137` `npm test` and `npm run validate` green.
- **Step (h) Vegetation & Vertex-Shader Wind Sway (`src/district-facade-meshes.js`, `src/district-facades.js`, `src/district-details.js`, `tests/district-density.test.mjs`)**:
  - Added `applyFoliageWindShader` (`onBeforeCompile` vertex displacement driven by `uWindTime` + `uWindAmp`, anchored at `minY` so trunks/roots stay rigid) onto `palmLeafMat`, `cypressLeafMat`, `oliveMat`, and `shrubMat` (`olives`, `bushes`, `bougainvilleas`), with `computeWindAmplitudes` keeping laundry static (`0.0`) on `'low'` and scaling smoothly on `'medium'`/`'high'`.
  - Verified `138/138` `npm test` and `npm run validate` green.
- **Step (i) Colliders, Walkable Connectivity & Pedestrian Safety (`src/district-props.js`, `src/pedestrian-graph.js`, `src/pedestrians.js`, `tests/district-density.test.mjs`)**:
  - Registered Town Square corner planters into `propColliders`, verified every bumpable prop (`fountains`, `benches`, `tables`, `extraPlanters`, `bins`, `hydrants`, `signPoles`, `olives`, `courtyardWalls`, `parkedCars`) exports colliders capped `<= 150` per `128 m` chunk with zero overlap on `drivablePolys`, `crosswalks`, or `SAFETY_NO_PROP_CIRCLES`.
  - Added `resolvePedWalkProgress` sidewalk sidestepping in `pedestrian-graph.js` and verified `>= 85%` `2 m` BFS open-space connectivity on every interior block plus non-stalling `600`-step pedestrian movement near dense furniture; verified `140/140` `npm test` and `npm run validate` green.
- **Step (j) Quality Tier Scaling, Optimization, Build, SwiftShader Verification & Honest Visual Audit (`src/district-mesh-builders.js`, `src/district-facade-meshes.js`, `src/district-facades.js`, `src/district-details.js`, `src/landmarks.js`, `src/scene.js`, `src/camera.js`, `scripts/capture-screens.mjs`, `tests/chunks.test.mjs`, `tests/district-density.test.mjs`)**:
  - Replaced dodecahedron foliage with compact octahedron geometry (`olive` 44 tris, `bush` 24 tris, `bougainvillea` 32 tris), trimmed pergola rafters/balcony posts/cloth subdivisions, merged the Warehouse van into `1` mesh, added zero-allocation frustum+distance culling (`createCulledInstancedBatch`, `visible = writeIdx > 0`, `inst.colors` preservation) across olives, bushes, bougainvilleas, laundry lines, and parked cars, and added `220 m` distance culling for Warehouse and Fish Market landmarks.
  - Visual screenshot audit caught and fixed floating chimneys over stepped commercial roofs, protruding roof-ridge bars, and shutters clipping residential eaves (`bSubA`/`bSubC`): anchored chimneys deep into solid roof centers (`CHIMNEY_MODELS`), omitted protruding `roofRidges`, and restricted balconies/shutters strictly to flat-walled townhouses (`bComA`, `bComD`).
  - **Measured metrics**:
    - 5-seed `4 m` empty-cell ratio (`computeBlockOccupancyGrid`): **`19.06%`, `18.11%`, `19.09%`, `19.14%`, `18.37%`** (down from **`64.12%–65.68%`** baseline; `<= 25%` target).
    - Pure `selectChunkVisibility`: **`0.0046 ms / frame`** (`< 0.1 ms` budget).
    - Live GPU texture VRAM audit (`getTextureAudit()`): `50` textures, max asset dimension **`1024 px`**, total **`114.51 MB`** (`< 150 MB`).
    - SwiftShader `844×390` render stats across all views (`<= 250` draws, `<= 250,000` tris): `waterfront` **`139 draws / 87,931 tris`** (down in tris vs `101 / 102,664` pre-rework), `inland-buildings` **`137 draws / 217,142 tris`**, `intersection-traffic` **`132 draws / 175,855 tris`**, `delivery-minimap` **`127 draws / 81,885 tris`**, `fish-market` **`138 draws / 87,807 tris`**, `town-square` **`103 draws / 162,516 tris`**, `courtyard-laundry` **`97 draws / 68,853 tris`**, `warehouse-landmark` **`56 draws / 56,212 tris`**, `inland-paving-street` **`131 draws / 197,313 tris`**.
    - Verified **`142/142`** `npm test`, `npm run validate`, `npm run build` + `stamp-sw.mjs`, `node scripts/capture-screens.mjs dist screens` (`0` page/console/network errors, offline SW reload), and visual inspection of `01`, `02`, `06`, `14`–`18`.
  - **3 Honest Visual Weaknesses**:
    1. Long side walls on `bComA`/`bComD` townhouses and the Warehouse hall remain broad plaster surfaces with sparse ground-floor shopfronts and simple geometric balconies/shutters without window mullions.
    2. Budgeted octahedron olive crowns and bushes show crisp faceted diamond silhouettes at close range (`15-town-square.png`), and distant backdrop town hills remain smooth untextured spheres.
    3. Asphalt repair patches and Town Square paving grids meet surrounding asphalt/sidewalks along straight geometric edges without beveled curb transitions, and small ground shrubs pop in/out at the `135 m` cull radius.

## Visual Polish Pass — Baseline (Pre-Change)
- **SwiftShader `844×390` Per-Tier Render Stats**:
  - `low`: `waterfront` `119 draws / 92,375 tris`, `inland-buildings` `108 draws / 138,093 tris`, `town-square` `67 draws / 108,081 tris`, `warehouse` `65 draws / 57,188 tris`.
  - `medium`: `waterfront` `138 draws / 99,611 tris`, `inland-buildings` `102 draws / 174,907 tris`, `town-square` `84 draws / 159,080 tris`, `warehouse` `65 draws / 58,274 tris`.
  - `high`: `waterfront` `140 draws / 142,726 tris`, `inland-buildings` `122 draws / 220,477 tris`, `town-square` `89 draws / 184,452 tris`, `warehouse` `66 draws / 60,726 tris`.
- **Textures & VRAM (`getTextureAudit`)**: `50` textures, max asset dimension `1024 px`, total GPU texture memory **`114.51 MB`**.
- **Pure Chunk & Layout Timing**: `generateDistrictLayout` `167.6 ms`, `assignDistrictToChunks` `3.6 ms`, `selectChunkVisibility` `0.0067 ms / frame` (`318` buildings, `21` chunks).

## Visual Polish Pass — Final Verification
- **Facades & Warehouse (`src/facade-rules.js`, `src/facade-atlas.js`, `src/facade-atlas-parts.js`, `src/district-facades.js`, `src/district-facade-meshes.js`, `src/landmarks.js`)**:
  - Enforced the `> 8 m` wall-face rule (`verifyBuildingFacadeCoverage`, zero blank long walls across 5 seeds): every long face receives window frames with painted louvered shutters & glazed mullions, downspouts with wall brackets, stone stringcourse ledges, AC units with louvre grates & shadow slats, iron-scrollwork balconies with terracotta pots, or shopfront plaques.
  - Upgraded the **Warehouse (`Skladište`)** landmark with ribbed steel bay door, clerestory vents, exterior pipework, stacked pallets/crates, and bold `"SKLADIŠTE"` dock signage (`landmarks.js`).
- **Procedural Multi-Card Foliage, Pop-In Fade & Backdrop Hills (`src/vegetation-specs.js`, `src/vegetation-atlas.js`, `src/popin-fade.js`, `src/culled-batch.js`, `src/backdrop-hills.js`, `src/district-details.js`)**:
  - Replaced faceted octahedron olives, shrubs, and bougainvilleas with `512×512` procedural leaf/blossom atlas cards + `alphaTest`, distance-graded olive crown LOD (`< 48 m` branch cards, `>= 48 m` impostor clusters), and `5 m` hysteresis scale-pop-in fade at cull boundaries.
  - Replaced smooth backdrop spheres with `buildBackdropHillsMesh` (`6` sunlit multi-ridge Adriatic limestone/maquis hills with procedural rock strata & elevation vertex shading, `<= 1` draw call).
- **Road Curbs, Bordered Paving, Multi-Plant Planters & Shadow Frustum (`src/road-curbs.js`, `src/district-ground-mesh.js`, `src/district-mesh-builders.js`, `src/shadow-decals.js`, `src/scene.js`)**:
  - Added beveled limestone sidewalk curbs and `1.5 m` rounded intersection corner fillets (`verifyCurbsClearOfRoads` passing cleanly across 5 seeds with zero `drivablePolys` overlap) plus feathered asphalt wear strips/cracks.
  - Bounded Town Squares & courtyard paving patches with mortared stone border curbs, upgraded street planters and pocket beds to multi-plant coastal soil troughs with rim shadow strips, and added baked ground contact decals + pergola dappled shade decals (`shadow-decals.js`) paired with a view-oriented directional sun shadow frustum (`+14 m` ahead of camera look vector in `src/scene.js`).
- **Camera Prop Clearance (`>= 0.6 m`) & Canopy Fade (`< 3 m` -> `35%`) (`src/camera-occlusion.js`, `src/camera.js`, `src/canopy-fade.js`, `src/district-props.js`, `src/landmark-data.js`, `src/district-layout.js`, `src/harbor.js`, `src/landmarks.js`)**:
  - Enforced `>= 0.6 m` minimum clearance (`keepPointOutsideProps`, `1,000` random samples verified in `tests/player.test.mjs`) against `camPropBoxes` (pergola canopies/posts, awnings, market stalls, benches, umbrellas) and `staticCircles`, plus smooth `0.35` (`35%`) alpha swap via pre-allocated pooled transparent fade meshes (`canopy-fade.js`, measured `0.354` live in `21-pergola-cam-fade.png`) so pergola beams never fill the screen or hide the player.
- **Before vs. After Metrics (SwiftShader `844×390` Software WebGL)**:
  | Metric | Pre-Polish Baseline | Post-Polish Verified | Budget / Target |
  | --- | --- | --- | --- |
  | `low` tier (Waterfront / Inland / Town Sq. / Warehouse) | `119/92k` · `108/138k` · `67/108k` · `65/57k` | `116/106,815` · `117/138,137` · `115/125,271` · `85/74,850` | `<= 250` draws · `<= 250k` tris |
  | `medium` tier (Waterfront / Inland / Town Sq. / Warehouse) | `138/99k` · `102/175k` · `84/159k` · `65/58k` | `156/188,816` · `138/175,750` · `126/184,242` · `111/153,894` | `<= 250` draws · `<= 250k` tris |
  | `high` tier (Waterfront / Inland / Town Sq. / Warehouse) | `140/143k` · `122/220k` · `89/184k` · `66/61k` | `161/196,886` · `139/178,888` · `130/187,808` · `113/157,676` | `<= 250` draws · `<= 250k` tris |
  | Busiest vista (`inland-buildings`, Medium) | `137 draws / 217,142 tris` | `151 draws / 242,810 tris` | `<= 250` draws · `<= 250k` tris |
  | Texture VRAM (`getTextureAudit`) | `50` tex, `1024 px` max, `114.51 MB` | `58` tex, `1024 px` max, **`124.93 MB`** | `<= 1024 px`, `< 150 MB` |
  | Pure `generateDistrictLayout` | `167.6 ms` | `195.18 ms` (`+16.5%`) | `<= +20%` |
  | Pure `assignDistrictToChunks` / `selectChunkVisibility` | `3.6 ms` / `0.0067 ms` | `0.38 ms` / `0.0065 ms` | `< 0.1 ms` visibility |
  | Unit & invariant test suite (`npm test`) | `142/142` | **`147/147` PASS** | All green |
  - Additional checks: `npm run validate` passing (all `src/*.js` `<= 400` lines), `npm run build` + `stamp-sw.mjs` passing, `node scripts/capture-screens.mjs dist screens` passing (`0` page/console/network errors, offline SW reload passing), and visual inspection of `01`, `02`, `14`, `15`, `17`–`24`.
- **3 Honest Remaining Weaknesses (Observed in Verified Screenshots)**:
  1. Waterfront palms and tall cypresses (`01-waterfront.png`, `02-inland-buildings.png`, `14-fish-market.png`) still use Kenney's faceted low-poly foliage models alongside the higher-detail multi-card olive canopies (`19-olive-closeup.png`).
  2. The Town Square limestone fountain (`15-town-square.png`, `20-plaza-planter-shadows.png`) shows smooth pale surfaces with lighter stone grain than the surrounding mortared plaza tiles, and distant hillside ridges (`23-backdrop-hills.png`) still reveal long linear crest segments on steep silhouettes.
  3. On commercial/suburban houses (`22-road-curb-fillet.png`, `24-townhouse-sidewall.png`), horizontal stone stringcourse ledges wrap cleanly at corners without carved stone quoins; furthermore, all browser numbers come from headless SwiftShader software rendering (`844×390`), so real-phone GPU FPS and physical display color calibration remain unverified in the sandbox.

## Part A & A2 — Visual Fixes & Baked Kit Opening Clearance (Verified)
- **Part A2 — Duplicate Window / Baked Opening Clearance (`src/kit-openings.js`, `src/facade-rules.js`, `src/district-facades.js`, `tests/facade-openings.test.mjs`, `sw.js`)**:
  - Measured exact baked windows, doors, shopfronts, ribbon glazing, dormers, and awnings across all 4 faces of all 7 Kenney building kits (`bSubA..D`, `bComA/D/F`) into pure `KIT_OPENINGS`.
  - **Failing-first baseline measurement (`tests/facade-openings.test.mjs`)**: **`20,779` total overlaps within `0.30 m` across 5 seeds** (`19730517: 4,124`, `101: 4,182`, `4242: 4,208`, `99991: 4,107`, `20261202: 4,158`).
  - Updated `district-facades.js` & `facade-rules.js` to enforce `0.30 m` clearance (`PLACE_CLEARANCE_M = 0.33 m`) against baked openings and placed awnings while factoring baked openings into `computeWallMaxBlankSpan`, reducing overlaps across all 5 seeds from **`20,779` -> `0`** while maintaining `balconies >= 60`, `shutters >= 120`, and `maxBlankSpan <= 8.0 m`.
- **Part A.1 — Pergola Camera Bayer Dither (`src/canopy-fade.js`, `src/district-details.js`, `src/camera-occlusion.js`)**:
  - Replaced `transparent: true` fade pools with opaque `4×4` Bayer screen-door `discard` shaders (`applyCameraDitherShader`) fading pergola vines/bougainvilleas/shrubs at `< 1.5 m` and pergola beams, instanced posts (`postBatch`), awnings, and olive crowns at `< 1.2 m`, plus `0.35` dithered canopy cutaway at `3.0 m` without any translucent pink screen veil.
- **Part A.2 — Single-Lane Asphalt Wear (`src/district-ground.js`, `src/district-ground-mesh.js`)**:
  - Clamped `roadWear` patches, wheel ruts, and tar cracks strictly within single lanes (`crossWidth <= 1.2 m`, `alpha <= 0.35`, `>= 0.35 m` centerline gap, `<= 3.55 m` curb margin), toned down `createFeatheredRoadWearTexture` max alpha to `0.33`, and removed `1.65` vertex-color over-brightening.
- **Part A.3 — Plaza Empty Rectangle Audit (`src/district-occupancy.js`, `tests/district-density.test.mjs`)**:
  - Exported `computeMaxEmptyPlazaRect` and verified across 5 seeds that no axis-aligned empty rectangle in any Town Square (`10 × 6 m` max) or interior block (`16 × 18 m` max) exceeds `24 × 24 m`.
- **Verification**: **`152/152`** `npm test` PASS and `npm run validate` PASS.

## Repeatable Daily Activities (Steps b–h)
- **Step (b) Daily Cycle & Anti-Clock-Cheat (`src/day-cycle.js`, `tests/day-cycle.test.mjs`, `docs/BALANCE.md`, `sw.js`)**:
  - Implemented pure UTC epoch day indexing (`Math.floor(epochMs / 86_400_000)`), deterministic daily seed mixing (`deriveDailySeed`), `0..50 ms` frame clamping, and the anti-clock-cheat guard (`maxAcceptedDay`, `lastDayChangePlayTimeMs` requiring `>= 20 min` active play time per day rollover).
  - Verified (`3/3` unit tests + `npm run validate`) deterministic seed parity, backward clock immunity, `+1 yr` & `10x` forward-skip rejection, and clean post-20-min unlock.
- **Step (c) Street Race & Rival AI (`src/race-ai.js`, `src/race-routes.js`, `src/street-race.js`, `src/vehicle-collision.js`, `tests/street-race.test.mjs`, `sw.js`)**:
  - Implemented daily deterministic road-graph circuit/sprint route generator (`900–1500 m`, `8–14` checkpoints strictly inside `drivablePolys`), `2` pooled rival racers (`90–98%` base speed ratio, `<= ±5%` rubber-band, corner deceleration, `3 s` non-teleporting stuck recovery, and `maxSpeedOverride` OBB collision support), `<= 3 Hz` countdown, `2000` c entry, `9000`/`4500`/`0` c payouts, once-per-day paid clear + free `bestTimeMs` replay, and DNF guards (`20 s` off-route, `8 s` stuck, `6 s` out-of-car).
  - Verified (`5/5` tests in `tests/street-race.test.mjs` across 100 daily seeds + `npm run validate`, all modules `< 400` lines).
- **Step (d) Daily Delivery Contracts (`src/delivery-contracts.js`, `tests/delivery-contracts.test.mjs`, `docs/BALANCE.md`, `sw.js`)**:
  - Implemented Fish Market 3-card daily seeded contracts (`300–900 m` across distinct destinations), `STANDARD`/`FRAGILE`/`RUSH`/`DISCREET` modifiers, integer payouts (`3000 + 8*d`, `1.00×–1.30×` risk scale, `10 min` `-10%` diminishing floor `50%`), once-per-day contract ID completion locks, and strict isolation from free-roam `delivery.js`.
  - Verified (`3/3` tests across 60 days + `npm run validate`, `382` lines `< 400`).
- **Step (e) Store Robbery State Machine (`src/store-robbery.js`, `tests/store-robbery.test.mjs`, `docs/BALANCE.md`, `sw.js`)**:
  - Placed `3` fixed sidewalk kiosk stores (`store_harbor`, `store_central`, `store_east`), verified zero collisions against buildings, roads, props, and safety zones across `5` seeds.
  - Implemented pure FSM (`IDLE -> THREATENING 1.5 s -> ROBBING 10 s` w/ `4 s` alarm `wanted >= 2`), proportional partial cash on early departure `> 8 m`, `0` c / `+1` star / ragdoll trigger on clerk shot, daily seeded `6000–14000` c takes, `15 min` per-store cooldown, `50%` same-store daily repeat, and `-15%` cross-store diminishing floor `40%`.
  - Verified (`4/4` tests + `npm run validate`, `346` lines `< 400`).
- **Step (f) Full Gameplay, HUD, Minimap, 3D Props, Clerks & Ragdoll Wiring (`src/activities-loop.js`, `src/activity-render.js`, `src/hud-activities.js`, `src/i18n-activities.js`, `src/minimap.js`, `src/combat.js`, `src/main.js`, `index.html`, `sw.js`)**:
  - Wired all three activities into the live loop with strict `isMissionOrCutsceneActive` priority blocking, ambient/mission traffic sharing, `>= 44 px` Fish Market contracts modal buttons, compact `60×60` activity/route minimap markers (`S`, `K`, `U` + cyan race path/goal + lime contract destination), pooled 3D race checkpoints / rival cars / kiosk stalls / aproned clerks (`applyHandsUpPose`), clerk bullet hit -> instant ragdoll + `+1` wanted star, and `window.__LUKA_VALA__` verification hooks.
  - Fixed a facade opening height quirk caught during screenshot inspection (`src/facade-rules.js`: enforced `y0 >= 0.72` for `window` placements so `bSubA` ground-floor sills no longer hide floor-level shuttered windows).
- **Step (g) Save Schema `v7` & Migrations (`src/save-activities.js`, `src/save.js`, `tests/save.test.mjs`, `sw.js`)**:
  - Upgraded save schema to `SAVE_VERSION = 7` with normalized `activities` state (`maxAcceptedDay`, `lastDayChangePlayTimeMs`, `racePaidDay`, `raceBestTimeMs`, `contractsDoneDay`, `contractsDoneIds`, `contractRecentAt`, `storeCooldowns`, `storeLastDay`, `storeRobCountToday`, `recentRobberyAt`).
  - Verified clean `v1..v6 -> v7` migrations, full export/import round-trips, and strict bounds rejection (`NaN`, negative ints, overlong ID lists, invalid timestamps).
- **Step (h) Final Economy Audit, Chaos Stress Test, Static Build & SwiftShader Verification (`tests/economy-stress.test.mjs`, `scripts/capture-activities.mjs`, `scripts/capture-screens.mjs`, `docs/BALANCE.md`, `docs/ARCHITECTURE.md`)**:
  - **Economy & Progression Audit (`tests/economy-stress.test.mjs`, `2/2` PASS)**:
    - Day-1 bonanza (Race 1st `+7,000 c` net + 3 Daily Contracts `+20,630 c` + Wave-1 Robberies `+26,700 c`): **`+54,330 c`**.
    - Steady-state Hour-2 activity-only ceiling: **`26,700 c/hr`** (race & contracts locked once/day = `0 c`).
    - Paced Mixed Hour-2 (activities + ~12 casual deliveries − 1 arrest/wasted fine): **`70,160 c/hr`** -> Hatchback (`90,000 c`) in `6.03 min` from `50,000 c` start (`18.49 min` from `0 c`); Sports GT Coupe (`450,000 c`) in `5.70 hr`.
  - **5-Minute (`18,000`-tick @ `1/60 s`) Mixed Chaos Stress Test**: **`1,011.3 ms`** total; `0` `NaN`s, `0` OOB positions, constant entity pools, clerk shot ragdoll verified (`hitClerkRagdoll === true`), `< 20 min` forward clock-skip blocked and `>= 20 min` day rollover unlocked.
  - **Headless Browser Verification (`dist/` via `scripts/capture-activities.mjs` — SwiftShader `844×390`, `dpr=1` software-rendered WebGL, `0` console/page/network errors)**:
    - `act-01-race-start`: `218` draws, `136,447` tris (`"KRENI!"`, 2 rivals, cyan checkpoint pillar, `Mjesto 3/3 · Točka 1/10`).
    - `act-02-contracts-board`: 3 cards (`STANDARDNO`, `DISKRETNO`, `LOMLJIVO`), `257×758` (`0` overflow), `215×44 px` `"Prihvati"` buttons.
    - `act-03-store-robbery`: `159` draws, `147,748` tris (Harbor `KIOSK`, aproned clerk hands up, `"Alarm aktiviran!"`, 2 wanted stars).
    - `act-04-pergola-close`: `129` draws, `156,380` tris (Bayer dither clears close pergola vines/posts with zero pink screen veil).
    - `act-05-market-townhouses`: `123` draws, `126,635` tris (clean `bSubA` facade after `y0 >= 0.72` fix, zero duplicate low windows).
    - Save `v7` export/reload and offline Service Worker reload both verified green; `npm test` **`169/169` PASS**, `npm run validate` PASS (all `src/*.js <= 399` lines).
- **3 Honest Remaining Weaknesses & Sandbox Limitations**:
  1. In `act-03-store-robbery.png`, `applyHandsUpPose` inside the compact kiosk counter puts the clerk's raised inner forearms close to his head/collar, and Kenney's player character still shows slight pale skin seams at elbow joints.
  2. In `act-04-pergola-close.png`, Bayer screen-door discard on pergola foliage `< 1.5 m` makes a few neighboring bougainvillea cards near the viewport border read slightly detached from outer rafters, and planter soil troughs appear dark between corner shrubs.
  3. Waterfront palms/cypresses (`act-01-race-start.png`) retain Kenney's faceted silhouettes next to multi-card olive canopies, and all performance metrics (`123–218` draws, `126k–156k` tris) come from headless SwiftShader software rendering (`844×390`, `dpr=1`), leaving real-phone GPU frame rates, touch driving/aiming feel, and long-session pacing unverified on physical hardware.
