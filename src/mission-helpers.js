/**
 * Pure mission coordinator helpers extracted from mission-loop.js so all modules stay <= 400 lines.
 * Zero DOM dependencies.
 */

import { PLAYER_MODES, canEnterCar, canExitCar, startEnterCar, startExitCar, getGroundHeightAt } from './player.js';
import { createCameraState, createOnFootCameraState } from './camera.js';
import { getLocationAvailability, findNearbyLocation } from './locations.js';
import { WANTED_STATES, forceWantedCleanAfterWasted } from './wanted.js';
import { resetPoliceState, stepPolice } from './police.js';
import { PLAYER_COMBAT_CONFIG } from './combat.js';
import { releasePlayerRagdolls, stepRagdollPool } from './ragdoll-pool.js';
import { resetUnstuckState, stepUnstuckMonitor } from './unstuck.js';
import { stepPlayerAndCombatFrame } from './combat-loop.js';
import { stepTraffic } from './traffic.js';
import { stepPedestrians } from './pedestrians.js';
import { resetCrimeImpactEvents, resolveAllVehicles, resolveCarsVsPedestrians, resolvePlayerVsAgents } from './interactions.js';
import { stepLawSystem } from './hud-wanted.js';
import { stepDelivery } from './delivery.js';
import { MISSION_STATES, STEP_TYPES, getCurrentMissionStep, finishMissionRetry } from './missions.js';
import { MISSION_GIVER, MISSION_ORDER, MISSIONS_BY_ID } from './mission-definitions.js';
import { clearMissionHostiles, setupMissionVehicle } from './mission-actors.js';

export function pickNextMissionDef(missionRuntime, replayCursor = 0) {
  for (let i = 0; i < MISSION_ORDER.length; i++) {
    const id = MISSION_ORDER[i];
    if (!missionRuntime.completedIds.has(id)) return MISSIONS_BY_ID[id];
  }
  const idx = Math.abs(replayCursor) % MISSION_ORDER.length;
  return MISSIONS_BY_ID[MISSION_ORDER[idx]] || MISSIONS_BY_ID.mission_1;
}

export function isNearMissionGiver(player, missionRuntime) {
  if (!player || player.mode !== PLAYER_MODES.ON_FOOT) return false;
  if (missionRuntime && missionRuntime.status !== MISSION_STATES.IDLE) return false;
  const dx = player.x - MISSION_GIVER.x;
  const dz = player.z - MISSION_GIVER.z;
  return dx * dx + dz * dz <= MISSION_GIVER.triggerRadius * MISSION_GIVER.triggerRadius;
}

export function pickNearestEnterableCar(player, garageCar, missionCar) {
  const canGarage = canEnterCar(player, garageCar);
  const canMission = Boolean(missionCar && missionCar.active && canEnterCar(player, missionCar));
  if (!canGarage && !canMission) return null;
  if (canMission && !canGarage) return { car: missionCar, kind: 'mission' };
  if (canGarage && !canMission) return { car: garageCar, kind: 'player' };
  const dG = Math.hypot(player.x - garageCar.x, player.z - garageCar.z);
  const dM = Math.hypot(player.x - missionCar.x, player.z - missionCar.z);
  return dM <= dG ? { car: missionCar, kind: 'mission' } : { car: garageCar, kind: 'player' };
}

export function applyCutsceneCastPose({ def, player, missionActors }) {
  if (!def || !Array.isArray(def.cast)) return;
  for (let i = 0; i < def.cast.length; i++) {
    const c = def.cast[i];
    if (c.id === 'dino') {
      player.mode = PLAYER_MODES.ON_FOOT;
      player.activeCarKind = 'player';
      player.visible = true;
      player.speed = 0;
      player.x = c.x;
      player.y = c.y ?? (getGroundHeightAt(c.x, c.z) ?? 0.12);
      player.z = c.z;
      player.heading = c.heading || 0;
      player.camYaw = player.heading;
    } else if (c.id === 'mara' || c.id === 'owner') {
      const actor = missionActors.cast[c.id];
      actor.active = true;
      actor.x = c.x;
      actor.y = c.y ?? 0.12;
      actor.z = c.z;
      actor.heading = c.heading || 0;
    } else if (c.id.startsWith('ambush_')) {
      const idx = Number(c.id.split('_')[1]);
      const h = missionActors.hostiles[idx];
      if (h) {
        h.active = true; h.state = 'ACTIVE'; h.hp = h.maxHp;
        h.x = c.x; h.y = c.y ?? 0.12; h.z = c.z; h.heading = c.heading || 0;
        h.armRaiseT = c.pose === 'aim' ? 1 : 0; h.ragdollActive = false;
      }
    }
  }
}

