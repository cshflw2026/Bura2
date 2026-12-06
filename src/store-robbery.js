/**
 * Pure Store Robbery state machine across 3 fixed sidewalk kiosk stores.
 * FSM: IDLE -> THREATENING (aim <= 6m for 1.5s) -> ROBBING (0..10s, alarm at 4s
 * sets wanted >= 2) -> COOLDOWN (15 min accumulated play time).
 * Zero DOM, zero WebGL, zero Math.random(), zero per-frame allocations.
 */

import { createSeededRng, SAVE_SEED } from './rng.js';
import { deriveDailySeed } from './day-cycle.js';
import { WANTED_STATES, clampDt, registerWitnessedCrime } from './wanted.js';

export const SALT_STORE_ROBBERY = 0x524f4253; // 'ROBS'

export const STORE_STATES = Object.freeze({
  IDLE: 'IDLE', THREATENING: 'THREATENING', ROBBING: 'ROBBING', COOLDOWN: 'COOLDOWN',
});

export const ROBBERY_CONFIG = Object.freeze({
  threatDistM: 6.0,
  threatDurationSec: 1.5,
  holdDistM: 8.0,
  robDurationSec: 10.0,
  alarmTriggerSec: 4.0,
  alarmMinWantedLevel: 2,
  storeCooldownSec: 900.0, // 15 min accumulated play time
  diminishingWindowSec: 900.0, // 15 min cross-store window
  diminishingStepPct: 15,
  diminishingFloorPct: 40,
  sameDayRepeatPct: 50,
  minTakeCents: 6000,
  maxTakeCents: 14000,
  toastSec: 3.0,
});

export const STORE_KIOSKS = Object.freeze([
  Object.freeze({
    id: 'store_harbor',
    nameKey: 'storeHarborName',
    x: 6.4, y: 0.12, z: -18.0,
    heading: -Math.PI * 0.5,
    clerkX: 6.95, clerkZ: -18.0, clerkHeading: -Math.PI * 0.5,
    triggerX: 4.65, triggerZ: -18.0,
    colorHex: 0xff6b4a, mapColor: '#ff785a',
  }),
  Object.freeze({
    id: 'store_central',
    nameKey: 'storeCentralName',
    x: 189.2, y: 0.12, z: 178.0,
    heading: Math.PI * 0.5,
    clerkX: 188.65, clerkZ: 178.0, clerkHeading: Math.PI * 0.5,
    triggerX: 190.95, triggerZ: 178.0,
    colorHex: 0xff6b4a, mapColor: '#ff785a',
  }),
  Object.freeze({
    id: 'store_east',
    nameKey: 'storeEastName',
    x: 384.2, y: 0.12, z: 178.0,
    heading: Math.PI * 0.5,
    clerkX: 383.65, clerkZ: 178.0, clerkHeading: Math.PI * 0.5,
    triggerX: 385.95, triggerZ: 178.0,
    colorHex: 0xff6b4a, mapColor: '#ff785a',
  }),
]);

export function generateDailyStoreTakes(baseSeed = SAVE_SEED, dayIndex = 0) {
  const seed = deriveDailySeed(baseSeed, dayIndex, SALT_STORE_ROBBERY);
  const rng = createSeededRng(seed);
  const takes = {};
  const steps = Math.floor((ROBBERY_CONFIG.maxTakeCents - ROBBERY_CONFIG.minTakeCents) / 500);
  for (let i = 0; i < STORE_KIOSKS.length; i++) {
    const s = STORE_KIOSKS[i];
    takes[s.id] = ROBBERY_CONFIG.minTakeCents + rng.int(0, steps) * 500;
  }
  return takes;
}

export function computeStoreRobberyPayout({
  baseTakeCents,
  robbedTodayCount,
  recentCrossStoreCount,
  progressFrac = 1.0,
}) {
  const safeBase = Math.max(0, Math.round(Number.isFinite(baseTakeCents) ? baseTakeCents : 0));
  const repeatPct = robbedTodayCount >= 1 ? ROBBERY_CONFIG.sameDayRepeatPct : 100;
  const recent = Math.max(0, Math.floor(Number.isFinite(recentCrossStoreCount) ? recentCrossStoreCount : 0));
  const crossPct = Math.max(
    ROBBERY_CONFIG.diminishingFloorPct,
    100 - ROBBERY_CONFIG.diminishingStepPct * recent
  );
  const afterRepeat = Math.floor((safeBase * repeatPct) / 100);
  const fullTakeCents = Math.floor((afterRepeat * crossPct) / 100);
  const clampedFrac = Math.max(0, Math.min(1, Number.isFinite(progressFrac) ? progressFrac : 0));
  const payoutCents = Math.floor(fullTakeCents * clampedFrac);
  return {
    baseTakeCents: safeBase,
    repeatPct,
    crossPct,
    fullTakeCents,
    payoutCents,
  };
}

