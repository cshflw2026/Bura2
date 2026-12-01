import test from 'node:test';
import assert from 'node:assert/strict';

import { createCarState, WORLD_BOUNDS } from '../src/physics.js';
import {
  PLAYER_MODES,
  PLAYER_CONFIG,
  createPlayerState,
  resetPlayerState,
  getGroundHeightAt,
  computeDoorPositions,
  canEnterCar,
  canExitCar,
  isSpotFree,
  stepPlayerOnFoot,
  startEnterCar,
  startExitCar,
  stepPlayerTransition,
  findValidExitSpot,
} from '../src/player.js';
import {
  ON_FOOT_CAM_CONFIG,
  createCameraState,
  createOnFootCameraState,
  updateChaseCamera,
  updateOnFootCamera,
} from '../src/camera.js';
import { createTrafficState } from '../src/traffic.js';

const TEST_WORLD = {
  boxes: [
    { minX: 9.0, maxX: 19.0, minY: 0, maxY: 12, minZ: 40, maxZ: 60 },
    { minX: -10.2, maxX: 9.8, minY: -0.1, maxY: 1.0, minZ: -126.25, maxZ: -121.75 },
  ],
  circles: [
    { x: -5.05, z: 92, r: 0.35 },
    { x: -8.8, z: 78, r: 0.55 },
  ],
};

test('player walks, runs, turns smoothly toward movement, and respects ground height', () => {
  const car = createCarState();
  const player = createPlayerState();

  assert.equal(player.mode, PLAYER_MODES.ON_FOOT);
  assert.equal(player.visible, true);
  assert.equal(getGroundHeightAt(player.x, player.z), 0.12);
  assert.equal(getGroundHeightAt(-12, 50), null); // Sea is unwalkable

  // Walk forward relative to camera yaw
  player.camYaw = Math.PI;
  player.heading = Math.PI;
  for (let i = 0; i < 45; i++) {
    stepPlayerOnFoot(player, { moveX: 0, moveY: 1, sprint: false }, 1 / 60, car, TEST_WORLD);
  }
  assert.ok(player.speed > 3.2 && player.speed <= PLAYER_CONFIG.walkSpeed + 0.05);

  // Sprint increases speed up to runSpeed
  for (let i = 0; i < 45; i++) {
    stepPlayerOnFoot(player, { moveX: 0, moveY: 1, sprint: true }, 1 / 60, car, TEST_WORLD);
  }
  assert.ok(player.speed > 5.8 && player.speed <= PLAYER_CONFIG.runSpeed + 0.05);

  // Strafe right turns character heading smoothly toward +X
  const prevH = player.heading;
  for (let i = 0; i < 30; i++) {
    stepPlayerOnFoot(player, { moveX: 1, moveY: 0, sprint: false }, 1 / 60, car, TEST_WORLD);
  }
  assert.notEqual(player.heading, prevH);
  assert.ok(Math.sin(player.heading) > 0.7, `Expected heading toward +X, got sin=${Math.sin(player.heading)}`);

  // Stepping onto road lowers y smoothly toward 0.0
  assert.equal(getGroundHeightAt(0, 80), 0.0);

  resetPlayerState(player);
  assert.equal(player.speed, 0);
  assert.equal(player.mode, PLAYER_MODES.ON_FOOT);
});

