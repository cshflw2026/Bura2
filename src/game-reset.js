/**
 * Full world reset helper (restart / import / progress wipe).
 * Restores all pure states, pools, cameras, and HUD cleanly without allocations or leaks.
 */

import { SAVE_SEED } from './rng.js';
import { getDefaultSelectedVehicle } from './vehicles.js';
import { resetCarState } from './physics.js';
import { resetPlayerState } from './player.js';
import { spawnCarAtGarage } from './garage.js';
import { createOnFootCameraState } from './camera.js';
import { seedInitialTraffic } from './traffic.js';
import { seedInitialPedestrians } from './pedestrians.js';
import { WANTED_CONFIG, forceWantedCleanAfterWasted } from './wanted.js';
import { resetPoliceState } from './police.js';
import { resetVehicleCollisionState } from './interactions.js';
import { resetDeliveryToIdle } from './delivery.js';
import { createCombatState } from './combat.js';
import { resetRagdollPool } from './ragdoll-pool.js';
import { resetUnstuckState } from './unstuck.js';

function resetPoolArray(pool) {
  if (!pool) return;
  for (let i = 0; i < pool.length; i++) {
    pool[i].active = false;
  }
}

export function performWorldSafeReset({
  keepProgress,
  car,
  player,
  traffic,
  pedestrians,
  wanted,
  crimes,
  police,
  vehCollision,
  delivery,
  combat,
  garage,
  camState,
  unstuck,
  world,
  el,
  inputs,
  lawHud,
  combatHud,
  deliveryHud,
  clearLocationToast,
  syncAllHud,
  ragdollPool,
  missionLoop,
}) {
  if (!keepProgress) {
    garage.ownedVehicles = [getDefaultSelectedVehicle()];
    garage.selectedVehicle = getDefaultSelectedVehicle();
    wanted.walletCents = WANTED_CONFIG.startWalletCents;
    wanted.totalCrimes = 0;
    wanted.totalBusts = 0;
    wanted.totalEscapes = 0;
    wanted.lastFineCents = 0;
  }

  missionLoop?.resetAll(SAVE_SEED);
  if (!keepProgress && missionLoop) {
    // Completed mission IDs are wiped on hard progress reset via save/import callers or explicitly if needed
  }

  forceWantedCleanAfterWasted(wanted);
  resetPoliceState(police, SAVE_SEED);
  resetVehicleCollisionState(vehCollision);
  resetDeliveryToIdle(delivery, !keepProgress, SAVE_SEED);
  Object.assign(combat, createCombatState());

  if (crimes) {
    crimes.speedCooldown = 0;
    crimes.policeCrashCooldown = 0;
    crimes.ramCooldown = 0;
    crimes.pedCooldown = 0;
    crimes.shotPedCooldown = 0;
    crimes.shotPoliceCooldown = 0;
    crimes.lastTriggeredType = null;
    crimes.lastWitnessed = false;
  }

  resetPlayerState(player);
  player.activeCarKind = 'player';

  const sel = garage?.selectedVehicle;
  if (sel) {
    spawnCarAtGarage(car, sel.vehicleId, sel.colorId);
  } else {
    resetCarState(car);
  }
  resetUnstuckState(unstuck, car);

  resetPoolArray(traffic?.pool);
  traffic.activeCount = 0;
  seedInitialTraffic(traffic, { x: player.x, z: player.z }, car, player);

  resetPoolArray(pedestrians?.pool);
  pedestrians.activeCount = 0;
  seedInitialPedestrians(pedestrians, { x: player.x, z: player.z }, world.worldColliders, car, player);

  resetRagdollPool?.(ragdollPool);
  world.combatFx?.reset();
  world.bloodFx?.reset?.();

  Object.assign(camState, createOnFootCameraState(player, world.buildingBoxes, car, traffic));
  inputs?.clear();
  clearLocationToast?.();

  if (el?.speedValue) el.speedValue.textContent = '0';
  if (el?.btnUnstuck) el.btnUnstuck.hidden = true;
  if (el?.locationToast) el.locationToast.hidden = true;

  lawHud?.reset();
  combatHud?.reset();
  deliveryHud?.reset();
  syncAllHud?.(true);
}
