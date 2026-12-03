/**
 * Pure mission runner state machine.
 * Zero DOM, zero WebGL, zero Math.random(), zero per-frame allocations.
 */

export const MISSION_STATES = Object.freeze({
  IDLE: 'IDLE',
  OFFERED: 'OFFERED',
  ACTIVE: 'ACTIVE',
  CHECKPOINT_RETRY: 'CHECKPOINT_RETRY',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
});

export const STEP_TYPES = Object.freeze({
  CUTSCENE: 'CUTSCENE',
  GOTO: 'GOTO',
  GET_IN_VEHICLE: 'GET_IN_VEHICLE',
  DRIVE_TO: 'DRIVE_TO',
  ELIMINATE: 'ELIMINATE',
  LOSE_WANTED: 'LOSE_WANTED',
  WAIT: 'WAIT',
  SPEAK: 'SPEAK',
});

export const FAIL_REASONS = Object.freeze({
  WASTED: 'wasted',
  BUSTED: 'busted',
  VEHICLE_ABANDONED: 'vehicle_abandoned',
  TIME_LIMIT: 'time_limit',
  CONTACT_KILLED: 'contact_killed',
});

export const ALLOWED_MISSION_TRANSITIONS = Object.freeze({
  IDLE: Object.freeze(['OFFERED', 'IDLE']),
  OFFERED: Object.freeze(['ACTIVE', 'IDLE']),
  ACTIVE: Object.freeze(['COMPLETED', 'FAILED', 'IDLE']),
  CHECKPOINT_RETRY: Object.freeze(['ACTIVE', 'IDLE']),
  FAILED: Object.freeze(['CHECKPOINT_RETRY', 'IDLE']),
  COMPLETED: Object.freeze(['IDLE']),
});

export const VEHICLE_ABANDON_WARN_DIST = 60.0;
export const VEHICLE_ABANDON_DIST = 150.0;
export const VEHICLE_ABANDON_SEC = 40.0;
export const MAX_MISSION_DT = 0.05;

export function stepRequiresMissionVehicle(step) {
  if (!step || step.trackVehicleAbandon === false) return false;
  return (
    step.type === STEP_TYPES.GET_IN_VEHICLE ||
    step.type === STEP_TYPES.DRIVE_TO ||
    step.requiresVehicle === true
  );
}

function cloneCheckpoint(cp) {
  if (!cp) return null;
  return {
    player: cp.player ? { ...cp.player } : null,
    vehicle: cp.vehicle ? { ...cp.vehicle } : null,
    enemies: Array.isArray(cp.enemies) ? cp.enemies.map((e) => ({ ...e })) : [],
    wantedLevel: 0,
  };
}

export function clampMissionDt(dt) {
  if (!Number.isFinite(dt) || dt <= 0) return 0;
  return dt > MAX_MISSION_DT ? MAX_MISSION_DT : dt;
}

export function isLegalMissionTransition(fromState, toState) {
  const allowed = ALLOWED_MISSION_TRANSITIONS[fromState];
  return Array.isArray(allowed) && allowed.includes(toState);
}

export function transitionMissionState(runtime, toState) {
  if (!isLegalMissionTransition(runtime.status, toState)) {
    return false;
  }
  runtime.status = toState;
  return true;
}

export function createMissionRuntime(completedIds = [], seenCutsceneIds = []) {
  return {
    status: MISSION_STATES.IDLE,
    missionId: null,
    missionDef: null,
    stepIndex: -1,
    stepElapsedSec: 0,
    waitElapsedSec: 0,
    speakElapsedSec: 0,
    activeSpeakLineIndex: -1,
    checkpointStepIndex: 0,
    checkpointData: null,
    vehicleAbandonedSec: 0,
    vehicleAbandonWarning: false,
    vehicleAbandonRemainingSec: VEHICLE_ABANDON_SEC,
    failReason: null,
    lastRewardCents: 0,
    completedStepIndices: new Set(),
    completedIds: new Set(Array.isArray(completedIds) ? completedIds : []),
    seenCutsceneIds: new Set(Array.isArray(seenCutsceneIds) ? seenCutsceneIds : []),
  };
}

