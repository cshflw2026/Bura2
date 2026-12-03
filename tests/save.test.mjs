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

test('save snapshot round-trip preserves wallet, playTimeMs, diminishing counters, settings, and owned/selected vehicles', () => {
  const wanted = createWantedState(84250);
  wanted.level = 2;
  const delivery = createDeliveryState(SAVE_SEED);
  delivery.simTime = 420;
  delivery.runsCompleted = 4;
  delivery.runsFailed = 1;
  delivery.completedSimTimes = [150, 310, 405];

  const ownedVehicles = [
    { vehicleId: 'starter', colorId: 'coral' },
    { vehicleId: 'sedan', colorId: 'burgundy' },
  ];
  const selectedVehicle = { vehicleId: 'sedan', colorId: 'burgundy' };

  const snap = extractSaveSnapshot({
    seed: SAVE_SEED,
    playTimeMs: 420000,
    wanted,
    delivery,
    settings: {
      lang: 'en', quality: 'medium', sound: true, haptics: false,
      aimToggle: true, aimAssist: false, leftHanded: true, blood: 'full',
      driveControl: 'steer_gas', steerSensitivity: 125,
    },
    ownedVehicles,
    selectedVehicle,
    completedMissionIds: ['mission_1'],
  });

  assert.equal(snap.version, SAVE_SCHEMA_VERSION);
  assert.equal(snap.version, 6);
  assert.equal(snap.settings.quality, 'medium');
  assert.equal(snap.settings.aimToggle, true);
  assert.equal(snap.settings.aimAssist, false);
  assert.equal(snap.settings.leftHanded, true);
  assert.equal(snap.settings.blood, 'full');
  assert.equal(snap.settings.driveControl, 'steer_gas');
  assert.equal(snap.settings.steerSensitivity, 125);
  assert.deepEqual(snap.ownedVehicles, ownedVehicles);
  assert.deepEqual(snap.selectedVehicle, selectedVehicle);
  assert.deepEqual(snap.missions, { completedIds: ['mission_1'] });
  assert.equal('wanted' in snap, false);

  const parsed = validateAndParseSave(JSON.stringify(snap));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.data.walletCents, 84250);
  assert.equal(parsed.data.settings.blood, 'full');
  assert.equal(parsed.data.settings.driveControl, 'steer_gas');
  assert.equal(parsed.data.settings.steerSensitivity, 125);
  assert.deepEqual(parsed.data.ownedVehicles, ownedVehicles);
  assert.deepEqual(parsed.data.selectedVehicle, selectedVehicle);
  assert.deepEqual(parsed.data.missions.completedIds, ['mission_1']);

  const nextWanted = createWantedState();
  const nextDelivery = createDeliveryState(SAVE_SEED);
  const nextGarage = { ownedVehicles: [], selectedVehicle: null };
  const nextMission = { completedIds: new Set() };
  applySaveToGameState(parsed.data, { wanted: nextWanted, delivery: nextDelivery, garage: nextGarage, mission: nextMission });
  assert.equal(nextWanted.walletCents, 84250);
  assert.equal(nextWanted.level, 0);
  assert.equal(nextDelivery.runsCompleted, 4);
  assert.deepEqual(nextGarage.ownedVehicles, ownedVehicles);
  assert.deepEqual(nextGarage.selectedVehicle, selectedVehicle);
  assert.deepEqual(Array.from(nextMission.completedIds), ['mission_1']);
});

