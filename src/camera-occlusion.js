/**
 * Pure camera-vs-AABB/OBB vehicle occlusion, smooth lift + inward pull, non-entry guard,
 * and 40% fade calculation for blocking vehicles within 5m of camera.
 * Zero DOM, zero WebGL, zero per-frame heap allocations.
 */

import { getVehicleSpec } from './vehicles.js';

const _obbScratch = { minX: 0, maxX: 0, minY: -0.2, maxY: 1.95, minZ: 0, maxZ: 0 };

/**
 * Ray-AABB intersection along segment from origin to origin + dir (t in [0, 1]).
 * Returns smallest t in [0, 1] or 1.0 if no hit. Zero allocations.
 */
export function intersectSegmentAABB(ox, oy, oz, dx, dy, dz, box) {
  let tMin = 0.0;
  let tMax = 1.0;

  if (Math.abs(dx) < 1e-6) {
    if (ox < box.minX || ox > box.maxX) return 1.0;
  } else {
    const invD = 1.0 / dx;
    let t1 = (box.minX - ox) * invD;
    let t2 = (box.maxX - ox) * invD;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return 1.0;
  }

  if (Math.abs(dy) < 1e-6) {
    if (oy < box.minY || oy > box.maxY) return 1.0;
  } else {
    const invD = 1.0 / dy;
    let t1 = (box.minY - oy) * invD;
    let t2 = (box.maxY - oy) * invD;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return 1.0;
  }

  if (Math.abs(dz) < 1e-6) {
    if (oz < box.minZ || oz > box.maxZ) return 1.0;
  } else {
    const invD = 1.0 / dz;
    let t1 = (box.minZ - oz) * invD;
    let t2 = (box.maxZ - oz) * invD;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return 1.0;
  }

  return tMin >= 0.0 && tMin <= 1.0 ? tMin : 1.0;
}

export function isPointInsideCarBox(x, y, z, car, halfW = 1.08, maxY = 1.72, halfL = 2.15) {
  if (!car) return false;
  const ly = y - (car.y || 0);
  if (ly < -0.2 || ly > maxY) return false;
  const wx = x - car.x;
  const wz = z - car.z;
  const cosH = Math.cos(car.heading);
  const sinH = Math.sin(car.heading);
  const lx = cosH * wx - sinH * wz;
  const lz = sinH * wx + cosH * wz;
  return Math.abs(lx) <= halfW && Math.abs(lz) <= halfL;
}

function intersectSegmentCarOBB(ox, oy, oz, dx, dy, dz, car, halfW, maxY, halfL) {
  const wx = ox - car.x;
  const wz = oz - car.z;
  const cosH = Math.cos(car.heading);
  const sinH = Math.sin(car.heading);
  const lox = cosH * wx - sinH * wz;
  const loy = oy - (car.y || 0);
  const loz = sinH * wx + cosH * wz;
  const ldx = cosH * dx - sinH * dz;
  const ldz = sinH * dx + cosH * dz;

  _obbScratch.minX = -halfW;
  _obbScratch.maxX = halfW;
  _obbScratch.minY = -0.2;
  _obbScratch.maxY = maxY;
  _obbScratch.minZ = -halfL;
  _obbScratch.maxZ = halfL;

  const tHit = intersectSegmentAABB(lox, loy, loz, ldx, dy, ldz, _obbScratch);
  return tHit > 0.001 ? tHit : 1.0;
}

function checkBlockingAndUpdateOpacity(v, hw, maxY, hl, px, py, pz, cx, cy, cz, sx, sz, fadeAlpha) {
  let blocking = false;
  const distToCam = Math.hypot(v.x - cx, v.z - cz);
  if (distToCam < 5.0) {
    const rdx = cx - px;
    const rdy = cy - py;
    const rdz = cz - pz;
    if (intersectSegmentCarOBB(px, py, pz, rdx, rdy, rdz, v, hw, maxY, hl) < 1.0) {
      blocking = true;
    } else if (sx !== undefined) {
      const sdx = cx - sx;
      const sdz = cz - sz;
      if (intersectSegmentCarOBB(sx, py, sz, sdx, rdy, sdz, v, hw, maxY, hl) < 1.0) {
        blocking = true;
      }
    }
  }
  const targetOp = blocking ? 0.4 : 1.0;
  const curOp = typeof v.camOpacity === 'number' ? v.camOpacity : 1.0;
  v.camOpacity = fadeAlpha >= 1 ? targetOp : curOp + (targetOp - curOp) * fadeAlpha;
  return blocking;
}

