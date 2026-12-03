/**
 * Pure cutscene player state machine with shot keyframes, easing,
 * reduced-motion clamping, and first-view skip gating.
 * Zero DOM, zero WebGL, zero per-frame allocations during playback.
 */

import { computeSubtitleOpacity, SUBTITLE_FADE_SEC } from './subtitles.js';

export const CUTSCENE_STATES = Object.freeze({
  IDLE: 'IDLE',
  PLAYING: 'PLAYING',
  COMPLETED: 'COMPLETED',
});

export const MAX_CUTSCENE_DT = 0.05;

export function applyEasing(t, mode = 'smooth') {
  const u = t <= 0 ? 0 : t >= 1 ? 1 : t;
  if (mode === 'linear') return u;
  if (mode === 'easeInOut') {
    return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
  }
  // smoothstep default
  return u * u * (3 - 2 * u);
}

export function createCutsceneRuntime(seenIds = []) {
  return {
    status: CUTSCENE_STATES.IDLE,
    cutsceneId: null,
    def: null,
    shotIndex: -1,
    shotElapsedSec: 0,
    totalElapsedSec: 0,
    reducedMotion: false,
    canSkip: false,
    inputLocked: false,
    seenIds: new Set(Array.isArray(seenIds) ? seenIds : []),
    camera: {
      x: 0,
      y: 2,
      z: 0,
      lookX: 0,
      lookY: 1,
      lookZ: 0,
      fov: 50,
    },
    subtitle: {
      active: false,
      speaker: '',
      textKey: '',
      opacity: 0,
    },
  };
}

function evaluateShotAt(runtime) {
  const def = runtime.def;
  const shot = def && def.shots ? def.shots[runtime.shotIndex] : null;
  if (!shot) return;
  const dur = Math.max(0.05, shot.durationSec || 1);
  const rawT = Math.max(0, Math.min(1, runtime.shotElapsedSec / dur));
  const eased = runtime.reducedMotion ? 1 : applyEasing(rawT, shot.easing || 'smooth');

  const prevShot = runtime.shotIndex > 0 ? def.shots[runtime.shotIndex - 1] : null;
  const startPos = shot.posStart || (prevShot ? prevShot.pos : [
    shot.pos[0] + 0.8,
    shot.pos[1] + 0.15,
    shot.pos[2] + 0.8,
  ]);
  const startLook = shot.lookAtStart || (prevShot ? prevShot.lookAt : shot.lookAt);

  // Subtle controlled shot pan between start and end keyframes
  const lerpAlpha = runtime.reducedMotion ? 1 : eased;
  runtime.camera.x = startPos[0] + (shot.pos[0] - startPos[0]) * lerpAlpha;
  runtime.camera.y = startPos[1] + (shot.pos[1] - startPos[1]) * lerpAlpha;
  runtime.camera.z = startPos[2] + (shot.pos[2] - startPos[2]) * lerpAlpha;
  runtime.camera.lookX = startLook[0] + (shot.lookAt[0] - startLook[0]) * lerpAlpha;
  runtime.camera.lookY = startLook[1] + (shot.lookAt[1] - startLook[1]) * lerpAlpha;
  runtime.camera.lookZ = startLook[2] + (shot.lookAt[2] - startLook[2]) * lerpAlpha;
  runtime.camera.fov = Number.isFinite(shot.fov) ? shot.fov : 50;

  if (shot.subtitle && shot.subtitle.textKey) {
    const subDur = Math.min(dur, Math.max(0.1, shot.subtitle.durationSec || dur));
    const fadeSec = runtime.reducedMotion ? 0.1 : SUBTITLE_FADE_SEC;
    const op = computeSubtitleOpacity(runtime.shotElapsedSec, subDur, fadeSec);
    runtime.subtitle.active = op > 0;
    runtime.subtitle.speaker = shot.subtitle.speaker || '';
    runtime.subtitle.textKey = shot.subtitle.textKey;
    runtime.subtitle.opacity = op;
  } else {
    runtime.subtitle.active = false;
    runtime.subtitle.speaker = '';
    runtime.subtitle.textKey = '';
    runtime.subtitle.opacity = 0;
  }
}

export function startCutscene(runtime, def, { reducedMotion = false } = {}) {
  if (!runtime || !def || !Array.isArray(def.shots) || def.shots.length === 0) {
    return false;
  }
  runtime.status = CUTSCENE_STATES.PLAYING;
  runtime.cutsceneId = def.id;
  runtime.def = def;
  runtime.shotIndex = 0;
  runtime.shotElapsedSec = 0;
  runtime.totalElapsedSec = 0;
  runtime.reducedMotion = Boolean(reducedMotion);
  runtime.canSkip = runtime.seenIds.has(def.id);
  runtime.inputLocked = true;
  evaluateShotAt(runtime);
  return true;
}

export function skipCutscene(runtime) {
  if (!runtime || runtime.status !== CUTSCENE_STATES.PLAYING || !runtime.canSkip) {
    return false;
  }
  return completeCutscene(runtime);
}

export function completeCutscene(runtime) {
  if (!runtime || runtime.status !== CUTSCENE_STATES.PLAYING) return false;
  if (runtime.cutsceneId) {
    runtime.seenIds.add(runtime.cutsceneId);
  }
  runtime.status = CUTSCENE_STATES.COMPLETED;
  runtime.inputLocked = false;
  runtime.subtitle.active = false;
  runtime.subtitle.opacity = 0;
  return true;
}

export function resetCutsceneToIdle(runtime) {
  if (!runtime) return;
  runtime.status = CUTSCENE_STATES.IDLE;
  runtime.cutsceneId = null;
  runtime.def = null;
  runtime.shotIndex = -1;
  runtime.shotElapsedSec = 0;
  runtime.totalElapsedSec = 0;
  runtime.canSkip = false;
  runtime.inputLocked = false;
  runtime.subtitle.active = false;
  runtime.subtitle.speaker = '';
  runtime.subtitle.textKey = '';
  runtime.subtitle.opacity = 0;
}

export function stepCutscene(runtime, dt) {
  if (!runtime || runtime.status !== CUTSCENE_STATES.PLAYING || !runtime.def) {
    return runtime ? runtime.status : CUTSCENE_STATES.IDLE;
  }
  const safeDt = !Number.isFinite(dt) || dt <= 0 ? 0 : dt > MAX_CUTSCENE_DT ? MAX_CUTSCENE_DT : dt;
  runtime.shotElapsedSec += safeDt;
  runtime.totalElapsedSec += safeDt;

  const shots = runtime.def.shots;
  let current = shots[runtime.shotIndex];
  while (current && runtime.shotElapsedSec >= Math.max(0.05, current.durationSec || 1)) {
    const dur = Math.max(0.05, current.durationSec || 1);
    runtime.shotElapsedSec -= dur;
    runtime.shotIndex += 1;
    if (runtime.shotIndex >= shots.length) {
      completeCutscene(runtime);
      return runtime.status;
    }
    current = shots[runtime.shotIndex];
  }

  evaluateShotAt(runtime);
  return runtime.status;
}