export function restoreGameplayCamera({ player, activeCar, camState, world, traffic, inputs }) {
  if (player.mode === PLAYER_MODES.DRIVING && activeCar) {
    Object.assign(camState, createCameraState(activeCar));
  } else {
    Object.assign(camState, createOnFootCameraState(player, world.buildingBoxes, activeCar, traffic));
  }
  inputs?.clear();
}

export function applyRetryCheckpointState({
  cp, mission, missionCar, missionActors, player, police, wanted, combat,
  world, combatHud, lawHud, unstuck, ragdollPool, camState, traffic, inputs, activeCar,
}) {
  releasePlayerRagdolls?.(ragdollPool);
  clearMissionHostiles(missionActors);
  forceWantedCleanAfterWasted(wanted);
  resetPoliceState(police);
  world.combatFx?.reset();
  combat.wasted = false;
  combat.wastedTimer = 0;
  combat.health = PLAYER_COMBAT_CONFIG.maxHealth;
  combat.flashAlpha = 0;
  combatHud?.reset();
  lawHud?.reset();

  if (cp?.vehicle) setupMissionVehicle(missionCar, cp.vehicle);
  if (cp?.player) {
    const pm = cp.player;
    player.x = pm.x;
    player.y = pm.y ?? (getGroundHeightAt(pm.x, pm.z) ?? 0.12);
    player.z = pm.z;
    player.heading = pm.heading ?? Math.PI;
    player.camYaw = player.heading;
    player.speed = 0;
    player.ragdollActive = false;
    const driveMission = pm.mode === 'DRIVING' && missionCar.active;
    player.mode = driveMission ? PLAYER_MODES.DRIVING : PLAYER_MODES.ON_FOOT;
    player.activeCarKind = driveMission ? 'mission' : 'player';
    player.visible = !driveMission;
  }

  if (mission.missionId === 'mission_1') {
    missionActors.crate.visible = mission.stepIndex <= 2;
    const pat = mission.missionDef?.patrolCruiser;
    if (pat && police?.cruisers?.[0]) {
      const u = police.cruisers[0];
      u.active = true; u.x = pat.x; u.y = 0; u.z = pat.z; u.heading = pat.heading || 0; u.speed = 9.0;
      police.ambientPatrol.active = true;
      police.ambientPatrol.routeNodes = pat.routeNodes;
      police.ambientPatrol.nodeIdx = 1;
    }
  } else if (mission.missionId === 'mission_2') {
    missionActors.cast.owner.active = mission.stepIndex <= 2;
  }

  finishMissionRetry(mission);
  restoreGameplayCamera({ player, activeCar: activeCar(), camState, world, traffic, inputs });
  resetUnstuckState(unstuck, activeCar());
}

export function resolveMissionTargetPoint(mission, missionCar, missionActors) {
  if (mission.status === MISSION_STATES.IDLE) {
    return { x: MISSION_GIVER.x, z: MISSION_GIVER.z, showBeacon: true };
  }
  const step = getCurrentMissionStep(mission);
  if (!step) return null;
  if (step.type === STEP_TYPES.ELIMINATE) {
    for (let i = 0; i < missionActors.hostiles.length; i++) {
      const h = missionActors.hostiles[i];
      if (h.active && h.state !== 'DOWNED') return { x: h.x, z: h.z, showBeacon: false };
    }
    return null;
  }
  if (step.type === STEP_TYPES.GET_IN_VEHICLE && missionCar.active) {
    return { x: missionCar.x, z: missionCar.z, showBeacon: true };
  }
  if (step.target) {
    return {
      x: step.target.x,
      z: step.target.z,
      showBeacon: step.type !== STEP_TYPES.LOSE_WANTED && step.type !== STEP_TYPES.SPEAK,
    };
  }
  return null;
}

