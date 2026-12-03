import { detectInitialLang, t } from './i18n.js';
import { getDefaultSelectedVehicle } from './vehicles.js';
import { findNearbyLocation, getLocationAvailability } from './locations.js';
import { spawnCarAtGarage } from './garage.js';
import { createCarState, resetCarState } from './physics.js';
import { PLAYER_MODES, createPlayerState, resetPlayerState, canEnterCar, canExitCar, startEnterCar, startExitCar } from './player.js';
import { createCameraState, createOnFootCameraState } from './camera.js';
import { DEFAULT_ROAD_GRAPH } from './road-graph.js';
import { createUnstuckState, resetUnstuckState, stepUnstuckMonitor, recoverCarToNearestLane } from './unstuck.js';
import { createHarborScene } from './scene.js';
import { createQualityState, createResolutionScaleState, cycleQualityMode, detectTouchDevice, setQualityMode, stepQualityHysteresis, stepResolutionScale } from './quality.js';
import { createInputController } from './touch-controls.js';
import { cycleDriveControl } from './input-mapper.js';
import { normalizeSteerSensitivity } from './steering.js';
import { SAVE_SEED, createSeededRng } from './rng.js';
import { createTrafficState, seedInitialTraffic, stepTraffic } from './traffic.js';
import { resetIntersectionMutexState } from './traffic-mutex.js';
import { createPedestrianState, seedInitialPedestrians, stepPedestrians } from './pedestrians.js';
import { resetCrimeImpactEvents, createVehicleCollisionState, resetVehicleCollisionState, resolveAllVehicles, resolveCarsVsPedestrians, resolvePlayerVsAgents } from './interactions.js';
import { createWantedState, WANTED_STATES } from './wanted.js';
import { createCrimeDetectorState } from './crimes.js';
import { createPoliceState, resetPoliceState, stepPolice } from './police.js';
import { createDeliveryState, resetDeliveryToIdle, stepDelivery } from './delivery.js';
import { createDeliveryHudController } from './hud-delivery.js';
import { createDealershipController } from './hud-dealership.js';
import { createGarageController } from './hud-garage.js';
import { createMinimapController } from './hud-minimap.js';
import { bindSaveLifecycle, createInstallHelper, createSettingsController } from './hud-settings.js';
import { advancePlayTimeMs, applySaveToGameState, createDefaultSaveData, extractSaveSnapshot } from './save-schema.js';
import { createSaveStorageAdapter } from './save-storage.js';
import { collectHudElements, applyHudTranslations, createLawHudController, stepLawSystem } from './hud-wanted.js';
import { createCombatState } from './combat.js';
import { createCombatHudController } from './hud-combat.js';
import { stepPlayerAndCombatFrame } from './combat-loop.js';
import { cycleBloodMode } from './blood-fx.js';
import { createPerfReportState, recordPerfFrame } from './perf-report.js';
import { createPerfReportController } from './hud-perf.js';
import { attachWindowDebugBridge } from './debug-bridge.js';
import { performWorldSafeReset } from './game-reset.js';
import { createRagdollPool, stepRagdollPool } from './ragdoll-pool.js';
import { spawnCarHitRagdoll } from './ragdoll-triggers.js';

const params = new URLSearchParams(window.location.search);
const isDebug = params.has('debug');

let currentLang = detectInitialLang();
let paused = false;

