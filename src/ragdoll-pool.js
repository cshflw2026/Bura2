/**
 * Pure pooled ragdoll lifecycle manager: max 12 bodies, sleep detection (<0.05 m/s for 0.75 s),
 * oldest sleeping -> oldest active recycling, and <=1.5 ms frame solver budget guard.
 * Zero DOM, zero WebGL, zero Math.random(), zero per-frame heap allocations.
 */

import { DEFAULT_ROAD_GRAPH, getGraphGroundHeightAt } from './road-graph.js';
import {
  RAGDOLL_PARTICLES,
  createRagdollBody,
  initRagdollPoseFromTransform,
} from './ragdoll-skeleton.js';
import {
  RAGDOLL_PHYSICS_CONFIG,
  applyImpulseSpread,
  computeRagdollMaxSpeed,
  stepFixedAccumulator,
  stepRagdollBodyFixed,
} from './ragdoll.js';
import {
  createRagdollBroadphaseScratch,
  prepareRagdollBroadphase,
  resolveRagdollCollisions,
} from './ragdoll-collision.js';

export const RAGDOLL_POOL_SIZE = 12;
export const RAGDOLL_TIER_CAPS = Object.freeze({ low: 6, medium: 8, high: 12 });
export const RAGDOLL_SOLVER_BUDGET_MS = 1.5;

export function getRagdollPoolLimit(qualityTier = 'high') {
  return RAGDOLL_TIER_CAPS[qualityTier] || RAGDOLL_POOL_SIZE;
}

function shouldWakeFromVehicleList(x, z, list) {
  if (!list) return false;
  for (let i = 0; i < list.length; i++) {
    const v = list[i];
    if (v && v.active !== false && Math.abs(v.speed || 0) > 0.35) {
      if (Math.abs(x - v.x) < 3.4 && Math.abs(z - v.z) < 3.4) return true;
    }
  }
  return false;
}

export function createRagdollPool(graph = DEFAULT_ROAD_GRAPH) {
  const bodies = [];
  for (let i = 0; i < RAGDOLL_POOL_SIZE; i++) {
    bodies.push(createRagdollBody(i));
  }
  const broadphase = createRagdollBroadphaseScratch();
  const colContext = {
    worldColliders: null,
    playerCar: null,
    traffic: null,
    police: null,
    graph,
    applyVelTransfer: true,
    broadphase,
  };
  const stepOptions = {
    iterations: RAGDOLL_PHYSICS_CONFIG.solverIterations,
    resolveWorldCollisions: (body, finalPass) => {
      colContext.applyVelTransfer = finalPass;
      resolveRagdollCollisions(body, colContext);
    },
  };

  return {
    bodies,
    accumulator: 0,
    activeCount: 0,
    sleepingCount: 0,
    budgetCursor: 0,
    lastSolverMs: 0,
    lastBudgetDeferred: false,
    broadphase,
    _colContext: colContext,
    _stepOptions: stepOptions,
    _stepState: {
      worldColliders: null,
      playerCar: null,
      traffic: null,
      police: null,
      startMs: 0,
    },
    _onSubstep: null,
  };
}

export function resetRagdollPool(pool) {
  if (!pool) return;
  for (let i = 0; i < pool.bodies.length; i++) {
    const b = pool.bodies[i];
    b.active = false;
    b.sleeping = false;
    b.sleepTimer = 0;
    b.ageSec = 0;
    b.blendTimerSec = 0;
    b.opacity = 1.0;
    b.hasStartPose = false;
  }
  pool.accumulator = 0;
  pool.activeCount = 0;
  pool.sleepingCount = 0;
  pool.budgetCursor = 0;
  pool.lastSolverMs = 0;
  pool.lastBudgetDeferred = false;
}

function recountPool(pool) {
  let active = 0;
  let sleeping = 0;
  for (let i = 0; i < pool.bodies.length; i++) {
    const b = pool.bodies[i];
    if (b.active) {
      active += 1;
      if (b.sleeping) sleeping += 1;
    }
  }
  pool.activeCount = active;
  pool.sleepingCount = sleeping;
}

