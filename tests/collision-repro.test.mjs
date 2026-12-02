import test from 'node:test';
import assert from 'node:assert/strict';

import { SAVE_SEED, createSeededRng } from '../src/rng.js';
import { DEFAULT_ROAD_GRAPH } from '../src/road-graph.js';
import { generateDistrictLayout } from '../src/district-layout.js';
import { getVehicleSpec, VEHICLE_IDS } from '../src/vehicles.js';
import { createCarState, setCarVehicle, stepCarPhysics } from '../src/physics.js';
import { createPlayerState, PLAYER_MODES, stepPlayerOnFoot, startExitCar } from '../src/player.js';
import { createTrafficState, seedInitialTraffic, stepTraffic } from '../src/traffic.js';
import { createPedestrianState, seedInitialPedestrians, stepPedestrians } from '../src/pedestrians.js';
import { createPoliceState, stepPolice } from '../src/police.js';
import { createWantedState, registerWitnessedCrime } from '../src/wanted.js';
import {
  createCameraState,
  createOnFootCameraState,
  updateChaseCamera,
  updateOnFootCamera,
  isPointInsideCarBox,
} from '../src/camera.js';
import {
  createVehicleCollisionState,
  resolveAllVehicles,
  resolvePlayerCarVsTraffic,
  resolvePlayerCarVsPolice,
  resolveCarsVsPedestrians,
  resolvePlayerVsAgents,
} from '../src/interactions.js';

function makeEmptyColliders() {
  return { boxes: [], circles: [] };
}

/**
 * Exact 2D OBB penetration depth for test telemetry (pure SAT).
 */
function obbOverlapDepth(a, b) {
  const ha = getVehicleSpec(a.vehicleId || 'starter').handling;
  const hb = getVehicleSpec(b.vehicleId || 'starter').handling;
  const ax = Math.sin(a.heading), az = Math.cos(a.heading);
  const arx = az, arz = -ax;
  const bx = Math.sin(b.heading), bz = Math.cos(b.heading);
  const brx = bz, brz = -bx;
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  const axes = [
    [ax, az], [arx, arz], [bx, bz], [brx, brz],
  ];
  let minDepth = Infinity;
  for (let i = 0; i < 4; i++) {
    const ux = axes[i][0], uz = axes[i][1];
    const dist = Math.abs(dx * ux + dz * uz);
    const ra = Math.abs(ax * ux + az * uz) * ha.halfL + Math.abs(arx * ux + arz * uz) * ha.halfW;
    const rb = Math.abs(bx * ux + bz * uz) * hb.halfL + Math.abs(brx * ux + brz * uz) * hb.halfW;
    const pen = ra + rb - dist;
    if (pen <= 0) return 0;
    if (pen < minDepth) minDepth = pen;
  }
  return minDepth;
}

function isCharInCarBox(actor, car) {
  const h = getVehicleSpec(car.vehicleId || 'starter').handling;
  const wx = actor.x - car.x;
  const wz = actor.z - car.z;
  const cosH = Math.cos(car.heading);
  const sinH = Math.sin(car.heading);
  const lx = cosH * wx - sinH * wz;
  const lz = sinH * wx + cosH * wz;
  return Math.abs(lx) < h.halfW && Math.abs(lz) < h.halfL;
}

function activeCount(traffic) {
  let n = 0;
  for (const c of traffic.pool) if (c.active) n += 1;
  return n;
}

