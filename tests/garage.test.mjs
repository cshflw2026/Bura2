import test from 'node:test';
import assert from 'node:assert/strict';
import { createCarState, stepCarPhysics } from '../src/physics.js';
import { createPlayerState } from '../src/player.js';
import { createWantedState, WANTED_STATES, registerWitnessedCrime, triggerBusted, completeBustedRespawn } from '../src/wanted.js';
import { createDeliveryState, computeDeliveryPayout } from '../src/delivery.js';
import { DEFAULT_ROAD_GRAPH } from '../src/road-graph.js';
import { generateDistrictLayout } from '../src/district-layout.js';
import { SAVE_SEED } from '../src/rng.js';
import { GARAGE_CAR_SPAWN } from '../src/locations.js';
import { VEHICLE_IDS, VEHICLE_CATALOG, getDefaultSelectedVehicle } from '../src/vehicles.js';
import { purchaseVehicle } from '../src/dealership.js';
import {
  normalizeOwnedVehicles,
  selectGarageVehicle,
  spawnCarAtGarage,
} from '../src/garage.js';
import {
  applySaveToGameState,
  extractSaveSnapshot,
  validateAndParseSave,
} from '../src/save-schema.js';

const { buildingBoxes } = generateDistrictLayout(DEFAULT_ROAD_GRAPH, SAVE_SEED);

test('garage ownership always preserves starter car and survives 50 vehicle swaps at fixed spawn', () => {
  const owned = normalizeOwnedVehicles([
    { vehicleId: 'sports', colorId: 'crimson' },
    { vehicleId: 'sports', colorId: 'crimson' },
  ]);
  assert.equal(owned.length, 2);
  assert.deepEqual(owned[0], getDefaultSelectedVehicle());

  const car = createCarState();
  const wanted = createWantedState(500000);
  const delivery = createDeliveryState(SAVE_SEED);
  const selected = getDefaultSelectedVehicle();

  // Reject selecting unowned vehicle
  const unownedRes = selectGarageVehicle({
    ownedVehicles: owned,
    selectedVehicle: selected,
    vehicleId: 'van',
    colorId: 'adriatic',
    car,
    wanted,
    delivery,
  });
  assert.equal(unownedRes.ok, false);
  assert.equal(unownedRes.reasonKey, 'garageNotOwned');

  // 50 swaps back and forth
  for (let i = 0; i < 50; i++) {
    const pick = i % 2 === 0 ? owned[1] : owned[0];
    car.x = 40;
    car.z = -50;
    car.speed = 25;
    const res = selectGarageVehicle({
      ownedVehicles: owned,
      selectedVehicle: selected,
      vehicleId: pick.vehicleId,
      colorId: pick.colorId,
      car,
      wanted,
      delivery,
    });
    assert.equal(res.ok, true);
    assert.equal(car.vehicleId, pick.vehicleId);
    assert.equal(car.colorId, pick.colorId);
    assert.equal(car.x, GARAGE_CAR_SPAWN.x);
    assert.equal(car.z, GARAGE_CAR_SPAWN.z);
    assert.equal(car.speed, 0);
  }
});

test('stress simulation: 5 deliveries, dealership buy, 20 garage swaps, 60s drive & busted across all 5 vehicles', () => {
  const wanted = createWantedState(50000);
  const delivery = createDeliveryState(SAVE_SEED);
  const car = createCarState();
  const player = createPlayerState();
  const ownedVehicles = [getDefaultSelectedVehicle()];
  let selectedVehicle = getDefaultSelectedVehicle();

  // 1. Simulate 6 clean+speed deliveries starting from 50000 c with diminishing returns
  for (let run = 0; run < 6; run++) {
    const dist = 480 + run * 20;
    const payout = computeDeliveryPayout({
      distanceMeters: dist,
      hadWantedDuringRun: false,
      timeLeftSec: 55,
      timeLimitSec: 95,
      recentCompletions: delivery.completedSimTimes.length,
    });
    assert.ok(payout.totalCents >= 3000 && Number.isInteger(payout.totalCents));
    wanted.walletCents += payout.totalCents;
    delivery.runsCompleted += 1;
    delivery.completedSimTimes.push(delivery.simTime);
    delivery.simTime += 40;
  }

  // 2. Buy hatchback organically after 6 deliveries (>= 90000 cents)
  assert.ok(wanted.walletCents >= VEHICLE_CATALOG.hatchback.priceCents, `Expected >= 90000, got ${wanted.walletCents}`);
  const buyRes = purchaseVehicle({
    wanted,
    ownedVehicles,
    vehicleId: 'hatchback',
    colorId: 'ochre',
    delivery,
  });
  assert.equal(buyRes.ok, true);

  // Give ownership of all 5 models for full drive & arrest stress test
  for (const id of VEHICLE_IDS) {
    const col = VEHICLE_CATALOG[id].colors[0].id;
    if (!ownedVehicles.some((v) => v.vehicleId === id && v.colorId === col)) {
      ownedVehicles.push({ vehicleId: id, colorId: col });
    }
  }

  // 3. 20 rapid garage swaps
  for (let i = 0; i < 20; i++) {
    const item = ownedVehicles[i % ownedVehicles.length];
    const swap = selectGarageVehicle({
      ownedVehicles,
      selectedVehicle,
      vehicleId: item.vehicleId,
      colorId: item.colorId,
      car,
      wanted,
      delivery,
    });
    assert.equal(swap.ok, true);
  }

  // 4. Drive each of the 5 vehicles for 60s (3600 frames) then get wanted + busted
  const dt = 1 / 60;
  for (const id of VEHICLE_IDS) {
    const col = VEHICLE_CATALOG[id].colors[0].id;
    spawnCarAtGarage(car, id, col);
    for (let f = 0; f < 3600; f++) {
      const steer = f % 240 < 40 ? 0.6 : f % 240 < 80 ? -0.6 : 0;
      const throttle = f % 300 < 260 ? 1 : 0;
      const brake = f % 300 >= 260 ? 1 : 0;
      stepCarPhysics(car, { steer, throttle, brake }, dt, buildingBoxes);
      assert.ok(Number.isFinite(car.x) && Number.isFinite(car.z) && Number.isFinite(car.speed), `${id} frame ${f} NaN`);
      assert.ok(car.z >= DEFAULT_ROAD_GRAPH.bounds.minZ - 35 && car.z <= DEFAULT_ROAD_GRAPH.bounds.maxZ + 35);
    }

    // Trigger crime & bust via legal state transitions
    registerWitnessedCrime(wanted, 1);
    triggerBusted(wanted);
    completeBustedRespawn(wanted);
    assert.equal(wanted.status, WANTED_STATES.CLEAN);
    assert.ok(Number.isInteger(wanted.walletCents) && wanted.walletCents >= 0);
  }

  // 5. Save round-trip preserves garage & spawns selected vehicle cleanly
  const snap = extractSaveSnapshot({
    seed: SAVE_SEED,
    playTimeMs: 360000,
    wanted,
    delivery,
    settings: { lang: 'hr', quality: 'auto', sound: false, haptics: true },
    ownedVehicles,
    selectedVehicle: { vehicleId: 'hatchback', colorId: 'ochre' },
  });
  const parsed = validateAndParseSave(JSON.stringify(snap));
  assert.equal(parsed.ok, true);
  const restoredGarage = { ownedVehicles: [], selectedVehicle: null };
  applySaveToGameState(parsed.data, { wanted, delivery, garage: restoredGarage });
  assert.deepEqual(restoredGarage.selectedVehicle, { vehicleId: 'hatchback', colorId: 'ochre' });
});
