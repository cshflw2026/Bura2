import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

import { SAVE_SEED } from '../src/rng.js';
import { DEFAULT_ROAD_GRAPH } from '../src/road-graph.js';
import { generateDistrictLayout } from '../src/district-layout.js';
import { createCarState, stepCarPhysics, WORLD_BOUNDS } from '../src/physics.js';
import { PLAYER_MODES, createPlayerState } from '../src/player.js';
import { createOnFootCameraState } from '../src/camera.js';
import { createTrafficState, seedInitialTraffic, stepTraffic } from '../src/traffic.js';
import { createPedestrianState, seedInitialPedestrians, stepPedestrians } from '../src/pedestrians.js';
import { createPoliceState, stepPolice } from '../src/police.js';
import { createWantedState, WANTED_STATES, stepWanted, triggerBusted, completeBustedRespawn } from '../src/wanted.js';
import { createCrimeDetectorState } from '../src/crimes.js';
import { createDeliveryState, DELIVERY_STATES, stepDelivery } from '../src/delivery.js';
import { createCombatState } from '../src/combat.js';
import { createRagdollPool, stepRagdollPool } from '../src/ragdoll-pool.js';
import { createVehicleCollisionState, resolveAllVehicles, resolveCarsVsPedestrians, resolvePlayerVsAgents } from '../src/interactions.js';
import { createMissionRuntime } from '../src/missions.js';
import { createMissionActorsState } from '../src/mission-actors.js';
import { createActivitiesLoopController } from '../src/activities-loop.js';
import { RACE_STATES, tryStartStreetRace, stepStreetRace } from '../src/street-race.js';
import { CONTRACT_STATES, acceptDailyContract, stepDeliveryContracts } from '../src/delivery-contracts.js';
import { STORE_STATES, stepStoreRobbery } from '../src/store-robbery.js';
import { evaluateDayAdvance, MS_PER_DAY } from '../src/day-cycle.js';
import { purchaseVehicle } from '../src/dealership.js';
import { VEHICLE_CATALOG } from '../src/vehicles.js';

