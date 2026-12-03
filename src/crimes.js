/**
 * Pure crime detection & witness line-of-sight evaluation.
 * Zero DOM, zero WebGL, zero per-frame heap allocations, zero Math.random().
 */

import { clampDt, registerWitnessedCrime } from './wanted.js';

export const CRIME_TYPES = Object.freeze({
  HIT_PEDESTRIAN: 'HIT_PEDESTRIAN',
  RAM_CAR: 'RAM_CAR',
  SPEEDING_NEAR_POLICE: 'SPEEDING_NEAR_POLICE',
  CRASH_POLICE: 'CRASH_POLICE',
  SHOOT_PEDESTRIAN: 'SHOOT_PEDESTRIAN',
  SHOOT_HOSTILE: 'SHOOT_HOSTILE',
  SHOOT_POLICE: 'SHOOT_POLICE',
});

export const CRIME_SEVERITY = Object.freeze({
  [CRIME_TYPES.HIT_PEDESTRIAN]: 1,
  [CRIME_TYPES.RAM_CAR]: 1,
  [CRIME_TYPES.SPEEDING_NEAR_POLICE]: 1,
  [CRIME_TYPES.CRASH_POLICE]: 2,
  [CRIME_TYPES.SHOOT_PEDESTRIAN]: 1,
  [CRIME_TYPES.SHOOT_HOSTILE]: 1,
  [CRIME_TYPES.SHOOT_POLICE]: 2,
});

export const CRIME_CONFIG = Object.freeze({
  witnessRadius: 25.0,
  witnessRadiusSq: 625.0,
  peripheralAwareDist: 7.0,
  speedTrapRadius: 15.0,
  speedTrapRadiusSq: 225.0,
  speedingThresholdMs: 25.001, // > 90 km/h (25.0 m/s)
  speedCooldownSec: 2.5,
  crashCooldownSec: 1.5,
  ramCooldownSec: 1.2,
  pedCooldownSec: 0.9,
  shotPedCooldownSec: 0.6,
  shotPoliceCooldownSec: 1.0,
});

export function createCrimeDetectorState() {
  return {
    speedCooldown: 0,
    policeCrashCooldown: 0,
    ramCooldown: 0,
    pedCooldown: 0,
    shotPedCooldown: 0,
    shotPoliceCooldown: 0,
    hostileWantedGranted: false,
    lastTriggeredType: null,
    lastWitnessed: false,
    impactEvents: {
      hitPedestrian: false,
      victimIdx: -1,
      pedX: 0,
      pedZ: 0,
      rammedTraffic: false,
      ramX: 0,
      ramZ: 0,
      crashedPolice: false,
      policeX: 0,
      policeZ: 0,
    },
  };
}

/**
 * 2D XZ segment-AABB intersection (t in [0, 1]). Returns true if blocked by building box.
 */
export function segmentBlockedByBuilding(x1, z1, x2, z2, box) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  let tMin = 0.0;
  let tMax = 1.0;

  if (Math.abs(dx) < 1e-6) {
    if (x1 < box.minX || x1 > box.maxX) return false;
  } else {
    const invDx = 1.0 / dx;
    let t1 = (box.minX - x1) * invDx;
    let t2 = (box.maxX - x1) * invDx;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }

  if (Math.abs(dz) < 1e-6) {
    if (z1 < box.minZ || z1 > box.maxZ) return false;
  } else {
    const invDz = 1.0 / dz;
    let t1 = (box.minZ - z1) * invDz;
    let t2 = (box.maxZ - z1) * invDz;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }

  return tMin >= 0.0 && tMin <= 1.0;
}

export function hasLineOfSightXZ(x1, z1, x2, z2, buildingBoxes) {
  if (!buildingBoxes || buildingBoxes.length === 0) return true;
  for (let i = 0; i < buildingBoxes.length; i++) {
    if (segmentBlockedByBuilding(x1, z1, x2, z2, buildingBoxes[i])) {
      return false;
    }
  }
  return true;
}

/**
 * Returns true if any active pedestrian (excluding victimIdx) or police unit
 * is within 25m with unobstructed line of sight (and facing/near-field for pedestrians).
 */
