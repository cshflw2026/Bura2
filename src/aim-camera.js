/**
 * Over-the-shoulder aim camera, FOV narrowing, recoil offset, aim assist smoothing,
 * and crosshair/muzzle hitscan ray construction.
 * Zero DOM, zero WebGL, zero per-frame heap allocations.
 */

import { CAMERA_CONFIG, ON_FOOT_CAM_CONFIG, clampRayAgainstScene } from './camera.js';
import { findAimAssistTarget, traceCombatShot } from './hit-detection.js';

export const AIM_CAM_CONFIG = Object.freeze({
  followDist: 2.35,
  minDist: 1.85,
  followHeight: 1.64,
  shoulderOffset: 0.72,
  lookAheadDist: 14.0,
  lookHeight: 1.54,
  aimFov: 48,
  blendLambda: 14.0,
  fovLambda: 14.0,
  assistLambda: 9.5,
  assistConeDeg: 8.0,
});

const _desiredScratch = { posX: 0, posY: 0, posZ: 0, lookX: 0, lookY: 0, lookZ: 0 };
const _rayScratch = {
  camOx: 0, camOy: 0, camOz: 0,
  camDx: 0, camDy: 0, camDz: 1,
  ox: 0, oy: 0, oz: 0,
  dx: 0, dy: 0, dz: 1,
};
const _crosshairHitScratch = {
  hitType: 'none', zone: 'none', damageMult: 0, dist: 0,
  hitX: 0, hitY: 0, hitZ: 0, targetIndex: -1, target: null,
};

