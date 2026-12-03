/**
 * Pure graphics quality tier, touch-aware Auto quality hysteresis, and Dynamic Resolution Scaling (DRS).
 * Zero DOM dependencies required for simulation (detectTouchDevice guards globals).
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
  touchUpSustainSec: 10.0,
  cooldownSec: 10.0,
  defaultAutoTier: 'high',
});

export const DRS_CONFIG = Object.freeze({
  minScale: 0.7,
  maxScale: 1.0,
  stepDown: 0.1,
  stepUp: 0.05,
  downThresholdMs: 22.0,
  upThresholdMs: 14.5,
  downSustainSec: 1.0,
  upSustainSec: 4.0,
  cooldownSec: 3.0,
});

export function detectTouchDevice() {
  try {
    if (typeof window !== 'undefined' && 'ontouchstart' in window) return true;
    if (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) return true;
  } catch {
    // Ignore restricted environment globals
  }
  return false;
}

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

export function createQualityState(mode = 'auto', initialAutoTier = null, options = {}) {
  const norm = normalizeQualityMode(mode);
  const isTouchDevice = Boolean(options.isTouchDevice);
  const maxAutoTier = QUALITY_TIERS.includes(options.maxAutoTier)
    ? options.maxAutoTier
    : (isTouchDevice ? 'medium' : 'high');
  const maxAutoIdx = QUALITY_TIERS.indexOf(maxAutoTier);
  const defaultStart = isTouchDevice ? 'medium' : AUTO_QUALITY_CONFIG.defaultAutoTier;
  let autoTier = QUALITY_TIERS.includes(initialAutoTier) ? initialAutoTier : defaultStart;
  if (QUALITY_TIERS.indexOf(autoTier) > maxAutoIdx) {
    autoTier = QUALITY_TIERS[maxAutoIdx];
  }
  const upSustainSec = Number.isFinite(options.upSustainSec)
    ? Math.max(0.5, options.upSustainSec)
    : (isTouchDevice ? AUTO_QUALITY_CONFIG.touchUpSustainSec : AUTO_QUALITY_CONFIG.upSustainSec);

  return {
    mode: norm,
    activeTier: norm === 'auto' ? autoTier : norm,
    isTouchDevice,
    maxAutoTier,
    upSustainSec,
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
  } else {
    const fallback = state.isTouchDevice ? 'medium' : AUTO_QUALITY_CONFIG.defaultAutoTier;
    const cur = QUALITY_TIERS.includes(state.activeTier) ? state.activeTier : fallback;
    const maxIdx = Math.max(0, QUALITY_TIERS.indexOf(state.maxAutoTier || 'high'));
    state.activeTier = QUALITY_TIERS[Math.min(QUALITY_TIERS.indexOf(cur), maxIdx)];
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
  const curIdx = tierIdx >= 0 ? tierIdx : 1;
  const maxAutoIdx = Math.max(0, QUALITY_TIERS.indexOf(state.maxAutoTier || 'high'));
  const upSustain = Number.isFinite(state.upSustainSec) ? state.upSustainSec : AUTO_QUALITY_CONFIG.upSustainSec;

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
    if (curIdx < maxAutoIdx) {
      state.upAccumSec += dt;
      if (state.upAccumSec >= upSustain) {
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
    state.downAccumSec = 0;
    state.upAccumSec = 0;
  }

  return false;
}

export function createResolutionScaleState(initialScale = DRS_CONFIG.maxScale) {
  const s = Number.isFinite(initialScale)
    ? Math.max(DRS_CONFIG.minScale, Math.min(DRS_CONFIG.maxScale, initialScale))
    : DRS_CONFIG.maxScale;
  return {
    scale: Number(s.toFixed(2)),
    emaMs: 16.6,
    downAccumSec: 0,
    upAccumSec: 0,
    cooldownSec: 0,
  };
}

/**
 * Dynamic resolution scaling in [0.70, 1.00] with smoothed frame time, hysteresis, and >=3s cooldown.
 * Returns true if scale changed.
 */
export function stepResolutionScale(state, frameMs, rawDtSec) {
  if (!state) return false;
  const dt = !Number.isFinite(rawDtSec) || rawDtSec <= 0 ? 0 : Math.min(0.05, rawDtSec);
  if (dt <= 0 || !Number.isFinite(frameMs) || frameMs <= 0) return false;

  const clampedMs = Math.min(100, frameMs);
  state.emaMs = state.emaMs * 0.9 + clampedMs * 0.1;

  if (state.cooldownSec > 0) {
    state.cooldownSec = Math.max(0, state.cooldownSec - dt);
    state.downAccumSec = 0;
    state.upAccumSec = 0;
    return false;
  }

  if (state.emaMs > DRS_CONFIG.downThresholdMs) {
    state.upAccumSec = 0;
    if (state.scale > DRS_CONFIG.minScale + 1e-4) {
      state.downAccumSec += dt;
      if (state.downAccumSec >= DRS_CONFIG.downSustainSec) {
        state.scale = Math.max(DRS_CONFIG.minScale, Number((state.scale - DRS_CONFIG.stepDown).toFixed(2)));
        state.downAccumSec = 0;
        state.upAccumSec = 0;
        state.cooldownSec = DRS_CONFIG.cooldownSec;
        return true;
      }
    } else {
      state.downAccumSec = 0;
    }
  } else if (state.emaMs < DRS_CONFIG.upThresholdMs) {
    state.downAccumSec = 0;
    if (state.scale < DRS_CONFIG.maxScale - 1e-4) {
      state.upAccumSec += dt;
      if (state.upAccumSec >= DRS_CONFIG.upSustainSec) {
        state.scale = Math.min(DRS_CONFIG.maxScale, Number((state.scale + DRS_CONFIG.stepUp).toFixed(2)));
        state.downAccumSec = 0;
        state.upAccumSec = 0;
        state.cooldownSec = DRS_CONFIG.cooldownSec;
        return true;
      }
    } else {
      state.upAccumSec = 0;
    }
  } else {
    state.downAccumSec = 0;
    state.upAccumSec = 0;
  }

  return false;
}
