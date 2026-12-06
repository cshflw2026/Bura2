import test from 'node:test';
import assert from 'node:assert/strict';

import { createRoadGraph, isPointInPolyList } from '../src/road-graph.js';
import { generateDistrictLayout } from '../src/district-layout.js';
import {
  computeBlockOccupancyGrid,
  computeMaxEmptyPlazaRect,
  OCCUPANCY_CELL_SIZE,
} from '../src/district-occupancy.js';
import {
  estimateTextureMemoryBytes,
  ROAD_WEAR_MAX_WIDTH_M,
  ROAD_WEAR_MAX_ALPHA,
  ROAD_WEAR_MIN_CENTERLINE_GAP_M,
  ROAD_WEAR_MAX_CURB_OFFSET_M,
} from '../src/district-ground.js';
import { computeCameraProximityOpacity } from '../src/camera-occlusion.js';
import { computeWindAmplitudes, computeTierCounts } from '../src/district-facades.js';
import { MAX_BLANK_WALL_SPAN_M, computeWallMaxBlankSpan } from '../src/facade-rules.js';
import {
  OLIVE_LOD0_SPEC,
  OLIVE_LOD2_SPEC,
  OLIVE_IMPOSTOR_SPEC,
  BUSH_SPEC,
  BOUGAINVILLEA_SPEC,
  computeVegetationSpecTriangles,
} from '../src/vegetation-specs.js';
import { createPopinState, stepPopinInstance, computePureFadeScale } from '../src/popin-fade.js';
import { QUALITY_SPECS } from '../src/quality.js';
import { SAFETY_NO_PROP_CIRCLES } from '../src/district-furniture.js';
import { createPedestrianState, seedInitialPedestrians, stepPedestrians } from '../src/pedestrians.js';
import { createTrafficState, seedInitialTraffic } from '../src/traffic.js';

import { MAX_COLLIDERS_PER_CHUNK } from '../src/district-props.js';
import { generateDistrictCurbs, verifyCurbsClearOfRoads } from '../src/road-curbs.js';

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

test('facade rule: no exposed wall face > 8 m has blank span > 8 m and zero elements overlap doors or siblings across 5 seeds', () => {
  assert.equal(computeWallMaxBlankSpan(12.0, []), 12.0);
  for (const seed of TEST_SEEDS) {
    const graph = createRoadGraph(seed);
    const layout = generateDistrictLayout(graph, seed);
    const faces = layout.details.wallAuditFaces;
    assert.ok(faces.length >= layout.buildings.length * 4, `Seed ${seed} missing audited faces`);
    let checkedOver8 = 0;
    for (const face of faces) {
      assert.equal(face.hasOverlap, false, `Seed ${seed} ${face.modelKey} ${face.side} has overlapping facade elements`);
      if (face.width > MAX_BLANK_WALL_SPAN_M) {
        checkedOver8 += 1;
        assert.ok(
          face.maxBlankSpan <= MAX_BLANK_WALL_SPAN_M,
          `Seed ${seed} ${face.modelKey} (${face.width.toFixed(2)}m) ${face.side} maxBlankSpan=${face.maxBlankSpan.toFixed(2)}m > ${MAX_BLANK_WALL_SPAN_M}m`
        );
      }
    }
    assert.ok(checkedOver8 >= 900, `Seed ${seed} expected >900 long faces checked, got ${checkedOver8}`);
  }
});

test('procedural foliage LOD triangle counts stay strictly within budgets', () => {
  const lod0Tris = computeVegetationSpecTriangles(OLIVE_LOD0_SPEC);
  const lod2Tris = computeVegetationSpecTriangles(OLIVE_LOD2_SPEC);
  const impTris = computeVegetationSpecTriangles(OLIVE_IMPOSTOR_SPEC);
  const bushTris = computeVegetationSpecTriangles(BUSH_SPEC);
  const bougTris = computeVegetationSpecTriangles(BOUGAINVILLEA_SPEC);

  assert.ok(lod0Tris > lod2Tris && lod2Tris > impTris, 'Olive LOD triangle counts must strictly decrease');
  assert.ok(lod0Tris <= OLIVE_LOD0_SPEC.maxTris, `Olive LOD0 ${lod0Tris} > 600 tris`);
  assert.ok(lod2Tris <= OLIVE_LOD2_SPEC.maxTris, `Olive LOD2 ${lod2Tris} > 250 tris`);
  assert.ok(impTris <= OLIVE_IMPOSTOR_SPEC.maxTris, `Olive Impostor ${impTris} > 16 tris`);
  assert.ok(bushTris <= BUSH_SPEC.maxTris, `Bush ${bushTris} > 120 tris`);
  assert.ok(bougTris <= BOUGAINVILLEA_SPEC.maxTris, `Bougainvillea ${bougTris} > 120 tris`);
});