function createStoreSlot(spec, baseTakeCents) {
  return {
    id: spec.id,
    nameKey: spec.nameKey,
    x: spec.x,
    y: spec.y,
    z: spec.z,
    heading: spec.heading,
    clerkX: spec.clerkX,
    clerkZ: spec.clerkZ,
    clerkHeading: spec.clerkHeading,
    status: STORE_STATES.IDLE,
    baseTakeCents,
    threatTimer: 0,
    robTimer: 0,
    alarmTriggered: false,
    cooldownTimer: 0,
    robbedTodayCount: 0,
    clerkDown: false,
    clerkHandsUp: false,
  };
}

export function createStoreRobberyState(baseSeed = SAVE_SEED, dayIndex = 0) {
  const takes = generateDailyStoreTakes(baseSeed, dayIndex);
  const stores = [];
  for (let i = 0; i < STORE_KIOSKS.length; i++) {
    const s = STORE_KIOSKS[i];
    stores.push(createStoreSlot(s, takes[s.id]));
  }
  return {
    baseSeed: baseSeed >>> 0,
    currentDayIndex: dayIndex,
    simTime: 0,
    stores,
    activeStoreId: null,
    robberySimTimes: [],
    robberiesCompleted: 0,
    lastPayoutCents: 0,
    lastResultKind: '',
    toastKind: '',
    toastCents: 0,
    toastTimer: 0,
  };
}

export function getStoreById(state, storeId) {
  if (!state || !state.stores) return null;
  for (let i = 0; i < state.stores.length; i++) {
    if (state.stores[i].id === storeId) return state.stores[i];
  }
  return null;
}

export function syncStoreRobberyDay(state, dayIndex) {
  if (!state || state.currentDayIndex === dayIndex) return false;
  state.currentDayIndex = dayIndex;
  const takes = generateDailyStoreTakes(state.baseSeed, dayIndex);
  for (let i = 0; i < state.stores.length; i++) {
    const st = state.stores[i];
    st.baseTakeCents = takes[st.id];
    st.robbedTodayCount = 0;
  }
  return true;
}

function pruneRecentRobberyTimes(state) {
  const cutoff = state.simTime - ROBBERY_CONFIG.diminishingWindowSec;
  while (state.robberySimTimes.length > 0 && state.robberySimTimes[0] < cutoff) {
    state.robberySimTimes.shift();
  }
  return state.robberySimTimes.length;
}

function raiseAlarmWanted(wanted, store) {
  if (!wanted || wanted.status === WANTED_STATES.BUSTED) return;
  if (wanted.level < ROBBERY_CONFIG.alarmMinWantedLevel) {
    registerWitnessedCrime(wanted, ROBBERY_CONFIG.alarmMinWantedLevel, store.x, store.z);
  } else {
    registerWitnessedCrime(wanted, 1, store.x, store.z);
  }
}

function finishStoreRobbery(state, store, progressFrac, wanted, kind) {
  const recent = pruneRecentRobberyTimes(state);
  const calc = computeStoreRobberyPayout({
    baseTakeCents: store.baseTakeCents,
    robbedTodayCount: store.robbedTodayCount,
    recentCrossStoreCount: recent,
    progressFrac,
  });

  if (wanted && Number.isFinite(wanted.walletCents) && calc.payoutCents > 0) {
    wanted.walletCents = Math.max(0, Math.round(wanted.walletCents) + calc.payoutCents);
  }
  store.robbedTodayCount += 1;
  store.status = STORE_STATES.COOLDOWN;
  store.cooldownTimer = ROBBERY_CONFIG.storeCooldownSec;
  store.threatTimer = 0;
  store.robTimer = 0;
  store.clerkHandsUp = false;
  if (state.activeStoreId === store.id) state.activeStoreId = null;

  state.robberySimTimes.push(state.simTime);
  state.robberiesCompleted += 1;
  state.lastPayoutCents = calc.payoutCents;
  state.lastResultKind = kind;
  state.toastKind = kind;
  state.toastCents = calc.payoutCents;
  state.toastTimer = ROBBERY_CONFIG.toastSec;
  return calc.payoutCents;
}

