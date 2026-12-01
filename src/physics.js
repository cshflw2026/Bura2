/**
 * Custom arcade car physics + AABB collision clamping.
 * Zero dependencies, zero per-frame heap allocations.
 */

export const WORLD_BOUNDS = {
  roadMinX: -4.1, // Promenade curb & streetlamp line (promenade edge at -4.6)
  roadMaxX: 4.1,  // Town curb (sidewalk edge at +4.6, buildings at +8.6)
  minZ: -116,
  maxZ: 116,
};

export const CAR_START = {
  x: -1.4,
  y: 0,
  z: 86,
  heading: Math.PI, // Facing -Z along the harbor street (sea on left -X, town on right +X)
};

const MAX_FORWARD_SPEED = 26.8; // m/s (~96 km/h, allows >90 km/h speeding near police)
const MAX_REVERSE_SPEED = -7.5; // m/s
const ENGINE_ACCEL = 15.5;
const REVERSE_ACCEL = 11.0;
const BRAKE_DECEL = 26.0;
const ROLLING_DRAG = 3.2;
const AERO_DRAG = 0.018;
const MAX_STEER = 0.46;
const STEER_SPEED = 5.5;
const WHEELBASE = 2.45;
const WHEEL_RADIUS = 0.43;
const CAR_RADIUS = 1.05;

export function createCarState() {
  return {
    x: CAR_START.x,
    y: CAR_START.y,
    z: CAR_START.z,
    heading: CAR_START.heading,
    speed: 0,
    steerAngle: 0,
    wheelSpin: 0,
    bodyRoll: 0,
    bodyPitch: 0,
    braking: false,
    reversing: false,
    colliding: false,
  };
}

export function resetCarState(car) {
  car.x = CAR_START.x;
  car.y = CAR_START.y;
  car.z = CAR_START.z;
  car.heading = CAR_START.heading;
  car.speed = 0;
  car.steerAngle = 0;
  car.wheelSpin = 0;
  car.bodyRoll = 0;
  car.bodyPitch = 0;
  car.braking = false;
  car.reversing = false;
  car.colliding = false;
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

  const targetSteer = input.steer * MAX_STEER;
  const steerBlend = 1 - Math.exp(-STEER_SPEED * stepDt);
  car.steerAngle += (targetSteer - car.steerAngle) * steerBlend;

  const prevSpeed = car.speed;
  let accel = 0;
  car.braking = false;
  car.reversing = false;

  if (input.throttle > 0.01) {
    if (car.speed < -0.5) {
      accel = BRAKE_DECEL * input.throttle;
      car.braking = true;
    } else {
      accel = ENGINE_ACCEL * input.throttle;
    }
  }

  if (input.brake > 0.01) {
    if (car.speed > 0.6) {
      accel -= BRAKE_DECEL * input.brake;
      car.braking = true;
    } else {
      accel -= REVERSE_ACCEL * input.brake;
      car.braking = true;
      car.reversing = true;
    }
  }

  // Rolling resistance + aerodynamic drag when coasting or moving
  if (Math.abs(car.speed) > 0.02) {
    const sign = car.speed > 0 ? 1 : -1;
    const drag = ROLLING_DRAG + AERO_DRAG * car.speed * car.speed;
    if (input.throttle <= 0.01 && input.brake <= 0.01) {
      const next = car.speed - sign * drag * stepDt;
      car.speed = next * sign < 0 ? 0 : next;
    } else {
      car.speed += (accel - sign * AERO_DRAG * car.speed * car.speed) * stepDt;
    }
  } else {
    car.speed += accel * stepDt;
    if (input.throttle <= 0.01 && input.brake <= 0.01 && Math.abs(car.speed) < 0.05) {
      car.speed = 0;
    }
  }

  if (car.speed > MAX_FORWARD_SPEED) car.speed = MAX_FORWARD_SPEED;
  if (car.speed < MAX_REVERSE_SPEED) car.speed = MAX_REVERSE_SPEED;

  // Bicycle kinematic model (smooth speed-attenuated turn rate)
  const speedRatio = Math.abs(car.speed) / MAX_FORWARD_SPEED;
  const effectiveSteer = car.steerAngle * (1.0 - 0.35 * speedRatio);
  if (Math.abs(car.speed) > 0.08) {
    const angularVel = (car.speed / WHEELBASE) * Math.tan(effectiveSteer);
    car.heading += angularVel * stepDt;
  }

  // Forward direction in Three.js (+Z is car model forward when heading === 0)
  const sinH = Math.sin(car.heading);
  const cosH = Math.cos(car.heading);

  car.x += sinH * car.speed * stepDt;
  car.z += cosH * car.speed * stepDt;

  // Wheel rotation
  car.wheelSpin += (car.speed * stepDt) / WHEEL_RADIUS;

  // Dynamic body roll (from lateral centripetal force) & pitch (from acceleration/braking)
  const longAccel = (car.speed - prevSpeed) / stepDt;
  const latAccel = car.speed * ((car.speed / WHEELBASE) * Math.tan(effectiveSteer));
  const targetRoll = Math.max(-0.075, Math.min(0.075, -latAccel * 0.0085));
  const targetPitch = Math.max(-0.045, Math.min(0.045, -longAccel * 0.0022));
  const suspBlend = 1 - Math.exp(-10 * stepDt);
  car.bodyRoll += (targetRoll - car.bodyRoll) * suspBlend;
  car.bodyPitch += (targetPitch - car.bodyPitch) * suspBlend;

  // World & obstacle AABB collision clamping (zero allocations)
  car.colliding = false;

  if (car.x < WORLD_BOUNDS.roadMinX) {
    car.x = WORLD_BOUNDS.roadMinX;
    car.speed *= 0.85;
    car.colliding = true;
  } else if (car.x > WORLD_BOUNDS.roadMaxX) {
    car.x = WORLD_BOUNDS.roadMaxX;
    car.speed *= 0.85;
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
    for (let i = 0; i < obstacles.length; i++) {
      const b = obstacles[i];
      const closestX = car.x < b.minX ? b.minX : car.x > b.maxX ? b.maxX : car.x;
      const closestZ = car.z < b.minZ ? b.minZ : car.z > b.maxZ ? b.maxZ : car.z;
      const dx = car.x - closestX;
      const dz = car.z - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < CAR_RADIUS * CAR_RADIUS) {
        car.colliding = true;
        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          const push = CAR_RADIUS - dist;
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
