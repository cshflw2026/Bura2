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
  CUTSCENE_CLEAR_RADIUS_M,
  CUTSCENE_STATES,
  createCutsceneRuntime,
  isHiddenForCutscene,
  resetCutsceneToIdle,
  skipCutscene,
  startCutscene,
  stepCutscene,
} from '../src/cutscenes.js';
import { CUTSCENE_DEFINITIONS } from '../src/mission-definitions.js';

test('subtitle timing, fade curve, visible flag, max 2 lines, and queue sequencing', () => {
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
  assert.equal(sub.visible, false);
  enqueueSubtitle(sub, { speakerKey: 'toni', speakerName: 'Toni', speakerColor: '#f4b942', text: 'Prva linija.', durationSec: 2.0 });
  enqueueSubtitle(sub, { speakerKey: 'mara', speakerName: 'Mara', speakerColor: '#5fd3bc', text: 'Druga linija.', durationSec: 2.0 });
  assert.equal(sub.active.speakerKey, 'toni');
  stepSubtitles(sub, 0.25);
  assert.equal(sub.visible, true);
  for (let i = 0; i < 40; i++) stepSubtitles(sub, 0.05);
  assert.equal(sub.active.speakerKey, 'mara');
  for (let i = 0; i < 45; i++) stepSubtitles(sub, 0.05);
  assert.equal(sub.active, null);
  assert.equal(sub.visible, false);
});

test('cutscene skip gated on first view, unlocks on replay, letterbox & ambient clearing lifecycle', () => {
  const rt = createCutsceneRuntime();
  const cs = CUTSCENE_DEFINITIONS.m1_intro;

  assert.equal(startCutscene(rt, cs), true);
  assert.equal(rt.status, CUTSCENE_STATES.PLAYING);
  assert.equal(rt.inputLocked, true);
  assert.equal(rt.canSkip, false);

  // Within 0.5 s letterbox must reach >= 0.9 and subtitle must become visible
  for (let i = 0; i < 10; i++) stepCutscene(rt, 0.05);
  assert.ok(rt.letterboxProgress >= 0.9, `Expected letterbox >= 0.9 within 0.5s, got ${rt.letterboxProgress}`);
  assert.equal(rt.subtitle.visible, true);

  // Ambient agents within 25 m of cutscene lookAt are hidden; beyond 25 m remain visible
  const lx = rt.camera.lookX;
  const lz = rt.camera.lookZ;
  assert.equal(isHiddenForCutscene(lx + 10, lz + 10, rt, CUTSCENE_CLEAR_RADIUS_M), true);
  assert.equal(isHiddenForCutscene(lx + 26, lz, rt, CUTSCENE_CLEAR_RADIUS_M), false);

  // Skip must fail on first viewing
  assert.equal(skipCutscene(rt), false);
  assert.equal(rt.status, CUTSCENE_STATES.PLAYING);

  // Track every shot's subtitle visibility window and complete cleanly
  const seenShotIdx = new Set();
  let guard = 0;
  while (rt.status === CUTSCENE_STATES.PLAYING && guard < 1000) {
    stepCutscene(rt, 0.05);
    if (rt.status !== CUTSCENE_STATES.PLAYING) break;
    const shot = cs.shots[rt.shotIndex];
    const subDur = Math.min(shot.durationSec, shot.subtitle?.durationSec || shot.durationSec);
    if (rt.shotElapsedSec >= 0.15 && rt.shotElapsedSec <= subDur - 0.15) {
      assert.equal(rt.subtitle.visible, true, `Subtitle hidden mid-shot ${rt.shotIndex}`);
      seenShotIdx.add(rt.shotIndex);
    }
    assert.ok(Number.isFinite(rt.camera.x) && Number.isFinite(rt.camera.y) && Number.isFinite(rt.camera.z));
    assert.ok(Number.isFinite(rt.camera.fov));
    guard += 1;
  }
  assert.equal(seenShotIdx.size, cs.shots.length);
  assert.equal(rt.status, CUTSCENE_STATES.COMPLETED);
  assert.equal(rt.inputLocked, false);
  assert.equal(rt.letterboxProgress, 0);
  assert.equal(rt.subtitle.visible, false);
  assert.equal(isHiddenForCutscene(lx, lz, rt, CUTSCENE_CLEAR_RADIUS_M), false);
  assert.equal(rt.seenIds.has('m1_intro'), true);

  // Second viewing allows skipping and cleanly unlocks input + clears letterbox/subtitles
  resetCutsceneToIdle(rt);
  assert.equal(startCutscene(rt, cs, { reducedMotion: true }), true);
  assert.equal(rt.canSkip, true);
  assert.equal(rt.letterboxProgress, 1);
  assert.equal(rt.camera.x, cs.shots[0].pos[0]);
  assert.equal(skipCutscene(rt), true);
  assert.equal(rt.status, CUTSCENE_STATES.COMPLETED);
  assert.equal(rt.inputLocked, false);
  assert.equal(rt.letterboxProgress, 0);
  assert.equal(rt.subtitle.visible, false);
});