function resetStepTrackers(runtime, resetElapsed = true) {
  if (resetElapsed) runtime.stepElapsedSec = 0;
  runtime.waitElapsedSec = 0;
  runtime.speakElapsedSec = 0;
  runtime.activeSpeakLineIndex = -1;
  runtime.vehicleAbandonedSec = 0;
  runtime.vehicleAbandonWarning = false;
  runtime.vehicleAbandonRemainingSec = VEHICLE_ABANDON_SEC;
}

export function getCurrentMissionStep(runtime) {
  if (!runtime || runtime.status !== MISSION_STATES.ACTIVE || !runtime.missionDef) {
    return null;
  }
  return runtime.missionDef.steps[runtime.stepIndex] || null;
}

export function getCompletedMissionIds(runtime) {
  return runtime ? Array.from(runtime.completedIds) : [];
}

export function offerMission(runtime, missionDef) {
  if (!runtime || !missionDef || runtime.status !== MISSION_STATES.IDLE) return false;
  if (!transitionMissionState(runtime, MISSION_STATES.OFFERED)) return false;
  runtime.missionId = missionDef.id;
  runtime.missionDef = missionDef;
  runtime.stepIndex = -1;
  resetStepTrackers(runtime, true);
  runtime.checkpointStepIndex = 0;
  runtime.checkpointData = cloneCheckpoint(missionDef.initialCheckpoint);
  runtime.failReason = null;
  runtime.lastRewardCents = 0;
  runtime.completedStepIndices.clear();
  return true;
}

export function declineMission(runtime) {
  if (!runtime || runtime.status !== MISSION_STATES.OFFERED) return false;
  return abandonMission(runtime);
}

export function acceptMission(runtime) {
  if (!runtime || runtime.status !== MISSION_STATES.OFFERED || !runtime.missionDef) return false;
  if (!transitionMissionState(runtime, MISSION_STATES.ACTIVE)) return false;
  runtime.stepIndex = 0;
  resetStepTrackers(runtime, true);
  runtime.failReason = null;
  runtime.completedStepIndices.clear();
  const firstStep = runtime.missionDef.steps[0];
  runtime.checkpointStepIndex = 0;
  runtime.checkpointData = cloneCheckpoint(
    (firstStep && firstStep.checkpoint) || runtime.missionDef.initialCheckpoint
  );
  return true;
}

export function completeMissionStep(runtime, eventType, eventStepIndex) {
  if (!runtime || runtime.status !== MISSION_STATES.ACTIVE || !runtime.missionDef) {
    return { accepted: false, reason: 'not_active', completed: false, rewardCents: 0 };
  }
  if (!Number.isInteger(eventStepIndex) || eventStepIndex !== runtime.stepIndex) {
    return { accepted: false, reason: 'wrong_step', completed: false, rewardCents: 0 };
  }
  const currentStep = runtime.missionDef.steps[runtime.stepIndex];
  if (!currentStep || eventType !== currentStep.type) {
    return { accepted: false, reason: 'wrong_event_type', completed: false, rewardCents: 0 };
  }
  if (runtime.completedStepIndices.has(runtime.stepIndex)) {
    return { accepted: false, reason: 'already_completed', completed: false, rewardCents: 0 };
  }

  runtime.completedStepIndices.add(runtime.stepIndex);
  runtime.stepIndex += 1;
  resetStepTrackers(runtime, true);

  if (runtime.stepIndex >= runtime.missionDef.steps.length) {
    transitionMissionState(runtime, MISSION_STATES.COMPLETED);
    const alreadyDone = runtime.completedIds.has(runtime.missionDef.id);
    const rewardCents = alreadyDone ? 0 : Math.max(0, Math.round(runtime.missionDef.rewardCents));
    if (!alreadyDone) runtime.completedIds.add(runtime.missionDef.id);
    runtime.lastRewardCents = rewardCents;
    return { accepted: true, completed: true, rewardCents, firstTime: !alreadyDone };
  }

  const nextStep = runtime.missionDef.steps[runtime.stepIndex];
  if (nextStep && nextStep.checkpoint) {
    runtime.checkpointStepIndex = runtime.stepIndex;
    runtime.checkpointData = cloneCheckpoint(nextStep.checkpoint);
  }
  return { accepted: true, completed: false, rewardCents: 0, nextStepIndex: runtime.stepIndex, nextStep };
}

