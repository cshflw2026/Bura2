/**
 * Pure 4 m occupancy grid rasterizer over all generated district blocks & plazas
 * (excluding roads and perimeter sidewalks). Zero DOM, zero WebGL, zero Math.random().
 */

export const OCCUPANCY_CELL_SIZE = 4.0;

function boxIntersectsBoxXZ(ax0, ax1, az0, az1, box) {
  return ax0 < box.maxX && ax1 > box.minX && az0 < box.maxZ && az1 > box.minZ;
}

function circleIntersectsBoxXZ(cx, cz, r, ax0, ax1, az0, az1) {
  const qx = cx < ax0 ? ax0 : cx > ax1 ? ax1 : cx;
  const qz = cz < az0 ? az0 : cz > az1 ? az1 : cz;
  const dx = cx - qx;
  const dz = cz - qz;
  return dx * dx + dz * dz <= r * r;
}

export function computeBlockOccupancyGrid(graph, layout, { cellSize = OCCUPANCY_CELL_SIZE } = {}) {
  const blocks = Array.isArray(graph?.blocks) ? graph.blocks : [];
  const boxes = layout?.buildingBoxes || [];
  const occBoxes = layout?.occupancyBoxes || [];
  const occCircles = layout?.occupancyCircles || [];
  const propCircles = layout?.propColliders || [];

  let totalCells = 0;
  let occupiedCells = 0;
  const perBlock = [];

  for (let b = 0; b < blocks.length; b++) {
    const blk = blocks[b];
    const minX = blk.buildMinX;
    const maxX = blk.buildMaxX;
    const minZ = blk.buildMinZ;
    const maxZ = blk.buildMaxZ;
    const cols = Math.max(1, Math.floor((maxX - minX) / cellSize));
    const rows = Math.max(1, Math.floor((maxZ - minZ) / cellSize));
    const startX = minX + ((maxX - minX) - cols * cellSize) * 0.5;
    const startZ = minZ + ((maxZ - minZ) - rows * cellSize) * 0.5;

    let blkTotal = 0;
    let blkOccupied = 0;

    for (let ix = 0; ix < cols; ix++) {
      const cx0 = startX + ix * cellSize;
      const cx1 = cx0 + cellSize;
      for (let iz = 0; iz < rows; iz++) {
        const cz0 = startZ + iz * cellSize;
        const cz1 = cz0 + cellSize;
        blkTotal += 1;

        let occ = false;
        for (let i = 0; i < boxes.length && !occ; i++) {
          if (boxIntersectsBoxXZ(cx0, cx1, cz0, cz1, boxes[i])) occ = true;
        }
        for (let i = 0; i < occBoxes.length && !occ; i++) {
          if (boxIntersectsBoxXZ(cx0, cx1, cz0, cz1, occBoxes[i])) occ = true;
        }
        for (let i = 0; i < occCircles.length && !occ; i++) {
          const c = occCircles[i];
          if (circleIntersectsBoxXZ(c.x, c.z, c.r || 0.6, cx0, cx1, cz0, cz1)) occ = true;
        }
        for (let i = 0; i < propCircles.length && !occ; i++) {
          const c = propCircles[i];
          if (circleIntersectsBoxXZ(c.x, c.z, c.r || 0.4, cx0, cx1, cz0, cz1)) occ = true;
        }
        if (occ) blkOccupied += 1;
      }
    }

    totalCells += blkTotal;
    occupiedCells += blkOccupied;
    perBlock.push({
      id: blk.id,
      isEdgeStrip: Boolean(blk.isEdgeStrip),
      totalCells: blkTotal,
      occupiedCells: blkOccupied,
      emptyCells: blkTotal - blkOccupied,
      emptyRatio: blkTotal > 0 ? (blkTotal - blkOccupied) / blkTotal : 0,
    });
  }

  const emptyCells = totalCells - occupiedCells;
  return {
    cellSize,
    totalCells,
    occupiedCells,
    emptyCells,
    emptyRatio: totalCells > 0 ? emptyCells / totalCells : 0,
    perBlock,
  };
}

