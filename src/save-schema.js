/**
 * Pure versioned save schema (v7), v1..v6->v7 migration, strict import validation,
 * and clamped simulation-time accumulation (max 50 ms per step, zero device clock reads).
 */

import { SAVE_SEED } from './rng.js';
import { WANTED_CONFIG } from './wanted.js';
import { DELIVERY_CONFIG } from './delivery.js';
import { BLOOD_MODES, DEFAULT_BLOOD_MODE } from './blood-fx.js';
import { DRIVE_CONTROL_SCHEMES, DEFAULT_DRIVE_CONTROL } from './input-mapper.js';
import { STEERING_CONFIG, normalizeSteerSensitivity } from './steering.js';
import { getDefaultSelectedVehicle, isValidVehicleId, isValidVehicleColor } from './vehicles.js';
import { normalizeOwnedVehicles } from './garage.js';
import { MISSION_ORDER } from './mission-definitions.js';
import {
  createDefaultActivitiesSave,
  validateActivitiesBlockStrict,
  extractActivitiesSave,
  applyActivitiesSave,
} from './save-activities.js';

export const PREVIOUS_SAVE_VERSION = 6;
export const SAVE_SCHEMA_VERSION = 7;
export const MAX_TIME_STEP_MS = 50;

export const VALID_LANGS = Object.freeze(['hr', 'en']);
export const VALID_QUALITIES = Object.freeze(['auto', 'low', 'medium', 'high']);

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
  const blood = BLOOD_MODES.includes(overrides.blood) ? overrides.blood : DEFAULT_BLOOD_MODE;
  const driveControl = DRIVE_CONTROL_SCHEMES.includes(overrides.driveControl) ? overrides.driveControl : DEFAULT_DRIVE_CONTROL;
  const steerSensitivity = overrides.steerSensitivity !== undefined
    ? normalizeSteerSensitivity(overrides.steerSensitivity)
    : STEERING_CONFIG.defaultSensitivityPct;
  const starter = getDefaultSelectedVehicle();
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
      aimToggle: overrides.aimToggle !== undefined ? Boolean(overrides.aimToggle) : true,
      aimAssist: overrides.aimAssist !== false,
      leftHanded: Boolean(overrides.leftHanded),
      blood,
      driveControl,
      steerSensitivity,
    },
    ownedVehicles: [{ ...starter }],
    selectedVehicle: { ...starter },
    missions: { completedIds: [] },
    activities: createDefaultActivitiesSave(),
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
  out.sort((a, b) => b - a);
  return out;
}

function fail(code, detail = '') {
  return { ok: false, errorCode: code, detail, data: null };
}

function validateOwnedVehicleListStrict(rawList, allowEmptyMigration = false) {
  if (!Array.isArray(rawList)) return { ok: false, errorCode: 'invalid_type', detail: 'ownedVehicles must be an array' };
  const starter = getDefaultSelectedVehicle();
  if (rawList.length === 0) {
    if (allowEmptyMigration) return { ok: true, list: [{ ...starter }] };
    return { ok: false, errorCode: 'invalid_vehicle', detail: 'ownedVehicles cannot be empty in v3' };
  }
  const seen = new Set();
  const out = [];
  for (let i = 0; i < rawList.length; i++) {
    const entry = rawList[i];
    if (!isPlainObject(entry) || !isValidVehicleId(entry.vehicleId) || !isValidVehicleColor(entry.vehicleId, entry.colorId)) {
      return { ok: false, errorCode: 'invalid_vehicle', detail: 'Unknown vehicleId or colorId in ownedVehicles' };
    }
    const key = `${entry.vehicleId}:${entry.colorId}`;
    if (seen.has(key)) {
      return { ok: false, errorCode: 'invalid_vehicle', detail: `Duplicate owned vehicle: ${key}` };
    }
    seen.add(key);
    out.push({ vehicleId: entry.vehicleId, colorId: entry.colorId });
  }
  if (!seen.has(`${starter.vehicleId}:${starter.colorId}`)) {
    out.unshift({ ...starter });
  }
  return { ok: true, list: out };
}

