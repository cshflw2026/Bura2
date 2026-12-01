/**
 * Pure ambient traffic planner: pooled lane-following vehicles, gap keeping,
 * obstacle braking, seeded streaming, and distance-based behavior LOD.
 * Zero DOM, zero WebGL, zero per-frame heap allocations.
 */

import { SAVE_SEED, createSeededRng } from './rng.js';

export const TRAFFIC_CONFIG = {
  poolSize: 8,
  targetActive: 6,
  laneOffsetX: 2.15,
  minSpeedMs: 25 / 3.6, // 25 km/h (~6.94 m/s)
  maxSpeedMs: 45 / 3.6, // 45 km/h (12.5 m/s)
  accel: 5.5,
  brakeDecel: 16.0,
  minGapMeters: 7.5,
  carLength: 4.0,
  carRadius: 1.05,
  streetMinZ: -114.0,
  streetMaxZ: 114.0,
  spawnMinAhead: 46.0,
  spawnMaxAhead: 96.0,
  despawnDist: 108.0,
  lodDistance: 40.0,
  lodStepInterval: 0.1,
  variantCount: 6,
};

function createTrafficCar(slotIndex) {
  return {
    id: slotIndex,
    active: false,
    lane: 0, // 0 = -Z (x = -2.15, heading = Math.PI), 1 = +Z (x = +2.15, heading = 0)
    dir: -1,
    x: 0,
    y: 0,
    z: 0,
    heading: Math.PI,
    speed: 0,
    targetSpeed: 9.0,
    wheelSpin: 0,
    steerAngle: 0,
    braking: false,
    variant: slotIndex % TRAFFIC_CONFIG.variantCount,
    lodAccum: 0,
    isLodFar: false,
    bumpTimer: 0,
  };
}

export function createTrafficState(seed = SAVE_SEED) {
  const pool = [];
  for (let i = 0; i < TRAFFIC_CONFIG.poolSize; i++) {
    pool.push(createTrafficCar(i));
  }
  return {
    pool,
    rng: createSeededRng((seed ^ 0x9E3779B9) >>> 0),
    activeCount: 0,
    spawnCount: 0,
    wheelRadius: 0.43,
  };
}

function isLaneClearAt(traffic, lane, z, minCenterGap, playerCar, player) {
  for (let i = 0; i < traffic.pool.length; i++) {
    const c = traffic.pool[i];
    if (!c.active || c.lane !== lane) continue;
    if (Math.abs(c.z - z) < minCenterGap) return false;
  }
  const laneX = lane === 0 ? -TRAFFIC_CONFIG.laneOffsetX : TRAFFIC_CONFIG.laneOffsetX;
  if (playerCar && Math.abs(playerCar.x - laneX) < 2.2 && Math.abs(playerCar.z - z) < minCenterGap) {
    return false;
  }
  if (player && player.visible && Math.abs(player.x - laneX) < 1.8 && Math.abs(player.z - z) < 14.0) {
    return false;
  }
  return true;
}