export function resolveContextUiKeys({
  player, garageCar, missionCar, wanted, delivery, mission, missionLoop, activitiesLoop = null, toastTimer, blockedToastKey, tFn, lang,
}) {
  let label = '';
  let inactive = false;
  let reasonKey = '';
  const activeDrive = missionLoop.getActiveDriveCar();
  if (player.mode === PLAYER_MODES.ON_FOOT) {
    const enterPick = pickNearestEnterableCar(player, garageCar, missionCar);
    if (enterPick) {
      label = tFn(lang, 'enterCar');
    } else if (missionLoop.canTalkToGiver()) {
      const talkBlocked = wanted.status !== WANTED_STATES.CLEAN || delivery.status !== 'IDLE';
      label = tFn(lang, 'missionStartPrompt');
      inactive = talkBlocked;
      if (talkBlocked) reasonKey = wanted.status !== WANTED_STATES.CLEAN ? 'locationBlockedWanted' : 'locationBlockedDelivery';
    } else {
      const actCtx = activitiesLoop?.resolveContext({ player, activeCar: activeDrive, wanted, delivery, mission });
      if (actCtx) {
        label = tFn(lang, actCtx.labelKey);
        inactive = actCtx.inactive;
        if (inactive) reasonKey = actCtx.reasonKey;
      } else {
        const nearby = findNearbyLocation(player, wanted, delivery, mission);
        if (nearby) {
          label = tFn(lang, nearby.location.id === 'dealership' ? 'openDealership' : 'openGarage');
          inactive = !nearby.available;
          if (!nearby.available) reasonKey = nearby.reasonKey;
        }
      }
    }
  } else if (player.mode === PLAYER_MODES.DRIVING) {
    const actCtx = activitiesLoop?.resolveContext({ player, activeCar: activeDrive, wanted, delivery, mission });
    if (actCtx && actCtx.kind === 'race') {
      label = tFn(lang, actCtx.labelKey);
      inactive = actCtx.inactive;
      if (inactive) reasonKey = actCtx.reasonKey;
    } else if (canExitCar(player, activeDrive)) {
      label = tFn(lang, 'exitCar');
    }
  }
  const avail = getLocationAvailability(wanted, delivery, mission);
  const toastKey = reasonKey || (toastTimer > 0 ? (blockedToastKey || avail.reasonKey) : '');
  return { label, inactive, toastKey, avail };
}

export function executeContextInteraction({
  player, garageCar, missionCar, wanted, delivery, mission, missionLoop,
  activitiesLoop = null, contractsUI = null,
  camState, world, traffic, police, dealershipUI, garageUI,
  onToast, refreshHudMode, inputs,
}) {
  let started = false;
  if (player.mode === PLAYER_MODES.ON_FOOT) {
    const pick = pickNearestEnterableCar(player, garageCar, missionCar);
    if (pick) {
      player.activeCarKind = pick.kind;
      started = startEnterCar(player, pick.car, camState);
      if (!started) player.activeCarKind = 'player';
    } else if (missionLoop.canTalkToGiver()) {
      const res = missionLoop.offerFromGiver();
      if (res === true) return true;
      if (res === 'blocked_wanted' || res === 'blocked_delivery') {
        onToast(res === 'blocked_wanted' ? 'locationBlockedWanted' : 'locationBlockedDelivery');
        refreshHudMode(true);
        return false;
      }
    } else {
      const actRes = activitiesLoop?.executeContext({
        player, activeCar: missionLoop.getActiveDriveCar(), wanted, delivery, mission, contractsUI, onToast, refreshHudMode, inputs,
      });
      if (actRes !== null && actRes !== undefined) return actRes;
      const nearby = findNearbyLocation(player, wanted, delivery, mission);
      if (nearby) {
        if (nearby.available) {
          inputs.clear();
          if (nearby.location.id === 'dealership') dealershipUI.open();
          else garageUI.open();
          return true;
        }
        onToast(nearby.reasonKey);
        refreshHudMode(true);
        return false;
      }
    }
  } else if (player.mode === PLAYER_MODES.DRIVING) {
    const activeDrive = missionLoop.getActiveDriveCar();
    const actRes = activitiesLoop?.executeContext({
      player, activeCar: activeDrive, wanted, delivery, mission, contractsUI, onToast, refreshHudMode, inputs,
    });
    if (actRes !== null && actRes !== undefined) return actRes;
    started = startExitCar(player, activeDrive, camState, world.worldColliders, traffic, police);
    if (started && player.mode === PLAYER_MODES.ON_FOOT) player.activeCarKind = 'player';
  }
  if (started) { inputs.clear(); refreshHudMode(true); }
  return started;
}