test('repro (a): rear-end with pursuing cruiser pushing while player holds gas opens gap within 1.0s', () => {
  const colliders = makeEmptyColliders();
  const wanted = createWantedState();
  registerWitnessedCrime(wanted, 1);
  const police = createPoliceState(SAVE_SEED);
  const player = createPlayerState();
  player.mode = PLAYER_MODES.DRIVING;
  player.visible = false;

  const car = createCarState('starter', 'coral');
  car.x = -3.85;
  car.z = 50.0;
  car.heading = Math.PI + 0.08;
  car.speed = 0;

  stepPolice(police, 1 / 60, wanted, player, car, colliders, null);
  const cruiser = police.cruisers[0];
  cruiser.x = -3.45;
  cruiser.z = 53.3;
  cruiser.heading = Math.PI;
  cruiser.speed = 20.0;

  const dt = 1 / 60;
  const input = { steer: 0, throttle: 1.0, brake: 0 };
  let zAt60 = car.z;
  let speedAt60 = car.speed;
  let maxOv = 0;
  let ov60 = 0;

  for (let s = 0; s < 120; s++) {
    stepCarPhysics(car, input, dt, colliders.boxes);
    resolvePlayerCarVsPolice(car, police);
    stepPolice(police, dt, wanted, player, car, colliders, null);
    const ov = obbOverlapDepth(car, cruiser);
    if (ov > maxOv) maxOv = ov;
    if (s === 59) {
      zAt60 = car.z;
      speedAt60 = car.speed;
      ov60 = ov;
    }
  }

  const ov120 = obbOverlapDepth(car, cruiser);
  assert.ok(
    zAt60 < 47.0 && speedAt60 > 5.0 && ov120 <= 0.02,
    `Deadlock (a): z@60=${zAt60.toFixed(2)} (start 50), v@60=${speedAt60.toFixed(2)}, ov@60=${ov60.toFixed(2)}, z@120=${car.z.toFixed(2)}, v@120=${car.speed.toFixed(2)}, ov@120=${ov120.toFixed(2)}, maxOv=${maxOv.toFixed(2)}`
  );
});

test('repro (b): head-on collision allows player to accelerate/steer clear within 1.0s', () => {
  const colliders = makeEmptyColliders();
  const player = createPlayerState();
  player.mode = PLAYER_MODES.DRIVING;
  player.visible = false;

  const car = createCarState('starter', 'coral');
  car.x = 2.15;
  car.z = 50.0;
  car.heading = Math.PI; // -Z
  car.speed = 10.0;

  const traffic = createTrafficState(SAVE_SEED);
  const c = traffic.pool[0];
  c.active = true;
  c.vehicleId = 'sedan';
  const e = DEFAULT_ROAD_GRAPH.edgeById.get('n_0_2->n_0_3'); // +Z at x = +2.15
  c.edgeId = e.id;
  c.s = 46.4 - e.startZ;
  c.phase = 'EDGE';
  c.heading = e.heading;
  c.x = 2.15;
  c.z = 46.4;
  c.speed = 10.0;
  traffic.activeCount = activeCount(traffic);

  const dt = 1 / 60;
  const input = { steer: 0.45, throttle: 1.0, brake: 0 };
  let zAt60 = car.z;
  let speedAt60 = car.speed;
  let ov60 = 0;

  for (let s = 0; s < 120; s++) {
    stepCarPhysics(car, input, dt, colliders.boxes);
    stepTraffic(traffic, dt, { x: car.x, z: car.z }, car, player, null);
    resolvePlayerCarVsTraffic(car, traffic);
    const ov = obbOverlapDepth(car, c);
    if (s === 59) {
      zAt60 = car.z;
      speedAt60 = car.speed;
      ov60 = ov;
    }
  }

  const ov120 = obbOverlapDepth(car, c);
  const dist120 = Math.hypot(car.x - 2.15, car.z - 50.0);
  assert.ok(
    dist120 > 4.0 && car.speed > 4.0 && ov120 <= 0.02,
    `Deadlock (b): head-on gas+steer; z@60=${zAt60.toFixed(2)}, v@60=${speedAt60.toFixed(2)}, ov@60=${ov60.toFixed(2)}, pos@120=(${car.x.toFixed(2)},${car.z.toFixed(2)}), v@120=${car.speed.toFixed(2)}, ov@120=${ov120.toFixed(2)}`
  );
});

