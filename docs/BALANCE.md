# Economy, Vehicles & Delivery Balance — Luka Vala

All monetary values in code, saves, and HUD formatting are stored as **integer cents** (`100` cents = `1,00 €`).

## 1. Wallet & Law Enforcement Fines (`src/wanted.js`)

| Item | Integer Cents | Display (`hr`) | Notes |
| --- | ---: | ---: | --- |
| Starting Wallet | `50000` | `500,00 €` | Clamped `>= 0` on every deduction |
| Wanted Level 1 Fine | `5000` | `50,00 €` | 1-star arrest (car ram / pedestrian hit / speeding) |
| Wanted Level 2 Fine | `10000` | `100,00 €` | 2-star arrest (repeat crime / cruiser crash) |
| Wanted Level 3 Fine | `20000` | `200,00 €` | 3-star arrest (escalated pursuit) |

## 2. Vehicle Catalog, Handling & Sizes (`src/vehicles.js`)

All 5 drivable vehicles share the same custom arcade physics model (`stepCarPhysics` in `src/physics.js`) with distinct tuned parameters, GLB silhouettes (`<= 2,088` triangles each), 3 paint colors per model, and `massFactor` momentum transfer for bumps:

| ID | GLB Model | Price (`c`) | Display (`hr`) | Top Speed | Accel / Brake (`m/s²`) | Max Steer / Grip | Box `halfW × halfL` | `massFactor` | Role & Feel |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `starter` | `sedan-sports.glb` | `0` | Owned | `96 km/h` (`26.8`) | `15.5 / 26.0` | `0.46 / 1.00` | `0.96 × 1.88` | `1.00` | Balanced baseline coastal coupe; always owned |
| `hatchback` | `hatchback-sports.glb` | `90000` | `900,00 €` | `130 km/h` (`36.11`) | `17.2 / 28.5` | `0.50 / 1.12` | `0.90 × 1.92` | `0.82` | Nimble narrow compact; sharpest turn-in, lighter in bumps |
| `sedan` | `sedan.glb` | `180000` | `1800,00 €` | `150 km/h` (`41.67`) | `18.8 / 27.5` | `0.45 / 1.04` | `1.11 × 1.92` | `1.08` | Composed highway cruiser; strong straight-line pull |
| `van` | `van.glb` | `260000` | `2600,00 €` | `110 km/h` (`30.56`) | `12.8 / 21.5` | `0.39 / 0.84` | `1.20 × 2.20` | `1.55` | Heavy hauler; slower cornering, high momentum retention in bumps |
| `sports` | `sports-coupe` *(closed GT)* | `450000` | `4500,00 €` | `190 km/h` (`52.78`) | `24.5 / 35.0` | `0.48 / 1.26` | `0.92 × 1.95` | `0.94` | Endgame apex GT coupe (closed roof, windows, covered wheels, `<= 5,000` tris); fastest launch, braking, and grip |

## 3. Delivery Run Parameters (`src/delivery.js`)

- **Pickup Trigger**: `(-2.15, 78.0)`, radius `3.4 m`, max entry speed `< 15 km/h` (`4.17 m/s`). Walking into it on foot starts `GOTO_PICKUP` (`"Sjedi u auto"` / `"Get in the car"`).
- **Route Distance**: Seeded deterministic Dijkstra shortest road path across the 640×420 m district grid (`300–600 m`), dispatching north (`-Z`) or south (`+Z`) from pickup (`n_0_2` / `n_0_3`) across waterfront, inland avenues, and cross streets.
- **Time Limit Formula**: `timeLimitSec = 40 + 0.12 * distanceMeters` (`76 s` at `300 m`, `94 s` at `450 m`, `112 s` at `600 m`).
- **Timers**: Stepped strictly with clamped simulation delta (`0 <= dt <= 0.05 s`), immune to device clock jumps.
- **Cooldown**: `20.0 s` (`COOLDOWN`) after `COMPLETED` or `FAILED` before the yellow pickup pillar reactivates.

## 4. Payout Formula & Diminishing Returns

1. **Base Payout**: `baseCents = 3000 + floor(8 * distanceMeters)` (`5400` c at `300 m`, `6600` c at `450 m`, `7800` c at `600 m`).
2. **Bonuses**: Clean Run `+20%` (never `WANTED`/`SEARCHING`) + Speed Bonus `+15%` (`> 30%` time left).
3. **Diminishing Returns** (`600 s` simulation window):
   `multiplierPct = max(50, 100 - 10 * recentCompletionsIn600s)` (`100% -> 90% -> 80% -> 70% -> 60% -> 50%` floor).

