/**
 * Pure ambient pedestrian planner: pooled sidewalk/promenade walkers, crossing points,
 * flee & stumble-recover reactions, seeded streaming, and >40m LOD scheduling.
 * Zero DOM, zero WebGL, zero per-frame heap allocations.
 */

import { SAVE_SEED, createSeededRng } from './rng.js';
import {
  getGroundHeightAt,
  isSpotFree,
  pushFromBoxList,
  pushFromCircleList,
} from './player-collision.js';

export const PED_STATES = {
  WALK: 'WALK',
  IDLE: 'IDLE',
  LOOK: 'LOOK',
  CROSSING: 'CROSSING',
  FLEE: 'FLEE',
  FLINCH: 'FLINCH',
};

export const CROSSING_Z = [-60, -16, 30, 74];

export const PED_CONFIG = {
  poolSize: 12,
  targetActive: 10,
  radius: 0.34,
  walkMinSpeed: 1.25,
  walkMaxSpeed: 1.75,
  runSpeed: 4.5,
  seaSideMinX: -9.35,
  seaSideMaxX: -5.25,
  townSideMinX: 5.15,
  townSideMaxX: 8.2,
  streetMinZ: -112.0,
  streetMaxZ: 112.0,
  spawnMinDist: 36.0,
  spawnMaxDist: 92.0,
  despawnDist: 105.0,
  lodDistance: 40.0,
  lodStepInterval: 0.1,
  carFleeSpeedMs: 20 / 3.6, // 20 km/h (~5.56 m/s)
  carFleeRadius: 8.0,
  sprintFleeRadius: 4.6,
  variantCount: 6,
};

