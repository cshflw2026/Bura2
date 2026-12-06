import test from 'node:test';
import assert from 'node:assert/strict';

import { SAVE_SEED } from '../src/rng.js';
import { DEFAULT_ROAD_GRAPH, isPointInPolyList } from '../src/road-graph.js';
import { generateDistrictLayout } from '../src/district-layout.js';
import { isNearSafetyZone } from '../src/district-furniture.js';
import { createWantedState } from '../src/wanted.js';
import {
  STORE_STATES,
  STORE_KIOSKS,
  ROBBERY_CONFIG,
  generateDailyStoreTakes,
  computeStoreRobberyPayout,
  createStoreRobberyState,
  syncStoreRobberyDay,
  getStoreById,
  handleClerkShot,
  stepStoreRobbery,
} from '../src/store-robbery.js';

test('3 fixed kiosk stores clear all buildings, props, roads, and safety zones across 5 seeds', () => {
  const seeds = [19730517, 101, 4242, 99991, 20261202];
  assert.equal(STORE_KIOSKS.length, 3);
  for (let si = 0; si < seeds.length; si++) {
    const layout = generateDistrictLayout(DEFAULT_ROAD_GRAPH, seeds[si]);
    for (let k = 0; k < STORE_KIOSKS.length; k++) {
      const st = STORE_KIOSKS[k];
      assert.equal(
        isPointInPolyList(st.x, st.z, DEFAULT_ROAD_GRAPH.drivablePolys, -1.5),
        false,
        `${st.id} overlaps road`
      );
      assert.equal(isNearSafetyZone(st.x, st.z, 2.0), false, `${st.id} overlaps safety zone`);
      for (let b = 0; b < layout.buildingBoxes.length; b++) {
        const box = layout.buildingBoxes[b];
        const hit =
          st.x - 1.5 < box.maxX + 0.5 &&
          st.x + 1.5 > box.minX - 0.5 &&
          st.z - 1.3 < box.maxZ + 0.5 &&
          st.z + 1.3 > box.minZ - 0.5;
        assert.equal(hit, false, `${st.id} overlaps building on seed ${seeds[si]}`);
      }
    }
  }
});

test('daily takes fall in 6000-14000c, and repeat/cross-store payouts enforce exact caps', () => {
  for (let d = 0; d < 40; d++) {
    const takes = generateDailyStoreTakes(SAVE_SEED, d);
    for (const k of STORE_KIOSKS) {
      assert.ok(takes[k.id] >= 6000 && takes[k.id] <= 14000);
    }
  }
  const pFull = computeStoreRobberyPayout({
    baseTakeCents: 10000, robbedTodayCount: 0, recentCrossStoreCount: 0, progressFrac: 1.0,
  });
  assert.equal(pFull.payoutCents, 10000);

  const pSameDayRepeat = computeStoreRobberyPayout({
    baseTakeCents: 10000, robbedTodayCount: 1, recentCrossStoreCount: 0, progressFrac: 1.0,
  });
  assert.equal(pSameDayRepeat.payoutCents, 5000); // 50%

  const pCrossFloor = computeStoreRobberyPayout({
    baseTakeCents: 10000, robbedTodayCount: 0, recentCrossStoreCount: 6, progressFrac: 1.0,
  });
  assert.equal(pCrossFloor.crossPct, 40);
  assert.equal(pCrossFloor.payoutCents, 4000);
});

test('store robbery FSM: 1.5s threat -> 4s alarm (>=2 stars) -> 10s full cash -> 15m cooldown', () => {
  const wanted = createWantedState(10000);
  const robbery = createStoreRobberyState(SAVE_SEED, 2);
  const st0 = robbery.stores[0];
  const player = { mode: 'ON_FOOT', x: st0.clerkX - 1.5, z: st0.clerkZ, wastedTimer: 0 };

  // Mission block forbids threatening
  stepStoreRobbery(robbery, 0.05, player, wanted, { isAiming: true, hasWeapon: true, missionBlocked: true });
  assert.equal(st0.status, STORE_STATES.IDLE);

  // Aim <= 6m for 1.5s
  for (let i = 0; i < 32; i++) {
    stepStoreRobbery(robbery, 0.05, player, wanted, { isAiming: true, hasWeapon: true });
  }
  assert.equal(st0.status, STORE_STATES.ROBBING);
  assert.equal(wanted.level, 0);

  // Advance 4.1s -> alarm raises wanted >= 2 even if no longer aiming
  for (let i = 0; i < 82; i++) {
    stepStoreRobbery(robbery, 0.05, player, wanted, { isAiming: false, hasWeapon: true });
  }
  assert.equal(st0.alarmTriggered, true);
  assert.ok(wanted.level >= 2);

  // Complete remaining 6s -> pays 100% take, starts 900s cooldown
  for (let i = 0; i < 125; i++) {
    stepStoreRobbery(robbery, 0.05, player, wanted, { isAiming: false, hasWeapon: true });
    if (st0.status === STORE_STATES.COOLDOWN) break;
  }
  assert.equal(st0.status, STORE_STATES.COOLDOWN);
  assert.equal(st0.robbedTodayCount, 1);
  assert.equal(wanted.walletCents, 10000 + st0.baseTakeCents);
  assert.ok(Math.abs(st0.cooldownTimer - ROBBERY_CONFIG.storeCooldownSec) < 1.0);
});

test('leaving >8m early pays proportional partial cash; shooting clerk yields 0c, +1 star, and ragdoll trigger', () => {
  const wanted = createWantedState(10000);
  const robbery = createStoreRobberyState(SAVE_SEED, 4);
  const st1 = robbery.stores[1];
  const player = { mode: 'ON_FOOT', x: st1.clerkX + 1.5, z: st1.clerkZ, wastedTimer: 0 };

  // Enter ROBBING
  for (let i = 0; i < 32; i++) {
    stepStoreRobbery(robbery, 0.05, player, wanted, { isAiming: true, hasWeapon: true });
  }
  assert.equal(st1.status, STORE_STATES.ROBBING);

  // Rob for ~5.0s then leave > 8m
  for (let i = 0; i < 100; i++) {
    stepStoreRobbery(robbery, 0.05, player, wanted, { isAiming: false, hasWeapon: true });
  }
  const expectedPartial = Math.floor(st1.baseTakeCents * Math.min(1, st1.robTimer / 10.0));
  player.x = st1.clerkX + 9.2;
  stepStoreRobbery(robbery, 0.05, player, wanted, { isAiming: false, hasWeapon: true });
  assert.equal(st1.status, STORE_STATES.COOLDOWN);
  assert.equal(robbery.lastPayoutCents, expectedPartial);
  const walletAfterPartial = wanted.walletCents;

  // Store 2: shoot clerk -> 0c, +1 star, ragdoll trigger, 15m cooldown
  const st2 = robbery.stores[2];
  const prevLevel = wanted.level;
  const shot = handleClerkShot(robbery, st2.id, wanted);
  assert.equal(shot.hit, true);
  assert.equal(shot.payoutCents, 0);
  assert.ok(shot.ragdollTrigger);
  assert.equal(wanted.walletCents, walletAfterPartial);
  assert.equal(wanted.level, Math.min(3, prevLevel + 1));
  assert.equal(getStoreById(robbery, st2.id).status, STORE_STATES.COOLDOWN);

  // Sync next UTC day resets daily repeat counts cleanly
  syncStoreRobberyDay(robbery, 5);
  assert.equal(st1.robbedTodayCount, 0);
});
