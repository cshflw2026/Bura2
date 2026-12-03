import test from 'node:test';
import assert from 'node:assert/strict';

import { createSeededRng } from '../src/rng.js';
import { DEFAULT_ROAD_GRAPH } from '../src/road-graph.js';
import { generateDistrictLayout } from '../src/district-layout.js';
import { createCarState, stepCarPhysics } from '../src/physics.js';
import { VEHICLE_CATALOG } from '../src/vehicles.js';
import { createPlayerState, PLAYER_MODES, PLAYER_CONFIG, stepPlayerOnFoot } from '../src/player.js';
import { createCameraState, createOnFootCameraState, updateChaseCamera } from '../src/camera.js';
import {
  WANTED_STATES,
  WANTED_CONFIG,
  ALLOWED_TRANSITIONS,
  createWantedState,
  registerWitnessedCrime,
  stepWanted,
  getSearchRadiusForLevel,
  transitionWanted,
} from '../src/wanted.js';
import {
  POLICE_CONFIG,
  createPoliceState,
  stepPolice,
  canAgentSeeTarget,
  getMaxCruiserSpeed,
} from '../src/police.js';
import { getLocationById, stepGarageHideout } from '../src/locations.js';
import { createMissionRuntime, offerMission, acceptMission } from '../src/missions.js';
import { MISSION_1 } from '../src/mission-definitions.js';

const DT = 1 / 60;

function runCarEscapeTrial(seed, initialLevel, maxTimeSec) {
  const layout = generateDistrictLayout(DEFAULT_ROAD_GRAPH, seed);
  const colliders = { boxes: layout.buildingBoxes, circles: layout.propColliders };
  const wanted = createWantedState();
  const police = createPoliceState(seed);
  const player = createPlayerState();
  const car = createCarState('starter');
  const rng = createSeededRng(seed);

  // Start on waterfront avenue with varied starting offset & heading north or south
  const dirNorth = rng.next() < 0.65;
  car.x = dirNorth ? -2.15 : 2.15;
  car.z = dirNorth ? rng.range(180, 295) : rng.range(-295, -180);
  car.heading = dirNorth ? Math.PI : 0;
  car.speed = rng.range(0, 8);
  player.mode = PLAYER_MODES.DRIVING;
  player.visible = false;
  const camState = createCameraState(car);

  for (let i = 0; i < initialLevel; i++) {
    registerWitnessedCrime(wanted, 1, car.x, car.z);
  }
  wanted.level = initialLevel;

  const gasInput = { steer: 0, throttle: 1, brake: 0, steerSensitivity: 100 };
  const maxSteps = Math.round(maxTimeSec / DT);
  let escaped = false;
  let elapsed = 0;

  for (let s = 0; s < maxSteps; s++) {
    // At boundaries, make a crisp U-turn onto opposite lane
    if (car.z <= -290 && Math.cos(car.heading) < 0) {
      car.heading = 0;
      car.x = 2.15;
    } else if (car.z >= 290 && Math.cos(car.heading) > 0) {
      car.heading = Math.PI;
      car.x = -2.15;
    }
    stepCarPhysics(car, gasInput, DT, colliders.boxes);
    updateChaseCamera(camState, car, DT, colliders.boxes, 420);
    const obs = stepPolice(police, DT, wanted, player, car, colliders, null, camState);
    assert.equal(obs.seenByPolice && (wanted.status === WANTED_STATES.CLEAN || wanted.status === WANTED_STATES.ESCAPED), false);
    stepWanted(wanted, DT, obs);
    elapsed += DT;
    if (wanted.status === WANTED_STATES.ESCAPED || wanted.status === WANTED_STATES.CLEAN) {
      escaped = true;
      break;
    }
  }
  return { escaped, elapsed, wanted };
}

test('police escape (a): starter car at level 3 escapes on straight road within 60 s in >= 90% of 100 trials', () => {
  let wins = 0;
  for (let trial = 0; trial < 100; trial++) {
    const res = runCarEscapeTrial(1000 + trial * 37, 3, 60);
    if (res.escaped) wins += 1;
  }
  assert.ok(wins >= 90, `Expected >= 90/100 L3 car escapes within 60 s, got ${wins}/100`);
});

test('police escape (c): starter car at level 1 escapes within 30 s in >= 95% of 100 trials', () => {
  let wins = 0;
  for (let trial = 0; trial < 100; trial++) {
    const res = runCarEscapeTrial(2000 + trial * 41, 1, 30);
    if (res.escaped) wins += 1;
  }
  assert.ok(wins >= 95, `Expected >= 95/100 L1 car escapes within 30 s, got ${wins}/100`);
});