export function hasCrimeWitness(crimeX, crimeZ, pedestrians, police, buildingBoxes, excludePedIdx = -1) {
  if (police) {
    if (police.cruisers) {
      for (let i = 0; i < police.cruisers.length; i++) {
        const u = police.cruisers[i];
        if (!u.active) continue;
        const dx = crimeX - u.x;
        const dz = crimeZ - u.z;
        const dSq = dx * dx + dz * dz;
        if (dSq <= CRIME_CONFIG.witnessRadiusSq && hasLineOfSightXZ(u.x, u.z, crimeX, crimeZ, buildingBoxes)) {
          return true;
        }
      }
    }
    if (police.officers) {
      for (let i = 0; i < police.officers.length; i++) {
        const o = police.officers[i];
        if (!o.active || o.state === 'DOWNED') continue;
        const dx = crimeX - o.x;
        const dz = crimeZ - o.z;
        const dSq = dx * dx + dz * dz;
        if (dSq <= CRIME_CONFIG.witnessRadiusSq && hasLineOfSightXZ(o.x, o.z, crimeX, crimeZ, buildingBoxes)) {
          return true;
        }
      }
    }
  }

  if (pedestrians && pedestrians.pool) {
    for (let i = 0; i < pedestrians.pool.length; i++) {
      if (i === excludePedIdx) continue;
      const p = pedestrians.pool[i];
      if (!p.active || p.state === 'DOWNED' || p.state === 'FLINCH' || p.flinchTimer > 0) continue;
      const dx = crimeX - p.x;
      const dz = crimeZ - p.z;
      const dSq = dx * dx + dz * dz;
      if (dSq > CRIME_CONFIG.witnessRadiusSq) continue;

      const dist = Math.sqrt(dSq);
      if (dist > CRIME_CONFIG.peripheralAwareDist) {
        const fwdX = Math.sin(p.heading);
        const fwdZ = Math.cos(p.heading);
        const dot = (dx * fwdX + dz * fwdZ) / dist;
        if (dot < -0.34) continue;
      }
      if (hasLineOfSightXZ(p.x, p.z, crimeX, crimeZ, buildingBoxes)) {
        return true;
      }
    }
  }

  return false;
}

function tryCommitCrime(crimeState, wantedState, type, x, z, pedestrians, police, buildingBoxes, excludePedIdx, directPoliceWitness) {
  const witnessed = directPoliceWitness ||
    hasCrimeWitness(x, z, pedestrians, police, buildingBoxes, excludePedIdx);
  crimeState.lastTriggeredType = type;
  crimeState.lastWitnessed = witnessed;
  if (!witnessed) return 0;
  return registerWitnessedCrime(wantedState, CRIME_SEVERITY[type]);
}

/**
 * Evaluate impact & speeding crimes for the current step.
 * Returns crime type string if a witnessed crime raised wanted level, else null.
 */
export function stepCrimeDetection(crimeState, dt, wantedState, player, playerCar, pedestrians, police, buildingBoxes) {
  const stepDt = clampDt(dt);
  crimeState.speedCooldown = Math.max(0, crimeState.speedCooldown - stepDt);
  crimeState.policeCrashCooldown = Math.max(0, crimeState.policeCrashCooldown - stepDt);
  crimeState.ramCooldown = Math.max(0, crimeState.ramCooldown - stepDt);
  crimeState.pedCooldown = Math.max(0, crimeState.pedCooldown - stepDt);
  crimeState.shotPedCooldown = Math.max(0, crimeState.shotPedCooldown - stepDt);
  crimeState.shotPoliceCooldown = Math.max(0, crimeState.shotPoliceCooldown - stepDt);
  crimeState.lastTriggeredType = null;
  crimeState.lastWitnessed = false;

  if (!player || player.mode !== 'DRIVING' || !playerCar) return null;

  const ev = crimeState.impactEvents;
  let raisedType = null;

  if (ev.crashedPolice && crimeState.policeCrashCooldown <= 0) {
    if (tryCommitCrime(crimeState, wantedState, CRIME_TYPES.CRASH_POLICE, ev.policeX, ev.policeZ, pedestrians, police, buildingBoxes, -1, true) > 0) {
      raisedType = CRIME_TYPES.CRASH_POLICE;
    }
    crimeState.policeCrashCooldown = CRIME_CONFIG.crashCooldownSec;
  }

  if (ev.hitPedestrian && crimeState.pedCooldown <= 0) {
    if (tryCommitCrime(crimeState, wantedState, CRIME_TYPES.HIT_PEDESTRIAN, ev.pedX, ev.pedZ, pedestrians, police, buildingBoxes, ev.victimIdx, false) > 0) {
      raisedType = CRIME_TYPES.HIT_PEDESTRIAN;
    }
    crimeState.pedCooldown = CRIME_CONFIG.pedCooldownSec;
  }

  if (ev.rammedTraffic && crimeState.ramCooldown <= 0) {
    if (tryCommitCrime(crimeState, wantedState, CRIME_TYPES.RAM_CAR, ev.ramX, ev.ramZ, pedestrians, police, buildingBoxes, -1, false) > 0) {
      raisedType = CRIME_TYPES.RAM_CAR;
    }
    crimeState.ramCooldown = CRIME_CONFIG.ramCooldownSec;
  }

  if (crimeState.speedCooldown <= 0 && Math.abs(playerCar.speed) > CRIME_CONFIG.speedingThresholdMs && police && police.cruisers) {
    for (let i = 0; i < police.cruisers.length; i++) {
      const u = police.cruisers[i];
      if (!u.active) continue;
      const dx = playerCar.x - u.x;
      const dz = playerCar.z - u.z;
      if (dx * dx + dz * dz <= CRIME_CONFIG.speedTrapRadiusSq &&
          hasLineOfSightXZ(u.x, u.z, playerCar.x, playerCar.z, buildingBoxes)) {
        if (tryCommitCrime(crimeState, wantedState, CRIME_TYPES.SPEEDING_NEAR_POLICE, playerCar.x, playerCar.z, pedestrians, police, buildingBoxes, -1, true) > 0) {
          raisedType = CRIME_TYPES.SPEEDING_NEAR_POLICE;
        }
        crimeState.speedCooldown = CRIME_CONFIG.speedCooldownSec;
        break;
      }
    }
  }

  return raisedType;
}

