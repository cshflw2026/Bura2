import { detectInitialLang, t } from './i18n.js';
import { getDefaultSelectedVehicle } from './vehicles.js';
import { getLocationAvailability } from './locations.js';
import { spawnCarAtGarage } from './garage.js';
import { createCarState } from './physics.js';
import { PLAYER_MODES, createPlayerState } from './player.js';
import { createCameraState, createOnFootCameraState } from './camera.js';
import { DEFAULT_ROAD_GRAPH } from './road-graph.js';
import { createUnstuckState, resetUnstuckState, recoverCarToNearestLane } from './unstuck.js';
import { createHarborScene } from './scene.js';
import { createQualityState, createResolutionScaleState, cycleQualityMode, detectTouchDevice, setQualityMode, stepQualityHysteresis, stepResolutionScale } from './quality.js';
import { createInputController } from './touch-controls.js';
import { cycleDriveControl } from './input-mapper.js';
import { normalizeSteerSensitivity } from './steering.js';
import { SAVE_SEED, createSeededRng } from './rng.js';
import { createTrafficState, seedInitialTraffic } from './traffic.js';
import { createPedestrianState, seedInitialPedestrians } from './pedestrians.js';
import { createVehicleCollisionState } from './interactions.js';
import { createWantedState, WANTED_STATES } from './wanted.js';
import { createCrimeDetectorState } from './crimes.js';
import { createPoliceState } from './police.js';
import { createDeliveryState } from './delivery.js';
import { createDeliveryHudController } from './hud-delivery.js';
import { createDealershipController } from './hud-dealership.js';
import { createGarageController } from './hud-garage.js';
import { createMinimapController } from './hud-minimap.js';
import { bindSaveLifecycle, createInstallHelper, createSettingsController } from './hud-settings.js';
import { advancePlayTimeMs, applySaveToGameState, createDefaultSaveData, extractSaveSnapshot } from './save-schema.js';
import { createSaveStorageAdapter } from './save-storage.js';
import { collectHudElements, applyHudTranslations, createLawHudController } from './hud-wanted.js';
import { createCombatState } from './combat.js';
import { createCombatHudController } from './hud-combat.js';
import { cycleBloodMode } from './blood-fx.js';
import { createPerfReportState, recordPerfFrame } from './perf-report.js';
import { createPerfReportController } from './hud-perf.js';
import { attachWindowDebugBridge } from './debug-bridge.js';
import { performWorldSafeReset } from './game-reset.js';
import { createRagdollPool } from './ragdoll-pool.js';
import { spawnCarHitRagdoll } from './ragdoll-triggers.js';
import { createMissionRuntime, getCompletedMissionIds } from './missions.js';
import { createCutsceneRuntime } from './cutscenes.js';
import { createSubtitleState } from './subtitles.js';
import { createMissionActorsState } from './mission-actors.js';
import { createMissionHudController } from './hud-mission.js';
import { createCutsceneOverlayController } from './cutscene-player.js';
import { resolveContextUiKeys, executeContextInteraction, stepWorldSimulationFrame } from './mission-helpers.js';
import { createMissionLoopController } from './mission-loop.js';
import { createActivitiesLoopController } from './activities-loop.js';
import { createActivitiesHudController } from './hud-activities.js';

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
  const mission = createMissionRuntime();
  const missionCar = createCarState();
  missionCar.active = false;
  const missionActors = createMissionActorsState();
  const cutscene = createCutsceneRuntime();
  const subtitles = createSubtitleState();
  const activitiesLoop = createActivitiesLoopController({ baseSeed: SAVE_SEED, initialPlayTimeMs: playTimeMs });
  if (initialSave) {
    applySaveToGameState(initialSave, { wanted, delivery, garage, mission, activities: activitiesLoop.getSaveTargets() });
    activitiesLoop.syncDay(0);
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
  world.setLang?.(currentLang);

  let inputs = null;
  let lastUiKey = '';
  let locationToastTimer = 0;
  let blockedToastKey = '';
  const isReducedMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

  function buildSnapshot() {
    saveSettings.lang = currentLang;
    return extractSaveSnapshot({
      seed: SAVE_SEED, playTimeMs, wanted, delivery, settings: saveSettings,
      ownedVehicles: garage.ownedVehicles, selectedVehicle: garage.selectedVehicle,
      completedMissionIds: getCompletedMissionIds(mission), activities: activitiesLoop.getSaveTargets(),
    });
  }
  const { syncWarning: syncSaveWarning, stepAutosave } = bindSaveLifecycle(el, saveAdapter, buildSnapshot, () => currentLang, wanted, delivery, playTimeMs);
  const flushAndSync = () => { saveAdapter.flushNow(performance.now(), buildSnapshot); syncSaveWarning(); };

  let dealershipUI = null;
  let garageUI = null;
  let activitiesUI = null;
  let missionHud = null;
  let missionLoop = null;
  const isAnyModalOpen = () => paused || Boolean(dealershipUI?.isOpen()) || Boolean(garageUI?.isOpen()) || Boolean(activitiesUI?.isOpen()) || Boolean(missionHud?.isOfferOpen()) || Boolean(missionHud?.isFailOpen());
  function syncModalVisibility() {
    const open = isAnyModalOpen();
    const cut = Boolean(missionLoop?.isCutscenePlaying());
    el.hud.hidden = open || cut;
    if (el.debugOverlay) el.debugOverlay.hidden = !isDebug || open || cut;
    if ((open || cut) && inputs) inputs.clear();
  }

  dealershipUI = createDealershipController({
    getLang: () => currentLang, getWanted: () => wanted, getDelivery: () => delivery, getGarage: () => garage, getMission: () => mission,
    onPurchaseSuccess: () => { lawHud.sync(wanted, currentLang, true); flushAndSync(); },
    onModalChange: () => syncModalVisibility(),
  });
  garageUI = createGarageController({
    getLang: () => currentLang, getWanted: () => wanted, getDelivery: () => delivery, getGarage: () => garage, getCar: () => car, getCombat: () => combat, getMission: () => mission,
    onVehicleSelected: () => {
      spawnCarAtGarage(car, garage.selectedVehicle.vehicleId, garage.selectedVehicle.colorId);
      resetUnstuckState(unstuck, car);
      flushAndSync();
    },
    onAmmoRefilled: () => { lawHud.sync(wanted, currentLang, true, combat); syncAllHud(true); flushAndSync(); },
    onModalChange: () => syncModalVisibility(),
  });
  missionHud = createMissionHudController({
    onAccept: () => missionLoop?.acceptOffered(), onDecline: () => missionLoop?.declineOffered(),
    onRetry: () => missionLoop?.retryFailed(), onAbandon: () => missionLoop?.abandonCurrent(),
  });
  activitiesUI = createActivitiesHudController({
    getLang: () => currentLang, getWanted: () => wanted, getContracts: () => activitiesLoop.contracts,
    getDelivery: () => delivery, getMission: () => mission, getStreetRace: () => activitiesLoop.streetRace,
    onAcceptContract: (id) => activitiesLoop.acceptContract(id, player, wanted, delivery, mission),
    onModalChange: () => syncModalVisibility(),
  });
  const cutsceneOverlay = createCutsceneOverlayController({ onSkip: () => missionLoop?.skipActiveCutscene() });

  function refreshHudMode(force = false) {
    const { label, inactive, toastKey } = resolveContextUiKeys({
      player, garageCar: car, missionCar, wanted, delivery, mission, missionLoop, activitiesLoop,
      toastTimer: locationToastTimer, blockedToastKey, tFn: t, lang: currentLang,
    });
    const uiKey = `${player.mode}|${player.activeCarKind}|${label}|${inactive ? 1 : 0}|${toastKey}|${currentLang}`;
    if (force || uiKey !== lastUiKey) {
      lastUiKey = uiKey;
      inputs.syncModeUI(player.mode, label, inactive);
      if (el.locationToast) {
        el.locationToast.hidden = !toastKey;
        if (toastKey) el.locationToast.textContent = t(currentLang, toastKey);
      }
    }
  }

  missionLoop = createMissionLoopController({
    mission, missionCar, missionActors, cutscene, subtitles, player, car, police, wanted, combat, delivery,
    world, camState, traffic, unstuck, ragdollPool, inputs: { clear: () => inputs?.clear() },
    lawHud, combatHud, missionHud, cutsceneOverlay, crimes, getLang: () => currentLang,
    isReducedMotion, onPersist: flushAndSync, onModalChange: syncModalVisibility, refreshHudMode,
  });

  function handleContextAction() {
    if (isAnyModalOpen() || missionLoop.isCutscenePlaying()) return false;
    return executeContextInteraction({
      player, garageCar: car, missionCar, wanted, delivery, mission, missionLoop, activitiesLoop, contractsUI: activitiesUI,
      camState, world, traffic, police, dealershipUI, garageUI,
      onToast: (k) => { blockedToastKey = k; locationToastTimer = 2.4; }, refreshHudMode, inputs,
    });
  }

  function syncAllHud(force = false, dt = 0) {
    const avail = getLocationAvailability(wanted, delivery, mission);
    const activeCar = missionLoop.getActiveDriveCar();
    const target = missionLoop.resolveTargetPoint();
    refreshHudMode(force);
    lawHud.sync(wanted, currentLang, force, combat);
    combatHud.sync({ combat, player, lang: currentLang, modalOpen: isAnyModalOpen() || missionLoop.isCutscenePlaying(), leftHanded: Boolean(saveSettings.leftHanded), dt, force });
    deliveryHud.sync(delivery, player, activeCar, camState, currentLang, force);
    missionHud.sync({
      mission, target, refPos: player.mode === PLAYER_MODES.DRIVING ? activeCar : player,
      camState, lang: currentLang, cutsceneActive: missionLoop.isCutscenePlaying(), dt, force,
    });
    activitiesUI.sync({ ...activitiesLoop.getActivityState(), player, activeCar, camState, lang: currentLang, force });
    cutsceneOverlay.sync({ cutsceneRuntime: cutscene, subtitleState: subtitles, lang: currentLang, modalOpen: isAnyModalOpen(), dt, force });
    minimap.sync(player, activeCar, camState, delivery, police, avail, mission, mission.status !== 'IDLE' ? target : null, wanted, activitiesLoop.getActivityState());
    return avail;
  }

  function resetWorldToSafeStart(keepProgress) {
    performWorldSafeReset({
      keepProgress, car, player, traffic, pedestrians, wanted, crimes, police, vehCollision,
      delivery, combat, garage, camState, unstuck, world, el, inputs, lawHud, combatHud, deliveryHud,
      clearLocationToast: () => { locationToastTimer = 0; blockedToastKey = ''; }, syncAllHud, ragdollPool, missionLoop,
      activitiesLoop, activitiesUI,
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
    if (keepVehicles) {
      applySaveToGameState(keepVehicles, { wanted, delivery, garage, mission, activities: activitiesLoop.getSaveTargets() });
      activitiesLoop.syncDay(0);
    }
    spawnCarAtGarage(car, garage.selectedVehicle.vehicleId, garage.selectedVehicle.colorId);
    applyTranslations(world.getNightMode()); minimap.setLang(currentLang); syncAllHud(true);
    saveAdapter.writeNow(buildSnapshot(), performance.now()); syncSaveWarning();
  };
  let perfUI = null;
  const settingsUI = createSettingsController({
    getLang: () => currentLang, getSettings: () => saveSettings, getSnapshot: buildSnapshot,
    onLanguageToggle: () => { currentLang = currentLang === 'hr' ? 'en' : 'hr'; saveSettings.lang = currentLang; try { localStorage.setItem('lukavala_lang', currentLang); } catch { /* ignore */ } applyTranslations(world.getNightMode()); world.setLang?.(currentLang); dealershipUI.syncUI(); garageUI.syncUI(); minimap.setLang(currentLang); syncAllHud(true); flushAndSync(); },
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
    getPerfMeta: () => ({ qualityTier: qualityState.activeTier, dpr: world.getPixelRatio(), resScale: world.getResolutionScale(), drawCalls: world.renderer.info.render.calls, triangles: world.renderer.info.render.triangles, activeRagdolls: ragdollPool.activeCount }),
  });

  function setPaused(nextPaused) {
    paused = nextPaused;
    if (paused) { dealershipUI.close(); garageUI.close(); activitiesUI.close(); }
    el.pauseModal.hidden = !paused;
    syncModalVisibility();
    if (paused) { perfUI.hide(); settingsUI.showMain(); installHelper.updateUI(); }
  }

  inputs = createInputController(el, handleContextAction, () => {
    if (missionLoop.isCutscenePlaying() || missionHud.isOfferOpen() || missionHud.isFailOpen()) return;
    if (dealershipUI.isOpen()) dealershipUI.close();
    else if (garageUI.isOpen()) garageUI.close();
    else if (activitiesUI.isOpen()) activitiesUI.close();
    else setPaused(!paused);
  });
  inputs.setAimToggleMode(Boolean(saveSettings.aimToggle));
  inputs.setDriveControl(saveSettings.driveControl);
  inputs.setSteerSensitivity(saveSettings.steerSensitivity);
  el.btnPause.addEventListener('click', () => setPaused(true));
  el.btnResume.addEventListener('click', () => setPaused(false));
  el.btnRestart.addEventListener('click', () => { resetWorldToSafeStart(true); setPaused(false); });
  el.btnLighting.addEventListener('click', () => { const nextNight = !world.getNightMode(); world.setNightMode(nextNight); applyTranslations(nextNight); settingsUI.syncUI(); refreshHudMode(true); });
  el.btnUnstuck?.addEventListener('click', () => {
    if (isAnyModalOpen() || missionLoop.isCutscenePlaying() || player.mode !== PLAYER_MODES.DRIVING) return;
    const activeCar = missionLoop.getActiveDriveCar();
    recoverCarToNearestLane(activeCar, DEFAULT_ROAD_GRAPH, world.buildingBoxes, unstuck);
    Object.assign(camState, createCameraState(activeCar));
    if (el.btnUnstuck) el.btnUnstuck.hidden = true;
    el.speedValue.textContent = '0'; lastSpeedDisplayed = 0; inputs.clear();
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
    mission, missionCar, cutscene, subtitles, missionLoop, activitiesLoop, activitiesUI,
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
  world.syncFrame(car, player, traffic, pedestrians, police, camState, 0, 0, delivery, initAvail, combat, ragdollPool, missionLoop.getFramePacket(), false, activitiesLoop.getFramePacket(mission));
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

    const inCutscene = missionLoop.isCutscenePlaying();
    if (!modalOpen && inCutscene) {
      missionLoop.step(dt, false);
      cutsceneOverlay.sync({ cutsceneRuntime: cutscene, subtitleState: subtitles, lang: currentLang, modalOpen: false, dt });
      syncModalVisibility();
    } else if (!modalOpen) {
      playTimeMs = advancePlayTimeMs(playTimeMs, rawDtMs);
      activitiesLoop.syncDay(rawDtMs);
      if (locationToastTimer > 0) locationToastTimer = Math.max(0, locationToastTimer - dt);
      const bustedLock = wanted.status === WANTED_STATES.BUSTED;
      const frameInput = bustedLock ? _zeroInput : inputs.sample();
      stepWorldSimulationFrame({
        dt, player, missionLoop, missionActors, activitiesLoop, camState, frameInput, bustedLock, combat, shotRng,
        world, traffic, pedestrians, police, wanted, crimes, saveSettings, ragdollPool,
        qualityTier: qualityState.activeTier, vehCollision, onCarRagdollHit, inputs, lawHud,
        refreshHudMode, combatHud, delivery, garage, onPersistWallet: flushAndSync, unstuck, el, mission,
        onSpeedDisplay: (kmh) => { if (kmh !== lastSpeedDisplayed) { lastSpeedDisplayed = kmh; el.speedValue.textContent = String(kmh); } },
      });
      missionLoop.step(dt, false);
      syncAllHud(false, dt);
      syncModalVisibility();
      stepAutosave(now, playTimeMs, wanted, delivery);
    }

    world.syncFrame(car, player, traffic, pedestrians, police, camState, elapsed, modalOpen ? 0 : dt, delivery, getLocationAvailability(wanted, delivery, mission), combat, ragdollPool, missionLoop.getFramePacket(), modalOpen || inCutscene, activitiesLoop.getFramePacket(mission));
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
