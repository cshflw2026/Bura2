import test from 'node:test';
import assert from 'node:assert/strict';
import { createWantedState, WANTED_STATES } from '../src/wanted.js';
import { createDeliveryState, DELIVERY_STATES } from '../src/delivery.js';
import { createPlayerState, PLAYER_MODES } from '../src/player.js';
import { SAVE_SEED } from '../src/rng.js';
import {
  WORLD_LOCATIONS,
  findNearbyLocation,
  getLocationById,
  getLocationAvailability,
} from '../src/locations.js';
import {
  hasOwnedVehicle,
  canPurchaseVehicle,
  purchaseVehicle,
} from '../src/dealership.js';
import { VEHICLE_CATALOG, getDefaultSelectedVehicle } from '../src/vehicles.js';

test('dealership and garage world locations stay deterministic and respect wanted/delivery locks', () => {
  assert.equal(WORLD_LOCATIONS.length, 2);
  const dealer = getLocationById('dealership');
  const garage = getLocationById('garage');
  assert.ok(dealer && garage);

  const player = createPlayerState();
  const wanted = createWantedState();
  const delivery = createDeliveryState(SAVE_SEED);

  player.mode = PLAYER_MODES.ON_FOOT;
  player.x = dealer.x;
  player.z = dealer.z;

  const cleanHit = findNearbyLocation(player, wanted, delivery);
  assert.ok(cleanHit);
  assert.equal(cleanHit.location.id, 'dealership');
  assert.equal(cleanHit.available, true);

  wanted.status = WANTED_STATES.WANTED;
  wanted.level = 1;
  const wantedHit = findNearbyLocation(player, wanted, delivery);
  assert.equal(wantedHit.available, false);
  assert.equal(wantedHit.reasonKey, 'locationBlockedWanted');

  wanted.status = WANTED_STATES.ESCAPED;
  wanted.level = 0;
  delivery.status = DELIVERY_STATES.GOTO_DROPOFF;
  const delivAvail = getLocationAvailability(wanted, delivery);
  assert.equal(delivAvail.available, false);
  assert.equal(delivAvail.reasonKey, 'locationBlockedDelivery');

  player.mode = PLAYER_MODES.DRIVING;
  assert.equal(findNearbyLocation(player, wanted, delivery), null);
});

test('dealership purchase enforces integer-cent balance, never negative, and blocks duplicate car+color', () => {
  const wanted = createWantedState(95000); // 950.00 EUR
  const delivery = createDeliveryState(SAVE_SEED);
  const owned = [getDefaultSelectedVehicle()];

  // Sedan costs 180000 cents (1800 EUR) -> insufficient funds
  const tooExpensive = canPurchaseVehicle({
    walletCents: wanted.walletCents,
    ownedVehicles: owned,
    vehicleId: 'sedan',
    colorId: 'ivory',
    wanted,
    delivery,
  });
  assert.equal(tooExpensive.ok, false);
  assert.equal(tooExpensive.reasonKey, 'dealerInsufficientFunds');

  const failedBuy = purchaseVehicle({
    wanted,
    ownedVehicles: owned,
    vehicleId: 'sedan',
    colorId: 'ivory',
    delivery,
  });
  assert.equal(failedBuy.ok, false);
  assert.equal(wanted.walletCents, 95000);
  assert.equal(owned.length, 1);

  // Hatchback costs 90000 cents -> succeeds leaving exact 5000 cents
  const okBuy = purchaseVehicle({
    wanted,
    ownedVehicles: owned,
    vehicleId: 'hatchback',
    colorId: 'mint',
    delivery,
  });
  assert.equal(okBuy.ok, true);
  assert.equal(wanted.walletCents, 5000);
  assert.equal(hasOwnedVehicle(owned, 'hatchback', 'mint'), true);

  // Buying exact same car + color twice is blocked even if affordable
  wanted.walletCents = 500000;
  const dupBuy = purchaseVehicle({
    wanted,
    ownedVehicles: owned,
    vehicleId: 'hatchback',
    colorId: 'mint',
    delivery,
  });
  assert.equal(dupBuy.ok, false);
  assert.equal(dupBuy.reasonKey, 'dealerAlreadyOwned');
  assert.equal(wanted.walletCents, 500000);

  // Buying a different color of the same car model is allowed
  const altColorBuy = purchaseVehicle({
    wanted,
    ownedVehicles: owned,
    vehicleId: 'hatchback',
    colorId: 'ochre',
    delivery,
  });
  assert.equal(altColorBuy.ok, true);
  assert.equal(wanted.walletCents, 500000 - VEHICLE_CATALOG.hatchback.priceCents);

  // Buying non-purchasable starter or unknown vehicle is rejected cleanly
  const badStarter = purchaseVehicle({
    wanted,
    ownedVehicles: owned,
    vehicleId: 'starter',
    colorId: 'ivory',
    delivery,
  });
  assert.equal(badStarter.ok, false);
  assert.ok(Number.isInteger(wanted.walletCents) && wanted.walletCents >= 0);
});