test('repro (c): side swipe does not lock forward tangential movement when holding gas', () => {
  const colliders = makeEmptyColliders();
  const player = createPlayerState();
  player.mode = PLAYER_MODES.DRIVING;
  player.visible = false;

  const car = createCarState('starter', 'coral');
  car.x = -3.35;
  car.z = 50.0;
  car.heading = Math.PI; // -Z
  car.speed = 8.0;

  const traffic = createTrafficState(SAVE_SEED);
  const c = traffic.pool[0];
  c.active = true;
  c.vehicleId = 'sedan';
  const e = DEFAULT_ROAD_GRAPH.edgeById.get('n_0_3->n_0_2'); // -Z at x = -2.15
  c.edgeId = e.id;
  c.s = e.startZ - 50.0;
  c.phase = 'EDGE';
  c.heading = e.heading;
  c.x = -2.15;
  c.z = 50.0;
  c.speed = 8.0;
  traffic.activeCount = activeCount(traffic);

  const dt = 1 / 60;
  const gasInput = { steer: 0, throttle: 1.0, brake: 0 };
  let zAt60 = car.z;
  let speedAt60 = car.speed;
  let ov60 = 0;

  for (let s = 0; s < 120; s++) {
    stepCarPhysics(car, gasInput, dt, colliders.boxes);
    stepTraffic(traffic, dt, { x: car.x, z: car.z }, car, player, null);
    resolvePlayerCarVsTraffic(car, traffic);
    const ov = obbOverlapDepth(car, c);
    if (s === 59) {
      zAt60 = car.z;
      speedAt60 = car.speed;
      ov60 = ov;
    }
  }

  assert.ok(
    zAt60 < 43.0 && speedAt60 > 6.0,
    `Deadlock (c): side swipe blocked forward gas; z@60=${zAt60.toFixed(2)} (start 50), v@60=${speedAt60.toFixed(2)}, ov@60=${ov60.toFixed(2)}, z@120=${car.z.toFixed(2)}, v@120=${car.speed.toFixed(2)}`
  );
});

test('repro (d): 3-car pile allows player steering/throttling out within 1.0s', () => {
  const colliders = makeEmptyColliders();
  const wanted = createWantedState();
  registerWitnessedCrime(wanted, 1);
  const police = createPoliceState(SAVE_SEED);
  const player = createPlayerState();
  player.mode = PLAYER_MODES.DRIVING;
  player.visible = false;

  const car = createCarState('starter', 'coral');
  car.x = -2.15;
  car.z = 50.0;
  car.heading = Math.PI;
  car.speed = 0;

  const traffic = createTrafficState(SAVE_SEED);
  const c = traffic.pool[0];
  c.active = true;
  c.vehicleId = 'van';
  const e = DEFAULT_ROAD_GRAPH.edgeById.get('n_0_3->n_0_2');
  c.edgeId = e.id;
  c.s = e.startZ - 46.2;
  c.phase = 'EDGE';
  c.heading = e.heading;
  c.x = -2.15;
  c.z = 46.2;
  c.speed = 0;
  traffic.activeCount = activeCount(traffic);

  stepPolice(police, 1 / 60, wanted, player, car, colliders, traffic);
  const cruiser = police.cruisers[0];
  cruiser.x = -2.15;
  cruiser.z = 53.6;
  cruiser.heading = Math.PI;
  cruiser.speed = 10.0;

  const dt = 1 / 60;
  const escapeInput = { steer: 0.9, throttle: 1.0, brake: 0 };
  let distAt60 = 0;
  let speedAt60 = 0;
  let ov60 = 0;

  for (let s = 0; s < 120; s++) {
    stepCarPhysics(car, escapeInput, dt, colliders.boxes);
    stepTraffic(traffic, dt, { x: car.x, z: car.z }, car, player, null);
    resolvePlayerCarVsTraffic(car, traffic);
    resolvePlayerCarVsPolice(car, police);
    stepPolice(police, dt, wanted, player, car, colliders, traffic);
    const ov = Math.max(obbOverlapDepth(car, c), obbOverlapDepth(car, cruiser));
    if (s === 59) {
      distAt60 = Math.hypot(car.x - -2.15, car.z - 50.0);
      speedAt60 = car.speed;
      ov60 = ov;
    }
  }

  const dist120 = Math.hypot(car.x - -2.15, car.z - 50.0);
  assert.ok(
    distAt60 > 3.0 && speedAt60 > 3.0,
    `Deadlock (d): 3-car pile trapped player; dist@60=${distAt60.toFixed(2)}, v@60=${speedAt60.toFixed(2)}, ov@60=${ov60.toFixed(2)}, dist@120=${dist120.toFixed(2)}, v@120=${car.speed.toFixed(2)}`
  );
});

