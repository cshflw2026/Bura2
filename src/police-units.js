/**
 * Low-level police cruiser separation and on-foot officer pursuit stepping.
 * Pure logic, zero per-frame allocations.
 */

import { DEFAULT_ROAD_GRAPH, clampPointToPolyList, findClosestNode } from './road-graph.js';
import { getGroundHeightAt } from './player-collision.js';
import { getVehicleSpec } from './vehicles.js';
import { testVehicleOBB, pushCircleOutOfOBB } from './vehicle-obb.js';

const _satCruiser = { hit: false, nx: 0, nz: 0, depth: 0 };

export function wrapPoliceAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function pickCruiserGraphWaypoint(graph, ux, uz, tx, tz) {
  const uNode = findClosestNode(graph, ux, uz);
  const tNode = findClosestNode(graph, tx, tz);
  if (!uNode || !tNode || uNode.id === tNode.id) return null;
  let bestNb = null;
  let bestMan = Infinity;
  for (let i = 0; i < uNode.neighbors.length; i++) {
    const nb = graph.nodeById.get(uNode.neighbors[i]);
    const man = Math.abs(nb.x - tNode.x) + Math.abs(nb.z - tNode.z);
    if (man < bestMan) { bestMan = man; bestNb = nb; }
  }
  if (!bestNb) return null;
  if (Math.abs(bestNb.z - uNode.z) < 1 && Math.abs(uz - uNode.z) > 4.0) return uNode;
  if (Math.abs(bestNb.x - uNode.x) < 1 && Math.abs(ux - uNode.x) > 4.0) return uNode;
  return bestNb;
}

export function isPoliceSpawnClear(x, z, cruisers, playerCar, traffic) {
  if (playerCar && Math.hypot(playerCar.x - x, playerCar.z - z) < 12) return false;
  for (let i = 0; i < cruisers.length; i++) {
    const u = cruisers[i];
    if (u.active && Math.hypot(u.x - x, u.z - z) < 8.5) return false;
  }
  if (traffic && traffic.pool) {
    for (let i = 0; i < traffic.pool.length; i++) {
      const c = traffic.pool[i];
      if (c.active && Math.hypot(c.x - x, c.z - z) < 7.0) return false;
    }
  }
  return true;
}

const _spawnPt = { x: 0, z: 0 };

export function spawnPoliceCruiser(police, slot, targetX, targetZ, fx, fz, playerCar, traffic, cfg) {
  const fLen = Math.hypot(fx, fz) || 1;
  const dx = fx / fLen;
  const dz = fz / fLen;
  const dist = cfg.spawnDistMin + police.rng.next() * (cfg.spawnDistMax - cfg.spawnDistMin);

  _spawnPt.x = targetX - dx * dist;
  _spawnPt.z = targetZ - dz * dist;
  clampPointToPolyList(_spawnPt, DEFAULT_ROAD_GRAPH.drivablePolys, 0.85);
  if (Math.hypot(_spawnPt.x - targetX, _spawnPt.z - targetZ) < 28) {
    _spawnPt.x = targetX + dx * dist;
    _spawnPt.z = targetZ + dz * dist;
    clampPointToPolyList(_spawnPt, DEFAULT_ROAD_GRAPH.drivablePolys, 0.85);
  }
  let finalX = _spawnPt.x;
  let finalZ = _spawnPt.z;

  for (let attempt = 0; attempt < 4; attempt++) {
    if (isPoliceSpawnClear(finalX, finalZ, police.cruisers, playerCar, traffic)) break;
    _spawnPt.x = finalX + (attempt % 2 === 0 ? -dx * 6.5 : 1.8);
    _spawnPt.z = finalZ - dz * 6.5;
    clampPointToPolyList(_spawnPt, DEFAULT_ROAD_GRAPH.drivablePolys, 0.85);
    finalX = _spawnPt.x;
    finalZ = _spawnPt.z;
  }

  slot.active = true;
  slot.x = finalX; slot.y = 0; slot.z = finalZ;
  slot.heading = wrapPoliceAngle(Math.atan2(targetX - finalX, targetZ - finalZ));
  if (!Number.isFinite(slot.heading)) slot.heading = Math.atan2(dx, dz);
  slot.speed = cfg.cruisePatrolSpeed;
  slot.slideVx = 0; slot.slideVz = 0;
  slot.steerAngle = 0; slot.braking = false;
  slot.lastSeenX = targetX; slot.lastSeenZ = targetZ;
  slot.pushContactTime = 0; slot.backoffTimer = 0; slot.reapproachCooldown = 0;
  slot._inPushContact = false; slot.deadlockBlinkTimer = 0; slot.deadlockBlinkPhase = 0; slot.camOpacity = 1.0;
}

