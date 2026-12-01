/**
 * Pure agent-to-player and vehicle-to-pedestrian interaction resolvers.
 * Zero DOM, zero WebGL, zero per-frame heap allocations.
 */

import { WORLD_BOUNDS } from './physics.js';
import { PLAYER_COLLISION_BOUNDS } from './player-collision.js';
import { PED_CONFIG, triggerPedestrianFlinch } from './pedestrians.js';

const CAR_OFFSETS = [-1.15, 0, 1.15];

function pushActorFromTrafficCar(actor, c, actorRadius, clampWorld) {
  const rSum = actorRadius + 0.96;
  const rSumSq = rSum * rSum;
  let hit = false;

  for (let k = 0; k < 3; k++) {
    const cz = c.z + CAR_OFFSETS[k];
    const dx = actor.x - c.x;
    const dz = actor.z - cz;
    const dSq = dx * dx + dz * dz;
    if (dSq < rSumSq) {
      hit = true;
      actor.colliding = true;
      if (dSq > 1e-6) {
        const d = Math.sqrt(dSq);
        const push = rSum - d;
        actor.x += (dx / d) * push;
        actor.z += (dz / d) * push;
      } else {
        actor.x += actor.x >= c.x ? rSum : -rSum;
      }
    }
  }

  if (hit && clampWorld) {
    if (actor.x < PLAYER_COLLISION_BOUNDS.seaWallMinX) actor.x = PLAYER_COLLISION_BOUNDS.seaWallMinX;
    if (actor.x > PLAYER_COLLISION_BOUNDS.townMaxX) actor.x = PLAYER_COLLISION_BOUNDS.townMaxX;
    if (actor.z < PLAYER_COLLISION_BOUNDS.streetMinZ) actor.z = PLAYER_COLLISION_BOUNDS.streetMinZ;
    if (actor.z > PLAYER_COLLISION_BOUNDS.streetMaxZ) actor.z = PLAYER_COLLISION_BOUNDS.streetMaxZ;
  }
  return hit;
}

/**
 * Simple bump response between player car and active ambient traffic.
 */
export function resolvePlayerCarVsTraffic(playerCar, traffic) {
  if (!playerCar || !traffic || !traffic.pool) return false;
  let anyBump = false;
  const sinH = Math.sin(playerCar.heading);
  const cosH = Math.cos(playerCar.heading);
  const minD = 1.92;
  const minDSq = minD * minD;

  for (let i = 0; i < traffic.pool.length; i++) {
    const c = traffic.pool[i];
    if (!c.active) continue;
    if (Math.abs(playerCar.x - c.x) > 3.6 || Math.abs(playerCar.z - c.z) > 4.6) continue;

    let hit = false;
    for (let a = 0; a < 3; a++) {
      const px = playerCar.x + sinH * CAR_OFFSETS[a];
      const pz = playerCar.z + cosH * CAR_OFFSETS[a];
      for (let b = 0; b < 3; b++) {
        const cz = c.z + CAR_OFFSETS[b];
        const dx = px - c.x;
        const dz = pz - cz;
        const dSq = dx * dx + dz * dz;
        if (dSq < minDSq) {
          hit = true;
          const d = dSq > 1e-6 ? Math.sqrt(dSq) : 0.01;
          const push = minD - d;
          const nx = dSq > 1e-6 ? dx / d : (playerCar.x >= c.x ? 1 : -1);
          const nz = dSq > 1e-6 ? dz / d : 0;
          playerCar.x += nx * push * 0.78;
          playerCar.z += nz * push * 0.78;
          c.z -= nz * push * 0.22;
        }
      }
    }

    if (hit) {
      anyBump = true;
      if (playerCar.x < WORLD_BOUNDS.roadMinX) playerCar.x = WORLD_BOUNDS.roadMinX;
      if (playerCar.x > WORLD_BOUNDS.roadMaxX) playerCar.x = WORLD_BOUNDS.roadMaxX;
      if (playerCar.z < WORLD_BOUNDS.minZ) playerCar.z = WORLD_BOUNDS.minZ;
      if (playerCar.z > WORLD_BOUNDS.maxZ) playerCar.z = WORLD_BOUNDS.maxZ;
      playerCar.speed *= 0.35;
      playerCar.colliding = true;
      c.speed = 0;
      c.braking = true;
      c.bumpTimer = 1.2;
    }
  }
  return anyBump;
}

