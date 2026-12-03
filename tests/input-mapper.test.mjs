import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DRIVE_CONTROL_SCHEMES,
  DEFAULT_DRIVE_CONTROL,
  createInputMapperState,
  cycleDriveControl,
  pointerDown,
  pointerMove,
  pointerUpOrCancel,
  sampleInputMapper,
  clearInputMapper,
} from '../src/input-mapper.js';

const STICK_BOUNDS = { left: 16, top: 272, width: 104, height: 104 };

test('drive control scheme normalization and cycling order', () => {
  assert.deepEqual(DRIVE_CONTROL_SCHEMES, ['steer_only', 'steer_gas', 'buttons']);
  assert.equal(DEFAULT_DRIVE_CONTROL, 'steer_only');
  assert.equal(cycleDriveControl('steer_only'), 'steer_gas');
  assert.equal(cycleDriveControl('steer_gas'), 'buttons');
  assert.equal(cycleDriveControl('buttons'), 'steer_only');
});

test('multi-touch scenario 1 & 2: simultaneous drive stick + gas + brake release independently by pointerId', () => {
  const m = createInputMapperState({ driveControl: 'steer_only' });

  // Finger 1 touches floating drive stick at (60, 320), drags right (+dx) -> steers right (negative steer)
  assert.equal(pointerDown(m, 101, 'driveStick', 60, 320, STICK_BOUNDS), true);
  pointerMove(m, 101, 95, 320); // maxR ~= 35.36 -> right = +1 -> steer < 0
  // Finger 2 holds gas; Finger 3 holds brake simultaneously
  assert.equal(pointerDown(m, 102, 'gas', 780, 330), true);
  assert.equal(pointerDown(m, 103, 'brake', 700, 340), true);

  let s = sampleInputMapper(m);
  assert.ok(s.steer < -0.8, `Expected right steer (< -0.8), got ${s.steer}`);
  assert.equal(s.throttle, 1);
  assert.equal(s.brake, 1);

  // Release ONLY gas finger 102: stick + brake remain held
  assert.equal(pointerUpOrCancel(m, 102), true);
  s = sampleInputMapper(m);
  assert.ok(s.steer < -0.8);
  assert.equal(s.throttle, 0);
  assert.equal(s.brake, 1);

  // Release stick finger 101: steering returns to 0 while brake stays 1
  assert.equal(pointerUpOrCancel(m, 101), true);
  s = sampleInputMapper(m);
  assert.equal(s.steer, 0);
  assert.equal(s.throttle, 0);
  assert.equal(s.brake, 1);
});

test('multi-touch scenario 3 & 4: dragging from button or stick never leaks to look zone or adjacent buttons', () => {
  const m = createInputMapperState({ aimToggleMode: false });

  // Pointer 201 presses Fire, then moves into lookZone area and attempts stick binding with same pointerId
  assert.equal(pointerDown(m, 201, 'fire', 780, 330), true);
  pointerMove(m, 201, 500, 120);
  assert.equal(pointerDown(m, 201, 'lookZone', 500, 120), false);
  assert.equal(pointerDown(m, 201, 'moveStick', 60, 320, STICK_BOUNDS), false);

  let s = sampleInputMapper(m);
  assert.equal(s.fire, true);
  assert.equal(s.lookDeltaYaw, 0);
  assert.equal(s.moveX, 0);

  // Pointer 202 starts in moveStick and drags toward aim/gas: never triggers aim or fire
  assert.equal(pointerDown(m, 202, 'moveStick', 60, 320, STICK_BOUNDS), true);
  pointerMove(m, 202, 118, 220); // above-right near btnAim
  assert.equal(pointerDown(m, 202, 'aim', 118, 220), false);
  s = sampleInputMapper(m);
  assert.equal(s.aim, false);
  assert.ok(s.moveX > 0.4 && s.moveY > 0.7);
});

test('multi-touch scenario 5: floating stick centers at initial touch point, honors 8% deadzone, and resets on release', () => {
  const m = createInputMapperState({ driveControl: 'steer_gas' });

  // Touch off-center inside stick zone: initial deflection MUST be 0 (centered on touch)
  assert.equal(pointerDown(m, 301, 'driveStick', 44, 290, STICK_BOUNDS), true);
  let s = sampleInputMapper(m);
  assert.equal(s.steer, 0);
  assert.equal(s.throttle, 0);
  assert.equal(s.brake, 0);

  // Tiny jitter inside 8% of maxR (~35.36 * 0.08 = 2.8px) stays deadzone 0
  pointerMove(m, 301, 46, 291);
  s = sampleInputMapper(m);
  assert.equal(s.steer, 0);
  assert.equal(s.throttle, 0);

  // Drag up & left -> positive steer AND positive throttle in steer_gas mode
  pointerMove(m, 301, 20, 250);
  s = sampleInputMapper(m);
  assert.ok(s.steer > 0.4, `Expected left steer (>0.4), got ${s.steer}`);
  assert.ok(s.throttle > 0.5, `Expected stick throttle (>0.5), got ${s.throttle}`);
  assert.equal(s.brake, 0);

  // Drag down -> stick brake active, right-side gas button can still override throttle simultaneously
  pointerMove(m, 301, 44, 330);
  assert.equal(pointerDown(m, 302, 'gas', 780, 330), true);
  s = sampleInputMapper(m);
  assert.ok(s.brake > 0.7);
  assert.equal(s.throttle, 1);

  pointerUpOrCancel(m, 301);
  s = sampleInputMapper(m);
  assert.equal(m.driveStick.active, false);
  assert.equal(s.steer, 0);
  assert.equal(s.brake, 0);
  assert.equal(s.throttle, 1);
});

test('multi-touch scenario 6: pointercancel cancels only the cancelled pointer and preserves other active touches', () => {
  const m = createInputMapperState({ aimToggleMode: true });

  assert.equal(pointerDown(m, 401, 'moveStick', 60, 320, STICK_BOUNDS), true);
  pointerMove(m, 401, 90, 320);
  assert.equal(pointerDown(m, 402, 'aim', 120, 220), true); // tap toggle ON
  assert.equal(pointerDown(m, 403, 'fire', 780, 330), true);
  assert.equal(pointerDown(m, 404, 'lookZone', 520, 180), true);
  pointerMove(m, 404, 540, 180);

  // System cancels stick pointer 401 ONLY
  assert.equal(pointerUpOrCancel(m, 401), true);
  let s = sampleInputMapper(m);
  assert.equal(s.moveX, 0);
  assert.equal(s.aim, true);
  assert.equal(s.fire, true);
  assert.ok(s.lookDeltaYaw < 0);

  // steer_only ignores vertical stick drag so gas/brake stay purely button-driven
  clearInputMapper(m);
  m.driveControl = 'steer_only';
  pointerDown(m, 405, 'driveStick', 60, 320, STICK_BOUNDS);
  pointerMove(m, 405, 60, 250);
  s = sampleInputMapper(m);
  assert.equal(s.throttle, 0);
  assert.equal(s.brake, 0);
});