test('v1, v2, v3, v4, and v5 saves migrate cleanly to v6 with empty completedIds', () => {
  const v1 = {
    version: 1,
    seed: SAVE_SEED,
    walletCents: 63500,
    playTimeMs: 185000,
    delivery: { runsCompleted: 2, runsFailed: 1, completedOffsetsSec: [-120, -45] },
    settings: { lang: 'hr', quality: 'auto', sound: false, haptics: true },
  };
  const res1 = validateAndParseSave(JSON.stringify(v1));
  assert.equal(res1.ok, true);
  assert.equal(res1.migratedFrom, 1);
  assert.equal(res1.data.version, 6);
  assert.equal(res1.data.settings.blood, 'reduced');
  assert.equal(res1.data.settings.aimToggle, true);
  assert.equal(res1.data.settings.driveControl, 'steer_only');
  assert.equal(res1.data.settings.steerSensitivity, 100);
  assert.deepEqual(res1.data.missions, { completedIds: [] });
  assert.deepEqual(res1.data.ownedVehicles, [{ vehicleId: 'starter', colorId: 'coral' }]);
  assert.deepEqual(res1.data.selectedVehicle, { vehicleId: 'starter', colorId: 'coral' });

  const v2Empty = {
    version: 2,
    seed: SAVE_SEED,
    walletCents: 90000,
    playTimeMs: 50000,
    delivery: { runsCompleted: 3, runsFailed: 0, recentAgesSec: [20] },
    settings: { lang: 'en', quality: 'auto', sound: false, haptics: true },
    ownedVehicles: [],
  };
  const res2 = validateAndParseSave(JSON.stringify(v2Empty));
  assert.equal(res2.ok, true);
  assert.equal(res2.migratedFrom, 2);
  assert.equal(res2.data.version, 6);
  assert.equal(res2.data.settings.blood, 'reduced');
  assert.equal(res2.data.settings.driveControl, 'steer_only');
  assert.equal(res2.data.settings.steerSensitivity, 100);
  assert.deepEqual(res2.data.missions, { completedIds: [] });
  assert.deepEqual(res2.data.ownedVehicles, [{ vehicleId: 'starter', colorId: 'coral' }]);
  assert.deepEqual(res2.data.selectedVehicle, { vehicleId: 'starter', colorId: 'coral' });

  const v3 = {
    version: 3,
    seed: SAVE_SEED,
    walletCents: 120000,
    playTimeMs: 90000,
    delivery: { runsCompleted: 1, runsFailed: 0, recentAgesSec: [12] },
    settings: { lang: 'hr', quality: 'high', sound: true, haptics: true, aimToggle: false, aimAssist: true, leftHanded: false },
    ownedVehicles: [{ vehicleId: 'starter', colorId: 'coral' }],
    selectedVehicle: { vehicleId: 'starter', colorId: 'coral' },
  };
  const res3 = validateAndParseSave(JSON.stringify(v3));
  assert.equal(res3.ok, true);
  assert.equal(res3.migratedFrom, 3);
  assert.equal(res3.data.version, 6);
  assert.equal(res3.data.settings.blood, 'reduced');
  assert.equal(res3.data.settings.aimToggle, false);
  assert.equal(res3.data.settings.driveControl, 'steer_only');
  assert.equal(res3.data.settings.steerSensitivity, 100);

  const v4 = {
    version: 4,
    seed: SAVE_SEED,
    walletCents: 150000,
    playTimeMs: 120000,
    delivery: { runsCompleted: 2, runsFailed: 0, recentAgesSec: [8] },
    settings: { lang: 'hr', quality: 'medium', sound: false, haptics: true, aimToggle: false, aimAssist: true, leftHanded: true, blood: 'full' },
    ownedVehicles: [{ vehicleId: 'starter', colorId: 'coral' }],
    selectedVehicle: { vehicleId: 'starter', colorId: 'coral' },
  };
  const res4 = validateAndParseSave(JSON.stringify(v4));
  assert.equal(res4.ok, true);
  assert.equal(res4.migratedFrom, 4);
  assert.equal(res4.data.version, 6);
  assert.equal(res4.data.settings.blood, 'full');
  assert.equal(res4.data.settings.driveControl, 'steer_only');
  assert.equal(res4.data.settings.steerSensitivity, 100);

  const v5 = {
    version: 5,
    seed: SAVE_SEED,
    walletCents: 210000,
    playTimeMs: 150000,
    delivery: { runsCompleted: 3, runsFailed: 1, recentAgesSec: [5] },
    settings: { lang: 'en', quality: 'high', sound: true, haptics: true, aimToggle: true, aimAssist: true, leftHanded: false, blood: 'off', driveControl: 'buttons', steerSensitivity: 110 },
    ownedVehicles: [{ vehicleId: 'starter', colorId: 'coral' }],
    selectedVehicle: { vehicleId: 'starter', colorId: 'coral' },
  };
  const res5 = validateAndParseSave(JSON.stringify(v5));
  assert.equal(res5.ok, true);
  assert.equal(res5.migratedFrom, 5);
  assert.equal(res5.data.version, 6);
  assert.deepEqual(res5.data.missions, { completedIds: [] });
});

