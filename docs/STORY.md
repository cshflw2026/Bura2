# Story Bible — Luka Vala: Sidrište

> **Originality & Place-Name Check**: **Sidrište** (Croatian nautical noun meaning *"anchorage"*) is used strictly as an original fictional harbor city / district setting within the existing game world (*Luka Vala*). Confirmed not to be a real Croatian municipality, town, or settlement.

## Setting & Tone
- **Setting**: **Sidrište**, a sun-soaked, sun-bleached Adriatic harbor city where limestone facades, tourist promenades, and espresso terraces hide dockside extortion, fixed patrol routes, and unpaid favors.
- **Tone**: Adults-only crime dramedy with dry coastal humor, terse dialogue, stylized action/combat, and **zero gore**.
- **Localization Rule**: All player-facing strings, titles, objectives, HUD prompts, and subtitles live in `src/i18n.js` in both Croatian (`hr`, default) and English (`en`).

---

## Cast (Original Characters)

| Name | Role | Profile | Subtitle Color |
| --- | --- | --- | --- |
| **Dino Matić** | Protagonist (Player) | Quiet, broke, reliable behind the wheel, owes Mara an old favor. | `#e8eef5` |
| **Mara Vuković** | Fish-market boss & mission giver | Runs a waterfront fish-market front for discreet jobs. Sharp, tired, fair, and allergic to excuses. | `#5fd3bc` |
| **Toni "Kišobran" Barić** | Wheelman & contact | Dino's talkative friend who always knows which patrol car is taking an espresso break. Comic relief, fiercely loyal. | `#f4b942` |
| **Viktor Brajković** ("Gospodin Sidro") | Harbor kingpin | Owns the commercial docks and half the city's debts. Always smiling, quietly ruthless. | `#ff7a70` |
| **Kapetan Roko Lončar** | Corrupt police captain | Keeps Sidrište's patrol logs clean whenever Viktor's envelopes arrive on time. | `#6aa6ff` |

---

## Six-Mission Story Arc

> **Implementation Scope**: Only **Missions 1 & 2** are implemented in code and playable end-to-end. Missions **3–5** are narrative outlines only, and Mission **6** is **DESIGN ONLY** (set on an unbuilt offshore island).

### 1. *Prva pošiljka* (First Shipment) — **[IMPLEMENTED]**
- **Giver**: Mara Vuković (`(-6.8, 36.0)` waterfront promenade)
- **Reward**: `25000` cents (`250,00 €`, paid once on first completion)
- **Summary**: Mara pulls Dino aside at the fish market to move a sealed, suspiciously heavy crate in a borrowed sedan to a warehouse across town (`>= 350 m` by road), while a coastal patrol cruiser sweeps the route and Toni chimes in over the radio with dry advice about keeping clean.
- **Mechanics**: `3`-shot intro & outro cutscenes (establishing dolly, over-the-shoulder, and close-up framing with animated cast acting), `GET_IN_VEHICLE` (mission sedan), `GOTO` crate pickup, `DRIVE_TO` inland warehouse with active patrol witness check + `SPEAK` radio subtitles.

### 2. *Dug za sidro* (Anchor Debt) — **[IMPLEMENTED]**
- **Giver**: Mara Vuković
- **Reward**: `45000` cents (`450,00 €`, paid once on first completion)
- **Summary**: Mara sends Dino north to waterfront café **Kafić Sidro** (set with outdoor tables, chairs, parasols, harbor crates, and a localized signboard) to collect an overdue harbor fee from the owner. Instead of cash, three of Viktor Brajković's enforcers step out to make an example of Dino. Dino fights through the ambush (`<= 2` wanted stars max), grabs the getaway car, shakes the 2-star patrol response, and drops the recovered ledger off at Mara's inland lockup.
- **Mechanics**: `3`-shot intro cutscene, on-foot or driven `GOTO` north café (no vehicle-abandon penalty), Checkpoint 1, `3`-shot confrontation `CUTSCENE`, `ELIMINATE` 3 armed ambushers (`1` star witnessed max), Checkpoint 2, `GET_IN_VEHICLE` getaway car, `LOSE_WANTED` (`<= 2` stars), Checkpoint 3, `DRIVE_TO` drop-off, `3`-shot outro cutscene.

### 3. *Kamion s ribom* (Fish Truck) — *[OUTLINE ONLY]*
- **Summary**: Viktor tries to hijack Mara's morning cold-storage delivery. Dino drives interference and blocks pursuing sedans through the inland avenues until the truck reaches the harbor pier intact.

### 4. *Kapetanov sef* (Captain's Safe) — *[OUTLINE ONLY]*
- **Summary**: To stop Viktor from burying Mara's dock lease, Dino infiltrates the district behind Kapetan Roko Lončar's precinct annex, lifts the harbor ledger while dodging heightened patrols, and slips away before lockdown.

### 5. *Sajam* (The Fair) — *[OUTLINE ONLY]*
- **Summary**: A waterfront festival cash handover turns into a chaotic multi-front ambush orchestrated by Viktor's crew. Dino and Toni improvise an escape through crowded side streets and draw the heat away from Mara's stall.

### 6. *Svjetionik* (Lighthouse) — *[DESIGN ONLY — ISLAND NOT BUILT YET]*
- **Summary**: With Lončar exposed, Viktor retreats by boat to an abandoned offshore lighthouse outside Sidrište harbor. Dino crosses the bay for a final confrontation on the rocks to settle the debt permanently. *(Requires future offshore island terrain & boat traversal; do not implement yet.)*
