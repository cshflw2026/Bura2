import test from 'node:test';
import assert from 'node:assert/strict';

import {
  QUALITY_SPECS,
  AUTO_QUALITY_CONFIG,
  createQualityState,
  setQualityMode,
  cycleQualityMode,
  stepQualityHysteresis,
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

  // 0.9s above 24ms should NOT trigger downgrade yet
  for (let i = 0; i < 18; i++) {
    assert.equal(stepQualityHysteresis(q, 28, 0.05), false);
  }
  assert.equal(q.activeTier, 'high');

  // Reaching 1.0s steps down high -> medium
  assert.equal(stepQualityHysteresis(q, 28, 0.05), false);
  assert.equal(stepQualityHysteresis(q, 28, 0.05), true);
  assert.equal(q.activeTier, 'medium');

  // During 10s cooldown even severe slowdowns must NOT downgrade again
  for (let i = 0; i < 199; i++) {
    assert.equal(stepQualityHysteresis(q, 35, 0.05), false);
  }
  assert.equal(q.activeTier, 'medium');

  // Finish cooldown (0.05s left -> 200th step finishes cooldown), then 1s sustained >24ms -> low
  assert.equal(stepQualityHysteresis(q, 35, 0.05), false);
  let downgraded = false;
  for (let i = 0; i < 22; i++) {
    if (stepQualityHysteresis(q, 30, 0.05)) downgraded = true;
  }
  assert.equal(downgraded, true);
  assert.equal(q.activeTier, 'low');

  // Clear 10s cooldown with fast frames, then test 5s <14ms step up
  for (let i = 0; i < 200; i++) {
    assert.equal(stepQualityHysteresis(q, 10, 0.05), false);
  }
  assert.equal(q.activeTier, 'low');

  // 4.9s <14ms should not upgrade yet
  for (let i = 0; i < 98; i++) {
    assert.equal(stepQualityHysteresis(q, 10, 0.05), false);
  }
  assert.equal(q.activeTier, 'low');

  // Next steps reach 5.0s -> upgrades low -> medium
  let upgraded = false;
  for (let i = 0; i < 4; i++) {
    if (stepQualityHysteresis(q, 10, 0.05)) upgraded = true;
  }
  assert.equal(upgraded, true);
  assert.equal(q.activeTier, 'medium');
});

test('auto quality hysteresis never oscillates on synthetic noise or boundary chatter', () => {
  const q = createQualityState('auto', 'medium');
  let changes = 0;

  // 60 seconds of synthetic noisy frame times alternating across thresholds & deadband
  const pattern = [11, 27, 19, 25, 13, 24.5, 13.5, 18, 29, 12, 20, 15];
  for (let i = 0; i < 3600; i++) {
    const ms = pattern[i % pattern.length];
    if (stepQualityHysteresis(q, ms, 1 / 60)) changes += 1;
  }
  assert.equal(changes, 0, `Expected zero oscillation changes on noisy pattern, got ${changes}`);

  // Also test boundary chatter right around 24ms and 14ms with step-down + recovery cooldown
  let simTime = 0;
  let lastChangeAt = -999;
  const q2 = createQualityState('auto', 'high');
  for (let step = 0; step < 3600; step++) {
    const dt = 0.05;
    simTime += dt;
    // Burst of 1.5s slow frames every 6s (cannot oscillate faster than cooldownSec=10s)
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

  // Manual lock ignores frame times
  setQualityMode(q2, 'low');
  for (let i = 0; i < 200; i++) {
    assert.equal(stepQualityHysteresis(q2, 8, 0.05), false);
  }
  assert.equal(q2.activeTier, 'low');
});
