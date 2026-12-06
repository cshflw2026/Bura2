/**
 * Pure v7 save-schema activities block: defaults, v1..v6->v7 migration,
 * strict import/anti-tamper validation, snapshot extraction, and restoration.
 * Zero DOM, zero WebGL, zero device-clock reads.
 */

import { RACE_STATES, generateDailyRaceRoute, syncStreetRaceDay } from './street-race.js';
import { CONTRACTS_CONFIG, CONTRACT_STATES, generateDailyContracts, syncContractsDay } from './delivery-contracts.js';
import { STORE_KIOSKS, STORE_STATES, ROBBERY_CONFIG, generateDailyStoreTakes, syncStoreRobberyDay } from './store-robbery.js';

function isPlain(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function validateAges(arr, maxWindowSec) {
  if (!Array.isArray(arr) || arr.length > 64) return null;
  const out = [];
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > maxWindowSec) return null;
    out.push(Number(v.toFixed(3)));
  }
  out.sort((a, b) => b - a);
  return out;
}

export function createDefaultActivitiesSave() {
  const stores = {};
  for (let i = 0; i < STORE_KIOSKS.length; i++) {
    stores[STORE_KIOSKS[i].id] = { cooldownTimer: 0, robbedTodayCount: 0 };
  }
  return {
    dayCycle: { maxAcceptedDay: 0, lastDayChangePlayTimeMs: 0 },
    streetRace: { dailyPaidClearDay: -1, bestTimeMs: 0, racesCompleted: 0, racesWon: 0 },
    contracts: { completedDayIndex: 0, completedContractIds: [], completedSimAgesSec: [] },
    storeRobbery: { currentDayIndex: 0, stores, recentRobberyAgesSec: [], robberiesCompleted: 0 },
  };
}

export function validateActivitiesBlockStrict(rawAct, version, playTimeMs) {
  if (version < 7 && rawAct === undefined) {
    return { ok: true, data: createDefaultActivitiesSave() };
  }
  if (!isPlain(rawAct)) {
    return { ok: false, errorCode: 'invalid_type', detail: 'activities must be an object' };
  }
  const dc = rawAct.dayCycle;
  const sr = rawAct.streetRace;
  const ct = rawAct.contracts;
  const rb = rawAct.storeRobbery;
  if (!isPlain(dc) || !isPlain(sr) || !isPlain(ct) || !isPlain(rb)) {
    return { ok: false, errorCode: 'invalid_type', detail: 'activities sub-blocks must be objects' };
  }

  if (!Number.isInteger(dc.maxAcceptedDay) || dc.maxAcceptedDay < 0) {
    return { ok: false, errorCode: 'invalid_time', detail: 'activities.dayCycle.maxAcceptedDay invalid' };
  }
  if (typeof dc.lastDayChangePlayTimeMs !== 'number' || !Number.isFinite(dc.lastDayChangePlayTimeMs) || dc.lastDayChangePlayTimeMs < 0 || dc.lastDayChangePlayTimeMs > playTimeMs) {
    return { ok: false, errorCode: 'invalid_time', detail: 'activities.dayCycle.lastDayChangePlayTimeMs invalid' };
  }

  if (!Number.isInteger(sr.dailyPaidClearDay) || sr.dailyPaidClearDay < -1) {
    return { ok: false, errorCode: 'invalid_counters', detail: 'activities.streetRace.dailyPaidClearDay invalid' };
  }
  if (!Number.isInteger(sr.bestTimeMs) || sr.bestTimeMs < 0 || !Number.isInteger(sr.racesCompleted) || sr.racesCompleted < 0 || !Number.isInteger(sr.racesWon) || sr.racesWon < 0 || sr.racesWon > sr.racesCompleted) {
    return { ok: false, errorCode: 'invalid_counters', detail: 'activities.streetRace counters invalid' };
  }

  if (!Number.isInteger(ct.completedDayIndex) || ct.completedDayIndex < 0) {
    return { ok: false, errorCode: 'invalid_counters', detail: 'activities.contracts.completedDayIndex invalid' };
  }
  if (!Array.isArray(ct.completedContractIds) || ct.completedContractIds.length > 3) {
    return { ok: false, errorCode: 'invalid_type', detail: 'activities.contracts.completedContractIds invalid' };
  }
  const seenC = new Set();
  const cIds = [];
  const expectedPrefix = `d${ct.completedDayIndex}_c`;
  for (let i = 0; i < ct.completedContractIds.length; i++) {
    const id = ct.completedContractIds[i];
    if (typeof id !== 'string' || !/^d\d+_c[0-2]$/.test(id) || !id.startsWith(expectedPrefix) || seenC.has(id)) {
      return { ok: false, errorCode: 'invalid_type', detail: `Invalid contract id: ${id}` };
    }
    seenC.add(id);
    cIds.push(id);
  }
  const cAges = validateAges(ct.completedSimAgesSec, CONTRACTS_CONFIG.diminishingWindowSec);
  if (!cAges) {
    return { ok: false, errorCode: 'invalid_time', detail: 'activities.contracts.completedSimAgesSec invalid' };
  }

  if (!Number.isInteger(rb.currentDayIndex) || rb.currentDayIndex < 0) {
    return { ok: false, errorCode: 'invalid_counters', detail: 'activities.storeRobbery.currentDayIndex invalid' };
  }
  if (!Number.isInteger(rb.robberiesCompleted) || rb.robberiesCompleted < 0) {
    return { ok: false, errorCode: 'invalid_counters', detail: 'activities.storeRobbery.robberiesCompleted invalid' };
  }
  if (!isPlain(rb.stores)) {
    return { ok: false, errorCode: 'invalid_type', detail: 'activities.storeRobbery.stores must be an object' };
  }
  const kioskIds = STORE_KIOSKS.map((k) => k.id);
  const storeKeys = Object.keys(rb.stores);
  if (storeKeys.length !== kioskIds.length) {
    return { ok: false, errorCode: 'invalid_type', detail: 'activities.storeRobbery.stores key count mismatch' };
  }
  const storesOut = {};
  for (let i = 0; i < kioskIds.length; i++) {
    const id = kioskIds[i];
    const st = rb.stores[id];
    if (!isPlain(st) || typeof st.cooldownTimer !== 'number' || !Number.isFinite(st.cooldownTimer) || st.cooldownTimer < 0 || st.cooldownTimer > ROBBERY_CONFIG.storeCooldownSec || !Number.isInteger(st.robbedTodayCount) || st.robbedTodayCount < 0) {
      return { ok: false, errorCode: 'invalid_counters', detail: `Invalid store entry for ${id}` };
    }
    storesOut[id] = {
      cooldownTimer: Number(st.cooldownTimer.toFixed(3)),
      robbedTodayCount: st.robbedTodayCount,
    };
  }
  const rAges = validateAges(rb.recentRobberyAgesSec, ROBBERY_CONFIG.diminishingWindowSec);
  if (!rAges) {
    return { ok: false, errorCode: 'invalid_time', detail: 'activities.storeRobbery.recentRobberyAgesSec invalid' };
  }

  return {
    ok: true,
    data: {
      dayCycle: {
        maxAcceptedDay: dc.maxAcceptedDay,
        lastDayChangePlayTimeMs: Math.round(dc.lastDayChangePlayTimeMs),
      },
      streetRace: {
        dailyPaidClearDay: sr.dailyPaidClearDay,
        bestTimeMs: sr.bestTimeMs,
        racesCompleted: sr.racesCompleted,
        racesWon: sr.racesWon,
      },
      contracts: {
        completedDayIndex: ct.completedDayIndex,
        completedContractIds: cIds,
        completedSimAgesSec: cAges,
      },
      storeRobbery: {
        currentDayIndex: rb.currentDayIndex,
        stores: storesOut,
        recentRobberyAgesSec: rAges,
        robberiesCompleted: rb.robberiesCompleted,
      },
    },
  };
}

