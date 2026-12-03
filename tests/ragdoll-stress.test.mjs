import test from 'node:test';
import assert from 'node:assert/strict';
import { SAVE_SEED, createSeededRng } from '../src/rng.js';
import { DEFAULT_ROAD_GRAPH } from '../src/road-graph.js';
import { generateDistrictLayout } from '../src/district-layout.js';
import { createCarState, stepCarPhysics } from '../src/physics.js';
import { createPlayerState, PLAYER_MODES } from '../src/player.js';
import { createOnFootCameraState } from '../src/camera.js';
import { createTrafficState, seedInitialTraffic, stepTraffic } from '../src/traffic.js';
import { createPedestrianState, seedInitialPedestrians, stepPedestrians } from '../src/pedestrians.js';
import { createPoliceState, resetPoliceState, stepPolice } from '../src/police.js';
import { createWantedState, forceWantedCleanAfterWasted, WANTED_STATES } from '../src/wanted.js';
import { createCrimeDetectorState } from '../src/crimes.js';
import {
  resetCrimeImpactEvents,
  createVehicleCollisionState,
  resolveAllVehicles,
  resolveCarsVsPedestrians,
  resolvePlayerVsAgents,
} from '../src/interactions.js';
import { createCombatState, completeWastedRespawn } from '../src/combat.js';
import { stepPlayerAndCombatFrame } from '../src/combat-loop.js';
import { stepPoliceShootback } from '../src/police-combat.js';
import { createRagdollPool, releasePlayerRagdolls, stepRagdollPool } from '../src/ragdoll-pool.js';
import { spawnCarHitRagdoll, triggerPlayerWastedRagdoll } from '../src/ragdoll-triggers.js';
import { createBloodFxState, cycleBloodMode, spawnBloodHit, stepBloodFxState } from '../src/blood-fx.js';
import { PARTICLE_COUNT, PARTICLE_RADII } from '../src/ragdoll-skeleton.js';
import { getGraphGroundHeightAt } from '../src/road-graph.js';
import { isParticleInsideBox } from '../src/ragdoll-collision.js';
import { computeRagdollBoneQuats, createDefaultBindQuats, createRagdollPoseScratch } from '../src/ragdoll-pose.js';
import { createPerfReportState, recordPerfFrame, computePerfReport } from '../src/perf-report.js';

function countCollidersInsideBox(body, buildingBoxes) {
  const pos = body.pos;
  for (let p = 0; p < PARTICLE_COUNT; p++) {
    const i3 = p * 3;
    const x = pos[i3];
    const y = pos[i3 + 1];
    const z = pos[i3 + 2];
    const r = PARTICLE_RADII[p];
    const gy = getGraphGroundHeightAt(DEFAULT_ROAD_GRAPH, x, z) ?? 0;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return 'nan';
    if (y + 1e-3 < gy + r * 0.5) return `below_ground(${y.toFixed(3)}<${gy})`;
    for (let b = 0; b < buildingBoxes.length; b++) {
      const box = buildingBoxes[b];
      if (isParticleInsideBox(x, y, z, r * 0.5, box)) {
        return `inside_building(${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)})`;
      }
    }
  }
  return '';
}