test('all story cutscenes have >=3 shots, OTS + close-up framing, camera motion, and front-facing speakers', () => {
  for (const [id, cs] of Object.entries(CUTSCENE_DEFINITIONS)) {
    assert.ok(cs.shots.length >= 3, `${id} should have >= 3 shots`);
    const types = cs.shots.map((s) => s.shotType);
    assert.ok(types.includes('ots'), `${id} missing OTS shot`);
    assert.ok(types.includes('closeup'), `${id} missing close-up shot`);

    const castMap = new Map((cs.cast || []).map((c) => [c.id, c]));
    for (let i = 0; i < cs.shots.length; i++) {
      const s = cs.shots[i];
      const posStart = s.posStart || s.pos;
      const lookStart = s.lookAtStart || s.lookAt;
      const moveLen = Math.hypot(s.pos[0] - posStart[0], s.pos[1] - posStart[1], s.pos[2] - posStart[2]);
      const lookMoveLen = Math.hypot(s.lookAt[0] - lookStart[0], s.lookAt[1] - lookStart[1], s.lookAt[2] - lookStart[2]);
      assert.ok(moveLen > 0.1 || lookMoveLen > 0.1, `${id} shot ${i} is static`);

      if (s.shotType === 'closeup') {
        const camDist = Math.hypot(s.pos[0] - s.lookAt[0], s.pos[1] - s.lookAt[1], s.pos[2] - s.lookAt[2]);
        assert.ok(camDist <= 3.5, `${id} closeup shot ${i} too far (${camDist.toFixed(2)} m)`);
      }

      const spkId = s.subtitle?.speaker === 'enforcer' ? 'ambush_0' : s.subtitle?.speaker;
      const isRemote = Boolean(s.subtitle?.remote);
      const actor = isRemote
        ? castMap.get(s.subtitle?.listener || 'dino')
        : (spkId ? castMap.get(spkId) : null);
      if (isRemote) {
        assert.ok(s.subtitle.remote === 'phone' || s.subtitle.remote === 'radio', `${id} shot ${i} invalid remote`);
        assert.ok(actor, `${id} shot ${i} remote line missing listener in cast`);
      } else if (s.subtitle?.speaker) {
        assert.ok(actor, `${id} shot ${i} non-remote speaker ${spkId} missing from cast`);
      }
      if (actor) {
        const fx = Math.sin(actor.heading);
        const fz = Math.cos(actor.heading);
        const toCamX = s.pos[0] - actor.x;
        const toCamZ = s.pos[2] - actor.z;
        const dot = fx * toCamX + fz * toCamZ;
        assert.ok(dot >= 0, `${id} shot ${i} films ${isRemote ? 'listener' : 'speaker'} ${actor.id} from behind (dot=${dot.toFixed(2)})`);
      }
    }

    // Play through full cutscene verifying uninterrupted subtitles & clean completion
    const rt = createCutsceneRuntime();
    startCutscene(rt, cs);
    let ticks = 0;
    while (rt.status === CUTSCENE_STATES.PLAYING && ticks < 1000) {
      stepCutscene(rt, 0.05);
      ticks += 1;
    }
    assert.equal(rt.status, CUTSCENE_STATES.COMPLETED, `${id} failed to complete`);
  }
});
