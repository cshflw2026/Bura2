import test from 'node:test';
import assert from 'node:assert/strict';

import {
  VEHICLE_IDS,
  PURCHASABLE_VEHICLE_IDS,
  VEHICLE_CATALOG,
  getVehicleSpec,
  isValidVehicleId,
  isValidVehicleColor,
  getDefaultSelectedVehicle,
} from '../src/vehicles.js';
import { createCarState, stepCarPhysics, speedToKmh } from '../src/physics.js';
import { resolvePlayerCarVsTraffic } from '../src/interactions.js';
import { createTrafficState } from '../src/traffic.js';
import { SAVE_SEED } from '../src/rng.js';

test('vehicle catalog has starter + 4 purchasable cars with 3 colors and integer-cent prices', () => {
  assert.equal(VEHICLE_IDS.length, 5);
  assert.deepEqual(PURCHASABLE_VEHICLE_IDS, ['hatchback', 'sedan', 'van', 'sports']);
  assert.equal(VEHICLE_CATALOG.starter.purchasable, false);
  assert.equal(VEHICLE_CATALOG.starter.priceCents, 0);

  for (const id of VEHICLE_IDS) {
    const spec = getVehicleSpec(id);
    assert.equal(isValidVehicleId(id), true);
    assert.equal(Number.isInteger(spec.priceCents), true);
    assert.equal(spec.colors.length, 3);
    for (const c of spec.colors) {
      assert.equal(isValidVehicleColor(id, c.id), true);
      assert.ok(/^#[0-9a-f]{6}$/i.test(c.hex));
      assert.equal(c.rgb.length, 3);
    }
    assert.ok(spec.name.hr.length > 0 && spec.name.en.length > 0);
  }

  assert.equal(VEHICLE_CATALOG.hatchback.priceCents, 90000);
  assert.equal(VEHICLE_CATALOG.sedan.priceCents, 180000);
  assert.equal(VEHICLE_CATALOG.van.priceCents, 260000);
  assert.equal(VEHICLE_CATALOG.sports.priceCents, 450000);
  assert.equal(isValidVehicleId('bogus'), false);
  assert.equal(isValidVehicleColor('sports', 'bogus'), false);
  assert.equal(getDefaultSelectedVehicle().vehicleId, 'starter');
});

test('each car hits distinct rated top speed, handling turn rate, and starter baseline is preserved', () => {
  const starter = createCarState('starter', 'coral');
  for (let i = 0; i < 360; i++) {
    stepCarPhysics(starter, { steer: 0, throttle: 1, brake: 0 }, 1 / 60, []);
  }
  assert.ok(Math.abs(starter.speed - 26.8) < 0.05, `Starter top speed changed: ${starter.speed}`);

  const tops = {};
  for (const id of PURCHASABLE_VEHICLE_IDS) {
    const car = createCarState(id, VEHICLE_CATALOG[id].colors[0].id);
    car.z = 300;
    for (let i = 0; i < 600; i++) {
      stepCarPhysics(car, { steer: 0, throttle: 1, brake: 0 }, 1 / 60, []);
    }
    tops[id] = speedToKmh(car.speed);
  }
  assert.ok(Math.abs(tops.van - 110) <= 1, `Van expected ~110 km/h, got ${tops.van}`);
  assert.ok(Math.abs(tops.hatchback - 130) <= 1, `Hatchback expected ~130 km/h, got ${tops.hatchback}`);
  assert.ok(Math.abs(tops.sedan - 150) <= 1, `Sedan expected ~150 km/h, got ${tops.sedan}`);
  assert.ok(Math.abs(tops.sports - 190) <= 2, `Sports expected ~190 km/h, got ${tops.sports}`);
  assert.ok(tops.van < tops.hatchback && tops.hatchback < tops.sedan && tops.sedan < tops.sports);

  // Turning test at ~12 m/s: hatchback turns tighter than van
  const hatch = createCarState('hatchback', 'mint');
  const van = createCarState('van', 'adriatic');
  hatch.speed = 12;
  van.speed = 12;
  for (let i = 0; i < 45; i++) {
    stepCarPhysics(hatch, { steer: 1, throttle: 0.4, brake: 0 }, 1 / 60, []);
    stepCarPhysics(van, { steer: 1, throttle: 0.4, brake: 0 }, 1 / 60, []);
  }
  assert.ok(Math.abs(hatch.heading - Math.PI) > Math.abs(van.heading - Math.PI) + 0.15);
});

test('massFactor gives heavy van higher momentum retention in bumps than light hatchback', () => {
  const makeTrafficAt = (z) => {
    const traffic = createTrafficState(SAVE_SEED);
    const c = traffic.pool[0];
    c.active = true;
    c.vehicleId = 'sedan';
    c.x = -2.15;
    c.z = z;
    c.speed = 0;
    return traffic;
  };

  const hatch = createCarState('hatchback', 'mint');
  hatch.x = -2.15;
  hatch.z = 22.0;
  hatch.speed = 15.0;
  resolvePlayerCarVsTraffic(hatch, makeTrafficAt(19.0));

  const van = createCarState('van', 'adriatic');
  van.x = -2.15;
  van.z = 22.0;
  van.speed = 15.0;
  resolvePlayerCarVsTraffic(van, makeTrafficAt(19.0));

  assert.ok(van.speed > hatch.speed + 1.5, `Expected van (${van.speed}) > hatch (${hatch.speed}) after bump`);
});

test('Sportski Bolide uses closed-body low coupe (roof, windows, covered wheels, <=5000 tris) with unchanged handling', async () => {
  const THREE = await import('../vendor/three/three.module.min.js');
  const { createSportsCoupeModel } = await import('../src/sports-coupe.js');
  const coupe = createSportsCoupeModel(THREE);

  assert.ok(coupe.triangleCount > 200 && coupe.triangleCount <= 5000, `Expected <=5000 tris, got ${coupe.triangleCount}`);
  assert.ok(coupe.scene.getObjectByName('body'));
  assert.ok(coupe.scene.getObjectByName('cabin-glass'));
  assert.ok(coupe.scene.getObjectByName('wheel-well'));
  assert.ok(coupe.scene.getObjectByName('spoiler'));
  assert.ok(coupe.scene.getObjectByName('wheel-front-left'));
  assert.ok(coupe.scene.getObjectByName('wheel-front-right'));
  assert.ok(coupe.scene.getObjectByName('wheel-back-left'));
  assert.ok(coupe.scene.getObjectByName('wheel-back-right'));

  const h = VEHICLE_CATALOG.sports.handling;
  assert.equal(Math.round(h.maxForwardSpeed * 3.6), 190);
  assert.equal(h.accel, 24.5);
  assert.equal(h.brakeDecel, 35.0);
  assert.equal(h.grip, 1.26);
  assert.equal(VEHICLE_CATALOG.sports.colors.length, 3);
});

