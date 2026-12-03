import test from 'node:test';
import assert from 'node:assert/strict';

import {
  QUALITY_SPECS,
  AUTO_QUALITY_CONFIG,
  createQualityState,
  setQualityMode,
  cycleQualityMode,
  stepQualityHysteresis,
  createResolutionScaleState,
  stepResolutionScale,
} from '../src/quality.js';

test('quality tiers expose expected DPR cap, shadow map size, and prop draw distance', () => {
  assert.equal(QUALITY_SPECS.low.dprCap, 1.0);
  assert.equal(QUALITY_SPECS.low.shadowMapSize, 1024);
  assert.equal(QUALITY_SPECS.medium.dprCap, 1.25);
  assert.equal(QUALITY_SPECS.medium.shadowMapSize, 1536);
  assert.equal(QUALITY_SPECS.high.dprCap, 1.5);
  assert.equal(QUALITY_SPECS.high.shadowMapSize, 2048);
  assert.ok(
    QUALITY_SPECS.low.propDrawDist < QUALITY_SPECS.medium.propDrawDist &&
    QUALITY_SPECS.medium.propDrawDist < QUALITY_SPECS.high.propDrawDist
  );
  assert.equal(cycleQualityMode('auto'), 'low');
  assert.equal(cycleQualityMode('low'), 'medium');
  assert.equal(cycleQualityMode('medium'), 'high');
  assert.equal(cycleQualityMode('high'), 'auto');
});

test('auto quality steps down after >24ms sustained for 1s and steps up after <14ms sustained for 5s with 10s cooldown', () => {
  const q = createQualityState('auto', 'high');
  assert.equal(q.activeTier, 'high');

  for (let i = 0; i < 18; i++) {
    assert.equal(stepQualityHysteresis(q, 28, 0.05), false);
  }
  assert.equal(q.activeTier, 'high');

  assert.equal(stepQualityHysteresis(q, 28, 0.05), false);
  assert.equal(stepQualityHysteresis(q, 28, 0.05), true);
  assert.equal(q.activeTier, 'medium');

  for (let i = 0; i < 199; i++) {
    assert.equal(stepQualityHysteresis(q, 35, 0.05), false);
  }
  assert.equal(q.activeTier, 'medium');

  assert.equal(stepQualityHysteresis(q, 35, 0.05), false);
  let downgraded = false;
  for (let i = 0; i < 22; i++) {
    if (stepQualityHysteresis(q, 30, 0.05)) downgraded = true;
  }
  assert.equal(downgraded, true);
  assert.equal(q.activeTier, 'low');

  for (let i = 0; i < 200; i++) {
    assert.equal(stepQualityHysteresis(q, 10, 0.05), false);
  }
  assert.equal(q.activeTier, 'low');

  for (let i = 0; i < 98; i++) {
    assert.equal(stepQualityHysteresis(q, 10, 0.05), false);
  }
  assert.equal(q.activeTier, 'low');

  let upgraded = false;
  for (let i = 0; i < 4; i++) {
    if (stepQualityHysteresis(q, 10, 0.05)) upgraded = true;
  }
  assert.equal(upgraded, true);
  assert.equal(q.activeTier, 'medium');
});

test('touch auto quality starts at medium, recovers in 10s, never exceeds medium, while manual high unlocks high', () => {
  const q = createQualityState('auto', null, { isTouchDevice: true });
  assert.equal(q.activeTier, 'medium');

  // Even 30s of ultra-fast 8ms frames must NEVER upgrade auto above medium on touch
  for (let i = 0; i < 600; i++) {
    assert.equal(stepQualityHysteresis(q, 8, 0.05), false);
  }
  assert.equal(q.activeTier, 'medium');

  // Slowdown drops medium -> low after 1s
  for (let i = 0; i < 22; i++) stepQualityHysteresis(q, 30, 0.05);
  assert.equal(q.activeTier, 'low');

  // Clear 10s cooldown, then verify 5s is NOT enough on touch (needs 10s)
  for (let i = 0; i < 200; i++) stepQualityHysteresis(q, 10, 0.05);
  for (let i = 0; i < 195; i++) { // 9.75s < 10s
    assert.equal(stepQualityHysteresis(q, 10, 0.05), false);
  }
  assert.equal(q.activeTier, 'low');

  let upgradedAt10s = false;
  for (let i = 0; i < 10; i++) {
    if (stepQualityHysteresis(q, 10, 0.05)) upgradedAt10s = true;
  }
  assert.equal(upgradedAt10s, true);
  assert.equal(q.activeTier, 'medium');

  // User explicitly selecting high overrides cap
  setQualityMode(q, 'high');
  assert.equal(q.activeTier, 'high');
});

