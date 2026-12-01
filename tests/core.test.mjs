import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createCarState,
  resetCarState,
  stepCarPhysics,
  speedToKmh,
  WORLD_BOUNDS,
} from '../src/physics.js';
import {
  createCameraState,
  updateChaseCamera,
  intersectSegmentAABB,
} from '../src/camera.js';
import { DICTIONARY, t } from '../src/i18n.js';

test('i18n provides Croatian default and English with matching keys and diacritics', () => {
  const hrKeys = Object.keys(DICTIONARY.hr).sort();
  const enKeys = Object.keys(DICTIONARY.en).sort();
  assert.deepEqual(hrKeys, enKeys);

  // Verify Croatian diacritics are present across dictionary strings
  const joinedHr = Object.values(DICTIONARY.hr).join(' ');
  for (const ch of ['č', 'ć', 'š', 'ž', 'đ']) {
    assert.ok(joinedHr.includes(ch), `Expected Croatian diacritic "${ch}" in dictionary`);
  }
  assert.equal(t('hr', 'rotateTitle'), 'Okreni telefon');
  assert.equal(t('en', 'rotateTitle'), 'Rotate your phone');
});

test('car physics accelerates, brakes, steers, and resets cleanly', () => {
  const car = createCarState();
  const startZ = car.z;

  // Accelerate forward (car faces -Z)
  for (let i = 0; i < 60; i++) {
    stepCarPhysics(car, { steer: 0, throttle: 1, brake: 0 }, 1 / 60, []);
  }
  assert.ok(car.speed > 5, `Expected positive forward speed, got ${car.speed}`);
  assert.ok(car.z < startZ, `Expected car to advance along -Z, got z=${car.z}`);
  assert.ok(car.wheelSpin > 0, 'Wheels should rotate while driving');
  assert.equal(car.braking, false);

  // Steer left while moving
  const startHeading = car.heading;
  for (let i = 0; i < 30; i++) {
    stepCarPhysics(car, { steer: 1, throttle: 1, brake: 0 }, 1 / 60, []);
  }
  assert.ok(car.steerAngle > 0.2, 'Front steer angle should turn left');
  assert.notEqual(car.heading, startHeading);
  assert.ok(Math.abs(car.bodyRoll) > 0.001, 'Car should exhibit body roll in turns');

  // Apply brakes
  const preBrakeSpeed = car.speed;
  for (let i = 0; i < 20; i++) {
    stepCarPhysics(car, { steer: 0, throttle: 0, brake: 1 }, 1 / 60, []);
  }
  assert.ok(car.speed < preBrakeSpeed, 'Braking should reduce speed');
  assert.equal(car.braking, true);
  assert.ok(speedToKmh(10) === 36);

  resetCarState(car);
  assert.equal(car.speed, 0);
  assert.equal(car.z, startZ);
});

test('car physics clamps within harbor bounds and building obstacles', () => {
  const car = createCarState();
  car.x = WORLD_BOUNDS.roadMinX - 5;
  stepCarPhysics(car, { steer: 0, throttle: 0, brake: 0 }, 1 / 60, []);
  assert.equal(car.x, WORLD_BOUNDS.roadMinX);
  assert.equal(car.colliding, true);

  const buildingObstacle = [{ minX: 9, maxX: 20, minZ: 40, maxZ: 55 }];
  car.x = 8.5;
  car.z = 47;
  stepCarPhysics(car, { steer: 0, throttle: 0, brake: 0 }, 1 / 60, buildingObstacle);
  assert.ok(car.x <= 8.0, `Car should be pushed outside building obstacle, got x=${car.x}`);
});

test('chase camera follows smoothly at ~6m back / ~2.2m up and never clips through buildings', () => {
  const car = createCarState();
  const cam = createCameraState(car);

  const dist = Math.hypot(car.x - cam.posX, car.z - cam.posZ);
  assert.ok(Math.abs(dist - 6.0) < 0.01, `Expected 6m follow distance, got ${dist}`);
  assert.ok(Math.abs(cam.posY - 2.2) < 0.01, `Expected 2.2m height, got ${cam.posY}`);

  // Place a building box directly between car and desired camera
  const boxes = [{ minX: -5, maxX: 5, minY: 0, maxY: 12, minZ: car.z + 1.8, maxZ: car.z + 8 }];
  for (let i = 0; i < 60; i++) {
    updateChaseCamera(cam, car, 1 / 60, boxes, 8.1);
  }
  assert.ok(
    cam.posZ < boxes[0].minZ,
    `Camera must clamp in front of building wall (${boxes[0].minZ}), got ${cam.posZ}`
  );

  // Direct ray-AABB check
  const hitT = intersectSegmentAABB(0, 1.3, 0, 0, 0.9, 6, {
    minX: -2,
    maxX: 2,
    minY: 0,
    maxY: 10,
    minZ: 2,
    maxZ: 5,
  });
  assert.ok(hitT > 0 && hitT < 1);
});
