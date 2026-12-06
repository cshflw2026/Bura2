import test from 'node:test';
import assert from 'node:assert/strict';

import { SAVE_SEED } from '../src/rng.js';
import { DEFAULT_ROAD_GRAPH, isPointInPolyList } from '../src/road-graph.js';
import { createWantedState, registerWitnessedCrime } from '../src/wanted.js';
import { createCarState } from '../src/physics.js';
import { getVehicleSpec } from '../src/vehicles.js';
import {
  RACE_STATES,
  STREET_RACE_CONFIG,
  generateDailyRaceRoute,
  createStreetRaceState,
  syncStreetRaceDay,
  canStartStreetRace,
  tryStartStreetRace,
  stepStreetRace,
} from '../src/street-race.js';
import { RACE_AI_CONFIG, stepRaceRivals } from '../src/race-ai.js';

test('street race route generator produces valid 900-1500m road routes across 100 daily seeds', () => {
  const seenDistances = new Set();
  for (let d = 0; d < 100; d++) {
    const r = generateDailyRaceRoute(SAVE_SEED, d, DEFAULT_ROAD_GRAPH);
    assert.ok(r.distanceMeters >= 900 && r.distanceMeters <= 1500, `Day ${d} distance ${r.distanceMeters}m out of [900,1500]`);
    assert.ok(r.checkpoints.length >= 8 && r.checkpoints.length <= 14, `Day ${d} checkpoints=${r.checkpoints.length} out of [8,14]`);
    assert.equal(r.allInsideRoad, true, `Day ${d} checkpoints must stay inside drivablePolys`);
    for (let i = 0; i < r.checkpoints.length; i++) {
      const cp = r.checkpoints[i];
      assert.equal(
        isPointInPolyList(cp.x, cp.z, DEFAULT_ROAD_GRAPH.drivablePolys, 0),
        true,
        `Day ${d} cp ${i} (${cp.x}, ${cp.z}) not in drivablePolys`
      );
    }
    const r2 = generateDailyRaceRoute(SAVE_SEED, d, DEFAULT_ROAD_GRAPH);
    assert.deepEqual(r.checkpoints, r2.checkpoints, 'Route must be deterministic for same day seed');
    seenDistances.add(`${r.playerStart.heading.toFixed(2)}:${r.distanceMeters}:${r.checkpoints.length}`);
  }
  assert.ok(seenDistances.size >= 8, `Expected diverse routes across 100 days, got ${seenDistances.size}`);
});

test('street race countdown ticks cleanly (<= 3 Hz updates) and starts racing', () => {
  const wanted = createWantedState(10000);
  const player = { mode: 'DRIVING', x: STREET_RACE_CONFIG.startZoneX, z: STREET_RACE_CONFIG.startZoneZ };
  const car = createCarState('starter');
  const race = createStreetRaceState(SAVE_SEED, 0, DEFAULT_ROAD_GRAPH);

  const res = tryStartStreetRace(race, player, car, wanted);
  assert.equal(res.ok, true);
  assert.equal(res.isReplay, false);
  assert.equal(race.status, RACE_STATES.COUNTDOWN);
  assert.equal(wanted.walletCents, 8000);

  let displayTransitions = 0;
  let prevDisp = race.countdownDisplay;
  for (let i = 0; i < 65; i++) {
    stepStreetRace(race, 0.05, player, car, wanted);
    if (race.countdownDisplay !== prevDisp) {
      displayTransitions += 1;
      prevDisp = race.countdownDisplay;
    }
    if (race.status === RACE_STATES.RACING) break;
  }
  assert.equal(race.status, RACE_STATES.RACING);
  assert.ok(displayTransitions <= 3, `Countdown display should change <= 3 times over 3s (<= 3Hz), got ${displayTransitions}`);
});

test('street race rival AI stays in 90-98% base ratio + <=5% rubber-band and recovers if stuck', () => {
  const playerSpec = getVehicleSpec('hatchback');
  const playerTop = playerSpec.handling.maxForwardSpeed;
  const race = createStreetRaceState(SAVE_SEED, 3, DEFAULT_ROAD_GRAPH);
  const wanted = createWantedState(20000);
  const player = { mode: 'DRIVING', x: 0, z: 0 };
  const car = createCarState('hatchback');
  tryStartStreetRace(race, player, car, wanted);

  for (let i = 0; i < race.rivals.length; i++) {
    const r = race.rivals[i];
    assert.ok(r.baseRatio >= RACE_AI_CONFIG.minSpeedRatio && r.baseRatio <= RACE_AI_CONFIG.maxSpeedRatio);
    assert.ok(r.maxSpeedOverride <= playerTop * r.baseRatio * 1.051);
  }
  assert.notEqual(`${race.rivals[0].vehicleId}:${race.rivals[0].colorId}`, `${race.rivals[1].vehicleId}:${race.rivals[1].colorId}`);

  // Run into countdown finish and simulate 4s of driving
  for (let i = 0; i < 120; i++) {
    stepStreetRace(race, 0.05, player, car, wanted);
  }
  assert.equal(race.status, RACE_STATES.RACING);
  for (let i = 0; i < race.rivals.length; i++) {
    const r = race.rivals[i];
    assert.ok(r.speed <= r.maxSpeedOverride + 1e-6);
    assert.equal(isPointInPolyList(r.x, r.z, DEFAULT_ROAD_GRAPH.drivablePolys, 0), true);
  }

  // Test stuck rival recovery (> 3s at 0 speed triggers gentle forward unstick without teleporting)
  const r0 = race.rivals[0];
  r0.speed = 0;
  r0.stuckTimer = 0;
  const preX = r0.x;
  const preZ = r0.z;
  for (let s = 0; s < 65; s++) {
    r0.speed = Math.min(r0.speed, 0.2);
    stepRaceRivals(race.rivals, race.route, car, 'hatchback', 10, 5000, 0.05, DEFAULT_ROAD_GRAPH);
    if (r0.recoverTimer > 0) break;
  }
  assert.ok(r0.recoverTimer > 0, 'Stuck rival should activate recovery');
  assert.ok(Math.hypot(r0.x - preX, r0.z - preZ) < 12.0, 'Rival must never teleport on recovery');
});

