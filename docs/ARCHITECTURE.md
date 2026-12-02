# Architecture — Luka Vala

## Core Stack & Module Constraints
- **Runtime**: Plain ES modules (`index.html` import map) + vendored `three@0.172.0` (`vendor/three/`), zero external URLs, zero runtime bundlers or physics engines.
- **Offline PWA**: Service worker (`sw.js`) precaches every runtime module, asset, and icon (`scripts/stamp-sw.mjs` stamps build cache version).
- **Module Size & Determinism**: Every `src/*.js` module stays strictly under `400` lines (`scripts/validate.mjs`). All pure simulation uses seeded Mulberry32 PRNG (`src/rng.js`, `SAVE_SEED = 19730517`) with zero `Math.random()` calls and zero per-frame allocations.
- **Economy**: Money is represented strictly in integer cents (`walletCents`).

## Layering (Pure Logic vs. WebGL Rendering)
1. **Pure Simulation (`src/*.js`, zero DOM/WebGL imports)**:
   - `rng.js`, `save-schema.js`: Deterministic Mulberry32 PRNG; pure v2 save schema, `v1 -> v2` migration, strict import validation, and `0..50 ms` clamped simulation play-time accumulator.
   - `physics.js`: Arcade car handling (`CAR_START`, `stepCarPhysics`, velocity/heading/steering).
   - `player.js`, `player-collision.js`: `ON_FOOT` / `ENTERING` / `DRIVING` / `EXITING` state machine, walkable ground height, building/prop/car colliders.
   - `traffic.js`, `traffic-mutex.js`, `pedestrian-graph.js`, `pedestrians.js`, `interactions.js`: Pooled agent planners, FIFO intersection mutex (<=1 car inside with timeout guard), sidewalk polygon & crosswalk-only pedestrian walking, streaming windows, LOD scheduling, 2D-oriented vehicle/pedestrian bumps & separation.
   - `wanted.js`, `crimes.js`, `police.js`, `police-units.js`: 1–3 star wanted FSM, line-of-sight crime witness checks, pooled cruisers clamped to `drivablePolys` with graph waypoint routing & officers with building-avoidance steering.
   - `delivery.js`: Pure delivery FSM, Dijkstra `300–600 m` district road route selection, timer/payout/diminishing-return calculation.
   - `road-graph.js`, `road-routing.js`: Deterministic 640×420 m coastal street grid (`x ∈ {0, 195, 390}`, `z ∈ {-310, -200, 0, 200, 310}` -> 15 nodes >= deg 2, 44 directed lane edges), `drivablePolys`, `walkablePolys`, crosswalks, 12 city blocks, graph spawns, and Dijkstra `findShortestPath`.
   - `district-layout.js`, `world-chunks.js`: Pure seeded generator filling all 12 city blocks with >=3 building models, 2–4 floor heights, 4 palettes, per-edge `modelKey`+`pal` alternation (zero identical neighbors), palms, planters, cypresses, streetlights, bollards, and matching building AABB & circle colliders with zero road/building overlaps; `world-chunks.js` partitions all buildings/props into unique 128 m spatial chunks with deterministic <= 220 m frustum culling and 120 m LOD switching.
2. **Rendering & Audio-Visual Rigging**:
   - `scene.js`: Renderer (`ACESFilmicToneMapping`, `PCFSoftShadowMap`, `RoomEnvironment`), golden-hour & night lighting presets, dynamic resolution scaler, `afterDraw`.
   - `road-geometry.js`, `district-buildings.js`, `harbor.js`, `textures.js`, `water.js`: Merged road/sidewalk/crosswalk meshes, 128 m chunk-owned instanced building/prop batches with merged stone base plinth strips (`<= 120 m`, 0 extra draws) and merged low-detail meshes (`120–220 m`), and extended 640 m golden-hour Adriatic sea & seawall.
   - `car-rig.js`, `player-rig.js`, `agent-pools.js`, `police-pools.js`, `delivery-markers.js`: Pooled glTF car/character/police rigs with pre-baked palette variants, headlights, brake taillights, siren bars, patrol caps (`capGroup` oval-fitted onto `Head` bone), and beacon pillars.
   - `camera.js`: Static-only raycast pullback (`buildingBoxes`, `staticCircles`) across full 640×420 m district (`buildingWallMaxX = 420`) + vehicle-avoidance lift (`vehicleLift`) with >= 4.0 m driving / >= 3.0 m on-foot minimums.
3. **HUD, Persistence & Input (`touch-controls.js`, `hud-wanted.js`, `hud-delivery.js`, `hud-minimap.js`, `hud-settings.js`, `save-storage.js`, `i18n.js`, `main.js`)**:
   - Croatian (`hr`) default + English (`en`) dictionary (`src/i18n.js`).
   - Top-left speed, `96×96` rounded 2D minimap, & delivery HUD; top-center wanted stars, wallet & non-blocking storage warning; bottom touch controls (`>= 44×44 px`); pause modal with settings subview (language, sound OFF default, export/import JSON with schema validation, inline reset confirm); `?debug` telemetry overlay (`fps`, `draws`, `tris`).
