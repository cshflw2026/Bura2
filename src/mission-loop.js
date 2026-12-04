/**
 * Story Mission Gameplay Coordinator (Missions 1 & 2, cutscenes, subtitles, patrol, hostiles, vehicle).
 * Zero DOM dependencies (uses callback hooks and pure state modules).
 */

import { t } from './i18n.js';
import { PLAYER_MODES, resetPlayerState } from './player.js';
import { DELIVERY_STATES, resetDeliveryToIdle } from './delivery.js';
import { WANTED_STATES } from './wanted.js';
import {
  MISSION_STATES,
  STEP_TYPES,
  FAIL_REASONS,
  getCurrentMissionStep,
  offerMission,
  declineMission,
  acceptMission,
  failMission,
  startMissionRetry,
  abandonMission,
  acknowledgeMissionComplete,
  resolveSpeakLineAt,
  stepMissionSimulation,
} from './missions.js';
import { MISSION_GIVER, CUTSCENE_DEFINITIONS, SPEAKER_STYLES } from './mission-definitions.js';
import {
  CUTSCENE_STATES,
  createCutsceneRuntime,
  startCutscene,
  skipCutscene,
  resetCutsceneToIdle,
  stepCutscene,
} from './cutscenes.js';
import {
  createSubtitleState,
  clearSubtitles,
  showImmediateSubtitle,
  stepSubtitles,
} from './subtitles.js';
import {
  createMissionActorsState,
  resetMissionActors,
  spawnMissionHostiles,
  countRemainingHostiles,
  setupMissionVehicle,
  resetMissionVehicle,
  separatePlayerFromMissionCast,
  stepHostileShootback,
} from './mission-actors.js';
import {
  pickNextMissionDef,
  isNearMissionGiver,
  pickNearestEnterableCar,
  applyCutsceneCastPose,
  restoreGameplayCamera,
  applyRetryCheckpointState,
  resolveMissionTargetPoint,
} from './mission-helpers.js';

export { pickNextMissionDef, isNearMissionGiver, pickNearestEnterableCar };

