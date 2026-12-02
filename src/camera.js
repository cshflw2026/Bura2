/**
 * Chase camera controller with exponential damping and AABB ray collision clamping.
 * Keeps car in lower third, horizon ~40% from top, and prevents clipping through buildings.
 * Zero per-frame allocations.
 */

export const CAMERA_CONFIG = {
  fov: 60,
  near: 0.25,
  far: 560,
  followDist: 6.0,
  minDist: 4.0,
  followHeight: 2.2,
  lookAheadDist: 3.5,
  lookHeight: 1.1,
  posLambda: 9.0,
  lookLambda: 12.0,
  wallClearance: 0.55,
  minHeight: 0.75,
};

export function createCameraState(car) {
  const sinH = Math.sin(car.heading);
  const cosH = Math.cos(car.heading);
  return {
    posX: car.x - sinH * CAMERA_CONFIG.followDist,
    posY: car.y + CAMERA_CONFIG.followHeight,
    posZ: car.z - cosH * CAMERA_CONFIG.followDist,
    lookX: car.x + sinH * CAMERA_CONFIG.lookAheadDist,
    lookY: car.y + CAMERA_CONFIG.lookHeight,
    lookZ: car.z + cosH * CAMERA_CONFIG.lookAheadDist,
    vehicleLift: 0.0,
  };
}

