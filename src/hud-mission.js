/**
 * Story Mission HUD Controller:
 * - Mission tracker banner + directional arrow
 * - Mission Offer card (Prihvati / Odbij)
 * - Mission Fail / Checkpoint Retry card (Pokušaj ponovo / Odustani)
 * - Completion reward toast
 * Updates DOM strictly on state/value changes.
 */

import { formatWalletCents, t } from './i18n.js';
import { MISSION_STATES, getCurrentMissionStep } from './missions.js';

function getFailReasonKey(reason) {
  switch (reason) {
    case 'busted': return 'missionFailBusted';
    case 'vehicle_abandoned': return 'missionFailAbandoned';
    case 'time_limit': return 'missionFailTimeout';
    case 'contact_killed': return 'missionFailContact';
    default: return 'missionFailWasted';
  }
}

export function createMissionHudController({ onAccept, onDecline, onRetry, onAbandon } = {}) {
  const tracker = document.getElementById('mission-hud');
  const arrow = document.getElementById('mission-arrow');
  const titleEl = document.getElementById('mission-hud-title');
  const objEl = document.getElementById('mission-hud-obj');
  const toastEl = document.getElementById('mission-toast');

  const offerModal = document.getElementById('mission-offer-modal');
  const offerGiver = document.getElementById('mission-offer-giver');
  const offerTitle = document.getElementById('mission-offer-title');
  const offerDesc = document.getElementById('mission-offer-desc');
  const offerReward = document.getElementById('mission-offer-reward');
  const btnAccept = document.getElementById('btn-mission-accept');
  const btnDecline = document.getElementById('btn-mission-decline');

  const failModal = document.getElementById('mission-fail-modal');
  const failTitle = document.getElementById('mission-fail-title');
  const failReasonEl = document.getElementById('mission-fail-reason');
  const btnRetry = document.getElementById('btn-mission-retry');
  const btnAbandon = document.getElementById('btn-mission-abandon');

  btnAccept?.addEventListener('click', () => onAccept?.());
  btnDecline?.addEventListener('click', () => onDecline?.());
  btnRetry?.addEventListener('click', () => onRetry?.());
  btnAbandon?.addEventListener('click', () => onAbandon?.());

  let toastTimer = 0;
  let toastRewardCents = 0;
  let toastReplay = false;
  let lastTrackerKey = '';
  let lastOfferKey = '';
  let lastFailKey = '';
  let lastArrowDeg = 9999;

  return {
    isOfferOpen() {
      return Boolean(offerModal && !offerModal.hidden);
    },

    isFailOpen() {
      return Boolean(failModal && !failModal.hidden);
    },

    showCompletedToast(rewardCents) {
      toastRewardCents = Math.max(0, Math.round(rewardCents || 0));
      toastReplay = toastRewardCents === 0;
      toastTimer = 3.2;
    },

    reset() {
      toastTimer = 0;
      lastTrackerKey = '';
      lastOfferKey = '';
      lastFailKey = '';
      lastArrowDeg = 9999;
      if (tracker) tracker.hidden = true;
      if (toastEl) toastEl.hidden = true;
      if (offerModal) offerModal.hidden = true;
      if (failModal) failModal.hidden = true;
    },

    sync({ mission, target, refPos, camState, lang, cutsceneActive = false, dt = 0, force = false }) {
      if (toastTimer > 0 && dt > 0) {
        toastTimer = Math.max(0, toastTimer - dt);
      }

      // 1. Completion toast
      if (toastEl) {
        const showToast = toastTimer > 0;
        if (showToast) {
          const text = toastReplay
            ? `${t(lang, 'missionCompletedTitle')} · ${t(lang, 'missionReplayNoPay')}`
            : `${t(lang, 'missionCompletedTitle')} +${formatWalletCents(toastRewardCents, lang)}`;
          if (toastEl.hidden || toastEl.textContent !== text) {
            toastEl.textContent = text;
            toastEl.classList.add('is-completed');
            toastEl.hidden = false;
          }
        } else if (!toastEl.hidden) {
          toastEl.hidden = true;
        }
      }

      // 2. Offer Modal
      const showOffer = Boolean(mission && mission.status === MISSION_STATES.OFFERED && mission.missionDef);
      const offerKey = showOffer
        ? `${mission.missionDef.id}|${mission.completedIds.has(mission.missionDef.id) ? 1 : 0}|${lang}`
        : 'hidden';
      if (force || offerKey !== lastOfferKey) {
        lastOfferKey = offerKey;
        if (offerModal) offerModal.hidden = !showOffer;
        if (showOffer) {
          const def = mission.missionDef;
          const alreadyDone = mission.completedIds.has(def.id);
          if (offerGiver) offerGiver.textContent = t(lang, def.giverNameKey);
          if (offerTitle) offerTitle.textContent = t(lang, def.titleKey);
          if (offerDesc) offerDesc.textContent = t(lang, def.offerDescKey);
          if (offerReward) {
            offerReward.textContent = alreadyDone
              ? t(lang, 'missionReplayNoPay')
              : `+${formatWalletCents(def.rewardCents, lang)}`;
          }
          if (btnAccept) btnAccept.textContent = t(lang, 'missionOfferAccept');
          if (btnDecline) btnDecline.textContent = t(lang, 'missionOfferDecline');
        }
      }

      // 3. Fail / Checkpoint Retry Modal
      const showFail = Boolean(mission && mission.status === MISSION_STATES.FAILED);
      const failKey = showFail ? `${mission.failReason}|${lang}` : 'hidden';
      if (force || failKey !== lastFailKey) {
        lastFailKey = failKey;
        if (failModal) failModal.hidden = !showFail;
        if (showFail) {
          if (failTitle) failTitle.textContent = t(lang, 'missionFailedTitle');
          if (failReasonEl) failReasonEl.textContent = t(lang, getFailReasonKey(mission.failReason));
          if (btnRetry) btnRetry.textContent = t(lang, 'missionRetryBtn');
          if (btnAbandon) btnAbandon.textContent = t(lang, 'missionAbandonBtn');
        }
      }

      // 4. Active mission tracker
      const step = mission && mission.status === MISSION_STATES.ACTIVE && !cutsceneActive
        ? getCurrentMissionStep(mission)
        : null;
      const warnSec = step && mission.vehicleAbandonWarning
        ? Math.max(0, Math.ceil(mission.vehicleAbandonRemainingSec || 0))
        : -1;
      const trackerKey = step
        ? `${mission.missionDef.titleKey}|${step.objectiveKey}|${warnSec}|${lang}`
        : 'hidden';
      if (force || trackerKey !== lastTrackerKey) {
        lastTrackerKey = trackerKey;
        if (tracker) tracker.hidden = !step;
        if (step) {
          tracker.setAttribute('aria-label', t(lang, 'missionLabel'));
          if (titleEl) titleEl.textContent = t(lang, mission.missionDef.titleKey);
          if (objEl) {
            objEl.textContent = warnSec >= 0
              ? `${t(lang, 'missionVehicleWarn')} (${warnSec} ${t(lang, 'secondsUnit')})`
              : t(lang, step.objectiveKey);
            objEl.style.color = warnSec >= 0 ? '#ffd166' : '';
          }
        }
      }

      if (step && arrow && target && refPos && camState) {
        const fwdX = camState.lookX - camState.posX;
        const fwdZ = camState.lookZ - camState.posZ;
        const toX = target.x - refPos.x;
        const toZ = target.z - refPos.z;
        const fwdDot = fwdX * toX + fwdZ * toZ;
        const rightDot = -fwdZ * toX + fwdX * toZ;
        const deg = Math.round((Math.atan2(rightDot, fwdDot) * 180) / Math.PI);
        if (force || Math.abs(deg - lastArrowDeg) >= 2) {
          lastArrowDeg = deg;
          arrow.style.transform = `rotate(${deg}deg)`;
        }
      } else if (arrow && step && !target && lastArrowDeg !== 0) {
        lastArrowDeg = 0;
        arrow.style.transform = 'rotate(0deg)';
      }
    },
  };
}
