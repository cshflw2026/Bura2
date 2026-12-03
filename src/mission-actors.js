/**
 * Pure Mission Hostiles, Story Cast, Sealed Crate, and Mission Vehicle state.
 * Zero DOM, zero WebGL, zero Math.random(), zero per-frame allocations.
 */

import { createSeededRng, SAVE_SEED } from './rng.js';
import { getVehicleSpec } from './vehicles.js';
import { clampDt } from './wanted.js';
import { applyPlayerDamage } from './combat.js';
import { buildOfficerShotDirection } from './police-combat.js';
import { createRayHitScratch, hasCombatLineOfSight, traceCombatShot } from './hit-detection.js';
import { getGroundHeightAt, pushFromBoxList, pushFromCircleList } from './player-collision.js';
import { pushCircleOutOfOBB } from './vehicle-obb.js';
import { MISSION_GIVER } from './mission-definitions.js';

export const HOSTILE_COMBAT_CONFIG = Object.freeze({
  poolSize: 3,
  maxHp: 54,
  downedSec: 6.0,
  damage: 4,
  fireIntervalSec: 1.5,
  spreadDeg: 6.5,
  range: 35.0,
  maxFiringAtOnce: 2,
  standoffDist: 10.5,
  moveSpeed: 3.1,
  radius: 0.40,
});

const _hostileShotScratch = createRayHitScratch();

function createHostileSlot(id) {
  return {
    id, entityId: `ambush_${id}`, active: false, variant: id % 3,
    x: 0, y: 0.12, z: 0, heading: 0, speed: 0, animSpeed: 0,
    hp: HOSTILE_COMBAT_CONFIG.maxHp, maxHp: HOSTILE_COMBAT_CONFIG.maxHp,
    state: 'ACTIVE', downedTimer: 0, opacity: 1,
    fireCooldown: 0.5 + id * 0.25, armRaiseT: 0, ragdollActive: false,
  };
}

export function createMissionActorsState(seed = SAVE_SEED) {
  const hostiles = [];
  for (let i = 0; i < HOSTILE_COMBAT_CONFIG.poolSize; i++) {
    hostiles.push(createHostileSlot(i));
  }
  return {
    rng: createSeededRng((seed ^ 0x9e3779b1) >>> 0),
    hostiles,
    cast: {
      mara: { active: true, x: MISSION_GIVER.x, y: MISSION_GIVER.y, z: MISSION_GIVER.z, heading: MISSION_GIVER.heading },
      owner: { active: false, x: 6.8, y: 0.12, z: -142.0, heading: -Math.PI * 0.5 },
      dinoOverride: { active: false, x: 0, y: 0.12, z: 0, heading: 0 },
    },
    crate: { visible: false, x: -6.2, y: 0.12, z: 20.0 },
  };
}

export function resetMissionActors(actors, seed = null) {
  if (!actors) return;
  if (seed !== null) actors.rng = createSeededRng((seed ^ 0x9e3779b1) >>> 0);
  clearMissionHostiles(actors);
  actors.cast.mara.active = true;
  actors.cast.mara.x = MISSION_GIVER.x;
  actors.cast.mara.y = MISSION_GIVER.y;
  actors.cast.mara.z = MISSION_GIVER.z;
  actors.cast.mara.heading = MISSION_GIVER.heading;
  actors.cast.owner.active = false;
  actors.cast.dinoOverride.active = false;
  actors.crate.visible = false;
}

export function clearMissionHostiles(actors) {
  if (!actors || !actors.hostiles) return;
  for (let i = 0; i < actors.hostiles.length; i++) {
    const h = actors.hostiles[i];
    h.active = false;
    h.state = 'ACTIVE';
    h.hp = HOSTILE_COMBAT_CONFIG.maxHp;
    h.downedTimer = 0;
    h.opacity = 1;
    h.speed = 0;
    h.animSpeed = 0;
    h.armRaiseT = 0;
    h.ragdollActive = false;
    h.fireCooldown = 0.5 + i * 0.25;
  }
}