### Representative Payout Table (450 m Average Route, Base = 6600 c)

| Recent Runs in 10 min | Multiplier | Base Only (`c`) | Clean `+20%` (`c`) | Clean + Speed `+35%` (`c`) |
| ---: | ---: | ---: | ---: | ---: |
| `0` (1st run) | `100%` | `6600` (`66,00 €`) | `7920` (`79,20 €`) | `8910` (`89,10 €`) |
| `1` (2nd run) | `90%` | `5940` (`59,40 €`) | `7128` (`71,28 €`) | `8019` (`80,19 €`) |
| `2` (3rd run) | `80%` | `5280` (`52,80 €`) | `6336` (`63,36 €`) | `7128` (`71,28 €`) |
| `3` (4th run) | `70%` | `4620` (`46,20 €`) | `5544` (`55,44 €`) | `6237` (`62,37 €`) |
| `4` (5th run) | `60%` | `3960` (`39,60 €`) | `4752` (`47,52 €`) | `5346` (`53,46 €`) |
| `5+` (6th+ floor) | `50%` | `3300` (`33,00 €`) | `3960` (`39,60 €`) | `4455` (`44,55 €`) |

## 5. Dealership Progression & Fine Sink Analysis

Typical clean deliveries pay ~`5000–8000` cents per run (`6600–8910` c full rate, tapering toward `4455` c at the `50%` continuous-grind floor).

| Vehicle | Price (`c`) | Deficit from Start (`50000` c) | Runs Needed from Start (Clean+Speed, Sprint / Paced) | Runs Needed from `0` c (Clean+Speed, Sprint / Paced) |
| --- | ---: | ---: | --- | --- |
| `hatchback` | `90000` | `40000` | **6** sprint (`40095` c) / **5–6** paced | **17–18** sprint / **11–13** paced |
| `sedan` | `180000` | `130000` | **26–27** sprint / **15–20** paced | **38** sprint / **21–28** paced |
| `van` | `260000` | `210000` | **45** sprint / **24–33** paced | **56** sprint / **30–40** paced |
| `sports` | `450000` | `400000` | **87** sprint / **45–60** paced | **98** sprint / **51–68** paced |

- **Police Fine Sink Check (`5000` / `10000` / `20000` c)**:
  - Level 1 (`5000` c = 1 run) nudges careless drivers (~12.5% of the Hatchback deficit) without stalling unlocks.
  - Level 2 (`10000` c = ~1.5–2 runs) and Level 3 (`20000` c = ~3–4 runs) wipe out roughly 2–4 clean deliveries of savings—punishing reckless high-speed crashes near cruisers as a genuine economic sink while never locking progression (`walletCents` clamps at `0` and the starter car always remains free and owned in the garage).

## 6. First Combat Balance (`src/combat.js`, `src/police-combat.js`, `src/hit-detection.js`)

### Player Vitals & Recovery
- **Health**: `100` max HP (`1 HP/s` regeneration starting after `8.0 s` without taking damage; resets to `100` on respawn).
- **Armor**: `0–50` cap (absorbs `50%` of incoming damage first; no armor pickup source yet, system active and verified).
- **Damage Feedback**: Red screen flash capped at `<= 3/s` (`0.333 s` min interval); directional edge hit arc pool (`6` slots, `0.6 s` fade).
- **Wasted Respawn**: Reaching `0 HP` fades screen (`2.2 s`), shows `"Poražen!"` / `"Wasted!"`, charges `10000` c (`100,00 €`, or remaining wallet, clamped `>= 0`), clears wanted level and police units, respawns safely on foot, and **preserves weapons & ammo**.

### Weapons Data Table (`WEAPON_CATALOG`)

| Weapon | Original Name | Damage (`Body / Head ×2`) | Fire Rate | Raw DPS | Mag / Reload | Base Spread (`+Shot`, Max) | Range (`m`) | Start / Max Reserve | Mag Refill Cost (`c`) |
| --- | --- | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: |
| `pistol` | **Vala 9** | `18 / 36` | `3.3 /s` | `59.4` | `12` / `1.4 s` | `1.0°` (`+0.6°`, `5.5°`) | `60 m` | `60 / 120` | `500` (`5,00 €`) |
| `smg` | **Bura M2** | `9 / 18` | `11.0 /s` | `99.0` | `30` / `1.9 s` | `2.0°` (`+0.5°`, `8.5°`) | `45 m` | `120 / 240` | `900` (`9,00 €`) |