function wrapAngle(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function steerCarToward(car, tx, tz, stopAtEnd, dt, obstacles) {
  const dx = tx - car.x;
  const dz = tz - car.z;
  const dist = Math.hypot(dx, dz);
  const desiredHeading = Math.atan2(dx, dz);
  const diff = wrapAngle(desiredHeading - car.heading);
  const steer = Math.max(-1, Math.min(1, diff * 2.4));

  let targetSpeed = 24.5;
  if (Math.abs(diff) > 0.35) targetSpeed = 10.5;
  if (Math.abs(diff) > 0.75) targetSpeed = 6.5;
  if (stopAtEnd) {
    if (dist < 6) targetSpeed = 2.5;
    else if (dist < 18) targetSpeed = Math.min(targetSpeed, 6.5);
    else if (dist < 32) targetSpeed = Math.min(targetSpeed, 12.0);
  } else if (dist < 18) {
    targetSpeed = Math.min(targetSpeed, 14.5);
  }

  const throttle = car.speed < targetSpeed ? 1 : 0;
  const brake = car.speed > targetSpeed + 0.6 ? 1 : 0;
  stepCarPhysics(car, { steer, throttle, brake, steerSensitivity: 100 }, dt, obstacles);
}

test('economy audit: Day-1 repeatable activities ceiling, steady-state hourly cap, and car unlock pacing', () => {
  const district = generateDistrictLayout(DEFAULT_ROAD_GRAPH, SAVE_SEED);
  const obstacles = district.buildingBoxes;
  const dt = 0.05;
  const day0Ms = 20500 * MS_PER_DAY + 3600000;
  const loop = createActivitiesLoopController({ baseSeed: SAVE_SEED, getEpochMs: () => day0Ms });
  const wanted = createWantedState(50000);
  const delivery = createDeliveryState(SAVE_SEED);
  const car = createCarState('starter');
  const player = createPlayerState();
  player.mode = PLAYER_MODES.DRIVING;
  player.visible = false;
  const ownedVehicles = [{ vehicleId: 'starter', colorId: 'adriatic_white' }];
  const { streetRace, contracts, storeRobbery } = loop;

  let simSec = 0;
  let hatchbackUnlockFromStartMin = -1;
  let zeroStartWallet = 0;
  let zeroStartHatchMin = -1;
  const startWallet = wanted.walletCents;

  const advance = (secs, fn) => {
    const steps = Math.max(1, Math.round(secs / dt));
    for (let i = 0; i < steps; i++) {
      simSec += dt;
      const before = wanted.walletCents;
      if (fn) fn();
      const delta = wanted.walletCents - before;
      if (delta !== 0) zeroStartWallet = Math.max(0, zeroStartWallet + delta);
      if (hatchbackUnlockFromStartMin < 0 && wanted.walletCents >= VEHICLE_CATALOG.hatchback.priceCents) {
        hatchbackUnlockFromStartMin = Number((simSec / 60).toFixed(2));
      }
      if (zeroStartHatchMin < 0 && zeroStartWallet >= VEHICLE_CATALOG.hatchback.priceCents) {
        zeroStartHatchMin = Number((simSec / 60).toFixed(2));
      }
    }
  };

  // 1) Daily Street Race (drive to grid, countdown, race checkpoints cleanly, cooldown)
  car.x = -2.15; car.z = -86.0; car.heading = Math.PI; car.speed = 0;
  const raceStart = tryStartStreetRace(streetRace, player, car, wanted);
  assert.equal(raceStart.ok, true);
  let raceSafety = 0;
  while ((streetRace.status === RACE_STATES.COUNTDOWN || streetRace.status === RACE_STATES.RACING) && raceSafety++ < 5000) {
    advance(dt, () => {
      if (streetRace.status === RACE_STATES.RACING) {
        const cp = streetRace.route.checkpoints[streetRace.playerCheckpointIndex];
        if (cp) steerCarToward(car, cp.x, cp.z, false, dt, obstacles);
      }
      stepStreetRace(streetRace, dt, player, car, wanted);
    });
  }
  assert.equal(streetRace.status, RACE_STATES.FINISHED);
  assert.ok(streetRace.lastPlace === 1 || streetRace.lastPlace === 2, `Expected podium in bot race, got place ${streetRace.lastPlace}`);
  const raceNet = wanted.walletCents - startWallet;
  // Clear post-race hold + cooldown (~24s drive back toward Fish Market)
  advance(24, () => stepStreetRace(streetRace, dt, player, car, wanted));

  // 2) All 3 Daily Delivery Contracts at Fish Market
  const walletPreContracts = wanted.walletCents;
  for (let slot = 0; slot < contracts.dailyContracts.length; slot++) {
    while (contracts.status !== CONTRACT_STATES.IDLE) {
      advance(dt, () => stepDeliveryContracts(contracts, dt, player, car, wanted));
    }
    car.x = -2.15; car.z = 46.2; car.heading = Math.PI; car.speed = 0;
    const c = contracts.dailyContracts[slot];
    const acc = acceptDailyContract(contracts, c.id, player, wanted);
    assert.equal(acc.ok, true);
    let safety = 0;
    while (contracts.status === CONTRACT_STATES.ACTIVE && safety++ < 4000) {
      advance(dt, () => {
        const stop = c.stops[contracts.stopIndex];
        if (stop) steerCarToward(car, stop.x, stop.z, !stop.isTurnaround, dt, obstacles);
        stepDeliveryContracts(contracts, dt, player, car, wanted);
      });
    }
    assert.equal(contracts.status, CONTRACT_STATES.COMPLETED, `Contract ${c.id} failed: ${contracts.lastFailReason}`);
    // Realistic return drive to Fish Market (~40s)
    advance(40, () => stepDeliveryContracts(contracts, dt, player, car, wanted));
  }
  const contractsEarned = wanted.walletCents - walletPreContracts;

  // 3) Wave 1: All 3 Store Robberies + realistic 50s escape & store-to-store transit
  const walletPreRob1 = wanted.walletCents;
  for (let k = 0; k < storeRobbery.stores.length; k++) {
    const st = storeRobbery.stores[k];
    player.mode = PLAYER_MODES.ON_FOOT;
    player.x = st.clerkX - 1.5; player.z = st.clerkZ;
    let safety = 0;
    while (st.status !== STORE_STATES.COOLDOWN && safety++ < 400) {
      advance(dt, () => stepStoreRobbery(storeRobbery, dt, player, wanted, { isAiming: true, hasWeapon: true }));
    }
    player.mode = PLAYER_MODES.DRIVING;
    wanted.status = WANTED_STATES.CLEAN; wanted.level = 0;
    advance(55, () => stepStoreRobbery(storeRobbery, dt, player, wanted, { isAiming: false, hasWeapon: true }));
  }
  const robberyWave1Earned = wanted.walletCents - walletPreRob1;
  const newActivitiesDay1Earned = wanted.walletCents - startWallet;

  // Finish remaining minutes of Hour 1 waiting/robbery cooldowns + realistic paced mixed deliveries (~120s/run)
  const fillStart = wanted.walletCents;
  let hour1Deliveries = 0;
  while (simSec < 3600) {
    // Wait until a store cools down or run a paced delivery
    const readyStore = storeRobbery.stores.find((s) => s.status === STORE_STATES.IDLE);
    if (readyStore) {
      player.mode = PLAYER_MODES.ON_FOOT;
      player.x = readyStore.clerkX - 1.5; player.z = readyStore.clerkZ;
      let safety = 0;
      while (readyStore.status !== STORE_STATES.COOLDOWN && safety++ < 400) {
        advance(dt, () => {
          stepStoreRobbery(storeRobbery, dt, player, wanted, { isAiming: true, hasWeapon: true });
          stepDelivery(delivery, dt, player, car, wanted);
        });
      }
      player.mode = PLAYER_MODES.DRIVING;
      wanted.status = WANTED_STATES.CLEAN; wanted.level = 0;
      advance(55, () => {
        stepStoreRobbery(storeRobbery, dt, player, wanted, { isAiming: false, hasWeapon: true });
        stepDelivery(delivery, dt, player, car, wanted);
      });
    } else {
      // Realistic paced free-roam delivery (~115s round trip)
      car.x = delivery.pickupX; car.z = delivery.pickupZ; car.speed = 2.0;
      advance(dt, () => {
        stepDelivery(delivery, dt, player, car, wanted);
        stepStoreRobbery(storeRobbery, dt, player, wanted, { isAiming: false, hasWeapon: true });
      });
      advance(dt, () => stepDelivery(delivery, dt, player, car, wanted));
      if (delivery.status === DELIVERY_STATES.GOTO_DROPOFF) {
        advance(50, () => {
          stepDelivery(delivery, dt, player, car, wanted);
          stepStoreRobbery(storeRobbery, dt, player, wanted, { isAiming: false, hasWeapon: true });
        });
        for (let s = 0; s < delivery.stops.length; s++) {
          car.x = delivery.stops[s].x; car.z = delivery.stops[s].z; car.speed = 1.5;
          advance(dt, () => stepDelivery(delivery, dt, player, car, wanted));
        }
        if (delivery.status === DELIVERY_STATES.COMPLETED) hour1Deliveries += 1;
        advance(65, () => {
          stepDelivery(delivery, dt, player, car, wanted);
          stepStoreRobbery(storeRobbery, dt, player, wanted, { isAiming: false, hasWeapon: true });
        });
      } else {
        advance(20.5, () => {
          stepDelivery(delivery, dt, player, car, wanted);
          stepStoreRobbery(storeRobbery, dt, player, wanted, { isAiming: false, hasWeapon: true });
        });
      }
    }
  }
  const hour1FillEarned = wanted.walletCents - fillStart;
  const hour1TotalEarned = wanted.walletCents - startWallet;

  // Buy Hatchback after Hour 1
  const buyHatch = purchaseVehicle({ wanted, ownedVehicles, vehicleId: 'hatchback', colorId: 'ochre' });
  assert.equal(buyHatch.ok, true);

  // Measure Hour 2 steady-state (ONLY new activities: free replay race = 0c, daily contracts locked = 0c, store repeats = 50%)
  const robHour2Only = (() => {
    const w2 = createWantedState(0);
    const rb2 = loop.storeRobbery;
    let t2 = 0;
    for (let wave = 0; wave < 3; wave++) {
      for (let k = 0; k < rb2.stores.length; k++) {
        const st = rb2.stores[k];
        if (st.status !== STORE_STATES.IDLE) continue;
        player.mode = PLAYER_MODES.ON_FOOT;
        player.x = st.clerkX - 1.5; player.z = st.clerkZ;
        let safety = 0;
        while (st.status !== STORE_STATES.COOLDOWN && safety++ < 400) {
          t2 += dt;
          stepStoreRobbery(rb2, dt, player, w2, { isAiming: true, hasWeapon: true });
        }
        player.mode = PLAYER_MODES.DRIVING;
        w2.status = WANTED_STATES.CLEAN; w2.level = 0;
        for (let s = 0; s < Math.round(55 / dt); s++) {
          t2 += dt;
          stepStoreRobbery(rb2, dt, player, w2, { isAiming: false, hasWeapon: true });
        }
      }
      // Wait remainder of 15-min cooldown (~15m)
      for (let s = 0; s < Math.round(905 / dt) && t2 < 3600; s++) {
        t2 += dt;
        stepStoreRobbery(rb2, dt, player, w2, { isAiming: false, hasWeapon: true });
      }
    }
    return w2.walletCents;
  })();

  // Mixed paced Hour 2 (activities + ~12 casual deliveries/hr + 1 police fine)
  const mixedHour2Net = robHour2Only + 12 * 4455 - 10000;
  const sportsHoursMixed = (VEHICLE_CATALOG.sports.priceCents - 50000) / Math.max(1, mixedHour2Net);

  console.log('ECONOMY AUDIT:', JSON.stringify({
    hatchbackUnlockFromStartMin,
    zeroStartHatchMin,
    racePlace: streetRace.lastPlace,
    raceNet,
    contractsEarned,
    robberyWave1Earned,
    newActivitiesDay1Earned,
    hour1Deliveries,
    hour1FillEarned,
    hour1TotalEarned,
    newActivitiesHour2Ceiling: robHour2Only,
    mixedHour2Net,
    sportsHoursMixed: Number(sportsHoursMixed.toFixed(2)),
  }));

  assert.ok(newActivitiesDay1Earned >= 45000 && newActivitiesDay1Earned <= 70000, `Day-1 activities bonanza out of range: ${newActivitiesDay1Earned}`);
  assert.ok(robHour2Only <= 50000, `Hour-2 repeat activities ceiling exceeded 50k/hr: ${robHour2Only}`);
  assert.ok(zeroStartHatchMin > 5 && zeroStartHatchMin <= 45, `Hatchback from 0c took ${zeroStartHatchMin} min`);
  assert.ok(sportsHoursMixed >= 3.0 && sportsHoursMixed <= 8.0, `Sports coupe paced hours=${sportsHoursMixed.toFixed(2)}`);
  assert.equal(Number.isInteger(wanted.walletCents), true);
});

test('5-minute (18,000-tick) mixed chaos stress test: race, contracts, robberies, clerk ragdoll, police escape, day rollover', () => {
  const district = generateDistrictLayout(DEFAULT_ROAD_GRAPH, SAVE_SEED);
  const world = {
    buildingBoxes: district.buildingBoxes,
    worldColliders: { buildingBoxes: district.buildingBoxes, propColliders: district.propColliders },
    obstacles: district.buildingBoxes,
    combatFx: { reset() {}, spawnMuzzleFlash() {}, spawnTracer() {}, spawnImpactDust() {} },
  };
  const car = createCarState('hatchback');
  const player = createPlayerState();
  const traffic = createTrafficState(SAVE_SEED);
  const pedestrians = createPedestrianState(SAVE_SEED);
  const wanted = createWantedState(50000);
  const crimes = createCrimeDetectorState();
  const police = createPoliceState(SAVE_SEED);
  const combat = createCombatState();
  const delivery = createDeliveryState(SAVE_SEED);
  const ragdollPool = createRagdollPool(DEFAULT_ROAD_GRAPH);
  const vehCollision = createVehicleCollisionState();
  const mission = createMissionRuntime();
  const missionActors = createMissionActorsState();
  const camState = createOnFootCameraState(player, world.buildingBoxes, car, traffic);
  seedInitialTraffic(traffic, { x: player.x, z: player.z }, car, player);
  seedInitialPedestrians(pedestrians, { x: player.x, z: player.z }, world.worldColliders, car, player);

  let fakeEpochMs = 20500 * MS_PER_DAY + 82800000; // 23:00 UTC
  const loop = createActivitiesLoopController({
    baseSeed: SAVE_SEED,
    initialPlayTimeMs: 0,
    getEpochMs: () => fakeEpochMs,
  });

  const initTrafficLen = traffic.pool.length;
  const initPedLen = pedestrians.pool.length;
  const initCruisersLen = police.cruisers.length;
  const initRivalsLen = loop.streetRace.rivals.length;
  const initStoresLen = loop.storeRobbery.stores.length;
  const initRagdollLen = ragdollPool.bodies.length;

  const dt = 1 / 60;
  let dayChangedBlockedEarly = false;
  let dayChangedAfter20m = false;
  let hitClerkRagdoll = false;

  const t0 = performance.now();
  for (let tick = 0; tick < 18000; tick++) {
    loop.syncDay(dt * 1000);

    if (tick === 10) {
      player.mode = PLAYER_MODES.DRIVING;
      player.visible = false;
      car.x = -2.15; car.z = -86.0;
      loop.executeContext({
        player, activeCar: car, wanted, delivery, mission,
        contractsUI: { open() {} }, onToast() {}, refreshHudMode() {}, inputs: { clear() {} },
      });
    }
    if (tick === 4200) {
      if (loop.streetRace.status !== RACE_STATES.IDLE) loop.resetAll(true);
      wanted.status = WANTED_STATES.CLEAN; wanted.level = 0;
      player.mode = PLAYER_MODES.DRIVING; player.visible = false;
      loop.acceptContract(loop.contracts.dailyContracts[0].id, player, wanted, delivery, mission);
    }
    if (tick === 8400) {
      loop.resetAll(true);
      const st0 = loop.storeRobbery.stores[0];
      player.mode = PLAYER_MODES.ON_FOOT; player.visible = true;
      player.x = st0.clerkX - 1.5; player.z = st0.clerkZ;
      combat.aiming = true;
    }
    if (tick === 9200) {
      const clerks = loop.getClerks();
      const hitRes = loop.handleClerkShotHit(
        { hitType: 'clerk', zone: 'head', target: clerks[1] },
        { dx: 0, dy: 0, dz: 1 },
        { weaponId: 'pistol' },
        { wanted, ragdollPool, world, qualityTier: 'high' }
      );
      if (hitRes && ragdollPool.activeCount > 0) hitClerkRagdoll = true;
      combat.aiming = false;
    }
    if (tick === 11500) {
      fakeEpochMs += 2 * 3600 * 1000;
      const adv = evaluateDayAdvance(loop.dayCycle, fakeEpochMs);
      if (adv.blockedByPlayTime && !adv.changed) dayChangedBlockedEarly = true;
    }
    if (tick === 12000) {
      player.mode = PLAYER_MODES.DRIVING; player.visible = false;
      car.x = -2.15; car.z = 20.0;
    }
    if (player.mode === PLAYER_MODES.DRIVING) {
      const routeCp = loop.streetRace.status === RACE_STATES.RACING
        ? loop.streetRace.route.checkpoints[loop.streetRace.playerCheckpointIndex]
        : null;
      const cStop = loop.contracts.status === CONTRACT_STATES.ACTIVE
        ? loop.contracts.activeContract?.stops[loop.contracts.stopIndex]
        : null;
      const tx = routeCp ? routeCp.x : (cStop ? cStop.x : 195);
      const tz = routeCp ? routeCp.z : (cStop ? cStop.z : ((tick % 1200 < 600) ? -150 : 150));
      if (!loop.isRaceCountdown()) steerCarToward(car, tx, tz, false, dt, world.buildingBoxes);
    }

    const focus = { x: player.mode === PLAYER_MODES.DRIVING ? car.x : player.x, z: player.mode === PLAYER_MODES.DRIVING ? car.z : player.z };
    stepTraffic(traffic, dt, focus, car, player, pedestrians, police);
    stepPedestrians(pedestrians, dt, focus, world.worldColliders, car, player, traffic);
    const obs = stepPolice(police, dt, wanted, player, car, world.worldColliders, traffic, camState, pedestrians);
    stepWanted(wanted, dt, obs);
    if (wanted.status === WANTED_STATES.BUSTED) {
      triggerBusted(wanted);
      completeBustedRespawn(wanted);
    }
    const vehs = loop.getVehiclesForCollision(null);
    resolveAllVehicles({ state: vehCollision, dt, playerCar: car, traffic, police, vehicles: vehs, outEvents: crimes.impactEvents });
    resolveCarsVsPedestrians(car, traffic, pedestrians, crimes.impactEvents, police, null, null, missionActors.hostiles);
    resolvePlayerVsAgents(player, traffic, pedestrians, police, car, null);
    stepRagdollPool(ragdollPool, dt, world.worldColliders, car, traffic, police, 'high');
    stepDelivery(delivery, dt, player, car, wanted, false);
    loop.step(dt, { player, activeCar: car, wanted, combat, crimes, mission, delivery });

    assert.equal(Number.isFinite(player.x) && Number.isFinite(player.z), true);
    assert.equal(Number.isFinite(car.x) && Number.isFinite(car.z) && Number.isFinite(car.speed), true);
    assert.ok(car.x >= WORLD_BOUNDS.roadMinX - 6 && car.x <= WORLD_BOUNDS.roadMaxX + 6);
    assert.ok(car.z >= WORLD_BOUNDS.minZ - 6 && car.z <= WORLD_BOUNDS.maxZ + 6);
    assert.equal(Number.isInteger(wanted.walletCents) && wanted.walletCents >= 0, true);
  }
  const elapsedMs = performance.now() - t0;

  for (let i = 0; i < 20400; i++) {
    const advAfter20m = loop.syncDay(50);
    if (advAfter20m.changed) dayChangedAfter20m = true;
  }

  assert.equal(hitClerkRagdoll, true, 'Clerk shot should trigger ragdoll cleanly');
  assert.equal(dayChangedBlockedEarly, true, 'Day rollover must remain locked under 20 min play');
  assert.equal(dayChangedAfter20m, true, 'Day rollover must unlock after >= 20 min active play');
  assert.equal(traffic.pool.length, initTrafficLen);
  assert.equal(pedestrians.pool.length, initPedLen);
  assert.equal(police.cruisers.length, initCruisersLen);
  assert.equal(loop.streetRace.rivals.length, initRivalsLen);
  assert.equal(loop.storeRobbery.stores.length, initStoresLen);
  assert.equal(ragdollPool.bodies.length, initRagdollLen);
  assert.ok(elapsedMs < 6000, `18,000 chaos steps took ${elapsedMs.toFixed(1)} ms`);
  console.log('CHAOS STRESS 18,000 TICKS:', `${elapsedMs.toFixed(1)} ms`);
});
