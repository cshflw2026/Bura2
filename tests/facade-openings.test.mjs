import test from 'node:test';
import assert from 'node:assert/strict';

import { createRoadGraph } from '../src/road-graph.js';
import { generateDistrictLayout } from '../src/district-layout.js';
import { getBuildingWallFaces } from '../src/facade-rules.js';
import {
  KIT_OPENINGS,
  FACADE_OPENING_MARGIN_M,
  auditFacadeAgainstBakedOpenings,
} from '../src/kit-openings.js';

const TEST_SEEDS = [19730517, 101, 4242, 99991, 20261202];

test('kit-openings covers all 7 building kits and 4 faces with valid normalized bounds', () => {
  const models = ['bSubA', 'bSubB', 'bSubC', 'bSubD', 'bComA', 'bComD', 'bComF'];
  const sides = ['front', 'back', 'right', 'left'];
  for (const m of models) {
    assert.ok(KIT_OPENINGS[m], `Missing KIT_OPENINGS entry for ${m}`);
    for (const s of sides) {
      const list = KIT_OPENINGS[m][s];
      assert.ok(Array.isArray(list), `Missing ${m}.${s} openings array`);
      for (const op of list) {
        assert.ok(op.u0 >= 0 && op.u1 <= 1 && op.u0 < op.u1);
        assert.ok(op.y0 >= 0 && op.y1 <= 1 && op.y0 < op.y1);
      }
    }
  }
});

test('no placed facade window, shutter, balcony, AC box, sign, or pipe sits within 0.3 m of baked kit openings or awnings across 5 seeds', () => {
  let totalOverlaps = 0;
  const seedCounts = [];
  for (const seed of TEST_SEEDS) {
    const graph = createRoadGraph(seed);
    const layout = generateDistrictLayout(graph, seed);
    const overlaps = auditFacadeAgainstBakedOpenings(
      layout.buildings,
      layout.details,
      getBuildingWallFaces,
      FACADE_OPENING_MARGIN_M
    );
    totalOverlaps += overlaps.length;
    seedCounts.push(`${seed}:${overlaps.length}`);
  }
  assert.equal(
    totalOverlaps,
    0,
    `Found ${totalOverlaps} facade overlaps with baked openings (${seedCounts.join(', ')})`
  );
});
