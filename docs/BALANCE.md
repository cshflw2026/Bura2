# Economy & Delivery Balance — Luka Vala

All monetary values in code and HUD formatting are stored as **integer cents** (`100` cents = `1,00 €`).

## 1. Wallet & Law Enforcement Fines (`src/wanted.js`)

| Item | Integer Cents | Display (`hr`) | Notes |
| --- | ---: | ---: | --- |
| Starting Wallet | `50000` | `500,00 €` | Clamped `>= 0` on every deduction |
| Wanted Level 1 Fine | `5000` | `50,00 €` | 1-star arrest (car ram / pedestrian hit / speeding) |
| Wanted Level 2 Fine | `10000` | `100,00 €` | 2-star arrest (repeat crime / cruiser crash) |
| Wanted Level 3 Fine | `20000` | `200,00 €` | 3-star arrest (escalated pursuit) |

## 2. Delivery Run Parameters (`src/delivery.js`)

- **Pickup Trigger**: `(-2.15, 78.0)`, radius `3.4 m`, max entry speed `< 15 km/h` (`4.17 m/s`). Walking into it on foot starts `GOTO_PICKUP` (`"Sjedi u auto"` / `"Get in the car"`).
- **Route Distance**: Seeded deterministic Dijkstra shortest road path across the 640×420 m district grid (`300–600 m`), dispatching north (`-Z`) or south (`+Z`) from pickup (`n_0_2` / `n_0_3`) across waterfront, inland avenues, and cross streets.
  - *District waypoint flow*: Intermediate intersection waypoints (`radius = 7.5 m`) advance smoothly at normal driving speed so the HUD arrow and 2D minimap guide turn-by-turn without forced braking at intersections; only pickup and the final curbside drop-off (`radius = 4.2 m`) require slowing below `15 km/h`.
- **Time Limit Formula**:
  $$\text{timeLimitSec} = 40 + 0.12 \times \text{distanceMeters}$$
  - At `300 m`: `76.0 s`
  - At `450 m`: `94.0 s`
  - At `600 m`: `112.0 s`
  - *Reasoning*: Walking from spawn/pickup into the parked car takes ~5–7 s; driving at moderate coastal speed (`50–65 km/h`, `14–18 m/s`) through 1–3 district turns takes ~26–44 s. This gives casual players comfortable completion (`~50–60%` clock left) while keeping the `> 30%` speed bonus meaningfully earned if they avoid heavy crashes or police pins.
- **Timers**: Stepped strictly with clamped simulation delta (`0 <= dt <= 0.05 s`), completely immune to system clock jumps.
- **Failure Conditions**: Timer reaches `0 s` OR wanted state becomes `BUSTED`. Getting `WANTED` / `SEARCHING` never cancels an active run; it only forfeits the clean bonus. Failure pays `0` cents and charges nothing.
- **Cooldown**: `20.0 s` (`COOLDOWN`) after `COMPLETED` or `FAILED` before the yellow pickup pillar reactivates.

## 3. Payout Formula & Diminishing Returns

1. **Base Payout**:
   $$\text{baseCents} = 3000 + \lfloor 8 \times \text{distanceMeters} \rfloor$$
   - `300 m` -> `5400` c (`54,00 €`)
   - `450 m` -> `6600` c (`66,00 €`)
   - `600 m` -> `7800` c (`78,00 €`)
2. **Bonuses** (calculated on `baseCents`, integer `Math.floor`):
   - **Clean Run (`+20%`)**: `+Math.floor(baseCents * 0.20)` if never `WANTED` or `SEARCHING` during the run.
   - **Speed Bonus (`+15%`)**: `+Math.floor(baseCents * 0.15)` if `timeLeftSec / timeLimitSec > 0.30`.
   - `grossCents = baseCents + cleanBonusCents + speedBonusCents`.
3. **Diminishing Returns** (within `600 s` / `10 min` of accumulated simulation play time):
   $$\text{multiplierPct} = \max(50, 100 - 10 \times \text{recentCompletionsIn600s})$$
   - 1st run (`100%`), 2nd (`90%`), 3rd (`80%`), 4th (`70%`), 5th (`60%`), 6th+ (`50%` floor).
   - `totalCents = Math.floor((grossCents * multiplierPct) / 100)`.

### Representative Payout Table (450 m Average Route, Base = 6600 c)

| Recent Runs in 10 min | Multiplier | Base Only (`c`) | Clean `+20%` (`c`) | Clean + Speed `+35%` (`c`) |
| ---: | ---: | ---: | ---: | ---: |
| `0` (1st run) | `100%` | `6600` (`66,00 €`) | `7920` (`79,20 €`) | `8910` (`89,10 €`) |
| `1` (2nd run) | `90%` | `5940` (`59,40 €`) | `7128` (`71,28 €`) | `8019` (`80,19 €`) |
| `2` (3rd run) | `80%` | `5280` (`52,80 €`) | `6336` (`63,36 €`) | `7128` (`71,28 €`) |
| `3` (4th run) | `70%` | `4620` (`46,20 €`) | `5544` (`55,44 €`) | `6237` (`62,37 €`) |
| `4` (5th run) | `60%` | `3960` (`39,60 €`) | `4752` (`47,52 €`) | `5346` (`53,46 €`) |
| `5+` (6th+ floor) | `50%` | `3300` (`33,00 €`) | `3960` (`39,60 €`) | `4455` (`44,55 €`) |

## 4. Runs Needed to Cover Police Fines

- **Level-1 Fine (`5000` cents / `50,00 €`)**:
  - **1 run** in almost all conditions: even the minimum `300 m` base payout with zero bonuses (`5400` c) already exceeds `5000` c (`+400` c surplus). Even at the `50%` diminishing floor, `2` short runs (`>= 5400` c) cover it.
- **Level-3 Fine (`20000` cents / `200,00 €`)**:
  - **Clean + Speed runs** (`450 m` avg, within 10 min): `8910 + 8019 + 7128 = 24057` c -> **3 runs**. (Even on minimum `300 m` clean+speed runs: `7290 + 6561 + 5832 = 19683` c, **3–4 runs** depending on rolled distance.)
  - **No-bonus runs** (`450 m` avg, getting chased/slow within 10 min): `6600 + 5940 + 5280 + 4620 = 22440` c -> **4 runs** (up to **5 runs** if rolling consecutive minimum `300 m` distances).
