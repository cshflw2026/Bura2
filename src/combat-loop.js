/**
 * On-foot combat loop coordinator: aiming, weapon switching, reload, firing,
 * hitscan tracing, and camera transitions. Zero DOM allocations.
 */

import { CAMERA_CONFIG, updateChaseCamera, computeOnFootDesiredCamera, blendCameraToTarget } from './camera.js';
import { PLAYER_MODES, stepPlayerOnFoot, stepPlayerTransition } from './player.js';
import { stepCarPhysics, speedToKmh } from './physics.js';
import { switchWeapon, startReload, stepPlayerCombat, tryFireWeapon } from './combat.js';
import { updateOnFootCombatCamera, buildPlayerShotRay } from './aim-camera.js';
import { traceCombatShot } from './hit-detection.js';
import { reportPlayerShotCrime } from './crimes.js';
import { applyPedestrianShotDamage, applyOfficerShotDamage } from './police-combat.js';
import { applyHostileShotDamage } from './mission-actors.js';
import { spawnShotRagdoll } from './ragdoll-triggers.js';

const _camTargetScratch = { posX: 0, posY: 0, posZ: 0, lookX: 0, lookY: 0, lookZ: 0 };

export function stepPlayerAndCombatFrame({
  dt,
  player,
  car,
  camState,
  frameInput,
  bustedLock,
  combat,
  shotRng,
  world,
  traffic,
  pedestrians,
  police,
  wanted = null,
  crimes = null,
  saveSettings,
  onSpeedDisplay,
  ragdollPool = null,
  qualityTier = 'high',
  hostiles = null,
  extraCar = null,
  clerks = null,
  onClerkShot = null,
}) {
  const canShoot = player.mode === PLAYER_MODES.ON_FOOT && !bustedLock && !combat.wasted;
  combat.aiming = canShoot && Boolean(frameInput.aim);
  if (canShoot && frameInput.switchPressed) switchWeapon(combat);
  if (canShoot && frameInput.reloadPressed) startReload(combat);
  stepPlayerCombat(combat, dt, canShoot);

  if (player.mode === PLAYER_MODES.ON_FOOT) {
    if (!combat.wasted) {
      stepPlayerOnFoot(player, frameInput, dt, car, world.worldColliders, traffic, police, extraCar);
    }
    updateOnFootCombatCamera(
      camState, player, combat, dt, world.buildingBoxes, 420,
      car, traffic, police, pedestrians, saveSettings.aimAssist !== false, hostiles, clerks
    );
    if (canShoot && frameInput.fire) {
      const fired = tryFireWeapon(combat, shotRng, true);
      if (fired.fired) {
        const ray = buildPlayerShotRay(player, camState, fired.range, fired.spreadDeg, shotRng, world.buildingBoxes, pedestrians, police, undefined, hostiles, clerks);
        const hit = traceCombatShot(ray.ox, ray.oy, ray.oz, ray.dx, ray.dy, ray.dz, fired.range, world.buildingBoxes, pedestrians, police, null, undefined, hostiles, clerks);
        if (hit.hitType === 'ped') {
          const outcome = applyPedestrianShotDamage(hit.target, fired.damage * hit.damageMult, player.x, player.z);
          if (outcome === 'downed' && ragdollPool) {
            spawnShotRagdoll({
              ragdollPool, world, kind: 'ped', target: hit.target,
              hitZone: hit.zone, weaponId: fired.weaponId,
              rayDx: ray.dx, rayDy: ray.dy, rayDz: ray.dz, qualityTier,
            });
          }
          if (outcome !== 'ignored') {
            if (saveSettings.blood === 'off') {
              world.combatFx?.spawnImpactDust(hit.hitX, Math.max(0.08, hit.hitY), hit.hitZ, 0.34);
            } else {
              world.spawnBloodHit?.(hit.hitX, hit.hitY, hit.hitZ, hit.target.y, ray.dx, ray.dz, hit.zone === 'head' ? 1.15 : 1.0);
            }
          }
        } else if (hit.hitType === 'police') {
          const outcome = applyOfficerShotDamage(hit.target, fired.damage * hit.damageMult, player.x, player.z);
          if (outcome === 'downed' && ragdollPool) {
            spawnShotRagdoll({
              ragdollPool, world, kind: 'police', target: hit.target,
              hitZone: hit.zone, weaponId: fired.weaponId,
              rayDx: ray.dx, rayDy: ray.dy, rayDz: ray.dz, qualityTier,
            });
          }
          if (outcome !== 'ignored') {
            if (saveSettings.blood === 'off') {
              world.combatFx?.spawnImpactDust(hit.hitX, Math.max(0.08, hit.hitY), hit.hitZ, 0.34);
            } else {
              world.spawnBloodHit?.(hit.hitX, hit.hitY, hit.hitZ, hit.target.y, ray.dx, ray.dz, hit.zone === 'head' ? 1.15 : 1.0);
            }
          }
        } else if (hit.hitType === 'hostile') {
          const outcome = applyHostileShotDamage(hit.target, fired.damage * hit.damageMult, player.x, player.z);
          if (outcome === 'downed' && ragdollPool) {
            spawnShotRagdoll({
              ragdollPool, world, kind: 'hostile', target: hit.target,
              hitZone: hit.zone, weaponId: fired.weaponId,
              rayDx: ray.dx, rayDy: ray.dy, rayDz: ray.dz, qualityTier,
            });
          }
          if (outcome !== 'ignored') {
            if (saveSettings.blood === 'off') {
              world.combatFx?.spawnImpactDust(hit.hitX, Math.max(0.08, hit.hitY), hit.hitZ, 0.34);
            } else {
              world.spawnBloodHit?.(hit.hitX, hit.hitY, hit.hitZ, hit.target.y, ray.dx, ray.dz, hit.zone === 'head' ? 1.15 : 1.0);
            }
          }
        } else if (hit.hitType === 'clerk') {
          const clerkHit = onClerkShot ? onClerkShot(hit, ray, fired) : false;
          if (clerkHit) {
            if (saveSettings.blood === 'off') {
              world.combatFx?.spawnImpactDust(hit.hitX, Math.max(0.08, hit.hitY), hit.hitZ, 0.34);
            } else {
              world.spawnBloodHit?.(hit.hitX, hit.hitY, hit.hitZ, hit.target.y, ray.dx, ray.dz, hit.zone === 'head' ? 1.15 : 1.0);
            }
          }
        }
        if (crimes && wanted) {
          reportPlayerShotCrime(
            crimes, wanted, hit, ray.ox, ray.oy, ray.oz, ray.dx, ray.dy, ray.dz,
            fired.range, pedestrians, police, world.buildingBoxes
          );
        }
        if (world.combatFx) {
          world.combatFx.spawnMuzzleFlash(ray.ox + ray.dx * 0.22, ray.oy + ray.dy * 0.22, ray.oz + ray.dz * 0.22, fired.weaponId === 'smg' ? 0.48 : 0.36);
          world.combatFx.spawnTracer(ray.ox, ray.oy, ray.oz, hit.hitX, hit.hitY, hit.hitZ);
          if (hit.hitType === 'wall') {
            const puffY = Math.max(0.06, hit.hitY - ray.dy * 0.08);
            world.combatFx.spawnImpactDust(hit.hitX - ray.dx * 0.08, puffY, hit.hitZ - ray.dz * 0.08, 0.42);
          }
        }
      }
    }
  } else if (player.mode === PLAYER_MODES.DRIVING) {
    camState.fov = CAMERA_CONFIG.fov;
    camState.aimBlend = 0;
    stepCarPhysics(car, frameInput, dt, world.obstacles);
    updateChaseCamera(camState, car, dt, world.buildingBoxes, 420, traffic, police);
    onSpeedDisplay(speedToKmh(car.speed));
  } else if (player.mode === PLAYER_MODES.ENTERING) {
    camState.fov = CAMERA_CONFIG.fov;
    camState.aimBlend = 0;
    const alpha = stepPlayerTransition(player, dt, car, world.worldColliders, traffic, police, extraCar);
    const sinH = Math.sin(car.heading), cosH = Math.cos(car.heading);
    blendCameraToTarget(
      camState, player,
      car.x - sinH * CAMERA_CONFIG.followDist, car.y + CAMERA_CONFIG.followHeight, car.z - cosH * CAMERA_CONFIG.followDist,
      car.x + sinH * CAMERA_CONFIG.lookAheadDist, car.y + CAMERA_CONFIG.lookHeight, car.z + cosH * CAMERA_CONFIG.lookAheadDist,
      alpha, world.buildingBoxes, car.x, car.y + 1.3, car.z, null, traffic, car
    );
  } else if (player.mode === PLAYER_MODES.EXITING) {
    camState.fov = CAMERA_CONFIG.fov;
    camState.aimBlend = 0;
    const alpha = stepPlayerTransition(player, dt, car, world.worldColliders, traffic, police, extraCar);
    player.camYaw = car.heading;
    computeOnFootDesiredCamera(player, _camTargetScratch);
    blendCameraToTarget(
      camState, player,
      _camTargetScratch.posX, _camTargetScratch.posY, _camTargetScratch.posZ,
      _camTargetScratch.lookX, _camTargetScratch.lookY, _camTargetScratch.lookZ,
      alpha, world.buildingBoxes, player.x, player.y + 1.35, player.z, car, traffic
    );
  }
}
