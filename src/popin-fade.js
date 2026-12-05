/**
 * Pure pop-in scale fade and 5 m hysteresis controller for distant clutter/foliage.
 * Guarantees continuous 1 -> 0 fade over the last 20 m before cull distance and
 * zero single-frame jumps > 0.2 on oscillation near the boundary.
 * Zero DOM, zero WebGL, zero Math.random().
 */

export function createPopinState(count) {
  return {
    visible: new Uint8Array(count),
    scale: new Float32Array(count),
    initialized: new Uint8Array(count),
  };
}

export function stepPopinInstance(state, idx, dist, opts = {}) {
  const cullDist = opts.cullDist ?? 135;
  const fadeBand = opts.fadeBand ?? 20;
  const hysteresis = opts.hysteresis ?? 5;
  const maxStep = opts.maxStep ?? 0.12;
  const isFirst = state.initialized[idx] === 0;
  state.initialized[idx] = 1;

  const entryDist = cullDist - hysteresis;
  const targetScale = dist >= cullDist
    ? 0
    : dist <= cullDist - fadeBand
      ? 1
      : (cullDist - dist) / fadeBand;

  if (isFirst) {
    const vis = dist <= cullDist ? 1 : 0;
    state.visible[idx] = vis;
    state.scale[idx] = vis ? targetScale : 0;
    return state.scale[idx];
  }

  let vis = state.visible[idx];
  if (vis === 1) {
    if (dist > cullDist) {
      state.visible[idx] = 0;
      state.scale[idx] = 0;
      return 0;
    }
  } else {
    if (dist <= entryDist) {
      vis = 1;
      state.visible[idx] = 1;
      state.scale[idx] = 0;
    } else {
      state.scale[idx] = 0;
      return 0;
    }
  }

  const prev = state.scale[idx];
  const diff = targetScale - prev;
  const next = Math.abs(diff) <= maxStep ? targetScale : prev + Math.sign(diff) * maxStep;
  state.scale[idx] = Math.max(0, Math.min(1, next));
  return state.scale[idx];
}

export function computePureFadeScale(dist, prevVisible, cullDist = 135, fadeBand = 20, hysteresis = 5) {
  if (prevVisible) {
    if (dist > cullDist) return { visible: false, scale: 0 };
  } else {
    if (dist > cullDist - hysteresis) return { visible: false, scale: 0 };
  }
  const s = dist >= cullDist
    ? 0
    : dist <= cullDist - fadeBand
      ? 1
      : (cullDist - dist) / fadeBand;
  return { visible: true, scale: s };
}
