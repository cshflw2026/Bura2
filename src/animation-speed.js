/**
 * Pure ground-speed to skeletal animation synchronization & hysteresis.
 * Calibrated from Kenney animated-characters-protagonists (walk.glb / run.glb) at 0.47 scale.
 * Zero DOM, zero WebGL, zero per-frame heap allocations.
 */

export const ANIM_SPEED_CONFIG = Object.freeze({
  charScale: 0.47,
  walkClipDurationSec: 1.0667,
  runClipDurationSec: 0.6667,
  walkFootSpanM: 0.3531,
  walkStrideM: 0.7062,
  runFootSpanM: 0.7567,
  runStrideM: 1.5133,
  clipWalkSpeed: 0.662,
  clipRunSpeed: 2.27,
  idleEnterMax: 0.15,
  walkEnterMin: 0.3,
  runEnterMin: 3.0,
  runExitMax: 2.6,
  minPlaybackRate: 0.25,
  maxPlaybackRate: 3.25,
});

export function createAnimSpeedState() {
  return {
    mode: 'idle',
    idleWeight: 1,
    walkWeight: 0,
    runWeight: 0,
    walkTimeScale: 1,
    runTimeScale: 1,
  };
}

function clampPlaybackRate(rate) {
  if (!Number.isFinite(rate)) return 1;
  return Math.max(ANIM_SPEED_CONFIG.minPlaybackRate, Math.min(ANIM_SPEED_CONFIG.maxPlaybackRate, rate));
}

export function computeAnimFromSpeed(state, speed, frozen = false) {
  const spd = !frozen && Number.isFinite(speed) && speed > 0 ? speed : 0;
  let mode = state.mode || 'idle';

  if (spd < ANIM_SPEED_CONFIG.idleEnterMax) {
    mode = 'idle';
  } else if (mode === 'idle') {
    if (spd >= ANIM_SPEED_CONFIG.runEnterMin) mode = 'run';
    else if (spd >= ANIM_SPEED_CONFIG.walkEnterMin) mode = 'walk';
  } else if (mode === 'walk') {
    if (spd >= ANIM_SPEED_CONFIG.runEnterMin) mode = 'run';
  } else if (spd < ANIM_SPEED_CONFIG.runExitMax) {
    mode = 'walk';
  }

  state.mode = mode;
  if (mode === 'idle') {
    state.idleWeight = 1;
    state.walkWeight = 0;
    state.runWeight = 0;
    state.walkTimeScale = 1;
    state.runTimeScale = 1;
  } else if (mode === 'walk') {
    state.idleWeight = 0;
    state.walkWeight = 1;
    state.runWeight = 0;
    state.walkTimeScale = clampPlaybackRate(spd / ANIM_SPEED_CONFIG.clipWalkSpeed);
    state.runTimeScale = 1;
  } else {
    state.idleWeight = 0;
    state.walkWeight = 0;
    state.runWeight = 1;
    state.walkTimeScale = 1;
    state.runTimeScale = clampPlaybackRate(spd / ANIM_SPEED_CONFIG.clipRunSpeed);
  }
  return state;
}

export function applyAnimToActions(state, idleAction, walkAction, runAction, mixer, dt, frozen = false) {
  if (idleAction) idleAction.setEffectiveWeight(state.idleWeight);
  if (walkAction) {
    walkAction.setEffectiveWeight(state.walkWeight);
    walkAction.setEffectiveTimeScale(state.walkTimeScale);
  }
  if (runAction) {
    runAction.setEffectiveWeight(state.runWeight);
    runAction.setEffectiveTimeScale(state.runTimeScale);
  }
  if (mixer) {
    mixer.update(frozen || !dt ? 0 : dt);
  }
}
