/**
 * Garage modal UI controller listing owned cars and swapping active spawned vehicle.
 * Zero per-open listener leaks (single delegated click handler).
 */

import { t } from './i18n.js';
import { getVehicleSpec, getVehicleColorSpec } from './vehicles.js';
import { selectGarageVehicle } from './garage.js';

export function createGarageController({
  getLang,
  getWanted,
  getDelivery,
  getGarage,
  getCar,
  onVehicleSelected,
  onModalChange,
}) {
  const byId = (id) => document.getElementById(id);
  const modal = byId('garage-modal');
  const titleEl = byId('garage-title');
  const feedbackEl = byId('garage-feedback');
  const closeBtn = byId('btn-garage-close');
  const listEl = byId('garage-list');

  let isOpen = false;
  let feedbackKey = '';
  let feedbackError = false;

  function syncUI() {
    const lang = getLang();
    const garage = getGarage();
    if (titleEl) titleEl.textContent = t(lang, 'garageTitle');
    if (closeBtn) closeBtn.setAttribute('aria-label', t(lang, 'close'));
    if (feedbackEl) {
      if (feedbackKey) {
        feedbackEl.hidden = false;
        feedbackEl.textContent = t(lang, feedbackKey);
        feedbackEl.classList.toggle('is-error', feedbackError);
      } else {
        feedbackEl.hidden = true;
      }
    }
    if (!listEl) return;

    listEl.textContent = '';
    const owned = garage.ownedVehicles || [];
    const selected = garage.selectedVehicle || { vehicleId: 'starter', colorId: 'coral' };

    for (let i = 0; i < owned.length; i++) {
      const entry = owned[i];
      const spec = getVehicleSpec(entry.vehicleId);
      const col = getVehicleColorSpec(spec.id, entry.colorId);
      const isSelected = selected.vehicleId === spec.id && selected.colorId === col.id;

      const row = document.createElement('div');
      row.className = isSelected ? 'garage-item is-selected' : 'garage-item';

      const meta = document.createElement('div');
      meta.className = 'garage-item-meta';

      const dot = document.createElement('span');
      dot.className = 'garage-color-dot';
      dot.style.backgroundColor = col.hex;

      const textWrap = document.createElement('div');
      textWrap.className = 'garage-item-text';

      const nameEl = document.createElement('span');
      nameEl.className = 'garage-item-name';
      nameEl.textContent = spec.name[lang] || spec.name.hr;

      const colorEl = document.createElement('span');
      colorEl.className = 'garage-item-color';
      colorEl.textContent = col.name[lang] || col.name.hr;

      textWrap.append(nameEl, colorEl);
      meta.append(dot, textWrap);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = isSelected
        ? 'menu-btn garage-select-btn'
        : 'menu-btn primary garage-select-btn';
      btn.disabled = isSelected;
      btn.dataset.vehicleId = spec.id;
      btn.dataset.colorId = col.id;
      btn.textContent = t(lang, isSelected ? 'garageActive' : 'garageSelect');

      row.append(meta, btn);
      listEl.appendChild(row);
    }
  }

  function selectCar(vehicleId, colorId) {
    const garage = getGarage();
    const res = selectGarageVehicle({
      ownedVehicles: garage.ownedVehicles,
      selectedVehicle: garage.selectedVehicle,
      vehicleId,
      colorId,
      car: getCar(),
      wanted: getWanted(),
      delivery: getDelivery(),
    });
    if (res.ok) {
      feedbackKey = 'garageSpawnedToast';
      feedbackError = false;
      syncUI();
      onVehicleSelected(garage.selectedVehicle);
    } else {
      feedbackKey = res.reasonKey;
      feedbackError = true;
      syncUI();
    }
    return res;
  }

  listEl?.addEventListener('click', (e) => {
    const btn = e.target && e.target.closest ? e.target.closest('.garage-select-btn') : null;
    if (!btn || btn.disabled) return;
    selectCar(btn.dataset.vehicleId, btn.dataset.colorId);
  });

  function open() {
    if (!modal) return;
    isOpen = true;
    feedbackKey = '';
    feedbackError = false;
    syncUI();
    modal.hidden = false;
    onModalChange(true);
  }

  function close() {
    if (!modal || !isOpen) return;
    isOpen = false;
    feedbackKey = '';
    modal.hidden = true;
    onModalChange(false);
  }

  closeBtn?.addEventListener('click', close);

  return {
    open,
    close,
    syncUI,
    selectCar,
    isOpen: () => isOpen,
  };
}
