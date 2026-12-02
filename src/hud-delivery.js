/**
 * Delivery HUD controller: compact objective line, distance (m), timer (s),
 * directional target arrow, and localized outcome toasts.
 * Updates DOM only when rendered values change.
 */

import { t, formatWalletCents } from './i18n.js';
import { DELIVERY_STATES, getActiveDeliveryTarget } from './delivery.js';

export function createDeliveryHudController() {
  const box = document.getElementById('delivery-hud');
  const arrow = document.getElementById('delivery-arrow');
  const objective = document.getElementById('delivery-objective');
  const meta = document.getElementById('delivery-meta');
  const toast = document.getElementById('delivery-toast');

  let lastHudKey = '';
  let lastArrowDeg = 9999;
  let lastToastKey = '';

  return {
    reset() {
      lastHudKey = '';
      lastArrowDeg = 9999;
      lastToastKey = '';
      if (box) box.hidden = true;
      if (toast) toast.hidden = true;
    },

    sync(delivery, player, car, camState, lang, force = false) {
      const activeRun =
        delivery &&
        (delivery.status === DELIVERY_STATES.GOTO_PICKUP ||
          delivery.status === DELIVERY_STATES.GOTO_DROPOFF);

      if (box) {
        if (!activeRun) {
          if (force || lastHudKey !== 'hidden') {
            lastHudKey = 'hidden';
            box.hidden = true;
          }
        } else {
          let objKey = 'deliveryDropoff';
          if (delivery.needsCar) {
            objKey = 'deliveryGetInCar';
          } else if (delivery.status === DELIVERY_STATES.GOTO_PICKUP) {
            objKey = 'deliveryGotoPickup';
          } else {
            const stop = delivery.stops[delivery.stopIndex];
            objKey = stop && stop.isTurnaround ? 'deliveryTurnaround' : 'deliveryDropoff';
          }
          const secLeft = Math.max(0, Math.ceil(delivery.timeLeftSec));
          const distM = Math.max(0, Math.round(delivery.remainingMeters));
          const isDropoff = delivery.status === DELIVERY_STATES.GOTO_DROPOFF && !delivery.needsCar;
          const isLowTime = secLeft <= 15;
          const hudKey = `${objKey}|${distM}|${secLeft}|${isDropoff ? 1 : 0}|${isLowTime ? 1 : 0}|${lang}`;

          if (force || hudKey !== lastHudKey) {
            lastHudKey = hudKey;
            box.hidden = false;
            box.setAttribute('aria-label', t(lang, 'deliveryLabel'));
            box.classList.toggle('is-dropoff', isDropoff);
            box.classList.toggle('is-low-time', isLowTime);
            if (objective) objective.textContent = t(lang, objKey);
            if (meta) {
              meta.textContent = `${distM} ${t(lang, 'metersUnit')} · ${secLeft} ${t(lang, 'secondsUnit')}`;
            }
          }

          if (arrow && camState) {
            const target = getActiveDeliveryTarget(delivery, car);
            if (target) {
              const inCar = player && (player.mode === 'DRIVING' || player.mode === 'ENTERING');
              const refX = inCar && car ? car.x : (player ? player.x : 0);
              const refZ = inCar && car ? car.z : (player ? player.z : 0);
              const fwdX = camState.lookX - camState.posX;
              const fwdZ = camState.lookZ - camState.posZ;
              const toX = target.x - refX;
              const toZ = target.z - refZ;
              const fwdDot = fwdX * toX + fwdZ * toZ;
              const rightDot = -fwdZ * toX + fwdX * toZ;
              const deg = Math.round((Math.atan2(rightDot, fwdDot) * 180) / Math.PI);
              if (force || Math.abs(deg - lastArrowDeg) >= 2) {
                lastArrowDeg = deg;
                arrow.style.transform = `rotate(${deg}deg)`;
              }
            }
          }
        }
      }

      if (toast) {
        let toastText = '';
        let toastMode = '';
        if (delivery && delivery.toastTimer > 0 && delivery.toastKind) {
          toastMode = delivery.toastKind;
          if (toastMode === 'pickup') {
            toastText = t(lang, 'deliveryPickupToast');
          } else if (toastMode === 'completed') {
            toastText = `${t(lang, 'deliveryDoneToast')} +${formatWalletCents(delivery.toastCents, lang)}`;
          } else if (toastMode === 'failed') {
            toastText = t(
              lang,
              delivery.lastFailReason === 'timeout' ? 'deliveryFailTimeout' : 'deliveryFailBusted'
            );
          }
        }
        const tKey = `${toastMode}|${toastText}|${lang}`;
        if (force || tKey !== lastToastKey) {
          lastToastKey = tKey;
          if (toastMode && toastText) {
            toast.hidden = false;
            toast.textContent = toastText;
            toast.classList.toggle('is-pickup', toastMode === 'pickup');
            toast.classList.toggle('is-completed', toastMode === 'completed');
            toast.classList.toggle('is-failed', toastMode === 'failed');
          } else {
            toast.hidden = true;
          }
        }
      }
    },
  };
}