test('player cannot walk through buildings, props, car, or into the sea', () => {
  const car = createCarState();
  const player = createPlayerState();

  // Push straight into the sea (-X)
  player.camYaw = Math.PI;
  player.x = -9.5;
  player.z = 82;
  for (let i = 0; i < 60; i++) {
    stepPlayerOnFoot(player, { moveX: -1, moveY: 0, sprint: true }, 1 / 60, car, TEST_WORLD);
  }
  assert.ok(player.x >= PLAYER_CONFIG.seaWallMinX - 1e-6, `Player entered sea: x=${player.x}`);
  assert.notEqual(getGroundHeightAt(player.x, player.z), null);

  // Push straight into a building on +X
  player.x = 8.4;
  player.z = 50;
  for (let i = 0; i < 60; i++) {
    stepPlayerOnFoot(player, { moveX: 1, moveY: 0, sprint: true }, 1 / 60, car, TEST_WORLD);
  }
  assert.ok(player.x <= 9.0 - PLAYER_CONFIG.radius + 0.02, `Player clipped building: x=${player.x}`);

  // Push against parked car
  player.x = car.x - 1.5;
  player.z = car.z;
  for (let i = 0; i < 45; i++) {
    stepPlayerOnFoot(player, { moveX: 1, moveY: 0, sprint: false }, 1 / 60, car, TEST_WORLD);
  }
  assert.ok(Math.abs(player.x - car.x) >= 1.25, `Player overlapped car body: dx=${player.x - car.x}`);

  // Push against lamp post circle
  player.x = -5.05;
  player.z = 91.2;
  for (let i = 0; i < 30; i++) {
    stepPlayerOnFoot(player, { moveX: 0, moveY: -1, sprint: false }, 1 / 60, car, TEST_WORLD);
  }
  const distLamp = Math.hypot(player.x - -5.05, player.z - 92);
  assert.ok(distLamp >= 0.35 + PLAYER_CONFIG.radius - 0.02, `Player clipped lamp: d=${distLamp}`);
});

test('enter prompt activates <= 2.5m of door and exit avoids walls/sea', () => {
  const car = createCarState();
  const player = createPlayerState();
  const doors = computeDoorPositions(car, player);

  // Farther than 2.5m -> cannot enter
  player.x = doors.driverX - 2.7;
  player.z = doors.driverZ;
  assert.equal(canEnterCar(player, car), false);

  // Within 2.5m -> can enter
  player.x = doors.driverX - 1.8;
  player.z = doors.driverZ;
  assert.equal(canEnterCar(player, car), true);

  // Near seawall with obstacle on driver side -> exit chooses free valid spot
  car.x = WORLD_BOUNDS.roadMinX;
  car.z = 80;
  const blockedWorld = {
    boxes: [
      { minX: -12, maxX: -4.8, minY: 0, maxY: 4, minZ: 76, maxZ: 84 },
    ],
    circles: [],
  };
  const spot = findValidExitSpot(car, blockedWorld);
  assert.equal(spot.valid, true);
  assert.equal(isSpotFree(spot.x, spot.z, PLAYER_CONFIG.radius, blockedWorld, car, false), true);
  assert.notEqual(getGroundHeightAt(spot.x, spot.z), null);
});

test('entering and exiting the car 20 times consecutively leaves zero broken state', () => {
  const car = createCarState();
  const player = createPlayerState();
  const cam = createOnFootCameraState(player, TEST_WORLD.boxes);

  for (let cycle = 0; cycle < 20; cycle++) {
    // Walk close enough to driver door if needed
    const doors = computeDoorPositions(car, player);
    if (doors.minDist > PLAYER_CONFIG.enterRadius) {
      player.x = doors.driverX - 1.2;
      player.z = doors.driverZ;
    }

    assert.equal(player.mode, PLAYER_MODES.ON_FOOT, `Cycle ${cycle}: expected ON_FOOT`);
    assert.equal(canEnterCar(player, car), true, `Cycle ${cycle}: should be able to enter`);

    const entered = startEnterCar(player, car, cam);
    assert.equal(entered, true, `Cycle ${cycle}: startEnterCar failed`);
    assert.equal(player.mode, PLAYER_MODES.ENTERING);

    for (let f = 0; f < 45; f++) {
      stepPlayerTransition(player, 1 / 60, car, TEST_WORLD);
    }
    assert.equal(player.mode, PLAYER_MODES.DRIVING, `Cycle ${cycle}: expected DRIVING after blend`);
    assert.equal(player.visible, false, `Cycle ${cycle}: player must be hidden while driving`);
    assert.equal(canExitCar(player, car), true, `Cycle ${cycle}: should be able to exit stopped car`);

    const exited = startExitCar(player, car, cam, TEST_WORLD);
    assert.equal(exited, true, `Cycle ${cycle}: startExitCar failed`);
    assert.equal(player.mode, PLAYER_MODES.EXITING);

    for (let f = 0; f < 45; f++) {
      stepPlayerTransition(player, 1 / 60, car, TEST_WORLD);
    }
    assert.equal(player.mode, PLAYER_MODES.ON_FOOT, `Cycle ${cycle}: expected ON_FOOT after exit`);
    assert.equal(player.visible, true, `Cycle ${cycle}: player must be visible after exit`);
    assert.ok(Number.isFinite(player.x) && Number.isFinite(player.y) && Number.isFinite(player.z));
    assert.notEqual(getGroundHeightAt(player.x, player.z), null, `Cycle ${cycle}: invalid exit ground`);
    assert.equal(isSpotFree(player.x, player.z, PLAYER_CONFIG.radius - 0.02, TEST_WORLD, car, false), true);
  }
});