test('police escape (b): on-foot player at level 2 breaking LoS behind building escapes within 60 s in >= 80% of 100 trials', () => {
  // Block A interior wall that separates waterfront from inland alley so breaking around corner blocks LoS
  const box = { minX: 10, maxX: 54, minY: 0, maxY: 16, minZ: -50, maxZ: 50 };
  const colliders = { boxes: [box], circles: [] };
  let wins = 0;

  for (let trial = 0; trial < 100; trial++) {
    const rng = createSeededRng(3000 + trial * 53);
    const wanted = createWantedState();
    const police = createPoliceState(3000 + trial * 53);
    const player = createPlayerState();
    const car = createCarState('starter');
    player.mode = PLAYER_MODES.ON_FOOT;
    player.visible = true;
    // Player slips around the north corner of the building onto the far east alley (x ~ 60)
    player.x = 6.5;
    player.z = rng.range(-56, -52);
    player.heading = Math.PI * 0.5;
    player.camYaw = Math.PI * 0.5;
    car.x = -2.15;
    car.z = player.z;
    const camState = createOnFootCameraState(player, colliders.boxes, car, null);

    registerWitnessedCrime(wanted, 2, 4.0, 0.0);
    wanted.level = 2;
    // Place an initial cruiser on the opposite west side of the building (blind/blocked)
    police.cruisers[0].active = true;
    police.cruisers[0].x = -2.15;
    police.cruisers[0].z = rng.range(10, 40);
    police.cruisers[0].lastSeenX = 4.0;
    police.cruisers[0].lastSeenZ = 0.0;

    let escaped = false;
    const steps = Math.round(60 / DT);
    for (let s = 0; s < steps; s++) {
      // Sprint behind building toward x = 95, z = 0 (out of sight & exiting search circle)
      const tx = s < 300 ? 66 : 165;
      const tz = s < 180 ? -54 : 0;
      const dx = tx - player.x;
      const dz = tz - player.z;
      const dist = Math.hypot(dx, dz);
      const footInput = {
        moveX: 0,
        moveY: dist > 1 ? 1 : 0,
        sprint: true,
        lookDeltaYaw: 0,
        lookDeltaPitch: 0,
      };
      if (dist > 0.5) player.camYaw = Math.atan2(dx, dz);
      stepPlayerOnFoot(player, footInput, DT, car, { boxes: colliders.boxes, circles: [] });
      Object.assign(camState, createOnFootCameraState(player, colliders.boxes, car, null));
      const obs = stepPolice(police, DT, wanted, player, car, colliders, null, camState);
      stepWanted(wanted, DT, obs);
      if (wanted.status === WANTED_STATES.ESCAPED || wanted.status === WANTED_STATES.CLEAN) {
        escaped = true;
        break;
      }
    }
    if (escaped) wins += 1;
  }

  assert.ok(wins >= 80, `Expected >= 80/100 L2 on-foot building-LoS escapes within 60 s, got ${wins}/100`);
});

test('police escape (d,e,f,g,h): never clears in sight, never faster than timer table, plain-view standstill stays wanted, SEARCHING spawns 0 units, state graph legal', () => {
  // (g) Legal state machine & no dead ends
  for (const st of Object.values(WANTED_STATES)) {
    assert.ok(ALLOWED_TRANSITIONS[st].length >= 1);
  }
  assert.throws(() => {
    const tmp = createWantedState();
    tmp.status = WANTED_STATES.WANTED;
    transitionWanted(tmp, WANTED_STATES.ESCAPED);
  }, /Illegal wanted transition/);

  // (e) No instant clear faster than timer table allows:
  // Level 1 minimum clear = 6s unseen + 3s (outside circle) = 9s, or +6s (inside circle) = 12s
  const wFast = createWantedState();
  registerWitnessedCrime(wFast, 1, 0, 0);
  for (let i = 0; i < Math.round(8.8 / DT); i++) {
    stepWanted(wFast, DT, { seenByPolice: false, allPoliceBeyondEscapeDist: true, playerX: 200, playerZ: 0 });
  }
  assert.equal(wFast.status, WANTED_STATES.SEARCHING);
  assert.equal(wFast.level, 1);
  // Stepping huge device-clock-like dt (e.g. +999s) must clamp to 0.05s and never instant-clear
  const wJump = createWantedState();
  registerWitnessedCrime(wJump, 1, 0, 0);
  stepWanted(wJump, 9999, { seenByPolice: false, allPoliceBeyondEscapeDist: true, playerX: 200, playerZ: 0 });
  assert.equal(wJump.status, WANTED_STATES.WANTED);
  assert.ok(wJump.unseenTimer <= 0.05001);

  // (d) & (f) Standing still in plain view for 60 s keeps wanted level & never clears while seen
  const wanted = createWantedState();
  const police = createPoliceState(777);
  const player = createPlayerState();
  const car = createCarState('starter');
  player.mode = PLAYER_MODES.ON_FOOT;
  player.visible = true;
  player.x = -6.0;
  player.z = 20.0;
  registerWitnessedCrime(wanted, 2, player.x, player.z);
  police.cruisers[0].active = true;
  police.cruisers[0].x = -2.15;
  police.cruisers[0].z = 40.0;
  police.cruisers[0].heading = Math.PI; // looking directly at player (20m away, 0 deg)

  for (let i = 0; i < Math.round(60 / DT); i++) {
    const obs = stepPolice(police, DT, wanted, player, car, { boxes: [], circles: [] });
    if (obs.seenByPolice) {
      assert.notEqual(wanted.status, WANTED_STATES.ESCAPED);
      assert.notEqual(wanted.status, WANTED_STATES.CLEAN);
    }
    stepWanted(wanted, DT, obs);
    // Keep player unbusted for standstill sight test
    police.officerBustTimer = 0;
    police.cruiserBustTimer = 0;
  }
  assert.equal(wanted.status, WANTED_STATES.WANTED);
  assert.ok(wanted.level >= 2);

  // (h) SEARCHING never spawns new police units
  const wSearch = createWantedState();
  const pSearch = createPoliceState(888);
  registerWitnessedCrime(wSearch, 3, 0, 0);
  wSearch.status = WANTED_STATES.SEARCHING;
  wSearch.level = 3;
  wSearch.searchRadius = getSearchRadiusForLevel(3);
  assert.equal(wSearch.searchRadius, 170);
  assert.equal(getSearchRadiusForLevel(1), 90);
  assert.equal(getSearchRadiusForLevel(2), 130);
  for (let i = 0; i < 600; i++) {
    stepPolice(pSearch, DT, wSearch, player, car, { boxes: [], circles: [] });
    assert.equal(pSearch.activeCruisers, 0, 'SEARCHING must never spawn new cruisers');
  }
});

