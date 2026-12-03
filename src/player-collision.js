/**
 * Pure ground height check, AABB/circle/car collision resolution, and valid car exit placement.
 * Zero DOM, zero WebGL, zero per-frame heap allocations.
 */

import {
  DISTRICT_BOUNDS,
  DEFAULT_ROAD_GRAPH,
  getGraphGroundHeightAt,
} from './road-graph.js';
import { getVehicleSpec } from './vehicles.js';
import { pushCircleOutOfOBB, isPointInVehicleOBB } from './vehicle-obb.js';

export const PLAYER_COLLISION_BOUNDS = {
  radius: 0.36,
  doorLocalX: 1.28,
  doorLocalZ: 0.15,
  seaWallMinX: -9.75,
  townMaxX: DISTRICT_BOUNDS.maxX - 0.5,
  streetMinZ: DISTRICT_BOUNDS.minZ + 0.5,
  streetMaxZ: DISTRICT_BOUNDS.maxZ - 0.5,
};

const EXIT_CANDIDATES = [
  [1.58, 0.15],
  [1.68, -0.8],
  [1.68, 1.05],
  [-1.58, 0.15],
  [-1.68, -0.8],
  [-1.68, 1.05],
  [2.25, 0.15],
  [-2.25, 0.15],
  [2.25, -1.1],
  [-2.25, -1.1],
  [0.0, -2.85],
  [0.0, 2.85],
];

export function getGroundHeightAt(x, z) {
  return getGraphGroundHeightAt(DEFAULT_ROAD_GRAPH, x, z);
}

export function computeDoorPositions(car, player, out = {
  driverX: 0, driverZ: 0, passengerX: 0, passengerZ: 0,
  closestX: 0, closestZ: 0, distToDriver: 0, distToPassenger: 0, minDist: 0,
}) {
  const h = getVehicleSpec(car?.vehicleId).handling;
  const sinH = Math.sin(car.heading);
  const cosH = Math.cos(car.heading);
  const lx = h.doorLocalX;
  const lz = PLAYER_COLLISION_BOUNDS.doorLocalZ;

  out.driverX = car.x + cosH * lx + sinH * lz;
  out.driverZ = car.z - sinH * lx + cosH * lz;
  out.passengerX = car.x - cosH * lx + sinH * lz;
  out.passengerZ = car.z + sinH * lx + cosH * lz;

  const dxD = player.x - out.driverX;
  const dzD = player.z - out.driverZ;
  const dxP = player.x - out.passengerX;
  const dzP = player.z - out.passengerZ;
  out.distToDriver = Math.sqrt(dxD * dxD + dzD * dzD);
  out.distToPassenger = Math.sqrt(dxP * dxP + dzP * dzP);

  if (out.distToDriver <= out.distToPassenger) {
    out.closestX = out.driverX;
    out.closestZ = out.driverZ;
    out.minDist = out.distToDriver;
  } else {
    out.closestX = out.passengerX;
    out.closestZ = out.passengerZ;
    out.minDist = out.distToPassenger;
  }
  return out;
}

function overlapsCircleList(x, z, radius, list) {
  if (!list) return false;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    const minD = radius + c.r;
    const dx = x - c.x;
    const dz = z - c.z;
    if (dx * dx + dz * dz < minD * minD) return true;
  }
  return false;
}

export function pushFromCircleList(actor, list, r) {
  if (!list) return;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    const minD = r + c.r;
    const dx = actor.x - c.x;
    const dz = actor.z - c.z;
    const dSq = dx * dx + dz * dz;
    if (dSq < minD * minD) {
      actor.colliding = true;
      if (dSq > 1e-6) {
        const d = Math.sqrt(dSq);
        const push = minD - d;
        actor.x += (dx / d) * push;
        actor.z += (dz / d) * push;
      } else {
        actor.x += minD;
      }
    }
  }
}

export function pushFromBoxList(actor, boxes, r) {
  if (!boxes) return;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const cx = actor.x < b.minX ? b.minX : actor.x > b.maxX ? b.maxX : actor.x;
    const cz = actor.z < b.minZ ? b.minZ : actor.z > b.maxZ ? b.maxZ : actor.z;
    const dx = actor.x - cx;
    const dz = actor.z - cz;
    const dSq = dx * dx + dz * dz;
    if (dSq < r * r) {
      actor.colliding = true;
      if (dSq > 1e-6) {
        const d = Math.sqrt(dSq);
        const push = r - d;
        actor.x += (dx / d) * push;
        actor.z += (dz / d) * push;
      } else {
        actor.x = b.minX - r;
      }
    }
  }
}