const el = collectHudElements();
const _zeroInput = { moveX: 0, moveY: 0, sprint: false, aim: false, fire: false, reloadPressed: false, switchPressed: false, steer: 0, throttle: 0, brake: 0, steerSensitivity: 100, lookDeltaYaw: 0, lookDeltaPitch: 0 };
const applyTranslations = (isNight) => applyHudTranslations(el, currentLang, isNight);
const installHelper = createInstallHelper(el);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
  });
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
  const qualityState = createQualityState(saveSettings.quality, null, { isTouchDevice: detectTouchDevice() });
  const resScaleState = createResolutionScaleState();
  world.setQualityTier(qualityState.activeTier);
  world.setBloodMode(saveSettings.blood);
  const car = createCarState();
  const player = createPlayerState();
  const traffic = createTrafficState(SAVE_SEED);
  const pedestrians = createPedestrianState(SAVE_SEED);
  const wanted = createWantedState();
  const combat = createCombatState();
  const shotRng = createSeededRng(SAVE_SEED + 17);
  const crimes = createCrimeDetectorState();
  const police = createPoliceState(SAVE_SEED);
  const vehCollision = createVehicleCollisionState();
  const delivery = createDeliveryState(SAVE_SEED);
  const perfReport = createPerfReportState();
  const ragdollPool = createRagdollPool(DEFAULT_ROAD_GRAPH);
  const garage = { ownedVehicles: [getDefaultSelectedVehicle()], selectedVehicle: getDefaultSelectedVehicle() };
  const unstuck = createUnstuckState(car);
  if (initialSave) {
    applySaveToGameState(initialSave, { wanted, delivery, garage });
    spawnCarAtGarage(car, garage.selectedVehicle.vehicleId, garage.selectedVehicle.colorId);
  }
  const lawHud = createLawHudController(el);
  const combatHud = createCombatHudController(el);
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
    if (el.debugOverlay) el.debugOverlay.hidden = !isDebug || open;
    if (open && inputs) inputs.clear();
  }

  dealershipUI = createDealershipController({
    getLang: () => currentLang, getWanted: () => wanted, getDelivery: () => delivery, getGarage: () => garage,
    onPurchaseSuccess: () => { lawHud.sync(wanted, currentLang, true); flushAndSync(); },
    onModalChange: () => syncModalVisibility(),
  });
  garageUI = createGarageController({
    getLang: () => currentLang, getWanted: () => wanted, getDelivery: () => delivery, getGarage: () => garage, getCar: () => car, getCombat: () => combat,
    onVehicleSelected: () => {
      spawnCarAtGarage(car, garage.selectedVehicle.vehicleId, garage.selectedVehicle.colorId);
      resetUnstuckState(unstuck, car);
      flushAndSync();
    },
    onAmmoRefilled: () => { lawHud.sync(wanted, currentLang, true, combat); syncAllHud(true); flushAndSync(); },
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
      started = startExitCar(player, car, camState, world.worldColliders, traffic, police);
    }
    if (started) { inputs.clear(); refreshHudMode(true); }
    return started;
  }

  function syncAllHud(force = false, dt = 0) {
    const avail = getLocationAvailability(wanted, delivery);
    refreshHudMode(force);
    lawHud.sync(wanted, currentLang, force, combat);
    combatHud.sync({ combat, player, lang: currentLang, modalOpen: isAnyModalOpen(), leftHanded: Boolean(saveSettings.leftHanded), dt, force });
    deliveryHud.sync(delivery, player, car, camState, currentLang, force);
    minimap.sync(player, car, camState, delivery, police, avail);
    return avail;
  }

  function resetWorldToSafeStart(keepProgress) {
    performWorldSafeReset({
      keepProgress, car, player, traffic, pedestrians, wanted, crimes, police, vehCollision,
      delivery, combat, garage, camState, unstuck, world, el, inputs, lawHud, combatHud, deliveryHud,
      clearLocationToast: () => { locationToastTimer = 0; }, syncAllHud, ragdollPool,
    });
  }
  const applySettingsResetOrImport = (nextSettings, keepVehicles) => {
    saveSettings = { ...nextSettings }; currentLang = saveSettings.lang;
    try { localStorage.setItem('lukavala_lang', currentLang); } catch { /* ignore */ }
    world.setQualityTier(setQualityMode(qualityState, saveSettings.quality).id);
    world.setBloodMode(saveSettings.blood);
    inputs?.setAimToggleMode(Boolean(saveSettings.aimToggle));
    inputs?.setDriveControl(saveSettings.driveControl);
    inputs?.setSteerSensitivity(saveSettings.steerSensitivity);
    resetWorldToSafeStart(false);
    if (keepVehicles) applySaveToGameState(keepVehicles, { wanted, delivery, garage });
    spawnCarAtGarage(car, garage.selectedVehicle.vehicleId, garage.selectedVehicle.colorId);
    applyTranslations(world.getNightMode()); minimap.setLang(currentLang); syncAllHud(true);
    saveAdapter.writeNow(buildSnapshot(), performance.now()); syncSaveWarning();
  };
  let perfUI = null;
  const settingsUI = createSettingsController({
    getLang: () => currentLang, getSettings: () => saveSettings, getSnapshot: buildSnapshot,
    onLanguageToggle: () => {
      currentLang = currentLang === 'hr' ? 'en' : 'hr'; saveSettings.lang = currentLang;
      try { localStorage.setItem('lukavala_lang', currentLang); } catch { /* ignore */ }
      applyTranslations(world.getNightMode()); dealershipUI.syncUI(); garageUI.syncUI(); minimap.setLang(currentLang); syncAllHud(true); flushAndSync();
    },
    onQualityCycle: () => { saveSettings.quality = cycleQualityMode(saveSettings.quality); world.setQualityTier(setQualityMode(qualityState, saveSettings.quality).id); flushAndSync(); },
    onAimModeToggle: () => { saveSettings.aimToggle = !saveSettings.aimToggle; inputs?.setAimToggleMode(saveSettings.aimToggle); flushAndSync(); },
    onAimAssistToggle: () => { saveSettings.aimAssist = saveSettings.aimAssist === false; flushAndSync(); },
    onLeftHandedToggle: () => { saveSettings.leftHanded = !saveSettings.leftHanded; syncAllHud(true); flushAndSync(); },
    onDriveControlCycle: () => { saveSettings.driveControl = cycleDriveControl(saveSettings.driveControl); inputs?.setDriveControl(saveSettings.driveControl); syncAllHud(true); flushAndSync(); },
    onSteerSensitivityChange: (pct) => { saveSettings.steerSensitivity = normalizeSteerSensitivity(pct); inputs?.setSteerSensitivity(saveSettings.steerSensitivity); flushAndSync(); },
    onSoundToggle: () => { saveSettings.sound = !saveSettings.sound; flushAndSync(); },
    onBloodCycle: () => { saveSettings.blood = cycleBloodMode(saveSettings.blood); world.setBloodMode(saveSettings.blood); flushAndSync(); },
    onImportSave: (data) => { playTimeMs = data.playTimeMs; applySettingsResetOrImport(data.settings, data); },
    onResetProgress: () => { saveAdapter.clearSave(); playTimeMs = 0; applySettingsResetOrImport(createDefaultSaveData({ lang: currentLang }).settings, null); },
    onOpenPerfReport: () => perfUI.show(),
  });
  perfUI = createPerfReportController({
    getLang: () => currentLang, getPerfState: () => perfReport, onBackToSettings: () => settingsUI.showSettings(),
    getPerfMeta: () => ({
      qualityTier: qualityState.activeTier, dpr: world.getPixelRatio(), resScale: world.getResolutionScale(),
      drawCalls: world.renderer.info.render.calls, triangles: world.renderer.info.render.triangles, activeRagdolls: ragdollPool.activeCount,
    }),
  });

  function setPaused(nextPaused) {
    paused = nextPaused;
    if (paused) { dealershipUI.close(); garageUI.close(); }
    el.pauseModal.hidden = !paused;
    syncModalVisibility();
    if (paused) { perfUI.hide(); settingsUI.showMain(); installHelper.updateUI(); }
  }

  inputs = createInputController(el, handleContextAction, () => {
    if (dealershipUI.isOpen()) dealershipUI.close();
    else if (garageUI.isOpen()) garageUI.close();
    else setPaused(!paused);
  });
  inputs.setAimToggleMode(Boolean(saveSettings.aimToggle));
  inputs.setDriveControl(saveSettings.driveControl);
  inputs.setSteerSensitivity(saveSettings.steerSensitivity);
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
  if (isDebug) el.debugOverlay.hidden = isAnyModalOpen();

  let renderCount = 0;
  attachWindowDebugBridge({
    car, player, traffic, pedestrians, police, wanted, combat, delivery, garage,
    camState, world, qualityState, playTimeRef: () => playTimeMs, buildSnapshot, flushAndSync,
    saveAdapter, syncSaveWarning, handleContextAction, applyTranslations,
    setPaused, dealershipUI, garageUI, getRenderCount: () => renderCount, perfReport,
    getActiveRagdollsCount: () => ragdollPool.activeCount,
  });

  const onCarRagdollHit = (kind, target, veh) => spawnCarHitRagdoll({ ragdollPool, world, kind, target, veh, qualityTier: qualityState.activeTier });
  let lastTime = performance.now();
  const startTime = lastTime;
  let emaFrameMs = 16.6;
  let lastSpeedDisplayed = -1;
  let debugAccum = 0;

  settingsUI.syncUI();
  syncSaveWarning();
  const initAvail = syncAllHud(true);
  world.syncFrame(car, player, traffic, pedestrians, police, camState, 0, 0, delivery, initAvail, combat, ragdollPool);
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
      stepPlayerAndCombatFrame({
        dt, player, car, camState, frameInput, bustedLock, combat, shotRng,
        world, traffic, pedestrians, police, wanted, crimes, saveSettings,
        ragdollPool, qualityTier: qualityState.activeTier,
        onSpeedDisplay: (kmh) => {
          if (kmh !== lastSpeedDisplayed) { lastSpeedDisplayed = kmh; el.speedValue.textContent = String(kmh); }
        },
      });

      const focus = { x: player.mode === PLAYER_MODES.DRIVING ? car.x : player.x, z: player.mode === PLAYER_MODES.DRIVING ? car.z : player.z };
      resetCrimeImpactEvents(crimes.impactEvents);
      stepTraffic(traffic, dt, focus, car, player, pedestrians, police);
      stepPedestrians(pedestrians, dt, focus, world.worldColliders, car, player, traffic);
      const policeObs = stepPolice(police, dt, wanted, player, car, world.worldColliders, traffic, camState, pedestrians);
      resolveAllVehicles({ state: vehCollision, dt, playerCar: car, traffic, police, outEvents: crimes.impactEvents });
      resolveCarsVsPedestrians(car, traffic, pedestrians, crimes.impactEvents, police, onCarRagdollHit);
      resolvePlayerVsAgents(player, traffic, pedestrians, police, car);
      stepLawSystem({
        dt, wanted, crimes, police, player, car, pedestrians, traffic, world, camState, inputs, lawHud, refreshHudMode,
        combat, combatHud, delivery, garage, policeObs, ragdollPool, qualityTier: qualityState.activeTier,
        onPlayerHit: (sx, sz) => combatHud.pushHitIndicator(sx - player.x, sz - player.z),
        onPersistWallet: flushAndSync,
      });
      stepRagdollPool(ragdollPool, dt, world.worldColliders, car, traffic, police, qualityState.activeTier);
      stepDelivery(delivery, dt, player, car, wanted);
      const canUnstuck = stepUnstuckMonitor(unstuck, car, frameInput, dt, player.mode === PLAYER_MODES.DRIVING && !bustedLock);
      if (el.btnUnstuck && el.btnUnstuck.hidden === canUnstuck) el.btnUnstuck.hidden = !canUnstuck;
      syncAllHud(false, dt);
      stepAutosave(now, playTimeMs, wanted, delivery);
    }

    world.syncFrame(car, player, traffic, pedestrians, police, camState, elapsed, modalOpen ? 0 : dt, delivery, getLocationAvailability(wanted, delivery), combat, ragdollPool);
    world.render();
    renderCount += 1;
    emaFrameMs = emaFrameMs * 0.9 + rawDtMs * 0.1;
    if (!modalOpen) {
      recordPerfFrame(perfReport, rawDtMs);
      if (!world.isSoftwareGl && stepQualityHysteresis(qualityState, emaFrameMs, dt)) world.setQualityTier(qualityState.activeTier);
      if (!world.isSoftwareGl && stepResolutionScale(resScaleState, rawDtMs, dt)) world.setResolutionScale(resScaleState.scale);
    }

    if (isDebug && !modalOpen) {
      debugAccum += rawDtMs;
      if (debugAccum > 200) {
        debugAccum = 0;
        const fps = Math.round(1000 / Math.max(1, emaFrameMs));
        const { calls, triangles } = world.renderer.info.render;
        el.debugOverlay.textContent = `${emaFrameMs.toFixed(1)} ms | ${fps} fps | DPR ${world.getPixelRatio().toFixed(2)} | Q:${qualityState.activeTier[0].toUpperCase()} | ${calls} draws | ${triangles} tris | W:${wanted.level} D:${delivery.status[0]} €${(wanted.walletCents / 100).toFixed(0)}`;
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