function wrapAngle(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function createPedestrian(slotIndex) {
  return {
    id: slotIndex,
    active: false,
    state: PED_STATES.WALK,
    side: slotIndex % 2, // 0 = promenade (-X), 1 = town sidewalk (+X)
    x: 0,
    y: 0.12,
    z: 0,
    heading: 0,
    speed: 0,
    walkSpeed: 1.45,
    laneX: -6.8,
    dirZ: -1,
    stateTimer: 0,
    crossZ: 30,
    crossTargetX: 6.2,
    flinchLean: 0,
    hitCooldown: 0,
    variant: slotIndex % PED_CONFIG.variantCount,
    lodAccum: 0,
    isLodFar: false,
  };
}

export function createPedestrianState(seed = SAVE_SEED) {
  const pool = [];
  for (let i = 0; i < PED_CONFIG.poolSize; i++) {
    pool.push(createPedestrian(i));
  }
  return {
    pool,
    rng: createSeededRng((seed ^ 0xA5A51337) >>> 0),
    activeCount: 0,
    spawnCount: 0,
  };
}

function countActive(peds) {
  let n = 0;
  for (let i = 0; i < peds.pool.length; i++) {
    if (peds.pool[i].active) n += 1;
  }
  return n;
}

function findInactiveSlot(peds) {
  for (let i = 0; i < peds.pool.length; i++) {
    if (!peds.pool[i].active) return peds.pool[i];
  }
  return null;
}

function pickLaneX(rng, side) {
  return side === 0
    ? rng.range(-7.6, -5.6)
    : rng.range(5.6, 7.8);
}

function isPedClearOfPeers(peds, x, z, selfId, minDist) {
  for (let i = 0; i < peds.pool.length; i++) {
    const o = peds.pool[i];
    if (!o.active || o.id === selfId) continue;
    const dx = o.x - x;
    const dz = o.z - z;
    if (dx * dx + dz * dz < minDist * minDist) return false;
  }
  return true;
}

function spawnPedestrian(peds, slot, focusZ, worldColliders, playerCar, player, initialSpread) {
  const side = peds.rng.int(0, 1);
  const laneX = pickLaneX(peds.rng, side);
  let spawnZ;

  if (initialSpread) {
    const lo = Math.max(PED_CONFIG.streetMinZ + 4, focusZ - 85);
    const hi = Math.min(PED_CONFIG.streetMaxZ - 4, focusZ + 85);
    spawnZ = peds.rng.range(lo, hi);
  } else {
    const dist = peds.rng.range(PED_CONFIG.spawnMinDist, PED_CONFIG.spawnMaxDist);
    const sign = peds.rng.next() < 0.65 ? -1 : 1;
    spawnZ = focusZ + sign * dist;
  }

  if (spawnZ < PED_CONFIG.streetMinZ + 2 || spawnZ > PED_CONFIG.streetMaxZ - 2) {
    return false;
  }
  if (!isSpotFree(laneX, spawnZ, PED_CONFIG.radius + 0.15, worldColliders, playerCar, false)) {
    return false;
  }
  if (player && player.visible && Math.hypot(player.x - laneX, player.z - spawnZ) < 3.5) {
    return false;
  }
  if (!isPedClearOfPeers(peds, laneX, spawnZ, slot.id, 3.0)) {
    return false;
  }

  const dirZ = peds.rng.next() < 0.5 ? -1 : 1;
  slot.active = true;
  slot.state = peds.rng.next() < 0.22 ? PED_STATES.IDLE : PED_STATES.WALK;
  slot.side = side;
  slot.x = laneX;
  slot.z = spawnZ;
  slot.y = getGroundHeightAt(laneX, spawnZ) ?? 0.12;
  slot.dirZ = dirZ;
  slot.laneX = laneX;
  slot.heading = dirZ > 0 ? 0 : Math.PI;
  slot.walkSpeed = peds.rng.range(PED_CONFIG.walkMinSpeed, PED_CONFIG.walkMaxSpeed);
  slot.speed = slot.state === PED_STATES.WALK ? slot.walkSpeed : 0;
  slot.stateTimer = peds.rng.range(2.0, 6.5);
  slot.crossZ = CROSSING_Z[0];
  slot.flinchLean = 0;
  slot.hitCooldown = 0;
  slot.variant = peds.rng.int(0, PED_CONFIG.variantCount - 1);
  slot.lodAccum = 0;
  slot.isLodFar = Math.abs(spawnZ - focusZ) > PED_CONFIG.lodDistance;
  peds.spawnCount += 1;
  return true;
}

export function seedInitialPedestrians(peds, focusZ, worldColliders, playerCar, player) {
  for (let attempt = 0; attempt < 80 && countActive(peds) < PED_CONFIG.targetActive; attempt++) {
    const slot = findInactiveSlot(peds);
    if (!slot) break;
    spawnPedestrian(peds, slot, focusZ, worldColliders, playerCar, player, true);
  }
  peds.activeCount = countActive(peds);
}

function isRoadClearForCrossing(zCross, traffic, playerCar) {
  if (playerCar && Math.abs(playerCar.x) < 4.8 && Math.abs(playerCar.z - zCross) < 16.0) {
    return false;
  }
  if (traffic && traffic.pool) {
    for (let i = 0; i < traffic.pool.length; i++) {
      const c = traffic.pool[i];
      if (c.active && Math.abs(c.z - zCross) < 15.0) return false;
    }
  }
  return true;
}

const _threatScratch = { x: 0, z: 0 };

function pushOutOfWorldAndSidewalk(p, worldColliders, allowRoad) {
  const r = PED_CONFIG.radius;
  pushFromBoxList(p, worldColliders?.boxes, r);
  pushFromCircleList(p, worldColliders?.circles, r);

  if (allowRoad) {
    if (p.x < PED_CONFIG.seaSideMinX) p.x = PED_CONFIG.seaSideMinX;
    if (p.x > PED_CONFIG.townSideMaxX) p.x = PED_CONFIG.townSideMaxX;
  } else if (p.side === 0) {
    if (p.x < PED_CONFIG.seaSideMinX) p.x = PED_CONFIG.seaSideMinX;
    if (p.x > PED_CONFIG.seaSideMaxX) p.x = PED_CONFIG.seaSideMaxX;
  } else {
    if (p.x < PED_CONFIG.townSideMinX) p.x = PED_CONFIG.townSideMinX;
    if (p.x > PED_CONFIG.townSideMaxX) p.x = PED_CONFIG.townSideMaxX;
  }

  if (p.z < PED_CONFIG.streetMinZ) {
    p.z = PED_CONFIG.streetMinZ;
    p.dirZ = 1;
  } else if (p.z > PED_CONFIG.streetMaxZ) {
    p.z = PED_CONFIG.streetMaxZ;
    p.dirZ = -1;
  }
}

function checkThreat(p, playerCar, player) {
  if (playerCar && Math.abs(playerCar.speed) > PED_CONFIG.carFleeSpeedMs) {
    const d = Math.hypot(p.x - playerCar.x, p.z - playerCar.z);
    if (d < PED_CONFIG.carFleeRadius) {
      _threatScratch.x = playerCar.x;
      _threatScratch.z = playerCar.z;
      return _threatScratch;
    }
  }
  if (player && player.visible && player.speed > 4.6) {
    const d = Math.hypot(p.x - player.x, p.z - player.z);
    if (d < PED_CONFIG.sprintFleeRadius) {
      _threatScratch.x = player.x;
      _threatScratch.z = player.z;
      return _threatScratch;
    }
  }
  return null;
}

export function triggerPedestrianFlinch(p, awayFromX, awayFromZ) {
  if (p.state === PED_STATES.FLINCH || p.hitCooldown > 0) return false;
  p.state = PED_STATES.FLINCH;
  p.stateTimer = 0.72;
  p.hitCooldown = 1.4;
  p.speed = 0;
  p.flinchLean = 0.42;
  const dx = p.x - awayFromX;
  const dz = p.z - awayFromZ;
  if (dx * dx + dz * dz > 1e-4) {
    p.heading = Math.atan2(dx, dz);
    p.x += (dx / Math.hypot(dx, dz)) * 0.42;
    p.z += (dz / Math.hypot(dx, dz)) * 0.42;
  }
  return true;
}

function updateSinglePedestrian(peds, p, stepDt, focusZ, worldColliders, playerCar, player, traffic) {
  if (p.hitCooldown > 0) {
    p.hitCooldown = Math.max(0, p.hitCooldown - stepDt);
  }
  p.stateTimer -= stepDt;

  if (p.state !== PED_STATES.FLINCH) {
    const threat = checkThreat(p, playerCar, player);
    if (threat) {
      p.state = PED_STATES.FLEE;
      p.stateTimer = 2.0;
      const awayX = p.x - threat.x;
      const safeSideX = p.side === 0 ? -7.6 : 7.0;
      const dirX = awayX * 0.65 + (safeSideX - p.x) * 0.35;
      const dirZ = (p.z - threat.z) * 0.5;
      p.heading = Math.atan2(dirX, Math.abs(dirZ) > 0.1 ? dirZ : p.dirZ);
    }
  }

  let targetSpeed = 0;
  let desiredHeading = p.heading;

  if (p.state === PED_STATES.FLINCH) {
    targetSpeed = 0;
    p.flinchLean = Math.max(0, p.flinchLean - stepDt * 0.65);
    if (p.stateTimer <= 0) {
      p.flinchLean = 0;
      p.state = PED_STATES.FLEE;
      p.stateTimer = 1.6;
      p.side = p.x < 0 ? 0 : 1;
      p.heading = Math.atan2((p.side === 0 ? -7.2 : 6.6) - p.x, p.dirZ);
    }
  } else if (p.state === PED_STATES.FLEE) {
    targetSpeed = PED_CONFIG.runSpeed;
    if (Math.abs(p.x) < 5.0) {
      const targetSafeX = p.x < 0 ? -7.2 : 6.8;
      desiredHeading = Math.atan2(targetSafeX - p.x, p.dirZ * 0.4);
    }
    if (p.stateTimer <= 0 && Math.abs(p.x) >= 5.0) {
      p.state = PED_STATES.WALK;
      p.stateTimer = peds.rng.range(2.5, 5.5);
      p.side = p.x < 0 ? 0 : 1;
      p.laneX = pickLaneX(peds.rng, p.side);
    }
  } else if (p.state === PED_STATES.CROSSING) {
    targetSpeed = p.walkSpeed * 1.15;
    desiredHeading = Math.atan2(p.crossTargetX - p.x, p.crossZ - p.z);
    if (Math.abs(p.crossTargetX - p.x) < 0.25) {
      p.side = p.side === 0 ? 1 : 0;
      p.laneX = pickLaneX(peds.rng, p.side);
      p.state = PED_STATES.WALK;
      p.stateTimer = peds.rng.range(3.0, 6.0);
    }
  } else if (p.state === PED_STATES.IDLE || p.state === PED_STATES.LOOK) {
    targetSpeed = 0;
    if (p.state === PED_STATES.LOOK && player && player.visible) {
      desiredHeading = Math.atan2(player.x - p.x, player.z - p.z);
    }
    if (p.stateTimer <= 0) {
      p.state = PED_STATES.WALK;
      p.stateTimer = peds.rng.range(3.0, 7.5);
      if (peds.rng.next() < 0.25) p.dirZ = -p.dirZ;
    }
  } else {
    targetSpeed = p.walkSpeed;
    desiredHeading = Math.atan2((p.laneX - p.x) * 0.45, p.dirZ * 2.2);
    for (let i = 0; i < CROSSING_Z.length; i++) {
      const cz = CROSSING_Z[i];
      if (Math.abs(p.z - cz) < 0.9 && peds.rng.next() < 0.045 && isRoadClearForCrossing(cz, traffic, playerCar)) {
        p.state = PED_STATES.CROSSING;
        p.crossZ = cz;
        p.crossTargetX = p.side === 0 ? 5.65 : -5.75;
        p.stateTimer = 10.0;
        break;
      }
    }
    if (p.state === PED_STATES.WALK && p.stateTimer <= 0) {
      const nearPlayer = player && player.visible && Math.hypot(player.x - p.x, player.z - p.z) < 9.5;
      p.state = nearPlayer && peds.rng.next() < 0.65 ? PED_STATES.LOOK : PED_STATES.IDLE;
      p.stateTimer = peds.rng.range(1.6, 3.8);
    }
  }

  const hDiff = wrapAngle(desiredHeading - p.heading);
  p.heading = wrapAngle(p.heading + hDiff * Math.min(1, stepDt * 8.0));
  p.speed += (targetSpeed - p.speed) * Math.min(1, stepDt * 8.5);
  p.x += Math.sin(p.heading) * p.speed * stepDt;
  p.z += Math.cos(p.heading) * p.speed * stepDt;

  const allowRoad = p.state === PED_STATES.CROSSING || (Math.abs(p.x) < 5.0 && (p.state === PED_STATES.FLEE || p.state === PED_STATES.FLINCH));
  pushOutOfWorldAndSidewalk(p, worldColliders, allowRoad);
  p.y = getGroundHeightAt(p.x, p.z) ?? 0.12;
  p.isLodFar = Math.abs(p.z - focusZ) > PED_CONFIG.lodDistance;
}

export function stepPedestrians(peds, dt, focusZ, worldColliders, playerCar, player, traffic) {
  const frameDt = dt > 0.05 ? 0.05 : dt < 0 ? 0 : dt;
  if (frameDt === 0) return;

  for (let i = 0; i < peds.pool.length; i++) {
    const p = peds.pool[i];
    if (!p.active) continue;
    if (Math.abs(p.z - focusZ) > PED_CONFIG.despawnDist || p.z < PED_CONFIG.streetMinZ - 1 || p.z > PED_CONFIG.streetMaxZ + 1) {
      p.active = false;
    }
  }

  let active = countActive(peds);
  if (active < PED_CONFIG.targetActive) {
    for (let attempt = 0; attempt < 8 && active < PED_CONFIG.targetActive; attempt++) {
      const slot = findInactiveSlot(peds);
      if (!slot) break;
      if (spawnPedestrian(peds, slot, focusZ, worldColliders, playerCar, player, false)) active += 1;
    }
  }

  for (let i = 0; i < peds.pool.length; i++) {
    const p = peds.pool[i];
    if (!p.active) continue;
    p.isLodFar = Math.abs(p.z - focusZ) > PED_CONFIG.lodDistance;
    if (p.isLodFar) {
      p.lodAccum += frameDt;
      if (p.lodAccum < PED_CONFIG.lodStepInterval) continue;
      const stepDt = Math.min(0.15, p.lodAccum);
      p.lodAccum = 0;
      updateSinglePedestrian(peds, p, stepDt, focusZ, worldColliders, playerCar, player, traffic);
    } else {
      p.lodAccum = 0;
      updateSinglePedestrian(peds, p, frameDt, focusZ, worldColliders, playerCar, player, traffic);
    }
  }

  peds.activeCount = active;
}

