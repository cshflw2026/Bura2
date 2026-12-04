/**
 * Pure agent-to-player, vehicle-to-vehicle, and vehicle-to-pedestrian resolvers.
 * Zero DOM, zero WebGL, zero per-frame heap allocations.
 */

import { getVehicleSpec } from './vehicles.js';
import { PLAYER_COLLISION_BOUNDS } from './player-collision.js';
import { PED_CONFIG, triggerPedestrianFlinch } from './pedestrians.js';
import { pushCircleOutOfOBB } from './vehicle-obb.js';
import { CAR_RAGDOLL_SPEED_MS } from './ragdoll-triggers.js';
import {
  createVehicleCollisionState,
  resetVehicleCollisionState,
  resolveAllVehicles,
} from './vehicle-collision.js';

export { createVehicleCollisionState, resetVehicleCollisionState, resolveAllVehicles };

const _stateByKey = new WeakMap();

function getCachedCollisionState(keyObj) {
  if (!keyObj) return null;
  let state = _stateByKey.get(keyObj);
  if (!state) {
    state = createVehicleCollisionState();
    _stateByKey.set(keyObj, state);
  }
  return state;
}

function clampActorWorld(actor, boundsMinX, boundsMaxX, boundsMinZ, boundsMaxZ) {
  if (actor.x < boundsMinX) actor.x = boundsMinX;
  else if (actor.x > boundsMaxX) actor.x = boundsMaxX;
  if (actor.z < boundsMinZ) actor.z = boundsMinZ;
  else if (actor.z > boundsMaxZ) actor.z = boundsMaxZ;
}

function pushActorFromVehicle(actor, radius, veh, handling) {
  if (Math.abs(actor.x - veh.x) > handling.halfL + 1.5 || Math.abs(actor.z - veh.z) > handling.halfL + 1.5) {
    return false;
  }
  return pushCircleOutOfOBB(actor, radius, veh.x, veh.z, veh.heading, handling.halfW, handling.halfL);
}

export function resetCrimeImpactEvents(outEvents) {
  if (!outEvents) return;
  outEvents.hitPedestrian = false;
  outEvents.victimIdx = -1;
  outEvents.pedX = 0;
  outEvents.pedZ = 0;
  outEvents.rammedTraffic = false;
  outEvents.ramX = 0;
  outEvents.ramZ = 0;
  outEvents.crashedPolice = false;
  outEvents.policeX = 0;
  outEvents.policeZ = 0;
}

export function resolvePlayerCarVsTraffic(playerCar, traffic, outEvents = null, dt = 1 / 60) {
  if (!playerCar || !traffic || !traffic.pool) return false;
  const state = getCachedCollisionState(traffic);
  return resolveAllVehicles({ state, dt, playerCar, traffic, outEvents });
}

export function resolvePlayerCarVsPolice(playerCar, police, outEvents = null, dt = 1 / 60) {
  if (!playerCar || !police || !police.cruisers) return false;
  const state = getCachedCollisionState(police);
  return resolveAllVehicles({ state, dt, playerCar, police, outEvents });
}

/**
 * Vehicle-to-pedestrian & vehicle-to-officer OBB pushout across player car, traffic, and police cruisers.
 * Moving hits >= 15 km/h with ragdoll callback trigger ragdoll knockdowns; slower hits keep flinch/stumble.
 */
