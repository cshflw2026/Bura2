/**
 * Pure UTC daily cycle, deterministic daily seed derivation, and anti-clock-cheat
 * progression guard. Zero DOM, zero WebGL, zero Math.random().
 */

import { SAVE_SEED } from './rng.js';

export const MS_PER_DAY = 86_400_000;
export const MAX_DAY_STEP_MS = 50;
export const MIN_DAY_CHANGE_PLAY_TIME_MS = 20 * 60 * 1000; // 20 minutes of active play

export function getUtcDayIndex(epochMs) {
  if (!Number.isFinite(epochMs) || epochMs < 0) return 0;
  return Math.floor(epochMs / MS_PER_DAY);
}

export function formatUtcDayIso(dayIndex) {
  const safeDay = Number.isInteger(dayIndex) && dayIndex >= 0 ? dayIndex : 0;
  return new Date(safeDay * MS_PER_DAY).toISOString().slice(0, 10);
}

export function deriveDailySeed(baseSeed = SAVE_SEED, dayIndex = 0, salt = 0) {
  let h = (Number.isInteger(baseSeed) ? baseSeed : SAVE_SEED) >>> 0;
  const d = (Number.isInteger(dayIndex) ? dayIndex : 0) >>> 0;
  const s = (Number.isInteger(salt) ? salt : 0) >>> 0;
  h = Math.imul(h ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ d, 0xc2b2ae35) >>> 0;
  h = Math.imul(h ^ s, 0x27d4eb2f) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  return h === 0 ? 1 : h >>> 0;
}

export function clampDayStepMs(rawDtMs) {
  if (!Number.isFinite(rawDtMs) || rawDtMs <= 0) return 0;
  return rawDtMs > MAX_DAY_STEP_MS ? MAX_DAY_STEP_MS : rawDtMs;
}

export function createDayCycleState({
  baseSeed = SAVE_SEED,
  epochMs = 0,
  maxAcceptedDay = null,
  lastDayChangePlayTimeMs = 0,
  playTimeMs = 0,
} = {}) {
  const curDay = getUtcDayIndex(epochMs);
  const initDay = Number.isInteger(maxAcceptedDay) && maxAcceptedDay >= 0 ? maxAcceptedDay : curDay;
  const safePlay = Number.isFinite(playTimeMs) && playTimeMs >= 0 ? Math.round(playTimeMs) : 0;
  const safeLastChange = Number.isFinite(lastDayChangePlayTimeMs) && lastDayChangePlayTimeMs >= 0
    ? Math.min(safePlay, Math.round(lastDayChangePlayTimeMs))
    : 0;
  return {
    baseSeed: (Number.isInteger(baseSeed) && baseSeed > 0 ? baseSeed : SAVE_SEED) >>> 0,
    maxAcceptedDay: initDay,
    lastDayChangePlayTimeMs: safeLastChange,
    playTimeMs: safePlay,
    dayRollovers: 0,
  };
}

export function stepDayCyclePlayTime(state, rawDtMs) {
  if (!state) return 0;
  const clamped = clampDayStepMs(rawDtMs);
  if (clamped > 0) {
    state.playTimeMs += clamped;
  }
  return state.playTimeMs;
}

export function evaluateDayAdvance(state, currentEpochMs) {
  if (!state) {
    const day = getUtcDayIndex(currentEpochMs);
    return {
      dayIndex: day,
      changed: false,
      blockedByPlayTime: false,
      remainingPlayMs: 0,
      dailySeed: deriveDailySeed(SAVE_SEED, day),
    };
  }
  const currentDay = getUtcDayIndex(currentEpochMs);
  if (currentDay <= state.maxAcceptedDay) {
    return {
      dayIndex: state.maxAcceptedDay,
      changed: false,
      blockedByPlayTime: false,
      remainingPlayMs: 0,
      dailySeed: deriveDailySeed(state.baseSeed, state.maxAcceptedDay),
    };
  }

  const playedSinceLast = state.playTimeMs - state.lastDayChangePlayTimeMs;
  if (playedSinceLast >= MIN_DAY_CHANGE_PLAY_TIME_MS) {
    state.maxAcceptedDay = currentDay;
    state.lastDayChangePlayTimeMs = state.playTimeMs;
    state.dayRollovers += 1;
    return {
      dayIndex: state.maxAcceptedDay,
      changed: true,
      blockedByPlayTime: false,
      remainingPlayMs: 0,
      dailySeed: deriveDailySeed(state.baseSeed, state.maxAcceptedDay),
    };
  }

  return {
    dayIndex: state.maxAcceptedDay,
    changed: false,
    blockedByPlayTime: true,
    remainingPlayMs: Math.max(0, Math.ceil(MIN_DAY_CHANGE_PLAY_TIME_MS - playedSinceLast)),
    dailySeed: deriveDailySeed(state.baseSeed, state.maxAcceptedDay),
  };
}
