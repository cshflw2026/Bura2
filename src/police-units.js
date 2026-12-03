/**
 * Pure police unit spawning, waypoint routing, officer steering, and separation helpers.
 * Zero DOM, zero WebGL, zero per-frame allocations.
 */

import { DEFAULT_ROAD_GRAPH, clampPointToPolyList } from './road-graph.js';
import { findClosestNode, findShortestPath } from './road-routing.js';
import { getVehicleSpec } from './vehicles.js';
import { pushCircleOutOfOBB } from './vehicle-obb.js';
import { hasLineOfSightXZ } from './crimes.js';
import {
  getGroundHeightAt,
  pushFromBoxList,
  pushFromCircleList,
} from './player-collision.js';

const _wpOut = { x: 0, z: 0 };
const _spawnScratch = { x: 0, z: 0 };

export function wrapPoliceAngle(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export function canAgentSeeTarget(
  ax,
  az,
  aHeading,
  tx,
  tz,
  maxRange,
  fovDeg = 140,
  full360Dist = 8,
  buildingBoxes = []
) {
  const dx = tx - ax;
  const dz = tz - az;
  const distSq = dx * dx + dz * dz;
  if (distSq > maxRange * maxRange) return false;
  if (distSq > full360Dist * full360Dist) {
    const dist = Math.sqrt(distSq);
    const fwdX = Math.sin(aHeading);
    const fwdZ = Math.cos(aHeading);
    const dot = (dx * fwdX + dz * fwdZ) / dist;
    const cosHalf = Math.cos((fovDeg * 0.5 * Math.PI) / 180);
    if (dot < cosHalf) return false;
  }
  return hasLineOfSightXZ(ax, az, tx, tz, buildingBoxes);
}

export function isOutOfCameraView(x, z, camState, targetX, targetZ, forwardDirX = 0, forwardDirZ = 1) {
  const fLen = Math.hypot(forwardDirX, forwardDirZ) || 1;
  const fx = forwardDirX / fLen;
  const fz = forwardDirZ / fLen;
  const cx = camState && Number.isFinite(camState.posX) ? camState.posX : targetX - fx * 6.0;
  const cz = camState && Number.isFinite(camState.posZ) ? camState.posZ : targetZ - fz * 6.0;
  let vx = fx;
  let vz = fz;
  if (camState && Number.isFinite(camState.lookX) && Number.isFinite(camState.lookZ)) {
    const ldx = camState.lookX - cx;
    const ldz = camState.lookZ - cz;
    const lLen = Math.hypot(ldx, ldz);
    if (lLen > 1e-4) {
      vx = ldx / lLen;
      vz = ldz / lLen;
    }
  }
  const dx = x - cx;
  const dz = z - cz;
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-4) return false;
  const dot = (dx * vx + dz * vz) / dist;
  // Horizontal half-FOV ~55 deg covers wide mobile landscape aspect ratios
  return dot <= 0.5736;
}

export function pickCruiserGraphWaypoint(graph, fromX, fromZ, toX, toZ) {
  if (!graph || !graph.nodes || graph.nodes.length === 0) return null;
  const fromNode = findClosestNode(graph, fromX, fromZ);
  const toNode = findClosestNode(graph, toX, toZ);
  if (!fromNode || !toNode) return null;
  const path = findShortestPath(graph, fromNode.id, toNode.id);
  if (!path || !path.waypoints || path.waypoints.length === 0) return null;
  const wp = path.waypoints.length >= 2 && Math.hypot(path.waypoints[0].x - fromX, path.waypoints[0].z - fromZ) < 10.0
    ? path.waypoints[1]
    : path.waypoints[0];
  _wpOut.x = wp.x;
  _wpOut.z = wp.z;
  return _wpOut;
}

function isCruiserSpawnClear(x, z, cruisers, selfId, playerCar, traffic) {
  for (let i = 0; i < cruisers.length; i++) {
    const o = cruisers[i];
    if (!o.active || o.id === selfId) continue;
    if ((o.x - x) ** 2 + (o.z - z) ** 2 < 25.0) return false;
  }
  if (playerCar && (playerCar.x - x) ** 2 + (playerCar.z - z) ** 2 < 36.0) return false;
  if (traffic && traffic.pool) {
    for (let i = 0; i < traffic.pool.length; i++) {
      const c = traffic.pool[i];
      if (!c.active) continue;
      if ((c.x - x) ** 2 + (c.z - z) ** 2 < 25.0) return false;
    }
  }
  return true;
}

