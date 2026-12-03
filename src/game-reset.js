/**
 * Safe-start world reset helper extracted from main.js to keep main.js well below 400 lines.
 */

import { SAVE_SEED } from './rng.js';
import { resetCarState } from './physics.js';
import { resetPlayerState } from './player.js';
import { createOnFootCameraState } from './camera.js';
import { spawnCarAtGarage } from './garage.js';
import { getDefaultSelectedVehicle } from './vehicles.js';
import { resetUnstuckState } from './unstuck.js';
import { createTrafficState, seedInitialTraffic } from './traffic.js';
import { resetIntersectionMutexState } from './traffic-mutex.js';
import { createPedestrianState, seedInitialPedestrians } from './pedestrians.js';
import { createWantedState } from './wanted.js';
import { createCrimeDetectorState } from './crimes.js';
import { resetPoliceState } from './police.js';
import { resetVehicleCollisionState } from './interactions.js';
import { resetDeliveryToIdle } from './delivery.js';
import { createCombatState } from './combat.js';
import { resetRagdollPool } from './ragdoll-pool.js';

function resetPoolInPlace(state, fresh) {
  for (let i = 0; i < state.pool.length; i++) Object.assign(state.pool[i], fresh.pool[i]);
  state.rng = fresh.rng;
  state.activeCount = 0;
}

export function performWorldSafeReset({
  keepProgress,
  car, player, traffic, pedestrians, wanted, crimes, police, vehCollision,
  delivery, combat, garage, camState, unstuck, world, el, inputs,
  lawHud, combatHud, deliveryHud, clearLocationToast, syncAllHud, ragdollPool = null,
  missionLoop = null,
}) {
  const savedWallet = wanted.walletCents;
  const savedDelivery = {
    simTime: delivery.simTime,
    runsCompleted: delivery.runsCompleted,
    runsFailed: delivery.runsFailed,
    completedSimTimes: delivery.completedSimTimes.slice(),
  };

  resetCarState(car);
  resetPlayerState(player);
  missionLoop?.resetAll(SAVE_SEED);
  resetPoolInPlace(traffic, createTrafficState(SAVE_SEED));
  resetIntersectionMutexState(traffic.mutex);
  resetPoolInPlace(pedestrians, createPedestrianState(SAVE_SEED));
  Object.assign(wanted, createWantedState());
  Object.assign(crimes, createCrimeDetectorState());
  resetPoliceState(police, SAVE_SEED);
  resetVehicleCollisionState(vehCollision);
  resetDeliveryToIdle(delivery, true, SAVE_SEED);

  if (keepProgress) {
    wanted.walletCents = savedWallet;
    Object.assign(delivery, savedDelivery);
    combat.health = 100;
    combat.wasted = false;
    combat.wastedTimer = 0;
    combat.flashAlpha = 0;
  } else {
    garage.ownedVehicles = [getDefaultSelectedVehicle()];
    garage.selectedVehicle = getDefaultSelectedVehicle();
    Object.assign(combat, createCombatState());
  }

  spawnCarAtGarage(car, garage.selectedVehicle.vehicleId, garage.selectedVehicle.colorId);
  clearLocationToast();
  lawHud.reset();
  combatHud.reset();
  deliveryHud.reset();
  seedInitialTraffic(traffic, { x: player.x, z: player.z }, car, player);
  seedInitialPedestrians(pedestrians, { x: player.x, z: player.z }, world.worldColliders, car, player);
  Object.assign(camState, createOnFootCameraState(player, world.buildingBoxes, car, traffic));
  resetUnstuckState(unstuck, car);
  resetRagdollPool(ragdollPool);
  inputs.clear();
  world.combatFx?.reset();
  world.bloodFx?.reset();
  if (el.btnUnstuck) el.btnUnstuck.hidden = true;
  syncAllHud(true);
}