export function failMission(runtime, reason) {
  if (!runtime || runtime.status !== MISSION_STATES.ACTIVE) return false;
  const validReason = Object.values(FAIL_REASONS).includes(reason) ? reason : FAIL_REASONS.WASTED;
  if (!transitionMissionState(runtime, MISSION_STATES.FAILED)) return false;
  runtime.failReason = validReason;
  return true;
}

export function startMissionRetry(runtime) {
  if (!runtime || runtime.status !== MISSION_STATES.FAILED || !runtime.missionDef) {
    return { ok: false, checkpoint: null, stepIndex: -1 };
  }
  if (!transitionMissionState(runtime, MISSION_STATES.CHECKPOINT_RETRY)) {
    return { ok: false, checkpoint: null, stepIndex: -1 };
  }
  runtime.stepIndex = runtime.checkpointStepIndex;
  resetStepTrackers(runtime, true);
  runtime.failReason = null;
  for (const idx of Array.from(runtime.completedStepIndices)) {
    if (idx >= runtime.checkpointStepIndex) runtime.completedStepIndices.delete(idx);
  }
  return { ok: true, stepIndex: runtime.stepIndex, checkpoint: cloneCheckpoint(runtime.checkpointData) };
}

export function finishMissionRetry(runtime) {
  if (!runtime || runtime.status !== MISSION_STATES.CHECKPOINT_RETRY) return false;
  return transitionMissionState(runtime, MISSION_STATES.ACTIVE);
}

export function abandonMission(runtime) {
  if (!runtime) return false;
  if (!transitionMissionState(runtime, MISSION_STATES.IDLE)) return false;
  runtime.missionId = null;
  runtime.missionDef = null;
  runtime.stepIndex = -1;
  resetStepTrackers(runtime, true);
  runtime.checkpointStepIndex = 0;
  runtime.checkpointData = null;
  runtime.failReason = null;
  return true;
}

export function acknowledgeMissionComplete(runtime) {
  if (!runtime || runtime.status !== MISSION_STATES.COMPLETED) return false;
  return abandonMission(runtime);
}

export function computeSpeakTotalSec(step) {
  if (!step || !Array.isArray(step.lines)) return 0;
  let total = 0;
  for (let i = 0; i < step.lines.length; i++) {
    total += Math.max(0.1, step.lines[i].durationSec || 0);
  }
  return total;
}

export function resolveSpeakLineAt(step, elapsedSec) {
  if (!step || !Array.isArray(step.lines) || step.lines.length === 0) {
    return { index: -1, line: null, done: true };
  }
  let acc = 0;
  for (let i = 0; i < step.lines.length; i++) {
    const dur = Math.max(0.1, step.lines[i].durationSec || 0);
    if (elapsedSec < acc + dur) {
      return { index: i, line: step.lines[i], done: false };
    }
    acc += dur;
  }
  return { index: -1, line: null, done: true };
}