const _extraCars = [null];
const _lockedDriveInput = { moveX: 0, moveY: 0, sprint: false, aim: false, fire: false, reloadPressed: false, switchPressed: false, steer: 0, throttle: 0, brake: 0, steerSensitivity: 100, lookDeltaYaw: 0, lookDeltaPitch: 0 };
export function stepWorldSimulationFrame({
  dt, player, missionLoop, missionActors, activitiesLoop = null, camState, frameInput, bustedLock, combat, shotRng,
  world, traffic, pedestrians, police, wanted, crimes, saveSettings, ragdollPool, qualityTier,
  onSpeedDisplay, vehCollision, onCarRagdollHit, inputs, lawHud, refreshHudMode, combatHud,
  delivery, garage, onPersistWallet, unstuck, el, mission,
}) {
  const activeCar = missionLoop.getActiveDriveCar();
  const extraCar = missionLoop.getOtherParkedCar();
  _extraCars[0] = extraCar;
  const effInput = (player.mode === PLAYER_MODES.DRIVING && activitiesLoop?.isRaceCountdown()) ? _lockedDriveInput : frameInput;
  const clerks = activitiesLoop ? activitiesLoop.getClerks() : null;
  const onClerkShot = activitiesLoop
    ? (hit, ray, fired) => activitiesLoop.handleClerkShotHit(hit, ray, fired, { wanted, ragdollPool, world, qualityTier })
    : null;
  stepPlayerAndCombatFrame({
    dt, player, car: activeCar, camState, frameInput: effInput, bustedLock, combat, shotRng,
    world, traffic, pedestrians, police, wanted, crimes, saveSettings,
    ragdollPool, qualityTier, hostiles: missionActors.hostiles, extraCar, clerks, onClerkShot, onSpeedDisplay,
  });
  const focus = { x: player.mode === PLAYER_MODES.DRIVING ? activeCar.x : player.x, z: player.mode === PLAYER_MODES.DRIVING ? activeCar.z : player.z };
  resetCrimeImpactEvents(crimes.impactEvents);
  stepTraffic(traffic, dt, focus, activeCar, player, pedestrians, police);
  stepPedestrians(pedestrians, dt, focus, world.worldColliders, activeCar, player, traffic);
  const policeObs = stepPolice(police, dt, wanted, player, activeCar, world.worldColliders, traffic, camState, pedestrians);
  const vehs = activitiesLoop ? activitiesLoop.getVehiclesForCollision(extraCar) : (extraCar ? _extraCars : null);
  resolveAllVehicles({ state: vehCollision, dt, playerCar: activeCar, traffic, police, vehicles: vehs, outEvents: crimes.impactEvents });
  resolveCarsVsPedestrians(activeCar, traffic, pedestrians, crimes.impactEvents, police, onCarRagdollHit, extraCar, missionActors.hostiles);
  resolvePlayerVsAgents(player, traffic, pedestrians, police, activeCar, extraCar);
  const lawOutcome = stepLawSystem({
    dt, wanted, crimes, police, player, car: activeCar, pedestrians, traffic, world, camState, inputs, lawHud, refreshHudMode,
    combat, combatHud, delivery, garage, mission, policeObs, ragdollPool, qualityTier,
    onPlayerHit: (sx, sz) => combatHud.pushHitIndicator(sx - player.x, sz - player.z), onPersistWallet,
  });
  if (lawOutcome) missionLoop.notifyLawOutcome(lawOutcome);
  stepRagdollPool(ragdollPool, dt, world.worldColliders, activeCar, traffic, police, qualityTier);
  stepDelivery(delivery, dt, player, activeCar, wanted, mission.status !== 'IDLE');
  activitiesLoop?.step(dt, { player, activeCar, wanted, combat, crimes, mission, delivery });
  const canUnstuck = stepUnstuckMonitor(unstuck, activeCar, effInput, dt, player.mode === PLAYER_MODES.DRIVING && !bustedLock);
  if (el.btnUnstuck && el.btnUnstuck.hidden === canUnstuck) el.btnUnstuck.hidden = !canUnstuck;
}