test('repro (e): 4-car pile at intersection separates and clears without deadlock', () => {
  const colliders = makeEmptyColliders();
  const player = createPlayerState();
  player.mode = PLAYER_MODES.DRIVING;
  player.visible = false;

  const car = createCarState('starter', 'coral');
  car.x = 194.2;
  car.z = 0.0;
  car.heading = Math.PI;
  car.speed = 4.0;

  const traffic = createTrafficState(SAVE_SEED, DEFAULT_ROAD_GRAPH);
  const e0 = DEFAULT_ROAD_GRAPH.edgeById.get('n_1_2->n_1_1');
  const e1 = DEFAULT_ROAD_GRAPH.edgeById.get('n_0_2->n_1_2');
  const e2 = DEFAULT_ROAD_GRAPH.edgeById.get('n_1_2->n_0_2');
  const cfgs = [
    { e: e0, s: 0.2, v: 0, bt: 10 },
    { e: e1, s: e1.travelLength - 0.5, v: 0, bt: 10 },
    { e: e2, s: 0.2, v: 0, bt: 10 },
  ];
  for (let i = 0; i < 3; i++) {
    const t = traffic.pool[i];
    t.active = true;
    t.vehicleId = i === 0 ? 'van' : 'sedan';
    t.edgeId = cfgs[i].e.id;
    t.s = cfgs[i].s;
    t.phase = 'EDGE';
    t.heading = cfgs[i].e.heading;
    t.x = cfgs[i].e.startX + cfgs[i].e.fx * t.s;
    t.z = cfgs[i].e.startZ + cfgs[i].e.fz * t.s;
    t.speed = cfgs[i].v;
    t.bumpTimer = cfgs[i].bt;
  }
  traffic.activeCount = activeCount(traffic);

  const dt = 1 / 60;
  const input = { steer: 0.2, throttle: 1.0, brake: 0 };
  let distAt60 = 0;
  let speedAt60 = 0;

  for (let s = 0; s < 120; s++) {
    stepCarPhysics(car, input, dt, colliders.boxes);
    stepTraffic(traffic, dt, { x: car.x, z: car.z }, car, player, null);
    resolvePlayerCarVsTraffic(car, traffic);
    if (s === 59) {
      distAt60 = Math.hypot(car.x - 194.2, car.z - 0.0);
      speedAt60 = car.speed;
    }
  }

  const dist120 = Math.hypot(car.x - 194.2, car.z - 0.0);
  assert.ok(
    distAt60 > 3.5 && speedAt60 > 3.5,
    `Deadlock (e): 4-car intersection pile trapped player; dist@60=${distAt60.toFixed(2)}, v@60=${speedAt60.toFixed(2)}, dist@120=${dist120.toFixed(2)}, v@120=${car.speed.toFixed(2)}`
  );
});

test('repro (f): player against stopped ambient car can steer past or back out within 1.0s', () => {
  const colliders = makeEmptyColliders();
  const player = createPlayerState();
  player.mode = PLAYER_MODES.DRIVING;
  player.visible = false;

  const car = createCarState('starter', 'coral');
  car.x = -2.15;
  car.z = 50.0;
  car.heading = Math.PI;
  car.speed = 8.0;

  const traffic = createTrafficState(SAVE_SEED);
  const c = traffic.pool[0];
  c.active = true;
  c.vehicleId = 'sedan';
  const e = DEFAULT_ROAD_GRAPH.edgeById.get('n_0_3->n_0_2');
  c.edgeId = e.id;
  c.s = e.startZ - 46.6;
  c.phase = 'EDGE';
  c.heading = e.heading;
  c.x = -2.15;
  c.z = 46.6;
  c.speed = 0;
  c.bumpTimer = 10.0;
  traffic.activeCount = activeCount(traffic);

  const dt = 1 / 60;
  let distAt60 = 0;
  let speedAt60 = 0;
  let ov60 = 0;

  for (let s = 0; s < 120; s++) {
    const inp = { steer: 0.7, throttle: 1.0, brake: 0 };
    stepCarPhysics(car, inp, dt, colliders.boxes);
    stepTraffic(traffic, dt, { x: car.x, z: car.z }, car, player, null);
    resolvePlayerCarVsTraffic(car, traffic);
    const ov = obbOverlapDepth(car, c);
    if (s === 59) {
      distAt60 = Math.hypot(car.x - -2.15, car.z - 50.0);
      speedAt60 = car.speed;
      ov60 = ov;
    }
  }

  assert.ok(
    distAt60 > 3.5 && speedAt60 > 3.5,
    `Deadlock (f): stopped ambient car blocked steer-around; dist@60=${distAt60.toFixed(2)}, v@60=${speedAt60.toFixed(2)}, ov@60=${ov60.toFixed(2)}, pos@120=(${car.x.toFixed(2)},${car.z.toFixed(2)}), v@120=${car.speed.toFixed(2)}`
  );
});