export function stepMissionSimulation(runtime, dt, probe = {}) {
  const safeDt = clampMissionDt(dt);
  if (!runtime || runtime.status !== MISSION_STATES.ACTIVE || !runtime.missionDef) {
    return { status: runtime ? runtime.status : MISSION_STATES.IDLE, event: null };
  }

  const step = runtime.missionDef.steps[runtime.stepIndex];
  if (!step) return { status: runtime.status, event: null };

  runtime.stepElapsedSec += safeDt;

  // 1. Fail conditions (checked in deterministic priority order)
  if (probe.wasted) {
    failMission(runtime, FAIL_REASONS.WASTED);
    return { status: runtime.status, event: 'failed', reason: FAIL_REASONS.WASTED };
  }
  if (probe.busted) {
    failMission(runtime, FAIL_REASONS.BUSTED);
    return { status: runtime.status, event: 'failed', reason: FAIL_REASONS.BUSTED };
  }
  if (step.requireContactAlive && probe.contactDead) {
    failMission(runtime, FAIL_REASONS.CONTACT_KILLED);
    return { status: runtime.status, event: 'failed', reason: FAIL_REASONS.CONTACT_KILLED };
  }
  if (step.timeLimitSec > 0 && runtime.stepElapsedSec >= step.timeLimitSec) {
    failMission(runtime, FAIL_REASONS.TIME_LIMIT);
    return { status: runtime.status, event: 'failed', reason: FAIL_REASONS.TIME_LIMIT };
  }

  const trackAbandon =
    runtime.missionDef.usesMissionVehicle &&
    stepRequiresMissionVehicle(step) &&
    probe.hasMissionVehicle &&
    !probe.playerInMissionVehicle &&
    Number.isFinite(probe.distToMissionVehicle);

  if (trackAbandon && probe.distToMissionVehicle > VEHICLE_ABANDON_DIST) {
    runtime.vehicleAbandonWarning = true;
    runtime.vehicleAbandonRemainingSec = 0;
    failMission(runtime, FAIL_REASONS.VEHICLE_ABANDONED);
    return { status: runtime.status, event: 'failed', reason: FAIL_REASONS.VEHICLE_ABANDONED };
  }
  if (trackAbandon && probe.distToMissionVehicle > VEHICLE_ABANDON_WARN_DIST) {
    runtime.vehicleAbandonWarning = true;
    runtime.vehicleAbandonedSec += safeDt;
    runtime.vehicleAbandonRemainingSec = Math.max(0, VEHICLE_ABANDON_SEC - runtime.vehicleAbandonedSec);
    if (runtime.vehicleAbandonedSec >= VEHICLE_ABANDON_SEC) {
      failMission(runtime, FAIL_REASONS.VEHICLE_ABANDONED);
      return { status: runtime.status, event: 'failed', reason: FAIL_REASONS.VEHICLE_ABANDONED };
    }
  } else {
    runtime.vehicleAbandonWarning = false;
    runtime.vehicleAbandonedSec = 0;
    runtime.vehicleAbandonRemainingSec = VEHICLE_ABANDON_SEC;
  }

  // 2. Step-specific completion checks (never skip, never run twice)
  let shouldComplete = false;
  switch (step.type) {
    case STEP_TYPES.CUTSCENE:
      shouldComplete = probe.cutsceneCompletedStep === runtime.stepIndex;
      break;
    case STEP_TYPES.GOTO:
      shouldComplete =
        (!step.onFootOnly || probe.playerOnFoot) &&
        Number.isFinite(probe.distToTarget) &&
        probe.distToTarget <= (step.radius ?? 3.5);
      break;
    case STEP_TYPES.GET_IN_VEHICLE:
      shouldComplete = probe.playerInMissionVehicle === true;
      break;
    case STEP_TYPES.DRIVE_TO:
      shouldComplete =
        probe.playerInMissionVehicle === true &&
        Number.isFinite(probe.vehicleDistToTarget) &&
        probe.vehicleDistToTarget <= (step.radius ?? 5.0);
      break;
    case STEP_TYPES.ELIMINATE:
      shouldComplete =
        probe.hostilesSpawned === true &&
        probe.hostilesRemaining === 0;
      break;
    case STEP_TYPES.LOSE_WANTED:
      shouldComplete =
        probe.wantedArmed === true &&
        (probe.wantedStatus === 'CLEAN' || probe.wantedStatus === 'ESCAPED');
      break;
    case STEP_TYPES.WAIT:
      runtime.waitElapsedSec += safeDt;
      shouldComplete = runtime.waitElapsedSec >= (step.durationSec || 0);
      break;
    case STEP_TYPES.SPEAK: {
      runtime.speakElapsedSec += safeDt;
      const resolved = resolveSpeakLineAt(step, runtime.speakElapsedSec);
      runtime.activeSpeakLineIndex = resolved.index;
      shouldComplete = resolved.done;
      break;
    }
    default:
      break;
  }

  if (!shouldComplete) {
    return { status: runtime.status, event: null };
  }

  const res = completeMissionStep(runtime, step.type, runtime.stepIndex);
  return {
    status: runtime.status,
    event: res.completed ? 'completed' : 'step_completed',
    ...res,
  };
}