test('import validation rejects malformed JSON, unknown vehicle IDs, invalid blood/driveControl/steerSensitivity, and duplicate entries', () => {
  const valid = createDefaultSaveData();
  const malformedCases = [
    '{not json',
    '',
    '[]',
    JSON.stringify({ ...valid, version: 999 }),
    JSON.stringify({ ...valid, version: 0 }),
    JSON.stringify({ ...valid, walletCents: -100 }),
    JSON.stringify({ ...valid, walletCents: 500.5 }),
    JSON.stringify({ ...valid, walletCents: '50000' }),
    JSON.stringify({ ...valid, playTimeMs: -5 }),
    JSON.stringify({ ...valid, delivery: undefined }),
    JSON.stringify({ ...valid, settings: { ...valid.settings, lang: 'de' } }),
    JSON.stringify({ ...valid, settings: { ...valid.settings, sound: 'yes' } }),
    JSON.stringify({ ...valid, settings: { ...valid.settings, blood: 'gore' } }),
    JSON.stringify({ ...valid, settings: { ...valid.settings, blood: undefined } }),
    JSON.stringify({ ...valid, settings: { ...valid.settings, driveControl: 'tilt' } }),
    JSON.stringify({ ...valid, settings: { ...valid.settings, driveControl: undefined } }),
    JSON.stringify({ ...valid, settings: { ...valid.settings, steerSensitivity: 25 } }),
    JSON.stringify({ ...valid, settings: { ...valid.settings, steerSensitivity: 200 } }),
    JSON.stringify({ ...valid, settings: { ...valid.settings, steerSensitivity: '100' } }),
    JSON.stringify({ ...valid, settings: { ...valid.settings, steerSensitivity: undefined } }),
    JSON.stringify({ ...valid, ownedVehicles: 'car' }),
    JSON.stringify({ ...valid, ownedVehicles: [{ vehicleId: 'unknown_car', colorId: 'red' }] }),
    JSON.stringify({ ...valid, ownedVehicles: [{ vehicleId: 'sports', colorId: 'neon_pink' }] }),
    JSON.stringify({
      ...valid,
      ownedVehicles: [
        { vehicleId: 'starter', colorId: 'coral' },
        { vehicleId: 'hatchback', colorId: 'mint' },
        { vehicleId: 'hatchback', colorId: 'mint' },
      ],
    }),
    JSON.stringify({ ...valid, selectedVehicle: { vehicleId: 'van', colorId: 'adriatic' } }),
    JSON.stringify({ ...valid, missions: undefined }),
    JSON.stringify({ ...valid, missions: { completedIds: 'mission_1' } }),
    JSON.stringify({ ...valid, missions: { completedIds: ['mission_99'] } }),
    JSON.stringify({ ...valid, missions: { completedIds: ['mission_1', 'mission_1'] } }),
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
  assert.equal(clampPlayTimeStepMs(3600000), 50);

  let total = 0;
  total = advancePlayTimeMs(total, -999999);
  assert.equal(total, 0);
  total = advancePlayTimeMs(total, 86400000);
  assert.equal(total, 50);
});
