/**
 * Low-level police cruiser separation and on-foot officer pursuit stepping.
 * Pure logic, zero per-frame allocations.
 */

import { DEFAULT_ROAD_GRAPH, clampPointToPolyList, findClosestNode } from './road-graph.js';
import { getGroundHeightAt } from './player-collision.js';

const CAR_OFFSETS = [-1.15, 0, 1.15];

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

export function separateCruiserPairs(cruisers, roadMinX, roadMaxX) {
  const minD = 1.92;
  const minDSq = minD * minD;
  for (let i = 0; i < cruisers.length; i++) {
    const a = cruisers[i];
    if (!a.active) continue;
    const aSin = Math.sin(a.heading);
    const aCos = Math.cos(a.heading);
    for (let j = i + 1; j < cruisers.length; j++) {
      const b = cruisers[j];
      if (!b.active) continue;
      if (Math.abs(a.x - b.x) > 4.2 || Math.abs(a.z - b.z) > 4.8) continue;
      const bSin = Math.sin(b.heading);
      const bCos = Math.cos(b.heading);
      let hit = false;
      for (let ca = 0; ca < 3; ca++) {
        const ax = a.x + aSin * CAR_OFFSETS[ca];
        const az = a.z + aCos * CAR_OFFSETS[ca];
        for (let cb = 0; cb < 3; cb++) {
          const bx = b.x + bSin * CAR_OFFSETS[cb];
          const bz = b.z + bCos * CAR_OFFSETS[cb];
          const dx = ax - bx;
          const dz = az - bz;
          const dSq = dx * dx + dz * dz;
          if (dSq < minDSq) {
            hit = true;
            const d = dSq > 1e-6 ? Math.sqrt(dSq) : 0.01;
            const push = (minD - d) * 0.5;
            const nx = dSq > 1e-6 ? dx / d : 1;
            const nz = dSq > 1e-6 ? dz / d : 0;
            a.x += nx * push;
            a.z += nz * push;
            b.x -= nx * push;
            b.z -= nz * push;
          }
        }
      }
      if (hit) {
        clampPointToPolyList(a, DEFAULT_ROAD_GRAPH.drivablePolys, 0.85);
        clampPointToPolyList(b, DEFAULT_ROAD_GRAPH.drivablePolys, 0.85);
        a.x = Math.max(roadMinX, Math.min(roadMaxX, a.x));
        b.x = Math.max(roadMinX, Math.min(roadMaxX, b.x));
        a.speed *= 0.85;
        b.speed *= 0.85;
      }
    }
  }
}

export function separateOfficerPairs(officers, pedestrians, player, camState, bounds, minCharDist = 0.75) {
  const minDSq = minCharDist * minCharDist;

  for (let pass = 0; pass < 3; pass++) {
    // 1. Officer vs On-foot Player (>= 1.54m) and Camera position (>= 1.38m)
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

    // 2. Officer vs Pedestrians >= 0.75m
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

    // 3. Officer vs Officer >= 0.75m (tangential bias when near player keeps ring spread)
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
  }

  for (let i = 0; i < officers.length; i++) {
    const o = officers[i];
    if (!o.active || o.state === 'DOWNED') continue;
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

export function stepSingleOfficer(o, dt, targetX, targetZ, colliders, playerCar, cruisers, bounds, camState = null) {
  let aimX = targetX;
  let aimZ = targetZ;
  const rawDx = targetX - o.x;
  const rawDz = targetZ - o.z;
  const rawDist = Math.hypot(rawDx, rawDz);

  // Fan officers into a 1.55m perimeter around target so they never clump
  if (rawDist > 0.25) {
    const baseAngle = Math.atan2(o.x - targetX, o.z - targetZ);
    const fanAngle = baseAngle + (o.id - 1) * 0.72;
    aimX = targetX + Math.sin(fanAngle) * 1.55;
    aimZ = targetZ + Math.cos(fanAngle) * 1.55;
  }

  // Keep officer target away from camera position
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
  const minCarR = r + 1.0;
  for (let i = 0; i < cruisers.length; i++) {
    const u = cruisers[i];
    if (!u.active) continue;
    const pdx = o.x - u.x;
    const pdz = o.z - u.z;
    if (Math.abs(pdx) < 2.2 && Math.abs(pdz) < 2.6) {
      const d = Math.hypot(pdx, pdz);
      if (d > 1e-4 && d < minCarR) {
        o.x += (pdx / d) * (minCarR - d);
        o.z += (pdz / d) * (minCarR - d);
      }
    }
  }
  if (playerCar) {
    const pdx = o.x - playerCar.x;
    const pdz = o.z - playerCar.z;
    if (Math.abs(pdx) < 2.2 && Math.abs(pdz) < 2.6) {
      const d = Math.hypot(pdx, pdz);
      if (d > 1e-4 && d < minCarR) {
        o.x += (pdx / d) * (minCarR - d);
        o.z += (pdz / d) * (minCarR - d);
      }
    }
  }
  o.y = getGroundHeightAt(o.x, o.z) ?? 0.12;
}