export function resolveCarsVsPedestrians(playerCar, traffic, pedestrians, outEvents = null, police = null, onCarRagdollHit = null, extraCar = null, hostiles = null) {
  let flinches = 0;
  const r = PED_CONFIG.radius;
  const pSpec = playerCar ? getVehicleSpec(playerCar.vehicleId).handling : null;
  const cSpec = getVehicleSpec('starter').handling;

  if (pedestrians && pedestrians.pool) {
    for (let i = 0; i < pedestrians.pool.length; i++) {
      const p = pedestrians.pool[i];
      if (!p.active || p.state === 'DOWNED') continue;

      if (playerCar && pSpec && pushActorFromVehicle(p, r, playerCar, pSpec)) {
        const spdAbs = Math.abs(playerCar.speed);
        if (spdAbs > 0.45) {
          if (onCarRagdollHit && spdAbs >= CAR_RAGDOLL_SPEED_MS) {
            playerCar.speed *= 0.72;
            playerCar.colliding = true;
            onCarRagdollHit('ped', p, playerCar);
            flinches += 1;
            if (outEvents) {
              outEvents.hitPedestrian = true; outEvents.victimIdx = i;
              outEvents.pedX = p.x; outEvents.pedZ = p.z;
            }
          } else {
            playerCar.speed *= 0.25;
            playerCar.colliding = true;
            if (triggerPedestrianFlinch(p, playerCar.x, playerCar.z)) {
              flinches += 1;
              if (outEvents) {
                outEvents.hitPedestrian = true; outEvents.victimIdx = i;
                outEvents.pedX = p.x; outEvents.pedZ = p.z;
              }
            }
          }
        }
      }

      if (traffic && traffic.pool && p.state !== 'DOWNED') {
        for (let t = 0; t < traffic.pool.length; t++) {
          const c = traffic.pool[t];
          if (!c.active) continue;
          const th = getVehicleSpec(c.vehicleId).handling;
          if (pushActorFromVehicle(p, r, c, th) && Math.abs(c.speed) > 0.45) {
            if (onCarRagdollHit && Math.abs(c.speed) >= CAR_RAGDOLL_SPEED_MS) {
              c.speed *= 0.65; c.braking = true; c.bumpTimer = 0.9;
              onCarRagdollHit('ped', p, c);
              flinches += 1;
              break;
            } else {
              c.speed *= 0.2; c.braking = true; c.bumpTimer = 0.9;
              if (triggerPedestrianFlinch(p, c.x, c.z)) flinches += 1;
            }
          }
        }
      }

      if (police && police.cruisers && p.state !== 'DOWNED') {
        for (let uIdx = 0; uIdx < police.cruisers.length; uIdx++) {
          const u = police.cruisers[uIdx];
          if (!u.active) continue;
          if (pushActorFromVehicle(p, r, u, cSpec) && Math.abs(u.speed) > 0.45) {
            if (onCarRagdollHit && Math.abs(u.speed) >= CAR_RAGDOLL_SPEED_MS) {
              u.speed *= 0.72; u.braking = true;
              onCarRagdollHit('ped', p, u);
              flinches += 1;
              break;
            } else {
              u.speed *= 0.3; u.braking = true;
              if (triggerPedestrianFlinch(p, u.x, u.z)) flinches += 1;
            }
          }
        }
      }

      clampActorWorld(p, PED_CONFIG.seaSideMinX, PED_CONFIG.townSideMaxX, PED_CONFIG.streetMinZ, PED_CONFIG.streetMaxZ);
    }
  }

  if (onCarRagdollHit && police && police.officers) {
    for (let i = 0; i < police.officers.length; i++) {
      const o = police.officers[i];
      if (!o.active || o.state === 'DOWNED') continue;
      if (playerCar && pSpec && pushActorFromVehicle(o, 0.42, playerCar, pSpec) && Math.abs(playerCar.speed) >= CAR_RAGDOLL_SPEED_MS) {
        playerCar.speed *= 0.72;
        onCarRagdollHit('police', o, playerCar);
        continue;
      }
      if (traffic && traffic.pool) {
        for (let t = 0; t < traffic.pool.length; t++) {
          const c = traffic.pool[t];
          if (!c.active || Math.abs(c.speed) < CAR_RAGDOLL_SPEED_MS) continue;
          if (pushActorFromVehicle(o, 0.42, c, getVehicleSpec(c.vehicleId).handling)) {
            c.speed *= 0.65; c.braking = true;
            onCarRagdollHit('police', o, c);
            break;
          }
        }
      }
    }
  }
  if (onCarRagdollHit && hostiles) {
    for (let i = 0; i < hostiles.length; i++) {
      const h = hostiles[i];
      if (!h.active || h.state === 'DOWNED') continue;
      if (playerCar && pSpec && pushActorFromVehicle(h, 0.42, playerCar, pSpec) && Math.abs(playerCar.speed) >= CAR_RAGDOLL_SPEED_MS) {
        playerCar.speed *= 0.72;
        onCarRagdollHit('hostile', h, playerCar);
        continue;
      }
      if (extraCar && extraCar.active !== false && extraCar !== playerCar &&
          pushActorFromVehicle(h, 0.42, extraCar, getVehicleSpec(extraCar.vehicleId).handling) &&
          Math.abs(extraCar.speed) >= CAR_RAGDOLL_SPEED_MS) {
        extraCar.speed *= 0.72;
        onCarRagdollHit('hostile', h, extraCar);
      }
    }
  }
  return flinches;
}

