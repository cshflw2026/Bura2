/**
 * Pure subtitle queue and timing calculator.
 * Enforces reading-time minimum duration, 0.5 s fade in/out, and max 2 lines.
 * Zero DOM, zero WebGL, zero per-frame allocations in step.
 */

export const SUBTITLE_FADE_SEC = 0.5;
export const MAX_SUBTITLE_LINES = 2;
export const MAX_SUBTITLE_DT = 0.05;

export function computeMinSubtitleDurationSec(text) {
  const len = typeof text === 'string' ? text.trim().length : 0;
  return Math.max(2.0, Math.min(8.0, 1.2 + len / 16));
}

export function splitSubtitleLines(text, maxCharsPerLine = 46) {
  if (typeof text !== 'string') return [];
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.includes('\n')) {
    return trimmed
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, MAX_SUBTITLE_LINES);
  }
  if (trimmed.length <= maxCharsPerLine) return [trimmed];
  const words = trimmed.split(/\s+/);
  const lines = ['', ''];
  let lineIdx = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const candidate = lines[lineIdx] ? `${lines[lineIdx]} ${w}` : w;
    if (candidate.length <= maxCharsPerLine || !lines[lineIdx]) {
      lines[lineIdx] = candidate;
    } else if (lineIdx === 0) {
      lineIdx = 1;
      lines[1] = w;
    } else {
      lines[1] = `${lines[1]} ${w}`;
    }
  }
  return lines.filter(Boolean).slice(0, MAX_SUBTITLE_LINES);
}

export function computeSubtitleOpacity(elapsedSec, durationSec, fadeSec = SUBTITLE_FADE_SEC) {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 0;
  if (elapsedSec < 0 || elapsedSec >= durationSec) return 0;
  const f = Math.min(fadeSec, durationSec * 0.45);
  if (f <= 0) return 1;
  if (elapsedSec < f) return elapsedSec / f;
  const rem = durationSec - elapsedSec;
  if (rem < f) return Math.max(0, rem / f);
  return 1;
}

export function createSubtitleState() {
  return {
    queue: [],
    active: null, // { id, speakerKey, speakerName, speakerColor, text, durationSec }
    elapsedSec: 0,
    opacity: 0,
    visible: false,
    lines: [],
  };
}

export function clearSubtitles(state) {
  if (!state) return;
  state.queue.length = 0;
  state.active = null;
  state.elapsedSec = 0;
  state.opacity = 0;
  state.visible = false;
  state.lines.length = 0;
}

export function enqueueSubtitle(state, entry) {
  if (!state || !entry || typeof entry.text !== 'string' || !entry.text.trim()) return false;
  const minDur = computeMinSubtitleDurationSec(entry.text);
  const durationSec = Math.max(minDur, Number.isFinite(entry.durationSec) ? entry.durationSec : minDur);
  const item = {
    id: entry.id || `${entry.speakerKey || 'spk'}:${entry.text.slice(0, 16)}`,
    speakerKey: entry.speakerKey || '',
    speakerName: entry.speakerName || '',
    speakerColor: entry.speakerColor || '#ffffff',
    remote: entry.remote || '',
    text: entry.text.trim(),
    durationSec,
  };
  if (!state.active) {
    state.active = item;
    state.elapsedSec = 0;
    state.opacity = 0;
    state.lines = splitSubtitleLines(item.text);
  } else {
    state.queue.push(item);
  }
  return true;
}

export function showImmediateSubtitle(state, entry) {
  if (!state) return false;
  clearSubtitles(state);
  return enqueueSubtitle(state, entry);
}

export function stepSubtitles(state, dt) {
  if (!state || !state.active) return false;
  const safeDt = !Number.isFinite(dt) || dt <= 0 ? 0 : dt > MAX_SUBTITLE_DT ? MAX_SUBTITLE_DT : dt;
  state.elapsedSec += safeDt;
  if (state.elapsedSec >= state.active.durationSec) {
    if (state.queue.length > 0) {
      state.active = state.queue.shift();
      state.elapsedSec = 0;
      state.lines = splitSubtitleLines(state.active.text);
      state.opacity = 0;
    } else {
      state.active = null;
      state.elapsedSec = 0;
      state.opacity = 0;
      state.visible = false;
      state.lines.length = 0;
      return false;
    }
  }
  state.opacity = computeSubtitleOpacity(state.elapsedSec, state.active.durationSec);
  state.visible = state.opacity > 0.005;
  return true;
}