- **Role Differentiation**:
  - **Vala 9 (`pistol`)**: Accurate mid-range sidearm (`60 m`, tight `1.0°` base cone). One headshot (`36` dmg) or two body shots down a `36 HP` pedestrian; three body shots down a `54 HP` police officer. Lowest cost per round (`41.7 c/round` vs SMG `30.0 c/round`, smaller `500 c` mag outlay).
  - **Bura M2 (`smg`)**: Close-quarters automatic suppressor (`99.0` raw DPS, `+67%` over pistol) tuned down at range (`45 m`, `2.0°` base spread growing to `8.5°`) so sustained fire sprays without careful bursting.

### NPC Health, Crimes & Police Shootback
- **Pedestrians**: `36 HP`. Any non-lethal hit triggers `FLINCH -> FLEE`; `0 HP` transitions to `DOWNED` (`6.0 s` ground pose fading in final `1.0 s`, then recycled to pool, zero blood/gore). Shooting a pedestrian witnessed within `25 m` with LoS raises **1 star**.
- **Police Officers**: `54 HP` (`6.0 s` `DOWNED` pose/fade/recycle on `0 HP`). Shooting at or hitting police raises **2 stars** immediately (capped at `3`).
- **Police Shootback** (`wanted.level >= 2`, player on foot): Cruisers never fire; up to `3` active on-foot officers with LoS and range `<= 35 m` fire every `1.2 s` at `6°` spread for `6` damage (`5.0` raw DPS per officer, `15.0` peak DPS across 3 officers). Without armor or cover, an unarmored player exposed to 3 firing officers is downed in `~6.7 s`, rewarding break-of-sight or picking off officers cleanly.
- **Ammo Economy Sink**: Full refill from `0` to cap costs `5000` c (`10` pistol mags) + `7200` c (`8` SMG mags), while routine combat top-ups (`1–2` mags = `500–1400` c) consume ~`10–25%` of a single clean delivery run, and getting wasted (`10000` c) matches a 2-star arrest penalty.

## 7. Story Missions Economy & Combat (`src/mission-definitions.js`, `src/missions.js`, `src/mission-actors.js`)

Story missions serve as the primary progression income above free-roam deliveries (`5000–8000` c/run), ensuring players recover cleanly from law fines toward dealership vehicles:

| Mission ID | Title (`hr` / `en`) | First-Clear Reward (`c`) | Display (`hr`) | Replay Reward | Mission Vehicle |
| --- | --- | ---: | ---: | ---: | --- |
| `mission_1` | `Prva pošiljka` / `First Shipment` | `25000` | `250,00 €` | `0` c | `sedan` (patrol cruiser active) |
| `mission_2` | `Dug za sidro` / `Anchor Debt` | `45000` | `450,00 €` | `0` c | `hatchback` (2-star escape) |

- **Payout & Delivery Isolation**: Total first-clear story income across Missions 1 & 2 is `70000` c (`700,00 €`), paying strictly on first completion (`completedIds`). Replays remain playable for `0` c and story completions never modify `delivery.completedSimTimes` (delivery diminishing returns stay isolated).
- **Checkpoint Retry & Fine Persistence**: Leaving the active mission vehicle beyond `80.0 m` for `20.0 s` triggers `vehicle_abandoned` failure. Selecting `"Pokušaj ponovo"` restores the player pose, mission vehicle pose, checkpoint step index, respawns step enemies, and resets `wanted` to `0`, while **never refunding** `wasted` (`10000` c) or `busted` (`5000` / `10000` / `20000` c) wallet deductions.
- **Mission 2 Ambushers (`HOSTILE_COMBAT_CONFIG`)**: `3` pooled enforcers (`54 HP` each, `6.0 s` downed fade), `4` damage per shot every `1.5 s` (`2.67` raw DPS per shooter), `6.5°` spread, `35.0 m` LoS range, `10.5 m` standoff distance, capped at `maxFiringAtOnce = 2` (`5.33` peak combined DPS)—threatening enough to force cover/movement without overwhelming players faster than regular 3-officer police shootback.