export function extractActivitiesSave({ dayCycle = null, streetRace = null, contracts = null, storeRobbery = null } = {}, playTimeMs = 0) {
  const out = createDefaultActivitiesSave();
  if (dayCycle) {
    out.dayCycle.maxAcceptedDay = Math.max(0, Math.floor(dayCycle.maxAcceptedDay || 0));
    out.dayCycle.lastDayChangePlayTimeMs = Math.max(0, Math.min(Math.round(playTimeMs), Math.round(dayCycle.lastDayChangePlayTimeMs || 0)));
  }
  if (streetRace) {
    out.streetRace.dailyPaidClearDay = Number.isInteger(streetRace.dailyPaidClearDay) ? streetRace.dailyPaidClearDay : -1;
    out.streetRace.bestTimeMs = Math.max(0, Math.round(streetRace.bestTimeMs || 0));
    out.streetRace.racesCompleted = Math.max(0, Math.floor(streetRace.racesCompleted || 0));
    out.streetRace.racesWon = Math.min(out.streetRace.racesCompleted, Math.max(0, Math.floor(streetRace.racesWon || 0)));
  }
  if (contracts) {
    out.contracts.completedDayIndex = Math.max(0, Math.floor(contracts.completedDayIndex || 0));
    out.contracts.completedContractIds = Array.isArray(contracts.completedContractIds)
      ? contracts.completedContractIds.filter((id) => typeof id === 'string').slice(0, 3)
      : [];
    const nowC = Number.isFinite(contracts.simTime) ? contracts.simTime : playTimeMs * 0.001;
    const agesC = [];
    for (let i = 0; i < (contracts.completedSimTimes || []).length; i++) {
      const age = nowC - contracts.completedSimTimes[i];
      if (Number.isFinite(age) && age >= 0 && age <= CONTRACTS_CONFIG.diminishingWindowSec) {
        agesC.push(Number(age.toFixed(3)));
      }
    }
    agesC.sort((a, b) => b - a);
    out.contracts.completedSimAgesSec = agesC.slice(0, 64);
  }
  if (storeRobbery) {
    out.storeRobbery.currentDayIndex = Math.max(0, Math.floor(storeRobbery.currentDayIndex || 0));
    out.storeRobbery.robberiesCompleted = Math.max(0, Math.floor(storeRobbery.robberiesCompleted || 0));
    for (let i = 0; i < (storeRobbery.stores || []).length; i++) {
      const st = storeRobbery.stores[i];
      if (!out.storeRobbery.stores[st.id]) continue;
      out.storeRobbery.stores[st.id] = {
        cooldownTimer: Number(Math.max(0, Math.min(ROBBERY_CONFIG.storeCooldownSec, st.cooldownTimer || 0)).toFixed(3)),
        robbedTodayCount: Math.max(0, Math.floor(st.robbedTodayCount || 0)),
      };
    }
    const nowR = Number.isFinite(storeRobbery.simTime) ? storeRobbery.simTime : playTimeMs * 0.001;
    const agesR = [];
    for (let i = 0; i < (storeRobbery.robberySimTimes || []).length; i++) {
      const age = nowR - storeRobbery.robberySimTimes[i];
      if (Number.isFinite(age) && age >= 0 && age <= ROBBERY_CONFIG.diminishingWindowSec) {
        agesR.push(Number(age.toFixed(3)));
      }
    }
    agesR.sort((a, b) => b - a);
    out.storeRobbery.recentRobberyAgesSec = agesR.slice(0, 64);
  }
  return out;
}

