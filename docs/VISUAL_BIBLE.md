# Visual Bible — Luka Vala: Sidrište

Locked visual identity, proportions, palette, lighting, and rendering budgets for the Adriatic coastal district (`640 m × 420 m`).

## 1. Color Palette
- **Honey Limestone & Plastered Facades** (`src/harbor.js`):
  - Base wall tint: `[246, 224, 178]` (`#f6e0b2`) with `4` warm stone/plaster variants (`#fff5e3`, `#f0dbbf`, `#fffffa`, `#e6ccad`).
  - Ground-floor plinth strip: pale ivory limestone (`L ~ 88%`, `>= 40%` lightness contrast over lower facade).
- **Terracotta Roofs & Trim**:
  - Primary roof tones: `[200, 84, 48]` (`#c85430`) and variants (`#c45030`, `#b04426`, `#d05c36`, `#a43e22`).
  - Faded mortar / stone curb / bollards: `#d8cdb8`, sidewalk pavers `#c8bfa8`..`#b6ab96`, courtyard plaster `#e4d1b0`.
- **Painted Wooden Shutters & Coastal Accents (3 Coastal Colors)**:
  - Adriatic Blue: `#2d5b7a` (shutters, café parasols `#226a9c`, market awnings `#24638c`)
  - Olive Green: `#536b47` (shutters, planters, awning trim `#577246`)
  - Faded Walnut: `#6b4931` (shutters, pergolas, doors, harbor crates `#9b6b43`)
- **Bougainvillea & Vegetation**:
  -Bougainvillea blossoms: sun-washed magenta-crimson `#b93b6b` / `#cf4e7e`
  - Olive foliage: silvery-sage green `#667a56`
  - Mediterranean shrubs: `#456639`
  - Cypresses: `#2e5332` (existing), Palms: `#4b7d3b` fronds on `#9b6e4a` trunks (existing).
- **Adriatic Sea (`src/water.js`, `src/scene.js`)**:
  - Golden Hour: deep `#064e63` to shallow `#1ac2b4`.
  - Night: deep `#041d2e` to shallow `#0c4b5c`.

## 2. Atmosphere & Lighting
- **Golden Hour Preset** (`GOLDEN_PRESET` in `src/scene.js`):
  - Sun direction `(-0.82, 0.2588, -0.51)` (~15° coastal afternoon elevation), color `#ffcf88`, intensity `2.75`, directional shadow target offset `+14 m` ahead of camera horizontal look vector + ground contact / pergola dappled shadow decals (`src/shadow-decals.js`).
  - Hemisphere sky `#8cc0ee`, warm ground bounce `#b98d5c`, intensity `0.95`.
  - Exponential distance fog (`FogExp2`): `#ebb686`, density `0.004`.
  - Sky dome & horizon hills: horizon `#f4b179` -> zenith `#3b71a8`, sun glow `#ffdfa8`, backed by `6` sculpted multi-ridge limestone/maquis backdrop hills (`src/backdrop-hills.js`).
  - Renderer: `ACESFilmicToneMapping` (exposure `1.06`), `PCFSoftShadowMap`, `RoomEnvironment` IBL (`0.55`).
- **Night Preset**: Unchanged (`sunIntensity 0.65`, fog `#142238`, point lights `26.0` on waterfront lamps, headlights `95.0`).

## 3. Scale & Proportions
- **Characters**: `0.47` scale `character-medium.glb` (~`1.77 m` tall, shoulder height `~1.38 m`).
- **Road Cross-Section & Curbs**: `7.0 m` two-lane carriageway (`±3.5 m` centerline), `1.0–4.0 m` raised sidewalks (`y = 0.12 m`) with beveled limestone curb strips (`0.22 m` wide, `1.5 m` rounded corner fillets) and feathered asphalt wear, `5.6 m` waterfront promenade (`x ∈ [-10.2, -4.6]`).
- **Buildings & Facades**: `2–4` stories (`8.6 m` to `17.2 m` height), commercial avenues slightly taller than inland residential courtyards. No building face `> 8 m` may be blank (`src/facade-rules.js`): populated with shuttered/mullioned windows, stone ledges, downspouts, AC units, balconies with planters, or shopfront plaques.
- **Props, Vegetation & Courtyards**:
  - Low courtyard limestone walls: `1.05–1.25 m` tall (keeps sightlines open); stone-bordered plaza/courtyard paving patches & multi-plant planters.
  - Procedural `512×512` alpha-tested branch/blossom cards (`src/vegetation-atlas.js`, `src/vegetation-specs.js`) for olive trees (`< 48 m` cards / `>= 48 m` impostors), shrubs, and pergola bougainvillea with `5 m` hysteresis pop-in fade.
  - Benches: `1.65 m × 0.56 m × 0.48 m` seat; Café / courtyard tables: `0.58 m` radius, `0.75 m` tall.
  - Laundry lines: `4.6–6.2 m` above ground spanning narrow inner block paths (`<= 14 m` span), `3–5` fabric panels per line.

## 4. Camera & Framing Rules
- **Gameplay Camera**: `FOV 60°` (`48°` aim), static wall + tall-prop cylinder collision pullback (`buildingBoxes`, `staticCircles`), `>= 0.6 m` clearance outside street/courtyard props (`pergolas`, `awnings`, `stalls`, `benches`, `umbrellas`) via `keepPointOutsideProps`, smooth `35%` opacity canopy fade within `3.0 m` (`stepPropCanopyOcclusion` + `canopy-fade.js`), vehicle occlusion fade (`40%` opacity `< 5 m`) + smooth lift (`never inside any vehicle box`), minimum distance `>= 3.0 m` on foot (`< 20%` character screen coverage), `>= 4.0 m` driving.
- **Cutscene Framing**: Minimum `3` shots per cutscene (`establishing`, `ots`, `closeup <= 3.5 m`), camera motion > `0.1 m`, non-remote speaker must appear inside frustum within `1.0 s` of speaking, remote speakers (`phone` / `radio`) display localized suffix and keep listener framed.

## 5. Technical Budgets (Strictly Enforced)
- **Scene Totals (busiest view)**: `<= 250` draw calls, `<= 250,000` triangles.
- **New Lived-In Props Overhead**: `<= 20` extra draw calls via instancing & chunk-level merging.
- **Colliders per 128 m Chunk**: `<= 150`.
- **Textures**: Max side `<= 1024 px`; total GPU texture memory `< 150 MB`.
- **Quality Tiers**: Low = `60%` prop density + shorter prop draw distance + static laundry; Medium = `80%`; High = `100%`.
