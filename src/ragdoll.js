/**
 * Pure Verlet ragdoll solver with bone distance constraints, knee/elbow/neck angle limits,
 * damping 0.98, fixed 1/60s timestep (accumulator capped at 0.1s), and zero allocations.
 * Zero DOM, zero WebGL, zero Math.random().
 */

import {
  PARTICLE_COUNT,
  PARTICLE_INV_MASS,
  PARTICLE_RADII,
  BONE_LINKS,
  PRIMARY_BONE_INDICES,
  ANGLE_LIMITS,
} from './ragdoll-skeleton.js';

export const RAGDOLL_PHYSICS_CONFIG = Object.freeze({
  fixedDt: 1 / 60,
  maxAccumulatorSec: 0.1,
  maxSubstepsPerFrame: 6,
  gravity: 20.0,
  damping: 0.98,
  groundFriction: 0.72,
  solverIterations: 8,
  minIterationsOnTightBudget: 4,
  sleepSpeedThreshold: 0.05,
  sleepSustainSec: 0.75,
});

function clampVal(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function applyImpulseToParticle(body, particleIdx, dvx, dvy, dvz, fixedDt = RAGDOLL_PHYSICS_CONFIG.fixedDt) {
  if (!body || particleIdx < 0 || particleIdx >= PARTICLE_COUNT) return;
  const o = particleIdx * 3;
  body.prevPos[o] -= dvx * fixedDt;
  body.prevPos[o + 1] -= dvy * fixedDt;
  body.prevPos[o + 2] -= dvz * fixedDt;
  body.sleeping = false;
  body.sleepTimer = 0;
}

export function applyImpulseSpread(body, hitParticleIdx, dvx, dvy, dvz, fixedDt = RAGDOLL_PHYSICS_CONFIG.fixedDt) {
  if (!body) return;
  const ho = hitParticleIdx * 3;
  const hx = body.pos[ho];
  const hy = body.pos[ho + 1];
  const hz = body.pos[ho + 2];

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const o = i * 3;
    const dx = body.pos[o] - hx;
    const dy = body.pos[o + 1] - hy;
    const dz = body.pos[o + 2] - hz;
    const dist = Math.hypot(dx, dy, dz);
    const weight = i === hitParticleIdx ? 1.0 : Math.max(0.15, 1.0 - dist * 1.15);
    body.prevPos[o] -= dvx * weight * fixedDt;
    body.prevPos[o + 1] -= dvy * weight * fixedDt;
    body.prevPos[o + 2] -= dvz * weight * fixedDt;
  }
  body.sleeping = false;
  body.sleepTimer = 0;
}

export function integrateRagdollVerlet(body, dt = RAGDOLL_PHYSICS_CONFIG.fixedDt, gravity = RAGDOLL_PHYSICS_CONFIG.gravity) {
  const pos = body.pos;
  const prev = body.prevPos;
  const damping = RAGDOLL_PHYSICS_CONFIG.damping;
  const gravStep = gravity * dt * dt;

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const o = i * 3;
    const x = pos[o];
    const y = pos[o + 1];
    const z = pos[o + 2];
    const vx = (x - prev[o]) * damping;
    const vy = (y - prev[o + 1]) * damping;
    const vz = (z - prev[o + 2]) * damping;

    prev[o] = x;
    prev[o + 1] = y;
    prev[o + 2] = z;

    pos[o] = x + vx;
    pos[o + 1] = y + vy - gravStep;
    pos[o + 2] = z + vz;
  }
}

function solveDistanceConstraint(pos, link) {
  const a = link.a * 3;
  const b = link.b * 3;
  const dx = pos[b] - pos[a];
  const dy = pos[b + 1] - pos[a + 1];
  const dz = pos[b + 2] - pos[a + 2];
  const dist = Math.hypot(dx, dy, dz);
  if (dist < 1e-6) return;
  if (link.minOnly && dist >= link.restLen) return;

  const wA = PARTICLE_INV_MASS[link.a];
  const wB = PARTICLE_INV_MASS[link.b];
  const wSum = wA + wB;
  if (wSum <= 0) return;

  const diff = ((dist - link.restLen) / dist) * link.stiffness;
  const corrA = (wA / wSum) * diff;
  const corrB = (wB / wSum) * diff;

  pos[a] += dx * corrA;
  pos[a + 1] += dy * corrA;
  pos[a + 2] += dz * corrA;
  pos[b] -= dx * corrB;
  pos[b + 1] -= dy * corrB;
  pos[b + 2] -= dz * corrB;
}

