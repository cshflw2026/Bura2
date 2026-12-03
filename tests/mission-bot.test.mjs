import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { SAVE_SEED } from '../src/rng.js';
import { generateDistrictLayout } from '../src/district-layout.js';
import { DEFAULT_ROAD_GRAPH } from '../src/road-graph.js';
import { createCarState } from '../src/physics.js';
import { PLAYER_MODES, createPlayerState } from '../src/player.js';
import { createOnFootCameraState } from '../src/camera.js';
import { createTrafficState, seedInitialTraffic, stepTraffic } from '../src/traffic.js';
import { createPedestrianState, seedInitialPedestrians, stepPedestrians } from '../src/pedestrians.js';
import { createPoliceState, stepPolice } from '../src/police.js';
import { createWantedState, WANTED_STATES, stepWanted, triggerBusted, completeBustedRespawn } from '../src/wanted.js';
import { createCrimeDetectorState, reportPlayerShotCrime } from '../src/crimes.js';
import { createDeliveryState, stepDelivery } from '../src/delivery.js';
import { createCombatState, completeWastedRespawn } from '../src/combat.js';
import { createUnstuckState, stepUnstuckMonitor } from '../src/unstuck.js';
import { createRagdollPool, stepRagdollPool } from '../src/ragdoll-pool.js';
import { createVehicleCollisionState, resolveAllVehicles, resolveCarsVsPedestrians, resolvePlayerVsAgents } from '../src/interactions.js';
import { createMissionRuntime, MISSION_STATES, getCompletedMissionIds } from '../src/missions.js';
import { MISSION_GIVER, MISSION_1, MISSION_2 } from '../src/mission-definitions.js';
import { createCutsceneRuntime } from '../src/cutscenes.js';
import { createSubtitleState } from '../src/subtitles.js';
import { createMissionActorsState, applyHostileShotDamage } from '../src/mission-actors.js';
import { createMissionLoopController } from '../src/mission-loop.js';
import { extractSaveSnapshot, validateAndParseSave, applySaveToGameState } from '../src/save-schema.js';
import { getLocationAvailability } from '../src/locations.js';

function createBotHarness() {
  const district = generateDistrictLayout(DEFAULT_ROAD_GRAPH, SAVE_SEED);
  const world = {
    buildingBoxes: district.buildingBoxes,
    worldColliders: { buildingBoxes: district.buildingBoxes, propColliders: district.propColliders },
    obstacles: district.buildingBoxes,
    combatFx: { reset() {}, spawnMuzzleFlash() {}, spawnTracer() {}, spawnImpactDust() {} },
  };
  const car = createCarState();
  const missionCar = createCarState();
  missionCar.active = false;
  const player = createPlayerState();
  const traffic = createTrafficState(SAVE_SEED);
  const pedestrians = createPedestrianState(SAVE_SEED);
  const wanted = createWantedState(50000);
  const crimes = createCrimeDetectorState();
  const police = createPoliceState(SAVE_SEED);
  const combat = createCombatState();
  const delivery = createDeliveryState(SAVE_SEED);
  const unstuck = createUnstuckState(car);
  const ragdollPool = createRagdollPool(DEFAULT_ROAD_GRAPH);
  const vehCollision = createVehicleCollisionState();
  const camState = createOnFootCameraState(player, world.buildingBoxes, car, traffic);
  seedInitialTraffic(traffic, { x: player.x, z: player.z }, car, player);
  seedInitialPedestrians(pedestrians, { x: player.x, z: player.z }, world.worldColliders, car, player);

  const mission = createMissionRuntime();
  const missionActors = createMissionActorsState();
  const cutscene = createCutsceneRuntime();
  const subtitles = createSubtitleState();
  const toasts = [];
  const missionHud = {
    isOfferOpen: () => mission.status === MISSION_STATES.OFFERED,
    isFailOpen: () => mission.status === MISSION_STATES.FAILED,
    showCompletedToast: (rewardCents) => toasts.push(rewardCents),
    reset() {},
    sync() {},
  };
  const combatHud = { reset() {}, pushHitIndicator() {} };
  const lawHud = { reset() {}, sync() {} };
  const cutsceneOverlay = { reset() {}, sync() {} };

  const loop = createMissionLoopController({
    mission, missionCar, missionActors, cutscene, subtitles,
    player, car, police, wanted, combat, delivery, world, camState, traffic, unstuck,
    ragdollPool, inputs: { clear() {} }, lawHud, combatHud, missionHud, cutsceneOverlay, crimes,
    getLang: () => 'hr', isReducedMotion: () => false,
    onPersist() {}, onModalChange() {}, refreshHudMode() {},
  });

  return {
    district, world, car, missionCar, player, traffic, pedestrians, wanted, crimes,
    police, combat, delivery, unstuck, ragdollPool, vehCollision, camState,
    mission, missionActors, cutscene, subtitles, loop, toasts,
  };
}