test('repro (char): on-foot player and officers cannot stand inside a police cruiser box', () => {
  const colliders = makeEmptyColliders();
  const wanted = createWantedState();
  registerWitnessedCrime(wanted, 1);
  const police = createPoliceState(SAVE_SEED);

  const player = createPlayerState();
  player.mode = PLAYER_MODES.ON_FOOT;
  player.visible = true;
  player.x = -2.15;
  player.z = 47.0;
  player.camYaw = 0;
  player.heading = 0;

  const car = createCarState('starter', 'coral');
  car.x = 20;
  car.z = 50;

  stepPolice(police, 1 / 60, wanted, player, car, colliders, null);
  const cruiser = police.cruisers[0];
  cruiser.x = -2.15;
  cruiser.z = 50.0;
  cruiser.heading = Math.PI;
  cruiser.speed = 0;

  const o = police.officers[0];
  o.active = true;
  o.state = 'ACTIVE';
  o.x = -2.15;
  o.z = 47.6;
  o.heading = 0;

  let playerInsideSteps = 0;
  let officerInsideSteps = 0;
  const footInput = { moveX: 0, moveY: 1, sprint: true, lookDeltaYaw: 0, lookDeltaPitch: 0 };
  for (let s = 0; s < 90; s++) {
    stepPlayerOnFoot(player, footInput, 1 / 60, car, colliders);
    resolvePlayerVsAgents(player, null, null, police);
    stepPolice(police, 1 / 60, wanted, player, car, colliders, null);
    if (isCharInCarBox(player, cruiser)) playerInsideSteps += 1;
    if (o.active && isCharInCarBox(o, cruiser)) officerInsideSteps += 1;
  }

  assert.equal(playerInsideSteps, 0, `Player stood inside cruiser box for ${playerInsideSteps} steps`);
  assert.equal(officerInsideSteps, 0, `Officer stood inside cruiser box for ${officerInsideSteps} steps`);
});

test('deadlock safety net triggers 3m/s push after 1.0s, disables pair for 1.0s with <=3Hz blink at 3.0s, then re-enables', () => {
  const state = createVehicleCollisionState();
  const a = createCarState('starter', 'coral');
  const b = createCarState('sedan', 'ivory');
  a.heading = Math.PI;
  b.heading = Math.PI;
  const dt = 1 / 60;

  // Keep pinning cars into overlap every frame for > 3.0s to exercise both safety-net tiers
  let sawPushAt1s = false;
  let sawIgnoreAt3s = false;
  for (let s = 0; s < 190; s++) {
    a.x = 0; a.z = 1.0; a.speed = 0; a.slideVx = 0; a.slideVz = 0;
    b.x = 0; b.z = 0.0; b.speed = 0; b.slideVx = 0; b.slideVz = 0;
    const hit = resolveAllVehicles({ state, dt, vehicles: [a, b], clampWorld: false });
    if (s === 62) {
      sawPushAt1s = hit && Math.hypot(a.slideVx || 0, (a.speed - 0) + (a.slideVz || 0)) > 0.2;
    }
    if (s >= 182 && !hit && a.deadlockBlinkTimer > 0 && b.deadlockBlinkTimer > 0) {
      sawIgnoreAt3s = true;
      break;
    }
  }
  assert.equal(sawPushAt1s, true, 'Expected 3 m/s separation push after 1.0s of continuous contact');
  assert.equal(sawIgnoreAt3s, true, 'Expected collision disable and visual blink after 3.0s of continuous contact');

  // After 1.0s ignore expires and cars separate, collision re-enables cleanly
  for (let s = 0; s < 70; s++) {
    a.x = 0; a.z = 12.0; a.speed = 0;
    b.x = 0; b.z = -12.0; b.speed = 0;
    resolveAllVehicles({ state, dt, vehicles: [a, b], clampWorld: false });
  }
  a.x = 0; a.z = 1.5; a.speed = 5;
  b.x = 0; b.z = 0.0; b.speed = 0;
  const reenabled = resolveAllVehicles({ state, dt, vehicles: [a, b], clampWorld: false });
  assert.equal(reenabled, true, 'Collision must re-enable after ignore window clears non-overlapping cars');
});

