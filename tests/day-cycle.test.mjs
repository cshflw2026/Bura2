import test from 'node:test';
import assert from 'node:assert/strict';

import { SAVE_SEED } from '../src/rng.js';
import {
  MS_PER_DAY,
  MIN_DAY_CHANGE_PLAY_TIME_MS,
  getUtcDayIndex,
  formatUtcDayIso,
  deriveDailySeed,
  clampDayStepMs,
  createDayCycleState,
  stepDayCyclePlayTime,
  evaluateDayAdvance,
} from '../src/day-cycle.js';

const BASE_EPOCH_MS = Date.UTC(2026, 4, 17, 10, 0, 0);

test('getUtcDayIndex and deriveDailySeed are pure, deterministic, and distinct across days and salts', () => {
  const day0 = getUtcDayIndex(BASE_EPOCH_MS);
  assert.equal(day0, Math.floor(BASE_EPOCH_MS / MS_PER_DAY));
  assert.equal(formatUtcDayIso(day0), '2026-05-17');

  const s0a = deriveDailySeed(SAVE_SEED, day0);
  const s0b = deriveDailySeed(SAVE_SEED, day0);
  const s1 = deriveDailySeed(SAVE_SEED, day0 + 1);
  const sSalt = deriveDailySeed(SAVE_SEED, day0, 0x52414345);
  assert.equal(s0a, s0b);
  assert.notEqual(s0a, s1);
  assert.notEqual(s0a, sSalt);
  assert.ok(Number.isInteger(s0a) && s0a > 0);
});

test('clock set backward keeps maxAcceptedDay without rewinding or changing daily seed', () => {
  const state = createDayCycleState({ baseSeed: SAVE_SEED, epochMs: BASE_EPOCH_MS });
  const initialSeed = deriveDailySeed(SAVE_SEED, state.maxAcceptedDay);
  const resBack = evaluateDayAdvance(state, BASE_EPOCH_MS - 30 * MS_PER_DAY);
  assert.equal(resBack.changed, false);
  assert.equal(resBack.blockedByPlayTime, false);
  assert.equal(resBack.dayIndex, getUtcDayIndex(BASE_EPOCH_MS));
  assert.equal(resBack.dailySeed, initialSeed);
});

test('clock set forward +1 year or skipped 10 times in a row stays blocked until >= 20 min active play', () => {
  const state = createDayCycleState({ baseSeed: SAVE_SEED, epochMs: BASE_EPOCH_MS });
  const startDay = state.maxAcceptedDay;

  // Attempt skipping +1 year immediately with 0 play time
  const jumpRes = evaluateDayAdvance(state, BASE_EPOCH_MS + 365 * MS_PER_DAY);
  assert.equal(jumpRes.changed, false);
  assert.equal(jumpRes.blockedByPlayTime, true);
  assert.equal(jumpRes.dayIndex, startDay);
  assert.equal(jumpRes.remainingPlayMs, MIN_DAY_CHANGE_PLAY_TIME_MS);

  // Attempt huge dt injection (e.g., 10 hours in one tick) -> clamped to 50 ms
  assert.equal(clampDayStepMs(-100), 0);
  assert.equal(clampDayStepMs(10 * 3600 * 1000), 50);
  stepDayCyclePlayTime(state, 10 * 3600 * 1000);
  assert.equal(state.playTimeMs, 50);

  // Try skipping clock forward 10 times in a row with < 20 min played
  for (let skip = 1; skip <= 10; skip++) {
    stepDayCyclePlayTime(state, 50);
    const res = evaluateDayAdvance(state, BASE_EPOCH_MS + skip * MS_PER_DAY);
    assert.equal(res.changed, false);
    assert.equal(res.blockedByPlayTime, true);
    assert.equal(res.dayIndex, startDay);
  }

  // Play genuine 20 minutes via clamped 50 ms frames (24,000 steps = 1,200,000 ms)
  for (let i = 0; i < 24000; i++) {
    stepDayCyclePlayTime(state, 50);
  }
  const unlocked = evaluateDayAdvance(state, BASE_EPOCH_MS + MS_PER_DAY);
  assert.equal(unlocked.changed, true);
  assert.equal(unlocked.dayIndex, startDay + 1);
  assert.equal(state.maxAcceptedDay, startDay + 1);

  // Immediately trying another +1 day skip is blocked again for another 20 min
  const secondSkip = evaluateDayAdvance(state, BASE_EPOCH_MS + 2 * MS_PER_DAY);
  assert.equal(secondSkip.changed, false);
  assert.equal(secondSkip.blockedByPlayTime, true);
  assert.equal(secondSkip.dayIndex, startDay + 1);
});
