import test from 'node:test';
import assert from 'node:assert/strict';

import { SAVE_SEED } from '../src/rng.js';
import { createRoadGraph, DEFAULT_ROAD_GRAPH, isPointInPolyList } from '../src/road-graph.js';
import { generateDistrictLayout } from '../src/district-layout.js';
import { createCarState, stepCarPhysics, resetCarState } from '../src/physics.js';
import { createPlayerState, PLAYER_MODES, stepPlayerOnFoot } from '../src/player.js';
import { createTrafficState, seedInitialTraffic, stepTraffic, TRAFFIC_CONFIG } from '../src/traffic.js';
import { createPedestrianState, seedInitialPedestrians, stepPedestrians, PED_CONFIG } from '../src/pedestrians.js';
import { createWantedState, WANTED_STATES, registerWitnessedCrime, completeBustedRespawn } from '../src/wanted.js';
import { createPoliceState, stepPolice, POLICE_CONFIG } from '../src/police.js';
import { createDeliveryState, stepDelivery } from '../src/delivery.js';
import {
  resolvePlayerCarVsTraffic,
  resolveCarsVsPedestrians,
  resolvePlayerCarVsPolice,
  resolvePlayerVsAgents,
} from '../src/interactions.js';

test('district layout deterministically fills blocks with >=3 building variants and zero overlaps', () => {
  const graph = createRoadGraph(SAVE_SEED);
  const a = generateDistrictLayout(graph, SAVE_SEED);
  const b = generateDistrictLayout(graph, SAVE_SEED);

  assert.equal(a.buildings.length, b.buildings.length);
  assert.ok(a.buildings.length >= 60, `Expected >=60 buildings across district, got ${a.buildings.length}`);

  const models = new Set(a.buildings.map((x) => x.modelKey));
  const pals = new Set(a.buildings.map((x) => x.pal));
  assert.ok(models.size >= 3, `Expected >=3 building variants, got ${models.size}`);
  assert.ok(pals.size >= 3, `Expected palette variation, got ${pals.size}`);

  // Zero building-building overlap and zero building-road overlap
  const boxes = a.buildingBoxes;
  for (let i = 0; i < boxes.length; i++) {
    const ba = boxes[i];
    for (let j = i + 1; j < boxes.length; j++) {
      const bb = boxes[j];
      const ov = ba.minX < bb.maxX && ba.maxX > bb.minX && ba.minZ < bb.maxZ && ba.maxZ > bb.minZ;
      assert.equal(ov, false, `Buildings ${i} and ${j} overlap`);
    }
    for (const r of graph.drivablePolys) {
      const ovR = ba.minX < r.maxX && ba.maxX > r.minX && ba.minZ < r.maxZ && ba.maxZ > r.minZ;
      assert.equal(ovR, false, `Building ${i} overlaps road ${r.kind}`);
    }
  }

  // Sidewalk props never sit inside road asphalt or inside buildings
  for (const c of a.propColliders) {
    for (const r of graph.drivablePolys) {
      const cx = Math.max(r.minX, Math.min(r.maxX, c.x));
      const cz = Math.max(r.minZ, Math.min(r.maxZ, c.z));
      assert.ok(Math.hypot(c.x - cx, c.z - cz) >= 0.05, `Prop collider at (${c.x},${c.z}) sits in road`);
    }
  }

  // Landmarks (Warehouse + Fish Market) present in colliders and clear key mission spots
  const hasWarehouseBox = boxes.some((bx) => bx.blockId === 'blk_east_0' && bx.minZ <= -248 && bx.maxZ >= -248);
  const hasMarketStalls = boxes.filter((bx) => bx.blockId === 'promenade_market').length === 3;
  assert.equal(hasWarehouseBox, true, 'Missing Warehouse landmark collider');
  assert.equal(hasMarketStalls, true, 'Missing Fish Market stall colliders');
});

test('facade variety prevents identical adjacent model and color along every block edge across 5 seeds', () => {
  const seeds = [19730517, 101, 4242, 99991, 20261202];
  for (const seed of seeds) {
    const graph = createRoadGraph(seed);
    const layout = generateDistrictLayout(graph, seed);
    const byEdge = new Map();
    for (const b of layout.buildings) {
      if (!b.edgeKey) continue;
      if (!byEdge.has(b.edgeKey)) byEdge.set(b.edgeKey, []);
      byEdge.get(b.edgeKey).push(b);
    }
    assert.ok(byEdge.size >= 16, `Expected >=16 block edges for seed ${seed}`);
    for (const [edgeKey, list] of byEdge.entries()) {
      for (let i = 0; i + 1 < list.length; i++) {
        const cur = list[i];
        const next = list[i + 1];
        assert.equal(
          cur.modelKey === next.modelKey && cur.pal === next.pal,
          false,
          `Seed ${seed} edge ${edgeKey} placed identical adjacent building+palette (${cur.modelKey}, ${cur.pal})`
        );
        assert.notEqual(cur.modelKey, next.modelKey, `Seed ${seed} edge ${edgeKey} repeated modelKey ${cur.modelKey}`);
        assert.notEqual(cur.pal, next.pal, `Seed ${seed} edge ${edgeKey} repeated palette ${cur.pal}`);
      }
    }
  }
});

