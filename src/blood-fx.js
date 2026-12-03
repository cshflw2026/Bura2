/**
 * Pure stylized blood particle & ground splatter decal pool simulation.
 * Zero DOM, zero WebGL, zero Math.random(), zero per-frame allocations.
 * Adults-only stylized violence: small droplets + flat ground decals only (no gore/dismemberment).
 */

import { SAVE_SEED, createSeededRng } from './rng.js';

export const BLOOD_MODES = Object.freeze(['off', 'reduced', 'full']);
export const DEFAULT_BLOOD_MODE = 'reduced';

export const MAX_BLOOD_PARTICLES = 64;
export const MAX_BLOOD_DECALS = 24;

export const BLOOD_CAPS = Object.freeze({
  off: Object.freeze({
    maxParticles: 0,
    maxDecals: 0,
    perHitParticles: 0,
    decalLifetimeSec: 0,
    fadeSec: 0,
  }),
  reduced: Object.freeze({
    maxParticles: 24,
    maxDecals: 8,
    perHitParticles: 3,
    decalLifetimeSec: 10,
    fadeSec: 1.5,
  }),
  full: Object.freeze({
    maxParticles: 64,
    maxDecals: 24,
    perHitParticles: 8,
    decalLifetimeSec: 20,
    fadeSec: 2.0,
  }),
});

export function normalizeBloodMode(mode) {
  if (mode === 'off' || mode === 'reduced' || mode === 'full') return mode;
  return DEFAULT_BLOOD_MODE;
}

export function cycleBloodMode(mode) {
  const cur = normalizeBloodMode(mode);
  if (cur === 'off') return 'reduced';
  if (cur === 'reduced') return 'full';
  return 'off';
}

export function getBloodBudget(mode, qualityTier = 'high') {
  const m = normalizeBloodMode(mode);
  const spec = BLOOD_CAPS[m];
  if (m === 'off') {
    return { mode: 'off', maxParticles: 0, maxDecals: 0, perHitParticles: 0, decalLifetimeSec: 0, fadeSec: 0 };
  }
  let maxParticles = spec.maxParticles;
  let maxDecals = spec.maxDecals;
  let perHit = spec.perHitParticles;
  if (m === 'full') {
    if (qualityTier === 'low') { maxParticles = 24; maxDecals = 10; perHit = 5; }
    else if (qualityTier === 'medium') { maxParticles = 40; maxDecals = 16; perHit = 6; }
  } else if (m === 'reduced') {
    if (qualityTier === 'low') { maxParticles = 10; maxDecals = 4; perHit = 2; }
    else if (qualityTier === 'medium') { maxParticles = 16; maxDecals = 6; perHit = 3; }
  }
  return {
    mode: m,
    maxParticles,
    maxDecals,
    perHitParticles: perHit,
    decalLifetimeSec: spec.decalLifetimeSec,
    fadeSec: spec.fadeSec,
  };
}

function createParticleSlot() {
  return {
    active: false,
    x: 0, y: 0, z: 0,
    vx: 0, vy: 0, vz: 0,
    groundY: 0,
    age: 0,
    maxAge: 0.45,
    size: 0.06,
    seq: 0,
  };
}

function createDecalSlot() {
  return {
    active: false,
    x: 0, y: 0, z: 0,
    yaw: 0,
    scaleX: 0.45,
    scaleZ: 0.45,
    age: 0,
    maxAge: 10,
    fadeSec: 1.5,
    opacity: 0,
    seq: 0,
  };
}

export function createBloodFxState(seed = SAVE_SEED + 31) {
  const particles = [];
  for (let i = 0; i < MAX_BLOOD_PARTICLES; i++) particles.push(createParticleSlot());
  const decals = [];
  for (let i = 0; i < MAX_BLOOD_DECALS; i++) decals.push(createDecalSlot());
  return {
    rng: createSeededRng(seed),
    particles,
    decals,
    activeParticles: 0,
    activeDecals: 0,
    seqCounter: 0,
  };
}

function acquireSlot(pool, cap, seqCounter) {
  if (cap <= 0) return null;
  let oldestIdx = 0;
  let oldestSeq = Infinity;
  for (let i = 0; i < cap; i++) {
    const slot = pool[i];
    if (!slot.active) {
      slot.seq = seqCounter;
      return slot;
    }
    if (slot.seq < oldestSeq) {
      oldestSeq = slot.seq;
      oldestIdx = i;
    }
  }
  const victim = pool[oldestIdx];
  victim.seq = seqCounter;
  return victim;
}

function trimPoolToCap(pool, cap) {
  let activeCount = 0;
  for (let i = 0; i < pool.length; i++) {
    if (!pool[i].active) continue;
    if (i >= cap) {
      pool[i].active = false;
    } else {
      activeCount += 1;
    }
  }
  return activeCount;
}

export function enforceBloodCaps(state, mode = DEFAULT_BLOOD_MODE, qualityTier = 'high') {
  const spec = getBloodBudget(mode, qualityTier);
  state.activeParticles = trimPoolToCap(state.particles, spec.maxParticles);
  state.activeDecals = trimPoolToCap(state.decals, spec.maxDecals);
}

