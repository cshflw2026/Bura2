/**
 * Pure dealership validation and integer-cent purchase logic.
 * Zero DOM, zero WebGL.
 */

import {
  getVehicleSpec,
  isValidVehicleId,
  isValidVehicleColor,
} from './vehicles.js';
import { getLocationAvailability } from './locations.js';

export function hasOwnedVehicle(ownedVehicles, vehicleId, colorId) {
  if (!Array.isArray(ownedVehicles)) return false;
  for (let i = 0; i < ownedVehicles.length; i++) {
    const item = ownedVehicles[i];
    if (item && item.vehicleId === vehicleId && item.colorId === colorId) {
      return true;
    }
  }
  return false;
}

export function canPurchaseVehicle({
  walletCents,
  ownedVehicles,
  vehicleId,
  colorId,
  wanted = null,
  delivery = null,
  mission = null,
}) {
  if (!isValidVehicleId(vehicleId) || !isValidVehicleColor(vehicleId, colorId)) {
    return { ok: false, reasonKey: 'dealerInvalidVehicle', priceCents: 0 };
  }
  const spec = getVehicleSpec(vehicleId);
  if (!spec.purchasable) {
    return { ok: false, reasonKey: 'dealerInvalidVehicle', priceCents: 0 };
  }

  const avail = getLocationAvailability(wanted, delivery, mission);
  if (!avail.available) {
    return { ok: false, reasonKey: avail.reasonKey, priceCents: spec.priceCents };
  }

  if (hasOwnedVehicle(ownedVehicles, vehicleId, colorId)) {
    return { ok: false, reasonKey: 'dealerAlreadyOwned', priceCents: spec.priceCents };
  }

  const safeWallet = Math.max(0, Math.round(Number.isFinite(walletCents) ? walletCents : 0));
  if (safeWallet < spec.priceCents) {
    return { ok: false, reasonKey: 'dealerInsufficientFunds', priceCents: spec.priceCents };
  }

  return { ok: true, reasonKey: '', priceCents: spec.priceCents };
}

export function purchaseVehicle({
  wanted,
  ownedVehicles,
  vehicleId,
  colorId,
  delivery = null,
  mission = null,
}) {
  if (!wanted || !Array.isArray(ownedVehicles)) {
    return { ok: false, reasonKey: 'dealerInvalidVehicle', entry: null };
  }
  const check = canPurchaseVehicle({
    walletCents: wanted.walletCents,
    ownedVehicles,
    vehicleId,
    colorId,
    wanted,
    delivery,
    mission,
  });
  if (!check.ok) {
    return { ok: false, reasonKey: check.reasonKey, entry: null };
  }

  wanted.walletCents = Math.max(0, Math.round(wanted.walletCents) - check.priceCents);
  const entry = { vehicleId, colorId };
  ownedVehicles.push(entry);
  return { ok: true, reasonKey: '', entry };
}
