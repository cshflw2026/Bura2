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
  computeCharacterScreenFraction,
  isPointInsideCarBox,
} from '../src/camera.js';
import { AIM_CAM_CONFIG, updateOnFootCombatCamera } from '../src/aim-camera.js';
import { createCombatState } from '../src/combat.js';
import { createTrafficState } from '../src/traffic.js';
import { createPoliceState } from '../src/police.js';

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

test('on-foot camera stays ~4.2m behind / ~1.8m up, >=3m min distance, <20% screen coverage, and clamps pitch/walls', () => {
  const player = createPlayerState();
  player.x = 6.5;
  player.z = 50;
  player.camYaw = Math.PI;
  const cam = createOnFootCameraState(player, []);

  const distXZ = Math.hypot(
    cam.posX - (player.x - Math.cos(player.camYaw) * ON_FOOT_CAM_CONFIG.shoulderOffset),
    cam.posZ - player.z
  );
  assert.ok(Math.abs(distXZ - 4.2) < 0.25, `Expected ~4.2m follow distance, got ${distXZ}`);
  assert.ok(cam.posY > 1.7 && cam.posY < 2.35, `Expected ~1.8m+ height, got ${cam.posY}`);
  assert.ok(computeCharacterScreenFraction(cam, player) < 0.20, 'Character must cover <20% of screen');

  // Walking/sprinting straight toward camera & turning keeps min distance >= 3m and < 20% screen
  for (let i = 0; i < 60; i++) {
    stepPlayerOnFoot(player, { moveX: i < 20 ? 1 : 0, moveY: -1, sprint: true, lookDeltaYaw: 0 }, 1 / 60, null, TEST_WORLD);
    updateOnFootCamera(cam, player, 1 / 60, [], 8.5, null, null);
    const dPlayer = Math.hypot(cam.posX - player.x, cam.posZ - player.z);
    assert.ok(dPlayer >= 2.99, `Camera too close while walking toward lens: ${dPlayer}`);
    assert.ok(computeCharacterScreenFraction(cam, player) < 0.20, 'Character exceeded 20% screen while turning/approaching');
  }

  // Pitch clamps smoothly
  for (let i = 0; i < 40; i++) {
    stepPlayerOnFoot(player, { lookDeltaPitch: 0.2 }, 1 / 60, null, TEST_WORLD);
  }
  assert.ok(player.camPitch <= 0.52 + 1e-6);

  // Building wall directly behind player pulls camera inside safe corridor
  player.x = 6.5;
  player.z = 50;
  player.camYaw = Math.PI;
  const boxes = [{ minX: -2, maxX: 12, minY: 0, maxY: 12, minZ: 51.8, maxZ: 60 }];
  for (let i = 0; i < 60; i++) {
    updateOnFootCamera(cam, player, 1 / 60, boxes);
  }
  assert.ok(cam.posZ < boxes[0].minZ, `On-foot camera clipped wall: posZ=${cam.posZ}`);
});

