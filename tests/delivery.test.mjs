import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DELIVERY_STATES,
  DELIVERY_CONFIG,
  isLegalDeliveryTransition,
  transitionDelivery,
  generateDeliveryRoute,
  computeDeliveryPayout,
  createDeliveryState,
  resetDeliveryToIdle,
  stepDelivery,
} from '../src/delivery.js';
import { createSeededRng, SAVE_SEED } from '../src/rng.js';
import { createWantedState, WANTED_STATES, registerWitnessedCrime, triggerBusted } from '../src/wanted.js';

test('delivery state machine forbids skipping steps and lets every state reach IDLE', () => {
  const s = createDeliveryState(SAVE_SEED);
  assert.equal(isLegalDeliveryTransition(DELIVERY_STATES.IDLE, DELIVERY_STATES.GOTO_DROPOFF), false);
  assert.equal(isLegalDeliveryTransition(DELIVERY_STATES.IDLE, DELIVERY_STATES.COMPLETED), false);
  assert.equal(isLegalDeliveryTransition(DELIVERY_STATES.GOTO_PICKUP, DELIVERY_STATES.COMPLETED), false);
  assert.throws(() => transitionDelivery(s, DELIVERY_STATES.COMPLETED));

  for (const st of Object.values(DELIVERY_STATES)) {
    assert.equal(isLegalDeliveryTransition(st, DELIVERY_STATES.IDLE), true, `${st} must reach IDLE`);
    const tmp = createDeliveryState(SAVE_SEED);
    tmp.status = st;
    resetDeliveryToIdle(tmp, false);
    assert.equal(tmp.status, DELIVERY_STATES.IDLE);
  }
});

test('seeded route planner picks deterministic 300-600m routes in both directions', () => {
  const r1 = createSeededRng(SAVE_SEED);
  const r2 = createSeededRng(SAVE_SEED);
  const dirs = new Set();
  let hasInland = false;

  for (let i = 0; i < 16; i++) {
    const a = generateDeliveryRoute(r1, DELIVERY_CONFIG.pickupZ);
    const b = generateDeliveryRoute(r2, DELIVERY_CONFIG.pickupZ);
    assert.deepEqual(a, b);
    assert.ok(a.distanceMeters >= 300 && a.distanceMeters <= 600, `Bad dist: ${a.distanceMeters}`);
    assert.ok(a.stops.length >= 2);
    if (a.stops.some((s) => s.x > 100)) hasInland = true;
    dirs.add(a.direction);
  }
  assert.equal(dirs.has(-1) && dirs.has(1), true, 'Expected both forward and backward seeded routes');
  assert.equal(hasInland, true, 'Expected district delivery routes reaching inland avenues');
});

test('payout math uses integer cents, +20% clean, +15% speed, and -10%/run diminishing down to 50% floor', () => {
  const cleanFast = computeDeliveryPayout({
    distanceMeters: 400,
    hadWantedDuringRun: false,
    timeLeftSec: 50,
    timeLimitSec: 88,
    recentCompletions: 0,
  });
  // base = 3000 + 3200 = 6200; clean = +1240; speed = +930 => 8370
  assert.equal(cleanFast.baseCents, 6200);
  assert.equal(cleanFast.cleanBonusCents, 1240);
  assert.equal(cleanFast.speedBonusCents, 930);
  assert.equal(cleanFast.totalCents, 8370);
  assert.equal(Number.isInteger(cleanFast.totalCents), true);

  const wantedSlow = computeDeliveryPayout({
    distanceMeters: 400,
    hadWantedDuringRun: true,
    timeLeftSec: 10,
    timeLimitSec: 88,
    recentCompletions: 0,
  });
  assert.equal(wantedSlow.cleanBonusCents, 0);
  assert.equal(wantedSlow.speedBonusCents, 0);
  assert.equal(wantedSlow.totalCents, 6200);

  // Diminishing returns: -10% per recent run down to 50% floor
  const expectedPcts = [100, 90, 80, 70, 60, 50, 50];
  for (let i = 0; i < expectedPcts.length; i++) {
    const p = computeDeliveryPayout({
      distanceMeters: 300,
      hadWantedDuringRun: true,
      timeLeftSec: 5,
      timeLimitSec: 76,
      recentCompletions: i,
    });
    assert.equal(p.multiplierPct, expectedPcts[i]);
    assert.equal(p.totalCents, Math.floor((5400 * expectedPcts[i]) / 100));
  }
});

test('delivery clamps negative/huge dt and ignores wall-clock jumps', () => {
  const s = createDeliveryState(SAVE_SEED);
  const p = { mode: 'ON_FOOT', x: s.pickupX, z: s.pickupZ };
  const car = { x: -1.4, z: 86, speed: 0 };
  const w = createWantedState();

  stepDelivery(s, 0.02, p, car, w);
  assert.equal(s.status, DELIVERY_STATES.GOTO_PICKUP);
  assert.equal(s.needsCar, true);

  const limit = s.timeLeftSec;
  stepDelivery(s, -50, p, car, w);
  assert.equal(s.timeLeftSec, limit);
  stepDelivery(s, 999999, p, car, w);
  assert.ok(Math.abs((limit - s.timeLeftSec) - 0.05) < 1e-6, 'Must clamp dt <= 0.05s');
});