function largestEmptyRectInRegion(minX, maxX, minZ, maxZ, step, boxes, circles) {
  const cols = Math.max(1, Math.floor((maxX - minX) / step));
  const rows = Math.max(1, Math.floor((maxZ - minZ) / step));
  const heights = new Int32Array(cols);
  let bestMinSide = 0;
  let bestArea = 0;
  let bestW = 0;
  let bestD = 0;

  for (let r = 0; r < rows; r++) {
    const cz0 = minZ + r * step;
    const cz1 = cz0 + step;
    for (let c = 0; c < cols; c++) {
      const cx0 = minX + c * step;
      const cx1 = cx0 + step;
      let occ = false;
      for (let i = 0; i < boxes.length && !occ; i++) {
        if (boxIntersectsBoxXZ(cx0, cx1, cz0, cz1, boxes[i])) occ = true;
      }
      for (let i = 0; i < circles.length && !occ; i++) {
        const cr = circles[i];
        if (circleIntersectsBoxXZ(cr.x, cr.z, cr.r || 0.5, cx0, cx1, cz0, cz1)) occ = true;
      }
      heights[c] = occ ? 0 : heights[c] + 1;
    }

    for (let c = 0; c < cols; c++) {
      let minH = heights[c];
      if (minH === 0) continue;
      for (let c2 = c; c2 < cols && heights[c2] > 0; c2++) {
        if (heights[c2] < minH) minH = heights[c2];
        const w = (c2 - c + 1) * step;
        const d = minH * step;
        const minSide = Math.min(w, d);
        const area = w * d;
        if (minSide > bestMinSide || (minSide === bestMinSide && area > bestArea)) {
          bestMinSide = minSide;
          bestArea = area;
          bestW = w;
          bestD = d;
        }
      }
    }
  }
  return { width: bestW, depth: bestD, minSide: bestMinSide, area: bestArea };
}

export function computeMaxEmptyPlazaRect(graph, layout, { cellSize = 2.0 } = {}) {
  const squares = layout?.details?.squares || [];
  const blocks = Array.isArray(graph?.blocks) ? graph.blocks : [];
  const boxes = [
    ...(layout?.buildingBoxes || []),
    ...(layout?.details?.occupancyBoxes || []),
  ];
  const circles = [
    ...(layout?.details?.occupancyCircles || []),
    ...(layout?.propColliders || []),
  ];

  let worstSquare = { width: 0, depth: 0, minSide: 0, area: 0, blockId: '' };
  for (let i = 0; i < squares.length; i++) {
    const sq = squares[i];
    const hs = sq.halfSize || 13.5;
    const res = largestEmptyRectInRegion(sq.x - hs, sq.x + hs, sq.z - hs, sq.z + hs, cellSize, boxes, circles);
    if (res.minSide > worstSquare.minSide || (res.minSide === worstSquare.minSide && res.area > worstSquare.area)) {
      worstSquare = { ...res, blockId: sq.blockId || '' };
    }
  }

  let worstBlock = { width: 0, depth: 0, minSide: 0, area: 0, blockId: '' };
  for (let i = 0; i < blocks.length; i++) {
    const blk = blocks[i];
    if (blk.isEdgeStrip) continue;
    const res = largestEmptyRectInRegion(blk.buildMinX, blk.buildMaxX, blk.buildMinZ, blk.buildMaxZ, cellSize, boxes, circles);
    if (res.minSide > worstBlock.minSide || (res.minSide === worstBlock.minSide && res.area > worstBlock.area)) {
      worstBlock = { ...res, blockId: blk.id };
    }
  }

  return {
    cellSize,
    worstSquare,
    worstBlock,
    maxMinSide: Math.max(worstSquare.minSide, worstBlock.minSide),
  };
}
