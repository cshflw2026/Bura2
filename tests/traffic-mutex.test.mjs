import test from 'node:test';
import assert from 'node:assert/strict';

import { SAVE_SEED } from '../src/rng.js';
import { createRoadGraph } from '../src/road-graph.js';
import {
  createIntersectionMutexState,
  stepIntersectionMutex,
  tryEnterIntersection,
  releaseIntersection,
} from '../src/traffic-mutex.js';
import {
  TRAFFIC_CONFIG,
  createTrafficState,
  seedInitialTraffic,
  stepTraffic,
} from '../src/traffic.js';
import { createCarState } from '../src/physics.js';
import { createPlayerState } from '../src/player.js';

test('4-way intersection mutex prevents >=2 cars inside simultaneously and resolves 10,000 steps without deadlock', () => {
  const graph = createRoadGraph(SAVE_SEED);
  const mutex = createIntersectionMutexState(graph, 4.5);
  const nodeId = 'n_1_2'; // 4-way interior intersection
  const node = graph.nodeById.get(nodeId);

  // 4 cars approaching from N, S, E, W simultaneously
  const approaches = node.inEdgeIds.map((eid, idx) => {
    const e = graph.edgeById.get(eid);
    return { id: idx, edge: e, dist: 1.5, state: 'WAIT', crossLeft: 0 };
  });

  let totalCrossings = 0;
  for (let step = 0; step < 10000; step++) {
    stepIntersectionMutex(mutex, 1 / 60);
    let insideCount = 0;

    for (const v of approaches) {
      if (v.state === 'CROSSING') {
        v.crossLeft -= 1 / 60;
        if (v.crossLeft <= 0) {
          releaseIntersection(mutex, nodeId, v.id);
          v.state = 'WAIT';
          v.dist = 1.0 + (step % 4) * 0.25;
          totalCrossings += 1;
        } else {
          insideCount += 1;
        }
      } else {
        v.dist = Math.max(0, v.dist - 0.15);
        if (v.dist <= 0.2 && tryEnterIntersection(mutex, nodeId, v.id)) {
          v.state = 'CROSSING';
          v.crossLeft = 0.8;
          insideCount += 1;
        }
      }
    }

    assert.ok(insideCount <= 1, `Two cars entered intersection ${nodeId} simultaneously at step ${step}`);
  }
  assert.ok(totalCrossings >= 150, `Expected smooth throughput without deadlock, got ${totalCrossings} crossings`);
});

test('graph traffic spawns across district intersections without deadlock or overlapping', () => {
  const graph = createRoadGraph(SAVE_SEED);
  const car = createCarState();
  car.x = 195;
  car.z = 0;
  const player = createPlayerState();
  player.visible = false;

  const traffic = createTrafficState(SAVE_SEED, graph);
  seedInitialTraffic(traffic, { x: 195, z: 0 }, car, player);

  for (let step = 0; step < 4000; step++) {
    stepTraffic(traffic, 1 / 30, { x: 195, z: Math.sin(step * 0.005) * 140 }, car, player, null);
    for (const [, slot] of traffic.mutex.slots) {
      if (slot.occupantId !== null) {
        const occ = traffic.pool[slot.occupantId];
        assert.ok(occ && occ.active && occ.holdingNodeId === slot.nodeId);
      }
    }
    assert.ok(traffic.activeCount >= 4 && traffic.activeCount <= TRAFFIC_CONFIG.poolSize);
  }
});