test('camera collides only against static geometry, rises over vehicles, keeps 4m/3m min distance, and never enters player car box', () => {
  const car = createCarState();
  car.x = -1.4;
  car.z = 53.0;
  car.heading = Math.PI;

  const player = createPlayerState();
  player.x = -2.85;
  player.z = 49.8;
  player.camYaw = Math.PI;
  player.camPitch = 0.0;
  const cam = createOnFootCameraState(player, [], null, null);
  const baseFootY = cam.posY;

  for (let i = 0; i < 45; i++) {
    updateOnFootCamera(cam, player, 1 / 60, [], 8.5, car, null);
  }
  const dPlayer = Math.hypot(cam.posX - player.x, cam.posZ - player.z);
  assert.ok(dPlayer >= 2.99, `Camera violated 3m minimum near car: ${dPlayer}`);
  assert.equal(isPointInsideCarBox(cam.posX, cam.posY, cam.posZ, car), false, 'On-foot camera entered parked car box');
  assert.ok(cam.posY > baseFootY + 0.5, `On-foot camera should rise over parked car: base=${baseFootY}, got=${cam.posY}`);

  // Static tree/lamp cylinder pulls on-foot camera in smoothly while >=3m when unobstructed
  const staticBoxes = [];
  staticBoxes.staticCircles = [{ x: -2.5, z: 52.0, r: 0.45, maxY: 5.5 }];
  const treeCam = createOnFootCameraState(player, staticBoxes, null, null);
  for (let i = 0; i < 40; i++) {
    updateOnFootCamera(treeCam, player, 1 / 60, staticBoxes, 8.5, null, null);
  }
  assert.ok(treeCam.posZ < 52.1, `Static lamp/tree should pull camera forward: posZ=${treeCam.posZ}`);

  // Traffic & police cruiser behind driven car must NEVER pull chase camera closer (<4m) or inside player car box
  const traffic = createTrafficState(1);
  const blocker = traffic.pool[0];
  blocker.active = true;
  blocker.x = -2.15;
  blocker.z = 54.0;
  blocker.heading = Math.PI;

  const police = createPoliceState(1);
  police.cruisers[0].active = true;
  police.cruisers[0].x = -2.15;
  police.cruisers[0].z = 52.6;
  police.cruisers[0].heading = Math.PI;

  car.x = -2.15;
  car.z = 50.0;
  car.heading = Math.PI;
  const chaseCam = createCameraState(car);
  for (let i = 0; i < 60; i++) {
    car.heading = Math.PI + Math.sin(i * 0.1) * 0.35;
    updateChaseCamera(chaseCam, car, 1 / 60, [], 8.1, traffic, police);
    const camDist = Math.hypot(chaseCam.posX - car.x, chaseCam.posZ - car.z);
    assert.ok(camDist >= 3.99, `Chase camera violated 4m minimum distance: ${camDist}`);
    assert.equal(
      isPointInsideCarBox(chaseCam.posX, chaseCam.posY, chaseCam.posZ, car),
      false,
      'Chase camera entered player car bounding box'
    );
  }
  assert.ok(chaseCam.posY > 3.1, `Chase camera should rise over blocking traffic/cruiser: posY=${chaseCam.posY}`);

  // Even when a building sits immediately behind car, camera must not sit inside car bounding box
  const tightWall = [{ minX: -5, maxX: 5, minY: 0, maxY: 12, minZ: 51.0, maxZ: 56 }];
  car.heading = Math.PI;
  const tightCam = createCameraState(car);
  for (let i = 0; i < 60; i++) {
    updateChaseCamera(tightCam, car, 1 / 60, tightWall, 8.1, null, null);
    assert.equal(
      isPointInsideCarBox(tightCam.posX, tightCam.posY, tightCam.posZ, car),
      false,
      'Wall-clamped chase camera clipped inside player car bounding box'
    );
  }
});

test('aim mode slows movement to walk speed, faces aim yaw, narrows FOV, and keeps camera out of cars', () => {
  const car = createCarState();
  car.x = 0;
  car.z = 60;
  const player = createPlayerState();
  player.x = 0;
  player.z = 56;
  player.camYaw = Math.PI;
  player.heading = 0;
  const combat = createCombatState();
  combat.aiming = true;
  const cam = createOnFootCameraState(player, [], car, null);

  // Even with sprint=true and strafe input, speed caps at walkSpeed and heading aligns with camYaw
  for (let i = 0; i < 60; i++) {
    stepPlayerOnFoot(player, { moveX: 1, moveY: 0, sprint: true, aim: true }, 1 / 60, car, TEST_WORLD);
    updateOnFootCombatCamera(cam, player, combat, 1 / 60, [], 8.5, car, null, null, null, false);
    assert.equal(isPointInsideCarBox(cam.posX, cam.posY, cam.posZ, car), false);
    const dist = Math.hypot(cam.posX - player.x, cam.posZ - player.z);
    assert.ok(dist >= AIM_CAM_CONFIG.minDist - 0.05, `Aim camera violated min distance: ${dist}`);
  }

  assert.ok(player.speed <= PLAYER_CONFIG.walkSpeed + 0.05, `Aim speed exceeded walkSpeed: ${player.speed}`);
  assert.ok(Math.abs(Math.sin(player.heading - player.camYaw)) < 0.05, 'Character must face aim direction');
  assert.ok(cam.fov < 52 && cam.fov >= AIM_CAM_CONFIG.aimFov - 0.1, `Expected narrowed aim FOV, got ${cam.fov}`);
});
