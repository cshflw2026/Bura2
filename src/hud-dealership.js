/**
 * Dealership modal UI controller (4-car 844x390 non-scrolling grid,
 * 44px+ color swatches, integer-cent prices, and disabled purchase reasons).
 * Zero per-open/close DOM or listener leaks.
 */

import { t, formatWalletCents } from './i18n.js';
import { PURCHASABLE_VEHICLE_IDS, VEHICLE_CATALOG } from './vehicles.js';
import { canPurchaseVehicle, purchaseVehicle } from './dealership.js';

export function createDealershipController({
  getLang,
  getWanted,
  getDelivery,
  getGarage,
  getMission = null,
  onPurchaseSuccess,
  onModalChange,
}) {
  const byId = (id) => document.getElementById(id);
  const modal = byId('dealership-modal');
  const titleEl = byId('dealership-title');
  const walletEl = byId('dealership-wallet');
  const feedbackEl = byId('dealership-feedback');
  const closeBtn = byId('btn-dealership-close');
  const gridEl = byId('dealership-grid');

  const chosenColor = {};
  const cardViews = [];
  let isOpen = false;
  let feedbackKey = '';
  let feedbackError = false;

  function buildCards() {
    if (!gridEl) return;
    gridEl.textContent = '';
    for (let i = 0; i < PURCHASABLE_VEHICLE_IDS.length; i++) {
      const id = PURCHASABLE_VEHICLE_IDS[i];
      const spec = VEHICLE_CATALOG[id];
      chosenColor[id] = spec.colors[0].id;

      const card = document.createElement('div');
      card.className = 'dealer-card';
      card.dataset.vehicleId = id;

      const nameEl = document.createElement('h3');
      nameEl.className = 'dealer-name';

      const priceEl = document.createElement('div');
      priceEl.className = 'dealer-price';

      const statsEl = document.createElement('div');
      statsEl.className = 'dealer-stats';
      const statKeys = [
        ['statSpeed', spec.stats.speed],
        ['statHandling', spec.stats.handling],
        ['statSize', spec.stats.size],
      ];
      const statLabels = [];
      for (let s = 0; s < statKeys.length; s++) {
        const [labelKey, val] = statKeys[s];
        const row = document.createElement('div');
        row.className = 'stat-row';
        const lbl = document.createElement('span');
        lbl.className = 'stat-label';
        const pips = document.createElement('span');
        pips.className = 'stat-pips';
        for (let p = 0; p < 5; p++) {
          const pip = document.createElement('span');
          pip.className = p < val ? 'stat-pip is-on' : 'stat-pip';
          pips.appendChild(pip);
        }
        row.append(lbl, pips);
        statsEl.appendChild(row);
        statLabels.push({ lbl, labelKey });
      }

      const swatchesEl = document.createElement('div');
      swatchesEl.className = 'swatch-row';
      const swatchBtns = [];
      for (let c = 0; c < spec.colors.length; c++) {
        const col = spec.colors[c];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'swatch-btn';
        btn.style.backgroundColor = col.hex;
        btn.dataset.vehicleId = id;
        btn.dataset.colorId = col.id;
        btn.addEventListener('click', () => {
          chosenColor[id] = col.id;
          feedbackKey = '';
          syncUI();
        });
        swatchesEl.appendChild(btn);
        swatchBtns.push({ btn, col });
      }

      const buyBtn = document.createElement('button');
      buyBtn.type = 'button';
      buyBtn.className = 'menu-btn primary dealer-buy-btn';
      buyBtn.dataset.vehicleId = id;
      buyBtn.addEventListener('click', () => {
        const garage = getGarage();
        const res = purchaseVehicle({
          wanted: getWanted(),
          ownedVehicles: garage.ownedVehicles,
          vehicleId: id,
          colorId: chosenColor[id],
          delivery: getDelivery(),
          mission: getMission ? getMission() : null,
        });
        if (res.ok) {
          feedbackKey = 'dealerBoughtToast';
          feedbackError = false;
          syncUI();
          onPurchaseSuccess(res.entry);
        } else {
          feedbackKey = res.reasonKey;
          feedbackError = true;
          syncUI();
        }
      });

      card.append(nameEl, priceEl, statsEl, swatchesEl, buyBtn);
      gridEl.appendChild(card);
      cardViews.push({ spec, nameEl, priceEl, statLabels, swatchBtns, buyBtn });
    }
  }

  function syncUI() {
    const lang = getLang();
    const wanted = getWanted();
    const delivery = getDelivery();
    const garage = getGarage();

    if (titleEl) titleEl.textContent = t(lang, 'dealershipTitle');
    if (closeBtn) closeBtn.setAttribute('aria-label', t(lang, 'close'));
    if (walletEl) walletEl.textContent = formatWalletCents(wanted.walletCents, lang);
    if (feedbackEl) {
      if (feedbackKey) {
        feedbackEl.hidden = false;
        feedbackEl.textContent = t(lang, feedbackKey);
        feedbackEl.classList.toggle('is-error', feedbackError);
      } else {
        feedbackEl.hidden = true;
      }
    }

    for (let i = 0; i < cardViews.length; i++) {
      const view = cardViews[i];
      const { spec, nameEl, priceEl, statLabels, swatchBtns, buyBtn } = view;
      const activeColor = chosenColor[spec.id] || spec.colors[0].id;
      nameEl.textContent = spec.name[lang] || spec.name.hr;
      priceEl.textContent = formatWalletCents(spec.priceCents, lang);

      for (let s = 0; s < statLabels.length; s++) {
        statLabels[s].lbl.textContent = t(lang, statLabels[s].labelKey);
      }
      for (let c = 0; c < swatchBtns.length; c++) {
        const { btn, col } = swatchBtns[c];
        const selected = col.id === activeColor;
        btn.classList.toggle('is-selected', selected);
        btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
        btn.setAttribute('aria-label', col.name[lang] || col.name.hr);
      }

      const check = canPurchaseVehicle({
        walletCents: wanted.walletCents,
        ownedVehicles: garage.ownedVehicles,
        vehicleId: spec.id,
        colorId: activeColor,
        wanted,
        delivery,
        mission: getMission ? getMission() : null,
      });
      buyBtn.disabled = !check.ok;
      buyBtn.textContent = check.ok ? t(lang, 'dealerBuy') : t(lang, check.reasonKey);
    }
  }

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

  function buy(vehicleId, colorId) {
    const id = vehicleId;
    if (colorId) chosenColor[id] = colorId;
    const garage = getGarage();
    const res = purchaseVehicle({
      wanted: getWanted(),
      ownedVehicles: garage.ownedVehicles,
      vehicleId: id,
      colorId: chosenColor[id],
      delivery: getDelivery(),
      mission: getMission ? getMission() : null,
    });
    if (res.ok) {
      feedbackKey = 'dealerBoughtToast';
      feedbackError = false;
      syncUI();
      onPurchaseSuccess(res.entry);
    } else {
      feedbackKey = res.reasonKey;
      feedbackError = true;
      syncUI();
    }
    return res;
  }

  buildCards();
  closeBtn?.addEventListener('click', close);

  return {
    open,
    close,
    syncUI,
    buy,
    isOpen: () => isOpen,
  };
}