function wrapAngle(a) {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Updates on-foot camera with smooth over-the-shoulder aim blend, narrower FOV,
 * recoil offset, aim assist soft lock, and full vehicle/wall clamping.
 */
export function updateOnFootCombatCamera(
  camState, player, combat, dt, buildingBoxes, buildingWallMaxX = 420,
  playerCar = null, traffic = null, police = null, pedestrians = null,
  aimAssistEnabled = true,
  hostiles = null,
  clerks = null
) {
  const stepDt = dt > 0.05 ? 0.05 : dt < 0 ? 0 : dt;
  const aiming = Boolean(combat?.aiming);
  const targetBlend = aiming ? 1.0 : 0.0;
  const prevBlend = Number.isFinite(camState.aimBlend) ? camState.aimBlend : 0.0;
  const blendAlpha = stepDt > 0 ? 1 - Math.exp(-AIM_CAM_CONFIG.blendLambda * stepDt) : 1;
  const aimBlend = prevBlend + (targetBlend - prevBlend) * blendAlpha;
  camState.aimBlend = aimBlend < 0.002 && !aiming ? 0 : aimBlend;

  const targetFov = aiming ? AIM_CAM_CONFIG.aimFov : CAMERA_CONFIG.fov;
  const prevFov = Number.isFinite(camState.fov) ? camState.fov : CAMERA_CONFIG.fov;
  const fovAlpha = stepDt > 0 ? 1 - Math.exp(-AIM_CAM_CONFIG.fovLambda * stepDt) : 1;
  camState.fov = prevFov + (targetFov - prevFov) * fovAlpha;

  const effYaw = player.camYaw + (combat?.recoilYawOffset || 0);
  const effPitch = Math.max(-0.34, Math.min(0.58, player.camPitch - (combat?.recoilPitchOffset || 0)));

  // Soft aim assist while aiming (only with unobstructed LoS, within 8 deg and weapon range)
  if (aiming && aimAssistEnabled && stepDt > 0 && combat) {
    const sinY = Math.sin(effYaw);
    const cosY = Math.cos(effYaw);
    const cosP = Math.cos(effPitch);
    const sinP = Math.sin(effPitch);
    const dirX = sinY * cosP;
    const dirY = -sinP;
    const dirZ = cosY * cosP;
    const weaponRange = combat.equippedId === 'smg' ? 45 : 60;
    const assist = findAimAssistTarget(
      camState.posX, camState.posY, camState.posZ,
      dirX, dirY, dirZ, weaponRange,
      pedestrians, police, buildingBoxes, AIM_CAM_CONFIG.assistConeDeg, undefined, hostiles, clerks
    );
    if (assist.found) {
      const tx = assist.aimX - camState.posX;
      const ty = assist.aimY - camState.posY;
      const tz = assist.aimZ - camState.posZ;
      const hDist = Math.hypot(tx, tz);
      if (hDist > 0.25) {
        const targetYaw = Math.atan2(tx, tz);
        const targetPitch = Math.max(-0.28, Math.min(0.52, -Math.atan2(ty, hDist)));
        const snapAlpha = 1 - Math.exp(-AIM_CAM_CONFIG.assistLambda * stepDt);
        player.camYaw = wrapAngle(player.camYaw + wrapAngle(targetYaw - player.camYaw) * snapAlpha);
        player.camPitch += (targetPitch - player.camPitch) * snapAlpha;
      }
    }
  }

  const yaw = player.camYaw + (combat?.recoilYawOffset || 0);
  const pitch = Math.max(-0.34, Math.min(0.58, player.camPitch - (combat?.recoilPitchOffset || 0)));
  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);
  const rightX = -cosY;
  const rightZ = sinY;
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);

  const followDist = lerp(ON_FOOT_CAM_CONFIG.followDist, AIM_CAM_CONFIG.followDist, camState.aimBlend);
  const followHeight = lerp(ON_FOOT_CAM_CONFIG.followHeight, AIM_CAM_CONFIG.followHeight, camState.aimBlend);
  const shoulderOffset = lerp(ON_FOOT_CAM_CONFIG.shoulderOffset, AIM_CAM_CONFIG.shoulderOffset, camState.aimBlend);
  const lookAheadDist = lerp(ON_FOOT_CAM_CONFIG.lookAheadDist, AIM_CAM_CONFIG.lookAheadDist, camState.aimBlend);
  const lookHeight = lerp(ON_FOOT_CAM_CONFIG.lookHeight, AIM_CAM_CONFIG.lookHeight, camState.aimBlend);
  const minDist = lerp(ON_FOOT_CAM_CONFIG.minDist, AIM_CAM_CONFIG.minDist, camState.aimBlend);

  const horizDist = followDist * cosP;
  const vertOffset = followHeight + followDist * sinP * 0.55;

  _desiredScratch.posX = player.x + rightX * shoulderOffset - sinY * horizDist;
  _desiredScratch.posY = Math.max(ON_FOOT_CAM_CONFIG.minHeight, player.y + vertOffset);
  _desiredScratch.posZ = player.z + rightZ * shoulderOffset - cosY * horizDist;

  _desiredScratch.lookX = player.x + rightX * shoulderOffset + sinY * lookAheadDist * cosP;
  _desiredScratch.lookY = player.y + lookHeight - sinP * lookAheadDist * 0.45;
  _desiredScratch.lookZ = player.z + rightZ * shoulderOffset + cosY * lookAheadDist * cosP;

  const posLambda = lerp(ON_FOOT_CAM_CONFIG.posLambda, 20.0, camState.aimBlend);
  const lookLambda = lerp(ON_FOOT_CAM_CONFIG.lookLambda, 22.0, camState.aimBlend);
  const posAlpha = 1 - Math.exp(-posLambda * stepDt);
  const lookAlpha = 1 - Math.exp(-lookLambda * stepDt);

  const nextX = camState.posX + (_desiredScratch.posX - camState.posX) * posAlpha;
  const nextY = camState.posY + (_desiredScratch.posY - camState.posY) * posAlpha;
  const nextZ = camState.posZ + (_desiredScratch.posZ - camState.posZ) * posAlpha;

  const sightX = player.x + rightX * shoulderOffset;
  const sightZ = player.z + rightZ * shoulderOffset;
  const clamped = clampRayAgainstScene(
    camState, player.x, player.y + 1.35, player.z, nextX, nextY, nextZ,
    buildingBoxes, ON_FOOT_CAM_CONFIG.wallClearance, buildingWallMaxX,
    playerCar, traffic, stepDt, sightX, sightZ, minDist, police
  );

  camState.posX = clamped.posX;
  camState.posY = clamped.posY;
  camState.posZ = clamped.posZ;
  camState.lookX += (_desiredScratch.lookX - camState.lookX) * lookAlpha;
  camState.lookY += (_desiredScratch.lookY - camState.lookY) * lookAlpha;
  camState.lookZ += (_desiredScratch.lookZ - camState.lookZ) * lookAlpha;
}