test('3-minute (10,800-step) chaotic combat, vehicle-ragdoll, blood, and perf stress test', () => {
  const layout = generateDistrictLayout(DEFAULT_ROAD_GRAPH, SAVE_SEED);
  const buildingBoxes = layout.buildingBoxes;
  const worldColliders = { boxes: buildingBoxes, circles: layout.propColliders };

  const car = createCarState();
  const player = createPlayerState();
  const camState = createOnFootCameraState(player, buildingBoxes, car, null);
  const traffic = createTrafficState(SAVE_SEED);
  const pedestrians = createPedestrianState(SAVE_SEED);
  const police = createPoliceState(SAVE_SEED);
  const wanted = createWantedState(150000);
  const crimes = createCrimeDetectorState();
  const vehCollision = createVehicleCollisionState();
  const combat = createCombatState();
  const shotRng = createSeededRng(SAVE_SEED + 17);
  const ragdollPool = createRagdollPool(DEFAULT_ROAD_GRAPH);
  const bloodState = createBloodFxState(SAVE_SEED + 31);
  const perf = createPerfReportState();
  const bindData = createDefaultBindQuats();
  const poseScratch = createRagdollPoseScratch();

  seedInitialTraffic(traffic, { x: player.x, z: player.z }, car, player);
  seedInitialPedestrians(pedestrians, { x: player.x, z: player.z }, worldColliders, car, player);

  let bloodMode = 'reduced';
  const saveSettings = { aimAssist: true, blood: bloodMode };
  const worldMock = {
    buildingBoxes,
    worldColliders,
    obstacles: buildingBoxes,
    combatFx: { spawnMuzzleFlash() {}, spawnTracer() {}, spawnImpactDust() {}, reset() {} },
    bloodFx: { getMode: () => bloodMode },
    spawnBloodHit: (x, y, z, groundY, dx, dz, speedScale) =>
      spawnBloodHit(bloodState, { x, y, z, groundY, dirX: dx, dirZ: dz, mode: bloodMode, qualityTier: 'high', speedScale }),
  };

  let spawnedRagdolls = 0;
  let wastedRecoveries = 0;
  let totalSolverMs = 0;
  const full12Times = [];

  const onCarRagdollHit = (kind, target, veh) => {
    const b = spawnCarHitRagdoll({ ragdollPool, world: worldMock, kind, target, veh, qualityTier: 'high' });
    if (b) spawnedRagdolls += 1;
    return b;
  };

  const STEPS = 10800; // 3 full minutes at 1/60s
  const dt = 1 / 60;

  for (let step = 0; step < STEPS; step++) {
    const phase = Math.floor(step / 900) % 4; // alternate combat on-foot and high/low-speed driving
    if (step % 1800 === 0 && step > 0) {
      bloodMode = cycleBloodMode(bloodMode);
      saveSettings.blood = bloodMode;
    }

    // Periodically toggle driving vs on-foot chaos cleanly
    if (step === 1800 || step === 5400 || step === 9000) {
      player.mode = PLAYER_MODES.DRIVING;
      player.visible = false;
    } else if (step === 3600 || step === 7200) {
      player.mode = PLAYER_MODES.ON_FOOT;
      player.visible = true;
      player.x = car.x - 1.8;
      player.z = car.z;
    }

    if (combat.weapons.pistol.mag === 0) combat.weapons.pistol.reserve = 120;
    if (combat.weapons.smg.mag === 0) combat.weapons.smg.reserve = 240;

    const wantAim = player.mode === PLAYER_MODES.ON_FOOT && phase !== 2;
    const wantFire = wantAim && step % 8 === 0;
    const frameInput = {
      moveX: Math.sin(step * 0.03),
      moveY: 0.75,
      sprint: false,
      aim: wantAim,
      fire: wantFire,
      reloadPressed: combat.weapons[combat.equippedId].mag === 0,
      switchPressed: step % 240 === 0,
      steer: Math.sin(step * 0.025) * 0.45,
      throttle: player.mode === PLAYER_MODES.DRIVING ? (phase === 1 ? 1.0 : 0.4) : 0,
      brake: 0,
      lookDeltaYaw: 0.012,
      lookDeltaPitch: 0,
    };

    if (wantFire && pedestrians.activeCount > 0) {
      // Steer player view toward nearest active ped occasionally so shots hit & trigger ragdolls
      for (let i = 0; i < pedestrians.pool.length; i++) {
        const pd = pedestrians.pool[i];
        if (pd.active && pd.state !== 'DOWNED') {
          player.camYaw = Math.atan2(pd.x - player.x, pd.z - player.z);
          break;
        }
      }
    }

    stepPlayerAndCombatFrame({
      dt, player, car, camState, frameInput,
      bustedLock: wanted.status === WANTED_STATES.BUSTED,
      combat, shotRng, world: worldMock, traffic, pedestrians, police, wanted, crimes, saveSettings,
      ragdollPool, qualityTier: 'high',
      onSpeedDisplay() {},
    });

    const focus = {
      x: player.mode === PLAYER_MODES.DRIVING ? car.x : player.x,
      z: player.mode === PLAYER_MODES.DRIVING ? car.z : player.z,
    };
    resetCrimeImpactEvents(crimes.impactEvents);
    stepTraffic(traffic, dt, focus, car, player, pedestrians, police);
    stepPedestrians(pedestrians, dt, focus, worldColliders, car, player, traffic);
    stepPolice(police, dt, wanted, player, car, worldColliders, traffic, camState, pedestrians);
    resolveAllVehicles({ state: vehCollision, dt, playerCar: car, traffic, police, outEvents: crimes.impactEvents });
    resolveCarsVsPedestrians(car, traffic, pedestrians, crimes.impactEvents, police, onCarRagdollHit);
    resolvePlayerVsAgents(player, traffic, pedestrians, police, car);

    stepPoliceShootback({
      dt, police, wanted, player, combat, buildingBoxes, combatFx: worldMock.combatFx,
    });
    if (combat.wasted && !player.ragdollActive) {
      const pb = triggerPlayerWastedRagdoll({ ragdollPool, world: worldMock, player, combat, qualityTier: 'high' });
      if (pb) spawnedRagdolls += 1;
    }
    if (combat.wasted && combat.wastedTimer <= 0) {
      completeWastedRespawn(combat, wanted);
      forceWantedCleanAfterWasted(wanted);
      resetPoliceState(police);
      releasePlayerRagdolls(ragdollPool);
      player.ragdollActive = false;
      player.x = 0;
      player.z = 50;
      wastedRecoveries += 1;
    }

    // Periodically force a chaotic high-speed ped strike if few spawned naturally so recycling is hammered
    if (step % 150 === 40 && ragdollPool.activeCount < 12) {
      for (let i = 0; i < pedestrians.pool.length; i++) {
        const pd = pedestrians.pool[i];
        if (pd.active && pd.state !== 'DOWNED') {
          const fakeCar = { x: pd.x, y: 0, z: pd.z - 1, heading: 0, speed: 12 };
          onCarRagdollHit('ped', pd, fakeCar);
          break;
        }
      }
    }

    const t0 = performance.now();
    stepRagdollPool(ragdollPool, dt, worldColliders, car, traffic, police);
    const solverMs = performance.now() - t0;
    if (step >= 60) {
      totalSolverMs += solverMs;
      if (ragdollPool.activeCount === 12) {
        full12Times.push(solverMs);
      }
    }

    // Exercise skin bone mapping for active ragdolls on every frame without allocating
    for (let i = 0; i < ragdollPool.bodies.length; i++) {
      const b = ragdollPool.bodies[i];
      if (!b.active) continue;
      const quats = computeRagdollBoneQuats(b, bindData, poseScratch);
      assert.ok(Number.isFinite(quats[0]));
      if (step % 60 === 0) {
        const err = countCollidersInsideBox(b, buildingBoxes);
        assert.equal(err, '', `Ragdoll invariant failed at step ${step}: ${err}`);
      }
    }

    stepBloodFxState(bloodState, dt, bloodMode);
    if (bloodMode === 'off') {
      assert.equal(bloodState.activeParticles, 0);
      assert.equal(bloodState.activeDecals, 0);
    } else if (bloodMode === 'reduced') {
      assert.ok(bloodState.activeParticles <= 24);
      assert.ok(bloodState.activeDecals <= 8);
    } else {
      assert.ok(bloodState.activeParticles <= 64);
      assert.ok(bloodState.activeDecals <= 24);
    }

    assert.ok(ragdollPool.activeCount <= 12);
    recordPerfFrame(perf, 16.6 + (step % 5) * 0.4);
  }

  const summary = computePerfReport(perf);
  assert.ok(summary.sampleCount > 3000);
  assert.ok(spawnedRagdolls >= 20, `Expected heavy ragdoll recycling, spawned=${spawnedRagdolls}`);
  const avgSolverMs = totalSolverMs / Math.max(1, STEPS - 60);
  if (full12Times.length > 0) {
    full12Times.sort((a, b) => a - b);
    const median12Ms = full12Times[Math.floor(full12Times.length * 0.5)];
    const keepCount = Math.max(1, Math.floor(full12Times.length * 0.95));
    let sum = 0;
    for (let i = 0; i < keepCount; i++) sum += full12Times[i];
    const trimmed12Ms = sum / keepCount;
    assert.ok(median12Ms <= 1.5, `12-ragdoll solver median (${median12Ms.toFixed(3)} ms) exceeded 1.5 ms budget`);
    assert.ok(trimmed12Ms <= 1.5, `12-ragdoll solver trimmed avg (${trimmed12Ms.toFixed(3)} ms) exceeded 1.5 ms budget`);
  } else {
    assert.ok(avgSolverMs <= 1.5, `Solver avg (${avgSolverMs.toFixed(3)} ms) exceeded 1.5 ms budget`);
  }
});
