import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ANIM_SPEED_CONFIG,
  createAnimSpeedState,
  computeAnimFromSpeed,
} from '../src/animation-speed.js';
import { createCarState } from '../src/physics.js';
import { createPlayerState, stepPlayerOnFoot } from '../src/player.js';
import { createPedestrianState, seedInitialPedestrians, stepPedestrians } from '../src/pedestrians.js';
import { createWantedState } from '../src/wanted.js';
import { createPoliceState, stepPolice } from '../src/police.js';
import { createCombatState } from '../src/combat.js';
import { createMissionActorsState, spawnMissionHostiles, stepHostileShootback } from '../src/mission-actors.js';
import { generateDistrictLayout } from '../src/district-layout.js';
import { DEFAULT_ROAD_GRAPH } from '../src/road-graph.js';

test('computeAnimFromSpeed enforces idle/walk/run hysteresis, proportional playback rates, and freeze', () => {
  const s = createAnimSpeedState();
  assert.equal(s.mode, 'idle');

  // Deadband [0.15, 0.30) keeps idle when coming from idle
  computeAnimFromSpeed(s, 0.22, false);
  assert.equal(s.mode, 'idle');
  assert.equal(s.idleWeight, 1);
  assert.equal(s.walkWeight, 0);
  assert.equal(s.runWeight, 0);

  // Enter walk >= 0.30
  computeAnimFromSpeed(s, 0.30, false);
  assert.equal(s.mode, 'walk');
  assert.equal(s.walkWeight, 1);
  assert.ok(Math.abs(s.walkTimeScale - (0.30 / ANIM_SPEED_CONFIG.clipWalkSpeed)) < 1e-4);

  // Stay walk down to 0.16, drop to idle below 0.15
  computeAnimFromSpeed(s, 0.16, false);
  assert.equal(s.mode, 'walk');
  computeAnimFromSpeed(s, 0.149, false);
  assert.equal(s.mode, 'idle');

  // Enter run >= 3.0 and test hysteresis down to 2.60
  computeAnimFromSpeed(s, 3.6, false);
  assert.equal(s.mode, 'run');
  assert.equal(s.runWeight, 1);
  assert.ok(Math.abs(s.runTimeScale - (3.6 / ANIM_SPEED_CONFIG.clipRunSpeed)) < 1e-4);

  computeAnimFromSpeed(s, 2.75, false);
  assert.equal(s.mode, 'run', '2.75 m/s should stay in run hysteresis band (>= 2.60)');
  computeAnimFromSpeed(s, 2.55, false);
  assert.equal(s.mode, 'walk', '2.55 m/s should drop back to walk (< 2.60)');

  // Freeze forces idle immediately even with high input speed
  computeAnimFromSpeed(s, 6.8, true);
  assert.equal(s.mode, 'idle');
  assert.equal(s.idleWeight, 1);
  assert.equal(s.walkWeight, 0);
  assert.equal(s.runWeight, 0);
});