export function separateCruiserPairs(cruisers, roadMinX, roadMaxX) {
  const ch = getVehicleSpec('starter').handling;
  for (let i = 0; i < cruisers.length; i++) {
    const a = cruisers[i];
    if (!a.active) continue;
    for (let j = i + 1; j < cruisers.length; j++) {
      const b = cruisers[j];
      if (!b.active) continue;
      if (Math.abs(a.x - b.x) > 4.6 || Math.abs(a.z - b.z) > 4.6) continue;
      if (!testVehicleOBB(a.x, a.z, a.heading, ch.halfW, ch.halfL, b.x, b.z, b.heading, ch.halfW, ch.halfL, _satCruiser)) continue;
      const corr = Math.min(0.30, Math.max(0, _satCruiser.depth - 0.02)) * 0.5;
      if (corr > 0) {
        a.x += _satCruiser.nx * corr;
        a.z += _satCruiser.nz * corr;
        b.x -= _satCruiser.nx * corr;
        b.z -= _satCruiser.nz * corr;
        clampPointToPolyList(a, DEFAULT_ROAD_GRAPH.drivablePolys, 0.85);
        clampPointToPolyList(b, DEFAULT_ROAD_GRAPH.drivablePolys, 0.85);
        a.x = Math.max(roadMinX, Math.min(roadMaxX, a.x));
        b.x = Math.max(roadMinX, Math.min(roadMaxX, b.x));
      }
      const vRelN = (Math.sin(a.heading) * a.speed - Math.sin(b.heading) * b.speed) * _satCruiser.nx +
        (Math.cos(a.heading) * a.speed - Math.cos(b.heading) * b.speed) * _satCruiser.nz;
      if (vRelN < 0) {
        a.speed *= 0.85;
        b.speed *= 0.85;
      }
    }
  }
}

export function pushActorOutOfVehicles(actor, radius, playerCar, cruisers, traffic) {
  let hit = false;
  if (playerCar) {
    const ph = getVehicleSpec(playerCar.vehicleId).handling;
    if (Math.abs(actor.x - playerCar.x) < ph.halfL + 1.5 && Math.abs(actor.z - playerCar.z) < ph.halfL + 1.5) {
      if (pushCircleOutOfOBB(actor, radius, playerCar.x, playerCar.z, playerCar.heading, ph.halfW, ph.halfL)) hit = true;
    }
  }
  if (cruisers) {
    const ch = getVehicleSpec('starter').handling;
    for (let i = 0; i < cruisers.length; i++) {
      const u = cruisers[i];
      if (!u.active) continue;
      if (Math.abs(actor.x - u.x) < ch.halfL + 1.5 && Math.abs(actor.z - u.z) < ch.halfL + 1.5) {
        if (pushCircleOutOfOBB(actor, radius, u.x, u.z, u.heading, ch.halfW, ch.halfL)) hit = true;
      }
    }
  }
  if (traffic && traffic.pool) {
    for (let i = 0; i < traffic.pool.length; i++) {
      const c = traffic.pool[i];
      if (!c.active) continue;
      const th = getVehicleSpec(c.vehicleId).handling;
      if (Math.abs(actor.x - c.x) < th.halfL + 1.5 && Math.abs(actor.z - c.z) < th.halfL + 1.5) {
        if (pushCircleOutOfOBB(actor, radius, c.x, c.z, c.heading, th.halfW, th.halfL)) hit = true;
      }
    }
  }
  return hit;
}