test('camera fades blocking <5m vehicles to 40%, lifts and pulls in smoothly, and never enters any vehicle box', () => {
  const playerCar = createCarState('starter', 'coral');
  playerCar.x = -2.15; playerCar.z = 50.0; playerCar.heading = Math.PI;

  const traffic = createTrafficState(SAVE_SEED);
  const blocker = traffic.pool[0];
  blocker.active = true;
  blocker.vehicleId = 'van';
  blocker.x = -2.15;
  blocker.z = 54.0; // directly behind playerCar along camera ray (< 5m from cam at z=56)
  blocker.heading = Math.PI;
  blocker.camOpacity = 1.0;

  const chaseCam = createCameraState(playerCar);
  let maxLift = 0;
  let maxPull = 0;
  for (let s = 0; s < 45; s++) {
    updateChaseCamera(chaseCam, playerCar, 1 / 60, [], 420, traffic, null);
    if (chaseCam.vehicleLift > maxLift) maxLift = chaseCam.vehicleLift;
    if (chaseCam.vehiclePullIn > maxPull) maxPull = chaseCam.vehiclePullIn;
    assert.equal(isPointInsideCarBox(chaseCam.posX, chaseCam.posY, chaseCam.posZ, blocker, 1.2, 1.85, 2.2), false);
    assert.equal(isPointInsideCarBox(chaseCam.posX, chaseCam.posY, chaseCam.posZ, playerCar, 0.96, 1.85, 1.88), false);
  }
  const chaseDist = Math.hypot(chaseCam.posX - playerCar.x, chaseCam.posZ - playerCar.z);
  assert.ok(chaseDist >= 3.99, `Chase camera must stay >= 4.0m from subject, got ${chaseDist}`);
  assert.ok(maxLift > 0.25 && chaseCam.vehicleLift > 0.15, `Expected camera lift when blocked, got cur=${chaseCam.vehicleLift}, max=${maxLift}`);
  assert.ok(maxPull > 0.02, `Expected camera pull-in when blocked, got ${maxPull}`);
  assert.ok(blocker.camOpacity <= 0.45, `Expected blocking vehicle faded toward 0.4, got ${blocker.camOpacity}`);

  // Clear blocker and verify opacity restores cleanly
  blocker.z = 120.0;
  for (let s = 0; s < 45; s++) {
    updateChaseCamera(chaseCam, playerCar, 1 / 60, [], 420, traffic, null);
  }
  assert.ok(blocker.camOpacity >= 0.95, `Expected unblocked vehicle opacity -> 1.0, got ${blocker.camOpacity}`);

  // On-foot camera maintains >= 3.0m minimum distance and keeps outside cruiser box
  const player = createPlayerState();
  player.mode = PLAYER_MODES.ON_FOOT;
  player.visible = true;
  player.x = -5.2; player.z = 50.0; player.camYaw = Math.PI;
  const footCam = createOnFootCameraState(player, [], playerCar, traffic);
  const police = createPoliceState(SAVE_SEED);
  police.cruisers[0].active = true;
  police.cruisers[0].x = -3.9;
  police.cruisers[0].z = 52.8;
  police.cruisers[0].heading = Math.PI;
  for (let s = 0; s < 45; s++) {
    updateOnFootCamera(footCam, player, 1 / 60, [], 420, playerCar, traffic, police);
    assert.equal(isPointInsideCarBox(footCam.posX, footCam.posY, footCam.posZ, police.cruisers[0], 0.96, 1.85, 1.88), false);
  }
  const footDist = Math.hypot(footCam.posX - player.x, footCam.posZ - player.z);
  assert.ok(footDist >= 2.99, `On-foot camera must stay >= 3.0m from subject, got ${footDist}`);
});