export function handleClerkShot(state, storeId, wanted) {
  const store = getStoreById(state, storeId);
  if (!store || store.clerkDown) return { hit: false, ragdollTrigger: null };

  store.clerkDown = true;
  store.clerkHandsUp = false;
  store.threatTimer = 0;
  store.robTimer = 0;
  store.alarmTriggered = true;
  store.status = STORE_STATES.COOLDOWN;
  store.cooldownTimer = ROBBERY_CONFIG.storeCooldownSec;
  if (state.activeStoreId === store.id) state.activeStoreId = null;

  if (wanted) {
    registerWitnessedCrime(wanted, 1, store.clerkX, store.clerkZ);
  }
  state.lastPayoutCents = 0;
  state.lastResultKind = 'clerk_shot';
  state.toastKind = 'robbery_clerk_shot';
  state.toastCents = 0;
  state.toastTimer = ROBBERY_CONFIG.toastSec;

  return {
    hit: true,
    payoutCents: 0,
    ragdollTrigger: {
      storeId: store.id,
      x: store.clerkX,
      y: store.y,
      z: store.clerkZ,
      heading: store.clerkHeading,
    },
  };
}

export function stepStoreRobbery(
  state,
  dt,
  player,
  wanted,
  { isAiming = false, hasWeapon = false, missionBlocked = false } = {}
) {
  const stepDt = clampDt(dt);
  if (!state || stepDt === 0) return null;

  state.simTime += stepDt;
  if (state.toastTimer > 0) {
    state.toastTimer = Math.max(0, state.toastTimer - stepDt);
    if (state.toastTimer === 0) state.toastKind = '';
  }

  const playerOnFoot = Boolean(player && player.mode === 'ON_FOOT' && !(player.wastedTimer > 0));
  const playerBusted = Boolean(wanted && wanted.status === WANTED_STATES.BUSTED);
  const canThreaten = playerOnFoot && !missionBlocked && !playerBusted && isAiming && hasWeapon;

  for (let i = 0; i < state.stores.length; i++) {
    const s = state.stores[i];

    if (s.status === STORE_STATES.COOLDOWN) {
      s.cooldownTimer -= stepDt;
      if (s.cooldownTimer <= 0) {
        s.cooldownTimer = 0;
        s.status = STORE_STATES.IDLE;
        s.clerkDown = false;
        s.clerkHandsUp = false;
        s.alarmTriggered = false;
      }
      continue;
    }

    if (missionBlocked || playerBusted) {
      if (s.status === STORE_STATES.THREATENING || s.status === STORE_STATES.ROBBING) {
        s.status = STORE_STATES.IDLE;
        s.threatTimer = 0;
        s.robTimer = 0;
        s.clerkHandsUp = false;
        if (state.activeStoreId === s.id) state.activeStoreId = null;
      }
      continue;
    }

    const dist = player ? Math.hypot(player.x - s.clerkX, player.z - s.clerkZ) : Infinity;

    if (s.status === STORE_STATES.IDLE) {
      if (canThreaten && dist <= ROBBERY_CONFIG.threatDistM && !state.activeStoreId) {
        s.status = STORE_STATES.THREATENING;
        s.threatTimer = stepDt;
        s.clerkHandsUp = true;
        state.activeStoreId = s.id;
      }
      continue;
    }

    if (s.status === STORE_STATES.THREATENING) {
      if (!canThreaten || dist > ROBBERY_CONFIG.threatDistM) {
        s.status = STORE_STATES.IDLE;
        s.threatTimer = 0;
        s.clerkHandsUp = false;
        if (state.activeStoreId === s.id) state.activeStoreId = null;
        continue;
      }
      s.threatTimer += stepDt;
      if (s.threatTimer >= ROBBERY_CONFIG.threatDurationSec) {
        s.status = STORE_STATES.ROBBING;
        s.robTimer = 0;
        s.alarmTriggered = false;
        s.clerkHandsUp = true;
      }
      continue;
    }

    if (s.status === STORE_STATES.ROBBING) {
      if (!playerOnFoot || dist > ROBBERY_CONFIG.holdDistM) {
        const frac = Math.min(1, s.robTimer / ROBBERY_CONFIG.robDurationSec);
        finishStoreRobbery(state, s, frac, wanted, 'partial');
        continue;
      }

      s.robTimer += stepDt;
      if (!s.alarmTriggered && s.robTimer >= ROBBERY_CONFIG.alarmTriggerSec) {
        s.alarmTriggered = true;
        raiseAlarmWanted(wanted, s);
      }
      if (s.robTimer >= ROBBERY_CONFIG.robDurationSec) {
        finishStoreRobbery(state, s, 1.0, wanted, 'complete');
      }
    }
  }

  return state.activeStoreId ? getStoreById(state, state.activeStoreId) : null;
}