export function separateOfficerPairs(officers, pedestrians, player, camState, bounds, minCharDist = 0.78, playerCar = null, cruisers = null, traffic = null) {
  const minDSq = minCharDist * minCharDist;

  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < officers.length; i++) {
      const o = officers[i];
      if (!o.active || o.state === 'DOWNED') continue;
      if (player && player.visible) {
        const dx = o.x - player.x;
        const dz = o.z - player.z;
        const dSq = dx * dx + dz * dz;
        const minPD = 1.54;
        if (dSq < minPD * minPD) {
          const d = dSq > 1e-6 ? Math.sqrt(dSq) : 0.01;
          const push = minPD - d;
          const a = i * 2.094;
          const nx = dSq > 1e-6 ? dx / d : Math.sin(a);
          const nz = dSq > 1e-6 ? dz / d : Math.cos(a);
          o.x += nx * push;
          o.z += nz * push;
          o.speed = 0;
        }
      }
      if (camState && camState.posY < 3.4) {
        const dx = o.x - camState.posX;
        const dz = o.z - camState.posZ;
        const dSq = dx * dx + dz * dz;
        const minCD = 1.38;
        if (dSq < minCD * minCD) {
          const d = dSq > 1e-6 ? Math.sqrt(dSq) : 0.01;
          const push = minCD - d;
          const nx = dSq > 1e-6 ? dx / d : 1;
          const nz = dSq > 1e-6 ? dz / d : 0;
          o.x += nx * push;
          o.z += nz * push;
        }
      }
    }

    if (pedestrians && pedestrians.pool) {
      for (let i = 0; i < officers.length; i++) {
        const o = officers[i];
        if (!o.active || o.state === 'DOWNED') continue;
        for (let j = 0; j < pedestrians.pool.length; j++) {
          const p = pedestrians.pool[j];
          if (!p.active || p.state === 'DOWNED') continue;
          const dx = o.x - p.x;
          const dz = o.z - p.z;
          const dSq = dx * dx + dz * dz;
          if (dSq < minDSq) {
            const d = dSq > 1e-6 ? Math.sqrt(dSq) : 0.01;
            const push = (minCharDist - d) * 0.5;
            const nx = dSq > 1e-6 ? dx / d : 1;
            const nz = dSq > 1e-6 ? dz / d : 0;
            o.x += nx * push;
            o.z += nz * push;
            p.x -= nx * push;
            p.z -= nz * push;
          }
        }
      }
    }

    for (let i = 0; i < officers.length; i++) {
      const a = officers[i];
      if (!a.active || a.state === 'DOWNED') continue;
      for (let j = i + 1; j < officers.length; j++) {
        const b = officers[j];
        if (!b.active || b.state === 'DOWNED') continue;
        const dx = a.x - b.x;
        const dz = a.z - b.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < minDSq) {
          const d = dSq > 1e-6 ? Math.sqrt(dSq) : 0.01;
          const push = (minCharDist - d) * 0.52;
          let nx = dSq > 1e-6 ? dx / d : Math.cos(i * 1.9);
          let nz = dSq > 1e-6 ? dz / d : Math.sin(i * 1.9);
          if (dSq <= 1e-6 && player && player.visible) {
            const rx = a.x - player.x;
            const rz = a.z - player.z;
            const rLen = Math.hypot(rx, rz) || 1;
            nx = -rz / rLen;
            nz = rx / rLen;
          }
          a.x += nx * push;
          a.z += nz * push;
          b.x -= nx * push;
          b.z -= nz * push;
        }
      }
    }

    for (let i = 0; i < officers.length; i++) {
      const o = officers[i];
      if (!o.active || o.state === 'DOWNED') continue;
      pushActorOutOfVehicles(o, 0.44, playerCar, cruisers, traffic);
    }
  }

  for (let i = 0; i < officers.length; i++) {
    const o = officers[i];
    if (!o.active || o.state === 'DOWNED') continue;
    pushActorOutOfVehicles(o, 0.42, playerCar, cruisers, traffic);
    if (o.x < bounds.seaSideMinX) o.x = bounds.seaSideMinX;
    if (o.x > bounds.townSideMaxX) o.x = bounds.townSideMaxX;
    if (o.z < bounds.minZ) o.z = bounds.minZ;
    if (o.z > bounds.maxZ) o.z = bounds.maxZ;
    o.y = getGroundHeightAt(o.x, o.z) ?? 0.12;
  }
}

function pointNearBoxes(x, z, boxes, r) {
  if (!boxes) return false;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (x >= b.minX - r && x <= b.maxX + r && z >= b.minZ - r && z <= b.maxZ + r) return true;
  }
  return false;
}

