import test from 'node:test';
import assert from 'node:assert/strict';
import { SAVE_SEED } from '../src/rng.js';
import { DEFAULT_ROAD_GRAPH } from '../src/road-graph.js';
import { generateDistrictLayout } from '../src/district-layout.js';
import {
  CHUNK_CONFIG,
  CHUNK_LOD,
  assignDistrictToChunks,
  createPureFrustumTester,
  selectChunkVisibility,
} from '../src/world-chunks.js';

test('every building and prop belongs to strictly one 128m chunk', () => {
  const layout = generateDistrictLayout(DEFAULT_ROAD_GRAPH, SAVE_SEED);
  const { chunks, membership } = assignDistrictToChunks(layout, CHUNK_CONFIG.size);

  assert.ok(chunks.length >= 12, `expected >= 12 chunks, got ${chunks.length}`);

  const assertUnique = (items, memArr, propKey) => {
    const seen = new Set();
    let chunkTotal = 0;
    for (let i = 0; i < items.length; i++) {
      assert.equal(typeof memArr[i], 'string');
      assert.ok(memArr[i].startsWith('c_'));
    }
    for (const c of chunks) {
      for (const item of c[propKey]) {
        assert.equal(seen.has(item), false, `duplicate ${propKey} in chunk ${c.id}`);
        seen.add(item);
        chunkTotal += 1;
      }
    }
    assert.equal(chunkTotal, items.length, `${propKey} count mismatch across chunks`);
    assert.equal(seen.size, items.length);
  };

  assertUnique(layout.buildings, membership.buildings, 'buildings');
  assertUnique(layout.palms, membership.palms, 'palms');
  assertUnique(layout.planters, membership.planters, 'planters');
  assertUnique(layout.cypresses, membership.cypresses, 'cypresses');
  assertUnique(layout.lamps, membership.lamps, 'lamps');
  assertUnique(layout.bollards, membership.bollards, 'bollards');
  assertUnique(layout.rocks, membership.rocks, 'rocks');
});

test('chunk visibility selection is deterministic and never exceeds 12 visible chunks across district path', () => {
  const layout = generateDistrictLayout(DEFAULT_ROAD_GRAPH, SAVE_SEED);
  const { chunks } = assignDistrictToChunks(layout, CHUNK_CONFIG.size);
  const frustum = createPureFrustumTester(60, 844 / 390, 0.25, 250);

  // Determinism check for identical camera pose
  frustum.setFromCamera(193.25, 2.35, 116.5, 194.5, 1.6, 82.0);
  const run1 = selectChunkVisibility(chunks, 193.25, 2.35, 116.5, frustum.intersectsBox);
  const snap1 = chunks.map((c) => `${c.id}:${c.lod}`);

  frustum.setFromCamera(193.25, 2.35, 116.5, 194.5, 1.6, 82.0);
  const run2 = selectChunkVisibility(chunks, 193.25, 2.35, 116.5, frustum.intersectsBox);
  const snap2 = chunks.map((c) => `${c.id}:${c.lod}`);

  assert.deepEqual(run1, run2);
  assert.deepEqual(snap1, snap2);

  // Scripted camera sweep over all avenues, cross streets, and 8 headings
  const xs = [-2, 100, 195, 290, 390];
  const zs = [-305, -200, -100, 0, 100, 200, 305];
  let maxVisible = 0;
  let sawNear = false;
  let sawFar = false;

  for (const x of xs) {
    for (const z of zs) {
      for (let d = 0; d < 8; d++) {
        const yaw = (d * Math.PI) / 4;
        const lx = x + Math.sin(yaw) * 30;
        const lz = z + Math.cos(yaw) * 30;
        frustum.setFromCamera(x, 2.5, z, lx, 1.4, lz);
        const res = selectChunkVisibility(chunks, x, 2.5, z, frustum.intersectsBox);
        if (res.visibleCount > maxVisible) maxVisible = res.visibleCount;
        if (res.nearCount > 0) sawNear = true;
        if (res.farCount > 0) sawFar = true;
        assert.ok(
          res.visibleCount <= 12,
          `Too many chunks (${res.visibleCount}) at (${x}, ${z}) yaw=${yaw.toFixed(2)}`
        );
      }
    }
  }
  assert.ok(maxVisible >= 4 && maxVisible <= 12, `unexpected maxVisible=${maxVisible}`);
  assert.equal(sawNear, true);
  assert.equal(sawFar, true);
});

test('selectChunkVisibility runs well under 0.1 ms per frame with all density props active', () => {
  const layout = generateDistrictLayout(DEFAULT_ROAD_GRAPH, SAVE_SEED);
  const { chunks } = assignDistrictToChunks(layout, CHUNK_CONFIG.size);
  const frustum = createPureFrustumTester(60, 844 / 390, 0.25, 250);
  frustum.setFromCamera(193.25, 2.35, 116.5, 194.5, 1.6, 82.0);
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < 5000; i++) {
    selectChunkVisibility(chunks, 193.25, 2.35, 116.5, frustum.intersectsBox);
  }
  const perCallMs = Number(process.hrtime.bigint() - t0) / 5000 / 1e6;
  assert.ok(perCallMs < 0.1, `selectChunkVisibility took ${perCallMs.toFixed(4)} ms/frame`);
});