test('street race DNF triggers on off-route (>20s) and stuck (>8s)', () => {
  const wanted = createWantedState(20000);
  const car = createCarState('starter');
  const player = { mode: 'DRIVING', x: 0, z: 0 };
  const race = createStreetRaceState(SAVE_SEED, 1, DEFAULT_ROAD_GRAPH);
  tryStartStreetRace(race, player, car, wanted);

  // Skip countdown cleanly
  for (let i = 0; i < 65; i++) stepStreetRace(race, 0.05, player, car, wanted);
  assert.equal(race.status, RACE_STATES.RACING);

  // Stuck DNF (> 8s with speed 0)
  car.speed = 0;
  for (let i = 0; i < 165; i++) {
    stepStreetRace(race, 0.05, player, car, wanted);
    if (race.status === RACE_STATES.FINISHED) break;
  }
  assert.equal(race.status, RACE_STATES.FINISHED);
  assert.equal(race.lastFailReason, 'dnf_stuck');
  assert.equal(race.lastPayoutCents, 0);

  // Advance past hold & cooldown
  for (let i = 0; i < 500; i++) stepStreetRace(race, 0.05, player, car, wanted);
  assert.equal(race.status, RACE_STATES.IDLE);

  // Off-route DNF (> 20s while moving slowly far from active checkpoint segment)
  tryStartStreetRace(race, player, car, wanted);
  for (let i = 0; i < 65; i++) stepStreetRace(race, 0.05, player, car, wanted);
  assert.equal(race.status, RACE_STATES.RACING);

  for (let i = 0; i < 420; i++) {
    car.x = 390;
    car.z = 310; // far corner away from start corridor
    car.speed = 2.0; // moving so stuck DNF does not fire
    stepStreetRace(race, 0.05, player, car, wanted);
    if (race.status === RACE_STATES.FINISHED) break;
  }
  assert.equal(race.status, RACE_STATES.FINISHED);
  assert.equal(race.lastFailReason, 'dnf_offroute');
});

test('street race pays 1st/2nd once per day, locks free replay until next UTC day, and tracks bestTimeMs', () => {
  const wanted = createWantedState(10000);
  const car = createCarState('sports');
  const player = { mode: 'DRIVING', x: 0, z: 0 };
  const race = createStreetRaceState(SAVE_SEED, 10, DEFAULT_ROAD_GRAPH);

  // Blocked while wanted
  registerWitnessedCrime(wanted, 1, 0, 0);
  const blocked = canStartStreetRace(race, player, car, wanted);
  assert.equal(blocked.ok, false);
  wanted.status = 'CLEAN';
  wanted.level = 0;

  // Attempt 1 (paid): clear all checkpoints fast to place 1st -> 9000c payout, net +7000c
  tryStartStreetRace(race, player, car, wanted);
  assert.equal(wanted.walletCents, 8000); // 10000 - 2000
  for (let i = 0; i < 65; i++) stepStreetRace(race, 0.05, player, car, wanted);

  for (let cpIdx = 0; cpIdx < race.route.checkpoints.length; cpIdx++) {
    const cp = race.route.checkpoints[cpIdx];
    car.x = cp.x;
    car.z = cp.z;
    car.speed = 20;
    stepStreetRace(race, 0.05, player, car, wanted);
  }
  assert.equal(race.status, RACE_STATES.FINISHED);
  assert.equal(race.lastPlace, 1);
  assert.equal(race.lastPayoutCents, 9000);
  assert.equal(wanted.walletCents, 17000); // 8000 + 9000
  const firstBest = race.bestTimeMs;
  assert.ok(firstBest > 0);

  // Cooldown back to IDLE
  for (let i = 0; i < 500; i++) stepStreetRace(race, 0.05, player, car, wanted);
  assert.equal(race.status, RACE_STATES.IDLE);

  // Attempt 2 on SAME day -> free replay (0c fee, 0c prize)
  const replayStart = tryStartStreetRace(race, player, car, wanted);
  assert.equal(replayStart.ok, true);
  assert.equal(replayStart.isReplay, true);
  assert.equal(wanted.walletCents, 17000);
  for (let i = 0; i < 65; i++) stepStreetRace(race, 0.05, player, car, wanted);
  for (let cpIdx = 0; cpIdx < race.route.checkpoints.length; cpIdx++) {
    const cp = race.route.checkpoints[cpIdx];
    car.x = cp.x;
    car.z = cp.z;
    car.speed = 25;
    stepStreetRace(race, 0.05, player, car, wanted);
  }
  assert.equal(race.status, RACE_STATES.FINISHED);
  assert.equal(race.lastPayoutCents, 0);
  assert.equal(wanted.walletCents, 17000);

  // Cooldown then advance to Day 11 -> paid race unlocked again
  for (let i = 0; i < 500; i++) stepStreetRace(race, 0.05, player, car, wanted);
  syncStreetRaceDay(race, 11, DEFAULT_ROAD_GRAPH);
  const nextDayStart = tryStartStreetRace(race, player, car, wanted);
  assert.equal(nextDayStart.ok, true);
  assert.equal(nextDayStart.isReplay, false);
  assert.equal(wanted.walletCents, 15000);
});
