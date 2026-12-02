/**
 * Wanted HUD, toast notifications, busted fade & respawn coordinator.
 * Keeps main.js concise and avoids redundant DOM writes.
 */

import { t, formatWalletCents } from './i18n.js';
import { resetCarState } from './physics.js';
import { resetPlayerState } from './player.js';
import { createOnFootCameraState } from './camera.js';
import {
  WANTED_STATES,
  WANTED_CONFIG,
  completeBustedRespawn,
  stepWanted,
} from './wanted.js';
import { stepCrimeDetection } from './crimes.js';
import { stepPolice, resetPoliceState } from './police.js';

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
    btnContext: byId('btn-context'), labelContext: byId('label-context'),
    btnUnstuck: byId('btn-unstuck'), labelUnstuck: byId('label-unstuck'),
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
  if (el.btnUnstuck) el.btnUnstuck.setAttribute('aria-label', t(lang, 'unstuck'));
  if (el.labelUnstuck) el.labelUnstuck.textContent = t(lang, 'unstuck');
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

  return {
    reset() {
      postBustToastTimer = 0;
      postBustFineCents = 0;
      lastKey = '';
      if (el.bustedFade) el.bustedFade.style.opacity = '0';
      if (el.lawToast) el.lawToast.hidden = true;
    },

    showPostBustToast(fineCents) {
      postBustFineCents = fineCents;
      postBustToastTimer = 2.4;
      lastKey = '';
    },

    tickToast(dt) {
      if (postBustToastTimer > 0) {
        postBustToastTimer = Math.max(0, postBustToastTimer - dt);
      }
    },

    sync(wanted, lang, force = false) {
      const searching = wanted.status === WANTED_STATES.SEARCHING;
      const blinkDim = searching && wanted.blinkPhase >= 0.5;
      const isWanted = wanted.status === WANTED_STATES.WANTED || searching;

      let toastMode = '';
      let toastText = '';
      if (wanted.status === WANTED_STATES.BUSTED) {
        toastMode = 'busted';
        toastText = `${t(lang, 'bustedTitle')} · ${t(lang, 'finePrefix')} ${formatWalletCents(wanted.lastFineCents, lang)}`;
      } else if (postBustToastTimer > 0) {
        toastMode = 'busted';
        toastText = `${t(lang, 'bustedTitle')} · ${t(lang, 'finePrefix')} ${formatWalletCents(postBustFineCents, lang)}`;
      } else if (wanted.status === WANTED_STATES.ESCAPED) {
        toastMode = 'escaped';
        toastText = t(lang, 'escapedTitle');
      }

      if (el.bustedFade) {
        const fadeOp = wanted.status === WANTED_STATES.BUSTED
          ? Math.min(0.86, 0.25 + (1 - wanted.outcomeTimer / WANTED_CONFIG.bustedFadeSec) * 0.65)
          : 0;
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
  dt,
  wanted,
  crimes,
  police,
  player,
  car,
  pedestrians,
  traffic,
  world,
  camState,
  inputs,
  lawHud,
  refreshHudMode,
}) {
  lawHud.tickToast(dt);
  stepCrimeDetection(crimes, dt, wanted, player, car, pedestrians, police, world.buildingBoxes);
  const policeObs = stepPolice(police, dt, wanted, player, car, world.worldColliders, traffic, camState, pedestrians);
  stepWanted(wanted, dt, policeObs);

  if (wanted.status === WANTED_STATES.BUSTED && wanted.outcomeTimer <= 0) {
    const fine = wanted.lastFineCents;
    completeBustedRespawn(wanted);
    resetCarState(car);
    resetPlayerState(player);
    resetPoliceState(police);
    Object.assign(camState, createOnFootCameraState(player, world.buildingBoxes, car, traffic));
    inputs.clear();
    lawHud.showPostBustToast(fine);
    refreshHudMode(true);
  }
}
