/**
 * Pure ragdoll collisions against ground heights (road 0.0 / sidewalk 0.12),
 * building & prop boxes/circles (anti-tunneling swept up to 25 m/s),
 * and oriented vehicle OBBs with small velocity transfer.
 * Zero DOM, zero WebGL, zero Math.random(), zero per-frame heap allocations.
 */

import { getVehicleSpec } from './vehicles.js';
import {
  DISTRICT_BOUNDS,
  DEFAULT_ROAD_GRAPH,
  getGraphGroundHeightAt,
} from './road-graph.js';
import { PARTICLE_COUNT, PARTICLE_RADII } from './ragdoll-skeleton.js';
import { RAGDOLL_PHYSICS_CONFIG } from './ragdoll.js';

const SEA_WALL_MIN_X = -9.75;
const MAX_X = DISTRICT_BOUNDS.maxX - 0.5;
const MIN_Z = DISTRICT_BOUNDS.minZ + 0.5;
const MAX_Z = DISTRICT_BOUNDS.maxZ - 0.5;
const CAR_ROOF_DEFAULT = 1.45;
const CAR_ROOF_VAN = 1.85;
const VEH_VEL_TRANSFER = 0.22;

function getSafeGroundY(x, z, graph = DEFAULT_ROAD_GRAPH) {
  const h = getGraphGroundHeightAt(graph, x, z);
  return h === null ? 0.0 : h;
}

function pushParticleOutOfBoxXZ(pos, prev, o, r, b, applyVelTransfer) {
  const boxMaxY = Number.isFinite(b.maxY) ? b.maxY : 12.0;
  if (pos[o + 1] - r >= boxMaxY) return false;

  const minX = b.minX - r;
  const maxX = b.maxX + r;
  const minZ = b.minZ - r;
  const maxZ = b.maxZ + r;
  const px = pos[o];
  const pz = pos[o + 2];

  if (px <= minX || px >= maxX || pz <= minZ || pz >= maxZ) return false;

  const penLeft = px - minX;
  const penRight = maxX - px;
  const penBack = pz - minZ;
  const penFront = maxZ - pz;

  let nx = 0;
  let nz = 0;
  let best = penLeft;
  nx = -1;

  if (penRight < best) { best = penRight; nx = 1; nz = 0; }
  if (penBack < best) { best = penBack; nx = 0; nz = -1; }
  if (penFront < best) { best = penFront; nx = 0; nz = 1; }

  pos[o] += nx * best;
  pos[o + 2] += nz * best;

  if (applyVelTransfer) {
    const vx = pos[o] - prev[o];
    const vz = pos[o + 2] - prev[o + 2];
    const vn = vx * nx + vz * nz;
    if (vn < 0) {
      // Remove inward normal velocity + tiny restitution (0.12) and keep damped tangential slide
      const tx = vx - vn * nx;
      const tz = vz - vn * nz;
      prev[o] = pos[o] - (tx * 0.8 + nx * (-vn * 0.12));
      prev[o + 2] = pos[o + 2] - (tz * 0.8 + nz * (-vn * 0.12));
    } else {
      prev[o] = pos[o] - vx * 0.85;
      prev[o + 2] = pos[o + 2] - vz * 0.85;
    }
  }
  return true;
}

function pushParticleOutOfCircleXZ(pos, prev, o, r, c, applyVelTransfer) {
  const px = pos[o];
  const pz = pos[o + 2];
  const minD = r + c.r;
  const dx = px - c.x;
  const dz = pz - c.z;
  const dSq = dx * dx + dz * dz;
  if (dSq >= minD * minD) return false;
  if (pos[o + 1] - r >= 6.0) return false;

  let nx = 1;
  let nz = 0;
  let dist = Math.sqrt(dSq);
  if (dist > 1e-5) {
    nx = dx / dist;
    nz = dz / dist;
  } else {
    dist = 0;
  }
  const push = minD - dist;
  pos[o] += nx * push;
  pos[o + 2] += nz * push;

  if (applyVelTransfer) {
    const vx = pos[o] - prev[o];
    const vz = pos[o + 2] - prev[o + 2];
    const vn = vx * nx + vz * nz;
    if (vn < 0) {
      const tx = vx - vn * nx;
      const tz = vz - vn * nz;
      prev[o] = pos[o] - (tx * 0.8 + nx * (-vn * 0.12));
      prev[o + 2] = pos[o + 2] - (tz * 0.8 + nz * (-vn * 0.12));
    }
  }
  return true;
}