export function spawnMissionHostiles(actors, specs) {
  clearMissionHostiles(actors);
  if (!actors || !Array.isArray(specs)) return 0;
  let count = 0;
  for (let i = 0; i < specs.length && i < actors.hostiles.length; i++) {
    const sp = specs[i];
    const h = actors.hostiles[i];
    h.entityId = sp.id || `ambush_${i}`;
    h.active = true;
    h.variant = (sp.variant ?? i) % 3;
    h.x = sp.x;
    h.y = Number.isFinite(sp.y) ? sp.y : (getGroundHeightAt(sp.x, sp.z) ?? 0.12);
    h.z = sp.z;
    h.heading = sp.heading || 0;
    h.hp = Number.isFinite(sp.hp) ? sp.hp : HOSTILE_COMBAT_CONFIG.maxHp;
    h.maxHp = h.hp;
    h.state = 'ACTIVE';
    h.downedTimer = 0;
    h.opacity = 1;
    h.speed = 0;
    h.animSpeed = 0;
    h.armRaiseT = 0;
    h.ragdollActive = false;
    h.fireCooldown = 0.55 + i * 0.35;
    count += 1;
  }
  return count;
}

export function countRemainingHostiles(actors) {
  if (!actors || !actors.hostiles) return 0;
  let alive = 0;
  for (let i = 0; i < actors.hostiles.length; i++) {
    const h = actors.hostiles[i];
    if (h.active && h.state !== 'DOWNED') alive += 1;
  }
  return alive;
}

export function applyHostileShotDamage(hostile, damage, shooterX, shooterZ) {
  if (!hostile || !hostile.active || hostile.state === 'DOWNED') return 'ignored';
  hostile.hp = Math.max(0, (Number.isFinite(hostile.hp) ? hostile.hp : HOSTILE_COMBAT_CONFIG.maxHp) - Math.max(0, damage));
  if (hostile.hp <= 0) {
    hostile.state = 'DOWNED';
    hostile.downedTimer = HOSTILE_COMBAT_CONFIG.downedSec;
    hostile.opacity = 1;
    hostile.speed = 0;
    hostile.animSpeed = 0;
    hostile.armRaiseT = 0;
    const dx = hostile.x - shooterX;
    const dz = hostile.z - shooterZ;
    if (Math.hypot(dx, dz) > 0.01) hostile.heading = Math.atan2(dx, dz);
    return 'downed';
  }
  const dx = shooterX - hostile.x;
  const dz = shooterZ - hostile.z;
  if (Math.hypot(dx, dz) > 0.01) hostile.heading = Math.atan2(dx, dz);
  return 'hit';
}

export function setupMissionVehicle(missionCar, spec) {
  if (!missionCar || !spec) return false;
  const model = spec.model || 'sedan';
  const vSpec = getVehicleSpec(model);
  const colors = vSpec.colors || [{ id: 'white' }];
  const colorIdx = Math.max(0, Math.min(colors.length - 1, spec.colorIdx || 0));
  missionCar.active = true;
  missionCar.vehicleId = vSpec.id;
  missionCar.colorId = colors[colorIdx].id;
  missionCar.x = spec.x;
  missionCar.y = spec.y || 0;
  missionCar.z = spec.z;
  missionCar.heading = spec.heading || 0;
  missionCar.speed = 0;
  missionCar.slideVx = 0;
  missionCar.slideVz = 0;
  missionCar.steerAngle = 0;
  missionCar.wheelSpin = 0;
  missionCar.bodyRoll = 0;
  missionCar.bodyPitch = 0;
  missionCar.tiltPitch = 0;
  missionCar.tiltRoll = 0;
  missionCar.braking = false;
  missionCar.reversing = false;
  missionCar.colliding = false;
  missionCar.camOpacity = 1.0;
  return true;
}

export function resetMissionVehicle(missionCar) {
  if (!missionCar) return;
  missionCar.active = false;
  missionCar.speed = 0;
  missionCar.slideVx = 0;
  missionCar.slideVz = 0;
  missionCar.steerAngle = 0;
  missionCar.braking = false;
  missionCar.reversing = false;
  missionCar.colliding = false;
  missionCar.camOpacity = 1.0;
}

