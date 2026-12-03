/**
 * Pure police cruiser steering, avoidance, and search-circle wander helpers.
 * Zero DOM, zero WebGL, zero per-frame allocations.
 */

import { DEFAULT_ROAD_GRAPH, clampPointToPolyList } from './road-graph.js';
import { hasLineOfSightXZ } from './crimes.js';
import { pushFromBoxList } from './player-collision.js';
import { wrapPoliceAngle, pickCruiserGraphWaypoint } from './police-units.js';

const _wanderPt = { x: 0, z: 0 };

export function updateSearchWanderTarget(u, police, lkx, lkz, searchRadius, cfg, dt) {
  u.wanderRetargetTimer = Math.max(0, (u.wanderRetargetTimer || 0) - dt);
  const distToLk = Math.hypot(u.x - lkx, u.z - lkz);
  if (distToLk > 18.0 && u.wanderTimer < 2.0) {
    u.wanderX = lkx;
    u.wanderZ = lkz;
    return;
  }
  u.wanderTimer += dt;
  const distToW = Math.hypot(u.x - u.wanderX, u.z - u.wanderZ);
  if (u.wanderRetargetTimer <= 0 || distToW < 8.0) {
    const angle = police.rng.range(0, Math.PI * 2);
    const rad = police.rng.range(12, Math.max(24, searchRadius * 0.78));
    _wanderPt.x = Math.max(cfg.roadMinX, Math.min(cfg.roadMaxX, lkx + Math.sin(angle) * rad));
    _wanderPt.z = Math.max(cfg.minZ, Math.min(cfg.maxZ, lkz + Math.cos(angle) * rad));
    clampPointToPolyList(_wanderPt, DEFAULT_ROAD_GRAPH.drivablePolys, 0.85);
    u.wanderX = _wanderPt.x;
    u.wanderZ = _wanderPt.z;
    u.wanderRetargetTimer = 4.0;
  }
}