function pushParticleOutOfVehicleOBB(pos, prev, o, r, veh, handling, isVan, applyVelTransfer) {
  const roofY = isVan ? CAR_ROOF_VAN : CAR_ROOF_DEFAULT;
  if (pos[o + 1] - r >= roofY) return false;

  const sinH = Math.sin(veh.heading);
  const cosH = Math.cos(veh.heading);
  const dx = pos[o] - veh.x;
  const dz = pos[o + 2] - veh.z;

  // Vehicle OBB local frame: right (+cosH, -sinH), forward (+sinH, +cosH)
  const localX = dx * cosH - dz * sinH;
  const localZ = dx * sinH + dz * cosH;
  const hw = handling.halfW + r;
  const hl = handling.halfL + r;

  if (Math.abs(localX) >= hw || Math.abs(localZ) >= hl) return false;

  const penX = hw - Math.abs(localX);
  const penZ = hl - Math.abs(localZ);
  const penY = roofY + r - pos[o + 1];

  let wnx = 0;
  let wnz = 0;
  if (pos[o + 1] >= 0.85 && penY > 0 && penY < penX && penY < penZ) {
    pos[o + 1] += penY;
    if (prev[o + 1] > pos[o + 1]) prev[o + 1] = pos[o + 1];
  } else if (penX <= penZ) {
    const signX = localX >= 0 ? 1 : -1;
    wnx = cosH * signX;
    wnz = -sinH * signX;
    pos[o] += wnx * penX;
    pos[o + 2] += wnz * penX;
  } else {
    const signZ = localZ >= 0 ? 1 : -1;
    wnx = sinH * signZ;
    wnz = cosH * signZ;
    pos[o] += wnx * penZ;
    pos[o + 2] += wnz * penZ;
  }

  if (applyVelTransfer) {
    const fixedDt = RAGDOLL_PHYSICS_CONFIG.fixedDt;
    const carVx = sinH * (veh.speed || 0) * fixedDt;
    const carVz = cosH * (veh.speed || 0) * fixedDt;
    let vx = pos[o] - prev[o];
    let vz = pos[o + 2] - prev[o + 2];

    const vn = vx * wnx + vz * wnz;
    if (vn < 0) {
      vx -= vn * wnx * 1.1;
      vz -= vn * wnz * 1.1;
    }
    const speedMag = Math.abs(veh.speed || 0);
    if (speedMag > 0.2) {
      const impulseScale = VEH_VEL_TRANSFER;
      vx = vx * 0.78 + carVx * impulseScale + wnx * Math.min(0.05, speedMag * fixedDt * 0.25);
      vz = vz * 0.78 + carVz * impulseScale + wnz * Math.min(0.05, speedMag * fixedDt * 0.25);
      prev[o + 1] -= Math.min(0.025, speedMag * fixedDt * 0.14);
    } else {
      vx *= 0.82;
      vz *= 0.82;
    }
    prev[o] = pos[o] - vx;
    prev[o + 2] = pos[o + 2] - vz;
  }
  return true;
}

function shouldSkipBody(pos, prev, worldColliders, traffic, police, scratch) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const o = i * 3;
    const x = pos[o], px = prev[o], z = pos[o + 2], pz = prev[o + 2];
    if (x < minX) minX = x; if (px < minX) minX = px;
    if (x > maxX) maxX = x; if (px > maxX) maxX = px;
    if (z < minZ) minZ = z; if (pz < minZ) minZ = pz;
    if (z > maxZ) maxZ = z; if (pz > maxZ) maxZ = pz;
  }
  minX -= 0.8; maxX += 0.8; minZ -= 0.8; maxZ += 0.8;
  scratch.minX = minX; scratch.maxX = maxX; scratch.minZ = minZ; scratch.maxZ = maxZ;

  let bCount = 0;
  const boxes = worldColliders?.boxes;
  if (boxes) {
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (maxX > b.minX && minX < b.maxX && maxZ > b.minZ && minZ < b.maxZ && bCount < scratch.boxIdx.length) {
        scratch.boxIdx[bCount++] = i;
      }
    }
  }
  scratch.boxCount = bCount;

  let cCount = 0;
  const circles = worldColliders?.circles;
  if (circles) {
    for (let i = 0; i < circles.length; i++) {
      const c = circles[i];
      if (maxX > c.x - c.r && minX < c.x + c.r && maxZ > c.z - c.r && minZ < c.z + c.r && cCount < scratch.circleIdx.length) {
        scratch.circleIdx[cCount++] = i;
      }
    }
  }
  scratch.circleCount = cCount;

  let tCount = 0;
  if (traffic?.pool) {
    for (let i = 0; i < traffic.pool.length; i++) {
      const c = traffic.pool[i];
      if (c.active && maxX >= c.x - 4 && minX <= c.x + 4 && maxZ >= c.z - 4 && minZ <= c.z + 4 && tCount < scratch.trafficIdx.length) {
        scratch.trafficIdx[tCount++] = i;
      }
    }
  }
  scratch.trafficCount = tCount;

  let uCount = 0;
  if (police?.cruisers) {
    for (let i = 0; i < police.cruisers.length; i++) {
      const u = police.cruisers[i];
      if (u.active && maxX >= u.x - 4 && minX <= u.x + 4 && maxZ >= u.z - 4 && minZ <= u.z + 4 && uCount < scratch.cruiserIdx.length) {
        scratch.cruiserIdx[uCount++] = i;
      }
    }
  }
  scratch.cruiserCount = uCount;
}