/**
 * Vehicle-to-pedestrian touch detection: sharply slows car and triggers recoverable stumble/flinch.
 */
export function resolveCarsVsPedestrians(playerCar, traffic, pedestrians) {
  if (!pedestrians || !pedestrians.pool) return 0;
  let flinches = 0;
  const minD = 0.96 + PED_CONFIG.radius;
  const minDSq = minD * minD;
  const pSin = playerCar ? Math.sin(playerCar.heading) : 0;
  const pCos = playerCar ? Math.cos(playerCar.heading) : 1;

  for (let i = 0; i < pedestrians.pool.length; i++) {
    const p = pedestrians.pool[i];
    if (!p.active) continue;

    if (playerCar && Math.abs(playerCar.x - p.x) < 3.4 && Math.abs(playerCar.z - p.z) < 3.4) {
      let touched = false;
      for (let a = 0; a < 3; a++) {
        const cx = playerCar.x + pSin * CAR_OFFSETS[a];
        const cz = playerCar.z + pCos * CAR_OFFSETS[a];
        const dx = p.x - cx;
        const dz = p.z - cz;
        const dSq = dx * dx + dz * dz;
        if (dSq < minDSq) {
          touched = true;
          const d = dSq > 1e-6 ? Math.sqrt(dSq) : 0.01;
          const push = minD - d + 0.05;
          p.x += (dx / d) * push;
          p.z += (dz / d) * push;
        }
      }
      if (touched && Math.abs(playerCar.speed) > 0.45) {
        playerCar.speed *= 0.25;
        playerCar.colliding = true;
        if (triggerPedestrianFlinch(p, playerCar.x, playerCar.z)) flinches += 1;
      }
    }

    if (traffic && traffic.pool) {
      for (let t = 0; t < traffic.pool.length; t++) {
        const c = traffic.pool[t];
        if (!c.active) continue;
        if (Math.abs(c.x - p.x) > 2.0 || Math.abs(c.z - p.z) > 3.2) continue;

        let touched = false;
        for (let b = 0; b < 3; b++) {
          const cz = c.z + CAR_OFFSETS[b];
          const dx = p.x - c.x;
          const dz = p.z - cz;
          const dSq = dx * dx + dz * dz;
          if (dSq < minDSq) {
            touched = true;
            const d = dSq > 1e-6 ? Math.sqrt(dSq) : 0.01;
            const push = minD - d + 0.05;
            p.x += (dx / d) * push;
            p.z += (dz / d) * push;
          }
        }
        if (touched && Math.abs(c.speed) > 0.45) {
          c.speed *= 0.2;
          c.braking = true;
          c.bumpTimer = 0.9;
          if (triggerPedestrianFlinch(p, c.x, c.z)) flinches += 1;
        }
      }
    }
  }
  return flinches;
}

/**
 * Push on-foot player cleanly out of ambient traffic cars and pedestrians.
 */
export function resolvePlayerVsAgents(player, traffic, pedestrians) {
  if (!player || !player.visible) return;
  const r = PLAYER_COLLISION_BOUNDS.radius;

  if (traffic && traffic.pool) {
    for (let i = 0; i < traffic.pool.length; i++) {
      const c = traffic.pool[i];
      if (!c.active) continue;
      if (Math.abs(player.x - c.x) > 2.2 || Math.abs(player.z - c.z) > 3.4) continue;
      if (pushActorFromTrafficCar(player, c, r, true)) {
        c.speed = Math.min(c.speed, 1.0);
        c.braking = true;
        c.bumpTimer = Math.max(c.bumpTimer, 0.5);
      }
    }
  }

  if (pedestrians && pedestrians.pool) {
    const minD = r + PED_CONFIG.radius;
    const minDSq = minD * minD;
    for (let i = 0; i < pedestrians.pool.length; i++) {
      const p = pedestrians.pool[i];
      if (!p.active) continue;
      const dx = player.x - p.x;
      const dz = player.z - p.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < minDSq && dSq > 1e-6) {
        const d = Math.sqrt(dSq);
        const push = (minD - d) * 0.5;
        player.x += (dx / d) * push;
        player.z += (dz / d) * push;
        p.x -= (dx / d) * push;
        p.z -= (dz / d) * push;
      }
    }
  }
}
