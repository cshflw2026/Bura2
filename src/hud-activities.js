/**
 * HUD controller for repeatable daily activities:
 * - Fish Market 3-card Contract Board modal
 * - Street Race countdown banner & live HUD (place 1/3, checkpoint, timer, off-route alert)
 * - Active Contract HUD (cargo, zone, modifier, bumps/timer)
 * - Store Robbery hold progress bar & alarm/cash toasts
 * Zero per-frame DOM allocations.
 */

import { t, formatWalletCents } from './i18n.js';
import { RACE_STATES } from './street-race.js';
import {
  CONTRACT_STATES,
  CONTRACT_MODIFIERS,
  getContractDiminishingPct,
  isContractCompletedToday,
  canAcceptContract,
  getActiveContractTarget,
} from './delivery-contracts.js';
import { STORE_STATES, ROBBERY_CONFIG } from './store-robbery.js';

function formatRaceClock(ms) {
  const safe = Math.max(0, Math.round(Number.isFinite(ms) ? ms : 0));
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const tenths = Math.floor((safe % 1000) / 100);
  return `${mins}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function createActivitiesHudController({
  getLang,
  getWanted,
  getContracts,
  getDelivery,
  getMission,
  getStreetRace,
  onAcceptContract,
  onModalChange,
}) {
  const byId = (id) => document.getElementById(id);
  const actBox = byId('activity-hud');
  const actArrow = byId('activity-arrow');
  const actTitle = byId('activity-title');
  const actMeta = byId('activity-meta');
  const actProgressWrap = byId('activity-progress-wrap');
  const actProgressFill = byId('activity-progress-fill');
  const actToast = byId('activity-toast');
  const countdownEl = byId('race-countdown-banner');

  const modal = byId('contracts-modal');
  const modalTitle = byId('contracts-title');
  const modalDesc = byId('contracts-desc');
  const modalRate = byId('contracts-rate');
  const modalWallet = byId('contracts-wallet');
  const modalFeedback = byId('contracts-feedback');
  const modalClose = byId('btn-contracts-close');
  const modalGrid = byId('contracts-grid');

  const cardViews = [];
  let isOpen = false;
  let feedbackKey = '';
  let lastHudKey = '';
  let lastArrowDeg = 9999;
  let lastToastKey = '';
  let lastCountdownKey = '';
  let lastFillPct = -1;

  function buildContractCards() {
    if (!modalGrid) return;
    modalGrid.textContent = '';
    cardViews.length = 0;
    for (let slot = 0; slot < 3; slot++) {
      const card = document.createElement('div');
      card.className = 'contract-card';

      const top = document.createElement('div');
      top.className = 'contract-card-top';
      const badge = document.createElement('span');
      badge.className = 'contract-mod-badge';
      const reward = document.createElement('span');
      reward.className = 'contract-reward';
      top.append(badge, reward);

      const zone = document.createElement('h3');
      zone.className = 'contract-zone';
      const cargo = document.createElement('div');
      cargo.className = 'contract-cargo';
      const stats = document.createElement('div');
      stats.className = 'contract-stats';
      const modDesc = document.createElement('p');
      modDesc.className = 'contract-mod-desc';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'menu-btn primary contract-accept-btn';
      btn.dataset.slot = String(slot);
      btn.addEventListener('click', () => {
        const contracts = getContracts();
        const c = contracts?.dailyContracts?.[slot];
        if (!c) return;
        const res = onAcceptContract(c.id);
        if (res?.ok) {
          close();
        } else {
          feedbackKey = res?.reasonKey || 'contractUnavailable';
          syncModalUI();
        }
      });

      card.append(top, zone, cargo, stats, modDesc, btn);
      modalGrid.appendChild(card);
      cardViews.push({ card, badge, reward, zone, cargo, stats, modDesc, btn });
    }
  }

  function syncModalUI() {
    const lang = getLang();
    const wanted = getWanted();
    const contracts = getContracts();
    const delivery = getDelivery?.();
    const mission = getMission?.();
    const race = getStreetRace?.();
    const ratePct = getContractDiminishingPct(contracts);

    if (modalTitle) modalTitle.textContent = t(lang, 'contractsTitle');
    if (modalDesc) modalDesc.textContent = t(lang, 'contractsDesc');
    if (modalClose) modalClose.setAttribute('aria-label', t(lang, 'close'));
    if (modalWallet) modalWallet.textContent = formatWalletCents(wanted.walletCents, lang);
    if (modalRate) modalRate.textContent = `${t(lang, 'contractsDiminishingLabel')}: ${ratePct}%`;
    if (modalFeedback) {
      if (feedbackKey) {
        modalFeedback.hidden = false;
        modalFeedback.textContent = t(lang, feedbackKey);
        modalFeedback.classList.add('is-error');
      } else {
        modalFeedback.hidden = true;
      }
    }

    const missionBlocked = Boolean(mission && mission.status !== 'IDLE');
    const deliveryBlocked = Boolean(delivery && delivery.status !== 'IDLE');
    const raceBlocked = Boolean(race && (race.status === RACE_STATES.COUNTDOWN || race.status === RACE_STATES.RACING));

    for (let i = 0; i < cardViews.length; i++) {
      const v = cardViews[i];
      const c = contracts?.dailyContracts?.[i];
      if (!c) {
        v.card.hidden = true;
        continue;
      }
      v.card.hidden = false;
      const mod = CONTRACT_MODIFIERS[c.modifierId] || CONTRACT_MODIFIERS.STANDARD;
      const done = isContractCompletedToday(contracts, c.id);
      const effectiveCents = Math.floor((c.basePayoutCents * ratePct) / 100);
      const check = canAcceptContract(contracts, c.id, wanted, { missionBlocked, deliveryBlocked, raceBlocked });

      v.badge.textContent = t(lang, mod.labelKey);
      v.badge.dataset.mod = c.modifierId;
      v.reward.textContent = formatWalletCents(effectiveCents, lang);
      v.zone.textContent = t(lang, c.zoneKey);
      v.cargo.textContent = t(lang, c.cargoKey);
      v.stats.textContent = `${c.distanceMeters} ${t(lang, 'metersUnit')} · ${Math.round(c.timeLimitSec)} ${t(lang, 'secondsUnit')}`;
      v.modDesc.textContent = t(lang, mod.descKey);
      v.card.classList.toggle('is-done', done);
      v.btn.disabled = !check.ok;
      v.btn.textContent = done
        ? t(lang, 'contractsDoneBadge')
        : check.ok ? t(lang, 'contractsAccept') : t(lang, check.reasonKey);
    }
  }

  function open() {
    if (!modal) return;
    isOpen = true;
    feedbackKey = '';
    syncModalUI();
    modal.hidden = false;
    onModalChange?.(true);
  }

  function close() {
    if (!modal || !isOpen) return;
    isOpen = false;
    feedbackKey = '';
    modal.hidden = true;
    onModalChange?.(false);
  }

  function resolveToastText(streetRace, contracts, storeRobbery, lang) {
    if (streetRace && streetRace.toastTimer > 0 && streetRace.toastKind) {
      if (streetRace.toastKind === 'won') {
        if (streetRace.toastCents > 0) return { mode: 'completed', text: `${t(lang, 'raceWonToast')} +${formatWalletCents(streetRace.toastCents, lang)}` };
        return { mode: 'completed', text: t(lang, 'raceFinishedReplayToast') };
      }
      if (streetRace.toastKind === 'finished') {
        const prefix = streetRace.lastPlace === 2 ? t(lang, 'raceSecondToast') : t(lang, 'raceThirdToast');
        return {
          mode: streetRace.toastCents > 0 ? 'completed' : 'neutral',
          text: streetRace.toastCents > 0 ? `${prefix} +${formatWalletCents(streetRace.toastCents, lang)}` : prefix,
        };
      }
      if (streetRace.toastKind === 'dnf') {
        return { mode: 'failed', text: `${t(lang, 'raceDnfPrefix')} · ${t(lang, `raceDnf_${streetRace.lastFailReason}`)}` };
      }
    }
    if (contracts && contracts.toastTimer > 0 && contracts.toastKind) {
      if (contracts.toastKind === 'contract_completed') {
        return { mode: 'completed', text: `${t(lang, 'contractCompletedToast')} +${formatWalletCents(contracts.toastCents, lang)}` };
      }
      if (contracts.toastKind === 'contract_failed') {
        return { mode: 'failed', text: `${t(lang, 'contractFailedPrefix')} · ${t(lang, `contractFail_${contracts.lastFailReason}`)}` };
      }
    }
    if (storeRobbery && storeRobbery.toastTimer > 0 && storeRobbery.toastKind) {
      if (storeRobbery.toastKind === 'complete') {
        return { mode: 'completed', text: `${t(lang, 'robberyCompleteToast')} +${formatWalletCents(storeRobbery.toastCents, lang)}` };
      }
      if (storeRobbery.toastKind === 'partial') {
        return { mode: 'completed', text: `${t(lang, 'robberyPartialToast')} +${formatWalletCents(storeRobbery.toastCents, lang)}` };
      }
      if (storeRobbery.toastKind === 'robbery_clerk_shot') {
        return { mode: 'failed', text: t(lang, 'robberyClerkShotToast') };
      }
    }
    return null;
  }

  buildContractCards();
  modalClose?.addEventListener('click', close);

  return {
    open,
    close,
    syncModalUI,
    isOpen: () => isOpen,
    reset() {
      close();
      lastHudKey = '';
      lastArrowDeg = 9999;
      lastToastKey = '';
      lastCountdownKey = '';
      lastFillPct = -1;
      if (actBox) actBox.hidden = true;
      if (actToast) actToast.hidden = true;
      if (countdownEl) countdownEl.hidden = true;
    },
    sync({ streetRace, contracts, storeRobbery, player, activeCar, camState, lang, force = false }) {
      if (isOpen) syncModalUI();

      // 1. Countdown 3-2-1-GO banner
      let cdText = '';
      let cdMode = '';
      if (streetRace?.status === RACE_STATES.COUNTDOWN && streetRace.countdownDisplay > 0) {
        cdText = String(streetRace.countdownDisplay);
        cdMode = 'count';
      } else if (streetRace && streetRace.goBannerTimer > 0) {
        cdText = t(lang, 'raceCountdownGo');
        cdMode = 'go';
      }
      const cdKey = `${cdMode}|${cdText}`;
      if (countdownEl && (force || cdKey !== lastCountdownKey)) {
        lastCountdownKey = cdKey;
        countdownEl.hidden = !cdText;
        if (cdText) {
          countdownEl.textContent = cdText;
          countdownEl.classList.toggle('is-go', cdMode === 'go');
        }
      }

      // 2. Activity HUD card (Race / Active Contract / Active Robbery)
      let mode = 'hidden';
      let titleText = '';
      let metaText = '';
      let arrowTarget = null;
      let progressPct = -1;
      let isAlert = false;

      const activeStore = storeRobbery?.activeStoreId
        ? storeRobbery.stores.find((s) => s.id === storeRobbery.activeStoreId)
        : null;

      if (streetRace && (streetRace.status === RACE_STATES.COUNTDOWN || streetRace.status === RACE_STATES.RACING)) {
        mode = 'race';
        const cps = streetRace.route?.checkpoints || [];
        const cpDone = Math.min(cps.length, streetRace.playerCheckpointIndex + 1);
        titleText = `${t(lang, 'racePlacePrefix')} ${streetRace.playerPlace}/3 · ${t(lang, 'raceCpPrefix')} ${cpDone}/${cps.length}`;
        metaText = streetRace.offRouteActive
          ? t(lang, 'raceOffRoute')
          : `${formatRaceClock(streetRace.elapsedMs)}${streetRace.isFreeReplay ? ` · ${t(lang, 'raceReplayBadge')}` : ''}`;
        isAlert = Boolean(streetRace.offRouteActive);
        const cp = cps[Math.min(streetRace.playerCheckpointIndex, Math.max(0, cps.length - 1))];
        if (cp) arrowTarget = cp;
      } else if (contracts && contracts.status === CONTRACT_STATES.ACTIVE && contracts.activeContract) {
        mode = 'contract';
        const c = contracts.activeContract;
        const secLeft = Math.max(0, Math.ceil(contracts.timeLeftSec));
        const distM = Math.max(0, Math.round(contracts.remainingMeters));
        titleText = contracts.needsCar
          ? t(lang, 'contractObjectiveGetInCar')
          : `${t(lang, 'contractObjectiveDropoff')} ${t(lang, c.zoneKey)}`;
        const bumpStr = c.maxBumps < 10 ? ` · ${t(lang, 'contractBumpsLabel')} ${contracts.bumps}/${c.maxBumps}` : '';
        metaText = `${distM} ${t(lang, 'metersUnit')} · ${secLeft} ${t(lang, 'secondsUnit')}${bumpStr}`;
        isAlert = secLeft <= 15 || (c.maxBumps < 10 && contracts.bumps >= c.maxBumps);
        arrowTarget = getActiveContractTarget(contracts, activeCar);
      } else if (activeStore && (activeStore.status === STORE_STATES.THREATENING || activeStore.status === STORE_STATES.ROBBING)) {
        mode = 'robbery';
        titleText = t(lang, activeStore.nameKey);
        if (activeStore.status === STORE_STATES.THREATENING) {
          progressPct = Math.round(Math.min(100, (activeStore.threatTimer / ROBBERY_CONFIG.threatDurationSec) * 100));
          metaText = t(lang, 'robberyThreatening');
        } else {
          progressPct = Math.round(Math.min(100, (activeStore.robTimer / ROBBERY_CONFIG.robDurationSec) * 100));
          metaText = activeStore.alarmTriggered ? `${t(lang, 'robberyAlarmOn')} · ${progressPct}%` : `${t(lang, 'robberyRobbing')} ${progressPct}%`;
          isAlert = activeStore.alarmTriggered;
        }
      }

      const hudKey = `${mode}|${titleText}|${metaText}|${isAlert ? 1 : 0}|${lang}`;
      if (actBox && (force || hudKey !== lastHudKey)) {
        lastHudKey = hudKey;
        actBox.hidden = mode === 'hidden';
        if (mode !== 'hidden') {
          actBox.dataset.mode = mode;
          actBox.classList.toggle('is-low-time', isAlert);
          actBox.classList.toggle('is-dropoff', mode === 'contract' && !contracts.needsCar);
          if (actTitle) actTitle.textContent = titleText;
          if (actMeta) actMeta.textContent = metaText;
          if (actArrow) actArrow.hidden = !arrowTarget;
          if (actProgressWrap) actProgressWrap.hidden = progressPct < 0;
        }
      }
      if (actProgressFill && progressPct >= 0 && (force || progressPct !== lastFillPct)) {
        lastFillPct = progressPct;
        actProgressFill.style.width = `${progressPct}%`;
      }
      if (actArrow && arrowTarget && camState) {
        const inCar = player && (player.mode === 'DRIVING' || player.mode === 'ENTERING');
        const refX = inCar && activeCar ? activeCar.x : (player ? player.x : 0);
        const refZ = inCar && activeCar ? activeCar.z : (player ? player.z : 0);
        const fwdX = camState.lookX - camState.posX;
        const fwdZ = camState.lookZ - camState.posZ;
        const toX = arrowTarget.x - refX;
        const toZ = arrowTarget.z - refZ;
        const deg = Math.round((Math.atan2(-fwdZ * toX + fwdX * toZ, fwdX * toX + fwdZ * toZ) * 180) / Math.PI);
        if (force || Math.abs(deg - lastArrowDeg) >= 2) {
          lastArrowDeg = deg;
          actArrow.style.transform = `rotate(${deg}deg)`;
        }
      }

      // 3. Activity toast
      if (actToast) {
        const toastData = resolveToastText(streetRace, contracts, storeRobbery, lang);
        const tKey = toastData ? `${toastData.mode}|${toastData.text}` : '';
        if (force || tKey !== lastToastKey) {
          lastToastKey = tKey;
          if (toastData) {
            actToast.hidden = false;
            actToast.textContent = toastData.text;
            actToast.classList.toggle('is-completed', toastData.mode === 'completed');
            actToast.classList.toggle('is-failed', toastData.mode === 'failed');
          } else {
            actToast.hidden = true;
          }
        }
      }
    },
  };
}
