/**
 * Pure ambient pedestrian planner across the 640m x 420m coastal district:
 * pooled promenade & block sidewalk walkers, intersection crosswalks only,
 * flee & stumble-recover reactions, seeded streaming, and >40m LOD scheduling.
 * Zero DOM, zero WebGL, zero per-frame heap allocations.
 */

import { SAVE_SEED, createSeededRng } from './rng.js';
import {
  DEFAULT_ROAD_GRAPH,
  clampPointToPolyList,
  isPointInPolyList,
} from './road-graph.js';
import {
  getGroundHeightAt,
  pushFromBoxList,
  pushFromCircleList,
} from './player-collision.js';
import {
  extractPedFocus,
  getWalkPolyAxis,
  clampCoordToPoly,
  findContainingWalkPoly,
  pickWalkableSpawn,
  tryStartCrosswalk,
  steerTowardWalkable,
  resolvePedWalkProgress,
} from './pedestrian-graph.js';

export const PED_STATES = {
  WALK: 'WALK',
  IDLE: 'IDLE',
  LOOK: 'LOOK',
  CROSSING: 'CROSSING',
  FLEE: 'FLEE',
  FLINCH: 'FLINCH',
  DOWNED: 'DOWNED',
};

export const PED_CONFIG = {
  poolSize: 12,
  targetActive: 10,
  radius: 0.34,
  walkMinSpeed: 1.25,
  walkMaxSpeed: 1.75,
  runSpeed: 4.5,
  seaSideMinX: -9.65,
  townSideMaxX: DEFAULT_ROAD_GRAPH.bounds.maxX - 0.5,
  streetMinZ: DEFAULT_ROAD_GRAPH.bounds.minZ + 0.5,
  streetMaxZ: DEFAULT_ROAD_GRAPH.bounds.maxZ - 0.5,
  spawnMinDist: 34.0,
  spawnMaxDist: 92.0,
  despawnDist: 108.0,
  lodDistance: 40.0,
  lodStepInterval: 0.1,
  carFleeSpeedMs: 20 / 3.6,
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
    id: slotIndex, active: false, state: PED_STATES.WALK, side: slotIndex % 2,
    polyIdx: 0, walkAxis: 'z', laneCoord: -6.8, dirZ: -1, dirSign: -1,
    x: 0, y: 0.12, z: 0, heading: 0, speed: 0, animSpeed: 0, walkSpeed: 1.45,
    stateTimer: 0, flinchLean: 0, hitCooldown: 0,
    crossAxis: 'x', crossZ: 0, crossTargetX: 0, crossTargetZ: 0,
    crossMinX: 0, crossMaxX: 0, crossMinZ: 0, crossMaxZ: 0,
    variant: slotIndex % PED_CONFIG.variantCount,
    lodAccum: 0, isLodFar: false, stuckTimer: 0,
    hp: 36, downedTimer: 0, opacity: 1, ragdollActive: false,
  };
}

export function createPedestrianState(seed = SAVE_SEED, graph = DEFAULT_ROAD_GRAPH) {
  const pool = [];
  for (let i = 0; i < PED_CONFIG.poolSize; i++) pool.push(createPedestrian(i));
  return { pool, graph, rng: createSeededRng((seed ^ 0xA5A51337) >>> 0), activeCount: 0, spawnCount: 0 };
}

function countActive(peds) {
  let n = 0;
  for (let i = 0; i < peds.pool.length; i++) if (peds.pool[i].active) n += 1;
  return n;
}