export function spawnBloodHit(state, {
  x,
  y,
  z,
  groundY = 0,
  dirX = 0,
  dirZ = 1,
  mode = DEFAULT_BLOOD_MODE,
  qualityTier = 'high',
  speedScale = 1,
}) {
  if (!state) return { spawnedParticles: 0, spawnedDecal: false, neutralDust: true };
  const budget = getBloodBudget(mode, qualityTier);
  enforceBloodCaps(state, budget.mode, qualityTier);

  if (budget.mode === 'off') {
    return { spawnedParticles: 0, spawnedDecal: false, neutralDust: true };
  }

  const dLen = Math.hypot(dirX, dirZ);
  const nx = dLen > 0.001 ? dirX / dLen : 0;
  const nz = dLen > 0.001 ? dirZ / dLen : 1;
  const px = -nz;
  const pz = nx;
  const safeGround = Number.isFinite(groundY) ? groundY : 0;
  const startY = Math.max(safeGround + 0.08, Number.isFinite(y) ? y : safeGround + 1.0);
  const vScale = Number.isFinite(speedScale) ? Math.max(0.5, Math.min(2.0, speedScale)) : 1;

  let spawnedParticles = 0;
  for (let i = 0; i < budget.perHitParticles; i++) {
    state.seqCounter += 1;
    const slot = acquireSlot(state.particles, budget.maxParticles, state.seqCounter);
    if (!slot) break;
    const fwd = (1.6 + state.rng.next() * 2.8) * vScale;
    const side = (state.rng.next() * 2 - 1) * 1.9 * vScale;
    const up = (0.9 + state.rng.next() * 2.1) * vScale;
    slot.active = true;
    slot.x = x + (state.rng.next() - 0.5) * 0.14;
    slot.y = startY + (state.rng.next() - 0.5) * 0.12;
    slot.z = z + (state.rng.next() - 0.5) * 0.14;
    slot.vx = nx * fwd + px * side;
    slot.vy = up;
    slot.vz = nz * fwd + pz * side;
    slot.groundY = safeGround;
    slot.age = 0;
    slot.maxAge = 0.34 + state.rng.next() * 0.22;
    slot.size = 0.045 + state.rng.next() * 0.04;
    spawnedParticles += 1;
  }

  let spawnedDecal = false;
  state.seqCounter += 1;
  const decal = acquireSlot(state.decals, budget.maxDecals, state.seqCounter);
  if (decal) {
    decal.active = true;
    decal.x = x + nx * (0.12 + state.rng.next() * 0.35);
    decal.y = safeGround + 0.014;
    decal.z = z + nz * (0.12 + state.rng.next() * 0.35);
    decal.yaw = state.rng.next() * Math.PI * 2;
    const baseR = 0.38 + state.rng.next() * 0.28;
    decal.scaleX = baseR;
    decal.scaleZ = baseR * (0.78 + state.rng.next() * 0.44);
    decal.age = 0;
    decal.maxAge = budget.decalLifetimeSec;
    decal.fadeSec = budget.fadeSec;
    decal.opacity = 1;
    spawnedDecal = true;
  }

  enforceBloodCaps(state, budget.mode, qualityTier);
  return { spawnedParticles, spawnedDecal, neutralDust: false };
}

export function stepBloodFxState(state, dt, mode = DEFAULT_BLOOD_MODE, qualityTier = 'high') {
  if (!state) return;
  const stepDt = Number.isFinite(dt) && dt > 0 ? Math.min(0.05, dt) : 0;
  const budget = getBloodBudget(mode, qualityTier);

  if (budget.mode === 'off') {
    enforceBloodCaps(state, 'off', qualityTier);
    return;
  }

  let activeP = 0;
  for (let i = 0; i < budget.maxParticles; i++) {
    const p = state.particles[i];
    if (!p.active) continue;
    p.age += stepDt;
    if (p.age >= p.maxAge) {
      p.active = false;
      continue;
    }
    p.vy -= 14.0 * stepDt;
    p.x += p.vx * stepDt;
    p.y += p.vy * stepDt;
    p.z += p.vz * stepDt;
    const minY = p.groundY + 0.018;
    if (p.y <= minY) {
      p.y = minY;
      p.vy = 0;
      p.vx *= 0.65;
      p.vz *= 0.65;
    }
    activeP += 1;
  }
  for (let i = budget.maxParticles; i < state.particles.length; i++) {
    state.particles[i].active = false;
  }
  state.activeParticles = activeP;

  let activeD = 0;
  for (let i = 0; i < budget.maxDecals; i++) {
    const d = state.decals[i];
    if (!d.active) continue;
    d.age += stepDt;
    if (d.age >= d.maxAge) {
      d.active = false;
      d.opacity = 0;
      continue;
    }
    const remaining = d.maxAge - d.age;
    d.opacity = remaining < d.fadeSec ? Math.max(0, remaining / Math.max(0.01, d.fadeSec)) : 1;
    activeD += 1;
  }
  for (let i = budget.maxDecals; i < state.decals.length; i++) {
    state.decals[i].active = false;
  }
  state.activeDecals = activeD;
}

export function resetBloodFxState(state) {
  if (!state) return;
  for (let i = 0; i < state.particles.length; i++) state.particles[i].active = false;
  for (let i = 0; i < state.decals.length; i++) {
    state.decals[i].active = false;
    state.decals[i].opacity = 0;
  }
  state.activeParticles = 0;
  state.activeDecals = 0;
}