export function stepVehicleOcclusionAndFade({
  camState, pivotX, pivotY, pivotZ, nextX, nextY, nextZ,
  sightX, sightZ, parkedCar, traffic, police, ownCar, stepDt,
}) {
  const fadeAlpha = stepDt > 0 ? 1 - Math.exp(-10.0 * stepDt) : 1.0;
  let blockedWithin5m = false;

  if (ownCar) ownCar.camOpacity = 1.0;
  if (parkedCar && parkedCar !== ownCar) {
    const ph = getVehicleSpec(parkedCar.vehicleId).handling;
    if (checkBlockingAndUpdateOpacity(
      parkedCar, ph.halfW + 0.14, 1.85, ph.halfL + 0.14,
      pivotX, pivotY, pivotZ, nextX, nextY, nextZ, sightX, sightZ, fadeAlpha
    )) {
      blockedWithin5m = true;
    }
  }
  if (traffic && traffic.pool) {
    for (let i = 0; i < traffic.pool.length; i++) {
      const c = traffic.pool[i];
      if (!c.active) continue;
      const th = getVehicleSpec(c.vehicleId).handling;
      if (checkBlockingAndUpdateOpacity(
        c, th.halfW + 0.14, 1.85, th.halfL + 0.14,
        pivotX, pivotY, pivotZ, nextX, nextY, nextZ, sightX, sightZ, fadeAlpha
      )) {
        blockedWithin5m = true;
      }
    }
  }
  if (police && police.cruisers) {
    const ch = getVehicleSpec('starter').handling;
    for (let i = 0; i < police.cruisers.length; i++) {
      const u = police.cruisers[i];
      if (!u.active) continue;
      if (checkBlockingAndUpdateOpacity(
        u, ch.halfW + 0.14, 1.95, ch.halfL + 0.14,
        pivotX, pivotY, pivotZ, nextX, nextY, nextZ, sightX, sightZ, fadeAlpha
      )) {
        blockedWithin5m = true;
      }
    }
  }

  const targetLift = blockedWithin5m ? (ownCar ? 1.45 : 1.15) : 0.0;
  const targetPull = blockedWithin5m ? 0.25 : 0.0;
  if (stepDt > 0 && camState) {
    const prevLift = typeof camState.vehicleLift === 'number' ? camState.vehicleLift : 0.0;
    const prevPull = typeof camState.vehiclePullIn === 'number' ? camState.vehiclePullIn : 0.0;
    const liftLambda = targetLift > prevLift ? 10.0 : 5.0;
    const pullLambda = targetPull > prevPull ? 9.0 : 5.0;
    camState.vehicleLift = prevLift + (targetLift - prevLift) * (1 - Math.exp(-liftLambda * stepDt));
    camState.vehiclePullIn = prevPull + (targetPull - prevPull) * (1 - Math.exp(-pullLambda * stepDt));
  } else if (camState) {
    camState.vehicleLift = targetLift;
    camState.vehiclePullIn = targetPull;
  }
  return blockedWithin5m;
}

export function keepPointOutsideAllVehicles(pos, ownCar, parkedCar, traffic, police) {
  if (ownCar) {
    const oh = getVehicleSpec(ownCar.vehicleId).handling;
    if (isPointInsideCarBox(pos.posX, pos.posY, pos.posZ, ownCar, oh.halfW + 0.14, 1.85, oh.halfL + 0.16)) {
      pos.posY = Math.max(pos.posY, (ownCar.y || 0) + 2.25);
    }
  }
  if (parkedCar && parkedCar !== ownCar) {
    const ph = getVehicleSpec(parkedCar.vehicleId).handling;
    if (isPointInsideCarBox(pos.posX, pos.posY, pos.posZ, parkedCar, ph.halfW + 0.14, 1.85, ph.halfL + 0.16)) {
      pos.posY = Math.max(pos.posY, (parkedCar.y || 0) + 2.25);
    }
  }
  if (traffic && traffic.pool) {
    for (let i = 0; i < traffic.pool.length; i++) {
      const c = traffic.pool[i];
      if (!c.active) continue;
      if (Math.abs(c.x - pos.posX) > 4.5 || Math.abs(c.z - pos.posZ) > 4.5) continue;
      const th = getVehicleSpec(c.vehicleId).handling;
      if (isPointInsideCarBox(pos.posX, pos.posY, pos.posZ, c, th.halfW + 0.14, 1.9, th.halfL + 0.16)) {
        pos.posY = Math.max(pos.posY, (c.y || 0) + 2.25);
      }
    }
  }
  if (police && police.cruisers) {
    const ch = getVehicleSpec('starter').handling;
    for (let i = 0; i < police.cruisers.length; i++) {
      const u = police.cruisers[i];
      if (!u.active) continue;
      if (Math.abs(u.x - pos.posX) > 4.5 || Math.abs(u.z - pos.posZ) > 4.5) continue;
      if (isPointInsideCarBox(pos.posX, pos.posY, pos.posZ, u, ch.halfW + 0.14, 1.95, ch.halfL + 0.16)) {
        pos.posY = Math.max(pos.posY, (u.y || 0) + 2.25);
      }
    }
  }
}

