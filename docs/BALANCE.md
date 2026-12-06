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
- **Checkpoint Retry & Fine Persistence**: Vehicle abandonment (`> 60 m` warning for `40 s` or immediate fail at `> 150 m`) only applies during vehicle-required steps (`DRIVE_TO`, or `SPEAK` with active mission car); on-foot objectives (`GOTO` without `inVehicle`) never trigger `vehicle_abandoned`. Selecting `"Pokušaj ponovo"` restores player/vehicle checkpoint pose, step index, enemies, and resets `wanted = 0`, while **never refunding** `wasted` (`10000` c) or `busted` (`5000`/`10000`/`20000` c) deductions. Mission 2 ambush shots against marked hostiles raise at most `1` witnessed star and `LOSE_WANTED` caps mission escape heat at `<= 2` stars.
- **Mission 2 Ambushers (`HOSTILE_COMBAT_CONFIG`)**: `3` pooled enforcers (`54 HP` each, `6.0 s` downed fade), `4` damage per shot every `1.5 s` (`2.67` raw DPS per shooter), `6.5°` spread, `35.0 m` LoS range, `10.5 m` standoff distance, capped at `maxFiringAtOnce = 2` (`5.33` peak combined DPS)—threatening enough to force cover/movement without overwhelming players faster than regular 3-officer police shootback.

## 8. Police Escape, Sight Model, Speed Caps & Hideout (`src/wanted.js`, `src/police.js`, `src/police-units.js`, `src/locations.js`)

Rebalanced pursuit curves eliminate endless rubber-banding and allow clean escapes by breaking line of sight, outrunning patrol cruisers, leaving the search radius, or reaching the Garage hideout once police lose visual contact:

| Parameter | New Value | Previous | Reasoning |
| --- | ---: | ---: | --- |
| `WANTED -> SEARCHING` timer | `6.0 s` unseen & `> 40 m` | `15.0 s` & `60 m` | Reward turning corners/alley breaks before distant units silently re-spot the player |
| `SEARCHING` star clear (inside circle) | `6.0 s / star` (`18 s` at L3) | `10.0 s / star` | Keeps high-heat hide-outs tense without turning 3 stars into a multi-minute wait |
| `SEARCHING` star clear (outside circle) | `3.0 s / star` (`9 s` at L3) | `10.0 s / star` | Actively rewards leaving the last known perimeter unseen |
| Search circle radius (L1 / L2 / L3) | `90 m` / `130 m` / `170 m` | None | Clear minimap boundary around last known position (`SEARCHING` only) |
| Searching star blink rate | `1.6 Hz` (`<= 2 Hz`) | `1.6 Hz` | Readable search feedback without fast flicker |
| Spawn cadence in `WANTED` | `10 s` (L1), `8 s` (L2), `6 s` (L3) | Instant loop | Prevents instant replacement waves right after losing a tail; cruiser caps stay `1 / 2 / 3` |
| Spawn placement guard | `>= 80 m` & outside camera FOV | `44–62 m` | Eliminates pop-in inside viewport and ensures starter car has room to run |
| Spawn in `SEARCHING` | Disabled (`0` new units) | Active | New patrol waves stop dispatching once police lose contact |
| Unit sight model | Cruiser `60 m`, Officer `35 m`, `140°` FOV (`360°` `<= 8 m`) | `42 m` `360°` | Buildings occlude LoS; flanking behind patrol vision cones genuinely hides the player |
| Cruiser top speed (no rubber-band) | `0.85×` starter (`22.78 m/s`) L1–2, `0.90×` (`24.12 m/s`) L3 | `24.8 m/s` flat | Starter car (`26.8 m/s`) reliably outruns cruisers on open straights |
| Officer sprint speed cap | `0.90×` player sprint (`6.12 m/s`) | `4.35 m/s` | Officers pressure slow foot movement without matching full player sprint speed (`6.8 m/s`) |
| Lost-sight search & despawn | `8 s` unseen -> go to last known, wander up to `20 s` inside circle, despawn out of view `> 80 m` | Immediate endless chase | Units search the last known zone organically, then clear instead of teleporting onto player |
| Long-range chase give-up | `> 120 m` unseen for `8 s` | `> 150 m` | Distant cruisers disengage cleanly so straight-road escapes finish deterministically |
| Garage Hideout (`id: 'garage'`) | Enters marker (car or foot) in `SEARCHING` outside missions -> clears wanted + toast | Blocked whenever wanted | Risk/reward safe-house escape: requires breaking LoS first (`blocked` in `WANTED` and missions) |
| Simulation clock & anti-exploit | Clamped `dt <= 0.05 s`; standing in plain view never clears stars | Clamped `dt` | Immune to device clock changes; no timer progress while visible to police |

