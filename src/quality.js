/**
 * Pure graphics quality tier & Auto frame-time hysteresis controller.
 * Zero DOM, zero WebGL, zero per-frame allocations.
 */

export const QUALITY_MODES = Object.freeze(['auto', 'low', 'medium', 'high']);
export const QUALITY_TIERS = Object.freeze(['low', 'medium', 'high']);

export const QUALITY_SPECS = Object.freeze({
  low: Object.freeze({
    id: 'low',
    dprCap: 1.0,
    shadowMapSize: 1024,
    propDrawDist: 105,
    maxChunkDist: 165,
    lodDist: 80,
  }),
  medium: Object.freeze({
    id: 'medium',
    dprCap: 1.25,
    shadowMapSize: 1536,
    propDrawDist: 155,
    maxChunkDist: 195,
    lodDist: 100,
  }),
  high: Object.freeze({
    id: 'high',
    dprCap: 1.5,
    shadowMapSize: 2048,
    propDrawDist: 220,
    maxChunkDist: 220,
    lodDist: 120,
  }),
});

export const AUTO_QUALITY_CONFIG = Object.freeze({
  downThresholdMs: 24.0,
  downSustainSec: 1.0,
  upThresholdMs: 14.0,
  upSustainSec: 5.0,
  cooldownSec: 10.0,
  defaultAutoTier: 'high',
});

export function normalizeQualityMode(mode) {
  return QUALITY_MODES.includes(mode) ? mode : 'auto';
}

export function cycleQualityMode(mode) {
  const idx = QUALITY_MODES.indexOf(normalizeQualityMode(mode));
  return QUALITY_MODES[(idx + 1) % QUALITY_MODES.length];
}

export function getQualitySpec(tierId) {
  return QUALITY_SPECS[tierId] || QUALITY_SPECS.high;
}

export function createQualityState(mode = 'auto', initialAutoTier = AUTO_QUALITY_CONFIG.defaultAutoTier) {
  const norm = normalizeQualityMode(mode);
  const autoTier = QUALITY_TIERS.includes(initialAutoTier)
    ? initialAutoTier
    : AUTO_QUALITY_CONFIG.defaultAutoTier;
  return {
    mode: norm,
    activeTier: norm === 'auto' ? autoTier : norm,
    downAccumSec: 0,
    upAccumSec: 0,
    cooldownSec: 0,
  };
}

export function setQualityMode(state, nextMode) {
  const norm = normalizeQualityMode(nextMode);
  state.mode = norm;
  state.downAccumSec = 0;
  state.upAccumSec = 0;
  state.cooldownSec = 0;
  if (norm !== 'auto') {
    state.activeTier = norm;
  } else if (!QUALITY_TIERS.includes(state.activeTier)) {
    state.activeTier = AUTO_QUALITY_CONFIG.defaultAutoTier;
  }
  return getQualitySpec(state.activeTier);
}

/**
 * Steps Auto quality hysteresis from clamped simulation dtSec (0..0.05s) and frame time (ms).
 * Returns true if activeTier changed.
 */
export function stepQualityHysteresis(state, frameMs, rawDtSec) {
  if (state.mode !== 'auto') {
    if (state.activeTier !== state.mode) {
      state.activeTier = state.mode;
      return true;
    }
    return false;
  }

  const dt = !Number.isFinite(rawDtSec) || rawDtSec <= 0 ? 0 : Math.min(0.05, rawDtSec);
  if (dt <= 0) return false;

  if (state.cooldownSec > 0) {
    state.cooldownSec = Math.max(0, state.cooldownSec - dt);
    state.downAccumSec = 0;
    state.upAccumSec = 0;
    return false;
  }

  if (!Number.isFinite(frameMs) || frameMs <= 0) {
    state.downAccumSec = 0;
    state.upAccumSec = 0;
    return false;
  }

  const tierIdx = QUALITY_TIERS.indexOf(state.activeTier);
  const curIdx = tierIdx >= 0 ? tierIdx : 2;

  if (frameMs > AUTO_QUALITY_CONFIG.downThresholdMs) {
    state.upAccumSec = 0;
    if (curIdx > 0) {
      state.downAccumSec += dt;
      if (state.downAccumSec >= AUTO_QUALITY_CONFIG.downSustainSec) {
        state.activeTier = QUALITY_TIERS[curIdx - 1];
        state.downAccumSec = 0;
        state.upAccumSec = 0;
        state.cooldownSec = AUTO_QUALITY_CONFIG.cooldownSec;
        return true;
      }
    } else {
      state.downAccumSec = 0;
    }
  } else if (frameMs < AUTO_QUALITY_CONFIG.upThresholdMs) {
    state.downAccumSec = 0;
    if (curIdx < QUALITY_TIERS.length - 1) {
      state.upAccumSec += dt;
      if (state.upAccumSec >= AUTO_QUALITY_CONFIG.upSustainSec) {
        state.activeTier = QUALITY_TIERS[curIdx + 1];
        state.downAccumSec = 0;
        state.upAccumSec = 0;
        state.cooldownSec = AUTO_QUALITY_CONFIG.cooldownSec;
        return true;
      }
    } else {
      state.upAccumSec = 0;
    }
  } else {
    // Hysteresis deadband [14 ms, 24 ms]
    state.downAccumSec = 0;
    state.upAccumSec = 0;
  }

  return false;
}