export function createRagdollBroadphaseScratch() {
  return {
    boxCount: 0, boxIdx: new Int32Array(32),
    circleCount: 0, circleIdx: new Int32Array(32),
    trafficCount: 0, trafficIdx: new Int16Array(16),
    cruiserCount: 0, cruiserIdx: new Int16Array(16),
    minX: 0, maxX: 0, minZ: 0, maxZ: 0,
  };
}

export function prepareRagdollBroadphase(body, worldColliders, traffic, police, scratch) {
  shouldSkipBody(body.pos, body.prevPos, worldColliders, traffic, police, scratch);
}

function resolveSingleParticleStaticAndVehicles(pos, prev, i, r, worldColliders, playerCar, traffic, police, graph, applyVelTransfer, broadphase) {
  const o = i * 3;
  const boxes = worldColliders?.boxes;
  if (boxes) {
    const bLen = broadphase ? broadphase.boxCount : boxes.length;
    for (let idx = 0; idx < bLen; idx++) {
      const b = broadphase ? boxes[broadphase.boxIdx[idx]] : boxes[idx];
      if (pos[o] + r > b.minX && pos[o] - r < b.maxX && pos[o + 2] + r > b.minZ && pos[o + 2] - r < b.maxZ) {
        pushParticleOutOfBoxXZ(pos, prev, o, r, b, applyVelTransfer);
      }
    }
  }

  const circles = worldColliders?.circles;
  if (circles) {
    const cLen = broadphase ? broadphase.circleCount : circles.length;
    for (let idx = 0; idx < cLen; idx++) {
      const c = broadphase ? circles[broadphase.circleIdx[idx]] : circles[idx];
      const maxD = r + c.r;
      if (Math.abs(pos[o] - c.x) < maxD && Math.abs(pos[o + 2] - c.z) < maxD) {
        pushParticleOutOfCircleXZ(pos, prev, o, r, c, applyVelTransfer);
      }
    }
  }

  if (playerCar) {
    const ph = getVehicleSpec(playerCar.vehicleId).handling;
    if (Math.abs(pos[o] - playerCar.x) < ph.halfL + 1.2 && Math.abs(pos[o + 2] - playerCar.z) < ph.halfL + 1.2) {
      pushParticleOutOfVehicleOBB(pos, prev, o, r, playerCar, ph, playerCar.vehicleId === 'van', applyVelTransfer);
    }
  }

  if (traffic?.pool) {
    const count = broadphase ? broadphase.trafficCount : traffic.pool.length;
    for (let idx = 0; idx < count; idx++) {
      const c = broadphase ? traffic.pool[broadphase.trafficIdx[idx]] : traffic.pool[idx];
      if (!c.active) continue;
      const th = getVehicleSpec(c.vehicleId).handling;
      if (Math.abs(pos[o] - c.x) < th.halfL + 1.2 && Math.abs(pos[o + 2] - c.z) < th.halfL + 1.2) {
        pushParticleOutOfVehicleOBB(pos, prev, o, r, c, th, c.vehicleId === 'van', applyVelTransfer);
      }
    }
  }

  if (police?.cruisers) {
    const ch = getVehicleSpec('starter').handling;
    const count = broadphase ? broadphase.cruiserCount : police.cruisers.length;
    for (let idx = 0; idx < count; idx++) {
      const u = broadphase ? police.cruisers[broadphase.cruiserIdx[idx]] : police.cruisers[idx];
      if (!u.active) continue;
      if (Math.abs(pos[o] - u.x) < ch.halfL + 1.2 && Math.abs(pos[o + 2] - u.z) < ch.halfL + 1.2) {
        pushParticleOutOfVehicleOBB(pos, prev, o, r, u, ch, false, applyVelTransfer);
      }
    }
  }

  if (pos[o] < SEA_WALL_MIN_X + r) { pos[o] = SEA_WALL_MIN_X + r; if (prev[o] < pos[o]) prev[o] = pos[o]; }
  else if (pos[o] > MAX_X - r) { pos[o] = MAX_X - r; if (prev[o] > pos[o]) prev[o] = pos[o]; }
  if (pos[o + 2] < MIN_Z + r) { pos[o + 2] = MIN_Z + r; if (prev[o + 2] < pos[o + 2]) prev[o + 2] = pos[o + 2]; }
  else if (pos[o + 2] > MAX_Z - r) { pos[o + 2] = MAX_Z - r; if (prev[o + 2] > pos[o + 2]) prev[o + 2] = pos[o + 2]; }

  const floorY = getSafeGroundY(pos[o], pos[o + 2], graph) + r;
  if (pos[o + 1] < floorY) {
    pos[o + 1] = floorY;
    if (prev[o + 1] < floorY) prev[o + 1] = floorY;
    if (applyVelTransfer) {
      const fric = RAGDOLL_PHYSICS_CONFIG.groundFriction;
      prev[o] = pos[o] - (pos[o] - prev[o]) * fric;
      prev[o + 2] = pos[o + 2] - (pos[o + 2] - prev[o + 2]) * fric;
    }
  }
}