function findInactiveSlot(peds) {
  for (let i = 0; i < peds.pool.length; i++) if (!peds.pool[i].active) return peds.pool[i];
  return null;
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

function assignWalkPoly(p, rng, graph, preferSideIdx = -1) {
  const idx = findContainingWalkPoly(graph, p.x, p.z, preferSideIdx);
  if (idx >= 0) {
    p.polyIdx = idx;
    const poly = graph.walkablePolys[idx];
    p.walkAxis = getWalkPolyAxis(poly);
    p.laneCoord = p.walkAxis === 'z' ? p.x : p.z;
    clampCoordToPoly(p, poly, 0.55);
  }
}

function spawnPedestrian(peds, slot, focusX, focusZ, worldColliders, playerCar, player, initialSpread) {
  const pick = pickWalkableSpawn(
    peds.rng, peds.graph, focusX, focusZ, worldColliders, playerCar, PED_CONFIG.radius, initialSpread
  );
  if (!pick) return false;
  if (player && player.visible && Math.hypot(player.x - pick.x, player.z - pick.z) < 3.5) return false;
  if (!isPedClearOfPeers(peds, pick.x, pick.z, slot.id, 3.0)) return false;

  const dirSign = peds.rng.next() < 0.5 ? -1 : 1;
  slot.active = true;
  slot.state = peds.rng.next() < 0.22 ? PED_STATES.IDLE : PED_STATES.WALK;
  slot.polyIdx = pick.polyIdx; slot.walkAxis = pick.axis; slot.laneCoord = pick.laneCoord;
  slot.dirSign = dirSign; slot.dirZ = dirSign; slot.side = pick.x < 0 ? 0 : 1;
  slot.x = pick.x; slot.z = pick.z;
  slot.y = getGroundHeightAt(pick.x, pick.z) ?? 0.12;
  slot.heading = pick.axis === 'z' ? (dirSign > 0 ? 0 : Math.PI) : (dirSign > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
  slot.walkSpeed = peds.rng.range(PED_CONFIG.walkMinSpeed, PED_CONFIG.walkMaxSpeed);
  slot.speed = slot.state === PED_STATES.WALK ? slot.walkSpeed : 0;
  slot.animSpeed = slot.speed;
  slot.stateTimer = peds.rng.range(2.2, 6.5);
  slot.flinchLean = 0; slot.hitCooldown = 0;
  slot.variant = peds.rng.int(0, PED_CONFIG.variantCount - 1);
  slot.lodAccum = 0;
  slot.isLodFar = Math.hypot(pick.x - focusX, pick.z - focusZ) > PED_CONFIG.lodDistance;
  slot.hp = 36; slot.downedTimer = 0; slot.opacity = 1; slot.ragdollActive = false;
  peds.spawnCount += 1;
  return true;
}

export function seedInitialPedestrians(peds, focusOrPos, worldColliders, playerCar, player) {
  const { x: fx, z: fz } = extractPedFocus(focusOrPos, playerCar, player);
  for (let attempt = 0; attempt < 110 && countActive(peds) < PED_CONFIG.targetActive; attempt++) {
    const slot = findInactiveSlot(peds);
    if (!slot) break;
    spawnPedestrian(peds, slot, fx, fz, worldColliders, playerCar, player, true);
  }
  peds.activeCount = countActive(peds);
}

const _threatScratch = { x: 0, z: 0 };
const _escapeDirScratch = { x: 0, z: 0 };

function pushOutOfWorldAndSidewalk(p, graph, worldColliders) {
  const r = PED_CONFIG.radius;
  if (p.state === PED_STATES.CROSSING) {
    if (p.x < p.crossMinX) p.x = p.crossMinX;
    if (p.x > p.crossMaxX) p.x = p.crossMaxX;
    if (p.z < p.crossMinZ) p.z = p.crossMinZ;
    if (p.z > p.crossMaxZ) p.z = p.crossMaxZ;
  } else if (p.state !== PED_STATES.FLINCH) {
    clampPointToPolyList(p, graph.walkablePolys, r);
  }

  pushFromBoxList(p, worldColliders?.boxes, r);
  pushFromCircleList(p, worldColliders?.circles, r);

  if (p.x < PED_CONFIG.seaSideMinX) p.x = PED_CONFIG.seaSideMinX;
  if (p.x > PED_CONFIG.townSideMaxX) p.x = PED_CONFIG.townSideMaxX;
  if (p.z < PED_CONFIG.streetMinZ) p.z = PED_CONFIG.streetMinZ;
  if (p.z > PED_CONFIG.streetMaxZ) p.z = PED_CONFIG.streetMaxZ;

  // After collider pushout, ensure walkable constraint holds if not crossing/flinching
  if (p.state !== PED_STATES.CROSSING && p.state !== PED_STATES.FLINCH) {
    clampPointToPolyList(p, graph.walkablePolys, r);
    if (p.x < PED_CONFIG.seaSideMinX) p.x = PED_CONFIG.seaSideMinX;
  }
}

function checkThreat(p, playerCar, player) {
  if (playerCar && Math.abs(playerCar.speed) > PED_CONFIG.carFleeSpeedMs) {
    if (Math.hypot(p.x - playerCar.x, p.z - playerCar.z) < PED_CONFIG.carFleeRadius) {
      _threatScratch.x = playerCar.x;
      _threatScratch.z = playerCar.z;
      return _threatScratch;
    }
  }
  if (player && player.visible && player.speed > 4.6) {
    if (Math.hypot(p.x - player.x, p.z - player.z) < PED_CONFIG.sprintFleeRadius) {
      _threatScratch.x = player.x;
      _threatScratch.z = player.z;
      return _threatScratch;
    }
  }
  return null;
}

export function triggerPedestrianFlinch(p, awayFromX, awayFromZ, force = false) {
  if (p.state === PED_STATES.DOWNED) return false;
  if (!force && (p.state === PED_STATES.FLINCH || p.hitCooldown > 0)) return false;
  p.state = PED_STATES.FLINCH;
  p.stateTimer = 0.72;
  p.hitCooldown = 1.4;
  p.speed = 0;
  p.animSpeed = 0;
  p.flinchLean = 0.42;
  const dx = p.x - awayFromX;
  const dz = p.z - awayFromZ;
  const len = Math.hypot(dx, dz);
  if (len > 1e-2) {
    p.heading = Math.atan2(dx, dz);
    const push = force ? 0.14 : 0.42;
    p.x += (dx / len) * push;
    p.z += (dz / len) * push;
  }
  return true;
}

function updateSinglePedestrian(peds, p, stepDt, focusX, focusZ, worldColliders, playerCar, player, traffic) {
  if (p.state === PED_STATES.DOWNED) {
    p.speed = 0;
    p.animSpeed = 0;
    p.flinchLean = 0;
    p.downedTimer -= stepDt;
    p.opacity = p.downedTimer < 1.0 ? Math.max(0, p.downedTimer) : 1.0;
    if (p.downedTimer <= 0) {
      p.active = false;
      p.state = PED_STATES.WALK;
      p.downedTimer = 0;
      p.opacity = 1;
      p.ragdollActive = false;
    }
    return;
  }
  if (p.hitCooldown > 0) p.hitCooldown = Math.max(0, p.hitCooldown - stepDt);
  p.stateTimer -= stepDt;

  if (p.state !== PED_STATES.FLINCH) {
    const threat = checkThreat(p, playerCar, player);
    if (threat) {
      p.state = PED_STATES.FLEE;
      p.stateTimer = 2.0;
      steerTowardWalkable(p, peds.graph, _escapeDirScratch);
      const ax = p.x - threat.x;
      const az = p.z - threat.z;
      p.heading = Math.atan2(ax * 0.65 + _escapeDirScratch.x * 0.35, az * 0.65 + _escapeDirScratch.z * 0.35);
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
      if (!isPointInPolyList(p.x, p.z, peds.graph.walkablePolys, 0.2)) {
        steerTowardWalkable(p, peds.graph, _escapeDirScratch);
        p.heading = Math.atan2(_escapeDirScratch.x, _escapeDirScratch.z);
      }
    }
  } else if (p.state === PED_STATES.FLEE) {
    targetSpeed = PED_CONFIG.runSpeed;
    if (!isPointInPolyList(p.x, p.z, peds.graph.walkablePolys, 0.2)) {
      steerTowardWalkable(p, peds.graph, _escapeDirScratch);
      desiredHeading = Math.atan2(_escapeDirScratch.x, _escapeDirScratch.z);
    }
    if (p.stateTimer <= 0 && isPointInPolyList(p.x, p.z, peds.graph.walkablePolys, 0.1)) {
      p.state = PED_STATES.WALK;
      p.stateTimer = peds.rng.range(2.5, 5.5);
      assignWalkPoly(p, peds.rng, peds.graph, p.polyIdx);
    }
  } else if (p.state === PED_STATES.CROSSING) {
    targetSpeed = p.walkSpeed * 1.15;
    desiredHeading = Math.atan2(p.crossTargetX - p.x, p.crossTargetZ - p.z);
    if (Math.hypot(p.crossTargetX - p.x, p.crossTargetZ - p.z) < 0.35 || p.stateTimer <= 0) {
      clampPointToPolyList(p, peds.graph.walkablePolys, PED_CONFIG.radius + 0.1);
      assignWalkPoly(p, peds.rng, peds.graph, -1);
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
      if (peds.rng.next() < 0.25) p.dirSign = -p.dirSign;
    }
  } else {
    targetSpeed = p.walkSpeed;
    let poly = peds.graph.walkablePolys[p.polyIdx];
    if (!poly) {
      assignWalkPoly(p, peds.rng, peds.graph, -1);
      poly = peds.graph.walkablePolys[p.polyIdx];
    }
    if (poly) {
      const m = 0.65;
      if (p.walkAxis === 'z') {
        if ((p.dirSign > 0 && p.z >= poly.maxZ - m) || (p.dirSign < 0 && p.z <= poly.minZ + m)) {
          p.dirSign = -p.dirSign;
        }
        desiredHeading = Math.atan2((p.laneCoord - p.x) * 0.45, p.dirSign * 2.2);
      } else {
        if ((p.dirSign > 0 && p.x >= poly.maxX - m) || (p.dirSign < 0 && p.x <= poly.minX + m)) {
          p.dirSign = -p.dirSign;
        }
        desiredHeading = Math.atan2(p.dirSign * 2.2, (p.laneCoord - p.z) * 0.45);
      }
    }
    if (tryStartCrosswalk(p, peds.rng, peds.graph, traffic, playerCar)) {
      p.state = PED_STATES.CROSSING;
      p.stateTimer = 12.0;
    } else if (p.stateTimer <= 0) {
      const nearPlayer = player && player.visible && Math.hypot(player.x - p.x, player.z - p.z) < 9.5;
      p.state = nearPlayer && peds.rng.next() < 0.65 ? PED_STATES.LOOK : PED_STATES.IDLE;
      p.stateTimer = peds.rng.range(1.6, 3.8);
    }
  }

  const prevX = p.x;
  const prevZ = p.z;
  const hDiff = wrapAngle(desiredHeading - p.heading);
  p.heading = wrapAngle(p.heading + hDiff * Math.min(1, stepDt * 8.0));
  p.speed += (targetSpeed - p.speed) * Math.min(1, stepDt * 8.5);
  p.x += Math.sin(p.heading) * p.speed * stepDt;
  p.z += Math.cos(p.heading) * p.speed * stepDt;

  pushOutOfWorldAndSidewalk(p, peds.graph, worldColliders);
  const actualSpeed = stepDt > 1e-4 ? Math.hypot(p.x - prevX, p.z - prevZ) / stepDt : 0;
  resolvePedWalkProgress(p, peds.graph, stepDt, targetSpeed, actualSpeed);
  p.animSpeed = (targetSpeed <= 0 || p.state === PED_STATES.DOWNED || p.state === PED_STATES.FLINCH)
    ? 0 : Math.min(p.speed, actualSpeed);
  p.y = getGroundHeightAt(p.x, p.z) ?? 0.12;
  p.side = p.x < 0 ? 0 : 1;
  p.isLodFar = Math.hypot(p.x - focusX, p.z - focusZ) > PED_CONFIG.lodDistance;
}

export function stepPedestrians(peds, dt, focusOrPos, worldColliders, playerCar, player, traffic) {
  const frameDt = dt > 0.05 ? 0.05 : dt < 0 ? 0 : dt;
  if (frameDt === 0) return;

  const { x: focusX, z: focusZ } = extractPedFocus(focusOrPos, playerCar, player);

  for (let i = 0; i < peds.pool.length; i++) {
    const p = peds.pool[i];
    if (!p.active) continue;
    if (Math.hypot(p.x - focusX, p.z - focusZ) > PED_CONFIG.despawnDist) {
      p.active = false;
      p.state = PED_STATES.WALK;
      p.opacity = 1;
      p.downedTimer = 0;
      p.ragdollActive = false;
    }
  }

  let active = countActive(peds);
  if (active < PED_CONFIG.targetActive) {
    for (let attempt = 0; attempt < 10 && active < PED_CONFIG.targetActive; attempt++) {
      const slot = findInactiveSlot(peds);
      if (!slot) break;
      if (spawnPedestrian(peds, slot, focusX, focusZ, worldColliders, playerCar, player, false)) active += 1;
    }
  }

  for (let i = 0; i < peds.pool.length; i++) {
    const p = peds.pool[i];
    if (!p.active) continue;
    p.isLodFar = Math.hypot(p.x - focusX, p.z - focusZ) > PED_CONFIG.lodDistance;
    if (p.isLodFar) {
      p.lodAccum += frameDt;
      if (p.lodAccum < PED_CONFIG.lodStepInterval) continue;
      const stepDt = Math.min(0.15, p.lodAccum);
      p.lodAccum = 0;
      updateSinglePedestrian(peds, p, stepDt, focusX, focusZ, worldColliders, playerCar, player, traffic);
    } else {
      p.lodAccum = 0;
      updateSinglePedestrian(peds, p, frameDt, focusX, focusZ, worldColliders, playerCar, player, traffic);
    }
  }

  peds.activeCount = active;
}
