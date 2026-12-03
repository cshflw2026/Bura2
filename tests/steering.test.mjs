import test from 'node:test';
import assert from 'node:assert/strict';

import { VEHICLE_IDS, VEHICLE_CATALOG } from '../src/vehicles.js';
import { createCarState, stepCarPhysics } from '../src/physics.js';
import {
  STEERING_CONFIG,
  applySteeringCurve,
  computeSpeedMaxSteer,
  computeStabilitySteerFactor,
  stepCarSteering,
} from '../src/steering.js';

test('steering curve is monotonic, symmetric, zero in deadzone, fine near center (exp 1.5), and bounded in [-1, 1]', () => {
  assert.equal(applySteeringCurve(0), 0);
  assert.equal(applySteeringCurve(0.05), 0);
  assert.equal(applySteeringCurve(-0.08), 0);
  assert.equal(applySteeringCurve(NaN), 0);

  let prev = -1;
  for (let i = -100; i <= 100; i++) {
    const raw = i / 100;
    const out = applySteeringCurve(raw, 100);
    assert.ok(out >= -1 && out <= 1, `Out of bounds: ${out}`);
    assert.ok(out >= prev - 1e-12, `Not monotonic at ${raw}: ${prev} -> ${out}`);
    assert.ok(Math.abs(out + applySteeringCurve(-raw, 100)) < 1e-12, 'Must be odd-symmetric');
    prev = out;
  }

  // Sublinear near center (0.5 raw < 0.5 output due to exp 1.5 + deadzone)
  const mid = applySteeringCurve(0.5, 100);
  assert.ok(mid > 0.25 && mid < 0.40, `Expected gentle center curve at 0.5, got ${mid}`);
  assert.equal(applySteeringCurve(1.0, 100), 1);
  assert.equal(applySteeringCurve(1.0, 150), 1);
  assert.ok(Math.abs(applySteeringCurve(1.0, 50) - 0.5) < 1e-9);
});

test('speed scaling shrinks max steer from 100% at standstill to ~35% at top speed and stability assist tames slides', () => {
  for (const id of VEHICLE_IDS) {
    const h = VEHICLE_CATALOG[id].handling;
    const lowLim = computeSpeedMaxSteer(h, 0);
    const midLim = computeSpeedMaxSteer(h, h.maxForwardSpeed * 0.5);
    const topLim = computeSpeedMaxSteer(h, h.maxForwardSpeed);
    assert.ok(Math.abs(lowLim - h.maxSteer) < 1e-9);
    assert.ok(midLim < lowLim && topLim < midLim);
    assert.ok(Math.abs(topLim - h.maxSteer * 0.35) < 1e-6);
    assert.ok(computeSpeedMaxSteer(h, h.maxForwardSpeed * 1.5) <= h.maxSteer);
  }

  const car = createCarState('starter');
  const stable = computeStabilitySteerFactor(car, 0.8);
  assert.equal(stable, 1.0);
  car.slideVx = 3.2;
  const sliding = computeStabilitySteerFactor(car, 0.8);
  assert.ok(sliding < 1.0 && sliding >= 0.72, `Expected gentle stability assist factor, got ${sliding}`);
});

test('steering never exceeds handling maxSteer, stays finite, and returns to center within 0.5 s on release', () => {
  for (const id of VEHICLE_IDS) {
    const h = VEHICLE_CATALOG[id].handling;
    const car = createCarState(id);
    car.speed = 12;

    for (let i = 0; i < 60; i++) {
      const ang = stepCarSteering(car, 1.0, h, 1 / 60, 150);
      assert.ok(Number.isFinite(ang));
      assert.ok(Math.abs(ang) <= h.maxSteer + 1e-9);
    }
    assert.ok(car.steerAngle > 0.15);

    // Release input for 0.5 s (30 steps at 60 Hz)
    for (let i = 0; i < 30; i++) {
      stepCarSteering(car, 0, h, 1 / 60, 100);
    }
    assert.ok(
      Math.abs(car.steerAngle) <= 0.015,
      `${id} did not return near center within 0.5s: steerAngle=${car.steerAngle}`
    );
  }
});

test('all 5 cars complete a scripted left-right-left slalom at 60 km/h without leaving the 9.2 m waterfront road lane', () => {
  const targetSpeedMs = 60 / 3.6; // 16.67 m/s
  const dt = 1 / 60;

  for (const id of VEHICLE_IDS) {
    const car = createCarState(id);
    car.x = -2.15;
    car.z = 260;
    car.heading = Math.PI; // -Z travel
    car.speed = targetSpeedMs;

    let minX = car.x;
    let maxX = car.x;
    let reachedLeft = false;
    let reachedRight = false;
    let returnedLeft = false;

    // 4-second scripted lane slalom around waterfront road (x in [-4.05, +4.05])
    const targets = [
      { endStep: 65, targetX: -3.25 }, // left
      { endStep: 155, targetX: 0.6 },  // right
      { endStep: 235, targetX: -3.15 }, // left
      { endStep: 280, targetX: -2.15 }, // center
    ];

    for (let step = 0; step < 280; step++) {
      let targetX = -2.15;
      for (let tIdx = 0; tIdx < targets.length; tIdx++) {
        if (step < targets[tIdx].endStep) {
          targetX = targets[tIdx].targetX;
          break;
        }
      }

      // Compute desired heading toward (-Z travel, targetX)
      const errX = targetX - car.x;
      const desiredHeading = Math.PI - Math.atan2(errX, 9.0);
      let headingErr = desiredHeading - car.heading;
      while (headingErr > Math.PI) headingErr -= Math.PI * 2;
      while (headingErr < -Math.PI) headingErr += Math.PI * 2;

      // Positive steer turns toward +heading (left when facing -Z)
      const steerCmd = Math.max(-0.9, Math.min(0.9, headingErr * 4.5));
      const throttleCmd = car.speed < targetSpeedMs ? 0.55 : 0.15;
      stepCarPhysics(car, { steer: steerCmd, throttle: throttleCmd, brake: 0 }, dt, []);

      assert.ok(Number.isFinite(car.x) && Number.isFinite(car.z) && Number.isFinite(car.heading));
      assert.equal(car.colliding, false, `${id} grazed curb at step ${step}: x=${car.x.toFixed(2)}`);
      if (car.x < minX) minX = car.x;
      if (car.x > maxX) maxX = car.x;
      if (car.x <= -2.75) reachedLeft = true;
      if (reachedLeft && car.x >= 0.0) reachedRight = true;
      if (reachedRight && car.x <= -2.3) returnedLeft = true;
    }

    assert.ok(reachedLeft && reachedRight && returnedLeft, `${id} did not complete left-right-left slalom (minX=${minX.toFixed(2)}, maxX=${maxX.toFixed(2)})`);
    assert.ok(minX >= -4.1 && maxX <= 4.1, `${id} left lane bounds: [${minX.toFixed(2)}, ${maxX.toFixed(2)}]`);
  }
});
