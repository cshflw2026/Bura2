import test from 'node:test';
import assert from 'node:assert/strict';

import { createRoadGraph, isPointInPolyList } from '../src/road-graph.js';
import { generateDistrictLayout } from '../src/district-layout.js';
import { computeBlockOccupancyGrid, OCCUPANCY_CELL_SIZE } from '../src/district-occupancy.js';
import { estimateTextureMemoryBytes } from '../src/district-ground.js';
import { computeWindAmplitudes, computeTierCounts } from '../src/district-facades.js';
import { QUALITY_SPECS } from '../src/quality.js';
import { SAFETY_NO_PROP_CIRCLES } from '../src/district-furniture.js';
import { createPedestrianState, seedInitialPedestrians, stepPedestrians } from '../src/pedestrians.js';
import { createTrafficState, seedInitialTraffic } from '../src/traffic.js';

import { MAX_COLLIDERS_PER_CHUNK } from '../src/district-props.js';

const TEST_SEEDS = [19730517, 101, 4242, 99991, 20261202];

test('4 m occupancy grid deterministically evaluates all 12 blocks across 5 seeds', () => {
  assert.equal(OCCUPANCY_CELL_SIZE, 4.0);
  for (const seed of TEST_SEEDS) {
    const graph = createRoadGraph(seed);
    const layout = generateDistrictLayout(graph, seed);
    const occA = computeBlockOccupancyGrid(graph, layout);
    const occB = computeBlockOccupancyGrid(graph, layout);

    assert.equal(occA.totalCells, occB.totalCells);
    assert.equal(occA.occupiedCells, occB.occupiedCells);
    assert.equal(occA.perBlock.length, graph.blocks.length);
    assert.ok(occA.totalCells > 10000);
    assert.ok(occA.emptyRatio <= 0.25, `Seed ${seed} emptyRatio ${(occA.emptyRatio * 100).toFixed(2)}% > 25%`);
    assert.ok(layout.details.squares.length >= 3, `Seed ${seed} missing town squares`);
    assert.ok(layout.details.courtyards.length >= 80, `Seed ${seed} too few courtyards`);
    assert.ok(layout.details.parkedCars.length >= 12, `Seed ${seed} too few parked cars (${layout.details.parkedCars.length})`);
    assert.ok(layout.details.benches.length >= 100, `Seed ${seed} too few benches`);
    assert.ok(layout.details.bins.length >= 20, `Seed ${seed} too few waste bins`);
    assert.ok(layout.details.hydrants.length >= 20, `Seed ${seed} too few hydrants`);
    assert.ok(layout.details.signPoles.length >= 20, `Seed ${seed} too few sign poles`);
    assert.ok(layout.details.awnings.length >= 100, `Seed ${seed} too few shop awnings`);
    assert.ok(layout.details.laundryLines.length >= 30, `Seed ${seed} too few laundry lines (${layout.details.laundryLines.length})`);
    assert.ok(layout.details.balconies.length >= 60, `Seed ${seed} too few balconies (${layout.details.balconies.length})`);
    assert.ok(layout.details.shutters.length >= 120, `Seed ${seed} too few shutters (${layout.details.shutters.length})`);
    assert.ok(layout.details.chimneys.length >= 60, `Seed ${seed} too few chimneys (${layout.details.chimneys.length})`);
    for (const ln of layout.details.laundryLines) {
      assert.ok(ln.span >= 5.6 && ln.span <= 14.0, `Laundry span out of range: ${ln.span}`);
      assert.ok(ln.y >= 4.6 && ln.y <= 6.2, `Laundry height out of range: ${ln.y}`);
      assert.ok(ln.panels.length >= 3 && ln.panels.length <= 5, `Laundry panels out of range: ${ln.panels.length}`);
    }
    const variants = new Set(layout.details.pavingTiles.map((t) => t.variant));
    const rots = new Set(layout.details.pavingTiles.map((t) => Math.round((t.rotY || 0) / (Math.PI * 0.5)) % 4));
    assert.ok(variants.size >= 3, `Seed ${seed} needs >= 3 paving variants (got ${variants.size})`);
    assert.ok(rots.size >= 4, `Seed ${seed} needs 0/90/180/270 paving rotations`);
    assert.ok(layout.details.roadWear.length >= 40, `Seed ${seed} missing road wear patches/cracks`);
    for (const [chunkId, count] of layout.details.chunkColliderCounts.entries()) {
      assert.ok(count <= MAX_COLLIDERS_PER_CHUNK, `Chunk ${chunkId} exceeded ${MAX_COLLIDERS_PER_CHUNK} colliders (${count})`);
    }
  }
});