/**
 * Ray-AABB intersection along XZ/Y segment from origin to origin + dir (t in [0, 1]).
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

function intersectSegmentCylinderXZ(ox, oy, oz, dx, dy, dz, cx, cz, radius, maxY = 5.5) {
  const a = dx * dx + dz * dz;
  if (a < 1e-6) return 1.0;
  const fx = ox - cx;
  const fz = oz - cz;
  const b = 2 * (fx * dx + fz * dz);
  const c = fx * fx + fz * fz - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return 1.0;
  const sqrtD = Math.sqrt(disc);
  const t1 = (-b - sqrtD) / (2 * a);
  const t2 = (-b + sqrtD) / (2 * a);
  const tHit = t1 >= 0.001 && t1 <= 1.0 ? t1 : (t2 >= 0.001 && t2 <= 1.0 ? t2 : 1.0);
  if (tHit >= 1.0) return 1.0;
  const hitY = oy + dy * tHit;
  return hitY >= -0.2 && hitY <= maxY ? tHit : 1.0;
}

export const ON_FOOT_CAM_CONFIG = {
  followDist: 4.2,
  followHeight: 1.8,
  minDist: 3.0,
  shoulderOffset: 1.45,
  lookAheadDist: 2.0,
  lookHeight: 1.58,
  posLambda: 14.0,
  lookLambda: 14.0,
  wallClearance: 0.45,
  minHeight: 0.85,
};

const _camScratch = { posX: 0, posY: 0, posZ: 0, lookX: 0, lookY: 0, lookZ: 0 };
const _obbScratch = { minX: 0, maxX: 0, minY: -0.2, maxY: 1.85, minZ: 0, maxZ: 0 };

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

function isAnyVehicleBlockingRay(ox, oy, oz, ex, ey, ez, parkedCar, traffic, police) {
  const rayDx = ex - ox;
  const rayDy = ey - oy;
  const rayDz = ez - oz;
  const rayLen = Math.hypot(rayDx, rayDy, rayDz);
  if (rayLen < 0.05) return false;

  if (parkedCar && intersectSegmentCarOBB(ox, oy, oz, rayDx, rayDy, rayDz, parkedCar, 1.15, 1.85, 2.25) < 1.0) {
    return true;
  }
  if (traffic && traffic.pool) {
    for (let i = 0; i < traffic.pool.length; i++) {
      const c = traffic.pool[i];
      if (!c.active) continue;
      if (Math.abs(c.x - ox) > 10 && Math.abs(c.z - oz) > 12) continue;
      if (intersectSegmentCarOBB(ox, oy, oz, rayDx, rayDy, rayDz, c, 1.15, 1.85, 2.25) < 1.0) return true;
    }
  }
  if (police && police.cruisers) {
    for (let i = 0; i < police.cruisers.length; i++) {
      const u = police.cruisers[i];
      if (!u.active) continue;
      if (Math.abs(u.x - ox) > 10 && Math.abs(u.z - oz) > 12) continue;
      if (intersectSegmentCarOBB(ox, oy, oz, rayDx, rayDy, rayDz, u, 1.15, 1.95, 2.25) < 1.0) return true;
    }
  }
  return false;
}

export function clampRayAgainstScene(
  camState, pivotX, pivotY, pivotZ, nextX, nextY, nextZ,
  buildingBoxes, wallClearance, buildingWallMaxX, parkedCar, traffic, stepDt,
  sightX, sightZ, minSubjectDist = 0, police = null, ownCar = null
) {
  const rayDx = nextX - pivotX;
  const rayDy = nextY - pivotY;
  const rayDz = nextZ - pivotZ;
  const rayLen = Math.hypot(rayDx, rayDy, rayDz);
  let wallBlocked = false;

  // Static geometry collision ONLY (buildings, pier wall, trees, lamp posts)
  if (rayLen > 0.01) {
    let bestT = 1.0;
    if (buildingBoxes && buildingBoxes.length > 0) {
      for (let i = 0; i < buildingBoxes.length; i++) {
        const hitT = intersectSegmentAABB(pivotX, pivotY, pivotZ, rayDx, rayDy, rayDz, buildingBoxes[i]);
        if (hitT < bestT) bestT = hitT;
      }
    }
    const staticCircles = buildingBoxes && buildingBoxes.staticCircles;
    if (staticCircles && staticCircles.length > 0) {
      for (let i = 0; i < staticCircles.length; i++) {
        const sc = staticCircles[i];
        const hitT = intersectSegmentCylinderXZ(
          pivotX, pivotY, pivotZ, rayDx, rayDy, rayDz,
          sc.x, sc.z, sc.r + 0.28, sc.maxY || 5.5
        );
        if (hitT < bestT) bestT = hitT;
      }
    }
    if (bestT < 1.0) {
      wallBlocked = true;
      const marginT = Math.max(0.18, bestT - wallClearance / rayLen);
      nextX = pivotX + rayDx * marginT;
      nextY = pivotY + rayDy * marginT;
      nextZ = pivotZ + rayDz * marginT;
    }
  }

  // Moving/parked vehicles NEVER pull camera inward; raise camera smoothly instead
  const blockedByVehicle =
    isAnyVehicleBlockingRay(pivotX, pivotY, pivotZ, nextX, nextY, nextZ, parkedCar, traffic, police) ||
    (sightX !== undefined && isAnyVehicleBlockingRay(sightX, pivotY, sightZ, nextX, nextY, nextZ, parkedCar, traffic, police));

  const targetLift = blockedByVehicle ? (ownCar ? 1.45 : 1.15) : 0.0;
  if (stepDt > 0 && camState) {
    const prevLift = typeof camState.vehicleLift === 'number' ? camState.vehicleLift : 0.0;
    const lambda = targetLift > prevLift ? 10.0 : 5.0;
    camState.vehicleLift = prevLift + (targetLift - prevLift) * (1 - Math.exp(-lambda * stepDt));
    nextY += camState.vehicleLift;
  } else if (camState) {
    camState.vehicleLift = targetLift;
    nextY += targetLift;
  }

  // Enforce minimum XZ distance (4m vehicle mode, 3m on foot) unless blocked by static building
  if (minSubjectDist > 0 && !wallBlocked) {
    const dx = nextX - pivotX;
    const dz = nextZ - pivotZ;
    const xzDist = Math.hypot(dx, dz);
    if (xzDist > 0.01 && xzDist < minSubjectDist) {
      const scale = minSubjectDist / xzDist;
      nextX = pivotX + dx * scale;
      nextZ = pivotZ + dz * scale;
    }
  }

  if (nextX > buildingWallMaxX) nextX = buildingWallMaxX;
  if (nextY < CAMERA_CONFIG.minHeight) nextY = CAMERA_CONFIG.minHeight;

  // Never allow camera position inside the player's own car or parked car bounding box
  const guardCar = ownCar || parkedCar;
  if (guardCar && isPointInsideCarBox(nextX, nextY, nextZ, guardCar)) {
    nextY = Math.max(nextY, (guardCar.y || 0) + 2.25);
  }

  _camScratch.posX = nextX;
  _camScratch.posY = nextY;
  _camScratch.posZ = nextZ;
  return _camScratch;
}

export function updateChaseCamera(camState, car, dt, buildingBoxes, buildingWallMaxX = 420, traffic = null, police = null) {
  const stepDt = dt > 0.05 ? 0.05 : dt < 0 ? 0 : dt;
  const sinH = Math.sin(car.heading);
  const cosH = Math.cos(car.heading);
  const desiredPosX = car.x - sinH * CAMERA_CONFIG.followDist;
  const desiredPosY = car.y + CAMERA_CONFIG.followHeight;
  const desiredPosZ = car.z - cosH * CAMERA_CONFIG.followDist;
  const desiredLookX = car.x + sinH * CAMERA_CONFIG.lookAheadDist;
  const desiredLookY = car.y + CAMERA_CONFIG.lookHeight;
  const desiredLookZ = car.z + cosH * CAMERA_CONFIG.lookAheadDist;
  const posAlpha = 1 - Math.exp(-CAMERA_CONFIG.posLambda * stepDt);
  const lookAlpha = 1 - Math.exp(-CAMERA_CONFIG.lookLambda * stepDt);
  const nextX = camState.posX + (desiredPosX - camState.posX) * posAlpha;
  const nextY = camState.posY + (desiredPosY - camState.posY) * posAlpha;
  const nextZ = camState.posZ + (desiredPosZ - camState.posZ) * posAlpha;
  const clamped = clampRayAgainstScene(
    camState, car.x, car.y + 1.3, car.z, nextX, nextY, nextZ,
    buildingBoxes, CAMERA_CONFIG.wallClearance, buildingWallMaxX, null, traffic, stepDt,
    undefined, undefined, CAMERA_CONFIG.minDist, police, car
  );
  camState.posX = clamped.posX;
  camState.posY = clamped.posY;
  camState.posZ = clamped.posZ;
  camState.lookX += (desiredLookX - camState.lookX) * lookAlpha;
  camState.lookY += (desiredLookY - camState.lookY) * lookAlpha;
  camState.lookZ += (desiredLookZ - camState.lookZ) * lookAlpha;
}

export function computeOnFootDesiredCamera(player, out = _camScratch) {
  const sinY = Math.sin(player.camYaw);
  const cosY = Math.cos(player.camYaw);
  const rightX = -cosY;
  const rightZ = sinY;
  const cosP = Math.cos(player.camPitch);
  const sinP = Math.sin(player.camPitch);

  const horizDist = ON_FOOT_CAM_CONFIG.followDist * cosP;
  const vertOffset = ON_FOOT_CAM_CONFIG.followHeight + ON_FOOT_CAM_CONFIG.followDist * sinP * 0.55;
  const sOff = ON_FOOT_CAM_CONFIG.shoulderOffset;

  out.posX = player.x + rightX * sOff - sinY * horizDist;
  out.posY = Math.max(ON_FOOT_CAM_CONFIG.minHeight, player.y + vertOffset);
  out.posZ = player.z + rightZ * sOff - cosY * horizDist;

  out.lookX = player.x + rightX * sOff + sinY * ON_FOOT_CAM_CONFIG.lookAheadDist * cosP;
  out.lookY = player.y + ON_FOOT_CAM_CONFIG.lookHeight - sinP * 0.6;
  out.lookZ = player.z + rightZ * sOff + cosY * ON_FOOT_CAM_CONFIG.lookAheadDist * cosP;
  return out;
}

export function createOnFootCameraState(player, buildingBoxes, playerCar = null, traffic = null) {
  const desired = computeOnFootDesiredCamera(player, {
    posX: 0, posY: 0, posZ: 0, lookX: 0, lookY: 0, lookZ: 0, vehicleLift: 0.0,
  });
  const sOff = ON_FOOT_CAM_CONFIG.shoulderOffset;
  const sightX = player.x - Math.cos(player.camYaw) * sOff;
  const sightZ = player.z + Math.sin(player.camYaw) * sOff;
  const clamped = clampRayAgainstScene(
    desired, player.x, player.y + 1.35, player.z, desired.posX, desired.posY, desired.posZ,
    buildingBoxes, ON_FOOT_CAM_CONFIG.wallClearance, 420, playerCar, traffic, 0, sightX, sightZ, ON_FOOT_CAM_CONFIG.minDist
  );
  desired.posX = clamped.posX;
  desired.posY = clamped.posY;
  desired.posZ = clamped.posZ;
  return desired;
}

export function updateOnFootCamera(camState, player, dt, buildingBoxes, buildingWallMaxX = 420, playerCar = null, traffic = null, police = null) {
  const stepDt = dt > 0.05 ? 0.05 : dt < 0 ? 0 : dt;
  const desired = computeOnFootDesiredCamera(player, _camScratch);
  const desiredPosX = desired.posX;
  const desiredPosY = desired.posY;
  const desiredPosZ = desired.posZ;
  const desiredLookX = desired.lookX;
  const desiredLookY = desired.lookY;
  const desiredLookZ = desired.lookZ;
  const posAlpha = 1 - Math.exp(-ON_FOOT_CAM_CONFIG.posLambda * stepDt);
  const lookAlpha = 1 - Math.exp(-ON_FOOT_CAM_CONFIG.lookLambda * stepDt);
  const nextX = camState.posX + (desiredPosX - camState.posX) * posAlpha;
  const nextY = camState.posY + (desiredPosY - camState.posY) * posAlpha;
  const nextZ = camState.posZ + (desiredPosZ - camState.posZ) * posAlpha;
  const sOff = ON_FOOT_CAM_CONFIG.shoulderOffset;
  const sightX = player.x - Math.cos(player.camYaw) * sOff;
  const sightZ = player.z + Math.sin(player.camYaw) * sOff;
  const clamped = clampRayAgainstScene(
    camState, player.x, player.y + 1.35, player.z, nextX, nextY, nextZ,
    buildingBoxes, ON_FOOT_CAM_CONFIG.wallClearance, buildingWallMaxX, playerCar, traffic, stepDt, sightX, sightZ, ON_FOOT_CAM_CONFIG.minDist, police
  );
  camState.posX = clamped.posX;
  camState.posY = clamped.posY;
  camState.posZ = clamped.posZ;
  camState.lookX += (desiredLookX - camState.lookX) * lookAlpha;
  camState.lookY += (desiredLookY - camState.lookY) * lookAlpha;
  camState.lookZ += (desiredLookZ - camState.lookZ) * lookAlpha;
}

export function computeCharacterScreenFraction(camState, player, fovDeg = 60, aspect = 844 / 390) {
  const fx = camState.lookX - camState.posX;
  const fy = camState.lookY - camState.posY;
  const fz = camState.lookZ - camState.posZ;
  const fLen = Math.hypot(fx, fy, fz);
  if (fLen < 1e-4) return 1;
  const dx = player.x - camState.posX;
  const dy = (player.y + 0.9) - camState.posY;
  const dz = player.z - camState.posZ;
  const depth = (dx * fx + dy * fy + dz * fz) / fLen;
  if (depth <= 0.3) return 1;
  const halfH = depth * Math.tan((fovDeg * Math.PI) / 360);
  const halfW = halfH * aspect;
  const charH = 1.77 / (2 * halfH);
  const charW = 0.68 / (2 * halfW);
  return Math.min(1, charH * charW);
}

export function blendCameraToTarget(
  camState, player, targetX, targetY, targetZ, lookX, lookY, lookZ, alpha,
  buildingBoxes, pivotX, pivotY, pivotZ, blockingCar = null, traffic = null, ownCar = null
) {
  const nextX = player.camFromPosX + (targetX - player.camFromPosX) * alpha;
  const nextY = player.camFromPosY + (targetY - player.camFromPosY) * alpha;
  const nextZ = player.camFromPosZ + (targetZ - player.camFromPosZ) * alpha;

  const clamped = clampRayAgainstScene(
    camState, pivotX, pivotY, pivotZ, nextX, nextY, nextZ,
    buildingBoxes, ON_FOOT_CAM_CONFIG.wallClearance, 420, blockingCar, traffic, 1 / 60,
    undefined, undefined, blockingCar ? ON_FOOT_CAM_CONFIG.minDist : CAMERA_CONFIG.minDist, null, ownCar || blockingCar
  );

  camState.posX = clamped.posX;
  camState.posY = clamped.posY;
  camState.posZ = clamped.posZ;
  camState.lookX = player.camFromLookX + (lookX - player.camFromLookX) * alpha;
  camState.lookY = player.camFromLookY + (lookY - player.camFromLookY) * alpha;
  camState.lookZ = player.camFromLookZ + (lookZ - player.camFromLookZ) * alpha;
}
