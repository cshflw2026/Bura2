import { detectInitialLang, t } from './i18n.js';
import { getDefaultSelectedVehicle } from './vehicles.js';
import { findNearbyLocation, getLocationAvailability } from './locations.js';
import { spawnCarAtGarage } from './garage.js';
import { createCarState, resetCarState, stepCarPhysics, speedToKmh } from './physics.js';
import { PLAYER_MODES, createPlayerState, resetPlayerState, canEnterCar, canExitCar, startEnterCar, startExitCar, stepPlayerOnFoot, stepPlayerTransition } from './player.js';
import { CAMERA_CONFIG, createCameraState, createOnFootCameraState, updateChaseCamera, updateOnFootCamera, computeOnFootDesiredCamera, blendCameraToTarget } from './camera.js';
import { DEFAULT_ROAD_GRAPH } from './road-graph.js';
import { createUnstuckState, resetUnstuckState, stepUnstuckMonitor, recoverCarToNearestLane } from './unstuck.js';
import { createHarborScene } from './scene.js';
import { createInputController } from './touch-controls.js';
import { SAVE_SEED } from './rng.js';
import { createTrafficState, seedInitialTraffic, stepTraffic } from './traffic.js';
import { resetIntersectionMutexState } from './traffic-mutex.js';
import { createPedestrianState, seedInitialPedestrians, stepPedestrians } from './pedestrians.js';
import { resetCrimeImpactEvents, resolvePlayerCarVsTraffic, resolveCarsVsPedestrians, resolvePlayerCarVsPolice, resolvePlayerVsAgents } from './interactions.js';
import { createWantedState, WANTED_STATES } from './wanted.js';
import { createCrimeDetectorState } from './crimes.js';
import { createPoliceState, resetPoliceState } from './police.js';
import { createDeliveryState, resetDeliveryToIdle, stepDelivery } from './delivery.js';
import { createDeliveryHudController } from './hud-delivery.js';
import { createDealershipController } from './hud-dealership.js';
import { createGarageController } from './hud-garage.js';
import { createMinimapController } from './hud-minimap.js';
import { bindSaveLifecycle, createInstallHelper, createSettingsController } from './hud-settings.js';
import { advancePlayTimeMs, applySaveToGameState, createDefaultSaveData, extractSaveSnapshot } from './save-schema.js';
import { createSaveStorageAdapter } from './save-storage.js';
import { collectHudElements, applyHudTranslations, createLawHudController, stepLawSystem } from './hud-wanted.js';

const params = new URLSearchParams(window.location.search);
const isDebug = params.has('debug');

let currentLang = detectInitialLang();
let paused = false;

const el = collectHudElements();
const _camTargetScratch = { posX: 0, posY: 0, posZ: 0, lookX: 0, lookY: 0, lookZ: 0 };
const _zeroInput = { moveX: 0, moveY: 0, sprint: false, steer: 0, throttle: 0, brake: 0, lookDeltaYaw: 0, lookDeltaPitch: 0 };
const applyTranslations = (isNight) => applyHudTranslations(el, currentLang, isNight);
const installHelper = createInstallHelper(el);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
  });
}

function resetPoolInPlace(state, fresh) {
  for (let i = 0; i < state.pool.length; i++) Object.assign(state.pool[i], fresh.pool[i]);
  state.rng = fresh.rng;
  state.activeCount = 0;
}