function spawnCar(traffic, carSlot, focusZ, playerCar, player, initialSpread) {
  const lane = traffic.rng.int(0, 1);
  const dir = lane === 0 ? -1 : 1;
  let spawnZ;

  if (initialSpread) {
    const lo = Math.max(TRAFFIC_CONFIG.streetMinZ + 4, focusZ - 90);
    const hi = Math.min(TRAFFIC_CONFIG.streetMaxZ - 4, focusZ + 90);
    spawnZ = traffic.rng.range(lo, hi);
  } else {
    // Spawn ahead of traffic flow relative to player window (or behind in opposite direction outside view)
    const dist = traffic.rng.range(TRAFFIC_CONFIG.spawnMinAhead, TRAFFIC_CONFIG.spawnMaxAhead);
    const side = traffic.rng.next() < 0.72 ? -dir : dir;
    spawnZ = focusZ + side * dist;
  }

  if (spawnZ < TRAFFIC_CONFIG.streetMinZ + 2 || spawnZ > TRAFFIC_CONFIG.streetMaxZ - 2) {
    return false;
  }

  const requiredGap = TRAFFIC_CONFIG.minGapMeters + TRAFFIC_CONFIG.carLength + 4.0;
  if (!isLaneClearAt(traffic, lane, spawnZ, requiredGap, playerCar, player)) {
    return false;
  }

  carSlot.active = true;
  carSlot.lane = lane;
  carSlot.dir = dir;
  carSlot.x = lane === 0 ? -TRAFFIC_CONFIG.laneOffsetX : TRAFFIC_CONFIG.laneOffsetX;
  carSlot.y = 0;
  carSlot.z = spawnZ;
  carSlot.heading = dir > 0 ? 0 : Math.PI;
  carSlot.targetSpeed = traffic.rng.range(TRAFFIC_CONFIG.minSpeedMs, TRAFFIC_CONFIG.maxSpeedMs);
  carSlot.speed = carSlot.targetSpeed * 0.9;
  carSlot.wheelSpin = 0;
  carSlot.steerAngle = 0;
  carSlot.braking = false;
  carSlot.variant = traffic.rng.int(0, TRAFFIC_CONFIG.variantCount - 1);
  carSlot.lodAccum = 0;
  carSlot.isLodFar = Math.abs(spawnZ - focusZ) > TRAFFIC_CONFIG.lodDistance;
  carSlot.bumpTimer = 0;
  traffic.spawnCount += 1;
  return true;
}

export function seedInitialTraffic(traffic, focusZ, playerCar, player) {
  for (let attempt = 0; attempt < 40 && countActive(traffic) < TRAFFIC_CONFIG.targetActive; attempt++) {
    const slot = findInactiveSlot(traffic);
    if (!slot) break;
    spawnCar(traffic, slot, focusZ, playerCar, player, true);
  }
  traffic.activeCount = countActive(traffic);
}

function findInactiveSlot(traffic) {
  for (let i = 0; i < traffic.pool.length; i++) {
    if (!traffic.pool[i].active) return traffic.pool[i];
  }
  return null;
}

function countActive(traffic) {
  let n = 0;
  for (let i = 0; i < traffic.pool.length; i++) {
    if (traffic.pool[i].active) n += 1;
  }
  return n;
}

function findNearestAheadGap(traffic, self, playerCar, player, pedestrians) {
  let minCenterDist = 999.0;
  const selfDir = self.dir;
  const laneHalfW = 1.65;

  // 1. Other ambient traffic cars in same lane ahead
  for (let i = 0; i < traffic.pool.length; i++) {
    const other = traffic.pool[i];
    if (!other.active || other.id === self.id || other.lane !== self.lane) continue;
    const ahead = (other.z - self.z) * selfDir;
    if (ahead > 0 && ahead < minCenterDist) {
      minCenterDist = ahead;
    }
  }

  // 2. Player car ahead in lane (or parked overlapping lane)
  if (playerCar && Math.abs(playerCar.x - self.x) < laneHalfW) {
    const ahead = (playerCar.z - self.z) * selfDir;
    if (ahead > 0 && ahead < minCenterDist) {
      minCenterDist = ahead;
    }
  }

  // 3. Player standing/walking on the road ahead
  if (player && player.visible && Math.abs(player.x - self.x) < 1.35) {
    const ahead = (player.z - self.z) * selfDir;
    if (ahead > 0 && ahead - 1.4 < minCenterDist) {
      minCenterDist = Math.max(0.5, ahead - 1.4);
    }
  }

  // 4. Pedestrians crossing/on the road ahead
  if (pedestrians && pedestrians.pool) {
    for (let i = 0; i < pedestrians.pool.length; i++) {
      const p = pedestrians.pool[i];
      if (!p.active) continue;
      if (Math.abs(p.x - self.x) < 1.45) {
        const ahead = (p.z - self.z) * selfDir;
        if (ahead > 0 && ahead - 1.4 < minCenterDist) {
          minCenterDist = Math.max(0.5, ahead - 1.4);
        }
      }
    }
  }

  return minCenterDist;
}

