/**
 * Pure zero-allocation 60-second frame-time ring buffer & percentile report.
 * Zero DOM, zero WebGL, zero Math.random(), zero per-frame heap allocations.
 */

export const PERF_BUFFER_CAPACITY = 8192;
export const PERF_WINDOW_MS = 60000;

export function createPerfReportState(capacity = PERF_BUFFER_CAPACITY, windowMs = PERF_WINDOW_MS) {
  return {
    capacity,
    windowMs,
    frameMsBuf: new Float32Array(capacity),
    endTimeMsBuf: new Float64Array(capacity),
    scratchSort: new Float32Array(capacity),
    writeIdx: 0,
    count: 0,
    totalTimeMs: 0,
  };
}

export function resetPerfReportState(state) {
  if (!state) return;
  state.writeIdx = 0;
  state.count = 0;
  state.totalTimeMs = 0;
}

export function recordPerfFrame(state, rawFrameMs) {
  if (!state || !Number.isFinite(rawFrameMs) || rawFrameMs <= 0) return false;
  const frameMs = rawFrameMs > state.windowMs ? state.windowMs : rawFrameMs;
  state.totalTimeMs += frameMs;
  const idx = state.writeIdx;
  state.frameMsBuf[idx] = frameMs;
  state.endTimeMsBuf[idx] = state.totalTimeMs;
  state.writeIdx = (idx + 1) % state.capacity;
  if (state.count < state.capacity) state.count += 1;
  return true;
}

export function percentileFromSorted(sortedArr, length, p) {
  if (!sortedArr || length <= 0) return 0;
  const rank = Math.ceil(p * length) - 1;
  const idx = rank < 0 ? 0 : rank >= length ? length - 1 : rank;
  return sortedArr[idx];
}

export function createPerfSummaryScratch() {
  return {
    sampleCount: 0,
    windowSec: 0,
    avgMs: 0,
    fps: 0,
    p95Ms: 0,
    p99Ms: 0,
    worstMs: 0,
    over33Pct: 0,
    qualityTier: 'high',
    dpr: 1,
    resScale: 1,
    drawCalls: 0,
    triangles: 0,
    activeRagdolls: 0,
  };
}

export function computePerfReport(state, meta = null, out = createPerfSummaryScratch()) {
  const cap = state.capacity;
  const total = state.totalTimeMs;
  const cutoff = total - state.windowMs;

  let n = 0;
  let sum = 0;
  let over33 = 0;
  let oldestEnd = total;
  let oldestFrame = 0;

  for (let i = 0; i < state.count; i++) {
    const idx = (state.writeIdx - 1 - i + cap) % cap;
    const endT = state.endTimeMsBuf[idx];
    if (endT <= cutoff) break;
    const v = state.frameMsBuf[idx];
    state.scratchSort[n] = v;
    sum += v;
    if (v > 33.0) over33 += 1;
    oldestEnd = endT;
    oldestFrame = v;
    n += 1;
  }

  out.sampleCount = n;
  if (n > 0) {
    const slice = state.scratchSort.subarray(0, n);
    slice.sort();
    const avgMs = sum / n;
    const spanMs = Math.min(state.windowMs, total - (oldestEnd - oldestFrame));
    out.windowSec = spanMs * 0.001;
    out.avgMs = avgMs;
    out.fps = avgMs > 0 ? 1000 / avgMs : 0;
    out.p95Ms = percentileFromSorted(slice, n, 0.95);
    out.p99Ms = percentileFromSorted(slice, n, 0.99);
    out.worstMs = slice[n - 1];
    out.over33Pct = (over33 * 100) / n;
  } else {
    out.windowSec = 0;
    out.avgMs = 0;
    out.fps = 0;
    out.p95Ms = 0;
    out.p99Ms = 0;
    out.worstMs = 0;
    out.over33Pct = 0;
  }

  out.qualityTier = meta?.qualityTier || 'high';
  out.dpr = Number.isFinite(meta?.dpr) ? meta.dpr : 1;
  out.resScale = Number.isFinite(meta?.resScale) ? meta.resScale : 1;
  out.drawCalls = Number.isFinite(meta?.drawCalls) ? meta.drawCalls : 0;
  out.triangles = Number.isFinite(meta?.triangles) ? meta.triangles : 0;
  out.activeRagdolls = Number.isFinite(meta?.activeRagdolls) ? meta.activeRagdolls : 0;
  return out;
}

export function formatPerfReportText(summary, labels) {
  const s = summary || createPerfSummaryScratch();
  const over33Lbl = labels.over33 || '>33 ms';
  return [
    labels.title,
    `${labels.avg}: ${s.avgMs.toFixed(2)} ms (${s.fps.toFixed(1)} FPS)`,
    `${labels.p95}: ${s.p95Ms.toFixed(2)} ms`,
    `${labels.p99}: ${s.p99Ms.toFixed(2)} ms`,
    `${labels.worst}: ${s.worstMs.toFixed(2)} ms`,
    `${over33Lbl}: ${s.over33Pct.toFixed(1)}%`,
    `${labels.quality}: ${labels.qualityValue}`,
    `${labels.dpr}: ${s.dpr.toFixed(2)} (${Math.round(s.resScale * 100)}%)`,
    `${labels.draws}: ${Math.round(s.drawCalls)}`,
    `${labels.tris}: ${Math.round(s.triangles)}`,
    `${labels.ragdolls}: ${Math.round(s.activeRagdolls)}`,
  ].join('\n');
}