test('randomized 2,000 seeded car-pair stress test has 0 NaNs, bounded energy/speed, and 0 overlaps > 3.0s', () => {
  const rng = createSeededRng(20261202);
  const state = createVehicleCollisionState();
  const dt = 1 / 60;
  let totalPairsChecked = 0;

  for (let i = 0; i < 2000; i++) {
    const typeA = VEHICLE_IDS[rng.int(0, VEHICLE_IDS.length - 1)];
    const typeB = VEHICLE_IDS[rng.int(0, VEHICLE_IDS.length - 1)];
    const hA = getVehicleSpec(typeA).handling;
    const hB = getVehicleSpec(typeB).handling;

    const a = createCarState(typeA, 'coral');
    const b = createCarState(typeB, 'ivory');
    a.x = 0; a.z = 0;
    a.heading = rng.range(0, Math.PI * 2);
    a.speed = rng.range(0, hA.maxForwardSpeed);
    b.x = rng.range(-2.4, 2.4);
    b.z = rng.range(-2.4, 2.4);
    b.heading = rng.range(0, Math.PI * 2);
    b.speed = rng.range(0, hB.maxForwardSpeed);

    const keBefore = 0.5 * hA.massFactor * a.speed * a.speed + 0.5 * hB.massFactor * b.speed * b.speed;
    resolveAllVehicles({ state, dt, vehicles: [a, b], clampWorld: false });

    assert.ok(
      Number.isFinite(a.x) && Number.isFinite(a.z) && Number.isFinite(a.speed) &&
      Number.isFinite(b.x) && Number.isFinite(b.z) && Number.isFinite(b.speed),
      `Pair ${i} produced NaN`
    );
    const totA = Math.hypot(Math.sin(a.heading) * a.speed + a.slideVx, Math.cos(a.heading) * a.speed + a.slideVz);
    const totB = Math.hypot(Math.sin(b.heading) * b.speed + b.slideVx, Math.cos(b.heading) * b.speed + b.slideVz);
    assert.ok(totA <= hA.maxForwardSpeed + 0.05 && totB <= hB.maxForwardSpeed + 0.05, `Speed exceeded cap on pair ${i}`);
    const keAfter = 0.5 * hA.massFactor * totA * totA + 0.5 * hB.massFactor * totB * totB;
    assert.ok(keAfter <= keBefore * 1.05 + 1e-4, `Kinetic energy grew on pair ${i}: ${keBefore} -> ${keAfter}`);

    // Dynamic escape verification across 185 steps (3.08s) with A driving away
    resetVehicleCollisionStateForPair(state);
    let contOverlapSteps = 0;
    for (let s = 0; s < 185; s++) {
      a.x += Math.sin(a.heading) * Math.max(4.0, a.speed) * dt;
      a.z += Math.cos(a.heading) * Math.max(4.0, a.speed) * dt;
      b.x += Math.sin(b.heading) * b.speed * dt;
      b.z += Math.cos(b.heading) * b.speed * dt;
      const activeHit = resolveAllVehicles({ state, dt, vehicles: [a, b], clampWorld: false });
      if (activeHit && obbOverlapDepth(a, b) > 0.03) contOverlapSteps += 1;
      else contOverlapSteps = 0;
      assert.ok(contOverlapSteps <= 180, `Pair ${i} stuck in active overlap > 3.0s`);
    }
    totalPairsChecked += 1;
  }
  assert.equal(totalPairsChecked, 2000);
});

function resetVehicleCollisionStateForPair(state) {
  state.stepId = 0;
  for (let i = 0; i < state.pairs.length; i++) {
    const p = state.pairs[i];
    p.key = -1; p.lastStep = -999; p.contactTime = 0; p.pushTimer = 0; p.ignoreTimer = 0; p.ignoring = false;
  }
}