test('5-run scripted simulation verifies 3 successes (with diminishing + 600s expiry), 1 timeout, 1 busted', () => {
  const s = createDeliveryState(SAVE_SEED);
  const w = createWantedState(50000);
  const car = { x: s.pickupX, z: s.pickupZ, speed: 1.5 };
  const p = { mode: 'DRIVING', x: car.x, z: car.z };

  const advanceSeconds = (secs, fn) => {
    const steps = Math.round(secs / 0.05);
    for (let i = 0; i < steps; i++) {
      if (fn) fn(i);
      stepDelivery(s, 0.05, p, car, w);
    }
  };

  // Run 1: Clean + Fast (100% multiplier)
  stepDelivery(s, 0.02, p, car, w); // IDLE -> GOTO_PICKUP
  assert.equal(s.status, DELIVERY_STATES.GOTO_PICKUP);
  stepDelivery(s, 0.02, p, car, w); // GOTO_PICKUP -> GOTO_DROPOFF
  assert.equal(s.status, DELIVERY_STATES.GOTO_DROPOFF);
  for (let idx = 0; idx < s.stops.length; idx++) {
    car.x = s.stops[idx].x;
    car.z = s.stops[idx].z;
    car.speed = 2.0;
    stepDelivery(s, 0.02, p, car, w);
  }
  assert.equal(s.status, DELIVERY_STATES.COMPLETED);
  const pay1 = s.lastPayoutCents;
  assert.equal(s.lastCleanBonus, true);
  assert.equal(s.lastSpeedBonus, true);
  assert.equal(s.lastMultiplierPct, 100);
  assert.equal(w.walletCents, 50000 + pay1);

  // 20s cooldown
  advanceSeconds(19.0);
  assert.equal(s.status, DELIVERY_STATES.COOLDOWN);
  advanceSeconds(1.2);
  assert.equal(s.status, DELIVERY_STATES.IDLE);

  // Run 2: Wanted during run (still succeeds, loses clean bonus, 90% diminishing)
  car.x = s.pickupX;
  car.z = s.pickupZ;
  car.speed = 1.0;
  stepDelivery(s, 0.02, p, car, w);
  stepDelivery(s, 0.02, p, car, w);
  registerWitnessedCrime(w, 1);
  stepDelivery(s, 0.02, p, car, w);
  assert.equal(s.status, DELIVERY_STATES.GOTO_DROPOFF, 'Wanted must NOT cancel delivery');
  for (let idx = 0; idx < s.stops.length; idx++) {
    car.x = s.stops[idx].x;
    car.z = s.stops[idx].z;
    car.speed = 1.0;
    stepDelivery(s, 0.02, p, car, w);
  }
  assert.equal(s.status, DELIVERY_STATES.COMPLETED);
  const pay2 = s.lastPayoutCents;
  assert.equal(s.lastCleanBonus, false);
  assert.equal(s.lastMultiplierPct, 90);
  assert.equal(w.walletCents, 50000 + pay1 + pay2);
  // Clear wanted for next run
  w.status = WANTED_STATES.CLEAN;
  w.level = 0;
  advanceSeconds(20.1);
  assert.equal(s.status, DELIVERY_STATES.IDLE);

  // Run 3: Timeout -> FAILED, pays 0
  const walletBeforeTimeout = w.walletCents;
  car.x = s.pickupX;
  car.z = s.pickupZ;
  stepDelivery(s, 0.02, p, car, w);
  stepDelivery(s, 0.02, p, car, w);
  car.z = 86;
  advanceSeconds(s.timeLimitSec + 0.5);
  assert.equal(s.status, DELIVERY_STATES.FAILED);
  assert.equal(s.lastFailReason, 'timeout');
  assert.equal(s.lastPayoutCents, 0);
  assert.equal(w.walletCents, walletBeforeTimeout);
  advanceSeconds(20.1);
  assert.equal(s.status, DELIVERY_STATES.IDLE);

  // Run 4: Busted mid-delivery -> FAILED, pays 0
  car.x = s.pickupX;
  car.z = s.pickupZ;
  stepDelivery(s, 0.02, p, car, w);
  stepDelivery(s, 0.02, p, car, w);
  registerWitnessedCrime(w, 1);
  triggerBusted(w);
  const walletAfterBust = w.walletCents;
  stepDelivery(s, 0.02, p, car, w);
  assert.equal(s.status, DELIVERY_STATES.FAILED);
  assert.equal(s.lastFailReason, 'busted');
  assert.equal(s.lastPayoutCents, 0);
  assert.equal(w.walletCents, walletAfterBust);
  w.status = WANTED_STATES.CLEAN;
  w.level = 0;
  car.z = 86;

  // Advance > 600s simulated play time -> diminishing returns expire back to 100%!
  advanceSeconds(605);
  assert.equal(s.status, DELIVERY_STATES.IDLE);

  // Run 5: Fresh success back at 100% multiplier
  car.x = s.pickupX;
  car.z = s.pickupZ;
  car.speed = 1.0;
  stepDelivery(s, 0.02, p, car, w);
  stepDelivery(s, 0.02, p, car, w);
  for (let idx = 0; idx < s.stops.length; idx++) {
    car.x = s.stops[idx].x;
    car.z = s.stops[idx].z;
    car.speed = 1.0;
    stepDelivery(s, 0.02, p, car, w);
  }
  assert.equal(s.status, DELIVERY_STATES.COMPLETED);
  assert.equal(s.lastMultiplierPct, 100);
  assert.equal(s.runsCompleted, 3);
  assert.equal(s.runsFailed, 2);
  assert.equal(Number.isInteger(w.walletCents), true);
  assert.ok(Number.isFinite(w.walletCents) && w.walletCents > walletAfterBust);
});
