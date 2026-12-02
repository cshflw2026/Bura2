import test from 'node:test';
import assert from 'node:assert/strict';
import { SAVE_SEED } from '../src/rng.js';
import { createWantedState } from '../src/wanted.js';
import { createDeliveryState } from '../src/delivery.js';
import {
  SAVE_SCHEMA_VERSION,
  advancePlayTimeMs,
  applySaveToGameState,
  clampPlayTimeStepMs,
  createDefaultSaveData,
  extractSaveSnapshot,
  validateAndParseSave,
} from '../src/save-schema.js';

test('save snapshot round-trip preserves wallet, playTimeMs, diminishing counters, and settings without wanted/active run', () => {
  const wanted = createWantedState(84250);
  wanted.level = 2;
  const delivery = createDeliveryState(SAVE_SEED);
  delivery.simTime = 420;
  delivery.runsCompleted = 4;
  delivery.runsFailed = 1;
  delivery.completedSimTimes = [150, 310, 405]; // ages 270, 110, 15 sec

  const snap = extractSaveSnapshot({
    seed: SAVE_SEED,
    playTimeMs: 420000,
    wanted,
    delivery,
    settings: { lang: 'en', quality: 'high', sound: true, haptics: false },
  });

  assert.equal(snap.version, SAVE_SCHEMA_VERSION);
  assert.deepEqual(snap.ownedVehicles, []);
  assert.equal('wanted' in snap, false);

  const parsed = validateAndParseSave(JSON.stringify(snap));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.data.walletCents, 84250);
  assert.equal(parsed.data.playTimeMs, 420000);
  assert.equal(parsed.data.delivery.runsCompleted, 4);
  assert.equal(parsed.data.delivery.runsFailed, 1);
  assert.equal(parsed.data.delivery.recentAgesSec.length, 3);
  assert.deepEqual(parsed.data.settings, { lang: 'en', quality: 'high', sound: true, haptics: false });

  const nextWanted = createWantedState();
  const nextDelivery = createDeliveryState(SAVE_SEED);
  applySaveToGameState(parsed.data, { wanted: nextWanted, delivery: nextDelivery });
  assert.equal(nextWanted.walletCents, 84250);
  assert.equal(nextWanted.level, 0);
  assert.equal(nextDelivery.runsCompleted, 4);
  assert.equal(nextDelivery.completedSimTimes.length, 3);
  assert.ok(Math.abs(nextDelivery.completedSimTimes[2] - 405) < 0.01);
});

test('v1 save migrates cleanly to v2 with reserved ownedVehicles array', () => {
  const v1 = {
    version: 1,
    seed: SAVE_SEED,
    walletCents: 63500,
    playTimeMs: 185000,
    delivery: {
      runsCompleted: 2,
      runsFailed: 1,
      completedOffsetsSec: [-120, -45],
    },
    settings: {
      lang: 'hr',
      quality: 'auto',
      sound: false,
      haptics: true,
    },
  };
  const res = validateAndParseSave(JSON.stringify(v1));
  assert.equal(res.ok, true);
  assert.equal(res.migratedFrom, 1);
  assert.equal(res.data.version, SAVE_SCHEMA_VERSION);
  assert.equal(res.data.walletCents, 63500);
  assert.deepEqual(res.data.delivery.recentAgesSec, [120, 45]);
  assert.deepEqual(res.data.ownedVehicles, []);
});

test('import validation rejects >= 10 distinct classes of malformed input', () => {
  const valid = createDefaultSaveData();
  const malformedCases = [
    '{not json',
    '',
    '[]',
    JSON.stringify({ ...valid, version: 999 }), // unknown newer schema version
    JSON.stringify({ ...valid, version: 0 }), // invalid version
    JSON.stringify({ ...valid, walletCents: -100 }), // negative money
    JSON.stringify({ ...valid, walletCents: 500.5 }), // non-integer money
    JSON.stringify({ ...valid, walletCents: '50000' }), // wrong type money
    JSON.stringify({ ...valid, playTimeMs: -5 }), // negative time
    JSON.stringify({ ...valid, delivery: undefined }), // missing field
    JSON.stringify({ ...valid, settings: { ...valid.settings, lang: 'de' } }), // invalid enum
    JSON.stringify({ ...valid, settings: { ...valid.settings, sound: 'yes' } }), // wrong boolean type
    JSON.stringify({ ...valid, ownedVehicles: 'car' }), // wrong ownedVehicles type
  ];

  for (let i = 0; i < malformedCases.length; i++) {
    const res = validateAndParseSave(malformedCases[i]);
    assert.equal(res.ok, false, `Case ${i} should be rejected: ${malformedCases[i]}`);
    assert.equal(res.data, null);
  }
});

test('play time steps clamp negative and huge deltas to [0, 50] ms without reading device clock', () => {
  assert.equal(clampPlayTimeStepMs(-5000), 0);
  assert.equal(clampPlayTimeStepMs(NaN), 0);
  assert.equal(clampPlayTimeStepMs(16.5), 16.5);
  assert.equal(clampPlayTimeStepMs(3600000), 50); // 1-hour clock jump capped at 50 ms

  let total = 0;
  total = advancePlayTimeMs(total, -999999);
  assert.equal(total, 0);
  total = advancePlayTimeMs(total, 86400000); // 24-hour jump adds at most 50 ms
  assert.equal(total, 50);
});
