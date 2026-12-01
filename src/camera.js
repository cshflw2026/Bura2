/**
 * Chase camera controller with exponential damping and AABB ray collision clamping.
 * Keeps car in lower third, horizon ~40% from top, and prevents clipping through buildings.
 * Zero per-frame allocations.
 */

export const CAMERA_CONFIG = {
  fov: 60,
  near: 0.25,
  far: 420,
  followDist: 6.0,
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
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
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
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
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
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return 1.0;
  }

  return tMin >= 0.0 && tMin <= 1.0 ? tMin : 1.0;
}

export const ON_FOOT_CAM_CONFIG = {
  followDist: 3.5,
  followHeight: 1.6,
  shoulderOffset: 1.55,
  lookAheadDist: 1.8,
  lookHeight: 1.56,
  posLambda: 12.0,
  lookLambda: 14.0,
  wallClearance: 0.45,
  minHeight: 0.72,
};

const _camScratch = {
  posX: 0,
  posY: 0,
  posZ: 0,
  lookX: 0,
  lookY: 0,
  lookZ: 0,
};

function clampRayAgainstBoxes(pivotX, pivotY, pivotZ, nextX, nextY, nextZ, buildingBoxes, wallClearance, buildingWallMaxX) {
  const rayDx = nextX - pivotX;
  const rayDy = nextY - pivotY;
  const rayDz = nextZ - pivotZ;
  const rayLen = Math.sqrt(rayDx * rayDx + rayDy * rayDy + rayDz * rayDz);

  if (rayLen > 0.01 && buildingBoxes && buildingBoxes.length > 0) {
    let bestT = 1.0;
    for (let i = 0; i < buildingBoxes.length; i++) {
      const hitT = intersectSegmentAABB(
        pivotX,
        pivotY,
        pivotZ,
        rayDx,
        rayDy,
        rayDz,
        buildingBoxes[i]
      );
      if (hitT < bestT) bestT = hitT;
    }
    if (bestT < 1.0) {
      const marginT = Math.max(0.18, bestT - wallClearance / rayLen);
      nextX = pivotX + rayDx * marginT;
      nextY = pivotY + rayDy * marginT;
      nextZ = pivotZ + rayDz * marginT;
    }
  }

  if (nextX > buildingWallMaxX) {
    nextX = buildingWallMaxX;
  }
  if (nextY < CAMERA_CONFIG.minHeight) {
    nextY = CAMERA_CONFIG.minHeight;
  }
  _camScratch.posX = nextX;
  _camScratch.posY = nextY;
  _camScratch.posZ = nextZ;
  return _camScratch;
}

/**
 * Update chase camera state smoothly and clamp against building AABBs.
 * @param {object} camState
 * @param {object} car
 * @param {number} dt
 * @param {Array<{minX:number, maxX:number, minY:number, maxY:number, minZ:number, maxZ:number}>} buildingBoxes
 * @param {number} buildingWallMaxX hard safety plane before building facades
 */
export function updateChaseCamera(camState, car, dt, buildingBoxes, buildingWallMaxX = 8.1) {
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

  const clamped = clampRayAgainstBoxes(
    car.x,
    car.y + 1.3,
    car.z,
    nextX,
    nextY,
    nextZ,
    buildingBoxes,
    CAMERA_CONFIG.wallClearance,
    buildingWallMaxX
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

export function createOnFootCameraState(player, buildingBoxes) {
  const desired = computeOnFootDesiredCamera(player, {
    posX: 0,
    posY: 0,
    posZ: 0,
    lookX: 0,
    lookY: 0,
    lookZ: 0,
  });
  if (buildingBoxes && buildingBoxes.length > 0) {
    const clamped = clampRayAgainstBoxes(
      player.x,
      player.y + 1.35,
      player.z,
      desired.posX,
      desired.posY,
      desired.posZ,
      buildingBoxes,
      ON_FOOT_CAM_CONFIG.wallClearance,
      8.1
    );
    desired.posX = clamped.posX;
    desired.posY = clamped.posY;
    desired.posZ = clamped.posZ;
  }
  return desired;
}

export function updateOnFootCamera(camState, player, dt, buildingBoxes, buildingWallMaxX = 8.1) {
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

  const clamped = clampRayAgainstBoxes(
    player.x,
    player.y + 1.35,
    player.z,
    nextX,
    nextY,
    nextZ,
    buildingBoxes,
    ON_FOOT_CAM_CONFIG.wallClearance,
    buildingWallMaxX
  );

  camState.posX = clamped.posX;
  camState.posY = clamped.posY;
  camState.posZ = clamped.posZ;

  camState.lookX += (desiredLookX - camState.lookX) * lookAlpha;
  camState.lookY += (desiredLookY - camState.lookY) * lookAlpha;
  camState.lookZ += (desiredLookZ - camState.lookZ) * lookAlpha;
}

export function blendCameraToTarget(camState, player, targetX, targetY, targetZ, lookX, lookY, lookZ, alpha, buildingBoxes, pivotX, pivotY, pivotZ) {
  const nextX = player.camFromPosX + (targetX - player.camFromPosX) * alpha;
  const nextY = player.camFromPosY + (targetY - player.camFromPosY) * alpha;
  const nextZ = player.camFromPosZ + (targetZ - player.camFromPosZ) * alpha;

  const clamped = clampRayAgainstBoxes(
    pivotX,
    pivotY,
    pivotZ,
    nextX,
    nextY,
    nextZ,
    buildingBoxes,
    ON_FOOT_CAM_CONFIG.wallClearance,
    8.1
  );

  camState.posX = clamped.posX;
  camState.posY = clamped.posY;
  camState.posZ = clamped.posZ;
  camState.lookX = player.camFromLookX + (lookX - player.camFromLookX) * alpha;
  camState.lookY = player.camFromLookY + (lookY - player.camFromLookY) * alpha;
  camState.lookZ = player.camFromLookZ + (lookZ - player.camFromLookZ) * alpha;
}