export function isSpotFree(x, z, radius, worldColliders, car, ignoreCar = false, traffic = null, police = null, extraCar = null) {
  if (getGroundHeightAt(x, z) === null) return false;
  if (
    x < PLAYER_COLLISION_BOUNDS.seaWallMinX ||
    x > PLAYER_COLLISION_BOUNDS.townMaxX ||
    z < PLAYER_COLLISION_BOUNDS.streetMinZ ||
    z > PLAYER_COLLISION_BOUNDS.streetMaxZ
  ) {
    return false;
  }

  const boxes = worldColliders?.boxes;
  if (boxes) {
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      const cx = x < b.minX ? b.minX : x > b.maxX ? b.maxX : x;
      const cz = z < b.minZ ? b.minZ : z > b.maxZ ? b.maxZ : z;
      const dx = x - cx;
      const dz = z - cz;
      if (dx * dx + dz * dz < radius * radius) return false;
    }
  }

  if (overlapsCircleList(x, z, radius, worldColliders?.circles)) return false;
  if (!ignoreCar && car) {
    const ch = getVehicleSpec(car.vehicleId).handling;
    if (isPointInVehicleOBB(x, z, car.x, car.z, car.heading, ch.halfW, ch.halfL, radius)) return false;
  }
  if (extraCar && extraCar.active !== false && extraCar !== car) {
    const eh = getVehicleSpec(extraCar.vehicleId).handling;
    if (isPointInVehicleOBB(x, z, extraCar.x, extraCar.z, extraCar.heading, eh.halfW, eh.halfL, radius)) return false;
  }
  if (traffic && traffic.pool) {
    for (let i = 0; i < traffic.pool.length; i++) {
      const c = traffic.pool[i];
      if (!c.active) continue;
      const th = getVehicleSpec(c.vehicleId).handling;
      if (isPointInVehicleOBB(x, z, c.x, c.z, c.heading, th.halfW, th.halfL, radius)) return false;
    }
  }
  if (police && police.cruisers) {
    const ph = getVehicleSpec('starter').handling;
    for (let i = 0; i < police.cruisers.length; i++) {
      const u = police.cruisers[i];
      if (!u.active) continue;
      if (isPointInVehicleOBB(x, z, u.x, u.z, u.heading, ph.halfW, ph.halfL, radius)) return false;
    }
  }
  return true;
}

export function resolvePlayerCollisions(player, car, worldColliders, traffic = null, police = null, extraCar = null) {
  const r = PLAYER_COLLISION_BOUNDS.radius;
  player.colliding = false;
  const boxes = worldColliders?.boxes;
  const circles = worldColliders?.circles;
  const carH = car ? getVehicleSpec(car.vehicleId).handling : null;
  const extraH = extraCar && extraCar.active !== false && extraCar !== car ? getVehicleSpec(extraCar.vehicleId).handling : null;
  const copH = police ? getVehicleSpec('starter').handling : null;

  for (let pass = 0; pass < 2; pass++) {
    pushFromBoxList(player, boxes, r);
    pushFromCircleList(player, circles, r);
    if (car && carH) {
      pushCircleOutOfOBB(player, r, car.x, car.z, car.heading, carH.halfW, carH.halfL);
    }
    if (extraCar && extraH) {
      pushCircleOutOfOBB(player, r, extraCar.x, extraCar.z, extraCar.heading, extraH.halfW, extraH.halfL);
    }
    if (traffic && traffic.pool) {
      for (let i = 0; i < traffic.pool.length; i++) {
        const c = traffic.pool[i];
        if (!c.active) continue;
        const th = getVehicleSpec(c.vehicleId).handling;
        if (Math.abs(player.x - c.x) < th.halfL + 1.5 && Math.abs(player.z - c.z) < th.halfL + 1.5) {
          pushCircleOutOfOBB(player, r, c.x, c.z, c.heading, th.halfW, th.halfL);
        }
      }
    }
    if (police && police.cruisers && copH) {
      for (let i = 0; i < police.cruisers.length; i++) {
        const u = police.cruisers[i];
        if (!u.active) continue;
        if (Math.abs(player.x - u.x) < copH.halfL + 1.5 && Math.abs(player.z - u.z) < copH.halfL + 1.5) {
          pushCircleOutOfOBB(player, r, u.x, u.z, u.heading, copH.halfW, copH.halfL);
        }
      }
    }

    if (player.x < PLAYER_COLLISION_BOUNDS.seaWallMinX) {
      player.x = PLAYER_COLLISION_BOUNDS.seaWallMinX;
      player.colliding = true;
    } else if (player.x > PLAYER_COLLISION_BOUNDS.townMaxX) {
      player.x = PLAYER_COLLISION_BOUNDS.townMaxX;
      player.colliding = true;
    }

    if (player.z < PLAYER_COLLISION_BOUNDS.streetMinZ) {
      player.z = PLAYER_COLLISION_BOUNDS.streetMinZ;
      player.colliding = true;
    } else if (player.z > PLAYER_COLLISION_BOUNDS.streetMaxZ) {
      player.z = PLAYER_COLLISION_BOUNDS.streetMaxZ;
      player.colliding = true;
    }
  }
}

export function findValidExitSpot(car, worldColliders, out = { x: 0, y: 0, z: 0, heading: 0, valid: false }, traffic = null, police = null, extraCar = null) {
  const sinH = Math.sin(car.heading);
  const cosH = Math.cos(car.heading);

  for (let i = 0; i < EXIT_CANDIDATES.length; i++) {
    const lx = EXIT_CANDIDATES[i][0];
    const lz = EXIT_CANDIDATES[i][1];
    const cx = car.x + cosH * lx + sinH * lz;
    const cz = car.z - sinH * lx + cosH * lz;
    if (isSpotFree(cx, cz, PLAYER_COLLISION_BOUNDS.radius, worldColliders, car, false, traffic, police, extraCar)) {
      out.x = cx;
      out.z = cz;
      out.y = getGroundHeightAt(cx, cz) ?? 0.0;
      out.heading = car.heading;
      out.valid = true;
      return out;
    }
  }

  out.x = Math.max(PLAYER_COLLISION_BOUNDS.seaWallMinX, Math.min(8.0, car.x + cosH * 1.58));
  out.z = Math.max(PLAYER_COLLISION_BOUNDS.streetMinZ, Math.min(PLAYER_COLLISION_BOUNDS.streetMaxZ, car.z - sinH * 1.58));
  out.y = getGroundHeightAt(out.x, out.z) ?? 0.0;
  out.heading = car.heading;
  out.valid = true;
  return out;
}