/**
 * Computes player muzzle origin and spread-perturbed ray toward the crosshair aim point.
 * Zero per-frame heap allocations.
 */
export function buildPlayerShotRay(player, camState, weaponRange, spreadDeg, rng, buildingBoxes, pedestrians, police, out = _rayScratch, hostiles = null, clerks = null) {
  const fdx = camState.lookX - camState.posX;
  const fdy = camState.lookY - camState.posY;
  const fdz = camState.lookZ - camState.posZ;
  const fLen = Math.hypot(fdx, fdy, fdz) || 1;
  const ndx = fdx / fLen;
  const ndy = fdy / fLen;
  const ndz = fdz / fLen;

  // Start crosshair probe slightly ahead of camera/player plane so camera never blocks on player body
  const camToPlayer = Math.max(0.8, (player.x - camState.posX) * ndx + (player.z - camState.posZ) * ndz + 0.5);
  const probeOx = camState.posX + ndx * camToPlayer;
  const probeOy = camState.posY + ndy * camToPlayer;
  const probeOz = camState.posZ + ndz * camToPlayer;

  const probeHit = traceCombatShot(
    probeOx, probeOy, probeOz, ndx, ndy, ndz,
    weaponRange, buildingBoxes, pedestrians, police, null, _crosshairHitScratch, hostiles, clerks
  );

  const sinH = Math.sin(player.heading);
  const cosH = Math.cos(player.heading);
  const rightX = -cosH;
  const rightZ = sinH;

  out.ox = player.x + sinH * 0.42 + rightX * 0.18;
  out.oy = (Number.isFinite(player.y) ? player.y : 0.12) + 1.36;
  out.oz = player.z + cosH * 0.42 + rightZ * 0.18;

  let tx = probeHit.hitType !== 'none' ? probeHit.hitX : (probeOx + ndx * weaponRange);
  let ty = probeHit.hitType !== 'none' ? probeHit.hitY : (probeOy + ndy * weaponRange);
  let tz = probeHit.hitType !== 'none' ? probeHit.hitZ : (probeOz + ndz * weaponRange);

  let ax = tx - out.ox;
  let ay = ty - out.oy;
  let az = tz - out.oz;
  const aLen = Math.hypot(ax, ay, az);
  if (aLen < 0.25) {
    ax = ndx;
    ay = ndy;
    az = ndz;
  } else {
    ax /= aLen;
    ay /= aLen;
    az /= aLen;
  }

  // Apply angular spread around shot direction
  const spreadRad = (spreadDeg * Math.PI) / 180;
  const r1 = rng ? rng.next() * 2 - 1 : 0;
  const r2 = rng ? rng.next() * 2 - 1 : 0;
  const yawJ = r1 * spreadRad * 0.72;
  const pitchJ = r2 * spreadRad * 0.72;

  const sx = ax - az * yawJ;
  const sy = ay + pitchJ;
  const sz = az + ax * yawJ;
  const sLen = Math.hypot(sx, sy, sz) || 1;
  out.dx = sx / sLen;
  out.dy = sy / sLen;
  out.dz = sz / sLen;
  return out;
}
