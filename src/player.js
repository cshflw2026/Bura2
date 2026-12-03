/**
 * Pure on-foot character movement and car enter/exit state machine.
 * Zero DOM, zero WebGL, zero per-frame heap allocations.
 */

import {
  PLAYER_COLLISION_BOUNDS,
  getGroundHeightAt,
  computeDoorPositions,
  isSpotFree,
  resolvePlayerCollisions,
  findValidExitSpot,
} from './player-collision.js';

export {
  getGroundHeightAt,
  computeDoorPositions,
  isSpotFree,
  resolvePlayerCollisions,
  findValidExitSpot,
};

export const PLAYER_MODES = {
  ON_FOOT: 'ON_FOOT',
  ENTERING: 'ENTERING',
  DRIVING: 'DRIVING',
  EXITING: 'EXITING',
};

export const PLAYER_CONFIG = {
  walkSpeed: 3.6,
  runSpeed: 6.8,
  accel: 24.0,
  decel: 20.0,
  turnRate: 12.0,
  radius: PLAYER_COLLISION_BOUNDS.radius,
  enterRadius: 2.5,
  transitionDuration: 0.6,
  maxExitSpeedMs: 1.2,
  seaWallMinX: PLAYER_COLLISION_BOUNDS.seaWallMinX,
  townMaxX: PLAYER_COLLISION_BOUNDS.townMaxX,
  streetMinZ: PLAYER_COLLISION_BOUNDS.streetMinZ,
  streetMaxZ: PLAYER_COLLISION_BOUNDS.streetMaxZ,
};

export const PLAYER_START = {
  x: -5.15,
  y: 0.12,
  z: 87.3,
  heading: Math.PI - 0.25,
};

const _doorScratch = {
  driverX: 0,
  driverZ: 0,
  passengerX: 0,
  passengerZ: 0,
  closestX: 0,
  closestZ: 0,
  distToDriver: 0,
  distToPassenger: 0,
  minDist: 0,
};

const _exitScratch = { x: 0, y: 0, z: 0, heading: 0, valid: false };