test('sight model (60m/35m, 140 deg FOV, 360 <= 8m, building occlusion), speed caps, and Garage hideout work properly', () => {
  const wall = [{ minX: -2, maxX: 2, minY: 0, maxY: 6, minZ: 10, maxZ: 12 }];
  // Forward +Z (heading = 0): target straight ahead at +Z=50m visible, 65m too far, behind at -Z=20m unseen
  assert.equal(canAgentSeeTarget(0, 0, 0, 0, 50, 60, 140, 8, []), true);
  assert.equal(canAgentSeeTarget(0, 0, 0, 0, 65, 60, 140, 8, []), false);
  assert.equal(canAgentSeeTarget(0, 0, 0, 0, -20, 60, 140, 8, []), false);
  // 360 awareness within 8 m behind agent
  assert.equal(canAgentSeeTarget(0, 0, 0, 0, -6, 60, 140, 8, []), true);
  // Building occlusion
  assert.equal(canAgentSeeTarget(0, 0, 0, 0, 20, 60, 140, 8, wall), false);

  // Speed caps linked dynamically to starter & player sprint
  const starterTop = VEHICLE_CATALOG.starter.handling.maxForwardSpeed;
  assert.ok(Math.abs(getMaxCruiserSpeed(1) - starterTop * 0.85) < 1e-6);
  assert.ok(Math.abs(getMaxCruiserSpeed(2) - starterTop * 0.85) < 1e-6);
  assert.ok(Math.abs(getMaxCruiserSpeed(3) - starterTop * 0.90) < 1e-6);
  assert.ok(Math.abs(POLICE_CONFIG.officerRunSpeed - PLAYER_CONFIG.runSpeed * 0.90) < 1e-6);

  // Garage hideout: works in car OR on foot during SEARCHING outside mission; blocked in WANTED & during mission
  const garage = getLocationById('garage');
  const wHide = createWantedState();
  const pHide = createPlayerState();
  const cHide = createCarState('starter');
  registerWitnessedCrime(wHide, 2, 0, 0);

  // Move car next to Garage while still WANTED -> blocked
  pHide.mode = PLAYER_MODES.DRIVING;
  cHide.x = 4.1;
  cHide.z = garage.z;
  assert.equal(stepGarageHideout(wHide, pHide, cHide, null).triggered, false);
  assert.equal(wHide.status, WANTED_STATES.WANTED);

  // Transition to SEARCHING -> mission active blocks hideout
  wHide.status = WANTED_STATES.SEARCHING;
  const mission = createMissionRuntime();
  offerMission(mission, MISSION_1);
  acceptMission(mission);
  assert.equal(stepGarageHideout(wHide, pHide, cHide, mission).triggered, false);
  assert.equal(wHide.status, WANTED_STATES.SEARCHING);

  // Outside mission in SEARCHING with car -> clears wanted!
  assert.equal(stepGarageHideout(wHide, pHide, cHide, null).triggered, true);
  assert.equal(wHide.status, WANTED_STATES.ESCAPED);
  assert.equal(wHide.level, 0);

  // Also works on foot in SEARCHING
  const wFoot = createWantedState();
  registerWitnessedCrime(wFoot, 1, 0, 0);
  wFoot.status = WANTED_STATES.SEARCHING;
  pHide.mode = PLAYER_MODES.ON_FOOT;
  pHide.x = garage.x;
  pHide.z = garage.z;
  assert.equal(stepGarageHideout(wFoot, pHide, cHide, null).triggered, true);
  assert.equal(wFoot.status, WANTED_STATES.ESCAPED);
});