function isValidCruiserSpawnPoint(x, z, targetX, targetZ, forwardX, forwardZ, police, selfId, playerCar, traffic, camState, minDistFloor) {
  if (Math.hypot(x - targetX, z - targetZ) < minDistFloor) return false;
  if (camState && Number.isFinite(camState.posX) && Number.isFinite(camState.posZ)) {
    if (Math.hypot(x - camState.posX, z - camState.posZ) < minDistFloor) return false;
  }
  if (!isOutOfCameraView(x, z, camState, targetX, targetZ, forwardX, forwardZ)) return false;
  return isCruiserSpawnClear(x, z, police.cruisers, selfId, playerCar, traffic);
}

export function spawnPoliceCruiser(
  police,
  u,
  targetX,
  targetZ,
  forwardDirX,
  forwardDirZ,
  playerCar,
  traffic,
  cfg,
  camState = null
) {
  const fLen = Math.hypot(forwardDirX, forwardDirZ) || 1;
  const fx = forwardDirX / fLen;
  const fz = forwardDirZ / fLen;
  const minD = Math.max(80.5, cfg.spawnDistMin ?? 82);
  const maxD = Math.max(minD + 4, cfg.spawnDistMax ?? 98);
  const minDistFloor = cfg.minSpawnDist ?? 80.0;
  let chosenX = targetX - fx * ((minD + maxD) * 0.5);
  let chosenZ = targetZ - fz * ((minD + maxD) * 0.5);
  let found = false;

  for (let attempt = 0; attempt < 10; attempt++) {
    const dist = police.rng.range(minD, maxD);
    const lat = attempt === 0 ? 0 : (attempt % 2 === 1 ? 1 : -1) * (attempt * 2.4);
    _spawnScratch.x = targetX - fx * dist + fz * lat;
    _spawnScratch.z = targetZ - fz * dist - fx * lat;
    clampPointToPolyList(_spawnScratch, DEFAULT_ROAD_GRAPH.drivablePolys, 0.85);
    _spawnScratch.x = Math.max(cfg.roadMinX, Math.min(cfg.roadMaxX, _spawnScratch.x));
    _spawnScratch.z = Math.max(cfg.minZ, Math.min(cfg.maxZ, _spawnScratch.z));

    if (isValidCruiserSpawnPoint(
      _spawnScratch.x, _spawnScratch.z, targetX, targetZ, fx, fz,
      police, u.id, playerCar, traffic, camState, minDistFloor
    )) {
      chosenX = _spawnScratch.x;
      chosenZ = _spawnScratch.z;
      found = true;
      break;
    }
  }

  // Fallback across road graph nodes when near map edge so spawn stays >= 80 m & out of view
  if (!found && DEFAULT_ROAD_GRAPH.nodes.length > 0) {
    let bestScore = Infinity;
    let emergencyScore = Infinity;
    let emergencyX = chosenX;
    let emergencyZ = chosenZ;
    const nodes = DEFAULT_ROAD_GRAPH.nodes;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const nx = Math.max(cfg.roadMinX, Math.min(cfg.roadMaxX, n.x));
      const nz = Math.max(cfg.minZ, Math.min(cfg.maxZ, n.z));
      const dTarget = Math.hypot(nx - targetX, nz - targetZ);
      const dCam = camState && Number.isFinite(camState.posX)
        ? Math.hypot(nx - camState.posX, nz - camState.posZ)
        : dTarget;
      if (dTarget < minDistFloor || dCam < minDistFloor) continue;
      if (!isCruiserSpawnClear(nx, nz, police.cruisers, u.id, playerCar, traffic)) continue;
      const outOfView = isOutOfCameraView(nx, nz, camState, targetX, targetZ, fx, fz);
      const score = Math.abs(dTarget - 96) + police.rng.range(0, 8);
      if (outOfView && score < bestScore) {
        bestScore = score;
        chosenX = nx;
        chosenZ = nz;
        found = true;
      } else if (!found && score < emergencyScore) {
        emergencyScore = score;
        emergencyX = nx;
        emergencyZ = nz;
      }
    }
    if (!found && emergencyScore < Infinity) {
      chosenX = emergencyX;
      chosenZ = emergencyZ;
    }
  }

  u.active = true; u.x = chosenX; u.y = 0; u.z = chosenZ;
  u.heading = Math.atan2(targetX - chosenX, targetZ - chosenZ);
  u.speed = cfg.cruisePatrolSpeed; u.slideVx = 0; u.slideVz = 0;
  u.steerAngle = 0; u.wheelSpin = 0; u.braking = false;
  u.lastSeenX = targetX; u.lastSeenZ = targetZ;
  u.unseenSec = 0; u.wanderTimer = 0; u.wanderRetargetTimer = 0;
  u.wanderX = targetX; u.wanderZ = targetZ; u.gaveUp = false;
  u.pushContactTime = 0; u.backoffTimer = 0; u.reapproachCooldown = 0;
  u._inPushContact = false; u.deadlockBlinkTimer = 0; u.deadlockBlinkPhase = 0;
  u.camOpacity = 1.0;
}