function rotateVecAroundAxis(vx, vy, vz, ax, ay, az, angleRad) {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  const dot = vx * ax + vy * ay + vz * az;
  const cx = ay * vz - az * vy;
  const cy = az * vx - ax * vz;
  const cz = ax * vy - ay * vx;
  return [
    vx * c + cx * s + ax * dot * (1 - c),
    vy * c + cy * s + ay * dot * (1 - c),
    vz * c + cz * s + az * dot * (1 - c),
  ];
}

function solveAngleConstraint(pos, lim) {
  const ia = lim.a * 3;
  const ib = lim.b * 3;
  const ic = lim.c * 3;

  const ux = pos[ia] - pos[ib];
  const uy = pos[ia + 1] - pos[ib + 1];
  const uz = pos[ia + 2] - pos[ib + 2];
  const vx = pos[ic] - pos[ib];
  const vy = pos[ic + 1] - pos[ib + 1];
  const vz = pos[ic + 2] - pos[ib + 2];

  const lu = Math.hypot(ux, uy, uz);
  const lv = Math.hypot(vx, vy, vz);
  if (lu < 1e-5 || lv < 1e-5) return;

  const cosTheta = clampVal((ux * vx + uy * vy + uz * vz) / (lu * lv), -1, 1);
  const theta = Math.acos(cosTheta);
  if (theta >= lim.minAngle && theta <= lim.maxAngle) return;

  const target = theta < lim.minAngle ? lim.minAngle : lim.maxAngle;
  const dTheta = (target - theta) * lim.stiffness;

  let ax = uy * vz - uz * vy;
  let ay = uz * vx - ux * vz;
  let az = ux * vy - uy * vx;
  let aLen = Math.hypot(ax, ay, az);
  if (aLen < 1e-5) {
    // Deterministic perpendicular axis if collinear
    if (Math.abs(ux) < 0.8 * lu) {
      ax = 0; ay = -uz; az = uy;
    } else {
      ax = -uz; ay = 0; az = ux;
    }
    aLen = Math.hypot(ax, ay, az);
    if (aLen < 1e-5) return;
  }
  ax /= aLen; ay /= aLen; az /= aLen;

  const wA = PARTICLE_INV_MASS[lim.a];
  const wC = PARTICLE_INV_MASS[lim.c];
  const wSum = wA + wC;
  const shareA = wSum > 0 ? wA / wSum : 0.5;
  const shareC = 1 - shareA;

  const rotU = rotateVecAroundAxis(ux, uy, uz, ax, ay, az, -dTheta * shareA);
  const rotV = rotateVecAroundAxis(vx, vy, vz, ax, ay, az, dTheta * shareC);

  pos[ia] = pos[ib] + rotU[0];
  pos[ia + 1] = pos[ib + 1] + rotU[1];
  pos[ia + 2] = pos[ib + 2] + rotU[2];
  pos[ic] = pos[ib] + rotV[0];
  pos[ic + 1] = pos[ib + 1] + rotV[1];
  pos[ic + 2] = pos[ib + 2] + rotV[2];
}

export function resolveFloorContactSimple(body, floorY = 0) {
  const pos = body.pos;
  const prev = body.prevPos;
  const friction = RAGDOLL_PHYSICS_CONFIG.groundFriction;

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const o = i * 3;
    const minY = floorY + PARTICLE_RADII[i];
    if (pos[o + 1] < minY) {
      pos[o + 1] = minY;
      if (prev[o + 1] < minY) prev[o + 1] = minY;
      const vx = pos[o] - prev[o];
      const vz = pos[o + 2] - prev[o + 2];
      prev[o] = pos[o] - vx * friction;
      prev[o + 2] = pos[o + 2] - vz * friction;
    }
  }
}

