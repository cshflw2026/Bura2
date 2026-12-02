/**
 * Pure versioned save schema, v1->v2 migration, strict import validation,
 * and clamped simulation-time accumulation (max 50 ms per step, zero device clock reads).
 * Zero DOM, zero WebGL, zero per-frame allocations.
 */

import { SAVE_SEED } from './rng.js';
import { WANTED_CONFIG } from './wanted.js';
import { DELIVERY_CONFIG } from './delivery.js';

export const PREVIOUS_SAVE_VERSION = 1;
export const SAVE_SCHEMA_VERSION = 2;
export const MAX_TIME_STEP_MS = 50;

export const VALID_LANGS = Object.freeze(['hr', 'en']);
export const VALID_QUALITIES = Object.freeze(['auto', 'high', 'low']);

export function clampPlayTimeStepMs(rawDtMs) {
  if (!Number.isFinite(rawDtMs) || rawDtMs <= 0) return 0;
  return rawDtMs > MAX_TIME_STEP_MS ? MAX_TIME_STEP_MS : rawDtMs;
}

export function advancePlayTimeMs(currentMs, rawDtMs) {
  const base = Number.isFinite(currentMs) && currentMs >= 0 ? currentMs : 0;
  return base + clampPlayTimeStepMs(rawDtMs);
}

export function createDefaultSaveData(overrides = {}) {
  const lang = VALID_LANGS.includes(overrides.lang) ? overrides.lang : 'hr';
  const quality = VALID_QUALITIES.includes(overrides.quality) ? overrides.quality : 'auto';
  return {
    version: SAVE_SCHEMA_VERSION,
    seed: Number.isInteger(overrides.seed) && overrides.seed > 0 ? overrides.seed : SAVE_SEED,
    walletCents: WANTED_CONFIG.startWalletCents,
    playTimeMs: 0,
    delivery: {
      runsCompleted: 0,
      runsFailed: 0,
      recentAgesSec: [],
    },
    settings: {
      lang,
      quality,
      sound: false,
      haptics: true,
    },
    ownedVehicles: [],
  };
}

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function validateRecentAges(arr) {
  if (!Array.isArray(arr) || arr.length > 64) return null;
  const out = [];
  for (let i = 0; i < arr.length; i++) {
    const val = arr[i];
    if (!Number.isFinite(val) || val < 0 || val > DELIVERY_CONFIG.diminishingWindowSec) {
      return null;
    }
    out.push(Number(val.toFixed(3)));
  }
  out.sort((a, b) => b - a); // oldest first so simTime - age is ascending
  return out;
}

function fail(code, detail = '') {
  return { ok: false, errorCode: code, detail, data: null };
}

export function migrateSaveData(raw) {
  if (!isPlainObject(raw)) {
    return fail('invalid_structure', 'Root save payload must be an object');
  }
  if (!('version' in raw)) {
    return fail('missing_field', 'Missing version');
  }
  if (!Number.isInteger(raw.version) || raw.version < 1) {
    return fail('invalid_version', `Invalid schema version: ${raw.version}`);
  }
  if (raw.version > SAVE_SCHEMA_VERSION) {
    return fail('unknown_version', `Unsupported newer schema version: ${raw.version}`);
  }

  const requiredCommon = ['seed', 'walletCents', 'playTimeMs', 'delivery', 'settings'];
  for (let i = 0; i < requiredCommon.length; i++) {
    if (!(requiredCommon[i] in raw)) {
      return fail('missing_field', `Missing field: ${requiredCommon[i]}`);
    }
  }
  if (raw.version >= 2 && !('ownedVehicles' in raw)) {
    return fail('missing_field', 'Missing field: ownedVehicles');
  }

  if (!Number.isInteger(raw.seed) || raw.seed <= 0) {
    return fail('invalid_type', 'seed must be a positive integer');
  }
  if (typeof raw.walletCents !== 'number' || !Number.isInteger(raw.walletCents) || raw.walletCents < 0) {
    return fail('invalid_money', 'walletCents must be a non-negative integer');
  }
  if (typeof raw.playTimeMs !== 'number' || !Number.isFinite(raw.playTimeMs) || raw.playTimeMs < 0) {
    return fail('invalid_time', 'playTimeMs must be a non-negative finite number');
  }

  if (!isPlainObject(raw.delivery)) {
    return fail('invalid_type', 'delivery must be an object');
  }
  if (!Number.isInteger(raw.delivery.runsCompleted) || raw.delivery.runsCompleted < 0) {
    return fail('invalid_counters', 'delivery.runsCompleted must be a non-negative integer');
  }
  if (!Number.isInteger(raw.delivery.runsFailed) || raw.delivery.runsFailed < 0) {
    return fail('invalid_counters', 'delivery.runsFailed must be a non-negative integer');
  }

  let recentAges = null;
  if (raw.version === 1) {
    if ('recentAgesSec' in raw.delivery) {
      recentAges = validateRecentAges(raw.delivery.recentAgesSec);
    } else if ('completedOffsetsSec' in raw.delivery && Array.isArray(raw.delivery.completedOffsetsSec)) {
      const converted = [];
      for (let i = 0; i < raw.delivery.completedOffsetsSec.length; i++) {
        const off = raw.delivery.completedOffsetsSec[i];
        if (!Number.isFinite(off)) { recentAges = null; break; }
        const age = off <= 0 ? -off : off;
        if (age <= DELIVERY_CONFIG.diminishingWindowSec) converted.push(age);
      }
      if (converted.length === raw.delivery.completedOffsetsSec.length) {
        recentAges = validateRecentAges(converted);
      }
    } else {
      recentAges = [];
    }
  } else {
    if (!('recentAgesSec' in raw.delivery)) {
      return fail('missing_field', 'Missing field: delivery.recentAgesSec');
    }
    recentAges = validateRecentAges(raw.delivery.recentAgesSec);
  }
  if (!recentAges) {
    return fail('invalid_type', 'delivery diminishing-return timestamps invalid');
  }

  if (!isPlainObject(raw.settings)) {
    return fail('invalid_type', 'settings must be an object');
  }
  const st = raw.settings;
  if (!VALID_LANGS.includes(st.lang)) {
    return fail('invalid_type', 'settings.lang must be hr or en');
  }
  if (!VALID_QUALITIES.includes(st.quality)) {
    return fail('invalid_type', 'settings.quality must be auto, high, or low');
  }
  if (typeof st.sound !== 'boolean' || typeof st.haptics !== 'boolean') {
    return fail('invalid_type', 'settings.sound and settings.haptics must be booleans');
  }

  const ownedVehiclesRaw = raw.version === 1 ? [] : raw.ownedVehicles;
  if (!Array.isArray(ownedVehiclesRaw)) {
    return fail('invalid_type', 'ownedVehicles must be an array');
  }
  for (let i = 0; i < ownedVehiclesRaw.length; i++) {
    if (typeof ownedVehiclesRaw[i] !== 'string') {
      return fail('invalid_type', 'ownedVehicles entries must be strings');
    }
  }

  return {
    ok: true,
    errorCode: '',
    detail: '',
    migratedFrom: raw.version < SAVE_SCHEMA_VERSION ? raw.version : null,
    data: {
      version: SAVE_SCHEMA_VERSION,
      seed: raw.seed,
      walletCents: raw.walletCents,
      playTimeMs: Math.round(raw.playTimeMs),
      delivery: {
        runsCompleted: raw.delivery.runsCompleted,
        runsFailed: raw.delivery.runsFailed,
        recentAgesSec: recentAges,
      },
      settings: {
        lang: st.lang,
        quality: st.quality,
        sound: st.sound,
        haptics: st.haptics,
      },
      ownedVehicles: ownedVehiclesRaw.slice(),
    },
  };
}

