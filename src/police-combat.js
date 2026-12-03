/**
 * Pure combat reactions & police on-foot shootback.
 * Zero DOM, zero WebGL, zero per-frame heap allocations, zero Math.random().
 */

import { WANTED_STATES, clampDt } from './wanted.js';
import { applyPlayerDamage } from './combat.js';
import { createRayHitScratch, hasCombatLineOfSight, traceCombatShot } from './hit-detection.js';
import { PED_STATES, triggerPedestrianFlinch } from './pedestrians.js';

export const POLICE_COMBAT_CONFIG = Object.freeze({
  officerMaxHp: 54,
  officerDownedSec: 6.0,
  fireIntervalSec: 1.2,
  damage: 6,
  spreadDeg: 6.0,
  range: 35.0,
  maxFiringAtOnce: 3,
});

const _officerShotScratch = createRayHitScratch();

export function applyPedestrianShotDamage(ped, damage, shooterX, shooterZ) {
  if (!ped || !ped.active || ped.state === PED_STATES.DOWNED) return 'ignored';
  ped.hp = Math.max(0, (Number.isFinite(ped.hp) ? ped.hp : 36) - Math.max(0, damage));
  if (ped.hp <= 0) {
    ped.state = PED_STATES.DOWNED;
    ped.downedTimer = 6.0;
    ped.opacity = 1;
    ped.speed = 0;
    ped.flinchLean = 0;
    ped.hitCooldown = 0;
    const dx = ped.x - shooterX;
    const dz = ped.z - shooterZ;
    if (Math.hypot(dx, dz) > 0.01) {
      ped.heading = Math.atan2(dx, dz);
    }
    return 'downed';
  }
  triggerPedestrianFlinch(ped, shooterX, shooterZ, true);
  return 'flinch';
}

export function applyOfficerShotDamage(officer, damage, shooterX, shooterZ) {
  if (!officer || !officer.active || officer.state === 'DOWNED') return 'ignored';
  officer.hp = Math.max(0, (Number.isFinite(officer.hp) ? officer.hp : POLICE_COMBAT_CONFIG.officerMaxHp) - Math.max(0, damage));
  if (officer.hp <= 0) {
    officer.state = 'DOWNED';
    officer.downedTimer = POLICE_COMBAT_CONFIG.officerDownedSec;
    officer.opacity = 1;
    officer.speed = 0;
    officer.animSpeed = 0;
    officer.armRaiseT = 0;
    const dx = officer.x - shooterX;
    const dz = officer.z - shooterZ;
    if (Math.hypot(dx, dz) > 0.01) {
      officer.heading = Math.atan2(dx, dz);
    }
    return 'downed';
  }
  const dx = shooterX - officer.x;
  const dz = shooterZ - officer.z;
  if (Math.hypot(dx, dz) > 0.01) {
    officer.heading = Math.atan2(dx, dz);
  }
  return 'hit';
}

function stepDownedOfficer(officer, dt) {
  officer.speed = 0;
  officer.animSpeed = 0;
  officer.armRaiseT = 0;
  officer.downedTimer -= dt;
  officer.opacity = officer.downedTimer < 1.0 ? Math.max(0, officer.downedTimer) : 1.0;
  if (officer.downedTimer <= 0) {
    officer.active = false;
    officer.state = 'ACTIVE';
    officer.hp = POLICE_COMBAT_CONFIG.officerMaxHp;
    officer.downedTimer = 0;
    officer.opacity = 1;
    officer.ragdollActive = false;
    officer.fireCooldown = 0.45 + (officer.id || 0) * 0.2;
  }
}

export function buildOfficerShotDirection(ox, oy, oz, tx, ty, tz, rng, spreadDeg) {
  let ax = tx - ox;
  let ay = ty - oy;
  let az = tz - oz;
  const len = Math.hypot(ax, ay, az) || 1;
  ax /= len;
  ay /= len;
  az /= len;

  const spreadRad = (spreadDeg * Math.PI) / 180;
  const r1 = rng ? rng.next() * 2 - 1 : 0;
  const r2 = rng ? rng.next() * 2 - 1 : 0;
  const yawJ = r1 * spreadRad * 0.72;
  const pitchJ = r2 * spreadRad * 0.72;

  const sx = ax - az * yawJ;
  const sy = ay + pitchJ;
  const sz = az + ax * yawJ;
  const sLen = Math.hypot(sx, sy, sz) || 1;
  return { dx: sx / sLen, dy: sy / sLen, dz: sz / sLen };
}