export function applyActivitiesSave(actSave, targets, playTimeMs = 0) {
  if (!actSave || !targets) return;
  const simSec = Math.max(0, (Number.isFinite(playTimeMs) ? playTimeMs : 0) * 0.001);
  const { dayCycle, streetRace, contracts, storeRobbery } = targets;
  if (dayCycle && actSave.dayCycle) {
    dayCycle.playTimeMs = Math.max(0, Math.round(playTimeMs));
    dayCycle.maxAcceptedDay = actSave.dayCycle.maxAcceptedDay;
    dayCycle.lastDayChangePlayTimeMs = Math.min(dayCycle.playTimeMs, actSave.dayCycle.lastDayChangePlayTimeMs);
  }
  if (streetRace && actSave.streetRace) {
    streetRace.dailyPaidClearDay = actSave.streetRace.dailyPaidClearDay;
    streetRace.bestTimeMs = actSave.streetRace.bestTimeMs;
    streetRace.racesCompleted = actSave.streetRace.racesCompleted;
    streetRace.racesWon = actSave.streetRace.racesWon;
    streetRace.status = RACE_STATES.IDLE;
    const dayIdx = dayCycle ? dayCycle.maxAcceptedDay : streetRace.currentDayIndex;
    streetRace.currentDayIndex = dayIdx;
    streetRace.route = generateDailyRaceRoute(streetRace.baseSeed, dayIdx);
  }
  if (contracts && actSave.contracts) {
    contracts.simTime = simSec;
    contracts.completedDayIndex = actSave.contracts.completedDayIndex;
    contracts.completedContractIds = [...actSave.contracts.completedContractIds];
    const times = [];
    for (let i = 0; i < actSave.contracts.completedSimAgesSec.length; i++) {
      times.push(simSec - actSave.contracts.completedSimAgesSec[i]);
    }
    times.sort((a, b) => a - b);
    contracts.completedSimTimes = times;
    contracts.status = CONTRACT_STATES.IDLE;
    contracts.activeContract = null;
    const dayIdx = dayCycle ? dayCycle.maxAcceptedDay : contracts.currentDayIndex;
    contracts.currentDayIndex = -1;
    syncContractsDay(contracts, dayIdx);
    contracts.dailyContracts = generateDailyContracts(contracts.baseSeed, dayIdx);
  }
  if (storeRobbery && actSave.storeRobbery) {
    storeRobbery.simTime = simSec;
    storeRobbery.robberiesCompleted = actSave.storeRobbery.robberiesCompleted;
    storeRobbery.currentDayIndex = actSave.storeRobbery.currentDayIndex;
    const rTimes = [];
    for (let i = 0; i < actSave.storeRobbery.recentRobberyAgesSec.length; i++) {
      rTimes.push(simSec - actSave.storeRobbery.recentRobberyAgesSec[i]);
    }
    rTimes.sort((a, b) => a - b);
    storeRobbery.robberySimTimes = rTimes;
    const takes = generateDailyStoreTakes(storeRobbery.baseSeed, storeRobbery.currentDayIndex);
    for (let i = 0; i < storeRobbery.stores.length; i++) {
      const st = storeRobbery.stores[i];
      const savedSt = actSave.storeRobbery.stores[st.id];
      st.baseTakeCents = takes[st.id];
      st.robbedTodayCount = savedSt ? savedSt.robbedTodayCount : 0;
      st.cooldownTimer = savedSt ? savedSt.cooldownTimer : 0;
      st.status = st.cooldownTimer > 0 ? STORE_STATES.COOLDOWN : STORE_STATES.IDLE;
      st.clerkDown = false;
      st.clerkHandsUp = false;
      st.alarmTriggered = false;
    }
    if (dayCycle && dayCycle.maxAcceptedDay !== storeRobbery.currentDayIndex) {
      syncStoreRobberyDay(storeRobbery, dayCycle.maxAcceptedDay);
    }
  }
}