## 9. Character Animation Stride Calibration (`src/animation-speed.js`)

Measured directly from Kenney `walk.glb` (`1.0667 s` cycle, `0.7062 m` L+R foot stride at `0.47` rig scale) and `run.glb` (`0.6667 s` cycle, `1.5133 m` L+R foot stride at `0.47` scale):

| Parameter | Value | Notes |
| --- | ---: | --- |
| `clipWalkSpeed` | `0.662 m/s` | Baseline `Walk` clip speed (`timeScale = 1.0`) |
| `clipRunSpeed` | `2.270 m/s` | Baseline `Run` clip speed (`timeScale = 1.0`) |
| `idleThreshold` (`walk -> idle`) | `< 0.15 m/s` | Eliminates foot skating/walking-in-place when stopped or blocked |
| `walkThreshold` (`idle -> walk`) | `>= 0.30 m/s` | Hysteresis band `[0.15, 0.30)` prevents rapid pose flicker |
| `runEnterThreshold` (`walk -> run`) | `>= 3.00 m/s` | Switches to sprint stride cycle cleanly on flee/sprint/pursuit |
| `runExitThreshold` (`run -> walk`) | `< 2.60 m/s` | Hysteresis band `[2.60, 3.00)` prevents run/walk chatter |
| `minTimeScale` / `maxTimeScale` | `0.25×` / `3.25×` | Scales playback rate proportionally (`speed / clipStrideSpeed`) |
| Velocity source | Net post-collision ground displacement (`Δxz / dt`) | Applied across player, pedestrians, officers, and hostiles; world agent mixers freeze when `modalOpen \|\| inCutscene` |

## 10. Daily Cycle & Anti-Clock-Cheat (`src/day-cycle.js`)

- **UTC Epoch Day**: `dayIndex = Math.floor(epochMs / 86_400_000)` paired with deterministic daily seed derivation `deriveDailySeed(baseSeed, dayIndex, salt)`.
- **Clamped Play-Time Guard**: Only clamped simulation frames (`0 <= dt <= 50 ms`) accrue active `playTimeMs`.
- **No Clock-Skip Rewards**: Clock rewinding never lowers `maxAcceptedDay`, and advancing `currentDay > maxAcceptedDay` is accepted **only** when `playTimeMs - lastDayChangePlayTimeMs >= 20 min` (`1,200,000 ms`), updating `lastDayChangePlayTimeMs` on rollover so jumping the system clock forward repeatedly grants zero extra contracts or cooldown resets.

## 11. Daily Street Race (`src/street-race.js`, `src/race-routes.js`, `src/race-ai.js`)

- **Grid & Daily Route**: Waterfront starting grid at `(-2.15, -86.0)` with `8–14` road-graph checkpoints spanning `900–1500 m` (both closed loops and coastal/inland sprints), deterministically generated per `(baseSeed, dayIndex)` strictly inside `drivablePolys`.
- **Entry Fee & Payouts**:
  - **Entry Fee**: `2000` c (`20,00 €`), blocked during active story missions, deliveries, or wanted heat.
  - **1st Place**: `9000` c (`90,00 €`, net `+7000` c); **2nd Place**: `4500` c (`45,00 €`, net `+2500` c); **3rd / DNF**: `0` c (net `-2000` c).
  - **Once-Per-Day Paid Clear**: Earning 1st or 2nd sets `dailyPaidClearDay = currentDayIndex`; further same-day races cost `0` c entry and pay `0` c prize (practice / `bestTimeMs` leaderboard runs).
- **Rival AI**: `2` distinct pooled rivals running `90–98%` of player car's `maxForwardSpeed` (`<= ±5%` catch-up rubber-band, zero teleportation), corner speed braking, `drivablePolys` clamping, and `3.0 s` stuck recovery.
- **Countdown & DNF**: `3.0 s` countdown (`<= 3 Hz` display transitions), `20.0 s` off-route (`> 18 m` outside corridor) DNF, `8.0 s` stuck (`< 0.5 m/s`) DNF, `6.0 s` out-of-car DNF, and `20.0 s` post-race cooldown.

## 12. Daily Delivery Contracts (`src/delivery-contracts.js`)