export function stepRagdollBodyFixed(body, options = null) {
  if (!body || !body.active || body.sleeping) return;

  const dt = RAGDOLL_PHYSICS_CONFIG.fixedDt;
  const gravity = options?.gravity ?? RAGDOLL_PHYSICS_CONFIG.gravity;
  const iterations = options?.iterations ?? RAGDOLL_PHYSICS_CONFIG.solverIterations;
  const solveWorld = options?.resolveWorldCollisions;

  integrateRagdollVerlet(body, dt, gravity);

  for (let it = 0; it < iterations; it++) {
    for (let k = 0; k < BONE_LINKS.length; k++) {
      solveDistanceConstraint(body.pos, BONE_LINKS[k]);
    }
    for (let k = 0; k < ANGLE_LIMITS.length; k++) {
      solveAngleConstraint(body.pos, ANGLE_LIMITS[k]);
    }
    if (solveWorld) {
      solveWorld(body, it === iterations - 1);
    } else if (options?.floorY !== undefined) {
      resolveFloorContactSimple(body, options.floorY);
    }
  }

  // Final strict distance pass so bone lengths stay locked after world pushout
  for (let pass = 0; pass < 2; pass++) {
    for (let k = 0; k < BONE_LINKS.length; k++) {
      solveDistanceConstraint(body.pos, BONE_LINKS[k]);
    }
  }
  if (solveWorld) solveWorld(body, true);
  else if (options?.floorY !== undefined) resolveFloorContactSimple(body, options.floorY);
}

export function computeRagdollMaxSpeed(body, fixedDt = RAGDOLL_PHYSICS_CONFIG.fixedDt) {
  let maxSq = 0;
  const invDt = 1 / fixedDt;
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const o = i * 3;
    const vx = (body.pos[o] - body.prevPos[o]) * invDt;
    const vy = (body.pos[o + 1] - body.prevPos[o + 1]) * invDt;
    const vz = (body.pos[o + 2] - body.prevPos[o + 2]) * invDt;
    const sq = vx * vx + vy * vy + vz * vz;
    if (sq > maxSq) maxSq = sq;
  }
  return Math.sqrt(maxSq);
}

export function computeRagdollKineticEnergy(body, fixedDt = RAGDOLL_PHYSICS_CONFIG.fixedDt) {
  let ke = 0;
  const invDt = 1 / fixedDt;
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const o = i * 3;
    const vx = (body.pos[o] - body.prevPos[o]) * invDt;
    const vy = (body.pos[o + 1] - body.prevPos[o + 1]) * invDt;
    const vz = (body.pos[o + 2] - body.prevPos[o + 2]) * invDt;
    const mass = 1 / PARTICLE_INV_MASS[i];
    ke += 0.5 * mass * (vx * vx + vy * vy + vz * vz);
  }
  return ke;
}

export function computeMaxBoneLengthErrorRatio(body) {
  let maxErr = 0;
  for (let idx = 0; idx < PRIMARY_BONE_INDICES.length; idx++) {
    const link = BONE_LINKS[PRIMARY_BONE_INDICES[idx]];
    const a = link.a * 3;
    const b = link.b * 3;
    const d = Math.hypot(body.pos[b] - body.pos[a], body.pos[b + 1] - body.pos[a + 1], body.pos[b + 2] - body.pos[a + 2]);
    const err = Math.abs(d - link.restLen) / link.restLen;
    if (err > maxErr) maxErr = err;
  }
  return maxErr;
}

export function stepFixedAccumulator(simState, rawDt, onSubstep) {
  if (!Number.isFinite(rawDt) || rawDt <= 0) return 0;
  simState.accumulator = Math.min(
    RAGDOLL_PHYSICS_CONFIG.maxAccumulatorSec,
    (Number.isFinite(simState.accumulator) && simState.accumulator > 0 ? simState.accumulator : 0) + rawDt
  );
  let substeps = 0;
  const fixedDt = RAGDOLL_PHYSICS_CONFIG.fixedDt;
  while (simState.accumulator >= fixedDt && substeps < RAGDOLL_PHYSICS_CONFIG.maxSubstepsPerFrame) {
    onSubstep(fixedDt);
    simState.accumulator -= fixedDt;
    substeps += 1;
  }
  return substeps;
}