test('pop-in fade ramps 1->0 over last 20 m with 5 m hysteresis and zero sudden jump > 0.2', () => {
  const st = createPopinState(1);
  // Start inside range at 110 m -> scale 1.0
  let s = stepPopinInstance(st, 0, 110);
  assert.equal(s, 1.0);

  // Move outward at 12 m/s (0.2 m per 60 Hz frame) past 135 m
  let prev = s;
  for (let d = 110.2; d <= 136.0; d += 0.2) {
    s = stepPopinInstance(st, 0, d);
    assert.ok(Math.abs(s - prev) < 0.2, `Pop detected at d=${d.toFixed(1)}: delta=${Math.abs(s - prev)}`);
    prev = s;
  }
  assert.equal(st.visible[0], 0);
  assert.equal(s, 0);

  // Hover between 134 m and 131 m -> stays hidden due to 5 m hysteresis (entry = 130 m)
  for (const d of [134.5, 133.0, 131.5, 130.2]) {
    s = stepPopinInstance(st, 0, d);
    assert.equal(st.visible[0], 0, `Should stay hidden inside hysteresis band at d=${d}`);
    assert.equal(s, 0);
  }

  // Cross 130 m inward -> re-enters smoothly without > 0.2/frame jump
  prev = 0;
  for (let frame = 0; frame < 6; frame++) {
    s = stepPopinInstance(st, 0, 130.0 - frame * 0.2);
    assert.ok(Math.abs(s - prev) <= 0.2, `Entry pop > 0.2: delta=${Math.abs(s - prev)}`);
    prev = s;
  }
  assert.equal(st.visible[0], 1);
  assert.ok(s > 0.2);

  // Verify pure fade ramp shape at key distances
  assert.equal(computePureFadeScale(115, true).scale, 1);
  assert.ok(Math.abs(computePureFadeScale(125, true).scale - 0.5) < 1e-6);
  assert.equal(computePureFadeScale(135.1, true).visible, false);
});

test('road curbs & 1.5 m corner fillets stay strictly outside drivablePolys and paving tiles clamp <= 8.0 m across 5 seeds', () => {
  for (const seed of TEST_SEEDS) {
    const graph = createRoadGraph(seed);
    const curbs = generateDistrictCurbs(graph);
    const curbCheck = verifyCurbsClearOfRoads(curbs, graph);
    assert.equal(curbCheck.ok, true, `Seed ${seed} curb error: ${curbCheck.reason}`);
    assert.ok(curbCheck.stripCount >= 40 && curbCheck.filletCount >= 32);

    const layout = generateDistrictLayout(graph, seed);
    for (const tile of layout.details.pavingTiles) {
      assert.ok(tile.w <= 8.0 && tile.d <= 8.0, `Seed ${seed} oversized paving tile ${tile.w}x${tile.d}`);
    }
  }
});

test('no empty axis-aligned plaza or block rectangle exceeds 24 x 24 m across 5 seeds', () => {
  for (const seed of TEST_SEEDS) {
    const graph = createRoadGraph(seed);
    const layout = generateDistrictLayout(graph, seed);
    const rectInfo = computeMaxEmptyPlazaRect(graph, layout, { cellSize: 2.0 });
    assert.ok(
      rectInfo.maxMinSide <= 24.0,
      `Seed ${seed} empty rect exceeded 24x24 m (square ${rectInfo.worstSquare.width}x${rectInfo.worstSquare.depth}, block ${rectInfo.worstBlock.width}x${rectInfo.worstBlock.depth})`
    );
  }
});

test('asphalt roadWear patches stay within a single lane (<= 1.2 m wide, alpha <= 0.35) and never cross centerlines or curbs', () => {
  for (const seed of TEST_SEEDS) {
    const graph = createRoadGraph(seed);
    const layout = generateDistrictLayout(graph, seed);
    for (const rw of layout.details.roadWear) {
      assert.ok(rw.crossWidth <= ROAD_WEAR_MAX_WIDTH_M + 1e-6, `Seed ${seed} ${rw.kind} crossWidth ${rw.crossWidth} > 1.2 m`);
      assert.ok(rw.alpha <= ROAD_WEAR_MAX_ALPHA + 1e-6, `Seed ${seed} ${rw.kind} alpha ${rw.alpha} > 0.35`);
      const innerEdge = Math.abs(rw.laneOffset) - rw.crossWidth * 0.5;
      const outerEdge = Math.abs(rw.laneOffset) + rw.crossWidth * 0.5;
      assert.ok(innerEdge >= ROAD_WEAR_MIN_CENTERLINE_GAP_M, `Seed ${seed} ${rw.kind} crosses centerline (${innerEdge})`);
      assert.ok(outerEdge <= ROAD_WEAR_MAX_CURB_OFFSET_M, `Seed ${seed} ${rw.kind} crosses curb (${outerEdge})`);
    }
  }
});

test('camera proximity dither curves fade pergola vines < 1.5 m and posts/beams < 1.2 m cleanly to 0', () => {
  assert.equal(computeCameraProximityOpacity(2.0, 1.5, 0.75, 1.0), 1.0);
  assert.ok(computeCameraProximityOpacity(1.1, 1.5, 0.75, 1.0) < 0.55);
  assert.equal(computeCameraProximityOpacity(0.7, 1.5, 0.75, 1.0), 0.0);
  assert.equal(computeCameraProximityOpacity(1.3, 1.2, 0.55, 0.35), 0.35);
  assert.ok(computeCameraProximityOpacity(0.9, 1.2, 0.55, 1.0) < 0.65);
  assert.equal(computeCameraProximityOpacity(0.5, 1.2, 0.55, 1.0), 0.0);
});


