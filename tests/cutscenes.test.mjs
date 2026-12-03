import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_SUBTITLE_LINES,
  SUBTITLE_FADE_SEC,
  computeMinSubtitleDurationSec,
  computeSubtitleOpacity,
  createSubtitleState,
  enqueueSubtitle,
  splitSubtitleLines,
  stepSubtitles,
} from '../src/subtitles.js';
import {
  CUTSCENE_STATES,
  createCutsceneRuntime,
  resetCutsceneToIdle,
  skipCutscene,
  startCutscene,
  stepCutscene,
} from '../src/cutscenes.js';
import { CUTSCENE_DEFINITIONS } from '../src/mission-definitions.js';

test('subtitle timing, fade curve, max 2 lines, and queue sequencing', () => {
  const shortMin = computeMinSubtitleDurationSec('Bok.');
  const longMin = computeMinSubtitleDurationSec('Ovo je nešto duža rečenica za provjeru minimalnog vremena čitanja.');
  assert.ok(shortMin >= 2.0);
  assert.ok(longMin > shortMin && longMin <= 8.0);

  const lines = splitSubtitleLines(
    'Jedna patrola kruži uz obalu i gleda svako raskrižje na ruti prema skladištu.'
  );
  assert.ok(lines.length <= MAX_SUBTITLE_LINES);

  assert.equal(computeSubtitleOpacity(0, 4.0), 0);
  assert.ok(Math.abs(computeSubtitleOpacity(SUBTITLE_FADE_SEC, 4.0) - 1) < 1e-6);
  assert.ok(Math.abs(computeSubtitleOpacity(2.0, 4.0) - 1) < 1e-6);
  assert.ok(computeSubtitleOpacity(3.75, 4.0) < 0.6);
  assert.equal(computeSubtitleOpacity(4.0, 4.0), 0);

  const sub = createSubtitleState();
  enqueueSubtitle(sub, { speakerKey: 'toni', speakerName: 'Toni', speakerColor: '#f4b942', text: 'Prva linija.', durationSec: 2.0 });
  enqueueSubtitle(sub, { speakerKey: 'mara', speakerName: 'Mara', speakerColor: '#5fd3bc', text: 'Druga linija.', durationSec: 2.0 });
  assert.equal(sub.active.speakerKey, 'toni');
  for (let i = 0; i < 45; i++) stepSubtitles(sub, 0.05);
  assert.equal(sub.active.speakerKey, 'mara');
  for (let i = 0; i < 45; i++) stepSubtitles(sub, 0.05);
  assert.equal(sub.active, null);
});

test('cutscene skip gated on first view, unlocks on replay, restores controls cleanly', () => {
  const rt = createCutsceneRuntime();
  const cs = CUTSCENE_DEFINITIONS.m1_intro;

  assert.equal(startCutscene(rt, cs), true);
  assert.equal(rt.status, CUTSCENE_STATES.PLAYING);
  assert.equal(rt.inputLocked, true);
  assert.equal(rt.canSkip, false);

  // Skip must fail on first viewing
  assert.equal(skipCutscene(rt), false);
  assert.equal(rt.status, CUTSCENE_STATES.PLAYING);

  // Run through to completion
  let guard = 0;
  while (rt.status === CUTSCENE_STATES.PLAYING && guard < 1000) {
    stepCutscene(rt, 0.05);
    assert.ok(Number.isFinite(rt.camera.x) && Number.isFinite(rt.camera.y) && Number.isFinite(rt.camera.z));
    assert.ok(Number.isFinite(rt.camera.fov));
    guard += 1;
  }
  assert.equal(rt.status, CUTSCENE_STATES.COMPLETED);
  assert.equal(rt.inputLocked, false);
  assert.equal(rt.seenIds.has('m1_intro'), true);

  // Second viewing allows skipping and cleanly unlocks input
  resetCutsceneToIdle(rt);
  assert.equal(startCutscene(rt, cs, { reducedMotion: true }), true);
  assert.equal(rt.canSkip, true);
  assert.equal(rt.camera.x, cs.shots[0].pos[0]); // reduced motion jumps cleanly to target shot pose
  assert.equal(skipCutscene(rt), true);
  assert.equal(rt.status, CUTSCENE_STATES.COMPLETED);
  assert.equal(rt.inputLocked, false);
});