function advanceTicks(loop, dt, count) {
  for (let i = 0; i < count; i++) loop.step(dt, false);
}

test('scripted bot completes Mission 1 and Mission 2 end-to-end with checkpoint retries, exact integer-cent fines/rewards, replay 0 pay, and mid-mission save exclusion', () => {
  const h = createBotHarness();
  const dt = 1 / 60;

  // Walk player to Mara and start Mission 1 ("Prva pošiljka")
  h.player.x = MISSION_GIVER.x;
  h.player.z = MISSION_GIVER.z;
  assert.equal(h.loop.canTalkToGiver(), true);
  assert.equal(h.loop.offerFromGiver(), true);
  assert.equal(h.mission.status, MISSION_STATES.OFFERED);

  // Dealership/garage & delivery must report mission blocked while offered/active
  assert.equal(getLocationAvailability(h.wanted, h.delivery, h.mission).reasonKey, 'locationBlockedMission');

  assert.equal(h.loop.acceptOffered(), true);
  assert.equal(h.mission.status, MISSION_STATES.ACTIVE);
  assert.equal(h.mission.missionId, 'mission_1');
  assert.equal(h.police.ambientPatrol.active, true);

  // Step 0: intro cutscene (cannot skip before first view)
  h.loop.step(dt, false);
  assert.equal(h.loop.isCutscenePlaying(), true);
  assert.equal(h.cutscene.seenIds.has('m1_intro'), false);
  assert.equal(h.loop.skipActiveCutscene(), false);
  advanceTicks(h.loop, dt, 1100);
  assert.equal(h.loop.isCutscenePlaying(), false);
  assert.equal(h.cutscene.seenIds.has('m1_intro'), true);
  assert.equal(h.mission.stepIndex, 1);

  // Step 1: get into Mara's sedan -> Step 2: crate pickup -> Step 3: Toni radio SPEAK
  h.player.mode = PLAYER_MODES.DRIVING;
  h.player.activeCarKind = 'mission';
  h.player.visible = false;
  h.loop.step(dt, false);
  assert.equal(h.mission.stepIndex, 2);

  h.missionCar.x = MISSION_1.steps[2].target.x;
  h.missionCar.z = MISSION_1.steps[2].target.z;
  h.loop.step(dt, false);
  assert.equal(h.mission.stepIndex, 3);
  assert.equal(h.missionActors.crate.visible, false);

  // Step 3: Toni radio speaks while driving -> Step 4: trigger vehicle abandoned fail & retry checkpoint
  advanceTicks(h.loop, dt, 700);
  assert.equal(h.mission.stepIndex, 4);

  h.player.mode = PLAYER_MODES.ON_FOOT;
  h.player.activeCarKind = 'player';
  h.player.visible = true;
  h.player.x = h.missionCar.x + 120;
  advanceTicks(h.loop, dt, Math.ceil(20.5 / dt));
  assert.equal(h.mission.status, MISSION_STATES.ACTIVE);
  assert.equal(h.mission.vehicleAbandonWarning, true);
  advanceTicks(h.loop, dt, Math.ceil(20.5 / dt));
  assert.equal(h.mission.status, MISSION_STATES.FAILED);
  assert.equal(h.mission.failReason, 'vehicle_abandoned');

  h.wanted.walletCents = 42000; // Simulate a prior fine deduction
  h.loop.retryFailed();
  assert.equal(h.mission.status, MISSION_STATES.ACTIVE);
  assert.equal(h.mission.stepIndex, 3);
  assert.equal(h.wanted.walletCents, 42000, 'checkpoint retry must NOT restore wallet');
  assert.equal(h.wanted.level, 0);
  assert.equal(h.player.mode, PLAYER_MODES.DRIVING);

  // Finish restored SPEAK step -> drive to warehouse & finish outro cutscene -> +25000 c reward
  advanceTicks(h.loop, dt, 700);
  assert.equal(h.mission.stepIndex, 4);
  h.missionCar.x = MISSION_1.steps[4].target.x;
  h.missionCar.z = MISSION_1.steps[4].target.z;
  h.loop.step(dt, false);
  assert.equal(h.mission.stepIndex, 5);
  advanceTicks(h.loop, dt, 750);
  assert.equal(h.mission.status, MISSION_STATES.IDLE);
  assert.equal(h.mission.completedIds.has('mission_1'), true);
  assert.equal(h.wanted.walletCents, 42000 + 25000);
  assert.equal(h.toasts[0], 25000);

  // Now Mission 2 ("Dug za sidro")
  h.player.mode = PLAYER_MODES.ON_FOOT;
  h.player.activeCarKind = 'player';
  h.player.visible = true;
  h.player.x = MISSION_GIVER.x;
  h.player.z = MISSION_GIVER.z;
  assert.equal(h.loop.offerFromGiver(), true);
  assert.equal(h.loop.acceptOffered(), true);
  assert.equal(h.mission.missionId, 'mission_2');

  advanceTicks(h.loop, dt, 1150); // m2_intro cutscene
  assert.equal(h.mission.stepIndex, 1);

  // Verify mid-mission autosave excludes active mission state
  const midSnap = extractSaveSnapshot({
    seed: SAVE_SEED,
    playTimeMs: 90000,
    wanted: h.wanted,
    delivery: h.delivery,
    settings: { lang: 'hr', quality: 'auto', sound: false, haptics: true },
    completedMissionIds: getCompletedMissionIds(h.mission),
  });
  assert.equal('stepIndex' in midSnap.missions, false);
  assert.equal('status' in midSnap.missions, false);
  assert.deepEqual(midSnap.missions.completedIds, ['mission_1']);
  const reloaded = validateAndParseSave(JSON.stringify(midSnap));
  assert.equal(reloaded.ok, true);
  const freshMission = createMissionRuntime();
  applySaveToGameState(reloaded.data, { wanted: createWantedState(), delivery: createDeliveryState(), mission: freshMission });
  assert.equal(freshMission.status, MISSION_STATES.IDLE);
  assert.deepEqual(getCompletedMissionIds(freshMission), ['mission_1']);

  // Reach café & watch confrontation cutscene
  h.player.x = MISSION_2.steps[1].target.x;
  h.player.z = MISSION_2.steps[1].target.z;
  h.loop.step(dt, false);
  assert.equal(h.mission.stepIndex, 2);
  advanceTicks(h.loop, dt, 1000);
  assert.equal(h.mission.stepIndex, 3); // ELIMINATE ambushers

  // Simulate hostile shootback damaging player + forcing WASTED retry (with fine!)
  for (let i = 0; i < 3000 && !h.combat.wasted; i++) {
    h.loop.step(dt, false);
  }
  assert.equal(h.combat.wasted, true, 'ambushers should waste idle exposed player');
  const wastedFine = completeWastedRespawn(h.combat, h.wanted);
  h.loop.notifyLawOutcome('wasted');
  assert.equal(h.mission.status, MISSION_STATES.FAILED);
  const walletAfterWasted = h.wanted.walletCents;
  assert.equal(walletAfterWasted, 67000 - wastedFine);

  h.loop.retryFailed();
  assert.equal(h.mission.status, MISSION_STATES.ACTIVE);
  assert.equal(h.mission.stepIndex, 2);
  assert.equal(h.wanted.walletCents, walletAfterWasted);
  assert.equal(h.combat.wasted, false);

  // Skip already-seen confrontation cutscene on retry -> eliminate all 3 ambushers -> getaway car
  h.loop.step(dt, false);
  assert.equal(h.loop.skipActiveCutscene(), true);
  h.loop.step(dt, false);
  assert.equal(h.mission.stepIndex, 3);
  for (let i = 0; i < h.missionActors.hostiles.length; i++) {
    const e = h.missionActors.hostiles[i];
    if (e.active) applyHostileShotDamage(e, 200, h.player.x, h.player.z);
  }
  h.loop.step(dt, false);
  assert.equal(h.mission.stepIndex, 4);

  h.player.mode = PLAYER_MODES.DRIVING;
  h.player.activeCarKind = 'mission';
  h.player.visible = false;
  h.loop.step(dt, false);
  assert.equal(h.mission.stepIndex, 5);
  assert.equal(h.wanted.status, WANTED_STATES.WANTED);
  assert.equal(h.wanted.level, 2);

  // Force BUSTED failure on escape -> fine applied -> retry keeps wallet deducted
  triggerBusted(h.wanted);
  const bustedFine = h.wanted.lastFineCents;
  completeBustedRespawn(h.wanted);
  h.loop.notifyLawOutcome('busted');
  assert.equal(h.mission.status, MISSION_STATES.FAILED);
  assert.equal(h.wanted.walletCents, walletAfterWasted - bustedFine);
  h.loop.retryFailed();
  assert.equal(h.mission.status, MISSION_STATES.ACTIVE);
  assert.equal(h.mission.stepIndex, 4);
  assert.equal(h.wanted.walletCents, walletAfterWasted - bustedFine);

  // Enter getaway car from checkpoint -> wanted level 2 armed -> escape -> drop-off -> outro -> +45000 c reward
  h.player.mode = PLAYER_MODES.DRIVING;
  h.player.activeCarKind = 'mission';
  h.player.visible = false;
  h.loop.step(dt, false);
  assert.equal(h.mission.stepIndex, 5);
  assert.equal(h.wanted.status, WANTED_STATES.WANTED);
  h.wanted.status = WANTED_STATES.CLEAN;
  h.wanted.level = 0;
  h.loop.step(dt, false);
  assert.equal(h.mission.stepIndex, 6);

  h.missionCar.x = MISSION_2.steps[6].target.x;
  h.missionCar.z = MISSION_2.steps[6].target.z;
  h.loop.step(dt, false);
  assert.equal(h.mission.stepIndex, 7);
  advanceTicks(h.loop, dt, 760);
  assert.equal(h.mission.status, MISSION_STATES.IDLE);
  assert.equal(h.mission.completedIds.has('mission_2'), true);
  assert.equal(h.wanted.walletCents, walletAfterWasted - bustedFine + 45000);
  assert.equal(h.delivery.completedSimTimes.length, 0, 'missions must not touch delivery diminishing counters');

  // Replay Mission 1 -> skip already-seen cutscene -> pays 0 c
  const walletBeforeReplay = h.wanted.walletCents;
  h.player.mode = PLAYER_MODES.ON_FOOT;
  h.player.activeCarKind = 'player';
  h.player.visible = true;
  h.player.x = MISSION_GIVER.x;
  h.player.z = MISSION_GIVER.z;
  assert.equal(h.loop.offerFromGiver(), true);
  assert.equal(h.loop.acceptOffered(), true);
  assert.equal(h.mission.missionId, 'mission_1');
  h.loop.step(dt, false);
  assert.equal(h.loop.skipActiveCutscene(), true, 'repeat view unlocks cutscene skip');
  h.loop.step(dt, false);
  h.player.mode = PLAYER_MODES.DRIVING;
  h.player.activeCarKind = 'mission';
  h.player.visible = false;
  h.loop.step(dt, false);
  h.missionCar.x = MISSION_1.steps[2].target.x;
  h.missionCar.z = MISSION_1.steps[2].target.z;
  h.loop.step(dt, false);
  advanceTicks(h.loop, dt, 700);
  h.missionCar.x = MISSION_1.steps[4].target.x;
  h.missionCar.z = MISSION_1.steps[4].target.z;
  h.loop.step(dt, false);
  assert.equal(h.loop.skipActiveCutscene(), true, 'm1_outro IS skippable on Mission 1 replay');
  h.loop.step(dt, false);
  assert.equal(h.mission.status, MISSION_STATES.IDLE);
  assert.equal(h.wanted.walletCents, walletBeforeReplay, 'replaying completed mission pays 0 cents');
});

