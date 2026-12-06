/**
 * Coordinator for repeatable daily activities (UTC cycle, Street Race,
 * Fish Market Delivery Contracts, Store Robbery).
 * Zero DOM, zero WebGL, zero per-frame allocations.
 */

import { SAVE_SEED } from './rng.js';
import { WANTED_STATES } from './wanted.js';
import { createDayCycleState, evaluateDayAdvance, stepDayCyclePlayTime } from './day-cycle.js';
import {
  RACE_STATES,
  createStreetRaceState,
  syncStreetRaceDay,
  isCarInRaceStartZone,
  canStartStreetRace,
  tryStartStreetRace,
  stepStreetRace,
} from './street-race.js';
import {
  CONTRACT_STATES,
  CONTRACTS_CONFIG,
  createContractsState,
  syncContractsDay,
  canAcceptContract,
  acceptDailyContract,
  stepDeliveryContracts,
  generateDailyContracts,
} from './delivery-contracts.js';
import {
  STORE_STATES,
  STORE_KIOSKS,
  createStoreRobberyState,
  syncStoreRobberyDay,
  stepStoreRobbery,
  handleClerkShot,
} from './store-robbery.js';
import { deactivateRaceRivals } from './race-ai.js';
import { spawnShotRagdoll } from './ragdoll-triggers.js';