function isRayCloseToUnit(ox, oy, oz, dx, dy, dz, maxCheckDist, tx, ty, tz, radius, buildingBoxes) {
  const vx = tx - ox;
  const vy = ty - oy;
  const vz = tz - oz;
  const proj = vx * dx + vy * dy + vz * dz;
  if (proj < -0.5 || proj > maxCheckDist + 1.5) return false;
  const clamped = proj < 0 ? 0 : proj;
  const cx = ox + dx * clamped - tx;
  const cy = oy + dy * clamped - ty;
  const cz = oz + dz * clamped - tz;
  if (cx * cx + cy * cy + cz * cz > radius * radius) return false;
  return hasLineOfSightXZ(ox, oz, tx, tz, buildingBoxes);
}

export function isShotTargetingPolice(ox, oy, oz, dx, dy, dz, maxRange, hit, police, buildingBoxes) {
  if (!police) return false;
  if (hit && hit.hitType === 'police') return true;
  const checkDist = hit && hit.hitType === 'wall' ? Math.min(maxRange, hit.dist + 0.5) : maxRange;
  if (police.officers) {
    for (let i = 0; i < police.officers.length; i++) {
      const o = police.officers[i];
      if (!o.active || o.state === 'DOWNED') continue;
      if (isRayCloseToUnit(ox, oy, oz, dx, dy, dz, checkDist, o.x, (o.y || 0.12) + 1.0, o.z, 2.4, buildingBoxes)) {
        return true;
      }
    }
  }
  if (police.cruisers) {
    for (let i = 0; i < police.cruisers.length; i++) {
      const u = police.cruisers[i];
      if (!u.active) continue;
      if (isRayCloseToUnit(ox, oy, oz, dx, dy, dz, checkDist, u.x, 0.75, u.z, 2.6, buildingBoxes)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Evaluate shooting crimes: shooting at/hitting police gives 2 stars (cap 3);
 * shooting a pedestrian gives 1 star if witnessed within 25m with LoS.
 */
export function reportPlayerShotCrime(
  crimeState, wantedState, hit,
  ox, oy, oz, dx, dy, dz, maxRange,
  pedestrians, police, buildingBoxes
) {
  if (!crimeState || !wantedState) return null;
  if (hit && hit.hitType === 'hostile') {
    if (!crimeState.hostileWantedGranted && wantedState.level < 1) {
      if (tryCommitCrime(crimeState, wantedState, CRIME_TYPES.SHOOT_HOSTILE, hit.hitX, hit.hitZ, pedestrians, police, buildingBoxes, -1, false) > 0) {
        crimeState.hostileWantedGranted = true;
        return CRIME_TYPES.SHOOT_HOSTILE;
      }
    }
    return null;
  }

  if (isShotTargetingPolice(ox, oy, oz, dx, dy, dz, maxRange, hit, police, buildingBoxes)) {
    if (crimeState.shotPoliceCooldown <= 0) {
      crimeState.shotPoliceCooldown = CRIME_CONFIG.shotPoliceCooldownSec;
      const hx = hit ? hit.hitX : ox;
      const hz = hit ? hit.hitZ : oz;
      if (tryCommitCrime(crimeState, wantedState, CRIME_TYPES.SHOOT_POLICE, hx, hz, pedestrians, police, buildingBoxes, -1, true) > 0) {
        return CRIME_TYPES.SHOOT_POLICE;
      }
    }
    return null;
  }

  if (hit && hit.hitType === 'ped' && crimeState.shotPedCooldown <= 0) {
    crimeState.shotPedCooldown = CRIME_CONFIG.shotPedCooldownSec;
    if (tryCommitCrime(crimeState, wantedState, CRIME_TYPES.SHOOT_PEDESTRIAN, hit.hitX, hit.hitZ, pedestrians, police, buildingBoxes, hit.targetIndex, false) > 0) {
      return CRIME_TYPES.SHOOT_PEDESTRIAN;
    }
  }
  return null;
}
