/**
 * Wanted HUD, toast notifications, busted & wasted fade + respawn coordinator.
 * Keeps main.js concise and avoids redundant DOM writes.
 */

import { t, formatWalletCents } from './i18n.js';
import { resetCarState } from './physics.js';
import { resetPlayerState } from './player.js';
import { createOnFootCameraState } from './camera.js';
import { spawnCarAtGarage } from './garage.js';
import {
  WANTED_STATES,
  WANTED_CONFIG,
  completeBustedRespawn,
  forceWantedCleanAfterWasted,
  stepWanted,
} from './wanted.js';
import { stepCrimeDetection } from './crimes.js';
import { stepPolice, resetPoliceState } from './police.js';
import { stepPoliceShootback } from './police-combat.js';
import { completeWastedRespawn, PLAYER_COMBAT_CONFIG } from './combat.js';
import { DELIVERY_STATES, resetDeliveryToIdle } from './delivery.js';
import { stepGarageHideout } from './locations.js';
import { releasePlayerRagdolls } from './ragdoll-pool.js';
import { triggerPlayerWastedRagdoll } from './ragdoll-triggers.js';

export function collectHudElements() {
  const byId = (id) => document.getElementById(id);
  return {
    canvas: byId('game-canvas'), loadingOverlay: byId('loading-overlay'),
    loadingTitle: byId('loading-title'), loadingSub: byId('loading-sub'),
    rotateTitle: byId('rotate-title'), rotateHint: byId('rotate-hint'),
    hud: byId('hud'), lookZone: byId('look-zone'),
    speedReadout: byId('speed-readout'), speedValue: byId('speed-value'), speedUnit: byId('speed-unit'),
    btnPause: byId('btn-pause'), footLeftControls: byId('foot-left-controls'),
    footRightControls: byId('foot-right-controls'), driveLeftControls: byId('drive-left-controls'),
    driveRightControls: byId('drive-right-controls'), moveStick: byId('move-stick'), moveKnob: byId('move-knob'),
    btnSprint: byId('btn-sprint'), labelSprint: byId('label-sprint'),
    btnFire: byId('btn-fire'), labelFire: byId('label-fire'),
    btnAim: byId('btn-aim'), labelAim: byId('label-aim'),
    btnReload: byId('btn-reload'), labelReload: byId('label-reload'),
    btnWeapon: byId('btn-weapon'), labelWeapon: byId('label-weapon'),
    weaponName: byId('weapon-name'), weaponAmmo: byId('weapon-ammo'),
    crosshair: byId('crosshair'),
    hitFlash: byId('hit-flash'),
    hitArcs: document.querySelectorAll('#hit-arcs .hit-arc'),
    combatVitals: byId('combat-vitals'), healthFill: byId('health-fill'),
    healthValue: byId('health-value'), armorFill: byId('armor-fill'),
    btnContext: byId('btn-context'), labelContext: byId('label-context'),
    btnUnstuck: byId('btn-unstuck'), labelUnstuck: byId('label-unstuck'),
    driveStick: byId('drive-stick'), driveStickVisual: byId('drive-stick-visual'),
    driveKnob: byId('drive-knob'), driveBtnGroup: byId('drive-btn-group'),
    btnLeft: byId('btn-left'), btnRight: byId('btn-right'),
    btnGas: byId('btn-gas'), btnBrake: byId('btn-brake'),
    labelGas: byId('label-gas'), labelBrake: byId('label-brake'),
    pauseModal: byId('pause-modal'), pauseTitle: byId('pause-title'),
    btnResume: byId('btn-resume'), btnRestart: byId('btn-restart'),
    btnLighting: byId('btn-lighting'), btnLang: byId('btn-lang'),
    btnInstall: byId('btn-install'), iosHint: byId('ios-install-hint'),
    debugOverlay: byId('debug-overlay'), wantedHud: byId('wanted-hud'),
    wantedBar: byId('wanted-bar'), wantedStars: byId('wanted-stars'),
    walletValue: byId('wallet-value'), lawToast: byId('law-toast'), locationToast: byId('location-toast'), bustedFade: byId('busted-fade'),
    saveWarning: byId('save-warning'),
  };
}

