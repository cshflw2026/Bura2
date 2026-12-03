/**
 * Pure ragdoll trigger coordinators for lethal shots, car hits >= 15 km/h, and player wasted.
 * Zero DOM, zero WebGL, zero Math.random(), zero per-frame allocations.
 */

import { RAGDOLL_PARTICLES } from './ragdoll-skeleton.js';
import { spawnRagdollFromTransform } from './ragdoll-pool.js';

export const CAR_RAGDOLL_SPEED_MS = 15 / 3.6;

export function spawnShotRagdoll({
  ragdollPool,
  world = null,
  kind,
  target,
  hitZone = 'body',
  weaponId = 'pistol',
  rayDx = 0,
  rayDy = 0,
  rayDz = 1,
  qualityTier = 'high',
}) {
  if (!ragdollPool || !target) return null;
  target.ragdollActive = true;
  const isHead = hitZone === 'head';
  const baseImp = weaponId === 'smg'
    ? (isHead ? 5.6 : 4.0)
    : (isHead ? 9.2 : 6.6);
  const impX = rayDx * baseImp;
  const impZ = rayDz * baseImp;
  const impY = Math.max(0.85, rayDy * baseImp + (isHead ? 1.85 : 0.95));

  const body = spawnRagdollFromTransform(ragdollPool, {
    kind,
    variant: target.variant || 0,
    sourceSlot: target.id ?? -1,
    x: target.x,
    y: target.y,
    z: target.z,
    heading: target.heading || 0,
    hitParticle: isHead ? RAGDOLL_PARTICLES.HEAD : RAGDOLL_PARTICLES.CHEST,
    impX,
    impY,
    impZ,
    qualityTier,
  });

  if (body && world?.captureRagdollStartPose) {
    world.captureRagdollStartPose(body, kind, target.id ?? -1);
  }
  return body;
}

export function spawnCarHitRagdoll({
  ragdollPool,
  world = null,
  kind,
  target,
  veh,
  qualityTier = 'high',
}) {
  if (!ragdollPool || !target || !veh) return null;
  const spd = veh.speed || 0;
  const sinH = Math.sin(veh.heading || 0);
  const cosH = Math.cos(veh.heading || 0);
  const carVx = sinH * spd;
  const carVz = cosH * spd;

  target.state = 'DOWNED';
  target.hp = 0;
  target.downedTimer = 6.0;
  target.opacity = 1;
  target.speed = 0;
  target.flinchLean = 0;
  target.hitCooldown = 0;
  target.ragdollActive = true;
  if ('animSpeed' in target) target.animSpeed = 0;
  if ('armRaiseT' in target) target.armRaiseT = 0;

  const impY = Math.min(4.8, 1.8 + Math.abs(spd) * 0.16);
  const body = spawnRagdollFromTransform(ragdollPool, {
    kind,
    variant: target.variant || 0,
    sourceSlot: target.id ?? -1,
    x: target.x,
    y: target.y,
    z: target.z,
    heading: target.heading || 0,
    hitParticle: RAGDOLL_PARTICLES.CHEST,
    impX: carVx * 0.6,
    impY,
    impZ: carVz * 0.6,
    qualityTier,
  });

  if (body && world?.captureRagdollStartPose) {
    world.captureRagdollStartPose(body, kind, target.id ?? -1);
  }
  const groundY = Number.isFinite(target.y) ? target.y : 0.12;
  if (world?.bloodFx?.getMode?.() === 'off') {
    world.combatFx?.spawnImpactDust?.(target.x, groundY + 0.85, target.z, 0.42);
  } else {
    world?.spawnBloodHit?.(target.x, groundY + 0.9, target.z, groundY, sinH, cosH, Math.min(1.5, Math.abs(spd) * 0.09));
  }
  return body;
}

export function triggerPlayerWastedRagdoll({
  ragdollPool,
  world = null,
  player,
  combat,
  hitFromX = null,
  hitFromZ = null,
  qualityTier = 'high',
}) {
  if (!ragdollPool || !combat?.wasted || !player || player.ragdollActive) return null;
  if (!player.visible || player.mode !== 'ON_FOOT') return null;
  player.ragdollActive = true;

  let dx = -Math.sin(player.heading || 0);
  let dz = -Math.cos(player.heading || 0);
  if (Number.isFinite(hitFromX) && Number.isFinite(hitFromZ)) {
    const ax = player.x - hitFromX;
    const az = player.z - hitFromZ;
    const len = Math.hypot(ax, az);
    if (len > 0.05) {
      dx = ax / len;
      dz = az / len;
    }
  }

  const body = spawnRagdollFromTransform(ragdollPool, {
    kind: 'player',
    variant: 0,
    sourceSlot: 0,
    x: player.x,
    y: player.y,
    z: player.z,
    heading: player.heading || 0,
    hitParticle: RAGDOLL_PARTICLES.CHEST,
    impX: dx * 4.2,
    impY: 1.4,
    impZ: dz * 4.2,
    maxLifetimeSec: 2.4,
    fadeOutSec: 0,
    qualityTier,
  });

  if (body && world?.captureRagdollStartPose) {
    world.captureRagdollStartPose(body, 'player', 0);
  }
  return body;
}
