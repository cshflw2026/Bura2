/**
 * Custom arcade car physics + AABB collision clamping.
 * Zero dependencies, zero per-frame heap allocations.
 */

import { DEFAULT_ROAD_GRAPH, clampPointToPolyList } from './road-graph.js';
import { getVehicleSpec, getDefaultSelectedVehicle } from './vehicles.js';

export const WORLD_BOUNDS = {
  roadMinX: -4.1,
  roadMaxX: 393.0,
  minZ: -313.0,
  maxZ: 313.0,
};

export const CAR_START = {
  x: -1.4,
  y: 0,
  z: 86,
  heading: Math.PI, // Facing -Z along the harbor street (sea on left -X, town on right +X)
};

export function createCarState(vehicleId, colorId) {
  const def = getDefaultSelectedVehicle();
  const spec = getVehicleSpec(vehicleId || def.vehicleId);
  const chosenColor = colorId || spec.colors[0].id;
  return {
    vehicleId: spec.id,
    colorId: chosenColor,
    x: CAR_START.x,
    y: CAR_START.y,
    z: CAR_START.z,
    heading: CAR_START.heading,
    speed: 0,
    steerAngle: 0,
    wheelSpin: 0,
    bodyRoll: 0,
    bodyPitch: 0,
    tiltRoll: 0,
    tiltPitch: 0,
    braking: false,
    reversing: false,
    colliding: false,
    slideVx: 0,
    slideVz: 0,
    deadlockBlinkTimer: 0,
    deadlockBlinkPhase: 0,
    camOpacity: 1.0,
  };
}

export function setCarVehicle(car, vehicleId, colorId) {
  const spec = getVehicleSpec(vehicleId);
  car.vehicleId = spec.id;
  car.colorId = colorId || spec.colors[0].id;
}

export function resetCarState(car, vehicleId, colorId) {
  if (vehicleId) {
    setCarVehicle(car, vehicleId, colorId);
  } else if (!car.vehicleId) {
    const def = getDefaultSelectedVehicle();
    car.vehicleId = def.vehicleId;
    car.colorId = def.colorId;
  }
  car.x = CAR_START.x;
  car.y = CAR_START.y;
  car.z = CAR_START.z;
  car.heading = CAR_START.heading;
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
  car.slideVx = 0;
  car.slideVz = 0;
  car.deadlockBlinkTimer = 0;
  car.deadlockBlinkPhase = 0;
  car.camOpacity = 1.0;
}

/**
 * Step car physics in-place.
 * @param {object} car
 * @param {{steer:number, throttle:number, brake:number}} input
 * @param {number} dt seconds (clamped)
 * @param {Array<{minX:number, maxX:number, minZ:number, maxZ:number}>} obstacles
 */