export function validateAndParseSave(input) {
  let parsed = input;
  if (typeof input === 'string') {
    if (!input.trim()) return fail('malformed_json', 'Empty JSON input');
    try {
      parsed = JSON.parse(input);
    } catch (err) {
      return fail('malformed_json', err.message || 'Malformed JSON');
    }
  }
  return migrateSaveData(parsed);
}

export function extractSaveSnapshot({ seed = SAVE_SEED, playTimeMs = 0, wanted, delivery, settings }) {
  const base = createDefaultSaveData(settings);
  base.seed = Number.isInteger(seed) && seed > 0 ? seed : SAVE_SEED;
  base.playTimeMs = Math.max(0, Math.round(Number.isFinite(playTimeMs) ? playTimeMs : 0));
  if (wanted && Number.isFinite(wanted.walletCents)) {
    base.walletCents = Math.max(0, Math.round(wanted.walletCents));
  }
  if (delivery) {
    base.delivery.runsCompleted = Math.max(0, Math.floor(delivery.runsCompleted || 0));
    base.delivery.runsFailed = Math.max(0, Math.floor(delivery.runsFailed || 0));
    const nowSim = Number.isFinite(delivery.simTime) ? delivery.simTime : base.playTimeMs * 0.001;
    const ages = [];
    const list = delivery.completedSimTimes || [];
    for (let i = 0; i < list.length; i++) {
      const age = nowSim - list[i];
      if (Number.isFinite(age) && age >= 0 && age <= DELIVERY_CONFIG.diminishingWindowSec) {
        ages.push(Number(age.toFixed(3)));
      }
    }
    ages.sort((a, b) => b - a);
    base.delivery.recentAgesSec = ages;
  }
  if (settings) {
    base.settings.lang = VALID_LANGS.includes(settings.lang) ? settings.lang : 'hr';
    base.settings.quality = VALID_QUALITIES.includes(settings.quality) ? settings.quality : 'auto';
    base.settings.sound = Boolean(settings.sound);
    base.settings.haptics = settings.haptics !== false;
  }
  return base;
}

export function applySaveToGameState(saveData, { wanted, delivery }) {
  if (wanted) {
    wanted.walletCents = Math.max(0, Math.round(saveData.walletCents));
  }
  if (delivery) {
    const simSec = Math.max(0, saveData.playTimeMs * 0.001);
    delivery.simTime = simSec;
    delivery.runsCompleted = saveData.delivery.runsCompleted;
    delivery.runsFailed = saveData.delivery.runsFailed;
    const restoredTimes = [];
    for (let i = 0; i < saveData.delivery.recentAgesSec.length; i++) {
      const age = saveData.delivery.recentAgesSec[i];
      if (age >= 0 && age <= DELIVERY_CONFIG.diminishingWindowSec) {
        restoredTimes.push(simSec - age);
      }
    }
    restoredTimes.sort((a, b) => a - b);
    delivery.completedSimTimes = restoredTimes;
  }
}