export function applyHudTranslations(el, lang, isNight) {
  document.documentElement.lang = lang;
  document.title = t(lang, 'appTitle');
  el.loadingTitle.textContent = t(lang, 'appTitle');
  el.loadingSub.textContent = t(lang, 'loading');
  el.rotateTitle.textContent = t(lang, 'rotateTitle');
  el.rotateHint.textContent = t(lang, 'rotateHint');
  el.speedUnit.textContent = t(lang, 'speedUnit');
  el.btnPause.setAttribute('aria-label', t(lang, 'pause'));
  el.moveStick.setAttribute('aria-label', t(lang, 'moveStick'));
  el.btnSprint.setAttribute('aria-label', t(lang, 'sprint'));
  el.labelSprint.textContent = t(lang, 'sprint');
  if (el.btnFire) el.btnFire.setAttribute('aria-label', t(lang, 'fireBtn'));
  if (el.labelFire) el.labelFire.textContent = t(lang, 'fireBtn');
  if (el.btnAim) el.btnAim.setAttribute('aria-label', t(lang, 'aimBtn'));
  if (el.labelAim) el.labelAim.textContent = t(lang, 'aimBtn');
  if (el.btnReload) el.btnReload.setAttribute('aria-label', t(lang, 'reloadBtn'));
  if (el.labelReload) el.labelReload.textContent = t(lang, 'reloadBtn');
  if (el.btnWeapon) el.btnWeapon.setAttribute('aria-label', t(lang, 'weaponSwitchBtn'));
  if (el.labelWeapon) el.labelWeapon.textContent = t(lang, 'weaponSwitchBtn');
  if (el.btnUnstuck) el.btnUnstuck.setAttribute('aria-label', t(lang, 'unstuck'));
  if (el.labelUnstuck) el.labelUnstuck.textContent = t(lang, 'unstuck');
  if (el.driveStick) el.driveStick.setAttribute('aria-label', t(lang, 'driveStickLabel'));
  el.btnLeft.setAttribute('aria-label', t(lang, 'steerLeft'));
  el.btnRight.setAttribute('aria-label', t(lang, 'steerRight'));
  el.btnGas.setAttribute('aria-label', t(lang, 'gas'));
  el.btnBrake.setAttribute('aria-label', t(lang, 'brake'));
  el.labelGas.textContent = t(lang, 'gas');
  el.labelBrake.textContent = t(lang, 'brake');
  el.pauseTitle.textContent = t(lang, 'pausedTitle');
  el.btnResume.textContent = t(lang, 'resume');
  el.btnRestart.textContent = t(lang, 'restart');
  el.btnLighting.textContent = t(lang, isNight ? 'lightingToGolden' : 'lightingToNight');
  el.btnLang.textContent = t(lang, 'languageToggle');
  el.btnInstall.textContent = t(lang, 'installApp');
  el.iosHint.textContent = t(lang, 'iosInstallSteps');
}

export function createLawHudController(el) {
  const starNodes = el.wantedStars ? Array.from(el.wantedStars.querySelectorAll('.wanted-star')) : [];
  let lastKey = '';
  let postBustToastTimer = 0;
  let postBustFineCents = 0;
  let postWastedToastTimer = 0;
  let postWastedFineCents = 0;
  let hideoutToastTimer = 0;

  return {
    reset() {
      postBustToastTimer = 0;
      postBustFineCents = 0;
      postWastedToastTimer = 0;
      postWastedFineCents = 0;
      hideoutToastTimer = 0;
      lastKey = '';
      if (el.bustedFade) el.bustedFade.style.opacity = '0';
      if (el.lawToast) el.lawToast.hidden = true;
    },

    showPostBustToast(fineCents) {
      postBustFineCents = fineCents;
      postBustToastTimer = 2.4;
      lastKey = '';
    },

    showPostWastedToast(fineCents) {
      postWastedFineCents = fineCents;
      postWastedToastTimer = 2.6;
      lastKey = '';
    },

    showHideoutToast() {
      hideoutToastTimer = 2.6;
      lastKey = '';
    },

    tickToast(dt) {
      if (postBustToastTimer > 0) postBustToastTimer = Math.max(0, postBustToastTimer - dt);
      if (postWastedToastTimer > 0) postWastedToastTimer = Math.max(0, postWastedToastTimer - dt);
      if (hideoutToastTimer > 0) hideoutToastTimer = Math.max(0, hideoutToastTimer - dt);
    },

    sync(wanted, lang, force = false, combat = null) {
      const searching = wanted.status === WANTED_STATES.SEARCHING;
      const blinkDim = searching && wanted.blinkPhase >= 0.5;
      const isWanted = wanted.status === WANTED_STATES.WANTED || searching;

      let toastMode = '';
      let toastText = '';
      let fadeOp = 0;
      if (combat && combat.wasted) {
        toastMode = 'busted';
        toastText = t(lang, 'wastedTitle');
        fadeOp = Math.min(0.86, 0.25 + (1 - combat.wastedTimer / PLAYER_COMBAT_CONFIG.wastedFadeSec) * 0.65);
      } else if (wanted.status === WANTED_STATES.BUSTED) {
        toastMode = 'busted';
        toastText = `${t(lang, 'bustedTitle')} · ${t(lang, 'finePrefix')} ${formatWalletCents(wanted.lastFineCents, lang)}`;
        fadeOp = Math.min(0.86, 0.25 + (1 - wanted.outcomeTimer / WANTED_CONFIG.bustedFadeSec) * 0.65);
      } else if (postWastedToastTimer > 0) {
        toastMode = 'busted';
        toastText = `${t(lang, 'wastedTitle')} · ${t(lang, 'finePrefix')} ${formatWalletCents(postWastedFineCents, lang)}`;
      } else if (postBustToastTimer > 0) {
        toastMode = 'busted';
        toastText = `${t(lang, 'bustedTitle')} · ${t(lang, 'finePrefix')} ${formatWalletCents(postBustFineCents, lang)}`;
      } else if (hideoutToastTimer > 0) {
        toastMode = 'escaped';
        toastText = t(lang, 'hideoutClearedToast');
      } else if (wanted.status === WANTED_STATES.ESCAPED) {
        toastMode = 'escaped';
        toastText = t(lang, 'escapedTitle');
      }

      if (el.bustedFade) {
        el.bustedFade.style.opacity = String(fadeOp);
      }

      const key = `${wanted.level}|${isWanted ? 1 : 0}|${blinkDim ? 1 : 0}|${wanted.walletCents}|${toastMode}|${toastText}|${lang}`;
      if (!force && key === lastKey) return;
      lastKey = key;

      if (el.wantedHud) el.wantedHud.setAttribute('aria-label', t(lang, 'wantedLabel'));
      if (el.wantedBar) el.wantedBar.classList.toggle('is-wanted', isWanted);
      if (el.wantedStars) el.wantedStars.classList.toggle('is-blink-dim', blinkDim);

      for (let i = 0; i < starNodes.length; i++) {
        starNodes[i].classList.toggle('is-filled', i < wanted.level);
      }
      if (el.walletValue) {
        el.walletValue.textContent = formatWalletCents(wanted.walletCents, lang);
      }
      if (el.lawToast) {
        if (toastMode) {
          el.lawToast.hidden = false;
          el.lawToast.textContent = toastText;
          el.lawToast.classList.toggle('is-busted', toastMode === 'busted');
          el.lawToast.classList.toggle('is-escaped', toastMode === 'escaped');
        } else {
          el.lawToast.hidden = true;
        }
      }
    },
  };
}