export function stepSingleCruiser(
  u, dt, goalX, goalZ, targetSpeed, isDriving, patrolling,
  cruisers, traffic, buildingBoxes, maxSpeed, cfg
) {
  u.sirenPhase = (u.sirenPhase + dt * cfg.sirenFreqHz) % 1.0;

  if ((u._inPushContact || Math.hypot(goalX - u.x, goalZ - u.z) < 4.1) && u.speed > 1.0 && (u.backoffTimer || 0) <= 0) {
    u.pushContactTime = (u.pushContactTime || 0) + dt;
  } else if (!u._inPushContact) {
    u.pushContactTime = Math.max(0, (u.pushContactTime || 0) - dt * 0.35);
  }
  u._inPushContact = false;
  if (u.pushContactTime >= 1.0 && (u.backoffTimer || 0) <= 0) {
    u.backoffTimer = 0.95; u.reapproachCooldown = 2.0; u.pushContactTime = 0;
  }
  const backingOff = (u.backoffTimer || 0) > 0;
  if (backingOff) u.backoffTimer = Math.max(0, u.backoffTimer - dt);
  else if ((u.reapproachCooldown || 0) > 0) u.reapproachCooldown = Math.max(0, u.reapproachCooldown - dt);

  let aimX = goalX;
  let aimZ = goalZ;
  const distToGoal = Math.hypot(aimX - u.x, aimZ - u.z);
  const blocked = buildingBoxes.length > 0 && !hasLineOfSightXZ(u.x, u.z, aimX, aimZ, buildingBoxes);

  if (blocked && distToGoal > 14) {
    const wp = pickCruiserGraphWaypoint(DEFAULT_ROAD_GRAPH, u.x, u.z, aimX, aimZ);
    if (wp) { aimX = wp.x; aimZ = wp.z; }
  } else if (!patrolling && isDriving && u.flankSide !== 0 && distToGoal < 18) {
    aimX = goalX + u.flankSide * 1.65;
    aimZ = goalZ + Math.cos(u.heading) * (u.flankSide > 0 ? 1.5 : -1.5);
  } else if (!patrolling && !isDriving) {
    _wanderPt.x = aimX; _wanderPt.z = aimZ;
    clampPointToPolyList(_wanderPt, DEFAULT_ROAD_GRAPH.drivablePolys, 1.1);
    aimX = _wanderPt.x; aimZ = _wanderPt.z;
  }

  if (traffic && traffic.pool && !backingOff) {
    const fwdX = Math.sin(u.heading), fwdZ = Math.cos(u.heading);
    for (let i = 0; i < traffic.pool.length; i++) {
      const c = traffic.pool[i];
      if (!c.active) continue;
      const dx = c.x - u.x, dz = c.z - u.z;
      const along = dx * fwdX + dz * fwdZ;
      if (along > 0 && along < 12 && Math.abs(dx * fwdZ - dz * fwdX) < 2.2) {
        const sSign = dx * fwdZ - dz * fwdX >= 0 ? -2.2 : 2.2;
        aimX += fwdZ * sSign; aimZ -= fwdX * sSign;
        break;
      }
    }
  }

  for (let i = 0; i < cruisers.length; i++) {
    const other = cruisers[i];
    if (other === u || !other.active) continue;
    const dx = u.x - other.x, dz = u.z - other.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.01 && d < 7.0) { aimX += (dx / d) * 2.4; aimZ += (dz / d) * 2.4; }
  }
  aimX = Math.max(cfg.roadMinX, Math.min(cfg.roadMaxX, aimX));
  aimZ = Math.max(cfg.minZ, Math.min(cfg.maxZ, aimZ));

  const toAimX = aimX - u.x, toAimZ = aimZ - u.z;
  const desiredHeading = !backingOff && Math.hypot(toAimX, toAimZ) > 0.25 ? Math.atan2(toAimX, toAimZ) : u.heading;
  const hDiff = wrapPoliceAngle(desiredHeading - u.heading);
  const maxTurn = 2.65 * dt;
  u.heading = wrapPoliceAngle(u.heading + Math.max(-maxTurn, Math.min(maxTurn, hDiff)));
  u.steerAngle = Math.max(-0.42, Math.min(0.42, hDiff * 0.65));

  let desiredSpeed = maxSpeed;
  if (backingOff) {
    desiredSpeed = -5.5;
  } else if (u.reapproachCooldown > 0 && distToGoal < 7.5) {
    desiredSpeed = Math.min(4.0, Math.max(0, Math.abs(targetSpeed) - 1.5));
  } else if (patrolling) {
    desiredSpeed = distToGoal > 6 ? cfg.cruisePatrolSpeed : 5.5;
  } else if (!isDriving) {
    if (distToGoal < 6.5 && Math.hypot(u.x - aimX, u.z - aimZ) < 2.2) desiredSpeed = 0;
    else if (distToGoal < 14) desiredSpeed = 7.5;
    else desiredSpeed = Math.min(maxSpeed, 16.5);
  } else {
    const absPlayerSpeed = Math.abs(targetSpeed);
    if (distToGoal < 3.6 && absPlayerSpeed < 2.2) desiredSpeed = 0;
    else if (distToGoal < 7.0) desiredSpeed = Math.min(maxSpeed, Math.max(4.5, absPlayerSpeed + 3.0));
  }
  if (!backingOff && Math.abs(hDiff) > 0.9) desiredSpeed = Math.min(desiredSpeed, 8.5);

  const accelRate = (backingOff && u.speed > 0) ? 34.0 : desiredSpeed > u.speed ? 13.0 : 22.0;
  u.braking = backingOff || desiredSpeed < u.speed - 0.8;
  if (u.speed < desiredSpeed) u.speed = Math.min(desiredSpeed, u.speed + accelRate * dt);
  else if (u.speed > desiredSpeed) u.speed = Math.max(desiredSpeed, u.speed - accelRate * dt);
  u.speed = Math.max(-8.0, Math.min(maxSpeed, u.speed));

  u.x += Math.sin(u.heading) * u.speed * dt;
  u.z += Math.cos(u.heading) * u.speed * dt;
  if (u.slideVx || u.slideVz) {
    u.x += u.slideVx * dt; u.z += u.slideVz * dt;
    const damp = Math.exp(-7.5 * dt);
    u.slideVx *= damp; u.slideVz *= damp;
  }
  u.wheelSpin += (u.speed * dt) / 0.43;

  if (clampPointToPolyList(u, DEFAULT_ROAD_GRAPH.drivablePolys, 0.85)) u.speed *= 0.85;
  pushFromBoxList(u, buildingBoxes, 1.0);
  if (u.x < cfg.roadMinX) { u.x = cfg.roadMinX; u.speed *= 0.8; }
  else if (u.x > cfg.roadMaxX) { u.x = cfg.roadMaxX; u.speed *= 0.8; }
  if (u.z < cfg.minZ) { u.z = cfg.minZ; u.speed = 0; }
  else if (u.z > cfg.maxZ) { u.z = cfg.maxZ; u.speed = 0; }
}