export function separatePlayerFromMissionCast(player, actors) {
  if (!player || !player.visible || !actors || !actors.cast) return;
  const minD = 0.72;
  const checkNpc = (npc) => {
    if (!npc || !npc.active) return;
    const dx = player.x - npc.x;
    const dz = player.z - npc.z;
    const dSq = dx * dx + dz * dz;
    if (dSq < minD * minD && dSq > 1e-6) {
      const d = Math.sqrt(dSq);
      const push = minD - d;
      player.x += (dx / d) * push;
      player.z += (dz / d) * push;
    }
  };
  checkNpc(actors.cast.mara);
  checkNpc(actors.cast.owner);
}

function pushHostileOutOfVeh(h, veh) {
  if (!veh || veh.active === false) return;
  const vh = getVehicleSpec(veh.vehicleId).handling;
  if (Math.abs(h.x - veh.x) < vh.halfL + 1.5 && Math.abs(h.z - veh.z) < vh.halfL + 1.5) {
    pushCircleOutOfOBB(h, HOSTILE_COMBAT_CONFIG.radius, veh.x, veh.z, veh.heading, vh.halfW, vh.halfL);
  }
}

export function stepHostileShootback({
  dt,
  actors,
  player,
  combat,
  buildingBoxes = [],
  colliders = null,
  activeCar = null,
  extraCar = null,
  traffic = null,
  combatFx = null,
  onPlayerHit = null,
}) {
  const stepDt = clampDt(dt);
  if (!actors || !actors.hostiles || stepDt === 0) return 0;

  const canFight = Boolean(
    player &&
    player.visible &&
    player.mode === 'ON_FOOT' &&
    combat &&
    !combat.wasted
  );
  const py = Number.isFinite(player?.y) ? player.y : 0.12;
  const raiseAlpha = 1 - Math.exp(-10 * stepDt);
  const hostiles = actors.hostiles;
  let firingCount = 0;

  for (let i = 0; i < hostiles.length; i++) {
    const h = hostiles[i];
    if (!h.active) continue;

    if (h.state === 'DOWNED') {
      h.speed = 0;
      h.animSpeed = 0;
      h.armRaiseT = 0;
      h.downedTimer -= stepDt;
      h.opacity = h.downedTimer < 1.0 ? Math.max(0, h.downedTimer) : 1.0;
      if (h.downedTimer <= 0) {
        h.active = false;
        h.ragdollActive = false;
      }
      continue;
    }

    if (!canFight) {
      h.speed = 0;
      h.animSpeed = 0;
      h.armRaiseT = (h.armRaiseT || 0) + (0 - (h.armRaiseT || 0)) * raiseAlpha;
      continue;
    }

    const hy = Number.isFinite(h.y) ? h.y : 0.12;
    const toPx = player.x - h.x;
    const toPz = player.z - h.z;
    const dist = Math.hypot(toPx, toPz);
    h.heading = dist > 0.01 ? Math.atan2(toPx, toPz) : h.heading;

    const hasLoS = dist <= HOSTILE_COMBAT_CONFIG.range &&
      hasCombatLineOfSight(h.x, hy + 1.38, h.z, player.x, py + 1.25, player.z, buildingBoxes);

    h._preX = h.x;
    h._preZ = h.z;
    if (!hasLoS || dist > HOSTILE_COMBAT_CONFIG.standoffDist) {
      const moveSpd = HOSTILE_COMBAT_CONFIG.moveSpeed;
      const nx = dist > 0.01 ? toPx / dist : 0;
      const nz = dist > 0.01 ? toPz / dist : 0;
      h.x += nx * moveSpd * stepDt;
      h.z += nz * moveSpd * stepDt;
      h.speed = moveSpd;
    } else {
      h.speed = 0;
    }

    pushFromBoxList(h, buildingBoxes, HOSTILE_COMBAT_CONFIG.radius);
    pushFromCircleList(h, colliders?.circles, HOSTILE_COMBAT_CONFIG.radius);
    pushHostileOutOfVeh(h, activeCar);
    pushHostileOutOfVeh(h, extraCar);
    if (traffic && traffic.pool) {
      for (let t = 0; t < traffic.pool.length; t++) {
        if (traffic.pool[t].active) pushHostileOutOfVeh(h, traffic.pool[t]);
      }
    }
    h.animSpeed = h.speed <= 0 ? 0 : h.speed;
    h.y = getGroundHeightAt(h.x, h.z) ?? 0.12;

    if (!hasLoS) {
      h.armRaiseT = (h.armRaiseT || 0) + (0 - (h.armRaiseT || 0)) * raiseAlpha;
      continue;
    }

    h.armRaiseT = (h.armRaiseT || 0) + (1 - (h.armRaiseT || 0)) * raiseAlpha;
    h.fireCooldown = Math.max(0, (Number.isFinite(h.fireCooldown) ? h.fireCooldown : 0.5) - stepDt);

    if (h.fireCooldown <= 0 && firingCount < HOSTILE_COMBAT_CONFIG.maxFiringAtOnce) {
      h.fireCooldown = HOSTILE_COMBAT_CONFIG.fireIntervalSec;
      h.armRaiseT = 1;
      firingCount += 1;

      const sinH = Math.sin(h.heading);
      const cosH = Math.cos(h.heading);
      const ox = h.x + sinH * 0.42 - cosH * 0.18;
      const oz = h.z + cosH * 0.42 + sinH * 0.18;
      const muzzleY = h.y + 1.36;
      const dir = buildOfficerShotDirection(
        ox, muzzleY, oz,
        player.x, py + 1.15, player.z,
        actors.rng, HOSTILE_COMBAT_CONFIG.spreadDeg
      );
      const hit = traceCombatShot(
        ox, muzzleY, oz, dir.dx, dir.dy, dir.dz,
        HOSTILE_COMBAT_CONFIG.range, buildingBoxes, null, null, player, _hostileShotScratch
      );

      if (combatFx) {
        combatFx.spawnMuzzleFlash(ox + dir.dx * 0.16, muzzleY + dir.dy * 0.16, oz + dir.dz * 0.16, 0.34);
        combatFx.spawnTracer(ox, muzzleY, oz, hit.hitX, hit.hitY, hit.hitZ);
        if (hit.hitType === 'wall') {
          combatFx.spawnImpactDust(hit.hitX - dir.dx * 0.08, hit.hitY - dir.dy * 0.08, hit.hitZ - dir.dz * 0.08, 0.4);
        }
      }

      if (hit.hitType === 'player') {
        applyPlayerDamage(combat, HOSTILE_COMBAT_CONFIG.damage);
        if (onPlayerHit) onPlayerHit(h.x, h.z);
      }
    }
  }

  // Hostile-vs-hostile and hostile-vs-player separation
  for (let i = 0; i < hostiles.length; i++) {
    const a = hostiles[i];
    if (!a.active || a.state === 'DOWNED') continue;
    for (let j = i + 1; j < hostiles.length; j++) {
      const b = hostiles[j];
      if (!b.active || b.state === 'DOWNED') continue;
      const dx = a.x - b.x;
      const dz = a.z - b.z;
      const dSq = dx * dx + dz * dz;
      const minD = 0.78;
      if (dSq < minD * minD && dSq > 1e-6) {
        const d = Math.sqrt(dSq);
        const push = (minD - d) * 0.5;
        a.x += (dx / d) * push;
        a.z += (dz / d) * push;
        b.x -= (dx / d) * push;
        b.z -= (dz / d) * push;
      }
    }
    if (player && player.visible) {
      const pdx = player.x - a.x;
      const pdz = player.z - a.z;
      const pdSq = pdx * pdx + pdz * pdz;
      const minP = 0.74;
      if (pdSq < minP * minP && pdSq > 1e-6) {
        const pd = Math.sqrt(pdSq);
        const push = (minP - pd) * 0.5;
        player.x += (pdx / pd) * push;
        player.z += (pdz / pd) * push;
        a.x -= (pdx / pd) * push;
        a.z -= (pdz / pd) * push;
      }
    }
    if (Number.isFinite(a._preX)) {
      const net = stepDt > 1e-4 ? Math.hypot(a.x - a._preX, a.z - a._preZ) / stepDt : 0;
      a.animSpeed = Math.min(a.animSpeed, net);
    }
  }

  return firingCount;
}