export function enforceRagdollPoolCap(pool, qualityTier = 'high') {
  if (!pool) return 0;
  const cap = getRagdollPoolLimit(qualityTier);
  const bodies = pool.bodies;
  for (let i = cap; i < bodies.length; i++) {
    if (bodies[i].active) {
      bodies[i].active = false;
      bodies[i].sleeping = false;
      bodies[i].hasStartPose = false;
    }
  }
  recountPool(pool);
  return pool.activeCount;
}

export function acquireRagdollSlot(pool, preferredKind = 'ped', qualityTier = 'high') {
  const bodies = pool.bodies;
  const limit = Math.min(bodies.length, getRagdollPoolLimit(qualityTier));
  for (let i = 0; i < limit; i++) {
    if (!bodies[i].active) return bodies[i];
  }

  let bestSleepNonPlayer = null;
  let bestSleepAny = null;
  let bestActiveNonPlayer = null;
  let bestActiveAny = null;

  for (let i = 0; i < limit; i++) {
    const b = bodies[i];
    const isPlayer = b.kind === 'player' && preferredKind !== 'player';
    if (b.sleeping) {
      if (!isPlayer && (!bestSleepNonPlayer || b.ageSec > bestSleepNonPlayer.ageSec)) {
        bestSleepNonPlayer = b;
      }
      if (!bestSleepAny || b.ageSec > bestSleepAny.ageSec) {
        bestSleepAny = b;
      }
    } else {
      if (!isPlayer && (!bestActiveNonPlayer || b.ageSec > bestActiveNonPlayer.ageSec)) {
        bestActiveNonPlayer = b;
      }
      if (!bestActiveAny || b.ageSec > bestActiveAny.ageSec) {
        bestActiveAny = b;
      }
    }
  }

  return bestSleepNonPlayer || bestSleepAny || bestActiveNonPlayer || bestActiveAny || bodies[0];
}

export function spawnRagdollFromTransform(pool, opts) {
  const body = acquireRagdollSlot(pool, opts.kind || 'ped', opts.qualityTier || 'high');
  const groundH = getGraphGroundHeightAt(pool._colContext.graph, opts.x, opts.z);
  const y = Number.isFinite(opts.y) ? opts.y : (groundH === null ? 0.0 : groundH);

  body.active = true;
  body.kind = opts.kind || 'ped';
  body.variant = opts.variant ?? 0;
  body.sourceSlot = opts.sourceSlot ?? -1;
  body.hasStartPose = false;
  body.blendDurationSec = opts.blendDurationSec ?? 0.1;

  if (body.kind === 'player') {
    body.maxLifetimeSec = opts.maxLifetimeSec ?? 2.4;
    body.fadeOutSec = opts.fadeOutSec ?? 0;
  } else {
    const defaultLife = opts.qualityTier === 'low' ? 7.0 : 12.0;
    body.maxLifetimeSec = opts.maxLifetimeSec ?? defaultLife;
    body.fadeOutSec = opts.fadeOutSec ?? 1.0;
  }

  initRagdollPoseFromTransform(
    body,
    opts.x,
    y,
    opts.z,
    opts.heading || 0,
    opts.vx || 0,
    opts.vy || 0,
    opts.vz || 0,
    RAGDOLL_PHYSICS_CONFIG.fixedDt
  );

  if (opts.impX || opts.impY || opts.impZ) {
    applyImpulseSpread(
      body,
      opts.hitParticle ?? RAGDOLL_PARTICLES.CHEST,
      opts.impX || 0,
      opts.impY || 0,
      opts.impZ || 0,
      RAGDOLL_PHYSICS_CONFIG.fixedDt
    );
  }

  recountPool(pool);
  return body;
}

export function releasePlayerRagdolls(pool) {
  if (!pool) return;
  for (let i = 0; i < pool.bodies.length; i++) {
    if (pool.bodies[i].active && pool.bodies[i].kind === 'player') {
      pool.bodies[i].active = false;
      pool.bodies[i].sleeping = false;
      pool.bodies[i].hasStartPose = false;
    }
  }
  recountPool(pool);
}