export function resolveRagdollCollisions(body, {
  worldColliders = null,
  playerCar = null,
  traffic = null,
  police = null,
  graph = DEFAULT_ROAD_GRAPH,
  applyVelTransfer = true,
  broadphase = null,
}) {
  const pos = body.pos;
  const prev = body.prevPos;

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const o = i * 3;
    const r = PARTICLE_RADII[i];

    if (applyVelTransfer) {
      const sx = prev[o], sy = prev[o + 1], sz = prev[o + 2];
      const ex = pos[o], ey = pos[o + 1], ez = pos[o + 2];
      const stepDist = Math.hypot(ex - sx, ey - sy, ez - sz);
      const maxSafeStep = r * 0.72;
      if (stepDist > maxSafeStep) {
        const subCount = Math.min(10, Math.ceil(stepDist / maxSafeStep));
        const inv = 1 / subCount;
        for (let s = 1; s <= subCount; s++) {
          const t = s * inv;
          pos[o] = sx + (ex - sx) * t;
          pos[o + 1] = sy + (ey - sy) * t;
          pos[o + 2] = sz + (ez - sz) * t;
          const prevX = pos[o], prevZ = pos[o + 2];
          resolveSingleParticleStaticAndVehicles(pos, prev, i, r, worldColliders, playerCar, traffic, police, graph, true, broadphase);
          if (Math.abs(pos[o] - prevX) > 1e-4 || Math.abs(pos[o + 2] - prevZ) > 1e-4) break;
        }
        continue;
      }
    }

    resolveSingleParticleStaticAndVehicles(pos, prev, i, r, worldColliders, playerCar, traffic, police, graph, applyVelTransfer, broadphase);
  }
}

export function isParticleInsideBox(x, y, z, r, b) {
  const maxY = Number.isFinite(b.maxY) ? b.maxY : 12.0;
  if (y - r >= maxY - 1e-3) return false;
  return x > b.minX + 1e-3 && x < b.maxX - 1e-3 && z > b.minZ + 1e-3 && z < b.maxZ - 1e-3;
}

export function isParticleInsideVehicle(x, y, z, r, veh, isVan = false) {
  const roofY = isVan ? CAR_ROOF_VAN : CAR_ROOF_DEFAULT;
  if (y - r >= roofY - 1e-3) return false;
  const h = getVehicleSpec(veh.vehicleId).handling;
  const sinH = Math.sin(veh.heading);
  const cosH = Math.cos(veh.heading);
  const dx = x - veh.x;
  const dz = z - veh.z;
  const lx = dx * cosH - dz * sinH;
  const lz = dx * sinH + dz * cosH;
  return Math.abs(lx) < h.halfW - 1e-3 && Math.abs(lz) < h.halfL - 1e-3;
}