function validateMissionsBlockStrict(rawMissions, version) {
  if (version < 6 && rawMissions === undefined) return { ok: true, completedIds: [] };
  if (!isPlainObject(rawMissions)) return { ok: false, errorCode: 'invalid_type', detail: 'missions must be an object' };
  const ids = rawMissions.completedIds;
  if (!Array.isArray(ids)) return { ok: false, errorCode: 'invalid_type', detail: 'missions.completedIds must be an array' };
  const seen = new Set();
  const out = [];
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (typeof id !== 'string' || !MISSION_ORDER.includes(id) || seen.has(id)) {
      return { ok: false, errorCode: 'invalid_type', detail: `Invalid or duplicate completed mission id: ${id}` };
    }
    seen.add(id);
    out.push(id);
  }
  return { ok: true, completedIds: out };
}

export function migrateSaveData(raw) {
  if (!isPlainObject(raw)) {
    return fail('invalid_structure', 'Root save payload must be an object');
  }
  if (!('version' in raw)) return fail('missing_field', 'Missing version');
  if (!Number.isInteger(raw.version) || raw.version < 1) {
    return fail('invalid_version', `Invalid schema version: ${raw.version}`);
  }
  if (raw.version > SAVE_SCHEMA_VERSION) {
    return fail('unknown_version', `Unsupported newer schema version: ${raw.version}`);
  }

  const requiredCommon = ['seed', 'walletCents', 'playTimeMs', 'delivery', 'settings'];
  for (let i = 0; i < requiredCommon.length; i++) {
    if (!(requiredCommon[i] in raw)) return fail('missing_field', `Missing field: ${requiredCommon[i]}`);
  }
  if (raw.version >= 2 && !('ownedVehicles' in raw)) {
    return fail('missing_field', 'Missing field: ownedVehicles');
  }
  if (raw.version >= 3 && !('selectedVehicle' in raw)) {
    return fail('missing_field', 'Missing field: selectedVehicle');
  }
  if (raw.version >= 6 && !('missions' in raw)) {
    return fail('missing_field', 'Missing field: missions');
  }
  if (raw.version >= 7 && !('activities' in raw)) {
    return fail('missing_field', 'Missing field: activities');
  }

  if (!Number.isInteger(raw.seed) || raw.seed <= 0) return fail('invalid_type', 'seed must be a positive integer');
  if (typeof raw.walletCents !== 'number' || !Number.isInteger(raw.walletCents) || raw.walletCents < 0) {
    return fail('invalid_money', 'walletCents must be a non-negative integer');
  }
  if (typeof raw.playTimeMs !== 'number' || !Number.isFinite(raw.playTimeMs) || raw.playTimeMs < 0) {
    return fail('invalid_time', 'playTimeMs must be a non-negative finite number');
  }

  if (!isPlainObject(raw.delivery)) return fail('invalid_type', 'delivery must be an object');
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
      if (converted.length === raw.delivery.completedOffsetsSec.length) recentAges = validateRecentAges(converted);
    } else {
      recentAges = [];
    }
  } else {
    if (!('recentAgesSec' in raw.delivery)) return fail('missing_field', 'Missing field: delivery.recentAgesSec');
    recentAges = validateRecentAges(raw.delivery.recentAgesSec);
  }
  if (!recentAges) return fail('invalid_type', 'delivery diminishing-return timestamps invalid');

  if (!isPlainObject(raw.settings)) return fail('invalid_type', 'settings must be an object');
  const st = raw.settings;
  if (!VALID_LANGS.includes(st.lang)) return fail('invalid_type', 'settings.lang must be hr or en');
  if (!VALID_QUALITIES.includes(st.quality)) return fail('invalid_type', 'settings.quality must be auto, low, medium, or high');
  if (typeof st.sound !== 'boolean' || typeof st.haptics !== 'boolean') {
    return fail('invalid_type', 'settings.sound and settings.haptics must be booleans');
  }
  if (st.aimToggle !== undefined && typeof st.aimToggle !== 'boolean') {
    return fail('invalid_type', 'settings.aimToggle must be a boolean');
  }
  if (st.aimAssist !== undefined && typeof st.aimAssist !== 'boolean') {
    return fail('invalid_type', 'settings.aimAssist must be a boolean');
  }
  if (st.leftHanded !== undefined && typeof st.leftHanded !== 'boolean') {
    return fail('invalid_type', 'settings.leftHanded must be a boolean');
  }
  if (raw.version >= 4 && !BLOOD_MODES.includes(st.blood)) {
    return fail('invalid_type', 'settings.blood must be off, reduced, or full');
  }
  if (st.blood !== undefined && !BLOOD_MODES.includes(st.blood)) {
    return fail('invalid_type', 'settings.blood must be off, reduced, or full');
  }
  if (raw.version >= 5 && !DRIVE_CONTROL_SCHEMES.includes(st.driveControl)) {
    return fail('invalid_type', 'settings.driveControl must be steer_only, steer_gas, or buttons');
  }
  if (st.driveControl !== undefined && !DRIVE_CONTROL_SCHEMES.includes(st.driveControl)) {
    return fail('invalid_type', 'settings.driveControl must be steer_only, steer_gas, or buttons');
  }
  if (raw.version >= 5 && (typeof st.steerSensitivity !== 'number' || !Number.isFinite(st.steerSensitivity) || st.steerSensitivity < STEERING_CONFIG.minSensitivityPct || st.steerSensitivity > STEERING_CONFIG.maxSensitivityPct)) {
    return fail('invalid_type', 'settings.steerSensitivity must be a number in [50, 150]');
  }
  if (st.steerSensitivity !== undefined && (typeof st.steerSensitivity !== 'number' || !Number.isFinite(st.steerSensitivity) || st.steerSensitivity < STEERING_CONFIG.minSensitivityPct || st.steerSensitivity > STEERING_CONFIG.maxSensitivityPct)) {
    return fail('invalid_type', 'settings.steerSensitivity must be a number in [50, 150]');
  }

  const starter = getDefaultSelectedVehicle();
  let ownedVehicles = [{ ...starter }];
  let selectedVehicle = { ...starter };

  if (raw.version >= 2) {
    const ownedRes = validateOwnedVehicleListStrict(raw.ownedVehicles, raw.version === 2);
    if (!ownedRes.ok) return fail(ownedRes.errorCode, ownedRes.detail);
    ownedVehicles = ownedRes.list;
  }

  if (raw.version >= 3) {
    const sel = raw.selectedVehicle;
    if (!isPlainObject(sel) || !isValidVehicleId(sel.vehicleId) || !isValidVehicleColor(sel.vehicleId, sel.colorId)) {
      return fail('invalid_vehicle', 'selectedVehicle has unknown vehicleId or colorId');
    }
    const isOwned = ownedVehicles.some((v) => v.vehicleId === sel.vehicleId && v.colorId === sel.colorId);
    if (!isOwned) {
      return fail('invalid_vehicle', 'selectedVehicle is not in ownedVehicles');
    }
    selectedVehicle = { vehicleId: sel.vehicleId, colorId: sel.colorId };
  }

  const missionsRes = validateMissionsBlockStrict(raw.missions, raw.version);
  if (!missionsRes.ok) return fail(missionsRes.errorCode, missionsRes.detail);
  const actRes = validateActivitiesBlockStrict(raw.activities, raw.version, raw.playTimeMs);
  if (!actRes.ok) return fail(actRes.errorCode, actRes.detail);

  return {
    ok: true, errorCode: '', detail: '',
    migratedFrom: raw.version < SAVE_SCHEMA_VERSION ? raw.version : null,
    data: {
      version: SAVE_SCHEMA_VERSION, seed: raw.seed, walletCents: raw.walletCents, playTimeMs: Math.round(raw.playTimeMs),
      delivery: { runsCompleted: raw.delivery.runsCompleted, runsFailed: raw.delivery.runsFailed, recentAgesSec: recentAges },
      settings: {
        lang: st.lang, quality: st.quality, sound: st.sound, haptics: st.haptics,
        aimToggle: st.aimToggle === undefined ? true : st.aimToggle === true,
        aimAssist: st.aimAssist !== false, leftHanded: st.leftHanded === true,
        blood: BLOOD_MODES.includes(st.blood) ? st.blood : DEFAULT_BLOOD_MODE,
        driveControl: DRIVE_CONTROL_SCHEMES.includes(st.driveControl) ? st.driveControl : DEFAULT_DRIVE_CONTROL,
        steerSensitivity: typeof st.steerSensitivity === 'number' ? normalizeSteerSensitivity(st.steerSensitivity) : STEERING_CONFIG.defaultSensitivityPct,
      },
      ownedVehicles, selectedVehicle, missions: { completedIds: missionsRes.completedIds }, activities: actRes.data,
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

export function extractSaveSnapshot({
  seed = SAVE_SEED,
  playTimeMs = 0,
  wanted,
  delivery,
  settings,
  ownedVehicles = null,
  selectedVehicle = null,
  completedMissionIds = null,
  activities = null,
}) {
  const base = createDefaultSaveData(settings);
  base.seed = Number.isInteger(seed) && seed > 0 ? seed : SAVE_SEED;
  base.playTimeMs = Math.max(0, Math.round(Number.isFinite(playTimeMs) ? playTimeMs : 0));
  if (wanted && Number.isFinite(wanted.walletCents)) base.walletCents = Math.max(0, Math.round(wanted.walletCents));
  if (delivery) {
    base.delivery.runsCompleted = Math.max(0, Math.floor(delivery.runsCompleted || 0));
    base.delivery.runsFailed = Math.max(0, Math.floor(delivery.runsFailed || 0));
    const nowSim = Number.isFinite(delivery.simTime) ? delivery.simTime : base.playTimeMs * 0.001;
    const ages = [];
    for (let i = 0; i < (delivery.completedSimTimes || []).length; i++) {
      const age = nowSim - delivery.completedSimTimes[i];
      if (Number.isFinite(age) && age >= 0 && age <= DELIVERY_CONFIG.diminishingWindowSec) ages.push(Number(age.toFixed(3)));
    }
    ages.sort((a, b) => b - a);
    base.delivery.recentAgesSec = ages;
  }
  if (settings) {
    base.settings.lang = VALID_LANGS.includes(settings.lang) ? settings.lang : 'hr';
    base.settings.quality = VALID_QUALITIES.includes(settings.quality) ? settings.quality : 'auto';
    base.settings.sound = Boolean(settings.sound);
    base.settings.haptics = settings.haptics !== false;
    base.settings.aimToggle = Boolean(settings.aimToggle);
    base.settings.aimAssist = settings.aimAssist !== false;
    base.settings.leftHanded = Boolean(settings.leftHanded);
    base.settings.blood = BLOOD_MODES.includes(settings.blood) ? settings.blood : DEFAULT_BLOOD_MODE;
    base.settings.driveControl = DRIVE_CONTROL_SCHEMES.includes(settings.driveControl) ? settings.driveControl : DEFAULT_DRIVE_CONTROL;
    base.settings.steerSensitivity = normalizeSteerSensitivity(settings.steerSensitivity);
  }
  base.ownedVehicles = normalizeOwnedVehicles(ownedVehicles);
  if (selectedVehicle && isValidVehicleId(selectedVehicle.vehicleId) && isValidVehicleColor(selectedVehicle.vehicleId, selectedVehicle.colorId) &&
      base.ownedVehicles.some((v) => v.vehicleId === selectedVehicle.vehicleId && v.colorId === selectedVehicle.colorId)) {
    base.selectedVehicle = { vehicleId: selectedVehicle.vehicleId, colorId: selectedVehicle.colorId };
  }
  if (Array.isArray(completedMissionIds)) {
    const seenM = new Set();
    for (let i = 0; i < completedMissionIds.length; i++) {
      const id = completedMissionIds[i];
      if (MISSION_ORDER.includes(id) && !seenM.has(id)) { seenM.add(id); base.missions.completedIds.push(id); }
    }
  }
  base.activities = extractActivitiesSave(activities || {}, base.playTimeMs);
  return base;
}

export function applySaveToGameState(saveData, { wanted, delivery, garage = null, mission = null, activities = null }) {
  if (wanted) wanted.walletCents = Math.max(0, Math.round(saveData.walletCents));
  if (delivery) {
    const simSec = Math.max(0, saveData.playTimeMs * 0.001);
    delivery.simTime = simSec;
    delivery.runsCompleted = saveData.delivery.runsCompleted;
    delivery.runsFailed = saveData.delivery.runsFailed;
    const restoredTimes = [];
    for (let i = 0; i < saveData.delivery.recentAgesSec.length; i++) {
      const age = saveData.delivery.recentAgesSec[i];
      if (age >= 0 && age <= DELIVERY_CONFIG.diminishingWindowSec) restoredTimes.push(simSec - age);
    }
    restoredTimes.sort((a, b) => a - b);
    delivery.completedSimTimes = restoredTimes;
  }
  if (garage) {
    garage.ownedVehicles = normalizeOwnedVehicles(saveData.ownedVehicles);
    const sel = saveData.selectedVehicle || getDefaultSelectedVehicle();
    garage.selectedVehicle = { vehicleId: sel.vehicleId, colorId: sel.colorId };
  }
  if (mission && saveData.missions) {
    mission.completedIds = new Set(Array.isArray(saveData.missions.completedIds) ? saveData.missions.completedIds : []);
  }
  if (activities && saveData.activities) {
    applyActivitiesSave(saveData.activities, activities, saveData.playTimeMs);
  }
}