test('on-foot camera stays ~3.5m behind / ~1.6m up, clamps pitch, and pulls in before walls', () => {
  const player = createPlayerState();
  player.x = 6.5;
  player.z = 50;
  player.camYaw = Math.PI;
  const cam = createOnFootCameraState(player, []);

  const distXZ = Math.hypot(
    cam.posX - (player.x + ON_FOOT_CAM_CONFIG.shoulderOffset),
    cam.posZ - player.z
  );
  assert.ok(Math.abs(distXZ - 3.5) < 0.25, `Expected ~3.5m follow distance, got ${distXZ}`);
  assert.ok(cam.posY > 1.4 && cam.posY < 2.2, `Expected ~1.6m-1.9m height, got ${cam.posY}`);

  // Pitch clamps smoothly
  for (let i = 0; i < 40; i++) {
    stepPlayerOnFoot(player, { lookDeltaPitch: 0.2 }, 1 / 60, null, TEST_WORLD);
  }
  assert.ok(player.camPitch <= 0.52 + 1e-6);

  // Building wall directly behind player pulls camera inside safe corridor
  const boxes = [{ minX: -2, maxX: 12, minY: 0, maxY: 12, minZ: 51.8, maxZ: 60 }];
  for (let i = 0; i < 60; i++) {
    updateOnFootCamera(cam, player, 1 / 60, boxes);
  }
  assert.ok(cam.posZ < boxes[0].minZ, `On-foot camera clipped wall: posZ=${cam.posZ}`);
});

test('camera pulls in smoothly when player car or ambient traffic comes between camera and subject', () => {
  const car = createCarState();
  car.x = -1.4;
  car.z = 53.0;
  car.heading = Math.PI;

  // Player standing near parked car looking across it (desired camera at z~55 would sit inside car)
  const player = createPlayerState();
  player.x = -2.95;
  player.z = 49.8;
  player.camYaw = Math.PI;
  player.camPitch = 0.0;
  const cam = createOnFootCameraState(player, [], null, null);
  assert.ok(cam.posZ > 52.0); // Without vehicle clamp it sits near z=53.3 inside car bounds

  for (let i = 0; i < 45; i++) {
    updateOnFootCamera(cam, player, 1 / 60, [], 8.5, car, null);
  }
  assert.ok(cam.posZ < car.z - 1.9, `On-foot camera clipped into parked car: posZ=${cam.posZ}, carZ=${car.z}`);
  assert.ok(cam.vehiclePullT < 0.85);

  // Ambient traffic car cutting right behind driven car pulls chase camera in smoothly
  const traffic = createTrafficState(1);
  const blocker = traffic.pool[0];
  blocker.active = true;
  blocker.x = -2.15;
  blocker.z = 54.0;
  blocker.heading = Math.PI;
  car.x = -2.15;
  car.z = 50.0;
  car.heading = 0; // Camera desired at z = 50 - 6 = 44; wait: set car heading = Math.PI so desired camera is z = 56
  car.heading = Math.PI;
  const chaseCam = createCameraState(car);
  for (let i = 0; i < 45; i++) {
    updateChaseCamera(chaseCam, car, 1 / 60, [], 8.1, traffic);
  }
  assert.ok(chaseCam.posZ < blocker.z - 1.9, `Chase camera clipped into traffic car: posZ=${chaseCam.posZ}`);
});
