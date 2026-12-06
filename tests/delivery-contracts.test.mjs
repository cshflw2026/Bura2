import test from 'node:test';
import assert from 'node:assert/strict';

import { SAVE_SEED } from '../src/rng.js';
import { DEFAULT_ROAD_GRAPH } from '../src/road-graph.js';
import { createWantedState, registerWitnessedCrime } from '../src/wanted.js';
import { createDeliveryState } from '../src/delivery.js';
import { createCarState } from '../src/physics.js';
import {
  CONTRACT_STATES,
  CONTRACT_MODIFIERS,
  computeContractPayout,
  generateDailyContracts,
  createContractsState,
  syncContractsDay,
  canAcceptContract,
  acceptDailyContract,
  stepDeliveryContracts,
} from '../src/delivery-contracts.js';

test('daily contracts generate 3 deterministic contracts/day within 300-900m across 60 days', () => {
  const seenDist = new Set();
  for (let d = 0; d < 60; d++) {
    const listA = generateDailyContracts(SAVE_SEED, d, DEFAULT_ROAD_GRAPH);
    const listB = generateDailyContracts(SAVE_SEED, d, DEFAULT_ROAD_GRAPH);
    assert.equal(listA.length, 3);
    assert.deepEqual(listA, listB);
    const destIds = new Set();
    for (let i = 0; i < listA.length; i++) {
      const c = listA[i];
      assert.ok(c.distanceMeters >= 300 && c.distanceMeters <= 900, `Contract ${c.id} dist=${c.distanceMeters} out of [300,900]`);
      assert.ok(c.stops.length >= 2);
      assert.ok(CONTRACT_MODIFIERS[c.modifierId]);
      destIds.add(c.destNodeId);
      seenDist.add(`${c.destNodeId}:${c.modifierId}`);
    }
    assert.equal(destIds.size, 3, `Day ${d} should have 3 distinct destinations`);
  }
  assert.ok(seenDist.size >= 12);
});

test('contract payout formula scales with modifier and applies 10-min -10%/run diminishing returns (floor 50%)', () => {
  const p0 = computeContractPayout({ distanceMeters: 500, modifierId: 'STANDARD', recentCompletions: 0 });
  assert.equal(p0.baseCents, 7000); // 3000 + 8*500
  assert.equal(p0.totalCents, 7000);

  const pRush = computeContractPayout({ distanceMeters: 500, modifierId: 'RUSH', recentCompletions: 0 });
  assert.equal(pRush.totalCents, 9100); // 1.30x

  const pDim2 = computeContractPayout({ distanceMeters: 500, modifierId: 'FRAGILE', recentCompletions: 2 });
  // gross = floor(7000 * 1.20) = 8400; 80% -> 6720
  assert.equal(pDim2.totalCents, 6720);

  const pFloor = computeContractPayout({ distanceMeters: 500, modifierId: 'STANDARD', recentCompletions: 9 });
  assert.equal(pFloor.multiplierPct, 50);
  assert.equal(pFloor.totalCents, 3500);
});

test('daily contract enforces once-per-day completion, risk failure rules, and leaves delivery.js untouched', () => {
  const wanted = createWantedState(10000);
  const delivery = createDeliveryState(SAVE_SEED);
  const contracts = createContractsState(SAVE_SEED, 5, DEFAULT_ROAD_GRAPH);
  const car = createCarState('starter');
  const player = { mode: 'DRIVING', x: -2.15, z: 46.2 };

  const c0 = contracts.dailyContracts[0];
  const res = acceptDailyContract(contracts, c0.id, player, wanted);
  assert.equal(res.ok, true);
  assert.equal(contracts.status, CONTRACT_STATES.ACTIVE);

  // Complete all stops cleanly
  for (let i = 0; i < c0.stops.length; i++) {
    car.x = c0.stops[i].x;
    car.z = c0.stops[i].z;
    car.speed = 2.0;
    stepDeliveryContracts(contracts, 0.05, player, car, wanted);
  }
  assert.equal(contracts.status, CONTRACT_STATES.COMPLETED);
  assert.ok(wanted.walletCents > 10000);
  assert.equal(delivery.completedSimTimes.length, 0, 'Free-roam delivery.js history must stay isolated');

  // Hold past COMPLETED -> IDLE
  for (let i = 0; i < 40; i++) stepDeliveryContracts(contracts, 0.05, player, car, wanted);
  assert.equal(contracts.status, CONTRACT_STATES.IDLE);

  // Same contract ID blocked for rest of Day 5
  const dupCheck = canAcceptContract(contracts, c0.id, wanted);
  assert.equal(dupCheck.ok, false);
  assert.equal(dupCheck.reasonKey, 'contractAlreadyDone');

  // FRAGILE / DISCREET modifiers enforce failure conditions cleanly
  const fragile = contracts.dailyContracts.find((c) => c.modifierId === 'FRAGILE');
  const discreet = contracts.dailyContracts.find((c) => c.modifierId === 'DISCREET');
  if (fragile) {
    acceptDailyContract(contracts, fragile.id, player, wanted);
    for (let b = 0; b < 4; b++) {
      stepDeliveryContracts(contracts, 0.05, player, car, wanted, { carBumped: true });
      for (let t = 0; t < 21; t++) stepDeliveryContracts(contracts, 0.05, player, car, wanted);
    }
    assert.equal(contracts.status, CONTRACT_STATES.FAILED);
    assert.equal(contracts.lastFailReason, 'contract_damaged');
    for (let i = 0; i < 40; i++) stepDeliveryContracts(contracts, 0.05, player, car, wanted);
  } else if (discreet) {
    acceptDailyContract(contracts, discreet.id, player, wanted);
    registerWitnessedCrime(wanted, 1, 0, 0);
    stepDeliveryContracts(contracts, 0.05, player, car, wanted);
    assert.equal(contracts.status, CONTRACT_STATES.FAILED);
    assert.equal(contracts.lastFailReason, 'contract_wanted');
    wanted.status = 'CLEAN';
    wanted.level = 0;
    for (let i = 0; i < 40; i++) stepDeliveryContracts(contracts, 0.05, player, car, wanted);
  }

  // Advance UTC day -> all 3 new contracts unlocked
  syncContractsDay(contracts, 6, DEFAULT_ROAD_GRAPH);
  const nextRes = canAcceptContract(contracts, contracts.dailyContracts[0].id, wanted);
  assert.equal(nextRes.ok, true);
});