const _canopyPad = { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 };

export function distToAABB(x, y, z, box) {
  const dx = x < box.minX ? box.minX - x : x > box.maxX ? x - box.maxX : 0;
  const dy = y < box.minY ? box.minY - y : y > box.maxY ? y - box.maxY : 0;
  const dz = z < box.minZ ? box.minZ - z : z > box.maxZ ? z - box.maxZ : 0;
  return Math.hypot(dx, dy, dz);
}

export function stepPropCanopyOcclusion({
  pivotX, pivotY, pivotZ, nextX, nextY, nextZ, sightX, sightZ, camPropBoxes, stepDt,
}) {
  if (!camPropBoxes || camPropBoxes.length === 0) return false;
  const fadeAlpha = stepDt > 0 ? 1 - Math.exp(-10.0 * stepDt) : 1.0;
  const rdx = nextX - pivotX;
  const rdy = nextY - pivotY;
  const rdz = nextZ - pivotZ;
  const sdx = sightX !== undefined ? nextX - sightX : 0;
  const sdz = sightZ !== undefined ? nextZ - sightZ : 0;
  let anyFaded = false;

  for (let i = 0; i < camPropBoxes.length; i++) {
    const b = camPropBoxes[i];
    if (b.kind !== 'pergola' && b.kind !== 'awning' && b.kind !== 'stall' && b.kind !== 'umbrella') continue;
    let blocking = false;
    const dist = distToAABB(nextX, nextY, nextZ, b);
    if (dist < 3.0) {
      _canopyPad.minX = b.minX - 0.18;
      _canopyPad.maxX = b.maxX + 0.18;
      _canopyPad.minY = b.minY - 0.25;
      _canopyPad.maxY = b.maxY + 0.18;
      _canopyPad.minZ = b.minZ - 0.18;
      _canopyPad.maxZ = b.maxZ + 0.18;
      if (intersectSegmentAABB(pivotX, pivotY, pivotZ, rdx, rdy, rdz, _canopyPad) < 1.0) {
        blocking = true;
      } else if (sightX !== undefined && intersectSegmentAABB(sightX, pivotY, sightZ, sdx, rdy, sdz, _canopyPad) < 1.0) {
        blocking = true;
      } else if (nextX >= _canopyPad.minX && nextX <= _canopyPad.maxX && nextZ >= _canopyPad.minZ && nextZ <= _canopyPad.maxZ && nextY <= b.maxY + 0.2) {
        blocking = true;
      }
    }
    const targetOp = blocking ? 0.35 : 1.0;
    const curOp = typeof b.camOpacity === 'number' ? b.camOpacity : 1.0;
    b.camOpacity = fadeAlpha >= 1 ? targetOp : curOp + (targetOp - curOp) * fadeAlpha;
    if (b.camOpacity < 0.99) anyFaded = true;
  }
  return anyFaded;
}

export function computeCameraProximityOpacity(dist, nearStart = 1.5, nearEnd = 0.75, canopyOpacity = 1.0) {
  if (dist <= nearEnd) return 0.0;
  if (dist >= nearStart) return Math.max(0.0, Math.min(1.0, canopyOpacity));
  const t = (dist - nearEnd) / Math.max(1e-4, nearStart - nearEnd);
  const smooth = t * t * (3.0 - 2.0 * t);
  return smooth * Math.max(0.0, Math.min(1.0, canopyOpacity));
}