test('dynamic resolution scaling stays in [0.7, 1.0], ignores noise, and obeys >=3s cooldown', () => {
  const drs = createResolutionScaleState();
  assert.equal(drs.scale, 1.0);

  // Synthetic noisy pattern does not trigger drops
  const noise = [12, 26, 17, 25, 14, 19, 24, 15, 18];
  let noiseChanges = 0;
  for (let i = 0; i < 1200; i++) {
    if (stepResolutionScale(drs, noise[i % noise.length], 1 / 60)) noiseChanges += 1;
  }
  assert.equal(noiseChanges, 0);
  assert.equal(drs.scale, 1.0);

  // Sustained slow frames drop smoothly down to floor 0.7 with >=3s cooldown between steps
  let simTime = 0;
  let lastChange = -999;
  for (let i = 0; i < 600; i++) { // 30s at 30ms
    const dt = 0.05;
    simTime += dt;
    if (stepResolutionScale(drs, 30, dt)) {
      if (lastChange >= 0) {
        assert.ok(simTime - lastChange >= 3.0 - 1e-6, `DRS changed too fast: ${simTime - lastChange}s`);
      }
      lastChange = simTime;
    }
    assert.ok(drs.scale >= 0.7 && drs.scale <= 1.0);
  }
  assert.equal(drs.scale, 0.7);

  // Sustained fast frames recover back toward 1.0 respecting cooldown
  for (let i = 0; i < 1200; i++) {
    const dt = 0.05;
    simTime += dt;
    if (stepResolutionScale(drs, 10, dt)) {
      assert.ok(simTime - lastChange >= 3.0 - 1e-6);
      lastChange = simTime;
    }
  }
  assert.equal(drs.scale, 1.0);
});

test('auto quality hysteresis never oscillates on synthetic noise or boundary chatter', () => {
  const q = createQualityState('auto', 'medium');
  let changes = 0;

  const pattern = [11, 27, 19, 25, 13, 24.5, 13.5, 18, 29, 12, 20, 15];
  for (let i = 0; i < 3600; i++) {
    const ms = pattern[i % pattern.length];
    if (stepQualityHysteresis(q, ms, 1 / 60)) changes += 1;
  }
  assert.equal(changes, 0, `Expected zero oscillation changes on noisy pattern, got ${changes}`);

  let simTime = 0;
  let lastChangeAt = -999;
  const q2 = createQualityState('auto', 'high');
  for (let step = 0; step < 3600; step++) {
    const dt = 0.05;
    simTime += dt;
    const cycle = simTime % 18;
    const ms = cycle < 2.0 ? 28 : cycle < 8.0 ? 11 : 19;
    if (stepQualityHysteresis(q2, ms, dt)) {
      if (lastChangeAt >= 0) {
        assert.ok(
          simTime - lastChangeAt >= AUTO_QUALITY_CONFIG.cooldownSec - 1e-6,
          `Changed too quickly: ${simTime - lastChangeAt}s`
        );
      }
      lastChangeAt = simTime;
    }
  }

  setQualityMode(q2, 'low');
  for (let i = 0; i < 200; i++) {
    assert.equal(stepQualityHysteresis(q2, 8, 0.05), false);
  }
  assert.equal(q2.activeTier, 'low');
});
