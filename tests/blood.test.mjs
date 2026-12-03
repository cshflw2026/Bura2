import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOOD_CAPS,
  BLOOD_MODES,
  DEFAULT_BLOOD_MODE,
  createBloodFxState,
  cycleBloodMode,
  getBloodBudget,
  normalizeBloodMode,
  resetBloodFxState,
  spawnBloodHit,
  stepBloodFxState,
} from '../src/blood-fx.js';

test('blood mode normalization and cycling order', () => {
  assert.deepEqual(BLOOD_MODES, ['off', 'reduced', 'full']);
  assert.equal(DEFAULT_BLOOD_MODE, 'reduced');
  assert.equal(normalizeBloodMode('invalid'), 'reduced');
  assert.equal(cycleBloodMode('off'), 'reduced');
  assert.equal(cycleBloodMode('reduced'), 'full');
  assert.equal(cycleBloodMode('full'), 'off');
  assert.equal(getBloodBudget('full', 'high').perHitParticles, 8);
  assert.equal(getBloodBudget('full', 'low').perHitParticles, 5);
  assert.equal(getBloodBudget('reduced', 'low').perHitParticles, 2);
});

test('blood off mode emits zero particles and zero decals across 100 hits', () => {
  const state = createBloodFxState();
  for (let i = 0; i < 100; i++) {
    const res = spawnBloodHit(state, {
      x: i * 0.5, y: 1.1, z: -2.0, groundY: 0.12,
      dirX: 0.6, dirZ: 0.8, mode: 'off', qualityTier: 'high',
    });
    assert.equal(res.spawnedParticles, 0);
    assert.equal(res.spawnedDecal, false);
    assert.equal(res.neutralDust, true);
  }
  assert.equal(state.activeParticles, 0);
  assert.equal(state.activeDecals, 0);
  stepBloodFxState(state, 0.016, 'off');
  assert.equal(state.activeParticles, 0);
  assert.equal(state.activeDecals, 0);
});

test('blood reduced mode caps particles <= 24, decals <= 8, and fades decals over 10 s', () => {
  const state = createBloodFxState();
  for (let i = 0; i < 40; i++) {
    const res = spawnBloodHit(state, {
      x: 5 + i * 0.1, y: 1.0, z: 3, groundY: 0.12,
      dirX: 1, dirZ: 0, mode: 'reduced', qualityTier: 'high',
    });
    assert.equal(res.spawnedParticles, BLOOD_CAPS.reduced.perHitParticles);
    assert.equal(res.spawnedDecal, true);
  }
  assert.ok(state.activeParticles <= 24);
  assert.equal(state.activeDecals, 8);

  for (let i = 0; i < state.decals.length; i++) {
    const d = state.decals[i];
    if (!d.active) continue;
    assert.ok(Math.abs(d.y - 0.134) < 0.001, 'decal must lie flat on ground height');
    assert.ok(Number.isFinite(d.x) && Number.isFinite(d.z));
  }

  for (let s = 0; s < 170; s++) stepBloodFxState(state, 0.05, 'reduced'); // 8.5s -> 1.5s left (fading)
  assert.equal(state.activeParticles, 0);
  assert.equal(state.activeDecals, 8);
  assert.ok(state.decals[0].opacity > 0.8 && state.decals[0].opacity <= 1.0);

  for (let s = 0; s < 20; s++) stepBloodFxState(state, 0.05, 'reduced'); // 9.5s -> 0.5s left
  assert.ok(state.decals[0].opacity < 0.5 && state.decals[0].opacity > 0.1);

  for (let s = 0; s < 15; s++) stepBloodFxState(state, 0.05, 'reduced'); // > 10s
  assert.equal(state.activeDecals, 0);
});

test('blood full mode caps particles <= 64, decals <= 24, and expires after 20 s', () => {
  const state = createBloodFxState();
  for (let i = 0; i < 50; i++) {
    const res = spawnBloodHit(state, {
      x: -10 + i * 0.2, y: 1.25, z: 12, groundY: 0.12,
      dirX: -0.4, dirZ: 0.9, mode: 'full', qualityTier: 'high',
    });
    assert.equal(res.spawnedParticles, 8);
    assert.equal(res.spawnedDecal, true);
  }
  assert.equal(state.activeParticles, 64);
  assert.equal(state.activeDecals, 24);

  // Switching down to reduced immediately trims live FX to reduced caps
  stepBloodFxState(state, 0.016, 'reduced');
  assert.ok(state.activeParticles <= 24);
  assert.ok(state.activeDecals <= 8);

  // Refill in full and verify 20s lifetime
  resetBloodFxState(state);
  spawnBloodHit(state, { x: 0, y: 1.1, z: 0, groundY: 0.12, dirX: 0, dirZ: 1, mode: 'full' });
  assert.equal(state.activeParticles, 8);
  assert.equal(state.activeDecals, 1);

  for (let s = 0; s < 380; s++) stepBloodFxState(state, 0.05, 'full'); // 19.0s
  assert.equal(state.activeDecals, 1);
  assert.ok(state.decals[0].opacity > 0.3 && state.decals[0].opacity < 0.7);

  for (let s = 0; s < 25; s++) stepBloodFxState(state, 0.05, 'full'); // 20.25s
  assert.equal(state.activeDecals, 0);
});