export function createMissionLoopController({
  mission,
  missionCar,
  missionActors = createMissionActorsState(),
  cutscene = createCutsceneRuntime(),
  subtitles = createSubtitleState(),
  player, car, police, wanted, combat, delivery, world, camState, traffic, unstuck,
  ragdollPool, inputs, lawHud, combatHud, missionHud, cutsceneOverlay, crimes = null,
  getLang, isReducedMotion = () => false, onPersist, onModalChange, refreshHudMode,
}) {
  let activeStepEntered = -1;
  let cutsceneCompletedStep = -1;
  let wantedArmedForStep = -1;
  let hostilesSpawnedForStep = -1;
  let lastSpeakLineIdx = -1;
  let replayCursor = 0;
  let blockedDeclineWait = false;

  const isCutscenePlaying = () => cutscene.status === CUTSCENE_STATES.PLAYING;
  const getActiveDriveCar = () => (player.activeCarKind === 'mission' && missionCar.active ? missionCar : car);
  const getOtherParkedCar = () => (getActiveDriveCar() === missionCar ? car : (missionCar.active ? missionCar : null));

  function clearStepGuards() {
    activeStepEntered = -1;
    cutsceneCompletedStep = -1;
    wantedArmedForStep = -1;
    hostilesSpawnedForStep = -1;
    lastSpeakLineIdx = -1;
  }

  function clearPatrolAndMissionEntities() {
    resetMissionVehicle(missionCar);
    resetMissionActors(missionActors);
    if (police?.ambientPatrol) police.ambientPatrol.active = false;
    clearSubtitles(subtitles);
    resetCutsceneToIdle(cutscene);
    if (player.activeCarKind === 'mission') {
      player.activeCarKind = 'player';
      if (player.mode !== PLAYER_MODES.ON_FOOT) resetPlayerState(player);
    }
    clearStepGuards();
  }

  function syncStepEntry(step, stepIdx) {
    if (!step || activeStepEntered === stepIdx) return;
    activeStepEntered = stepIdx;
    lastSpeakLineIdx = -1;

    if (step.type === STEP_TYPES.CUTSCENE) {
      const cutDef = CUTSCENE_DEFINITIONS[step.cutsceneId];
      if (cutDef) {
        if (step.cutsceneId === 'm2_confrontation' && missionCar.active && step.checkpoint?.vehicle) {
          setupMissionVehicle(missionCar, step.checkpoint.vehicle);
        }
        if ((step.cutsceneId === 'm1_outro' || step.cutsceneId === 'm2_outro') && missionCar.active) {
          missionCar.speed = 0;
          missionCar.braking = false;
        }
        applyCutsceneCastPose({ def: cutDef, player, missionActors });
        startCutscene(cutscene, cutDef, { reducedMotion: isReducedMotion() });
        inputs?.clear();
        onModalChange?.();
      } else {
        cutsceneCompletedStep = stepIdx;
      }
      return;
    }

    if (step.type === STEP_TYPES.ELIMINATE && Array.isArray(step.enemies)) {
      missionActors.cast.owner.active = false;
      if (crimes) crimes.hostileWantedGranted = false;
      spawnMissionHostiles(missionActors, step.enemies);
      hostilesSpawnedForStep = stepIdx;
    } else if (step.type === STEP_TYPES.LOSE_WANTED && wantedArmedForStep !== stepIdx) {
      wantedArmedForStep = stepIdx;
      wanted.status = WANTED_STATES.WANTED;
      wanted.level = Math.min(2, Math.max(wanted.level || 0, step.triggerWantedLevel || 2));
      if (wanted.level > wanted.peakLevel) wanted.peakLevel = wanted.level;
      const inCar = player.mode === PLAYER_MODES.DRIVING && missionCar.active;
      wanted.lastKnownX = inCar ? missionCar.x : player.x;
      wanted.lastKnownZ = inCar ? missionCar.z : player.z;
      wanted.unseenTimer = 0;
      wanted.searchTimer = 0;
      wanted.outcomeTimer = 0;
    }
  }

  function startSelectedMission(def) {
    if (!def || !acceptMission(mission)) return false;
    clearStepGuards();
    if (crimes) crimes.hostileWantedGranted = false;
    if (delivery.status !== DELIVERY_STATES.IDLE) resetDeliveryToIdle(delivery, false);
    if (def.initialCheckpoint?.vehicle) setupMissionVehicle(missionCar, def.initialCheckpoint.vehicle);
    if (def.id === 'mission_1') {
      missionActors.crate.visible = true;
      missionActors.cast.owner.active = false;
      const pat = def.patrolCruiser;
      if (pat && police?.cruisers?.[0]) {
        const u = police.cruisers[0];
        u.active = true; u.x = pat.x; u.y = 0; u.z = pat.z; u.heading = pat.heading || 0; u.speed = 9.0;
        police.ambientPatrol.active = true;
        police.ambientPatrol.routeNodes = pat.routeNodes;
        police.ambientPatrol.nodeIdx = 1;
      }
    } else if (def.id === 'mission_2') {
      missionActors.crate.visible = false;
      missionActors.cast.owner.active = true;
      Object.assign(missionActors.cast.owner, def.cafeOwner);
    }
    refreshHudMode?.(true);
    onModalChange?.();
    return true;
  }

  const _carWarnTarget = { x: 0, z: 0, kind: 'car' };
  const resolveTargetPoint = () => {
    if (mission.status === MISSION_STATES.ACTIVE && mission.vehicleAbandonWarning && missionCar.active) {
      _carWarnTarget.x = missionCar.x;
      _carWarnTarget.z = missionCar.z;
      return _carWarnTarget;
    }
    return resolveMissionTargetPoint(mission, missionCar, missionActors);
  };

  function syncHudNow() {
    const lang = getLang();
    const driveCar = getActiveDriveCar();
    const refPos = player.mode === PLAYER_MODES.DRIVING ? driveCar : player;
    missionHud?.sync({
      mission, target: resolveTargetPoint(), refPos, camState, lang,
      cutsceneActive: isCutscenePlaying(), dt: 0, force: true,
    });
    onModalChange?.();
  }

  function offerFromGiver() {
    if (mission.status !== MISSION_STATES.IDLE) return false;
    if (wanted.status !== WANTED_STATES.CLEAN) return 'blocked_wanted';
    if (delivery.status !== DELIVERY_STATES.IDLE) return 'blocked_delivery';
    const ok = offerMission(mission, pickNextMissionDef(mission, replayCursor));
    if (ok) {
      inputs?.clear();
      syncHudNow();
      refreshHudMode?.(true);
    }
    return ok;
  }

  function acceptOffered() {
    const ok = startSelectedMission(mission.missionDef);
    syncHudNow();
    return ok;
  }

  function declineOffered() {
    declineMission(mission);
    blockedDeclineWait = true;
    syncHudNow();
    refreshHudMode?.(true);
  }

  function retryFailed() {
    const res = startMissionRetry(mission);
    if (res.ok) {
      clearSubtitles(subtitles);
      resetCutsceneToIdle(cutscene);
      clearStepGuards();
      applyRetryCheckpointState({
        cp: res.checkpoint, mission, missionCar, missionActors, player, police, wanted, combat,
        world, combatHud, lawHud, unstuck, ragdollPool, camState, traffic, inputs,
        activeCar: getActiveDriveCar,
      });
    }
    syncHudNow();
    refreshHudMode?.(true);
  }

  function abandonCurrent() {
    abandonMission(mission);
    clearPatrolAndMissionEntities();
    syncHudNow();
    refreshHudMode?.(true);
  }

  function skipActiveCutscene() {
    if (!isCutscenePlaying()) return false;
    const ok = skipCutscene(cutscene);
    if (ok) {
      cutsceneCompletedStep = mission.stepIndex;
      resetCutsceneToIdle(cutscene);
      restoreGameplayCamera({ player, activeCar: getActiveDriveCar(), camState, world, traffic, inputs });
      onModalChange?.();
    }
    return ok;
  }

  function notifyLawOutcome(outcome) {
    if (!outcome || mission.status !== MISSION_STATES.ACTIVE) return false;
    failMission(mission, outcome === 'busted' ? FAIL_REASONS.BUSTED : FAIL_REASONS.WASTED);
    clearSubtitles(subtitles);
    resetCutsceneToIdle(cutscene);
    inputs?.clear();
    syncHudNow();
    refreshHudMode?.(true);
    return true;
  }

  function step(dt, modalOpen) {
    if (!isNearMissionGiver(player, mission)) blockedDeclineWait = false;
    if (modalOpen) return;

    const lang = getLang();
    if (mission.status === MISSION_STATES.ACTIVE) {
      const cur = getCurrentMissionStep(mission);
      syncStepEntry(cur, mission.stepIndex);

      if (cur && cur.type === STEP_TYPES.CUTSCENE && isCutscenePlaying()) {
        const cState = stepCutscene(cutscene, dt);
        camState.posX = cutscene.camera.x; camState.posY = cutscene.camera.y; camState.posZ = cutscene.camera.z;
        camState.lookX = cutscene.camera.lookX; camState.lookY = cutscene.camera.lookY; camState.lookZ = cutscene.camera.lookZ;
        camState.fov = cutscene.camera.fov;
        if (cState === CUTSCENE_STATES.COMPLETED) {
          cutsceneCompletedStep = mission.stepIndex;
          resetCutsceneToIdle(cutscene);
          restoreGameplayCamera({ player, activeCar: getActiveDriveCar(), camState, world, traffic, inputs });
          onModalChange?.();
        }
      }

      if (cur && cur.type === STEP_TYPES.SPEAK) {
        const res = resolveSpeakLineAt(cur, mission.speakElapsedSec);
        if (!res.done && res.index !== lastSpeakLineIdx && res.line) {
          lastSpeakLineIdx = res.index;
          const sp = SPEAKER_STYLES[res.line.speaker] || SPEAKER_STYLES.dino;
          showImmediateSubtitle(subtitles, {
            id: `${cur.id}_${res.index}`, speakerKey: res.line.speaker,
            speakerName: t(lang, sp.nameKey), speakerColor: sp.color,
            remote: res.line.remote || '',
            textKey: res.line.textKey, text: t(lang, res.line.textKey), durationSec: res.line.durationSec,
          });
        }
      }
      stepSubtitles(subtitles, dt);

      if (cur && cur.type === STEP_TYPES.ELIMINATE && !isCutscenePlaying()) {
        stepHostileShootback({
          dt, actors: missionActors, player, combat,
          buildingBoxes: world.buildingBoxes, colliders: world.worldColliders,
          activeCar: getActiveDriveCar(), extraCar: getOtherParkedCar(),
          traffic, combatFx: world.combatFx,
          onPlayerHit: (sx, sz) => combatHud?.pushHitIndicator(sx - player.x, sz - player.z),
        });
      }

      const activeCar = getActiveDriveCar();
      const pt = cur?.target || null;
      const rx = activeCar && player.mode === PLAYER_MODES.DRIVING ? activeCar.x : player.x;
      const rz = activeCar && player.mode === PLAYER_MODES.DRIVING ? activeCar.z : player.z;
      const simRes = stepMissionSimulation(mission, dt, {
        wasted: false, busted: false, contactDead: false,
        hasMissionVehicle: missionCar.active,
        playerInMissionVehicle: player.mode === PLAYER_MODES.DRIVING && player.activeCarKind === 'mission',
        distToMissionVehicle: missionCar.active ? Math.hypot(player.x - missionCar.x, player.z - missionCar.z) : 0,
        cutsceneCompletedStep,
        playerOnFoot: player.mode === PLAYER_MODES.ON_FOOT,
        distToTarget: pt ? Math.hypot(rx - pt.x, rz - pt.z) : Infinity,
        vehicleDistToTarget: pt && missionCar.active ? Math.hypot(missionCar.x - pt.x, missionCar.z - pt.z) : Infinity,
        hostilesSpawned: hostilesSpawnedForStep === mission.stepIndex,
        hostilesRemaining: countRemainingHostiles(missionActors),
        wantedArmed: wantedArmedForStep === mission.stepIndex,
        wantedStatus: wanted.status,
      });

      if (simRes.event === 'step_completed') {
        if (mission.missionId === 'mission_1' && mission.stepIndex > 2) missionActors.crate.visible = false;
        activeStepEntered = -1;
        syncStepEntry(getCurrentMissionStep(mission), mission.stepIndex);
      } else if (simRes.event === 'completed') {
        const reward = simRes.rewardCents || 0;
        if (reward > 0) wanted.walletCents += reward;
        replayCursor = mission.missionId === 'mission_2' ? 0 : 1;
        missionHud?.showCompletedToast(reward);
        acknowledgeMissionComplete(mission);
        clearPatrolAndMissionEntities();
        lawHud?.sync(wanted, lang, true, combat);
        onPersist?.();
        syncHudNow();
        refreshHudMode?.(true);
      } else if (simRes.event === 'failed') {
        clearSubtitles(subtitles);
        resetCutsceneToIdle(cutscene);
        inputs?.clear();
        syncHudNow();
        refreshHudMode?.(true);
      }
    } else {
      stepSubtitles(subtitles, dt);
    }

    if (player.mode === PLAYER_MODES.ON_FOOT && !isCutscenePlaying()) {
      separatePlayerFromMissionCast(player, missionActors);
    }
  }

  return {
    isCutscenePlaying,
    getActiveDriveCar,
    getOtherParkedCar,
    resolveTargetPoint,
    canTalkToGiver: () => !blockedDeclineWait && isNearMissionGiver(player, mission),
    offerFromGiver,
    acceptOffered,
    declineOffered,
    retryFailed,
    abandonCurrent,
    skipActiveCutscene,
    notifyLawOutcome,
    step,
    resetAll: (seed) => {
      abandonMission(mission);
      clearPatrolAndMissionEntities();
      resetMissionActors(missionActors, seed);
      missionHud?.reset();
      cutsceneOverlay?.reset();
      onModalChange?.();
    },
    getFramePacket: () => ({
      actors: missionActors,
      car: missionCar,
      mission,
      target: resolveTargetPoint(),
      dimGiver: wanted.status !== WANTED_STATES.CLEAN || delivery.status !== DELIVERY_STATES.IDLE,
      cutscene,
    }),
  };
}