export function stepCarPhysics(car, input, dt, obstacles) {
  const stepDt = dt > 0.05 ? 0.05 : dt < 0 ? 0 : dt;
  if (stepDt === 0) return;

  const h = getVehicleSpec(car.vehicleId).handling;
  const targetSteer = input.steer * h.maxSteer;
  const steerBlend = 1 - Math.exp(-h.steerSpeed * stepDt);
  car.steerAngle += (targetSteer - car.steerAngle) * steerBlend;

  const prevSpeed = car.speed;
  let accel = 0;
  car.braking = false;
  car.reversing = false;

  if (input.throttle > 0.01) {
    if (car.speed < -0.5) {
      accel = h.brakeDecel * input.throttle;
      car.braking = true;
    } else {
      accel = h.accel * input.throttle;
    }
  }

  if (input.brake > 0.01) {
    if (car.speed > 0.6) {
      accel -= h.brakeDecel * input.brake;
      car.braking = true;
    } else {
      accel -= h.reverseAccel * input.brake;
      car.braking = true;
      car.reversing = true;
    }
  }

  if (Math.abs(car.speed) > 0.02) {
    const sign = car.speed > 0 ? 1 : -1;
    const drag = h.rollingDrag + h.aeroDrag * car.speed * car.speed;
    if (input.throttle <= 0.01 && input.brake <= 0.01) {
      const next = car.speed - sign * drag * stepDt;
      car.speed = next * sign < 0 ? 0 : next;
    } else {
      car.speed += (accel - sign * h.aeroDrag * car.speed * car.speed) * stepDt;
    }
  } else {
    car.speed += accel * stepDt;
    if (input.throttle <= 0.01 && input.brake <= 0.01 && Math.abs(car.speed) < 0.05) {
      car.speed = 0;
    }
  }

  if (car.speed > h.maxForwardSpeed) car.speed = h.maxForwardSpeed;
  if (car.speed < h.maxReverseSpeed) car.speed = h.maxReverseSpeed;

  const speedRatio = Math.abs(car.speed) / h.maxForwardSpeed;
  const speedAtten = Math.max(0.18, Math.min(0.55, 0.35 / h.grip));
  const effectiveSteer = car.steerAngle * (1.0 - speedAtten * speedRatio);
  if (Math.abs(car.speed) > 0.08) {
    const angularVel = (car.speed / h.wheelbase) * Math.tan(effectiveSteer);
    car.heading += angularVel * stepDt;
  }

  const sinH = Math.sin(car.heading);
  const cosH = Math.cos(car.heading);

  car.x += sinH * car.speed * stepDt;
  car.z += cosH * car.speed * stepDt;
  if (car.slideVx || car.slideVz) {
    car.x += car.slideVx * stepDt;
    car.z += car.slideVz * stepDt;
    const latDamp = Math.exp(-7.5 * stepDt);
    car.slideVx *= latDamp;
    car.slideVz *= latDamp;
    if (Math.abs(car.slideVx) < 0.01) car.slideVx = 0;
    if (Math.abs(car.slideVz) < 0.01) car.slideVz = 0;
  }

  car.wheelSpin += (car.speed * stepDt) / h.wheelRadius;

  const longAccel = (car.speed - prevSpeed) / stepDt;
  const latAccel = car.speed * ((car.speed / h.wheelbase) * Math.tan(effectiveSteer));
  const rollScale = 1.0 / h.grip;
  const targetRoll = Math.max(-0.085, Math.min(0.085, -latAccel * 0.0085 * rollScale));
  const targetPitch = Math.max(-0.045, Math.min(0.045, -longAccel * 0.0022));
  const suspBlend = 1 - Math.exp(-10 * stepDt);
  car.bodyRoll += (targetRoll - car.bodyRoll) * suspBlend;
  car.bodyPitch += (targetPitch - car.bodyPitch) * suspBlend;

  car.colliding = false;

  const preClampX = car.x;
  const preClampZ = car.z;
  if (clampPointToPolyList(car, DEFAULT_ROAD_GRAPH.drivablePolys, 0.5)) {
    const cx = car.x - preClampX;
    const cz = car.z - preClampZ;
    const cLen = Math.hypot(cx, cz) || 1;
    const intoWall = -(sinH * (cx / cLen) + cosH * (cz / cLen)) * Math.sign(car.speed || 1);
    const curbRetention = intoWall > 0.4 ? 0.85 : Math.max(0.95, 1.0 - 1.5 * stepDt);
    car.speed *= curbRetention;
    car.colliding = true;
  }

  if (car.z < WORLD_BOUNDS.minZ) {
    car.z = WORLD_BOUNDS.minZ;
    if (car.speed > 0 && cosH < 0) car.speed *= -0.2;
    else if (car.speed < 0 && cosH > 0) car.speed *= -0.2;
    car.colliding = true;
  } else if (car.z > WORLD_BOUNDS.maxZ) {
    car.z = WORLD_BOUNDS.maxZ;
    if (car.speed > 0 && cosH > 0) car.speed *= -0.2;
    else if (car.speed < 0 && cosH < 0) car.speed *= -0.2;
    car.colliding = true;
  }

  if (obstacles && obstacles.length > 0) {
    const r = h.carRadius;
    const rSq = r * r;
    for (let i = 0; i < obstacles.length; i++) {
      const b = obstacles[i];
      const closestX = car.x < b.minX ? b.minX : car.x > b.maxX ? b.maxX : car.x;
      const closestZ = car.z < b.minZ ? b.minZ : car.z > b.maxZ ? b.maxZ : car.z;
      const dx = car.x - closestX;
      const dz = car.z - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < rSq) {
        car.colliding = true;
        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          const push = r - dist;
          car.x += (dx / dist) * push;
          car.z += (dz / dist) * push;
        } else {
          car.x -= sinH * 0.2;
          car.z -= cosH * 0.2;
        }
        car.speed *= 0.72;
      }
    }
  }
}

export function speedToKmh(speedMs) {
  return Math.round(Math.abs(speedMs) * 3.6);
}