function updateSingleTrafficCar(traffic, c, stepDt, focusZ, playerCar, player, pedestrians) {
  if (c.bumpTimer > 0) {
    c.bumpTimer = Math.max(0, c.bumpTimer - stepDt);
  }

  const centerGap = findNearestAheadGap(traffic, c, playerCar, player, pedestrians);
  const bumperGap = centerGap - TRAFFIC_CONFIG.carLength;

  let desiredSpeed = c.bumpTimer > 0 ? 0.0 : c.targetSpeed;
  c.braking = c.bumpTimer > 0;

  if (bumperGap < TRAFFIC_CONFIG.minGapMeters * 1.9) {
    if (bumperGap <= TRAFFIC_CONFIG.minGapMeters) {
      desiredSpeed = 0.0;
      c.braking = true;
    } else {
      const frac =
        (bumperGap - TRAFFIC_CONFIG.minGapMeters) / (TRAFFIC_CONFIG.minGapMeters * 0.9);
      desiredSpeed = Math.min(desiredSpeed, c.targetSpeed * frac);
      if (desiredSpeed < c.speed - 0.35) {
        c.braking = true;
      }
    }
  }

  if (c.speed < desiredSpeed) {
    c.speed = Math.min(desiredSpeed, c.speed + TRAFFIC_CONFIG.accel * stepDt);
  } else if (c.speed > desiredSpeed) {
    c.speed = Math.max(desiredSpeed, c.speed - TRAFFIC_CONFIG.brakeDecel * stepDt);
    c.braking = true;
  }

  // Hard anti-overlap clamp with same-lane leader
  let maxMove = c.speed * stepDt;
  const maxAllowedStep = Math.max(0, centerGap - (TRAFFIC_CONFIG.carLength + 0.65));
  if (maxMove > maxAllowedStep) {
    maxMove = maxAllowedStep;
    c.speed = 0;
    c.braking = true;
  }

  c.z += c.dir * maxMove;
  c.wheelSpin += maxMove / traffic.wheelRadius;
  c.isLodFar = Math.abs(c.z - focusZ) > TRAFFIC_CONFIG.lodDistance;
}

export function stepTraffic(traffic, dt, focusZ, playerCar, player, pedestrians) {
  const frameDt = dt > 0.05 ? 0.05 : dt < 0 ? 0 : dt;
  if (frameDt === 0) return;

  // 1. Despawn out-of-range or street-end vehicles
  for (let i = 0; i < traffic.pool.length; i++) {
    const c = traffic.pool[i];
    if (!c.active) continue;
    const distFromPlayer = Math.abs(c.z - focusZ);
    const outOfStreet = c.z < TRAFFIC_CONFIG.streetMinZ || c.z > TRAFFIC_CONFIG.streetMaxZ;
    if (distFromPlayer > TRAFFIC_CONFIG.despawnDist || outOfStreet) {
      c.active = false;
    }
  }

  // 2. Spawn up to targetActive from pool
  let active = countActive(traffic);
  if (active < TRAFFIC_CONFIG.targetActive) {
    for (let attempt = 0; attempt < 6 && active < TRAFFIC_CONFIG.targetActive; attempt++) {
      const slot = findInactiveSlot(traffic);
      if (!slot) break;
      if (spawnCar(traffic, slot, focusZ, playerCar, player, false)) {
        active += 1;
      }
    }
  }

  // 3. Update active vehicles with >40m distance LOD throttling
  for (let i = 0; i < traffic.pool.length; i++) {
    const c = traffic.pool[i];
    if (!c.active) continue;
    c.isLodFar = Math.abs(c.z - focusZ) > TRAFFIC_CONFIG.lodDistance;
    if (c.isLodFar) {
      c.lodAccum += frameDt;
      if (c.lodAccum < TRAFFIC_CONFIG.lodStepInterval) continue;
      const stepDt = Math.min(0.15, c.lodAccum);
      c.lodAccum = 0;
      updateSingleTrafficCar(traffic, c, stepDt, focusZ, playerCar, player, pedestrians);
    } else {
      c.lodAccum = 0;
      updateSingleTrafficCar(traffic, c, frameDt, focusZ, playerCar, player, pedestrians);
    }
  }

  traffic.activeCount = active;
}