export function keepPointOutsideProps(pos, camPropBoxes, staticCircles, minHeight = 0.75, clearance = 0.62) {
  const hasBoxes = camPropBoxes && camPropBoxes.length > 0;
  const hasCircles = staticCircles && staticCircles.length > 0;
  if (!hasBoxes && !hasCircles) return;

  for (let pass = 0; pass < 4; pass++) {
    if (hasCircles) {
      for (let i = 0; i < staticCircles.length; i++) {
        const sc = staticCircles[i];
        if (pos.posY < -0.2 || pos.posY > (sc.maxY || 5.5) + clearance) continue;
        const dx = pos.posX - sc.x;
        const dz = pos.posZ - sc.z;
        const d = Math.hypot(dx, dz);
        const minR = (sc.r || 0.4) + clearance;
        if (d < minR) {
          if (d > 1e-5) {
            const s = minR / d;
            pos.posX = sc.x + dx * s;
            pos.posZ = sc.z + dz * s;
          } else {
            pos.posZ = sc.z + minR;
          }
        }
      }
    }

    if (hasBoxes) {
      for (let i = 0; i < camPropBoxes.length; i++) {
        const b = camPropBoxes[i];
        if (
          pos.posX < b.minX - clearance || pos.posX > b.maxX + clearance ||
          pos.posY < b.minY - clearance || pos.posY > b.maxY + clearance ||
          pos.posZ < b.minZ - clearance || pos.posZ > b.maxZ + clearance
        ) {
          continue;
        }
        const cx = pos.posX < b.minX ? b.minX : pos.posX > b.maxX ? b.maxX : pos.posX;
        const cy = pos.posY < b.minY ? b.minY : pos.posY > b.maxY ? b.maxY : pos.posY;
        const cz = pos.posZ < b.minZ ? b.minZ : pos.posZ > b.maxZ ? b.maxZ : pos.posZ;
        const vx = pos.posX - cx;
        const vy = pos.posY - cy;
        const vz = pos.posZ - cz;
        const d = Math.hypot(vx, vy, vz);
        if (d >= clearance) continue;

        if (pass >= 2) {
          // Resolve multi-prop horizontal pinch cleanly along vertical axis
          if (pos.posY < (b.minY + b.maxY) * 0.5 && b.minY - clearance >= minHeight) {
            pos.posY = b.minY - clearance;
          } else {
            pos.posY = Math.max(pos.posY, b.maxY + clearance);
          }
          continue;
        }

        if (d > 1e-5) {
          const inv = clearance / d;
          const nextY = cy + vy * inv;
          if (vy < 0 && nextY < minHeight) {
            const hd = Math.hypot(vx, vz);
            if (hd > 1e-4) {
              pos.posX = cx + (vx / hd) * clearance;
              pos.posZ = cz + (vz / hd) * clearance;
            } else {
              pos.posY = Math.max(pos.posY, b.maxY + clearance);
            }
          } else {
            pos.posX = cx + vx * inv;
            pos.posY = nextY;
            pos.posZ = cz + vz * inv;
          }
        } else {
          const dMinX = pos.posX - b.minX;
          const dMaxX = b.maxX - pos.posX;
          const dMinZ = pos.posZ - b.minZ;
          const dMaxZ = b.maxZ - pos.posZ;
          const dMaxY = b.maxY - pos.posY;
          const dMinY = (b.minY - clearance >= minHeight) ? (pos.posY - b.minY) : Infinity;
          let best = dMinX;
          let axis = 0;
          if (dMaxX < best) { best = dMaxX; axis = 1; }
          if (dMinZ < best) { best = dMinZ; axis = 2; }
          if (dMaxZ < best) { best = dMaxZ; axis = 3; }
          if (dMaxY < best) { best = dMaxY; axis = 4; }
          if (dMinY < best) { axis = 5; }
          if (axis === 0) pos.posX = b.minX - clearance;
          else if (axis === 1) pos.posX = b.maxX + clearance;
          else if (axis === 2) pos.posZ = b.minZ - clearance;
          else if (axis === 3) pos.posZ = b.maxZ + clearance;
          else if (axis === 4) pos.posY = b.maxY + clearance;
          else pos.posY = b.minY - clearance;
        }
      }
    }
  }
}