test('3-minute simulation with 2 cutscenes has zero agents stuck walking/running >0.2s below 0.15 m/s', () => {
  const layout = generateDistrictLayout(DEFAULT_ROAD_GRAPH);
  const colliders = { boxes: layout.buildingBoxes, circles: layout.propColliders };
  const car = createCarState();
  car.x = -3.8;
  car.z = 84;
  const player = createPlayerState();
  const wanted = createWantedState();
  wanted.status = 'WANTED';
  wanted.level = 2;
  wanted.lastKnownX = player.x;
  wanted.lastKnownZ = player.z;
  const police = createPoliceState(5050);
  const combat = createCombatState();
  const peds = createPedestrianState(6060);
  seedInitialPedestrians(peds, player, colliders, car, player);
  const actors = createMissionActorsState(7070);
  spawnMissionHostiles(actors, [
    { id: 'h0', x: 6.5, z: -135, heading: 0 },
    { id: 'h1', x: 10.5, z: -132, heading: 0 },
  ]);

  const dt = 1 / 60;
  const totalSteps = 180 * 60; // 3 minutes
  const cutsceneWindows = [
    { start: 30 * 60, end: 42 * 60 },
    { start: 115 * 60, end: 127 * 60 },
  ];

  const playerAnim = createAnimSpeedState();
  const pedAnims = peds.pool.map(() => createAnimSpeedState());
  const officerAnims = police.officers.map(() => createAnimSpeedState());
  const hostileAnims = actors.hostiles.map(() => createAnimSpeedState());

  let playerStuckSec = 0;
  const pedStuckSec = peds.pool.map(() => 0);
  const officerStuckSec = police.officers.map(() => 0);
  const hostileStuckSec = actors.hostiles.map(() => 0);
  let maxAnyStuckSec = 0;

  const trackAgent = (anim, actualMoveSpeed, frozen, idx, arr) => {
    const movingPose = anim.mode === 'walk' || anim.mode === 'run';
    if (movingPose && (frozen || actualMoveSpeed < 0.15)) {
      arr[idx] += dt;
      if (arr[idx] > maxAnyStuckSec) maxAnyStuckSec = arr[idx];
    } else {
      arr[idx] = 0;
    }
  };

  for (let step = 0; step < totalSteps; step++) {
    const inCutscene = cutsceneWindows.some((w) => step >= w.start && step < w.end);

    if (inCutscene) {
      // During cutscenes world simulation freezes and cast poses are idle
      player.speed = 0;
      player.animSpeed = 0;
      computeAnimFromSpeed(playerAnim, player.animSpeed, false);
      if ((playerAnim.mode === 'walk' || playerAnim.mode === 'run')) {
        playerStuckSec += dt;
        maxAnyStuckSec = Math.max(maxAnyStuckSec, playerStuckSec);
      } else {
        playerStuckSec = 0;
      }

      for (let i = 0; i < peds.pool.length; i++) {
        computeAnimFromSpeed(pedAnims[i], peds.pool[i].animSpeed, true);
        trackAgent(pedAnims[i], 0, true, i, pedStuckSec);
      }
      for (let i = 0; i < police.officers.length; i++) {
        computeAnimFromSpeed(officerAnims[i], police.officers[i].animSpeed, true);
        trackAgent(officerAnims[i], 0, true, i, officerStuckSec);
      }
      for (let i = 0; i < actors.hostiles.length; i++) {
        computeAnimFromSpeed(hostileAnims[i], actors.hostiles[i].animSpeed, true);
        trackAgent(hostileAnims[i], 0, true, i, hostileStuckSec);
      }
      continue;
    }

    // Exercise walking, sprinting, stopping, and obstacle contact on player
    const phase = step % 600;
    const input = {
      moveX: phase < 240 ? 0 : phase < 360 ? 1 : 0,
      moveY: phase < 180 ? 1 : 0,
      sprint: phase >= 60 && phase < 140,
      aim: false,
      lookDeltaYaw: phase === 250 ? 0.4 : 0,
      lookDeltaPitch: 0,
    };

    const px0 = player.x;
    const pz0 = player.z;
    stepPlayerOnFoot(player, input, dt, car, colliders, null, police);
    const pRealSpd = Math.hypot(player.x - px0, player.z - pz0) / dt;
    computeAnimFromSpeed(playerAnim, player.animSpeed, false);
    if ((playerAnim.mode === 'walk' || playerAnim.mode === 'run') && pRealSpd < 0.15) {
      playerStuckSec += dt;
      maxAnyStuckSec = Math.max(maxAnyStuckSec, playerStuckSec);
    } else {
      playerStuckSec = 0;
    }

    const pedPrev = peds.pool.map((p) => ({ x: p.x, z: p.z, active: p.active }));
    stepPedestrians(peds, dt, player, colliders, car, player, null);
    for (let i = 0; i < peds.pool.length; i++) {
      const p = peds.pool[i];
      if (!p.active || p.state === 'DOWNED') { pedStuckSec[i] = 0; continue; }
      const realSpd = pedPrev[i].active ? Math.hypot(p.x - pedPrev[i].x, p.z - pedPrev[i].z) / dt : p.animSpeed;
      computeAnimFromSpeed(pedAnims[i], p.animSpeed, false);
      trackAgent(pedAnims[i], p.isLodFar ? p.animSpeed : realSpd, false, i, pedStuckSec);
    }

    const offPrev = police.officers.map((o) => ({ x: o.x, z: o.z, active: o.active }));
    stepPolice(police, dt, wanted, player, car, colliders, null, null, peds);
    for (let i = 0; i < police.officers.length; i++) {
      const o = police.officers[i];
      if (!o.active || o.state === 'DOWNED') { officerStuckSec[i] = 0; continue; }
      const realSpd = offPrev[i].active ? Math.hypot(o.x - offPrev[i].x, o.z - offPrev[i].z) / dt : o.animSpeed;
      computeAnimFromSpeed(officerAnims[i], o.animSpeed, false);
      trackAgent(officerAnims[i], realSpd, false, i, officerStuckSec);
    }

    const hosPrev = actors.hostiles.map((h) => ({ x: h.x, z: h.z, active: h.active }));
    stepHostileShootback({ dt, actors, player, combat, buildingBoxes: colliders.boxes, colliders, activeCar: car });
    for (let i = 0; i < actors.hostiles.length; i++) {
      const h = actors.hostiles[i];
      if (!h.active || h.state === 'DOWNED') { hostileStuckSec[i] = 0; continue; }
      const realSpd = hosPrev[i].active ? Math.hypot(h.x - hosPrev[i].x, h.z - hosPrev[i].z) / dt : h.animSpeed;
      computeAnimFromSpeed(hostileAnims[i], h.animSpeed, false);
      trackAgent(hostileAnims[i], realSpd, false, i, hostileStuckSec);
    }
  }

  assert.ok(maxAnyStuckSec <= 0.2, `Agent remained in walk/run animation too long (${maxAnyStuckSec.toFixed(3)}s) while stopped/frozen`);
});
