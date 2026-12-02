import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DISTRICT_BOUNDS,
  createRoadGraph,
  findShortestPath,
  getGraphGroundHeightAt,
  isPointInPolyList,
} from '../src/road-graph.js';

test('road graph builds deterministically from seed and covers ~640m x 420m district', () => {
  const gA = createRoadGraph(19730517);
  const gB = createRoadGraph(19730517);

  assert.equal(gA.nodes.length, gB.nodes.length);
  assert.equal(gA.edges.length, gB.edges.length);
  assert.equal(gA.blocks.length, gB.blocks.length);
  assert.deepEqual(gA.spawns, gB.spawns);

  const width = DISTRICT_BOUNDS.maxX - DISTRICT_BOUNDS.minX;
  const length = DISTRICT_BOUNDS.maxZ - DISTRICT_BOUNDS.minZ;
  assert.equal(width, 420);
  assert.equal(length, 640);
});

test('road graph has >=12 intersections, zero dead ends, and single connected component', () => {
  const g = createRoadGraph();
  assert.ok(g.nodes.length >= 12, `Expected >= 12 nodes, got ${g.nodes.length}`);

  for (const n of g.nodes) {
    assert.ok(n.degree >= 2, `Dead-end node ${n.id} has degree ${n.degree}`);
    assert.equal(n.outEdgeIds.length, n.degree);
    assert.equal(n.inEdgeIds.length, n.degree);
  }

  const visited = new Set([g.nodes[0].id]);
  const queue = [g.nodes[0].id];
  while (queue.length > 0) {
    const id = queue.shift();
    const node = g.nodeById.get(id);
    for (const eid of node.outEdgeIds) {
      const e = g.edgeById.get(eid);
      if (!visited.has(e.to)) {
        visited.add(e.to);
        queue.push(e.to);
      }
    }
  }
  assert.equal(visited.size, g.nodes.length, 'Road graph must be a single connected component');

  const path = findShortestPath(g, 'n_0_0', 'n_2_4');
  assert.ok(path && path.distance >= 900);
});

test('building block cores never overlap roads and all graph spawns sit on valid ground', () => {
  const g = createRoadGraph();

  for (const blk of g.blocks) {
    for (const road of g.drivablePolys) {
      const overlapX = blk.buildMinX < road.maxX && blk.buildMaxX > road.minX;
      const overlapZ = blk.buildMinZ < road.maxZ && blk.buildMaxZ > road.minZ;
      assert.equal(overlapX && overlapZ, false, `Block ${blk.id} overlaps road ${road.kind}`);
    }
  }

  assert.equal(isPointInPolyList(g.spawns.player.x, g.spawns.player.z, g.walkablePolys, 0.35), true);
  assert.equal(isPointInPolyList(g.spawns.bustedRespawn.x, g.spawns.bustedRespawn.z, g.walkablePolys, 0.35), true);
  assert.equal(isPointInPolyList(g.spawns.car.x, g.spawns.car.z, g.drivablePolys, 1.0), true);
  assert.equal(isPointInPolyList(g.spawns.firstPickup.x, g.spawns.firstPickup.z, g.drivablePolys, 1.0), true);

  assert.equal(getGraphGroundHeightAt(g, -7.0, 250.0), 0.12);
  assert.equal(getGraphGroundHeightAt(g, 195.0, 0.0), 0.0);
  assert.equal(getGraphGroundHeightAt(g, -15.0, 0.0), null);
});