export function createActivitiesLoopController({
  baseSeed = SAVE_SEED,
  initialPlayTimeMs = 0,
  getEpochMs = () => Date.now(),
} = {}) {
  const dayCycle = createDayCycleState({
    baseSeed,
    epochMs: getEpochMs(),
    playTimeMs: initialPlayTimeMs,
  });
  const streetRace = createStreetRaceState(baseSeed, dayCycle.maxAcceptedDay);
  const contracts = createContractsState(baseSeed, dayCycle.maxAcceptedDay);
  const storeRobbery = createStoreRobberyState(baseSeed, dayCycle.maxAcceptedDay);

  const clerkTargets = STORE_KIOSKS.map((s, idx) => ({
    id: idx,
    storeId: s.id,
    x: s.clerkX,
    y: s.y,
    z: s.clerkZ,
    heading: s.clerkHeading,
    active: true,
    state: 'IDLE',
    variant: idx,
    ragdollActive: false,
  }));

  const _vehiclesBuf = [null, null, null];
  const _framePacket = { streetRace, contracts, storeRobbery, missionBlocked: false };
  const _activityState = { streetRace, contracts, storeRobbery };

  function syncClerks() {
    for (let i = 0; i < storeRobbery.stores.length && i < clerkTargets.length; i++) {
      const st = storeRobbery.stores[i];
      const ct = clerkTargets[i];
      ct.active = !st.clerkDown;
      ct.state = st.clerkDown ? 'DOWNED' : 'IDLE';
      if (!st.clerkDown) ct.ragdollActive = false;
    }
  }

  function applyCurrentDay(dayIdx) {
    syncStreetRaceDay(streetRace, dayIdx);
    syncContractsDay(contracts, dayIdx);
    syncStoreRobberyDay(storeRobbery, dayIdx);
  }

  function syncDay(rawDtMs) {
    stepDayCyclePlayTime(dayCycle, rawDtMs);
    const adv = evaluateDayAdvance(dayCycle, getEpochMs());
    applyCurrentDay(adv.dayIndex);
    return adv;
  }

  function isNearContractBoard(player) {
    if (!player || player.mode !== 'ON_FOOT') return false;
    return Math.hypot(player.x - CONTRACTS_CONFIG.boardX, player.z - CONTRACTS_CONFIG.boardZ) <= CONTRACTS_CONFIG.boardRadius;
  }

  function isRaceActive() {
    return streetRace.status === RACE_STATES.COUNTDOWN || streetRace.status === RACE_STATES.RACING;
  }

  function step(dt, { player, activeCar, wanted, combat, crimes, mission, delivery }) {
    const missionBlocked = Boolean(mission && mission.status !== 'IDLE');
    const deliveryBlocked = Boolean(delivery && delivery.status !== 'IDLE');
    const carBumped = Boolean(
      activeCar?.colliding ||
      crimes?.impactEvents?.rammedTraffic ||
      crimes?.impactEvents?.crashedPolice
    );

    stepStreetRace(streetRace, dt, player, activeCar, wanted, {
      missionBlocked: missionBlocked || deliveryBlocked,
      playerWasted: Boolean(combat?.wasted),
    });
    stepDeliveryContracts(contracts, dt, player, activeCar, wanted, {
      missionBlocked: missionBlocked || deliveryBlocked,
      carBumped,
    });
    stepStoreRobbery(storeRobbery, dt, player, wanted, {
      isAiming: Boolean(combat?.aiming),
      hasWeapon: true,
      missionBlocked,
    });
    syncClerks();
  }

  function handleClerkShotHit(hit, ray, fired, { wanted, ragdollPool, world, qualityTier }) {
    if (!hit || hit.hitType !== 'clerk' || !hit.target) return false;
    const res = handleClerkShot(storeRobbery, hit.target.storeId, wanted);
    if (!res.hit) return false;
    syncClerks();
    if (ragdollPool) {
      spawnShotRagdoll({
        ragdollPool,
        world,
        kind: 'clerk',
        target: hit.target,
        hitZone: hit.zone,
        weaponId: fired.weaponId,
        rayDx: ray.dx,
        rayDy: ray.dy,
        rayDz: ray.dz,
        qualityTier,
      });
    }
    return true;
  }

  function getVehiclesForCollision(extraCar) {
    _vehiclesBuf[0] = extraCar || null;
    _vehiclesBuf[1] = streetRace.rivals[0]?.active ? streetRace.rivals[0] : null;
    _vehiclesBuf[2] = streetRace.rivals[1]?.active ? streetRace.rivals[1] : null;
    if (!_vehiclesBuf[0] && !_vehiclesBuf[1] && !_vehiclesBuf[2]) return null;
    return _vehiclesBuf;
  }

  function resolveContext({ player, activeCar, wanted, delivery, mission }) {
    const missionBlocked = Boolean(mission && mission.status !== 'IDLE');
    const deliveryBlocked = Boolean(delivery && delivery.status !== 'IDLE');
    if (isNearContractBoard(player)) {
      if (missionBlocked) return { kind: 'contracts', labelKey: 'contractsBtn', inactive: true, reasonKey: 'locationBlockedMission' };
      if (deliveryBlocked) return { kind: 'contracts', labelKey: 'contractsBtn', inactive: true, reasonKey: 'locationBlockedDelivery' };
      if (isRaceActive()) return { kind: 'contracts', labelKey: 'contractsBtn', inactive: true, reasonKey: 'contractBlockedRace' };
      if (contracts.status !== CONTRACT_STATES.IDLE) return { kind: 'contracts', labelKey: 'contractsBtn', inactive: true, reasonKey: 'contractAlreadyActive' };
      if (wanted && wanted.status !== WANTED_STATES.CLEAN && wanted.status !== WANTED_STATES.ESCAPED) {
        return { kind: 'contracts', labelKey: 'contractsBtn', inactive: true, reasonKey: 'locationBlockedWanted' };
      }
      return { kind: 'contracts', labelKey: 'contractsBtn', inactive: false, reasonKey: '' };
    }

    if (
      player?.mode === 'DRIVING' &&
      isCarInRaceStartZone(streetRace, activeCar) &&
      streetRace.status === RACE_STATES.IDLE &&
      contracts.status === CONTRACT_STATES.IDLE
    ) {
      const check = canStartStreetRace(streetRace, player, activeCar, wanted, { missionBlocked, deliveryBlocked });
      const freeReplay = streetRace.dailyPaidClearDay === streetRace.currentDayIndex;
      return {
        kind: 'race',
        labelKey: freeReplay ? 'racePromptFree' : 'racePromptPaid',
        inactive: !check.ok,
        reasonKey: check.reasonKey,
      };
    }
    return null;
  }

  function executeContext({ player, activeCar, wanted, delivery, mission, contractsUI, onToast, refreshHudMode, inputs }) {
    const ctx = resolveContext({ player, activeCar, wanted, delivery, mission });
    if (!ctx) return null;
    if (ctx.kind === 'contracts') {
      if (ctx.inactive) {
        onToast(ctx.reasonKey);
        refreshHudMode(true);
        return false;
      }
      inputs.clear();
      contractsUI?.open();
      return true;
    }
    if (ctx.kind === 'race') {
      const missionBlocked = Boolean(mission && mission.status !== 'IDLE');
      const deliveryBlocked = Boolean(delivery && delivery.status !== 'IDLE');
      const res = tryStartStreetRace(streetRace, player, activeCar, wanted, { missionBlocked, deliveryBlocked });
      if (!res.ok) {
        onToast(res.reasonKey);
        refreshHudMode(true);
        return false;
      }
      inputs.clear();
      refreshHudMode(true);
      return true;
    }
    return null;
  }

  function acceptContract(contractId, player, wanted, delivery, mission) {
    return acceptDailyContract(contracts, contractId, player, wanted, {
      missionBlocked: Boolean(mission && mission.status !== 'IDLE'),
      deliveryBlocked: Boolean(delivery && delivery.status !== 'IDLE'),
      raceBlocked: isRaceActive(),
    });
  }

  function resetAll(keepProgress) {
    if (!keepProgress) {
      const freshDay = createDayCycleState({ baseSeed, epochMs: getEpochMs(), playTimeMs: 0 });
      Object.assign(dayCycle, freshDay);
      Object.assign(streetRace, createStreetRaceState(baseSeed, dayCycle.maxAcceptedDay));
      Object.assign(contracts, createContractsState(baseSeed, dayCycle.maxAcceptedDay));
      Object.assign(storeRobbery, createStoreRobberyState(baseSeed, dayCycle.maxAcceptedDay));
    } else {
      streetRace.status = RACE_STATES.IDLE;
      streetRace.countdownTimer = 0; streetRace.countdownDisplay = 0; streetRace.goBannerTimer = 0;
      streetRace.elapsedMs = 0; streetRace.offRouteTimer = 0; streetRace.offRouteActive = false;
      streetRace.stuckTimer = 0; streetRace.exitCarTimer = 0; streetRace.outcomeHoldTimer = 0;
      streetRace.cooldownTimer = 0; streetRace.toastKind = ''; streetRace.toastTimer = 0;
      deactivateRaceRivals(streetRace.rivals);

      contracts.status = CONTRACT_STATES.IDLE;
      contracts.activeContract = null; contracts.stopIndex = 0; contracts.timeLeftSec = 0;
      contracts.bumps = 0; contracts.bumpCooldownTimer = 0; contracts.needsCar = false;
      contracts.remainingMeters = 0; contracts.outcomeHoldTimer = 0;
      contracts.toastKind = ''; contracts.toastTimer = 0;
      contracts.dailyContracts = generateDailyContracts(contracts.baseSeed, contracts.currentDayIndex);

      storeRobbery.activeStoreId = null;
      storeRobbery.toastKind = ''; storeRobbery.toastTimer = 0;
      for (let i = 0; i < storeRobbery.stores.length; i++) {
        const s = storeRobbery.stores[i];
        s.threatTimer = 0; s.robTimer = 0; s.clerkHandsUp = false;
        if (s.status === STORE_STATES.THREATENING || s.status === STORE_STATES.ROBBING) {
          s.status = STORE_STATES.IDLE;
        }
      }
    }
    syncClerks();
  }

  return {
    dayCycle, streetRace, contracts, storeRobbery,
    syncDay, step, handleClerkShotHit,
    getClerks: () => clerkTargets,
    getVehiclesForCollision,
    isRaceCountdown: () => streetRace.status === RACE_STATES.COUNTDOWN,
    isRaceActive,
    canAcceptContract: (id, wanted, delivery, mission) => canAcceptContract(contracts, id, wanted, {
      missionBlocked: Boolean(mission && mission.status !== 'IDLE'),
      deliveryBlocked: Boolean(delivery && delivery.status !== 'IDLE'),
      raceBlocked: isRaceActive(),
    }),
    acceptContract, resolveContext, executeContext, resetAll,
    getActivityState: () => _activityState,
    getSaveTargets: () => ({ dayCycle, streetRace, contracts, storeRobbery }),
    getFramePacket(mission) {
      _framePacket.missionBlocked = Boolean(mission && mission.status !== 'IDLE');
      return _framePacket;
    },
  };
}
