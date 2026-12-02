/**
 * Pure agent-to-player and vehicle-to-pedestrian interaction resolvers.
 * Zero DOM, zero WebGL, zero per-frame heap allocations.
 */

import { WORLD_BOUNDS } from './physics.js';
import { getVehicleSpec } from './vehicles.js';
import { DEFAULT_ROAD_GRAPH, clampPointToPolyList } from './road-graph.js';
import { PLAYER_COLLISION_BOUNDS } from './player-collision.js';
import { PED_CONFIG, triggerPedestrianFlinch } from './pedestrians.js';

function pushActorFromTrafficCar(actor, c, actorRadius, clampWorld) {
  const cSpec = getVehicleSpec(c.vehicleId).handling;
  const rSum = actorRadius + cSpec.halfW;
  const rSumSq = rSum * rSum;
  const cSin = Math.sin(c.heading);
  const cCos = Math.cos(c.heading);
  let hit = false;

  for (let k = -1; k <= 1; k++) {
    const off = k * cSpec.capsuleOffset;
    const cx = c.x + cSin * off;
    const cz = c.z + cCos * off;
    const dx = actor.x - cx;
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

/**
 * Simple bump response between player car and active ambient traffic using massFactor & halfW.
 */
export function resolvePlayerCarVsTraffic(playerCar, traffic, outEvents = null) {
  if (!playerCar || !traffic || !traffic.pool) return false;
  let anyBump = false;
  const pSpec = getVehicleSpec(playerCar.vehicleId).handling;
  const sinH = Math.sin(playerCar.heading);
  const cosH = Math.cos(playerCar.heading);
  const prePlayerSpeed = playerCar.speed;

  for (let i = 0; i < traffic.pool.length; i++) {
    const c = traffic.pool[i];
    if (!c.active) continue;
    if (Math.abs(playerCar.x - c.x) > 5.0 || Math.abs(playerCar.z - c.z) > 5.0) continue;

    const cSpec = getVehicleSpec(c.vehicleId).handling;
    const minD = pSpec.halfW + cSpec.halfW;
    const minDSq = minD * minD;
    const mRatio = pSpec.massFactor / cSpec.massFactor;
    const pShare = Math.min(0.86, Math.max(0.38, 0.78 / (0.22 + 0.78 * mRatio)));
    const cShare = 1.0 - pShare;

    const cSin = Math.sin(c.heading);
    const cCos = Math.cos(c.heading);
    let hit = false;
    for (let a = -1; a <= 1; a++) {
      const pOff = a * pSpec.capsuleOffset;
      const px = playerCar.x + sinH * pOff;
      const pz = playerCar.z + cosH * pOff;
      for (let b = -1; b <= 1; b++) {
        const cOff = b * cSpec.capsuleOffset;
        const cx = c.x + cSin * cOff;
        const cz = c.z + cCos * cOff;
        const dx = px - cx;
        const dz = pz - cz;
        const dSq = dx * dx + dz * dz;
        if (dSq < minDSq) {
          hit = true;
          const d = dSq > 1e-6 ? Math.sqrt(dSq) : 0.01;
          const push = minD - d;
          const nx = dSq > 1e-6 ? dx / d : (playerCar.x >= c.x ? 1 : -1);
          const nz = dSq > 1e-6 ? dz / d : 0;
          playerCar.x += nx * push * pShare;
          playerCar.z += nz * push * pShare;
          c.x -= nx * push * cShare;
          c.z -= nz * push * cShare;
        }
      }
    }

    if (hit) {
      anyBump = true;
      const relVx = sinH * prePlayerSpeed - cSin * c.speed;
      const relVz = cosH * prePlayerSpeed - cCos * c.speed;
      const relSpeed = Math.hypot(relVx, relVz);
      if (outEvents && (relSpeed >= 5.5 || Math.abs(prePlayerSpeed) >= 6.0)) {
        outEvents.rammedTraffic = true;
        outEvents.ramX = c.x;
        outEvents.ramZ = c.z;
      }
      clampPointToPolyList(playerCar, DEFAULT_ROAD_GRAPH.drivablePolys, 0.5);
      if (playerCar.x < WORLD_BOUNDS.roadMinX) playerCar.x = WORLD_BOUNDS.roadMinX;
      if (playerCar.x > WORLD_BOUNDS.roadMaxX) playerCar.x = WORLD_BOUNDS.roadMaxX;
      if (playerCar.z < WORLD_BOUNDS.minZ) playerCar.z = WORLD_BOUNDS.minZ;
      if (playerCar.z > WORLD_BOUNDS.maxZ) playerCar.z = WORLD_BOUNDS.maxZ;
      const retain = Math.min(0.62, Math.max(0.24, 0.35 * mRatio));
      playerCar.speed *= retain;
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
export function resolveCarsVsPedestrians(playerCar, traffic, pedestrians, outEvents = null) {
  if (!pedestrians || !pedestrians.pool) return 0;
  let flinches = 0;
  const pSpec = getVehicleSpec(playerCar?.vehicleId).handling;
  const pMinD = pSpec.halfW + PED_CONFIG.radius;
  const pMinDSq = pMinD * pMinD;
  const pSin = playerCar ? Math.sin(playerCar.heading) : 0;
  const pCos = playerCar ? Math.cos(playerCar.heading) : 1;

  for (let i = 0; i < pedestrians.pool.length; i++) {
    const p = pedestrians.pool[i];
    if (!p.active || p.state === 'DOWNED') continue;

    if (playerCar && Math.abs(playerCar.x - p.x) < 3.8 && Math.abs(playerCar.z - p.z) < 3.8) {
      let touched = false;
      for (let a = -1; a <= 1; a++) {
        const pOff = a * pSpec.capsuleOffset;
        const cx = playerCar.x + pSin * pOff;
        const cz = playerCar.z + pCos * pOff;
        const dx = p.x - cx;
        const dz = p.z - cz;
        const dSq = dx * dx + dz * dz;
        if (dSq < pMinDSq) {
          touched = true;
          const d = dSq > 1e-6 ? Math.sqrt(dSq) : 0.01;
          const push = pMinD - d + 0.05;
          p.x += (dx / d) * push;
          p.z += (dz / d) * push;
        }
      }
      if (touched && Math.abs(playerCar.speed) > 0.45) {
        playerCar.speed *= 0.25;
        playerCar.colliding = true;
        if (triggerPedestrianFlinch(p, playerCar.x, playerCar.z)) {
          flinches += 1;
          if (outEvents) {
            outEvents.hitPedestrian = true;
            outEvents.victimIdx = i;
            outEvents.pedX = p.x;
            outEvents.pedZ = p.z;
          }
        }
      }
    }

    if (traffic && traffic.pool) {
      for (let t = 0; t < traffic.pool.length; t++) {
        const c = traffic.pool[t];
        if (!c.active) continue;
        if (Math.abs(c.x - p.x) > 3.8 || Math.abs(c.z - p.z) > 3.8) continue;

        const cSpec = getVehicleSpec(c.vehicleId).handling;
        const tMinD = cSpec.halfW + PED_CONFIG.radius;
        const tMinDSq = tMinD * tMinD;
        const cSin = Math.sin(c.heading);
        const cCos = Math.cos(c.heading);
        let touched = false;
        for (let b = -1; b <= 1; b++) {
          const cOff = b * cSpec.capsuleOffset;
          const cx = c.x + cSin * cOff;
          const cz = c.z + cCos * cOff;
          const dx = p.x - cx;
          const dz = p.z - cz;
          const dSq = dx * dx + dz * dz;
          if (dSq < tMinDSq) {
            touched = true;
            const d = dSq > 1e-6 ? Math.sqrt(dSq) : 0.01;
            const push = tMinD - d + 0.05;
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
    if (p.x < PED_CONFIG.seaSideMinX) p.x = PED_CONFIG.seaSideMinX;
    if (p.x > PED_CONFIG.townSideMaxX) p.x = PED_CONFIG.townSideMaxX;
  }
  return flinches;
}

/**
 * Collision separation between player car and active police cruisers.
 */
export function resolvePlayerCarVsPolice(playerCar, police, outEvents = null) {
  if (!playerCar || !police || !police.cruisers) return false;
  let anyCrash = false;
  const pSpec = getVehicleSpec(playerCar.vehicleId).handling;
  const sinH = Math.sin(playerCar.heading);
  const cosH = Math.cos(playerCar.heading);
  const minD = pSpec.halfW + 0.96;
  const minDSq = minD * minD;
  const pShare = Math.min(0.76, Math.max(0.35, 0.65 / (0.35 + 0.65 * pSpec.massFactor)));
  const uShare = 1.0 - pShare;
  const retain = Math.min(0.65, Math.max(0.28, 0.4 * pSpec.massFactor));
  const prePlayerSpeed = playerCar.speed;

  for (let i = 0; i < police.cruisers.length; i++) {
    const u = police.cruisers[i];
    if (!u.active) continue;
    if (Math.abs(playerCar.x - u.x) > 4.6 || Math.abs(playerCar.z - u.z) > 4.8) continue;

    const uSin = Math.sin(u.heading);
    const uCos = Math.cos(u.heading);
    let hit = false;

    for (let a = -1; a <= 1; a++) {
      const pOff = a * pSpec.capsuleOffset;
      const px = playerCar.x + sinH * pOff;
      const pz = playerCar.z + cosH * pOff;
      for (let b = -1; b <= 1; b++) {
        const uOff = b * 1.15;
        const ux = u.x + uSin * uOff;
        const uz = u.z + uCos * uOff;
        const dx = px - ux;
        const dz = pz - uz;
        const dSq = dx * dx + dz * dz;
        if (dSq < minDSq) {
          hit = true;
          const d = dSq > 1e-6 ? Math.sqrt(dSq) : 0.01;
          const push = minD - d;
          const nx = dSq > 1e-6 ? dx / d : (playerCar.x >= u.x ? 1 : -1);
          const nz = dSq > 1e-6 ? dz / d : 0;
          playerCar.x += nx * push * pShare;
          playerCar.z += nz * push * pShare;
          u.x -= nx * push * uShare;
          u.z -= nz * push * uShare;
        }
      }
    }

    if (hit) {
      anyCrash = true;
      const relVx = sinH * prePlayerSpeed - uSin * u.speed;
      const relVz = cosH * prePlayerSpeed - uCos * u.speed;
      const relSpeed = Math.hypot(relVx, relVz);
      if (outEvents && (relSpeed >= 3.5 || Math.abs(prePlayerSpeed) >= 3.5)) {
        outEvents.crashedPolice = true;
        outEvents.policeX = u.x;
        outEvents.policeZ = u.z;
      }
      clampPointToPolyList(playerCar, DEFAULT_ROAD_GRAPH.drivablePolys, 0.5);
      clampPointToPolyList(u, DEFAULT_ROAD_GRAPH.drivablePolys, 0.45);
      if (playerCar.x < WORLD_BOUNDS.roadMinX) playerCar.x = WORLD_BOUNDS.roadMinX;
      if (playerCar.x > WORLD_BOUNDS.roadMaxX) playerCar.x = WORLD_BOUNDS.roadMaxX;
      if (playerCar.z < WORLD_BOUNDS.minZ) playerCar.z = WORLD_BOUNDS.minZ;
      if (playerCar.z > WORLD_BOUNDS.maxZ) playerCar.z = WORLD_BOUNDS.maxZ;
      if (u.x < WORLD_BOUNDS.roadMinX) u.x = WORLD_BOUNDS.roadMinX;
      if (u.x > WORLD_BOUNDS.roadMaxX) u.x = WORLD_BOUNDS.roadMaxX;
      playerCar.speed *= retain;
      playerCar.colliding = true;
      u.speed *= 0.3;
      u.braking = true;
    }
  }
  return anyCrash;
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
      if (Math.abs(player.x - c.x) > 3.4 || Math.abs(player.z - c.z) > 3.4) continue;
      if (pushActorFromTrafficCar(player, c, r, true)) {
        c.speed = Math.min(c.speed, 1.0);
        c.braking = true;
        c.bumpTimer = Math.max(c.bumpTimer, 0.5);
      }
    }
  }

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
          if (q.x < PED_CONFIG.seaSideMinX) q.x = PED_CONFIG.seaSideMinX;
          if (q.x > PED_CONFIG.townSideMaxX) q.x = PED_CONFIG.townSideMaxX;
        }
      }
      if (p.x < PED_CONFIG.seaSideMinX) p.x = PED_CONFIG.seaSideMinX;
      if (p.x > PED_CONFIG.townSideMaxX) p.x = PED_CONFIG.townSideMaxX;
    }
  }
}