- **Board & Daily Variants**: Fish Market Contract Board (`(-7.6, 46.2)`, promenade beside stalls) offers `3` deterministic daily contracts (`300–900 m` along `DEFAULT_ROAD_GRAPH`), each with a distinct destination node.
- **Risk Modifiers & Formula**:
  - Base `3000 + 8 * distanceMeters` scaled by risk (`STANDARD` `1.00×`, `FRAGILE` `1.20×` max `3` bumps, `DISCREET` `1.25×` zero wanted allowed, `RUSH` `1.30×` at `0.72×` time limit).
  - Applies `10 min` (`600 s`) simulation-time diminishing returns (`-10%` per completion in window down to `50%` floor), isolated from free-roam `src/delivery.js` history.
- **Once-Per-Day Lock**: Completing contract `id` locks that slot until the next accepted UTC day (`>= 20 min` play time); failed runs can be retried.

## 13. Store Robbery (`src/store-robbery.js`)

- **Locations (`3` Fixed Sidewalk Kiosks)**: Harbor Corner `(6.4, -18.0)`, Central Square Sidewalk `(189.2, 178.0)`, East Corner `(384.2, 178.0)` — all verified clear of buildings, props, roads, and mission/safety circles across `5` seeds.
- **FSM & Rules**:
  - `IDLE -> THREATENING`: on-foot weapon aim `<= 6.0 m` for `1.5 s`.
  - `THREATENING -> ROBBING`: `0..10.0 s` while `<= 8.0 m`; alarm triggers at `4.0 s` setting wanted `>= 2`.
  - **Early Exit**: leaving `> 8.0 m` (or entering car) before `10.0 s` awards proportional partial cash `floor(fullTake * progress)` and starts the `15 min` store cooldown.
  - **Clerk Shot**: shooting/hitting a clerk awards `0` c, raises `+1` star wanted, triggers clerk ragdoll, and puts the store on `15 min` cooldown.
  - **Payouts & Cooldowns**: Daily seeded per-store take `6000–14000` c; `15 min` (`900 s`) accumulated play-time cooldown per store; `2nd` robbery of same store same UTC day pays `50%`; cross-store `15 min` diminishing returns (`-15%` down to `40%` floor); blocked during active missions.

## 14. Combined Repeatable Economy Audit & Progression Pacing (`tests/economy-stress.test.mjs`)

Measured via deterministic physics bot driving `DEFAULT_ROAD_GRAPH` (`starter` car, `SAVE_SEED = 19730517`, UTC Day `20500`):

| Loop / Window | Measured Output (`c`) | Display (`hr`) | Notes |
| --- | ---: | ---: | --- |
| Daily Street Race (1st place net) | `+7000` | `+70,00 €` | `9000 - 2000` c once per UTC day (`0` c same-day replays) |
| 3 Daily Fish Market Contracts (sum) | `+20630` | `+206,30 €` | `10 min` `-10%` diminishing (`100%/90%/80%`), locked once/day |
| 3 Kiosk Store Robberies (Wave 1 sum) | `+26700` | `+267,00 €` | Cross-store `-15%` (`100%/85%/70%`) + `2+` star escape delays |
| **Combined New-Activity Day-1 Bonanza** | **`+54330`** | **`+543,30 €`** | First-hour daily cap across Race + Contracts + Wave-1 Robberies |
| **Steady-State Hour-2 New Activities** | **`+26700 / hr`** | **`+267,00 € / hr`** | Race/Contracts locked (`0` c); store repeats capped at `50%` / `15 min` |
| Paced Mixed Loop (Hour 2 + ~12 deliveries − 1 fine) | `+70160 / hr` | `+701,60 € / hr` | Includes urban driving returns & `-10000` c law/wasted sink |
| Greedy Free-Roam Sprint Cap (`delivery.js`, 22 fill runs) | `+164273` | `+1642,73 €` | Pure solo pickup loop at `50%` floor (`~4455` c/run, `~95 s` round-trip) |

- **Vehicle Progression Milestones**:
  - **Hatchback (`90000` c)**: Unlocked at **`6.03 min`** from the `50000` c starting wallet (or **`18.49 min`** starting from `0` c) via the Day-1 daily route.
  - **Sports GT Coupe (`450000` c)**: Reached in **`~5.70 hours`** of paced mixed steady-state play (`4–6 hr` target; pure zero-mistake delivery sprinting cuts this to `~2.3 hr`).

