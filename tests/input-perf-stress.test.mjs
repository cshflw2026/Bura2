import test from 'node:test';
import assert from 'node:assert/strict';

import { VEHICLE_IDS } from '../src/vehicles.js';
import { createCarState, setCarVehicle, stepCarPhysics } from '../src/physics.js';
import { createPlayerState, PLAYER_MODES, startEnterCar, startExitCar } from '../src/player.js';
import { createCameraState, createOnFootCameraState } from '../src/camera.js';
import { DEFAULT_ROAD_GRAPH } from '../src/road-graph.js';
import { generateDistrictLayout } from '../src/district-layout.js';
import { createTrafficState, seedInitialTraffic, stepTraffic } from '../src/traffic.js';
import { createPedestrianState, seedInitialPedestrians, stepPedestrians } from '../src/pedestrians.js';
import { createPoliceState, stepPolice } from '../src/police.js';
import { createWantedState } from '../src/wanted.js';
import { createCrimeDetectorState } from '../src/crimes.js';
import { createCombatState, switchWeapon, tryFireWeapon, stepPlayerCombat } from '../src/combat.js';
import { createSeededRng, SAVE_SEED } from '../src/rng.js';
import { createVehicleCollisionState, resolveAllVehicles, resolveCarsVsPedestrians, resolvePlayerVsAgents } from '../src/interactions.js';
import {
  createInputMapperState,
  pointerDown,
  pointerMove,
  pointerUpOrCancel,
  sampleInputMapper,
} from '../src/input-mapper.js';
import { createRagdollPool, getRagdollPoolLimit, stepRagdollPool } from '../src/ragdoll-pool.js';
import { spawnShotRagdoll, spawnCarHitRagdoll } from '../src/ragdoll-triggers.js';
import { createBloodFxState, spawnBloodHit, stepBloodFxState } from '../src/blood-fx.js';
import {
  createQualityState,
  createResolutionScaleState,
  stepQualityHysteresis,
  stepResolutionScale,
} from '../src/quality.js';
import { createPerfReportState, recordPerfFrame, computePerfReport } from '../src/perf-report.js';