function wrapAngle(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function smoothstep01(t) {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

export function createPlayerState() {
  return {
    mode: PLAYER_MODES.ON_FOOT,
    visible: true,
    x: PLAYER_START.x,
    y: PLAYER_START.y,
    z: PLAYER_START.z,
    heading: PLAYER_START.heading,
    speed: 0,
    animSpeed: 0,
    camYaw: PLAYER_START.heading,
    camPitch: 0.14,
    colliding: false,
    transTime: 0,
    transStartX: PLAYER_START.x,
    transStartY: PLAYER_START.y,
    transStartZ: PLAYER_START.z,
    transEndX: PLAYER_START.x,
    transEndY: PLAYER_START.y,
    transEndZ: PLAYER_START.z,
    transStartHeading: PLAYER_START.heading,
    transEndHeading: PLAYER_START.heading,
    ragdollActive: false,
    camFromPosX: 0,
    camFromPosY: 0,
    camFromPosZ: 0,
    camFromLookX: 0,
    camFromLookY: 0,
    camFromLookZ: 0,
  };
}

export function resetPlayerState(player) {
  player.mode = PLAYER_MODES.ON_FOOT;
  player.visible = true;
  player.x = PLAYER_START.x;
  player.y = PLAYER_START.y;
  player.z = PLAYER_START.z;
  player.heading = PLAYER_START.heading;
  player.ragdollActive = false;
  player.speed = 0;
  player.animSpeed = 0;
  player.camYaw = PLAYER_START.heading;
  player.camPitch = 0.14;
  player.colliding = false;
  player.transTime = 0;
}

export function canEnterCar(player, car) {
  if (player.mode !== PLAYER_MODES.ON_FOOT) return false;
  if (Math.abs(car.speed) > PLAYER_CONFIG.maxExitSpeedMs) return false;
  const doors = computeDoorPositions(car, player, _doorScratch);
  return doors.minDist <= PLAYER_CONFIG.enterRadius;
}

export function canExitCar(player, car) {
  if (player.mode !== PLAYER_MODES.DRIVING) return false;
  return Math.abs(car.speed) <= PLAYER_CONFIG.maxExitSpeedMs;
}

function captureCameraFrom(player, camState) {
  if (!camState) return;
  player.camFromPosX = camState.posX;
  player.camFromPosY = camState.posY;
  player.camFromPosZ = camState.posZ;
  player.camFromLookX = camState.lookX;
  player.camFromLookY = camState.lookY;
  player.camFromLookZ = camState.lookZ;
}

export function startEnterCar(player, car, camState) {
  if (!canEnterCar(player, car)) return false;
  const doors = computeDoorPositions(car, player, _doorScratch);
  player.mode = PLAYER_MODES.ENTERING;
  player.visible = true;
  player.transTime = 0;
  player.transStartX = player.x;
  player.transStartY = player.y;
  player.transStartZ = player.z;
  player.transEndX = doors.driverX;
  player.transEndY = getGroundHeightAt(doors.driverX, doors.driverZ) ?? 0.0;
  player.transEndZ = doors.driverZ;
  player.transStartHeading = player.heading;
  player.transEndHeading = Math.atan2(car.x - player.x, car.z - player.z);
  player.speed = PLAYER_CONFIG.walkSpeed;
  captureCameraFrom(player, camState);
  return true;
}

export function startExitCar(player, car, camState, worldColliders, traffic = null, police = null, extraCar = null) {
  if (!canExitCar(player, car)) return false;
  car.speed = 0;
  car.braking = false;
  car.reversing = false;

  const doors = computeDoorPositions(car, player, _doorScratch);
  const spot = findValidExitSpot(car, worldColliders, _exitScratch, traffic, police, extraCar);

  player.mode = PLAYER_MODES.EXITING;
  player.visible = true;
  player.transTime = 0;
  player.transStartX = doors.driverX;
  player.transStartY = getGroundHeightAt(doors.driverX, doors.driverZ) ?? 0.0;
  player.transStartZ = doors.driverZ;
  player.transEndX = spot.x;
  player.transEndY = spot.y;
  player.transEndZ = spot.z;
  player.x = doors.driverX;
  player.y = player.transStartY;
  player.z = doors.driverZ;
  player.heading = spot.heading;
  player.transStartHeading = spot.heading;
  player.transEndHeading = spot.heading;
  player.camYaw = car.heading;
  player.camPitch = 0.14;
  player.speed = 2.4;
  captureCameraFrom(player, camState);
  return true;
}

export function stepPlayerOnFoot(player, input, dt, car, worldColliders, traffic = null, police = null, extraCar = null) {
  const stepDt = dt > 0.05 ? 0.05 : dt < 0 ? 0 : dt;
  if (stepDt === 0) return;

  player.camYaw = wrapAngle(player.camYaw + (input.lookDeltaYaw || 0));
  const nextPitch = player.camPitch + (input.lookDeltaPitch || 0);
  player.camPitch = Math.max(-0.28, Math.min(0.52, nextPitch));

  let moveX = input.moveX || 0;
  let moveY = input.moveY || 0;
  const mag = Math.sqrt(moveX * moveX + moveY * moveY);
  if (mag > 1.0) {
    moveX /= mag;
    moveY /= mag;
  }

  const aiming = Boolean(input.aim);
  const inputStrength = Math.min(1.0, mag);
  const topSpeed = !aiming && input.sprint ? PLAYER_CONFIG.runSpeed : PLAYER_CONFIG.walkSpeed;
  const targetSpeed = inputStrength > 0.08 ? topSpeed * inputStrength : 0.0;

  const rate = targetSpeed > player.speed ? PLAYER_CONFIG.accel : PLAYER_CONFIG.decel;
  const alpha = 1 - Math.exp(-rate * stepDt);
  player.speed += (targetSpeed - player.speed) * alpha;
  if (player.speed < 0.03 && targetSpeed === 0) player.speed = 0;

  const sinY = Math.sin(player.camYaw);
  const cosY = Math.cos(player.camYaw);
  let moveDirX = Math.sin(player.heading);
  let moveDirZ = Math.cos(player.heading);

  if (inputStrength > 0.08) {
    const dirX = sinY * moveY - cosY * moveX;
    const dirZ = cosY * moveY + sinY * moveX;
    const dirLen = Math.hypot(dirX, dirZ) || 1;
    moveDirX = dirX / dirLen;
    moveDirZ = dirZ / dirLen;
    if (!aiming) {
      const targetHeading = Math.atan2(moveDirX, moveDirZ);
      const diff = wrapAngle(targetHeading - player.heading);
      const turnAlpha = 1 - Math.exp(-PLAYER_CONFIG.turnRate * stepDt);
      player.heading = wrapAngle(player.heading + diff * turnAlpha);
    }
  }

  if (aiming) {
    const aimDiff = wrapAngle(player.camYaw - player.heading);
    const aimTurnAlpha = 1 - Math.exp(-18.0 * stepDt);
    player.heading = wrapAngle(player.heading + aimDiff * aimTurnAlpha);
  }

  const prevX = player.x;
  const prevZ = player.z;
  if (aiming) {
    player.x += moveDirX * player.speed * stepDt;
    player.z += moveDirZ * player.speed * stepDt;
  } else {
    player.x += Math.sin(player.heading) * player.speed * stepDt;
    player.z += Math.cos(player.heading) * player.speed * stepDt;
  }

  resolvePlayerCollisions(player, car, worldColliders, traffic, police, extraCar);
  const actualSpeed = stepDt > 1e-4 ? Math.hypot(player.x - prevX, player.z - prevZ) / stepDt : 0;
  player.animSpeed = player.speed <= 0 ? 0 : Math.min(player.speed, actualSpeed);

  const groundY = getGroundHeightAt(player.x, player.z) ?? 0.12;
  const yAlpha = 1 - Math.exp(-24 * stepDt);
  player.y += (groundY - player.y) * yAlpha;
}

export function stepPlayerTransition(player, dt, car, worldColliders, traffic = null, police = null, extraCar = null) {
  const stepDt = dt > 0.05 ? 0.05 : dt < 0 ? 0 : dt;
  player.transTime += stepDt;
  const raw = Math.min(1.0, player.transTime / PLAYER_CONFIG.transitionDuration);

  if (player.mode === PLAYER_MODES.ENTERING) {
    const walkFrac = smoothstep01(raw / 0.55);
    player.x = player.transStartX + (player.transEndX - player.transStartX) * walkFrac;
    player.y = player.transStartY + (player.transEndY - player.transStartY) * walkFrac;
    player.z = player.transStartZ + (player.transEndZ - player.transStartZ) * walkFrac;
    const hDiff = wrapAngle(player.transEndHeading - player.transStartHeading);
    player.heading = wrapAngle(player.transStartHeading + hDiff * walkFrac);
    player.visible = raw < 0.58;
    player.speed = raw < 0.55 ? PLAYER_CONFIG.walkSpeed : 0;

    if (raw >= 1.0) {
      player.mode = PLAYER_MODES.DRIVING;
      player.visible = false;
      player.speed = 0;
      player.x = car.x;
      player.y = car.y;
      player.z = car.z;
    }
  } else if (player.mode === PLAYER_MODES.EXITING) {
    const moveFrac = smoothstep01(raw);
    player.x = player.transStartX + (player.transEndX - player.transStartX) * moveFrac;
    player.y = player.transStartY + (player.transEndY - player.transStartY) * moveFrac;
    player.z = player.transStartZ + (player.transEndZ - player.transStartZ) * moveFrac;
    player.visible = true;
    player.speed = raw < 0.9 ? 2.4 : 0;

    if (raw >= 1.0) {
      player.mode = PLAYER_MODES.ON_FOOT;
      player.visible = true;
      player.speed = 0;
      resolvePlayerCollisions(player, car, worldColliders, traffic, police, extraCar);
      player.y = getGroundHeightAt(player.x, player.z) ?? 0.12;
    }
  }
  player.animSpeed = player.speed;
  return smoothstep01(raw);
}