test('3-minute (10,800-step) chaos simulation across missions, traffic, police, wanted, ragdolls & unstuck keeps zero NaNs and constant pools', () => {
  const h = createBotHarness();
  const dt = 1 / 60;
  const initTrafficLen = h.traffic.pool.length;
  const initPedLen = h.pedestrians.pool.length;
  const initCruisersLen = h.police.cruisers.length;
  const initHostilesLen = h.missionActors.hostiles.length;
  const initRagdollLen = h.ragdollPool.bodies.length;

  const t0 = performance.now();
  for (let tick = 0; tick < 10800; tick++) {
    // Periodically trigger offers, skips, driving, and combat states cleanly
    if (h.mission.status === MISSION_STATES.IDLE && tick % 900 === 10) {
      h.player.mode = PLAYER_MODES.ON_FOOT;
      h.player.activeCarKind = 'player';
      h.player.visible = true;
      h.player.x = MISSION_GIVER.x;
      h.player.z = MISSION_GIVER.z;
      h.loop.offerFromGiver();
      h.loop.acceptOffered();
    }
    if (h.loop.isCutscenePlaying()) {
      h.loop.step(dt, false);
      continue;
    }

    const activeCar = h.loop.getActiveDriveCar();
    const extraCar = h.loop.getOtherParkedCar();
    if (h.mission.status === MISSION_STATES.ACTIVE && h.mission.stepIndex === 3 && h.mission.missionId === 'mission_2') {
      for (let e = 0; e < h.missionActors.hostiles.length; e++) {
        if (tick % 45 === 0 && h.missionActors.hostiles[e].active) {
          applyHostileShotDamage(h.missionActors.hostiles[e], 60, h.player.x, h.player.z);
        }
      }
    }
    if (h.combat.health < 30) {
      h.combat.health = 100;
      h.combat.wasted = false;
    }

    const focus = { x: activeCar.x, z: activeCar.z };
    stepTraffic(h.traffic, dt, focus, activeCar, h.player, h.pedestrians, h.police);
    stepPedestrians(h.pedestrians, dt, focus, h.world.worldColliders, activeCar, h.player, h.traffic);
    const obs = stepPolice(h.police, dt, h.wanted, h.player, activeCar, h.world.worldColliders, h.traffic, h.camState, h.pedestrians);
    stepWanted(h.wanted, dt, obs);
    resolveAllVehicles({
      state: h.vehCollision, dt, playerCar: activeCar, traffic: h.traffic, police: h.police,
      vehicles: extraCar ? [extraCar] : null,
    });
    resolveCarsVsPedestrians(activeCar, h.traffic, h.pedestrians, null, h.police, null, extraCar, h.missionActors.hostiles);
    resolvePlayerVsAgents(h.player, h.traffic, h.pedestrians, h.police, activeCar, extraCar);
    stepRagdollPool(h.ragdollPool, dt, h.world.worldColliders, activeCar, h.traffic, h.police, 'high');
    stepDelivery(h.delivery, dt, h.player, activeCar, h.wanted, h.mission.status !== MISSION_STATES.IDLE);
    stepUnstuckMonitor(h.unstuck, activeCar, { throttle: 0, brake: 0, steer: 0 }, dt, false);
    h.loop.step(dt, false);

    assert.equal(Number.isFinite(h.player.x) && Number.isFinite(h.player.z), true);
    assert.equal(Number.isFinite(activeCar.x) && Number.isFinite(activeCar.z) && Number.isFinite(activeCar.speed), true);
    assert.equal(Number.isInteger(h.wanted.walletCents) && h.wanted.walletCents >= 0, true);
  }
  const elapsedMs = performance.now() - t0;

  assert.equal(h.traffic.pool.length, initTrafficLen);
  assert.equal(h.pedestrians.pool.length, initPedLen);
  assert.equal(h.police.cruisers.length, initCruisersLen);
  assert.equal(h.missionActors.hostiles.length, initHostilesLen);
  assert.equal(h.ragdollPool.bodies.length, initRagdollLen);
  assert.ok(elapsedMs < 3500, `10,800 chaos steps took ${elapsedMs.toFixed(1)} ms (expected < 3500 ms)`);
});