test('3-minute (10,800-step) simulation across 5 cars, 3 control schemes, aim modes, ragdoll tier caps, wanted 1-3, DRS, and perf report', () => {
  const layout = generateDistrictLayout(DEFAULT_ROAD_GRAPH, SAVE_SEED);
  const buildingBoxes = layout.buildingBoxes;
  const worldColliders = { boxes: buildingBoxes, circles: layout.propColliders };
  const obstacles = buildingBoxes;
  const car = createCarState();
  const player = createPlayerState();
  const traffic = createTrafficState(SAVE_SEED);
  const pedestrians = createPedestrianState(SAVE_SEED);
  const police = createPoliceState(SAVE_SEED);
  const wanted = createWantedState();
  const crimes = createCrimeDetectorState();
  const combat = createCombatState();
  const vehCollision = createVehicleCollisionState();
  const rng = createSeededRng(SAVE_SEED + 77);

  const ragdollPool = createRagdollPool(DEFAULT_ROAD_GRAPH);
  const bloodState = createBloodFxState(SAVE_SEED + 99);
  const perfReport = createPerfReportState();
  const qualityState = createQualityState('auto', null, { isTouchDevice: true });
  const drsState = createResolutionScaleState();

  assert.equal(qualityState.activeTier, 'medium');

  const mapper = createInputMapperState({ aimToggleMode: true, driveControl: 'steer_only', steerSensitivity: 100 });
  const stickBounds = { left: 16, top: 272, width: 104, height: 104 };

  seedInitialTraffic(traffic, { x: player.x, z: player.z }, car, player);
  seedInitialPedestrians(pedestrians, { x: player.x, z: player.z }, worldColliders, car, player);
  const camState = createOnFootCameraState(player, buildingBoxes, car, traffic);

  const schemes = ['steer_only', 'steer_gas', 'buttons'];
  const sensitivities = [50, 100, 150];
  const tiers = ['low', 'medium', 'high'];

  const dt = 1 / 60;
  let maxObservedRagdollsLow = 0;
  let maxObservedRagdollsMed = 0;
  let maxObservedRagdollsHigh = 0;

  for (let step = 0; step < 10800; step++) {
    // Rotate active car spec across all 5 vehicles (2160 steps each)
    const carIdx = Math.floor(step / 2160) % VEHICLE_IDS.length;
    setCarVehicle(car, VEHICLE_IDS[carIdx]);

    // Rotate control schemes, sensitivities, and quality tiers every 900 steps
    const phase = Math.floor(step / 900);
    mapper.driveControl = schemes[phase % schemes.length];
    mapper.steerSensitivity = sensitivities[phase % sensitivities.length];
    const simTier = tiers[phase % tiers.length];

    // Alternate driving (first 600 of every 900 steps) and on-foot combat (last 300 steps)
    const wantDriving = (step % 900) < 600;
    if (wantDriving && player.mode === PLAYER_MODES.ON_FOOT) {
      player.x = car.x - 1.6;
      player.z = car.z;
      startEnterCar(player, car, camState);
      player.mode = PLAYER_MODES.DRIVING;
      player.visible = false;
      Object.assign(camState, createCameraState(car));
    } else if (!wantDriving && player.mode === PLAYER_MODES.DRIVING) {
      car.speed = 0;
      startExitCar(player, car, camState, worldColliders, traffic, police);
      player.mode = PLAYER_MODES.ON_FOOT;
      player.visible = true;
    }

    // Exercise touch controls cleanly per phase
    if (player.mode === PLAYER_MODES.DRIVING) {
      if (mapper.driveControl === 'buttons') {
        const steerPhase = Math.floor(step / 60) % 3;
        mapper.keys.left = steerPhase === 1;
        mapper.keys.right = steerPhase === 2;
        mapper.keys.up = true;
        mapper.keys.down = false;
      } else {
        mapper.keys.left = false;
        mapper.keys.right = false;
        mapper.keys.up = false;
        if (!mapper.driveStick.active) {
          pointerDown(mapper, 501, 'driveStick', 60, 320, stickBounds);
        }
        const wave = Math.sin(step * 0.04) * 32;
        const vert = mapper.driveControl === 'steer_gas' ? -30 : 0;
        pointerMove(mapper, 501, 60 + wave, 320 + vert);
        if (mapper.driveControl === 'steer_only') {
          if (mapper.counts.gas === 0) pointerDown(mapper, 502, 'gas', 780, 330);
        } else if (mapper.counts.gas > 0) {
          pointerUpOrCancel(mapper, 502);
        }
      }
    } else {
      if (mapper.driveStick.active) pointerUpOrCancel(mapper, 501);
      if (mapper.counts.gas > 0) pointerUpOrCancel(mapper, 502);
      // Test both Aim Toggle and Aim Hold across steps
      mapper.aimToggleMode = (phase % 2 === 0);
      if (step % 150 === 0) {
        pointerDown(mapper, 601, 'aim', 120, 220);
        pointerUpOrCancel(mapper, 601);
      }
      if (step % 240 === 30) switchWeapon(combat);
      mapper.keys.up = (step % 120) < 80;
      mapper.keys.fire = (step % 30) < 10;
    }

    const input = sampleInputMapper(mapper);
    assert.ok(Number.isFinite(input.steer) && Number.isFinite(input.throttle) && Number.isFinite(input.brake));

    if (player.mode === PLAYER_MODES.DRIVING) {
      stepCarPhysics(car, input, dt, obstacles);
    } else {
      stepPlayerCombat(combat, dt, true);
      if (input.fire) {
        tryFireWeapon(combat, rng, true);
      }
    }

    const focus = { x: player.mode === PLAYER_MODES.DRIVING ? car.x : player.x, z: player.mode === PLAYER_MODES.DRIVING ? car.z : player.z };
    stepTraffic(traffic, dt, focus, car, player, pedestrians, police);
    stepPedestrians(pedestrians, dt, focus, worldColliders, car, player, traffic);

    // Escalate wanted levels 1 -> 2 -> 3 across simulation
    wanted.level = ((Math.floor(step / 1200) % 3) + 1);
    wanted.status = 'WANTED';
    stepPolice(police, dt, wanted, player, car, worldColliders, traffic, camState, pedestrians);

    resolveAllVehicles({ state: vehCollision, dt, playerCar: car, traffic, police, outEvents: crimes.impactEvents });
    resolveCarsVsPedestrians(car, traffic, pedestrians, crimes.impactEvents, police, (kind, target, veh) => {
      spawnCarHitRagdoll({ ragdollPool, kind, target, veh, qualityTier: simTier });
    });
    resolvePlayerVsAgents(player, traffic, pedestrians, police, car);

    // Spawn ragdolls & blood every 45 steps to saturate pool and verify tier limits
    if (step % 45 === 0) {
      const targetPed = pedestrians.pool[step % pedestrians.pool.length];
      spawnShotRagdoll({
        ragdollPool, kind: 'ped', target: targetPed,
        hitZone: 'chest', weaponId: 'pistol', rayDx: 0.3, rayDy: 0.2, rayDz: 0.9,
        qualityTier: simTier,
      });
      spawnBloodHit(bloodState, {
        x: targetPed.x, y: 1.0, z: targetPed.z, groundY: 0.12,
        dirX: 1, dirZ: 0, mode: 'full', qualityTier: simTier,
      });
    }

    stepRagdollPool(ragdollPool, dt, worldColliders, car, traffic, police, simTier);
    stepBloodFxState(bloodState, dt, 'full', simTier);

    const tierCap = getRagdollPoolLimit(simTier);
    assert.ok(ragdollPool.activeCount <= tierCap, `Ragdoll count ${ragdollPool.activeCount} exceeded ${simTier} cap ${tierCap}`);
    if (simTier === 'low') maxObservedRagdollsLow = Math.max(maxObservedRagdollsLow, ragdollPool.activeCount);
    if (simTier === 'medium') maxObservedRagdollsMed = Math.max(maxObservedRagdollsMed, ragdollPool.activeCount);
    if (simTier === 'high') maxObservedRagdollsHigh = Math.max(maxObservedRagdollsHigh, ragdollPool.activeCount);

    // Feed synthetic mobile frame times across fast/slow phases into Auto quality, DRS & Perf Report
    const simFrameMs = (step % 2400) < 1200 ? 12.5 : 27.5;
    recordPerfFrame(perfReport, simFrameMs);
    stepQualityHysteresis(qualityState, simFrameMs, dt);
    stepResolutionScale(drsState, simFrameMs, dt);

    assert.ok(qualityState.activeTier !== 'high', 'Touch Auto quality must never auto-exceed medium');
    assert.ok(drsState.scale >= 0.7 && drsState.scale <= 1.0);
    assert.ok(Number.isFinite(car.x) && Number.isFinite(car.z) && Number.isFinite(car.speed));
    assert.ok(Number.isFinite(player.x) && Number.isFinite(player.z));
  }

  assert.ok(maxObservedRagdollsLow <= 6 && maxObservedRagdollsLow >= 1);
  assert.ok(maxObservedRagdollsMed <= 8 && maxObservedRagdollsMed >= 1);
  assert.ok(maxObservedRagdollsHigh <= 12 && maxObservedRagdollsHigh >= 1);

  const summary = computePerfReport(perfReport, {
    qualityTier: qualityState.activeTier,
    dpr: 1.25 * drsState.scale,
    resScale: drsState.scale,
    drawCalls: 110,
    triangles: 92000,
    activeRagdolls: ragdollPool.activeCount,
  });
  assert.ok(summary.sampleCount > 2000);
  assert.ok(summary.p95Ms >= summary.avgMs && summary.worstMs >= summary.p95Ms);
  assert.equal(summary.over33Pct, 0);
});