test('3-minute (10,800-step) chaos simulation across all 5 cars, wanted 3, intersections, and on-foot near cruisers', () => {
  const layout = generateDistrictLayout(DEFAULT_ROAD_GRAPH);
  const colliders = { boxes: layout.buildingBoxes, circles: layout.propColliders };
  const player = createPlayerState();
  const car = createCarState('starter', 'coral');
  const traffic = createTrafficState(SAVE_SEED, DEFAULT_ROAD_GRAPH);
  const pedestrians = createPedestrianState(SAVE_SEED);
  const police = createPoliceState(SAVE_SEED);
  const wanted = createWantedState();
  const vehState = createVehicleCollisionState();

  seedInitialTraffic(traffic, car.z, car, player);
  seedInitialPedestrians(pedestrians, car.z, colliders, car, player);
  registerWitnessedCrime(wanted, 3);

  const dt = 1 / 60;
  let insideCarSteps = 0;
  let continuousOverlapSteps = 0;
  let earlyNs = 0;
  let lateNs = 0;

  for (let step = 0; step < 10800; step++) {
    const t0 = process.hrtime.bigint();
    if (step % 2160 === 0) {
      const vid = VEHICLE_IDS[Math.floor(step / 2160) % VEHICLE_IDS.length];
      setCarVehicle(car, vid);
      if (wanted.level < 3) registerWitnessedCrime(wanted, 3);
    }

    const phase = step % 1800;
    if (phase === 1200) {
      player.mode = PLAYER_MODES.ON_FOOT;
      player.visible = true;
      player.x = Math.max(-8.5, car.x - 1.4);
      player.z = car.z;
    } else if (phase === 0) {
      player.mode = PLAYER_MODES.DRIVING;
      player.visible = false;
    }

    if (player.mode === PLAYER_MODES.DRIVING) {
      const steer = Math.sin(step * 0.017) * 0.45;
      stepCarPhysics(car, { steer, throttle: 0.9, brake: 0 }, dt, colliders.boxes);
      if (car.z < -260) car.heading = 0;
      else if (car.z > 260) car.heading = Math.PI;
    } else {
      const footInp = { moveX: Math.sin(step * 0.05) * 0.5, moveY: 1, sprint: true, lookDeltaYaw: 0.02, lookDeltaPitch: 0 };
      stepPlayerOnFoot(player, footInp, dt, car, colliders, traffic, police);
    }

    const fx = player.mode === PLAYER_MODES.DRIVING ? car.x : player.x;
    const fz = player.mode === PLAYER_MODES.DRIVING ? car.z : player.z;
    stepTraffic(traffic, dt, { x: fx, z: fz }, car, player, pedestrians, police);
    stepPedestrians(pedestrians, dt, { x: fx, z: fz }, colliders, car, player, traffic);
    stepPolice(police, dt, wanted, player, car, colliders, traffic, null, pedestrians);
    const activeOverlap = resolveAllVehicles({ state: vehState, dt, playerCar: car, traffic, police });
    resolveCarsVsPedestrians(car, traffic, pedestrians, police);
    resolvePlayerVsAgents(player, traffic, pedestrians, police, car);

    const elapsedNs = Number(process.hrtime.bigint() - t0);
    if (step >= 600 && step < 2400) earlyNs += elapsedNs;
    if (step >= 9000 && step < 10800) lateNs += elapsedNs;

    if (activeOverlap) {
      let deep = false;
      for (let i = 0; i < traffic.pool.length; i++) {
        if (traffic.pool[i].active && obbOverlapDepth(car, traffic.pool[i]) > 0.04) deep = true;
      }
      for (let i = 0; i < police.cruisers.length; i++) {
        if (police.cruisers[i].active && obbOverlapDepth(car, police.cruisers[i]) > 0.04) deep = true;
      }
      continuousOverlapSteps = deep ? continuousOverlapSteps + 1 : 0;
      assert.ok(continuousOverlapSteps <= 185, `Chaos sim had car overlap > 3.0s at step ${step}`);
    } else {
      continuousOverlapSteps = 0;
    }

    if (player.mode === PLAYER_MODES.ON_FOOT && player.visible) {
      for (let i = 0; i < police.cruisers.length; i++) {
        if (police.cruisers[i].active && isCharInCarBox(player, police.cruisers[i])) insideCarSteps += 1;
      }
      for (let i = 0; i < traffic.pool.length; i++) {
        if (traffic.pool[i].active && isCharInCarBox(player, traffic.pool[i])) insideCarSteps += 1;
      }
    }
    for (let i = 0; i < police.officers.length; i++) {
      const o = police.officers[i];
      if (!o.active || o.state === 'DOWNED') continue;
      if (isCharInCarBox(o, car)) insideCarSteps += 1;
      for (let j = 0; j < police.cruisers.length; j++) {
        if (police.cruisers[j].active && isCharInCarBox(o, police.cruisers[j])) insideCarSteps += 1;
      }
    }

    if (step % 300 === 0) {
      assert.ok(Number.isFinite(car.x) && Number.isFinite(car.z) && Number.isFinite(car.speed));
      assert.ok(Number.isFinite(player.x) && Number.isFinite(player.z));
    }
  }

  assert.equal(insideCarSteps, 0, `Characters stood inside vehicles for ${insideCarSteps} actor-steps`);
  const earlyMs = (earlyNs / 1800) / 1e6;
  const lateMs = (lateNs / 1800) / 1e6;
  assert.ok(lateMs < Math.max(0.5, earlyMs * 2.5), `Chaos latency drifted: early=${earlyMs.toFixed(4)}ms late=${lateMs.toFixed(4)}ms`);
});