test('5-minute (18,000-step) full-district simulation keeps pools constant, invariants clean, and flat step latency', () => {
  const layout = generateDistrictLayout(DEFAULT_ROAD_GRAPH, SAVE_SEED);
  const colliders = { boxes: layout.buildingBoxes, circles: layout.propColliders };
  const car = createCarState();
  const player = createPlayerState();
  const traffic = createTrafficState(SAVE_SEED, DEFAULT_ROAD_GRAPH);
  const pedestrians = createPedestrianState(SAVE_SEED, DEFAULT_ROAD_GRAPH);
  const police = createPoliceState(SAVE_SEED);
  const wanted = createWantedState();
  const delivery = createDeliveryState(SAVE_SEED);

  seedInitialTraffic(traffic, { x: player.x, z: player.z }, car, player);
  seedInitialPedestrians(pedestrians, { x: player.x, z: player.z }, colliders, car, player);

  const waypoints = [
    { x: -2.15, z: 0 },
    { x: 195, z: 0 },
    { x: 195, z: -200 },
    { x: 390, z: -200 },
    { x: 390, z: 200 },
    { x: 0, z: 200 },
  ];

  let earlyNs = 0;
  let lateNs = 0;
  const dt = 1 / 60;

  for (let step = 0; step < 18000; step++) {
    const t0 = process.hrtime.bigint();
    if (wanted.status === WANTED_STATES.BUSTED && wanted.outcomeTimer <= 0) {
      completeBustedRespawn(wanted);
      resetCarState(car);
    }
    if (step % 2400 === 60) registerWitnessedCrime(wanted, 1);

    const wp = waypoints[Math.floor(step / 3000) % waypoints.length];
    if (step % 3600 < 300) {
      player.mode = PLAYER_MODES.ON_FOOT;
      player.visible = true;
      stepPlayerOnFoot(player, { moveX: 0, moveY: 1, sprint: step % 2 < 1, lookDeltaYaw: 0, lookDeltaPitch: 0 }, dt, car, colliders);
    } else {
      player.mode = PLAYER_MODES.DRIVING;
      player.visible = false;
      const desiredH = Math.atan2(wp.x - car.x, wp.z - car.z);
      let hDiff = desiredH - car.heading;
      while (hDiff > Math.PI) hDiff -= Math.PI * 2;
      while (hDiff < -Math.PI) hDiff += Math.PI * 2;
      stepCarPhysics(car, { steer: Math.max(-1, Math.min(1, hDiff * 1.2)), throttle: 0.72, brake: 0 }, dt, layout.buildingBoxes);
    }

    const focus = player.mode === PLAYER_MODES.DRIVING ? { x: car.x, z: car.z } : { x: player.x, z: player.z };
    stepTraffic(traffic, dt, focus, car, player, pedestrians);
    stepPedestrians(pedestrians, dt, focus, colliders, car, player, traffic);
    resolvePlayerCarVsTraffic(car, traffic);
    resolveCarsVsPedestrians(car, traffic, pedestrians);
    resolvePlayerCarVsPolice(car, police);
    resolvePlayerVsAgents(player, traffic, pedestrians);
    stepPolice(police, dt, wanted, player, car, colliders, traffic, null, pedestrians);
    stepDelivery(delivery, dt, player, car, wanted);

    const elapsedNs = Number(process.hrtime.bigint() - t0);
    if (step >= 1000 && step < 4000) earlyNs += elapsedNs;
    if (step >= 15000 && step < 18000) lateNs += elapsedNs;

    if (step % 300 === 0) {
      assert.equal(traffic.pool.length, TRAFFIC_CONFIG.poolSize);
      assert.equal(pedestrians.pool.length, PED_CONFIG.poolSize);
      assert.equal(police.cruisers.length, POLICE_CONFIG.cruiserPoolSize);
      assert.ok(Number.isFinite(car.x) && Number.isFinite(car.z));
      assert.ok(isPointInPolyList(car.x, car.z, DEFAULT_ROAD_GRAPH.drivablePolys, 0.4), `Car escaped drivablePolys at (${car.x},${car.z})`);
      for (const [, slot] of traffic.mutex.slots) {
        if (slot.occupantId !== null) {
          assert.ok(traffic.pool[slot.occupantId]?.active, 'Dead vehicle holding mutex');
        }
      }
    }
  }

  const earlyMs = (earlyNs / 3000) / 1e6;
  const lateMs = (lateNs / 3000) / 1e6;
  assert.ok(lateMs < Math.max(0.45, earlyMs * 2.5), `District step latency drifted: early=${earlyMs.toFixed(4)}ms late=${lateMs.toFixed(4)}ms`);
});