async function boot() {
  const saveAdapter = createSaveStorageAdapter();
  const initialSave = saveAdapter.load().saveData;
  let saveSettings = initialSave ? { ...initialSave.settings } : createDefaultSaveData({ lang: currentLang }).settings;
  let playTimeMs = initialSave ? initialSave.playTimeMs : 0;
  currentLang = saveSettings.lang;
  applyTranslations(false);
  installHelper.updateUI();

  const world = await createHarborScene(el.canvas);
  const car = createCarState();
  const player = createPlayerState();
  const traffic = createTrafficState(SAVE_SEED);
  const pedestrians = createPedestrianState(SAVE_SEED);
  const wanted = createWantedState();
  const crimes = createCrimeDetectorState();
  const police = createPoliceState(SAVE_SEED);
  const delivery = createDeliveryState(SAVE_SEED);
  const garage = { ownedVehicles: [getDefaultSelectedVehicle()], selectedVehicle: getDefaultSelectedVehicle() };
  const unstuck = createUnstuckState(car);
  if (initialSave) {
    applySaveToGameState(initialSave, { wanted, delivery, garage });
    spawnCarAtGarage(car, garage.selectedVehicle.vehicleId, garage.selectedVehicle.colorId);
  }
  const lawHud = createLawHudController(el);
  const deliveryHud = createDeliveryHudController();
  const minimap = createMinimapController(document.getElementById('minimap'));
  minimap.setLang(currentLang);
  seedInitialTraffic(traffic, { x: player.x, z: player.z }, car, player);
  seedInitialPedestrians(pedestrians, { x: player.x, z: player.z }, world.worldColliders, car, player);
  const camState = createOnFootCameraState(player, world.buildingBoxes, car, traffic);
  if (params.get('mode') === 'night') { world.setNightMode(true); applyTranslations(true); }

  let inputs = null;
  let lastUiKey = '';
  let locationToastTimer = 0;

  function buildSnapshot() {
    saveSettings.lang = currentLang;
    return extractSaveSnapshot({
      seed: SAVE_SEED, playTimeMs, wanted, delivery, settings: saveSettings,
      ownedVehicles: garage.ownedVehicles, selectedVehicle: garage.selectedVehicle,
    });
  }
  const { syncWarning: syncSaveWarning, stepAutosave } = bindSaveLifecycle(el, saveAdapter, buildSnapshot, () => currentLang, wanted, delivery, playTimeMs);
  const flushAndSync = () => { saveAdapter.flushNow(performance.now(), buildSnapshot); syncSaveWarning(); };

  let dealershipUI = null;
  let garageUI = null;
  const isAnyModalOpen = () => paused || Boolean(dealershipUI?.isOpen()) || Boolean(garageUI?.isOpen());
  function syncModalVisibility() {
    const open = isAnyModalOpen();
    el.hud.hidden = open;
    if (open && inputs) inputs.clear();
  }

  dealershipUI = createDealershipController({
    getLang: () => currentLang, getWanted: () => wanted, getDelivery: () => delivery, getGarage: () => garage,
    onPurchaseSuccess: () => { lawHud.sync(wanted, currentLang, true); flushAndSync(); },
    onModalChange: () => syncModalVisibility(),
  });
  garageUI = createGarageController({
    getLang: () => currentLang, getWanted: () => wanted, getDelivery: () => delivery, getGarage: () => garage, getCar: () => car,
    onVehicleSelected: () => {
      spawnCarAtGarage(car, garage.selectedVehicle.vehicleId, garage.selectedVehicle.colorId);
      resetUnstuckState(unstuck, car);
      flushAndSync();
    },
    onModalChange: () => syncModalVisibility(),
  });

  function refreshHudMode(force = false) {
    let contextLabel = '';
    let contextInactive = false;
    let blockedReasonKey = '';
    if (player.mode === PLAYER_MODES.ON_FOOT && canEnterCar(player, car)) {
      contextLabel = t(currentLang, 'enterCar');
    } else if (player.mode === PLAYER_MODES.ON_FOOT) {
      const nearby = findNearbyLocation(player, wanted, delivery);
      if (nearby) {
        contextLabel = t(currentLang, nearby.location.id === 'dealership' ? 'openDealership' : 'openGarage');
        contextInactive = !nearby.available;
        if (!nearby.available) blockedReasonKey = nearby.reasonKey;
      }
    } else if (player.mode === PLAYER_MODES.DRIVING && canExitCar(player, car)) {
      contextLabel = t(currentLang, 'exitCar');
    }
    const showToastKey = blockedReasonKey || (locationToastTimer > 0 ? getLocationAvailability(wanted, delivery).reasonKey : '');
    const uiKey = `${player.mode}|${contextLabel}|${contextInactive ? 1 : 0}|${showToastKey}|${currentLang}`;
    if (force || uiKey !== lastUiKey) {
      lastUiKey = uiKey;
      inputs.syncModeUI(player.mode, contextLabel, contextInactive);
      if (el.locationToast) {
        el.locationToast.hidden = !showToastKey;
        if (showToastKey) el.locationToast.textContent = t(currentLang, showToastKey);
      }
    }
  }

  function handleContextAction() {
    if (isAnyModalOpen()) return false;
    let started = false;
    if (player.mode === PLAYER_MODES.ON_FOOT) {
      started = startEnterCar(player, car, camState);
      if (!started) {
        const nearby = findNearbyLocation(player, wanted, delivery);
        if (nearby) {
          if (nearby.available) {
            inputs.clear();
            if (nearby.location.id === 'dealership') dealershipUI.open();
            else garageUI.open();
            return true;
          }
          locationToastTimer = 2.4;
          refreshHudMode(true);
          return false;
        }
      }
    } else if (player.mode === PLAYER_MODES.DRIVING) {
      started = startExitCar(player, car, camState, world.worldColliders, traffic);
    }
    if (started) { inputs.clear(); refreshHudMode(true); }
    return started;
  }

  function syncAllHud(force = false) {
    const avail = getLocationAvailability(wanted, delivery);
    refreshHudMode(force);
    lawHud.sync(wanted, currentLang, force);
    deliveryHud.sync(delivery, player, car, camState, currentLang, force);
    minimap.sync(player, car, camState, delivery, police, avail);
    return avail;
  }

  function resetWorldToSafeStart(keepProgress) {
    const savedWallet = wanted.walletCents;
    const savedDelivery = { simTime: delivery.simTime, runsCompleted: delivery.runsCompleted, runsFailed: delivery.runsFailed, completedSimTimes: delivery.completedSimTimes.slice() };
    resetCarState(car);
    resetPlayerState(player);
    resetPoolInPlace(traffic, createTrafficState(SAVE_SEED));
    resetIntersectionMutexState(traffic.mutex);
    resetPoolInPlace(pedestrians, createPedestrianState(SAVE_SEED));
    Object.assign(wanted, createWantedState());
    Object.assign(crimes, createCrimeDetectorState());
    resetPoliceState(police, SAVE_SEED);
    resetDeliveryToIdle(delivery, true, SAVE_SEED);
    if (keepProgress) { wanted.walletCents = savedWallet; Object.assign(delivery, savedDelivery); }
    else { garage.ownedVehicles = [getDefaultSelectedVehicle()]; garage.selectedVehicle = getDefaultSelectedVehicle(); }
    spawnCarAtGarage(car, garage.selectedVehicle.vehicleId, garage.selectedVehicle.colorId);
    locationToastTimer = 0;
    lawHud.reset();
    deliveryHud.reset();
    seedInitialTraffic(traffic, { x: player.x, z: player.z }, car, player);
    seedInitialPedestrians(pedestrians, { x: player.x, z: player.z }, world.worldColliders, car, player);
    Object.assign(camState, createOnFootCameraState(player, world.buildingBoxes, car, traffic));
    resetUnstuckState(unstuck, car);
    inputs.clear();
    if (el.btnUnstuck) el.btnUnstuck.hidden = true;
    syncAllHud(true);
  }

  const settingsUI = createSettingsController({
    getLang: () => currentLang, getSettings: () => saveSettings, getSnapshot: buildSnapshot,
    onLanguageToggle: () => {
      currentLang = currentLang === 'hr' ? 'en' : 'hr';
      saveSettings.lang = currentLang;
      try { localStorage.setItem('lukavala_lang', currentLang); } catch { /* ignore */ }
      applyTranslations(world.getNightMode());
      dealershipUI.syncUI();
      garageUI.syncUI();
      minimap.setLang(currentLang);
      syncAllHud(true);
      flushAndSync();
    },
    onSoundToggle: () => { saveSettings.sound = !saveSettings.sound; flushAndSync(); },
    onImportSave: (data) => {
      playTimeMs = data.playTimeMs;
      saveSettings = { ...data.settings };
      currentLang = saveSettings.lang;
      try { localStorage.setItem('lukavala_lang', currentLang); } catch { /* ignore */ }
      resetWorldToSafeStart(false);
      applySaveToGameState(data, { wanted, delivery, garage });
      spawnCarAtGarage(car, garage.selectedVehicle.vehicleId, garage.selectedVehicle.colorId);
      applyTranslations(world.getNightMode());
      minimap.setLang(currentLang);
      syncAllHud(true);
      saveAdapter.writeNow(buildSnapshot(), performance.now());
      syncSaveWarning();
    },
    onResetProgress: () => {
      saveAdapter.clearSave();
      playTimeMs = 0;
      saveSettings = createDefaultSaveData({ lang: currentLang }).settings;
      resetWorldToSafeStart(false);
      saveAdapter.writeNow(buildSnapshot(), performance.now());
      syncSaveWarning();
    },
  });

  function setPaused(nextPaused) {
    paused = nextPaused;
    if (paused) { dealershipUI.close(); garageUI.close(); }
    el.pauseModal.hidden = !paused;
    syncModalVisibility();
    if (paused) { settingsUI.showMain(); installHelper.updateUI(); }
  }

  inputs = createInputController(el, handleContextAction, () => {
    if (dealershipUI.isOpen()) dealershipUI.close();
    else if (garageUI.isOpen()) garageUI.close();
    else setPaused(!paused);
  });
  el.btnPause.addEventListener('click', () => setPaused(true));
  el.btnResume.addEventListener('click', () => setPaused(false));
  el.btnRestart.addEventListener('click', () => { resetWorldToSafeStart(true); setPaused(false); });
  el.btnLighting.addEventListener('click', () => {
    const nextNight = !world.getNightMode();
    world.setNightMode(nextNight);
    applyTranslations(nextNight);
    settingsUI.syncUI();
    refreshHudMode(true);
  });
  el.btnUnstuck?.addEventListener('click', () => {
    if (isAnyModalOpen() || player.mode !== PLAYER_MODES.DRIVING) return;
    recoverCarToNearestLane(car, DEFAULT_ROAD_GRAPH, world.buildingBoxes, unstuck);
    Object.assign(camState, createCameraState(car));
    if (el.btnUnstuck) el.btnUnstuck.hidden = true;
    el.speedValue.textContent = '0';
    lastSpeedDisplayed = 0;
    inputs.clear();
  });

  window.addEventListener('resize', () => world.resize());
  window.addEventListener('blur', () => inputs.clear());
  if (isDebug) el.debugOverlay.hidden = false;

  let renderCount = 0;
  window.__LUKA_VALA__ = {
    getCar: () => car, getPlayer: () => player, getTraffic: () => traffic, getPedestrians: () => pedestrians,
    getPolice: () => police, getWanted: () => wanted, getDelivery: () => delivery, getGarage: () => garage,
    getMode: () => player.mode, getCamera: () => camState, getBuildingBoxes: () => world.buildingBoxes,
    getNightMode: () => world.getNightMode(), getRenderCount: () => renderCount,
    getRenderStats: () => ({ ...world.renderer.info.render }),
    getChunkStats: () => (world.getChunkStats ? world.getChunkStats() : null),
    getPlayTimeMs: () => playTimeMs, getSaveSnapshot: buildSnapshot, flushSaveNow: flushAndSync,
    simulateStorageFailure: (fail) => { saveAdapter.setSimulatedFailure(fail); syncSaveWarning(); },
    enterOrExit: handleContextAction, setNightMode: (night) => { world.setNightMode(night); applyTranslations(night); },
    setPaused, openDealership: () => dealershipUI.open(), openGarage: () => garageUI.open(),
    closeModals: () => { dealershipUI.close(); garageUI.close(); setPaused(false); },
  };

  let lastTime = performance.now();
  const startTime = lastTime;
  let emaFrameMs = 16.6;
  let lastSpeedDisplayed = -1;
  let debugAccum = 0;

  settingsUI.syncUI();
  syncSaveWarning();
  const initAvail = syncAllHud(true);
  world.syncFrame(car, player, traffic, pedestrians, police, camState, 0, 0, delivery, initAvail);
  world.render();
  el.loadingOverlay.hidden = true;
  el.hud.hidden = false;
  const scheduleNext = () => (world.isSoftwareGl ? world.afterDraw(tick) : requestAnimationFrame(tick));

  function tick() {
    const now = performance.now();
    const rawDtMs = now - lastTime;
    lastTime = now;
    const dt = Math.min(0.05, Math.max(0.001, rawDtMs * 0.001));
    const elapsed = (now - startTime) * 0.001;
    const modalOpen = isAnyModalOpen();

    if (!modalOpen) {
      playTimeMs = advancePlayTimeMs(playTimeMs, rawDtMs);
      if (locationToastTimer > 0) locationToastTimer = Math.max(0, locationToastTimer - dt);
      const bustedLock = wanted.status === WANTED_STATES.BUSTED;
      const frameInput = bustedLock ? _zeroInput : inputs.sample();
      if (player.mode === PLAYER_MODES.ON_FOOT) {
        stepPlayerOnFoot(player, frameInput, dt, car, world.worldColliders);
        updateOnFootCamera(camState, player, dt, world.buildingBoxes, 420, car, traffic, police);
      } else if (player.mode === PLAYER_MODES.DRIVING) {
        stepCarPhysics(car, frameInput, dt, world.obstacles);
        updateChaseCamera(camState, car, dt, world.buildingBoxes, 420, traffic, police);
        const kmh = speedToKmh(car.speed);
        if (kmh !== lastSpeedDisplayed) { lastSpeedDisplayed = kmh; el.speedValue.textContent = String(kmh); }
      } else if (player.mode === PLAYER_MODES.ENTERING) {
        const alpha = stepPlayerTransition(player, dt, car, world.worldColliders);
        const sinH = Math.sin(car.heading), cosH = Math.cos(car.heading);
        blendCameraToTarget(camState, player, car.x - sinH * CAMERA_CONFIG.followDist, car.y + CAMERA_CONFIG.followHeight, car.z - cosH * CAMERA_CONFIG.followDist, car.x + sinH * CAMERA_CONFIG.lookAheadDist, car.y + CAMERA_CONFIG.lookHeight, car.z + cosH * CAMERA_CONFIG.lookAheadDist, alpha, world.buildingBoxes, car.x, car.y + 1.3, car.z, null, traffic, car);
      } else if (player.mode === PLAYER_MODES.EXITING) {
        const alpha = stepPlayerTransition(player, dt, car, world.worldColliders);
        player.camYaw = car.heading;
        computeOnFootDesiredCamera(player, _camTargetScratch);
        blendCameraToTarget(camState, player, _camTargetScratch.posX, _camTargetScratch.posY, _camTargetScratch.posZ, _camTargetScratch.lookX, _camTargetScratch.lookY, _camTargetScratch.lookZ, alpha, world.buildingBoxes, player.x, player.y + 1.35, player.z, car, traffic);
      }

      const focus = { x: player.mode === PLAYER_MODES.DRIVING ? car.x : player.x, z: player.mode === PLAYER_MODES.DRIVING ? car.z : player.z };
      resetCrimeImpactEvents(crimes.impactEvents);
      stepTraffic(traffic, dt, focus, car, player, pedestrians);
      stepPedestrians(pedestrians, dt, focus, world.worldColliders, car, player, traffic);
      resolvePlayerCarVsTraffic(car, traffic, crimes.impactEvents);
      resolveCarsVsPedestrians(car, traffic, pedestrians, crimes.impactEvents);
      resolvePlayerCarVsPolice(car, police, crimes.impactEvents);
      resolvePlayerVsAgents(player, traffic, pedestrians);
      stepLawSystem({ dt, wanted, crimes, police, player, car, pedestrians, traffic, world, camState, inputs, lawHud, refreshHudMode });
      stepDelivery(delivery, dt, player, car, wanted);
      const canUnstuck = stepUnstuckMonitor(unstuck, car, frameInput, dt, player.mode === PLAYER_MODES.DRIVING && !bustedLock);
      if (el.btnUnstuck && el.btnUnstuck.hidden === canUnstuck) el.btnUnstuck.hidden = !canUnstuck;
      syncAllHud(false);
      stepAutosave(now, playTimeMs, wanted, delivery);
    }

    world.syncFrame(car, player, traffic, pedestrians, police, camState, elapsed, modalOpen ? 0 : dt, delivery, getLocationAvailability(wanted, delivery));
    world.render();
    renderCount += 1;
    emaFrameMs = emaFrameMs * 0.9 + rawDtMs * 0.1;
    world.updateDynamicResolution(emaFrameMs, isDebug);

    if (isDebug) {
      debugAccum += rawDtMs;
      if (debugAccum > 200) {
        debugAccum = 0;
        const fps = Math.round(1000 / Math.max(1, emaFrameMs));
        const { calls, triangles } = world.renderer.info.render;
        el.debugOverlay.textContent = `${emaFrameMs.toFixed(1)} ms | ${fps} fps | DPR ${world.getPixelRatio().toFixed(2)} | ${calls} draws | ${triangles} tris | W:${wanted.level} D:${delivery.status[0]} €${(wanted.walletCents / 100).toFixed(0)}`;
      }
    }
    scheduleNext();
  }
  scheduleNext();
}

boot().catch((err) => {
  console.error('Failed to start Luka Vala:', err);
  el.loadingSub.textContent = err.message || 'Load error';
});
