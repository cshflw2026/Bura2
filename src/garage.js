/**
 * Pure garage ownership normalization and vehicle selection/spawn logic.
 * Zero DOM, zero WebGL.
 */

import {
  getDefaultSelectedVehicle,
  isValidVehicleId,
  isValidVehicleColor,
} from './vehicles.js';
import { setCarVehicle } from './physics.js';
import { GARAGE_CAR_SPAWN, getLocationAvailability } from './locations.js';
import { hasOwnedVehicle } from './dealership.js';

export function normalizeOwnedVehicles(rawOwned) {
  const starter = getDefaultSelectedVehicle();
  const out = [];
  const seen = new Set();

  if (Array.isArray(rawOwned)) {
    for (let i = 0; i < rawOwned.length; i++) {
      const item = rawOwned[i];
      if (!item || !isValidVehicleId(item.vehicleId) || !isValidVehicleColor(item.vehicleId, item.colorId)) {
        continue;
      }
      const key = `${item.vehicleId}:${item.colorId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ vehicleId: item.vehicleId, colorId: item.colorId });
    }
  }

  const starterKey = `${starter.vehicleId}:${starter.colorId}`;
  if (!seen.has(starterKey)) {
    out.unshift({ ...starter });
  }
  return out;
}

export function spawnCarAtGarage(car, vehicleId, colorId) {
  if (!car) return;
  setCarVehicle(car, vehicleId, colorId);
  car.x = GARAGE_CAR_SPAWN.x;
  car.y = GARAGE_CAR_SPAWN.y;
  car.z = GARAGE_CAR_SPAWN.z;
  car.heading = GARAGE_CAR_SPAWN.heading;
  car.speed = 0;
  car.steerAngle = 0;
  car.wheelSpin = 0;
  car.bodyRoll = 0;
  car.bodyPitch = 0;
  car.tiltRoll = 0;
  car.tiltPitch = 0;
  car.braking = false;
  car.reversing = false;
  car.colliding = false;
}

export function selectGarageVehicle({
  ownedVehicles,
  selectedVehicle,
  vehicleId,
  colorId,
  car = null,
  wanted = null,
  delivery = null,
  mission = null,
}) {
  const avail = getLocationAvailability(wanted, delivery, mission);
  if (!avail.available) {
    return { ok: false, reasonKey: avail.reasonKey };
  }
  if (!hasOwnedVehicle(ownedVehicles, vehicleId, colorId)) {
    return { ok: false, reasonKey: 'garageNotOwned' };
  }
  if (selectedVehicle) {
    selectedVehicle.vehicleId = vehicleId;
    selectedVehicle.colorId = colorId;
  }
  if (car) {
    spawnCarAtGarage(car, vehicleId, colorId);
  }
  return { ok: true, reasonKey: '' };
}