export function pushActorOutOfVehicles(actor, radius, playerCar, cruisers, traffic) {
  if (playerCar) {
    const ph = getVehicleSpec(playerCar.vehicleId).handling;
    if (Math.abs(actor.x - playerCar.x) < ph.halfL + 1.5 && Math.abs(actor.z - playerCar.z) < ph.halfL + 1.5) {
      pushCircleOutOfOBB(actor, radius, playerCar.x, playerCar.z, playerCar.heading, ph.halfW, ph.halfL);
    }
  }
  if (cruisers) {
    const ch = getVehicleSpec('starter').handling;
    for (let i = 0; i < cruisers.length; i++) {
      const u = cruisers[i];
      if (!u.active) continue;
      if (Math.abs(actor.x - u.x) < ch.halfL + 1.5 && Math.abs(actor.z - u.z) < ch.halfL + 1.5) {
        pushCircleOutOfOBB(actor, radius, u.x, u.z, u.heading, ch.halfW, ch.halfL);
      }
    }
  }
  if (traffic && traffic.pool) {
    for (let i = 0; i < traffic.pool.length; i++) {
      const c = traffic.pool[i];
      if (!c.active) continue;
      const th = getVehicleSpec(c.vehicleId).handling;
      if (Math.abs(actor.x - c.x) < th.halfL + 1.5 && Math.abs(actor.z - c.z) < th.halfL + 1.5) {
        pushCircleOutOfOBB(actor, radius, c.x, c.z, c.heading, th.halfW, th.halfL);
      }
    }
  }
}

export function separateCruiserPairs(cruisers, minX, maxX) {
  const minD = 2.0;
  const minDSq = minD * minD;
  for (let i = 0; i < cruisers.length; i++) {
    const a = cruisers[i];
    if (!a.active) continue;
    for (let j = i + 1; j < cruisers.length; j++) {
      const b = cruisers[j];
      if (!b.active) continue;
      const dx = a.x - b.x;
      const dz = a.z - b.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < minDSq) {
        const d = Math.sqrt(dSq);
        const nx = d > 1e-4 ? dx / d : 0;
        const nz = d > 1e-4 ? dz / d : 1;
        const push = (minD - d) * 0.5;
        a.x = Math.max(minX, Math.min(maxX, a.x + nx * push));
        a.z += nz * push;
        b.x = Math.max(minX, Math.min(maxX, b.x - nx * push));
        b.z -= nz * push;
      }
    }
  }
}

function pushPairApart(a, b, minD, weightA, weightB, fallbackAngle) {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  const dSq = dx * dx + dz * dz;
  if (dSq >= minD * minD) return;
  const d = Math.sqrt(dSq);
  const nx = d > 1e-4 ? dx / d : Math.sin(fallbackAngle);
  const nz = d > 1e-4 ? dz / d : Math.cos(fallbackAngle);
  const push = minD - d;
  a.x += nx * push * weightA;
  a.z += nz * push * weightA;
  if (weightB > 0) {
    b.x -= nx * push * weightB;
    b.z -= nz * push * weightB;
  }
}

export function separateOfficerPairs(
  officers, pedestrians, player, camState, cfg, minCharDist = 0.8,
  playerCar = null, cruisers = null, traffic = null
) {
  const minPlayerDist = 1.54;
  const minCamDist = 1.32;
  const minDSq = minCharDist * minCharDist;

  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < officers.length; i++) {
      const a = officers[i];
      if (!a.active || a.state === 'DOWNED') continue;
      for (let j = i + 1; j < officers.length; j++) {
        const b = officers[j];
        if (!b.active || b.state === 'DOWNED') continue;
        pushPairApart(a, b, minCharDist, 0.5, 0.5, i * 1.9 + j * 0.7);
      }
      if (pedestrians && pedestrians.pool) {
        for (let pIdx = 0; pIdx < pedestrians.pool.length; pIdx++) {
          const p = pedestrians.pool[pIdx];
          if (!p.active || p.state === 'DOWNED') continue;
          const dx = a.x - p.x;
          const dz = a.z - p.z;
          if (dx * dx + dz * dz < minDSq) pushPairApart(a, p, minCharDist, 1.0, 0.0, i * 2.1 + pIdx * 0.5);
        }
      }
      if (player && player.visible && player.mode === 'ON_FOOT') {
        pushPairApart(a, player, minPlayerDist, 1.0, 0.0, i * 2.1 + 0.4);
      }
      if (camState && Number.isFinite(camState.posX) && Number.isFinite(camState.posZ)) {
        const cdx = a.x - camState.posX;
        const cdz = a.z - camState.posZ;
        const cdSq = cdx * cdx + cdz * cdz;
        if (cdSq < minCamDist * minCamDist) {
          const cd = Math.sqrt(cdSq);
          const nx = cd > 1e-4 ? cdx / cd : Math.sin(i * 2.3 + 0.8);
          const nz = cd > 1e-4 ? cdz / cd : Math.cos(i * 2.3 + 0.8);
          const push = minCamDist - cd;
          a.x += nx * push;
          a.z += nz * push;
        }
      }
      pushActorOutOfVehicles(a, 0.42, playerCar, cruisers, traffic);
      a.x = Math.max(cfg.seaSideMinX, Math.min(cfg.townSideMaxX, a.x));
      a.z = Math.max(cfg.minZ, Math.min(cfg.maxZ, a.z));
      a.y = getGroundHeightAt(a.x, a.z) ?? 0.12;
    }
  }
}