export function stepSingleOfficer(o, dt, targetX, targetZ, colliders, playerCar, cruisers, bounds, camState = null, traffic = null) {
  let aimX = targetX;
  let aimZ = targetZ;
  const rawDx = targetX - o.x;
  const rawDz = targetZ - o.z;
  const rawDist = Math.hypot(rawDx, rawDz);

  if (rawDist > 0.25) {
    const baseAngle = Math.atan2(o.x - targetX, o.z - targetZ);
    const fanAngle = baseAngle + (o.id - 1) * 0.72;
    aimX = targetX + Math.sin(fanAngle) * 1.55;
    aimZ = targetZ + Math.cos(fanAngle) * 1.55;
  }

  if (camState && camState.posY < 3.4) {
    const cdx = aimX - camState.posX;
    const cdz = aimZ - camState.posZ;
    const cDist = Math.hypot(cdx, cdz);
    if (cDist < 1.5) {
      const awayA = cDist > 0.05 ? Math.atan2(cdx, cdz) : o.id * 1.7;
      aimX = camState.posX + Math.sin(awayA) * 1.6;
      aimZ = camState.posZ + Math.cos(awayA) * 1.6;
    }
  }

  const dx = aimX - o.x;
  const dz = aimZ - o.z;
  const distToAim = Math.hypot(dx, dz);
  if (rawDist > 0.15) {
    const faceTarget = rawDist <= 2.1 ? Math.atan2(rawDx, rawDz) : Math.atan2(dx, dz);
    const diff = wrapPoliceAngle(faceTarget - o.heading);
    o.heading = wrapPoliceAngle(o.heading + diff * Math.min(1, dt * 8.0));
  }

  const desiredSpeed = rawDist > 1.55 && distToAim > 0.35 ? bounds.officerJogSpeed : 0;
  o.speed += (desiredSpeed - o.speed) * Math.min(1, dt * 7.0);
  if (o.speed > 0.02 && distToAim > 0.1) {
    let moveAngle = Math.atan2(dx, dz);
    const boxes = colliders ? colliders.boxes : null;
    if (boxes && boxes.length > 0) {
      const px = o.x + Math.sin(moveAngle) * 1.15;
      const pz = o.z + Math.cos(moveAngle) * 1.15;
      if (pointNearBoxes(px, pz, boxes, 0.45)) {
        const leftA = moveAngle - Math.PI * 0.42;
        const rightA = moveAngle + Math.PI * 0.42;
        const lBlocked = pointNearBoxes(o.x + Math.sin(leftA) * 1.15, o.z + Math.cos(leftA) * 1.15, boxes, 0.45);
        const rBlocked = pointNearBoxes(o.x + Math.sin(rightA) * 1.15, o.z + Math.cos(rightA) * 1.15, boxes, 0.45);
        if (!lBlocked && !rBlocked) {
          const ld = Math.hypot(targetX - (o.x + Math.sin(leftA)), targetZ - (o.z + Math.cos(leftA)));
          const rd = Math.hypot(targetX - (o.x + Math.sin(rightA)), targetZ - (o.z + Math.cos(rightA)));
          moveAngle = ld <= rd ? leftA : rightA;
        } else if (!lBlocked) moveAngle = leftA;
        else if (!rBlocked) moveAngle = rightA;
      }
    }
    o.x += Math.sin(moveAngle) * o.speed * dt;
    o.z += Math.cos(moveAngle) * o.speed * dt;
  }
  o.animSpeed = o.speed;

  if (o.x < bounds.seaSideMinX) o.x = bounds.seaSideMinX;
  if (o.x > bounds.townSideMaxX) o.x = bounds.townSideMaxX;
  if (o.z < bounds.minZ) o.z = bounds.minZ;
  if (o.z > bounds.maxZ) o.z = bounds.maxZ;

  const r = 0.42;
  if (colliders && colliders.boxes) {
    for (let i = 0; i < colliders.boxes.length; i++) {
      const b = colliders.boxes[i];
      const cx = o.x < b.minX ? b.minX : o.x > b.maxX ? b.maxX : o.x;
      const cz = o.z < b.minZ ? b.minZ : o.z > b.maxZ ? b.maxZ : o.z;
      const pdx = o.x - cx;
      const pdz = o.z - cz;
      const dSq = pdx * pdx + pdz * pdz;
      if (dSq < r * r && dSq > 1e-6) {
        const d = Math.sqrt(dSq);
        o.x += (pdx / d) * (r - d);
        o.z += (pdz / d) * (r - d);
      }
    }
  }
  if (colliders && colliders.circles) {
    for (let i = 0; i < colliders.circles.length; i++) {
      const c = colliders.circles[i];
      const pdx = o.x - c.x;
      const pdz = o.z - c.z;
      const minD = r + c.r;
      const dSq = pdx * pdx + pdz * pdz;
      if (dSq < minD * minD && dSq > 1e-6) {
        const d = Math.sqrt(dSq);
        o.x += (pdx / d) * (minD - d);
        o.z += (pdz / d) * (minD - d);
      }
    }
  }
  pushActorOutOfVehicles(o, r, playerCar, cruisers, traffic);
  o.y = getGroundHeightAt(o.x, o.z) ?? 0.12;
}