function pushPlayerOutOfAllVehicles(player, r, playerCar, traffic, police, extraCar = null) {
  const ph = playerCar ? getVehicleSpec(playerCar.vehicleId).handling : null;
  const eh = extraCar && extraCar.active !== false && extraCar !== playerCar ? getVehicleSpec(extraCar.vehicleId).handling : null;
  const ch = getVehicleSpec('starter').handling;
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    if (playerCar && ph && pushActorFromVehicle(player, r, playerCar, ph)) moved = true;
    if (extraCar && eh && pushActorFromVehicle(player, r, extraCar, eh)) moved = true;
    if (traffic && traffic.pool) {
      for (let i = 0; i < traffic.pool.length; i++) {
        const c = traffic.pool[i];
        if (!c.active) continue;
        const th = getVehicleSpec(c.vehicleId).handling;
        if (pushActorFromVehicle(player, r, c, th)) {
          moved = true;
          c.speed = Math.min(c.speed, 1.0);
          c.braking = true;
          c.bumpTimer = Math.max(c.bumpTimer, 0.5);
        }
      }
    }
    if (police && police.cruisers) {
      for (let i = 0; i < police.cruisers.length; i++) {
        const u = police.cruisers[i];
        if (!u.active) continue;
        if (pushActorFromVehicle(player, r, u, ch)) moved = true;
      }
    }
    clampActorWorld(
      player,
      PLAYER_COLLISION_BOUNDS.seaWallMinX,
      PLAYER_COLLISION_BOUNDS.townMaxX,
      PLAYER_COLLISION_BOUNDS.streetMinZ,
      PLAYER_COLLISION_BOUNDS.streetMaxZ
    );
    if (!moved) break;
  }
}

/**
 * Push on-foot player cleanly out of all vehicles (player car, traffic, police cruisers) and pedestrians,
 * and ensure active officers stay outside all vehicle OBBs.
 */
export function resolvePlayerVsAgents(player, traffic, pedestrians, police = null, playerCar = null, extraCar = null) {
  const r = PLAYER_COLLISION_BOUNDS.radius;

  if (police && police.officers) {
    const pSpec = playerCar ? getVehicleSpec(playerCar.vehicleId).handling : null;
    const cSpec = getVehicleSpec('starter').handling;
    for (let i = 0; i < police.officers.length; i++) {
      const o = police.officers[i];
      if (!o.active || o.state === 'DOWNED') continue;
      if (playerCar && pSpec) pushActorFromVehicle(o, 0.42, playerCar, pSpec);
      if (traffic && traffic.pool) {
        for (let t = 0; t < traffic.pool.length; t++) {
          const c = traffic.pool[t];
          if (c.active) pushActorFromVehicle(o, 0.42, c, getVehicleSpec(c.vehicleId).handling);
        }
      }
      if (police.cruisers) {
        for (let u = 0; u < police.cruisers.length; u++) {
          const cr = police.cruisers[u];
          if (cr.active) pushActorFromVehicle(o, 0.42, cr, cSpec);
        }
      }
    }
  }

  if (!player || !player.visible) return;
  pushPlayerOutOfAllVehicles(player, r, playerCar, traffic, police, extraCar);

  if (pedestrians && pedestrians.pool) {
    const minD = 0.72;
    const minDSq = minD * minD;
    for (let i = 0; i < pedestrians.pool.length; i++) {
      const p = pedestrians.pool[i];
      if (!p.active || p.state === 'DOWNED') continue;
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
      for (let j = i + 1; j < pedestrians.pool.length; j++) {
        const q = pedestrians.pool[j];
        if (!q.active || q.state === 'DOWNED') continue;
        const qdx = p.x - q.x;
        const qdz = p.z - q.z;
        const qdSq = qdx * qdx + qdz * qdz;
        if (qdSq < minDSq && qdSq > 1e-6) {
          const qd = Math.sqrt(qdSq);
          const qPush = (minD - qd) * 0.5;
          p.x += (qdx / qd) * qPush;
          p.z += (qdz / qd) * qPush;
          q.x -= (qdx / qd) * qPush;
          q.z -= (qdz / qd) * qPush;
          clampActorWorld(q, PED_CONFIG.seaSideMinX, PED_CONFIG.townSideMaxX, PED_CONFIG.streetMinZ, PED_CONFIG.streetMaxZ);
        }
      }
      clampActorWorld(p, PED_CONFIG.seaSideMinX, PED_CONFIG.townSideMaxX, PED_CONFIG.streetMinZ, PED_CONFIG.streetMaxZ);
    }
    pushPlayerOutOfAllVehicles(player, r, playerCar, traffic, police, extraCar);
  }
}