export function stepSingleOfficer(
  o, dt, targetX, targetZ, colliders, playerCar, cruisers, cfg, camState, traffic,
  maxSpeed = null, chasePlayer = true
) {
  const prevX = o.x;
  const prevZ = o.z;
  const dx = targetX - o.x;
  const dz = targetZ - o.z;
  const dist = Math.hypot(dx, dz);
  const buildingBoxes = colliders?.boxes || [];
  let moveHeading = dist > 0.01 ? Math.atan2(dx, dz) : o.heading;

  const probeDist = Math.min(4.0, Math.max(1.2, dist));
  const blocked = buildingBoxes.length > 0 && !hasLineOfSightXZ(
    o.x, o.z, o.x + Math.sin(moveHeading) * probeDist, o.z + Math.cos(moveHeading) * probeDist, buildingBoxes
  );
  if (blocked) {
    const sign = o.id % 2 === 0 ? 1 : -1;
    const offsets = [0.75 * sign, -0.75 * sign, 1.45 * sign, -1.45 * sign];
    for (let k = 0; k < offsets.length; k++) {
      const testH = moveHeading + offsets[k];
      if (hasLineOfSightXZ(o.x, o.z, o.x + Math.sin(testH) * probeDist, o.z + Math.cos(testH) * probeDist, buildingBoxes)) {
        moveHeading = testH;
        break;
      }
    }
  }

  let targetSpeed = 0;
  const runCap = maxSpeed !== null ? Math.min(maxSpeed, cfg.officerRunSpeed) : cfg.officerRunSpeed;
  if (dist > 1.75) {
    targetSpeed = runCap;
  } else if (chasePlayer && dist < 1.52 && dist > 1e-4) {
    o.x = targetX - (dx / dist) * 1.55;
    o.z = targetZ - (dz / dist) * 1.55;
    targetSpeed = 0;
  }

  const alpha = 1 - Math.exp(-10 * dt);
  o.speed += (targetSpeed - o.speed) * alpha;
  if (o.speed < 0.05 && targetSpeed === 0) o.speed = 0;

  o.x += Math.sin(moveHeading) * o.speed * dt;
  o.z += Math.cos(moveHeading) * o.speed * dt;

  pushFromBoxList(o, buildingBoxes, 0.42);
  pushFromCircleList(o, colliders?.circles, 0.42);
  pushActorOutOfVehicles(o, 0.42, playerCar, cruisers, traffic);
  o.x = Math.max(cfg.seaSideMinX, Math.min(cfg.townSideMaxX, o.x));
  o.z = Math.max(cfg.minZ, Math.min(cfg.maxZ, o.z));
  pushFromBoxList(o, buildingBoxes, 0.42);

  if (camState && Number.isFinite(camState.posX) && Number.isFinite(camState.posZ)) {
    const cdx = o.x - camState.posX;
    const cdz = o.z - camState.posZ;
    const cd = Math.hypot(cdx, cdz);
    if (cd < 1.32 && cd > 1e-4) {
      o.x = camState.posX + (cdx / cd) * 1.32;
      o.z = camState.posZ + (cdz / cd) * 1.32;
    }
  }

  o.y = getGroundHeightAt(o.x, o.z) ?? 0.12;
  o.heading = dist > 0.05 ? Math.atan2(targetX - o.x, targetZ - o.z) : moveHeading;
  const actualSpeed = dt > 1e-4 ? Math.hypot(o.x - prevX, o.z - prevZ) / dt : 0;
  o.animSpeed = targetSpeed <= 0 ? 0 : Math.min(o.speed, actualSpeed);
}
