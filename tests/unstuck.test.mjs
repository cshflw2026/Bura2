import test from 'node:test';
import assert from 'node:assert/strict';

import { createSeededRng } from '../src/rng.js';
import { createCarState } from '../src/physics.js';
import { DEFAULT_ROAD_GRAPH, isPointInPolyList } from '../src/road-graph.js';
import { generateDistrictLayout } from '../src/district-layout.js';
import {
  createUnstuckState,
  computeCarRoofNormalY,
  stepUnstuckMonitor,
  recoverCarToNearestLane,
} from '../src/unstuck.js';

function overlapsBuilding(x, z, boxes, radius = 1.0) {
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const cx = x < b.minX ? b.minX : x > b.maxX ? b.maxX : x;
    const cz = z < b.minZ ? b.minZ : z > b.maxZ ? b.maxZ : z;
    if ((x - cx) ** 2 + (z - cz) ** 2 < radius * radius) return true;
  }
  return false;
}

test('unstuck triggers after 2s upside down or 5s gas held without moving', () => {
  const car = createCarState();
  const state = createUnstuckState(car);
  assert.equal(computeCarRoofNormalY(car), 1);

  // Upside down for 1.9s -> not yet; 2.1s -> available
  car.tiltRoll = Math.PI;
  assert.ok(computeCarRoofNormalY(car) < 0);
  for (let i = 0; i < 38; i++) {
    stepUnstuckMonitor(state, car, { throttle: 0 }, 0.05, true);
  }
  assert.equal(state.available, false);
  for (let i = 0; i < 4; i++) {
    stepUnstuckMonitor(state, car, { throttle: 0 }, 0.05, true);
  }
  assert.equal(state.available, true);

  // Recover resets upright & speed=0
  car.speed = 14;
  recoverCarToNearestLane(car, DEFAULT_ROAD_GRAPH, null, state);
  assert.equal(state.available, false);
  assert.equal(car.speed, 0);
  assert.ok(computeCarRoofNormalY(car) > 0.99);

  // Stuck while holding gas for 5s -> available
  for (let i = 0; i < 99; i++) {
    stepUnstuckMonitor(state, car, { throttle: 1 }, 0.05, true);
  }
  assert.equal(state.available, false);
  for (let i = 0; i < 3; i++) {
    stepUnstuckMonitor(state, car, { throttle: 1 }, 0.05, true);
  }
  assert.equal(state.available, true);

  // Moving >= 0.35m resets stuck timer
  car.x += 0.6;
  stepUnstuckMonitor(state, car, { throttle: 1 }, 0.05, true);
  assert.equal(state.available, false);
});

test('unstuck recovers cleanly from 20 random bad poses onto valid road lane, upright, speed=0, never inside a building', () => {
  const rng = createSeededRng(20261202);
  const layout = generateDistrictLayout(DEFAULT_ROAD_GRAPH);
  const boxes = layout.buildingBoxes;
  const edgeHeadings = new Set(DEFAULT_ROAD_GRAPH.edges.map((e) => e.heading));

  for (let i = 0; i < 20; i++) {
    const car = createCarState();
    const state = createUnstuckState(car);
    if (i < 5 && boxes[i * 3]) {
      // Explicitly inside building interiors
      const b = boxes[i * 3];
      car.x = (b.minX + b.maxX) * 0.5;
      car.z = (b.minZ + b.maxZ) * 0.5;
    } else if (i === 18) {
      car.x = NaN;
      car.z = Infinity;
    } else if (i === 19) {
      // Deep in the Adriatic sea
      car.x = -120;
      car.z = 140;
    } else {
      car.x = rng.range(-50, 460);
      car.z = rng.range(-360, 360);
    }
    car.heading = rng.range(-Math.PI, Math.PI);
    car.tiltRoll = rng.range(1.6, Math.PI * 1.4);
    car.tiltPitch = rng.range(-1.0, 1.0);
    car.bodyRoll = 0.07;
    car.speed = rng.range(-7, 25);

    recoverCarToNearestLane(car, DEFAULT_ROAD_GRAPH, boxes, state);

    assert.ok(Number.isFinite(car.x) && Number.isFinite(car.y) && Number.isFinite(car.z), `Pose ${i} has non-finite position`);
    assert.equal(car.y, 0, `Pose ${i} must rest on road y=0`);
    assert.equal(car.speed, 0, `Pose ${i} must reset speed to 0`);
    assert.ok(computeCarRoofNormalY(car) > 0.999, `Pose ${i} must be upright`);
    assert.equal(isPointInPolyList(car.x, car.z, DEFAULT_ROAD_GRAPH.drivablePolys, 0.45), true, `Pose ${i} not on valid road: (${car.x}, ${car.z})`);
    assert.equal(overlapsBuilding(car.x, car.z, boxes, 1.0), false, `Pose ${i} overlapped building: (${car.x}, ${car.z})`);
    assert.equal(edgeHeadings.has(car.heading), true, `Pose ${i} heading ${car.heading} does not match a lane`);
  }
});