export function stepLawSystem({
  dt, wanted, crimes, police, player, car, pedestrians, traffic,
  world, camState, inputs, lawHud, refreshHudMode,
  combat = null, combatHud = null, delivery = null, garage = null, mission = null,
  policeObs = null, ragdollPool = null, qualityTier = 'high',
  onPlayerHit = null, onPersistWallet = null,
}) {
  lawHud.tickToast(dt);
  stepCrimeDetection(crimes, dt, wanted, player, car, pedestrians, police, world.buildingBoxes);
  const obs = policeObs || stepPolice(police, dt, wanted, player, car, world.worldColliders, traffic, camState, pedestrians);
  if (combat && combat.wasted) obs.bustTriggered = false;
  stepWanted(wanted, dt, obs);
  if (!combat || !combat.wasted) {
    const hideRes = stepGarageHideout(wanted, player, car, mission);
    if (hideRes.triggered) {
      lawHud.showHideoutToast();
      resetPoliceState(police);
      onPersistWallet?.();
    }
  }
  let lastHitX = null;
  let lastHitZ = null;
  stepPoliceShootback({
    dt, police, wanted, player, combat,
    buildingBoxes: world.buildingBoxes, combatFx: world.combatFx,
    onPlayerHit: (sx, sz) => {
      lastHitX = sx;
      lastHitZ = sz;
      onPlayerHit?.(sx, sz);
    },
  });

  if (combat && combat.wasted && !player.ragdollActive && ragdollPool) {
    triggerPlayerWastedRagdoll({
      ragdollPool, world, player, combat, hitFromX: lastHitX, hitFromZ: lastHitZ, qualityTier,
    });
  }

  if (combat && combat.wasted && combat.wastedTimer <= 0) {
    const fine = completeWastedRespawn(combat, wanted);
    forceWantedCleanAfterWasted(wanted);
    resetPoliceState(police);
    releasePlayerRagdolls(ragdollPool);
    if (delivery && (delivery.status === DELIVERY_STATES.GOTO_PICKUP || delivery.status === DELIVERY_STATES.GOTO_DROPOFF)) {
      resetDeliveryToIdle(delivery, false);
    }
    resetPlayerState(player);
    player.activeCarKind = 'player';
    if (Math.hypot(car.x - player.x, car.z - player.z) < 3.2) {
      const sel = garage?.selectedVehicle;
      if (sel) spawnCarAtGarage(car, sel.vehicleId, sel.colorId);
      else resetCarState(car);
    }
    Object.assign(camState, createOnFootCameraState(player, world.buildingBoxes, car, traffic));
    inputs.clear();
    world.combatFx?.reset();
    combatHud?.reset();
    lawHud.showPostWastedToast(fine);
    refreshHudMode(true);
    onPersistWallet?.();
    return 'wasted';
  }

  if (wanted.status === WANTED_STATES.BUSTED && wanted.outcomeTimer <= 0) {
    const fine = wanted.lastFineCents;
    completeBustedRespawn(wanted);
    resetCarState(car);
    resetPlayerState(player);
    player.activeCarKind = 'player';
    resetPoliceState(police);
    Object.assign(camState, createOnFootCameraState(player, world.buildingBoxes, car, traffic));
    inputs.clear();
    lawHud.showPostBustToast(fine);
    refreshHudMode(true);
    onPersistWallet?.();
    return 'busted';
  }
  return null;
}