function runPoolSubstep(pool, fixedDt) {
  const bodies = pool.bodies;
  const colCtx = pool._colContext;
  const stepOpts = pool._stepOptions;
  const st = pool._stepState;
  const len = bodies.length;
  let processed = 0;

  for (let offset = 0; offset < len; offset++) {
    const idx = (pool.budgetCursor + offset) % len;
    const b = bodies[idx];
    if (!b.active || b.sleeping) continue;

    const elapsedMs = performance.now() - st.startMs;
    if (elapsedMs >= RAGDOLL_SOLVER_BUDGET_MS * 0.96 && processed > 0) {
      pool.budgetCursor = idx;
      pool.lastBudgetDeferred = true;
      break;
    }

    stepOpts.iterations = elapsedMs >= RAGDOLL_SOLVER_BUDGET_MS * 0.6
      ? RAGDOLL_PHYSICS_CONFIG.minIterationsOnTightBudget
      : RAGDOLL_PHYSICS_CONFIG.solverIterations;

    prepareRagdollBroadphase(b, colCtx.worldColliders, colCtx.traffic, colCtx.police, pool.broadphase);
    stepRagdollBodyFixed(b, stepOpts);

    const maxSpeed = computeRagdollMaxSpeed(b, fixedDt);
    if (maxSpeed < RAGDOLL_PHYSICS_CONFIG.sleepSpeedThreshold) {
      b.sleepTimer += fixedDt;
      if (b.sleepTimer >= RAGDOLL_PHYSICS_CONFIG.sleepSustainSec) {
        b.sleeping = true;
        b.prevPos.set(b.pos);
      }
    } else {
      b.sleepTimer = 0;
    }
    processed += 1;
  }
}

export function stepRagdollPool(pool, rawDt, worldColliders = null, playerCar = null, traffic = null, police = null, qualityTier = 'high') {
  if (!pool || !Number.isFinite(rawDt) || rawDt <= 0) {
    if (pool) pool.lastSolverMs = 0;
    return 0;
  }

  enforceRagdollPoolCap(pool, qualityTier);
  const dt = Math.min(RAGDOLL_PHYSICS_CONFIG.maxAccumulatorSec, rawDt);
  const startMs = performance.now();
  pool.lastBudgetDeferred = false;

  const bodies = pool.bodies;
  for (let i = 0; i < bodies.length; i++) {
    const b = bodies[i];
    if (!b.active) continue;
    b.ageSec += dt;
    b.blendTimerSec += dt;
    if (b.ageSec >= b.maxLifetimeSec) {
      b.active = false;
      b.sleeping = false;
      b.hasStartPose = false;
      continue;
    }
    if (b.fadeOutSec > 0 && b.ageSec > b.maxLifetimeSec - b.fadeOutSec) {
      b.opacity = Math.max(0, (b.maxLifetimeSec - b.ageSec) / b.fadeOutSec);
    } else {
      b.opacity = 1.0;
    }
    if (b.sleeping) {
      const px = b.pos[0];
      const pz = b.pos[2];
      const wakeFromPlayer = playerCar && Math.abs(playerCar.speed || 0) > 0.35
        && Math.abs(px - playerCar.x) < 3.4 && Math.abs(pz - playerCar.z) < 3.4;
      if (wakeFromPlayer || shouldWakeFromVehicleList(px, pz, traffic?.pool) || shouldWakeFromVehicleList(px, pz, police?.cruisers)) {
        b.sleeping = false;
        b.sleepTimer = 0;
      }
    }
  }

  pool._colContext.worldColliders = worldColliders;
  pool._colContext.playerCar = playerCar;
  pool._colContext.traffic = traffic;
  pool._colContext.police = police;
  pool._stepState.startMs = startMs;

  if (!pool._onSubstep) {
    pool._onSubstep = (fdt) => runPoolSubstep(pool, fdt);
  }

  const substeps = stepFixedAccumulator(pool, dt, pool._onSubstep);
  if (!pool.lastBudgetDeferred) {
    pool.budgetCursor = 0;
  }
  pool.lastSolverMs = performance.now() - startMs;
  recountPool(pool);
  return substeps;
}
