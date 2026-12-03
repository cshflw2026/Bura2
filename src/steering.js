/**
 * Pure vehicle steering response model: deadzone, exponent-1.5 curve, sensitivity scaling,
 * speed-based max-angle reduction (100% -> 35% at top speed), light lateral stability assist,
 * and smooth rise/return integration bounded by handling limits.
 * Zero DOM, zero WebGL, zero Math.random(), zero per-frame allocations.
 */

export const STEERING_CONFIG = Object.freeze({
  deadZone: 0.08,
  curveExponent: 1.5,
  riseRatePerSec: 6.0,
  returnRatePerSec: 10.0,
  minSpeedSteerRatio: 0.35,
  stabilitySlideThreshold: 0.25,
  stabilityMaxAtten: 0.28,
  minSensitivityPct: 50,
  maxSensitivityPct: 150,
  defaultSensitivityPct: 100,
});

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function normalizeSteerSensitivity(pct) {
  if (!Number.isFinite(pct)) return STEERING_CONFIG.defaultSensitivityPct;
  return Math.round(clamp(pct, STEERING_CONFIG.minSensitivityPct, STEERING_CONFIG.maxSensitivityPct));
}

/**
 * Maps raw normalized input in [-1, 1] through deadzone + power curve (1.5) + sensitivity.
 * Monotonic, odd-symmetric, zero inside deadzone, strictly bounded in [-1, 1].
 */
export function applySteeringCurve(
  rawInput,
  sensitivityPct = STEERING_CONFIG.defaultSensitivityPct,
  deadZone = STEERING_CONFIG.deadZone
) {
  if (!Number.isFinite(rawInput)) return 0;
  const x = clamp(rawInput, -1, 1);
  const absX = Math.abs(x);
  if (absX <= deadZone) return 0;

  const span = Math.max(0.05, 1 - deadZone);
  const mag = clamp((absX - deadZone) / span, 0, 1);
  const curved = Math.pow(mag, STEERING_CONFIG.curveExponent);
  const sens = normalizeSteerSensitivity(sensitivityPct) * 0.01;
  return clamp(Math.sign(x) * curved * sens, -1, 1);
}

/**
 * Scales max steering angle smoothly from 100% at standstill down to ~35% at top speed.
 */
export function computeSpeedMaxSteer(handling, speedAbs) {
  const maxSteer = handling?.maxSteer ?? 0.46;
  const topSpeed = Math.max(1, handling?.maxForwardSpeed ?? 26.8);
  const ratio = Number.isFinite(speedAbs) ? clamp(Math.abs(speedAbs) / topSpeed, 0, 1) : 0;
  const scale = 1.0 - (1.0 - STEERING_CONFIG.minSpeedSteerRatio) * ratio;
  return maxSteer * scale;
}

/**
 * Light stability assist reduces steering slightly when car slides laterally.
 */
export function computeStabilitySteerFactor(car, rawSteer) {
  if (!car) return 1.0;
  const svx = Number.isFinite(car.slideVx) ? car.slideVx : 0;
  const svz = Number.isFinite(car.slideVz) ? car.slideVz : 0;
  const slideMag = Math.hypot(svx, svz);
  if (slideMag <= STEERING_CONFIG.stabilitySlideThreshold) return 1.0;

  const sinH = Math.sin(car.heading || 0);
  const cosH = Math.cos(car.heading || 0);
  // Lateral velocity perpendicular to heading
  const latVel = -cosH * svx + sinH * svz;
  const latAbs = Math.max(Math.abs(latVel), slideMag * 0.6);
  const excess = Math.max(0, latAbs - STEERING_CONFIG.stabilitySlideThreshold);
  // Only gently damp aggressive into-slide inputs while never blocking return-to-zero
  if (Math.abs(rawSteer) < 0.01) return 1.0;
  const atten = Math.min(STEERING_CONFIG.stabilityMaxAtten, excess * 0.07);
  return 1.0 - atten;
}

/**
 * Advances car.steerAngle in-place cleanly and returns the effective wheel steer angle (radians).
 * Never exceeds handling.maxSteer or handling.steerSpeed when turning into a lock.
 */
export function stepCarSteering(car, rawInput, handling, dt, sensitivityPct = STEERING_CONFIG.defaultSensitivityPct) {
  const stepDt = !Number.isFinite(dt) || dt <= 0 ? 0 : Math.min(0.05, dt);
  const hMaxSteer = handling?.maxSteer ?? 0.46;
  const hSteerSpeed = handling?.steerSpeed ?? 5.5;
  const curAngle = Number.isFinite(car.steerAngle) ? car.steerAngle : 0;

  if (stepDt === 0) {
    return clamp(curAngle, -hMaxSteer, hMaxSteer);
  }

  const curved = applySteeringCurve(rawInput, sensitivityPct);
  const speedLimit = computeSpeedMaxSteer(handling, car.speed || 0);
  const stabFactor = computeStabilitySteerFactor(car, curved);
  const targetAngle = clamp(curved * speedLimit * stabFactor, -hMaxSteer, hMaxSteer);

  // Use return-to-center rate when input returns toward 0, otherwise cap rise rate by handling.steerSpeed
  const returningToCenter = Math.abs(targetAngle) < Math.abs(curAngle) && (targetAngle * curAngle >= 0);
  const rate = returningToCenter
    ? STEERING_CONFIG.returnRatePerSec
    : Math.min(STEERING_CONFIG.riseRatePerSec, hSteerSpeed);

  const blend = 1 - Math.exp(-rate * stepDt);
  let nextAngle = curAngle + (targetAngle - curAngle) * blend;
  if (Math.abs(targetAngle) < 1e-4 && Math.abs(nextAngle) < 0.004) {
    nextAngle = 0;
  }
  nextAngle = clamp(nextAngle, -hMaxSteer, hMaxSteer);
  car.steerAngle = nextAngle;
  return nextAngle;
}