/**
 * Steps downed officers and on-foot officer shootback at wanted >= 2:
 * cruisers never shoot; officers require LoS and <= 35m, fire every 1.2s with 6 deg spread for 6 dmg, max 3 at once.
 */
export function stepPoliceShootback({
  dt,
  police,
  wanted,
  player,
  combat,
  buildingBoxes = [],
  combatFx = null,
  onPlayerHit = null,
}) {
  const stepDt = clampDt(dt);
  if (!police || !police.officers || stepDt === 0) return 0;

  const canShootBack = Boolean(
    wanted &&
    wanted.status === WANTED_STATES.WANTED &&
    wanted.level >= 2 &&
    player &&
    player.mode === 'ON_FOOT' &&
    player.visible &&
    combat &&
    !combat.wasted
  );

  const py = Number.isFinite(player?.y) ? player.y : 0.12;
  const raiseAlpha = 1 - Math.exp(-10 * stepDt);
  let firingCount = 0;

  for (let i = 0; i < police.officers.length; i++) {
    const o = police.officers[i];
    if (!o.active) continue;

    if (o.state === 'DOWNED') {
      stepDownedOfficer(o, stepDt);
      continue;
    }

    if (!canShootBack) {
      o.armRaiseT = (o.armRaiseT || 0) + (0 - (o.armRaiseT || 0)) * raiseAlpha;
      continue;
    }

    const oy = Number.isFinite(o.y) ? o.y : 0.12;
    const dist = Math.hypot(player.x - o.x, player.z - o.z);
    const hasLoS = dist <= POLICE_COMBAT_CONFIG.range &&
      hasCombatLineOfSight(o.x, oy + 1.38, o.z, player.x, py + 1.25, player.z, buildingBoxes);

    if (!hasLoS) {
      o.armRaiseT = (o.armRaiseT || 0) + (0 - (o.armRaiseT || 0)) * raiseAlpha;
      continue;
    }

    o.armRaiseT = (o.armRaiseT || 0) + (1 - (o.armRaiseT || 0)) * raiseAlpha;
    o.heading = Math.atan2(player.x - o.x, player.z - o.z);
    o.fireCooldown = Math.max(0, (Number.isFinite(o.fireCooldown) ? o.fireCooldown : 0.5) - stepDt);

    if (o.fireCooldown <= 0 && firingCount < POLICE_COMBAT_CONFIG.maxFiringAtOnce) {
      o.fireCooldown = POLICE_COMBAT_CONFIG.fireIntervalSec;
      o.armRaiseT = 1;
      firingCount += 1;

      const sinH = Math.sin(o.heading);
      const cosH = Math.cos(o.heading);
      const ox = o.x + sinH * 0.42 - cosH * 0.18;
      const oz = o.z + cosH * 0.42 + sinH * 0.18;
      const muzzleY = oy + 1.36;
      const dir = buildOfficerShotDirection(
        ox, muzzleY, oz,
        player.x, py + 1.15, player.z,
        police.rng, POLICE_COMBAT_CONFIG.spreadDeg
      );
      const hit = traceCombatShot(
        ox, muzzleY, oz, dir.dx, dir.dy, dir.dz,
        POLICE_COMBAT_CONFIG.range, buildingBoxes, null, null, player, _officerShotScratch
      );

      if (combatFx) {
        combatFx.spawnMuzzleFlash(ox + dir.dx * 0.16, muzzleY + dir.dy * 0.16, oz + dir.dz * 0.16, 0.34);
        combatFx.spawnTracer(ox, muzzleY, oz, hit.hitX, hit.hitY, hit.hitZ);
        if (hit.hitType === 'wall') {
          combatFx.spawnImpactDust(hit.hitX - dir.dx * 0.08, hit.hitY - dir.dy * 0.08, hit.hitZ - dir.dz * 0.08, 0.4);
        }
      }

      if (hit.hitType === 'player') {
        applyPlayerDamage(combat, POLICE_COMBAT_CONFIG.damage);
        if (onPlayerHit) onPlayerHit(o.x, o.z);
      }
    }
  }

  return firingCount;
}