test('Mission 2 on-foot walk to cafe never fails abandon and ambush + escape never exceeds wanted level 2', () => {
  const h = createBotHarness();
  const dt = 1 / 60;
  h.player.x = MISSION_GIVER.x;
  h.player.z = MISSION_GIVER.z;
  assert.equal(h.loop.offerFromGiver(), true);
  assert.equal(h.loop.acceptOffered(), true);
  // Mission 1 first -> skip/complete quickly OR set cursor by accepting Mission 2 directly:
  h.loop.abandonCurrent();
  h.mission.completedIds.add('mission_1');
  assert.equal(h.loop.offerFromGiver(), true);
  assert.equal(h.loop.acceptOffered(), true);
  assert.equal(h.mission.missionId, 'mission_2');

  // Finish m2_intro cutscene -> now on step 1 m2_goto_cafe (GOTO on foot)
  advanceTicks(h.loop, dt, 1200);
  assert.equal(h.mission.stepIndex, 1);

  // Run > 170 m away from getaway car on foot -> must NOT abandon
  h.player.x = MISSION_2.steps[1].target.x;
  h.player.z = MISSION_2.steps[1].target.z;
  const distFromCar = Math.hypot(h.player.x - h.missionCar.x, h.player.z - h.missionCar.z);
  assert.ok(distFromCar > 160);
  h.loop.step(dt, false);
  assert.equal(h.mission.stepIndex, 2); // confrontation cutscene starts

  // Watch confrontation -> enter step 3 ELIMINATE
  advanceTicks(h.loop, dt, 1050);
  assert.equal(h.mission.stepIndex, 3);

  // Place a witness pedestrian nearby looking straight at the café
  h.pedestrians.pool[0].active = true;
  h.pedestrians.pool[0].state = 'ACTIVE';
  h.pedestrians.pool[0].x = 6.5;
  h.pedestrians.pool[0].z = -132.0;
  h.pedestrians.pool[0].heading = Math.PI;
  // Also place a police officer in aim direction behind hostile 0 to ensure hostile hit doesn't trigger SHOOT_POLICE
  h.police.officers[0].active = true;
  h.police.officers[0].state = 'ACTIVE';
  h.police.officers[0].x = 6.5;
  h.police.officers[0].z = -130.0;

  // Shoot all 3 hostile men repeatedly (multiple shots per hostile)
  for (let i = 0; i < h.missionActors.hostiles.length; i++) {
    const e = h.missionActors.hostiles[i];
    if (!e.active) continue;
    for (let k = 0; k < 3; k++) {
      reportPlayerShotCrime(
        h.crimes, h.wanted,
        { hitType: 'hostile', hitX: e.x, hitY: 1.0, hitZ: e.z },
        h.player.x, 1.4, h.player.z, 0, 0, 1, 80,
        h.pedestrians, h.police, h.world.buildingBoxes
      );
    }
    assert.ok(h.wanted.level <= 1, `Shooting hostiles added more than 1 star: ${h.wanted.level}`);
    applyHostileShotDamage(e, 200, h.player.x, h.player.z);
  }
  const levelBeforeComplete = h.wanted.level;
  h.loop.step(dt, false);
  assert.equal(h.mission.stepIndex, 4);
  assert.equal(h.wanted.level, levelBeforeComplete, 'Completing ELIMINATE step must never add an extra star');

  // Enter getaway car -> step 5 LOSE_WANTED -> wanted level must remain <= 2
  h.player.mode = PLAYER_MODES.DRIVING;
  h.player.activeCarKind = 'mission';
  h.player.visible = false;
  h.loop.step(dt, false);
  assert.equal(h.mission.stepIndex, 5);
  assert.ok(h.wanted.level >= 1 && h.wanted.level <= 2, `Expected wanted <= 2 in escape, got ${h.wanted.level}`);
});