test('estimated scene GPU texture budget stays under 150 MB and max asset dim <= 1024 px', () => {
  const descriptors = [
    // Character skin variations (14 x 1024x1024)
    ...Array.from({ length: 14 }, (_, i) => ({ name: `charSkin_${i}`, width: 1024, height: 1024, channels: 4, mipmaps: true })),
    // Car paint & kit colormaps (19 x 512x512)
    ...Array.from({ length: 19 }, (_, i) => ({ name: `carAndCity_${i}`, width: 512, height: 512, channels: 4, mipmaps: true })),
    // Asphalt + promenade + sidewalk + paving atlas color & bump maps (6 x 512x512)
    ...Array.from({ length: 6 }, (_, i) => ({ name: `groundTex_${i}`, width: 512, height: 512, channels: 4, mipmaps: true })),
    // Seawall (256x256), clean asphalt (128x128), signs/FX
    { name: 'seawall', width: 256, height: 256, channels: 4, mipmaps: true },
    { name: 'cleanAsphalt', width: 128, height: 128, channels: 4, mipmaps: true },
    // Shadow map render target (2048x2048) + PMREM (256x256)
    { name: 'shadowMap', width: 2048, height: 2048, channels: 4, mipmaps: false, isRenderTarget: true },
    { name: 'pmrem', width: 256, height: 256, channels: 4, mipmaps: true, isRenderTarget: true },
  ];
  const audit = estimateTextureMemoryBytes(descriptors);
  assert.ok(audit.maxAssetDim <= 1024, `Max asset texture dimension ${audit.maxAssetDim} > 1024`);
  assert.ok(audit.totalMB < 150, `Estimated VRAM ${audit.totalMB.toFixed(2)} MB >= 150 MB`);
});

test('wind amplitudes keep laundry static on Low while scaling foliage and cloth on Medium/High', () => {
  const low = computeWindAmplitudes('low');
  const med = computeWindAmplitudes('medium');
  const high = computeWindAmplitudes('high');
  assert.equal(low.laundryAmp, 0);
  assert.ok(low.foliageAmp > 0 && low.foliageAmp < med.foliageAmp);
  assert.ok(med.laundryAmp > 0 && med.laundryAmp < high.laundryAmp);
  assert.equal(high.laundryAmp, 1.0);
  assert.equal(high.foliageAmp, 1.0);
});

test('all bumpable props register colliders with zero overlap on roads, crosswalks, or safety zones', () => {
  for (const seed of TEST_SEEDS) {
    const graph = createRoadGraph(seed);
    const layout = generateDistrictLayout(graph, seed);
    const d = layout.details;

    // Every bumpable prop has a collider in buildingBoxes / propColliders
    const boxCountExpected = layout.buildings.length + 3 + d.courtyardWalls.length + d.parkedCars.length;
    assert.ok(layout.buildingBoxes.length >= boxCountExpected);

    const hasCircleNear = (x, z) => {
      for (let i = 0; i < layout.propColliders.length; i++) {
        const c = layout.propColliders[i];
        if (Math.hypot(c.x - x, c.z - z) < 0.05) return true;
      }
      return false;
    };
    for (const f of d.fountains) assert.ok(hasCircleNear(f.x, f.z), 'Fountain missing collider');
    for (const b of d.benches) assert.ok(hasCircleNear(b.x, b.z), 'Bench missing collider');
    for (const t of d.tables) assert.ok(hasCircleNear(t.x, t.z), 'Table missing collider');
    for (const p of d.extraPlanters) assert.ok(hasCircleNear(p.x, p.z), 'Planter missing collider');
    for (const bin of d.bins) assert.ok(hasCircleNear(bin.x, bin.z), 'Bin missing collider');
    for (const h of d.hydrants) assert.ok(hasCircleNear(h.x, h.z), 'Hydrant missing collider');
    for (const sp of d.signPoles) assert.ok(hasCircleNear(sp.x, sp.z), 'SignPole missing collider');

    // No prop circle sits on drivable roads, crosswalks, or safety centers
    for (const c of d.propCircles) {
      assert.ok(!isPointInPolyList(c.x, c.z, graph.drivablePolys, -0.1), `Prop circle on road (${c.x}, ${c.z})`);
      for (const cw of graph.crosswalks) {
        const inCw = c.x >= cw.minX - 0.5 && c.x <= cw.maxX + 0.5 && c.z >= cw.minZ - 0.5 && c.z <= cw.maxZ + 0.5;
        assert.ok(!inCw, `Prop circle overlaps crosswalk (${c.x}, ${c.z})`);
      }
      for (const sz of SAFETY_NO_PROP_CIRCLES) {
        assert.ok(Math.hypot(c.x - sz.x, c.z - sz.z) >= 2.0, `Prop circle intrudes safety center (${sz.x}, ${sz.z})`);
      }
    }

    // No parked car or courtyard wall touches drivable road or safety zone centers
    for (const box of [...d.courtyardWalls, ...d.parkedCarBoxes]) {
      for (const poly of graph.drivablePolys) {
        const ov = box.minX < poly.maxX && box.maxX > poly.minX && box.minZ < poly.maxZ && box.maxZ > poly.minZ;
        assert.ok(!ov, `Prop box overlaps drivable road`);
      }
    }
  }
});

test('all interior blocks stay >= 85% walkably connected (BFS) and pedestrians do not get trapped', () => {
  const graph = createRoadGraph(19730517);
  const layout = generateDistrictLayout(graph, 19730517);
  const boxes = layout.buildingBoxes;
  const step = 2.0;

  for (const blk of graph.blocks) {
    if (blk.isEdgeStrip) continue;
    const cols = Math.floor((blk.maxX - blk.minX) / step);
    const rows = Math.floor((blk.maxZ - blk.minZ) / step);
    const open = new Uint8Array(cols * rows);
    let openCount = 0;
    const queue = [];
    const visited = new Uint8Array(cols * rows);

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = blk.minX + (c + 0.5) * step;
        const z = blk.minZ + (r + 0.5) * step;
        let blocked = false;
        for (let b = 0; b < boxes.length; b++) {
          const bb = boxes[b];
          if (x >= bb.minX - 0.35 && x <= bb.maxX + 0.35 && z >= bb.minZ - 0.35 && z <= bb.maxZ + 0.35) {
            blocked = true;
            break;
          }
        }
        const idx = r * cols + c;
        if (!blocked) {
          open[idx] = 1;
          openCount += 1;
          if (r === 0 || r === rows - 1 || c === 0 || c === cols - 1) {
            visited[idx] = 1;
            queue.push(idx);
          }
        }
      }
    }

    let head = 0;
    while (head < queue.length) {
      const idx = queue[head++];
      const r = Math.floor(idx / cols);
      const c = idx % cols;
      const nbrs = [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]];
      for (const [nr, nc] of nbrs) {
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
        const nIdx = nr * cols + nc;
        if (!open[nIdx] || visited[nIdx]) continue;
        visited[nIdx] = 1;
        queue.push(nIdx);
      }
    }
    const reachRatio = queue.length / Math.max(1, openCount);
    assert.ok(reachRatio >= 0.85, `Block ${blk.id} walkable BFS reach ${(reachRatio * 100).toFixed(1)}% < 85%`);
  }

  // Simulate pedestrians along dense furniture sidewalks
  const colliders = { boxes: layout.buildingBoxes, circles: layout.propColliders };
  const traffic = createTrafficState(19730517, graph);
  seedInitialTraffic(traffic, { x: 0, z: 0 }, null);
  const peds = createPedestrianState(19730517, graph);
  const playerCar = { x: 0, z: 40, speed: 0, vx: 0, vz: 0, yaw: 0 };
  const player = { visible: true, x: -5.15, z: 87.3, speed: 0 };
  seedInitialPedestrians(peds, player, colliders, playerCar, player);

  const startPos = peds.pool.map((p) => ({ x: p.x, z: p.z, active: p.active }));
  for (let s = 0; s < 600; s++) {
    stepPedestrians(peds, 1 / 60, player, colliders, playerCar, player, traffic);
  }
  let moved = 0;
  let checked = 0;
  for (let i = 0; i < peds.pool.length; i++) {
    const p = peds.pool[i];
    if (!p.active || !startPos[i].active) continue;
    checked += 1;
    if (Math.hypot(p.x - startPos[i].x, p.z - startPos[i].z) > 1.5) moved += 1;
  }
  assert.ok(checked >= 6 && moved / checked >= 0.8, `Pedestrians stalled near street furniture (${moved}/${checked})`);
});

test('quality tiers scale prop counts to 60% / 80% / 100% and propDrawDist monotonically', () => {
  const c100 = computeTierCounts(100);
  assert.deepEqual(c100, { low: 60, medium: 80, high: 100 });
  const c45 = computeTierCounts(45);
  assert.deepEqual(c45, { low: 27, medium: 36, high: 45 });
  assert.ok(QUALITY_SPECS.low.propDrawDist < QUALITY_SPECS.medium.propDrawDist);
  assert.ok(QUALITY_SPECS.medium.propDrawDist < QUALITY_SPECS.high.propDrawDist);
});
